import permissions from '../../../tutors/staff-permissions.js';
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {verifyCompatibleWorkerSession,signCompatibleWorkerSession,configuredStaffRoles,SESSION_YEAR_MS,SESSION_RENEW_WINDOW_MS} from './session-auth.mjs';

const derive=promisify(scrypt),KEY='staff_team_auth_v1',DAY=86400000;
const profiles=['educator','doctor','psychologist','director','administrator'];
const roleOf=permissions.roleOf;
const envKeys=['NEXT_TUTOR_LOGIN','NEXT_TUTOR_PASSWORD','NEXT_TUTOR_VERSION','NEXT_LEGACY_TUTOR_LOGIN','NEXT_LEGACY_TUTOR_PASSWORD','NEXT_LEGACY_TUTOR_VERSION','NEXT_LEGACY_D1_SESSION_SECRET','MEDSI_NEXT_LEGACY_AUTH_ENABLED','DOCTORS_LOGIN','DOCTORS_PASSWORD','PSYCHOLOGY_LOGIN','PSYCHOLOGY_PASSWORD','DIRECTOR_LOGIN','DIRECTOR_PASSWORD'];
const present=v=>typeof v==='string'&&v.length>0;
const equal=(a,b)=>{const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&timingSafeEqual(x,y)};
const loginKey=v=>String(v||'').trim().toLowerCase();
const keyFor=secret=>createHash('sha256').update('medsi-team-migration-v1\0'+secret).digest();
function seal(value,secret){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyFor(secret),iv);const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),data].map(x=>x.toString('base64url')).join('.')}
function unseal(value,secret){const [iv,tag,data]=value.split('.').map(x=>Buffer.from(x,'base64url'));const decipher=createDecipheriv('aes-256-gcm',keyFor(secret),iv);decipher.setAuthTag(tag);return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8'))}
const readyLegacy=env=>['NEXT_TUTOR_LOGIN','NEXT_TUTOR_PASSWORD','NEXT_TUTOR_VERSION'].every(k=>present(env[k]));
const validReserve=env=>present(env.ADMINISTRATOR_LOGIN)&&String(env.ADMINISTRATOR_PASSWORD||'').length>=12;
const emptyState=()=>({version:1,legacyEnabled:true,legacyCipher:null,profiles:{}});
function parseState(row){if(!row?.cursor_value)throw Error('Staff authentication state missing');const state=JSON.parse(row.cursor_value);if(state.version!==1||typeof state.legacyEnabled!=='boolean'||!state.profiles)throw Error('Staff authentication state invalid');return state}
export async function prepareTeamAuth(sql,env){
  const secret=env.NEXT_SESSION_SECRET;
  if(!present(secret)||secret.length<32)throw Error('Invalid staff signing secret');
  const store={
    async read(){return sql.begin({isolation:'snapshotReadOnly',idempotent:true},async tx=>{const [[row]]=await tx`SELECT cursor_value FROM migration_state WHERE stream_id=${KEY}`;return parseState(row)})},
    async update(fn){return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
      const [[row]]=await tx`SELECT cursor_value FROM migration_state WHERE stream_id=${KEY} FOR UPDATE`;
      const state=parseState(row),result=await fn(state);
      await tx`UPDATE migration_state SET cursor_value=${JSON.stringify(state)} WHERE stream_id=${KEY}`;
      return result;
    })}
  };
  const initial=emptyState();
  if(readyLegacy(env))initial.legacyCipher=seal(Object.fromEntries(envKeys.filter(k=>present(env[k])).map(k=>[k,env[k]])),secret);
  await sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
    await tx`INSERT INTO migration_state (stream_id,cursor_value) VALUES (${KEY},${JSON.stringify(initial)}) ON CONFLICT (stream_id) DO NOTHING`;
  });
  const state=await store.update(s=>{
    if(s.legacyEnabled&&!s.legacyCipher&&initial.legacyCipher)s.legacyCipher=initial.legacyCipher;
    return s;
  });
  if(!state.legacyCipher&&state.legacyEnabled&&!readyLegacy(env)&&!validReserve(env))throw Error('Staff migration requires reserve administrator');
  const saved=state.legacyCipher?unseal(state.legacyCipher,secret):{};
  const authEnv={...env,...saved};
  // Original credentials are used for validation only; fresh legacy logins
  // still require live environment values. Keep reserve admin in environment.
  if(!readyLegacy(authEnv)){
    authEnv.NEXT_TUTOR_LOGIN='disabled-'+randomUUID();authEnv.NEXT_TUTOR_PASSWORD=randomBytes(32).toString('hex');authEnv.NEXT_TUTOR_VERSION=randomUUID();
  }
  return {store,authEnv};
}
async function hashPassword(password){const salt=randomBytes(16),hash=await derive(password,salt,64);return salt.toString('base64url')+'.'+hash.toString('base64url')}
async function checkPassword(password,encoded){if(typeof encoded!=='string'||typeof password!=='string'||password.length>256)return false;const [salt,hash]=encoded.split('.');if(!salt||!hash)return false;const expected=Buffer.from(hash,'base64url'),actual=await derive(password,Buffer.from(salt,'base64url'),64);return expected.length===actual.length&&timingSafeEqual(expected,actual)}
export function wrapTeamSessions(base,{store,authEnv},env,{now=Date.now}={}){
  const secret=env.NEXT_SESSION_SECRET;
  const reserveVersion=()=>validReserve(env)&&[authEnv.NEXT_TUTOR_PASSWORD,authEnv.NEXT_LEGACY_TUTOR_PASSWORD,authEnv.DOCTORS_PASSWORD,authEnv.PSYCHOLOGY_PASSWORD,authEnv.DIRECTOR_PASSWORD].every(p=>!p||!equal(p,env.ADMINISTRATOR_PASSWORD))?createHmac('sha256',secret).update(JSON.stringify(['team-reserve-v1',env.ADMINISTRATOR_LOGIN,env.ADMINISTRATOR_PASSWORD])).digest('base64url'):'';
  const legacyAllowed=async()=>Boolean((await store.read()).legacyEnabled);
  const issue=(profile,version)=>{
    const role=profile==='reserve'?'administrator':roleOf(profile),expiresAt=now()+SESSION_YEAR_MS;
    const token=signCompatibleWorkerSession({role,phone10:'',exp:expiresAt,teamProfile:profile,teamVersion:version},secret);
    return {ok:true,token,d1Session:{token,expiresAt,staffRole:role,teamProfile:profile}};
  };
  // Signed media grants and server-stored push grants share the same
  // credential-generation check; old grants are governed by the legacy flag.
  const authorizeStaffGrant=async claims=>{
    if(!claims||claims.preview)return false;
    if(!Object.hasOwn(claims,'teamProfile'))return legacyAllowed();
    const profile=claims.teamProfile;
    if(profile==='reserve')return Boolean(claims.role==='administrator'&&reserveVersion()&&equal(claims.teamVersion,reserveVersion()));
    if(!profiles.includes(profile)||claims.role!==roleOf(profile))return false;
    const entry=(await store.read()).profiles[profile];
    return Boolean(entry?.enabled&&entry.version&&equal(entry.version,claims.teamVersion));
  };
  const verifyTeamClaims=async token=>{
    const claims=verifyCompatibleWorkerSession(token,secret,now());
    return claims?.teamProfile&&await authorizeStaffGrant(claims)?claims:null;
  };
  const verifyWorker=async token=>{
    const signed=verifyCompatibleWorkerSession(token,secret,now());
    if(signed?.staffPreview)return null;
    if(signed&&Object.hasOwn(signed,'teamProfile'))return verifyTeamClaims(token);
    const claims=await base.verifyWorker(token);
    if(!claims||Object.hasOwn(claims,'teamProfile'))return null;
    if(claims.role==='parent')return claims;
    return await legacyAllowed()?claims:null;
  };
  const previewProfiles=['educator','doctor','psychologist','director'];
  const previewSealKey='medsi-staff-preview-v1:'+secret;
  async function issueStaffPreview(adminToken,profile){
    const admin=await verifyWorker(adminToken);
    if(admin?.role!=='administrator'||admin.preview||!previewProfiles.includes(profile))return {ok:false};
    const expiresAt=Math.min(Number(admin.exp),now()+30*60*1000),role=roleOf(profile);
    if(expiresAt<=now())return {ok:false};
    const token=signCompatibleWorkerSession({role,phone10:'',exp:expiresAt,preview:true,staffPreview:true,viewProfile:profile,adminGrant:seal({token:adminToken},previewSealKey)},secret);
    return {ok:true,token,expiresAt,staffRole:role,profile};
  }
  async function verifyStaffPreview(token){
    const claims=verifyCompatibleWorkerSession(token,secret,now());
    if(!claims?.staffPreview||claims.preview!==true||!previewProfiles.includes(claims.viewProfile)||claims.role!==roleOf(claims.viewProfile)||typeof claims.adminGrant!=='string')return null;
    let adminToken;try{adminToken=unseal(claims.adminGrant,previewSealKey).token;}catch{return null;}
    if(typeof adminToken!=='string')return null;
    const admin=await verifyWorker(adminToken);
    if(admin?.role!=='administrator'||admin.preview)return null;
    return {role:claims.role,profile:claims.viewProfile,expiresAt:Number(claims.exp)};
  }
  const resume=claims=>({ok:true,d1Session:{token:null,expiresAt:Number(claims.exp),staffRole:claims.role,teamProfile:claims.teamProfile}});
  const renewTeam=async token=>{
    const claims=await verifyTeamClaims(token);if(!claims)return {ok:false};
    // Validate the live credential generation BEFORE extending a signed login.
    // Existing short sessions upgrade once; healthy yearly tokens are reused
    // to avoid constant rotation and races across open tabs/devices.
    if(Number(claims.exp)<=now()+SESSION_RENEW_WINDOW_MS)
      return issue(claims.teamProfile,claims.teamVersion);
    const result=resume(claims);result.d1Session.token=token;return result;
  };
  const loginTeam=async(login,password,expectedRole)=>{
    if(!present(login)||!present(password)||login.length>100||password.length>256)return {ok:false,message:'Неверный логин или пароль.'};
    if((!expectedRole||expectedRole==='administrator')&&reserveVersion()&&equal(loginKey(login),loginKey(env.ADMINISTRATOR_LOGIN))&&equal(password,env.ADMINISTRATOR_PASSWORD))return issue('reserve',reserveVersion());
    const state=await store.read();
    const profile=profiles.find(p=>(!expectedRole||roleOf(p)===expectedRole)&&state.profiles[p]?.enabled&&equal(loginKey(login),loginKey(state.profiles[p].login)));
    const entry=state.profiles[profile];
    if(profile&&await checkPassword(password,entry.passwordHash))return issue(profile,entry.version);
    return {ok:false,message:'Неверный логин или пароль.'};
  };
  const verifyTutor=async token=>{
    const signed=verifyCompatibleWorkerSession(token,secret,now());
    if(signed&&Object.hasOwn(signed,'teamProfile'))return (await verifyTeamClaims(token))?.role==='educator';
    return await legacyAllowed()&&base.verifyTutor(token);
  };
  const renewTutor=async token=>{
    const claims=await verifyTeamClaims(token);
    if(claims)return claims.role==='educator'?renewTeam(token):{ok:false};
    return await legacyAllowed()?base.renewTutor(token):{ok:false};
  };
  const loginTutor=async(login,password)=>{
    const result=await loginTeam(login,password,'educator');if(result.ok)return result;
    if(await legacyAllowed()&&readyLegacy(env)&&equal(login,env.NEXT_TUTOR_LOGIN)&&equal(password,env.NEXT_TUTOR_PASSWORD))return base.loginTutor(login,password);
    return result;
  };
  const loginStaff=async(role,login,password)=>{
    if(!['doctor','psychologist','administrator'].includes(role))return {ok:false};
    const result=await loginTeam(login,password,role);if(result.ok)return result;
    if(!await legacyAllowed())return result;
    const live=configuredStaffRoles(env);
    const entry=role==='doctor'&&equal(login,live.director?.login)?live.director:live[role];
    if(entry&&equal(login,entry.login)&&equal(password,entry.password))return base.loginStaff(role,login,password);
    return result;
  };
  const renewStaff=async(role,token)=>{
    const claims=await verifyTeamClaims(token);
    if(claims)return claims.role===role?renewTeam(token):{ok:false};
    return await legacyAllowed()?base.renewStaff(role,token):{ok:false};
  };
  async function administrator(token){const claims=await verifyWorker(token);if(!permissions.can(claims?.role,'accounts')||claims.preview)throw Error('Unauthorized.');}
  async function teamProfiles(token){await administrator(token);const s=await store.read();return {ok:true,legacyEnabled:s.legacyEnabled,legacyCaptured:!!s.legacyCipher,reserveConfigured:!!reserveVersion(),profiles:profiles.map(profile=>({profile,login:s.profiles[profile]?.login||'',enabled:!!s.profiles[profile]?.enabled}))}}
  async function teamProfileSave(token,body){
    await administrator(token);
    const profile=body?.profile,login=String(body?.login||'').trim(),password=String(body?.password||''),enabled=body?.enabled!==false;
    if(!profiles.includes(profile)||!login||login.length>100||!/^[\p{L}\p{N}_.@-]+$/u.test(login)||password.length>256||password&&password.length<12)throw Error('Invalid profile. Логин без пробелов, пароль от 12 символов.');
    if(reserveVersion()&&loginKey(login)===loginKey(env.ADMINISTRATOR_LOGIN))throw Error('Invalid profile. Логин занят резервным администратором.');
    const passwordHash=password?await hashPassword(password):null;
    return store.update(async s=>{
      if(profiles.some(p=>p!==profile&&loginKey(s.profiles[p]?.login)===loginKey(login)))throw Error('Invalid profile. Такой логин уже используется.');
      const old=s.profiles[profile];if(!passwordHash&&!old?.passwordHash)throw Error('Invalid profile. Введите пароль.');
      const changed=!old||old.login!==login||old.enabled!==enabled||!!passwordHash;
      s.profiles[profile]={login,passwordHash:passwordHash||old.passwordHash,enabled,
        version:changed?randomUUID():old.version};
      return {ok:true};
    });
  }
  async function teamLegacyRevoke(token){await administrator(token);if(!reserveVersion())throw Error('Invalid request. Сначала настройте резервного администратора в Timeweb.');return store.update(s=>{s.legacyEnabled=false;return {ok:true}})}
  return {...base,verifyWorker,verifyTutor,renewTutor,loginTutor,loginStaff,renewStaff,loginTeam,renewTeam,teamProfiles,teamProfileSave,teamLegacyRevoke,legacyAllowed,authorizeStaffGrant,issueStaffPreview,verifyStaffPreview,legacyDoctorPair:{login:authEnv.NEXT_TUTOR_LOGIN||authEnv.DOCTORS_LOGIN,password:authEnv.NEXT_TUTOR_PASSWORD||authEnv.DOCTORS_PASSWORD}};
}
