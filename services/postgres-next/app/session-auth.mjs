import { createHmac, timingSafeEqual } from 'node:crypto';

const ONE_DAY = 86400000;
export const SESSION_YEAR_MS=365*ONE_DAY;
export const SESSION_RENEW_WINDOW_MS=30*ONE_DAY;
const PHONE = /^\d{10}$/;
export const isSpecialist=role=>role==='doctor'||role==='psychologist'||role==='administrator';
export const canManage=role=>role==='educator'||role==='administrator';
export const isStaff=role=>role==='educator'||isSpecialist(role);
// Regular staff share the existing tutor credentials; admin remains a separate trust boundary.
export function configuredStaffRoles(env){
  const same=(a,b)=>a.login===b.login&&a.password===b.password;
  const educator={login:env.NEXT_TUTOR_LOGIN,password:env.NEXT_TUTOR_PASSWORD};
  const legacy={login:env.NEXT_LEGACY_TUTOR_LOGIN,password:env.NEXT_LEGACY_TUTOR_PASSWORD};
  const doctor={login:env.DOCTORS_LOGIN,password:env.DOCTORS_PASSWORD};
  const psychologist={login:env.PSYCHOLOGY_LOGIN,password:env.PSYCHOLOGY_PASSWORD};
  const valid=v=>typeof v.login==='string'&&!!v.login.trim()&&typeof v.password==='string'&&!!v.password;
  const administrator={login:env.ADMINISTRATOR_LOGIN,password:env.ADMINISTRATOR_PASSWORD};
  const result={};
  if(valid(educator)){result.doctor=educator;result.psychologist=educator;}
  if(valid(administrator)&&administrator.password.length>=12&&[educator,legacy,doctor,psychologist].every(other=>!same(administrator,other)&&administrator.password!==other.password))result.administrator=administrator;
  // An optional second doctor-only account. Never expose the shared tutor secret.
  const director={login:env.DIRECTOR_LOGIN,password:env.DIRECTOR_PASSWORD};
  if(result.doctor&&valid(director)&&director.password.length>=12&&
    [educator,legacy,doctor,psychologist,administrator].every(other=>director.login!==other.login&&director.password!==other.password))
    result.director=director;
  return result;
}
function hmac(secret, value) {
  return createHmac('sha256', secret).update(value, 'utf8').digest('base64url');
}
function secureEqual(a,b) {
  const aBytes = Buffer.from(String(a || ''),'utf8');
  const bBytes = Buffer.from(String(b || ''),'utf8');
  return aBytes.length === bBytes.length && timingSafeEqual(aBytes,bBytes);
}
function encode(obj) {
  return Buffer.from(JSON.stringify(obj),'utf8').toString('base64url');
}
function decode(raw) {
  const content = Buffer.from(raw,'base64url').toString('utf8');
  if (content.length > 4096) throw new Error('Session payload is too large.');
  return JSON.parse(content);
}
function numberCheck(n) {
  return Number.isFinite(n) && n > 0;
}

// Cloudflare D1 tokens and educator-derived worker tokens are already
// payloadBase64url.HMAC_SHA256(payloadBase64url, LAB_D1_SESSION_SECRET).
export function signCompatibleWorkerSession(claims, secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('Worker session signing key is not configured.');
  }
  const payload=encode(claims);
  return payload + '.' + hmac(secret,payload);
}

export function verifyCompatibleWorkerSession(token, secret, now=Date.now()) {
  if (!secret || typeof token !== 'string' || token.length > 8192) return null;
  const parts=token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  if (!secureEqual(hmac(secret,parts[0]),parts[1])) return null;
  try {
    const claims=decode(parts[0]);
    if (!claims || !numberCheck(claims.exp) || Number(claims.exp) <= now) return null;
    if (claims.role!=='parent'&&!isStaff(claims.role)) return null;
    if (claims.role === 'parent' && !PHONE.test(String(claims.phone10 || ''))) return null;
    return claims;
  } catch (_) {
    return null;
  }
}

export function signCompatibleTutorSession(login, password, version, now=Date.now()) {
  if (!login || !password || !version) throw new Error('Tutor credentials are not configured.');
  const payload=encode({version,issuedAt:now});
  return 'tutor1.' + payload + '.' + hmac(login + ':' + password,payload);
}

export function verifyCompatibleTutorSession(token, login, password, version) {
  const parts=String(token || '').split('.');
  if (!login || !password || !version || parts.length!==3 || parts[0]!=='tutor1') return false;
  if (!secureEqual(parts[2],hmac(login + ':' + password,parts[1]))) return false;
  try {
    const payload=decode(parts[1]);
    return payload.version===version && numberCheck(payload.issuedAt);
  } catch (_) {return false;}
}

export function createSessionService({
  sql,secret,login,password,tutorVersion,
  legacyWorkerSecret='',legacyTutor=null,staffCredentials={},now=()=>Date.now(),currentChildMode=false
}) {
  if (!sql || typeof sql.begin !== 'function') throw new Error('PostgreSQL client required.');
  if (String(secret || '').length < 32 || !login || !password || !tutorVersion) {
    throw new Error('Session secrets are not configured.');
  }
  if (legacyWorkerSecret && String(legacyWorkerSecret).length < 32) {
    throw new Error('Legacy worker secret must be at least 32 characters.');
  }
  if (legacyTutor && (!legacyTutor.login || !legacyTutor.password || !legacyTutor.version)) {
    throw new Error('Incomplete legacy educator credentials.');
  }
  const loadParent = async (phone10) => {
    const rows=await sql.begin({isolation:'snapshotReadOnly',idempotent:true},async tx=>{
      const [authProfiles]=await tx`SELECT generation_id,created_at
        FROM parent_auth_profiles WHERE phone10 = ${phone10}`;
      const [profiles]=currentChildMode
        ?await tx`SELECT phone10,child_id FROM parent_profiles WHERE phone10=${phone10}`
        :await tx`SELECT phone10,admission_id FROM parent_profiles WHERE phone10=${phone10}`;
      return {auth:authProfiles[0], profile:profiles[0]};
    });
    return rows?.auth && rows?.profile ? rows.auth : null;
  };
  const staffVersion=(role,account)=>{
    if(account!==undefined){
      const entry=staffCredentials.director;
      return role==='doctor'&&account==='director'&&entry?.login&&entry?.password?
        hmac(secret,JSON.stringify(['medsi-director-v1',role,entry.login,entry.password])):'';
    }
    const entry=staffCredentials[role];
    return isSpecialist(role)&&entry?.login&&entry?.password?
      hmac(secret,JSON.stringify(['medsi-staff-v1',role,entry.login,entry.password,...(role==='administrator'?[]:[tutorVersion])])):'';
  };
  const verifyWorker = async token => {
    const current=verifyCompatibleWorkerSession(token,secret,now());
    const claims=current||(legacyWorkerSecret ? verifyCompatibleWorkerSession(token,legacyWorkerSecret,now()) : null);
    if(claims?.staffPreview)return null;
    if (!claims) return null;
    if(isSpecialist(claims.role)){
      const version=staffVersion(claims.role,claims.staffAccount);
      if(!current||!version||!secureEqual(version,claims.staffVersion)||claims.preview)return null;
      return claims;
    }
    if (claims.role === 'parent') {
      const profile = await loadParent(claims.phone10);
      if (!profile) return null;
      if (claims.authGeneration) {
        if (claims.authGeneration !== profile.generation_id) return null;
      } else {
        // Match the legacy D1 verifier only for a signed, time-bounded parent
        // token from before auth generations were introduced. A recreated
        // profile with a newer created_at must not inherit a prior session.
        // All newly issued NEXT sessions include the generation explicitly.
        const createdAt=Number(profile.created_at);
        const issuedAt=Number(claims.exp)-30*ONE_DAY;
        if (!Number.isFinite(createdAt) || createdAt < 0 ||
            !Number.isFinite(issuedAt) ||
            (createdAt > 0 && createdAt > issuedAt)) return null;
      }
    }
    return claims;
  };
  const issueParent = async (phone10, expiry=now()+SESSION_YEAR_MS, options={}) => {
    if (!PHONE.test(phone10)) throw new Error('Invalid parent phone.');
    const profile=await loadParent(phone10);
    if (!profile) throw new Error('Parent profile is missing.');
    if (!numberCheck(expiry) || expiry<=now()) throw new Error('Invalid session expiry.');
    const claims={role:'parent',phone10,exp:expiry,authGeneration:profile.generation_id,
      version: options.preview ? 'cf-parent-preview-v1' : 'cf-parent-v2',
      ...(options.preview ? {preview:true} : {})};
    return { token:signCompatibleWorkerSession(claims,secret),expiresAt:expiry };
  };
  const issueEducator = () => {
    const expiry=now()+SESSION_YEAR_MS;
    return {token:signCompatibleWorkerSession({role:'educator',phone10:'',exp:expiry},secret),expiresAt:expiry};
  };
  const verifyTutor = token =>
    verifyCompatibleTutorSession(token,login,password,tutorVersion) ||
    Boolean(legacyTutor && verifyCompatibleTutorSession(
      token,legacyTutor.login,legacyTutor.password,legacyTutor.version));
  const loginTutor = (enteredLogin,enteredPassword) => {
    if (!secureEqual(enteredLogin,login) || !secureEqual(enteredPassword,password)) {
      return {ok:false,message:'Неверный логин или пароль.'};
    }
    return {ok:true,token:signCompatibleTutorSession(login,password,tutorVersion,now()),
      d1Session:issueEducator()};
  };
  const renewTutor = token => {
    if (!verifyTutor(token)) return {ok:false};
    return {ok:true,d1Session:issueEducator()};
  };
  const sharedRole=role=>role==='doctor'||role==='psychologist';
  const issueSpecialist=(role,account)=>{
    const expiresAt=now()+SESSION_YEAR_MS;
    const token=signCompatibleWorkerSession({role,phone10:'',exp:expiresAt,staffVersion:staffVersion(role,account),...(account?{staffAccount:account}:{})},secret);
    return {token,expiresAt,staffRole:role};
  };
  const loginStaff=(role,enteredLogin,enteredPassword)=>{
    const entry=staffCredentials[role],version=staffVersion(role);
    if(!version)return {ok:false,message:'Доступ для этой роли пока не настроен.'};
    const director=staffCredentials.director;
    if(role==='doctor'&&staffVersion(role,'director')&&secureEqual(enteredLogin,director.login)&&secureEqual(enteredPassword,director.password)){
      const d1Session=issueSpecialist('doctor','director');
      return {ok:true,token:d1Session.token,d1Session};
    }
    if(!secureEqual(enteredLogin,entry.login)||!secureEqual(enteredPassword,entry.password))
      return {ok:false,message:'Неверный логин или пароль.'};
    const d1Session=issueSpecialist(role);
    return {ok:true,token:sharedRole(role)?signCompatibleTutorSession(login,password,tutorVersion,now()):d1Session.token,d1Session};
  };
  const renewStaff=async(role,token)=>{
    if(sharedRole(role)&&staffVersion(role)&&verifyTutor(token))return {ok:true,d1Session:issueSpecialist(role)};
    const claims=await verifyWorker(token);
    if(!isSpecialist(role)||claims?.role!==role)return {ok:false};
    return {ok:true,d1Session:Number(claims.exp)<=now()+SESSION_RENEW_WINDOW_MS
      ?issueSpecialist(role,claims.staffAccount):{token,expiresAt:Number(claims.exp),staffRole:role}};
  };
  return {verifyWorker,issueParent,issueEducator,verifyTutor,loginTutor,renewTutor,loadParent,loginStaff,renewStaff};
}
