import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {signCompatibleWorkerSession,verifyCompatibleWorkerSession,signCompatibleTutorSession,verifyCompatibleTutorSession,createSessionService,configuredStaffRoles} from '../app/session-auth.mjs';

import {prepareTeamAuth,wrapTeamSessions} from '../app/team-auth.mjs';

const secret='s'.repeat(64);
const now=Date.now();
function legacyHmac(key,text){return createHmac('sha256',key).update(text).digest('base64url');}
test('worker tokens match the legacy Cloudflare wire-format and cannot be forged',()=>{
  const claims={role:'parent',phone10:'9000000001',exp:now+600000,authGeneration:'gen_1',version:'cf-parent-v2'};
  const token=signCompatibleWorkerSession(claims,secret);
  const [payload,mac]=token.split('.');
  assert.equal(mac,legacyHmac(secret,payload));
  assert.deepEqual(verifyCompatibleWorkerSession(token,secret,now),claims);
  assert.equal(verifyCompatibleWorkerSession(token,secret+'x',now),null);
  assert.equal(verifyCompatibleWorkerSession(token,secret,now+900000),null);
});
test('tutor1 tokens match Apps Script HMAC(login:password) and are revocable by version',()=>{
  const token=signCompatibleTutorSession('tutor','fake-test-password','version_a',now);
  const parts=token.split('.');
  assert.equal(parts[2],legacyHmac('tutor:fake-test-password',parts[1]));
  assert.equal(verifyCompatibleTutorSession(token,'tutor','fake-test-password','version_a'),true);
  assert.equal(verifyCompatibleTutorSession(token,'tutor','bad','version_a'),false);
  assert.equal(verifyCompatibleTutorSession(token,'tutor','fake-test-password','version_b'),false);
});
function fakeDb(generation='gen_1',createdAt=now-100000){
  return {async begin(_opts,fn){
    const tx=async(strings,...values)=>{
      const q=strings.join('?');
      if(q.includes('FROM parent_auth_profiles'))return [[{generation_id:generation,created_at:createdAt}]];
      if(q.includes('FROM parent_profiles'))return [[{phone10:values[0],admission_id:'admission_001'}]];
      throw Error('Unexpected SQL');
    };
    return fn(tx);
  }};
}
test('parent sessions survive cutover only with the same profile generation',async()=>{
  const service=createSessionService({sql:fakeDb(),secret,login:'tutor',password:'pw',tutorVersion:'v1',now:()=>now});
  const issued=await service.issueParent('9000000001');
  assert.equal((await service.verifyWorker(issued.token)).phone10,'9000000001');
  const different=createSessionService({sql:fakeDb('gen_CHANGED'),secret,login:'tutor',password:'pw',tutorVersion:'v1',now:()=>now});
  assert.equal(await different.verifyWorker(issued.token),null);
  const generationless=signCompatibleWorkerSession({role:'parent',phone10:'9000000001',exp:now+600000},secret);
  assert.equal(await service.verifyWorker(generationless),null);
  const wrong=service.loginTutor('tutor','no');
  assert.equal(wrong.ok,false);
  const logged=service.loginTutor('tutor','pw');
  assert.equal(logged.ok,true);
  assert.equal(service.verifyTutor(logged.token),true);
  assert.equal((await service.verifyWorker(logged.d1Session.token)).role,'educator');
});

test('existing parent D1 sessions remain valid after signing-key rotation when generation matches',async()=>{
  const oldSecret='l'.repeat(64);
  const service=createSessionService({sql:fakeDb(),secret,login:'new-tutor',
    password:'new-password',tutorVersion:'new-version',legacyWorkerSecret:oldSecret,
    now:()=>now});
  const original=signCompatibleWorkerSession({
    role:'parent',phone10:'9000000001',exp:now+86400000,
    authGeneration:'gen_1',version:'cf-parent-v2'
  },oldSecret);
  assert.equal((await service.verifyWorker(original)).phone10,'9000000001');
  const renewed=await service.issueParent('9000000001');
  assert.ok(verifyCompatibleWorkerSession(renewed.token,secret,now));
  assert.equal(verifyCompatibleWorkerSession(renewed.token,oldSecret,now),null);
  assert.equal(await createSessionService({sql:fakeDb(),secret,login:'new-tutor',
    password:'new-password',tutorVersion:'new-version',now:()=>now}).verifyWorker(original),null);
  const revoked=createSessionService({sql:fakeDb('recreated_profile'),secret,
    login:'new-tutor',password:'new-password',tutorVersion:'new-version',
    legacyWorkerSecret:oldSecret,now:()=>now});
  assert.equal(await revoked.verifyWorker(original),null);
});

test('pre-generation sessions require original pre-migration profile creation fence',async()=>{
  const oldSecret='l'.repeat(64);
  const oldClaims={role:'parent',phone10:'9000000001',
    exp:now+10*86400000,version:'cf-parent-v1'};
  const original=signCompatibleWorkerSession(oldClaims,oldSecret);
  const service=(createdAt)=>createSessionService({sql:fakeDb('gen_1',createdAt),
    secret,login:'tutor',password:'pw',tutorVersion:'new',
    legacyWorkerSecret:oldSecret,now:()=>now});
  assert.equal((await service(0).verifyWorker(original)).phone10,'9000000001');
  // IssuedAt is 30 days before expiry, so a newly registered/recreated
  // account may never inherit the older generationless token.
  assert.equal(await service(now-10*86400000).verifyWorker(original),null);
  assert.equal(await service(NaN).verifyWorker(original),null);
  const expired=signCompatibleWorkerSession({...oldClaims,exp:now-1},oldSecret);
  assert.equal(await service(0).verifyWorker(expired),null);
});

test('existing tutor1 sessions are recognized under old credentials without changing new logins',()=>{
  const old={login:'legacy-tutor',password:'legacy-test-password',version:'prior-version'};
  const s=createSessionService({sql:fakeDb(),secret,login:'new-tutor',
    password:'new-test-password',tutorVersion:'new-version',legacyTutor:old,now:()=>now});
  const oldToken=signCompatibleTutorSession(old.login,old.password,old.version,now-1000);
  assert.equal(s.verifyTutor(oldToken),true);
  assert.equal(s.renewTutor(oldToken).ok,true);
  assert.equal(s.loginTutor('new-tutor','new-test-password').ok,true);
  assert.equal(s.verifyTutor(signCompatibleTutorSession(old.login,old.password,'revoked-version',now)),false);
  const noLegacy=createSessionService({sql:fakeDb(),secret,login:'new-tutor',
    password:'new-test-password',tutorVersion:'new-version',now:()=>now});
  assert.equal(noLegacy.verifyTutor(oldToken),false);
});

test('regular staff share tutor credentials and a login token but receive role-specific worker sessions',async()=>{
 const env={NEXT_TUTOR_LOGIN:'tutor',NEXT_TUTOR_PASSWORD:'pw',DOCTORS_LOGIN:'old-doctor',DOCTORS_PASSWORD:'old-doctor-test',PSYCHOLOGY_LOGIN:'old-psych',PSYCHOLOGY_PASSWORD:'old-psych-test'};
 const creds=configuredStaffRoles(env);
 assert.deepEqual(creds,{doctor:{login:'tutor',password:'pw'},psychologist:{login:'tutor',password:'pw'}});
 const make=(staffCredentials=creds,tutorVersion='v1')=>createSessionService({sql:fakeDb(),secret,login:'tutor',password:'pw',tutorVersion,staffCredentials,now:()=>now});
 const service=make(),tutor=service.loginTutor('tutor','pw');
 for(const role of ['doctor','psychologist']){
  const result=service.loginStaff(role,'tutor','pw');
  assert.equal(result.ok,true);
  assert.equal(result.token,tutor.token);
  assert.equal(service.verifyTutor(result.token),true);
  assert.equal((await service.verifyWorker(result.d1Session.token)).role,role);
  const renewed=await service.renewStaff(role,tutor.token);
  assert.equal(renewed.ok,true);
  assert.equal((await service.verifyWorker(renewed.d1Session.token)).role,role);
  assert.equal((await service.renewStaff('administrator',tutor.token)).ok,false);
  assert.equal((await service.renewStaff(role==='doctor'?'psychologist':'doctor',result.d1Session.token)).ok,false);
  assert.equal(await make({}).verifyWorker(result.d1Session.token),null);
  assert.equal(await make(creds,'v2').verifyWorker(result.d1Session.token),null);
 }
 assert.equal(service.loginStaff('doctor','old-doctor','old-doctor-test').ok,false);
 assert.equal(service.loginStaff('psychologist','old-psych','old-psych-test').ok,false);
 assert.equal((await service.renewStaff('doctor',(await service.issueParent('9000000001')).token)).ok,false);
 assert.deepEqual(configuredStaffRoles({...env,DOCTORS_ENABLED:'0'}),creds);
});

test('administrator requires unique strong credentials and expires after one year',async()=>{
 const env={NEXT_TUTOR_LOGIN:'tutor',NEXT_TUTOR_PASSWORD:'tutor-test-password',DOCTORS_LOGIN:'doctor',DOCTORS_PASSWORD:'doctor-test-password',PSYCHOLOGY_LOGIN:'psych',PSYCHOLOGY_PASSWORD:'psych-test-password',ADMINISTRATOR_LOGIN:'admin',ADMINISTRATOR_PASSWORD:'synthetic-admin-pass'};
 const creds=configuredStaffRoles(env);
 assert.ok(creds.administrator);
 assert.equal(configuredStaffRoles({...env,ADMINISTRATOR_PASSWORD:env.DOCTORS_PASSWORD}).administrator,undefined);
 assert.equal(configuredStaffRoles({...env,ADMINISTRATOR_PASSWORD:'short'}).administrator,undefined);
 assert.equal(configuredStaffRoles({...env,ADMINISTRATOR_LOGIN:''}).administrator,undefined);
 const service=createSessionService({sql:fakeDb(),secret,login:'tutor',password:env.NEXT_TUTOR_PASSWORD,tutorVersion:'v1',staffCredentials:creds,now:()=>now});
 assert.equal(service.loginStaff('administrator','doctor',env.DOCTORS_PASSWORD).ok,false);
 assert.equal(service.loginStaff('administrator','tutor',env.NEXT_TUTOR_PASSWORD).ok,false);
 const result=service.loginStaff('administrator',env.ADMINISTRATOR_LOGIN,env.ADMINISTRATOR_PASSWORD);
 assert.equal(result.ok,true);
 assert.equal(result.d1Session.expiresAt,now+365*86400000);
 const claims=verifyCompatibleWorkerSession(result.token,secret,now);
 const short=signCompatibleWorkerSession({...claims,exp:now+86400000},secret);
 const upgraded=await service.renewStaff('administrator',short);
 assert.equal(upgraded.d1Session.expiresAt,now+365*86400000);
 assert.notEqual(upgraded.d1Session.token,short);
 assert.equal((await service.verifyWorker(result.token)).role,'administrator');
 assert.equal(service.verifyTutor(result.token),false);
 assert.equal((await service.renewStaff('doctor',result.token)).ok,false);
 assert.equal(await service.verifyWorker(signCompatibleWorkerSession({role:'administrator',exp:now+86400000},secret)),null);
});

test('director credentials authorize only doctor sessions and never issue a shared tutor token',async()=>{
 const env={NEXT_TUTOR_LOGIN:'tutor',NEXT_TUTOR_PASSWORD:'synthetic-tutor-password',ADMINISTRATOR_LOGIN:'admin',ADMINISTRATOR_PASSWORD:'synthetic-admin-password',DIRECTOR_LOGIN:'director',DIRECTOR_PASSWORD:'synthetic-director-password'};
 const make=(config=env)=>createSessionService({sql:fakeDb(),secret,login:env.NEXT_TUTOR_LOGIN,password:env.NEXT_TUTOR_PASSWORD,tutorVersion:'v1',staffCredentials:configuredStaffRoles(config),now:()=>now});
 const service=make(),result=service.loginStaff('doctor',env.DIRECTOR_LOGIN,env.DIRECTOR_PASSWORD);
 assert.equal(result.ok,true);assert.equal(result.token,result.d1Session.token);
 assert.equal(service.verifyTutor(result.token),false);assert.equal(service.renewTutor(result.token).ok,false);
 assert.equal(service.loginTutor(env.DIRECTOR_LOGIN,env.DIRECTOR_PASSWORD).ok,false);
 for(const role of ['psychologist','administrator','educator','director']){
  assert.equal(service.loginStaff(role,env.DIRECTOR_LOGIN,env.DIRECTOR_PASSWORD).ok,false);
  assert.equal((await service.renewStaff(role,result.token)).ok,false);
 }
 const claims=await service.verifyWorker(result.token);assert.equal(claims.role,'doctor');assert.equal(claims.staffAccount,'director');
 assert.equal((await service.renewStaff('doctor',result.token)).ok,true);
 assert.equal(await service.verifyWorker(signCompatibleWorkerSession({...claims,staffAccount:undefined},secret)),null);
 assert.equal(await service.verifyWorker(signCompatibleWorkerSession({...claims,role:'psychologist'},secret)),null);
 assert.equal(await make({...env,DIRECTOR_PASSWORD:'changed-director-password'}).verifyWorker(result.token),null);
 assert.equal(await make({...env,DIRECTOR_PASSWORD:''}).verifyWorker(result.token),null);
 const common=service.loginStaff('doctor',env.NEXT_TUTOR_LOGIN,env.NEXT_TUTOR_PASSWORD);
 assert.equal(common.ok,true);assert.equal(service.verifyTutor(common.token),true);
 assert.equal((await make({...env,DIRECTOR_PASSWORD:'changed-director-password'}).verifyWorker(common.d1Session.token)).role,'doctor');
 for(const overrides of [{DIRECTOR_LOGIN:''},{DIRECTOR_PASSWORD:'short'},{DIRECTOR_LOGIN:'tutor'},{DIRECTOR_PASSWORD:env.NEXT_TUTOR_PASSWORD},{DIRECTOR_LOGIN:'admin'},{DIRECTOR_PASSWORD:env.ADMINISTRATOR_PASSWORD}]){
  assert.equal(configuredStaffRoles({...env,...overrides}).director,undefined);
  assert.ok(configuredStaffRoles({...env,...overrides}).administrator);
 }
 assert.deepEqual(configuredStaffRoles({...env,DOCTORS_ENABLED:'0'}),configuredStaffRoles(env));
});

test('team migration preserves legacy sessions across removed environment variables and revokes only legacy staff',async()=>{
 const env={NEXT_SESSION_SECRET:secret,NEXT_TUTOR_LOGIN:'old-team',NEXT_TUTOR_PASSWORD:'synthetic-old-team-password',NEXT_TUTOR_VERSION:'v1',DIRECTOR_LOGIN:'old-director',DIRECTOR_PASSWORD:'synthetic-old-director-password',ADMINISTRATOR_LOGIN:'reserve',ADMINISTRATOR_PASSWORD:'synthetic-reserve-password'};
 let stored=null;
 const sql={async begin(_opts,fn){return fn(async(strings,...values)=>{
   const q=strings.join('?');
   if(q.includes('INSERT INTO migration_state')){stored??=values[1];return [[]]}
   if(q.includes('SELECT cursor_value FROM migration_state'))return [[{cursor_value:stored}]];
   if(q.includes('UPDATE migration_state SET cursor_value')){stored=values[0];return [[]]}
   throw Error('Unexpected state SQL');
 })}};
 const make=async config=>{
  const prepared=await prepareTeamAuth(sql,config),e=prepared.authEnv;
  const base=createSessionService({sql:fakeDb(),secret,login:e.NEXT_TUTOR_LOGIN,password:e.NEXT_TUTOR_PASSWORD,tutorVersion:e.NEXT_TUTOR_VERSION,staffCredentials:configuredStaffRoles(e),now:()=>now});
  return wrapTeamSessions(base,prepared,config,{now:()=>now});
 };
 const first=await make(env);
 const old=await first.loginTutor(env.NEXT_TUTOR_LOGIN,env.NEXT_TUTOR_PASSWORD);
 const oldDoc=await first.loginStaff('doctor',env.DIRECTOR_LOGIN,env.DIRECTOR_PASSWORD);
 const parent=await first.issueParent('9000000001');
 assert.ok(old.ok&&oldDoc.ok);assert.equal(await first.verifyTutor(old.token),true);
 const reserve=await first.loginTeam(env.ADMINISTRATOR_LOGIN,env.ADMINISTRATOR_PASSWORD);
 assert.equal((await first.verifyWorker(reserve.token)).role,'administrator');
 assert.equal((await first.teamProfiles(reserve.token)).legacyCaptured,true);
 assert.ok(!stored.includes(env.NEXT_TUTOR_PASSWORD)&&!stored.includes(env.DIRECTOR_PASSWORD));
 const accounts=['educator','doctor','psychologist','director','administrator'],tokens={};
 for(const profile of accounts){
   const password='synthetic-password-'+profile;
   await first.teamProfileSave(reserve.token,{profile,login:'profile-'+profile,password});
   const result=await first.loginTeam('profile-'+profile,password);
   assert.ok(result.ok,profile);tokens[profile]=result.token;
   const role=profile==='director'?'doctor':profile;
   assert.equal((await first.verifyWorker(result.token)).role,role);
   assert.equal((await first.renewTeam(result.token)).d1Session.staffRole,role);
   assert.equal(await first.verifyTutor(result.token),role==='educator');
   assert.ok(!stored.includes(password));
   if(role!=='educator')assert.equal((await first.renewTutor(result.token)).ok,false);
   if(role!=='doctor')assert.equal((await first.renewStaff('doctor',result.token)).ok,false);
 }
 const previewGrants=[];
 for(const profile of ['educator','doctor','psychologist','director']){
   const p=await first.issueStaffPreview(tokens.administrator,profile);
   assert.equal(p.ok,true);assert.equal(p.staffRole,profile==='director'?'doctor':profile);assert.equal(p.profile,profile);
   assert.equal(await first.verifyWorker(p.token),null);
   assert.equal(await first.verifyTutor(p.token),false);
   assert.equal((await first.renewTeam(p.token)).ok,false);
   assert.equal((await first.verifyStaffPreview(p.token)).profile,profile);
   assert.equal((await first.issueStaffPreview(p.token,'doctor')).ok,false);
   previewGrants.push(p);
 }
 assert.equal((await first.issueStaffPreview(tokens.director,'educator')).ok,false);
 assert.equal((await first.issueStaffPreview(tokens.administrator,'administrator')).ok,false);
 const decoded=verifyCompatibleWorkerSession(previewGrants[0].token,secret,now);
 assert.equal(decoded.staffPreview,true);
 assert.equal(typeof decoded.adminGrant,'string');
 assert.ok(!JSON.stringify(decoded).includes(tokens.administrator));
 assert.equal(await first.verifyStaffPreview(signCompatibleWorkerSession({...decoded,adminGrant:'invalid'},secret)),null);
 assert.equal(await first.verifyStaffPreview(signCompatibleWorkerSession({...decoded,exp:now-1},secret)),null);
 await first.teamProfileSave(reserve.token,{profile:'administrator',login:'profile-administrator',password:'synthetic-changed-admin-password'});
 for(const grant of previewGrants)assert.equal(await first.verifyStaffPreview(grant.token),null);
 // Use a fresh administrator login in the subsequent migration checks.
 tokens.administrator=(await first.loginTeam('profile-administrator','synthetic-changed-admin-password')).token;
 assert.ok(tokens.administrator);
 await assert.rejects(first.teamProfiles(tokens.director),/Unauthorized/);
 await assert.rejects(first.teamLegacyRevoke(tokens.educator),/Unauthorized/);
 await assert.rejects(first.teamProfileSave(reserve.token,{profile:'doctor',login:'profile-educator',password:'synthetic-other-password'}),/Invalid profile/);
 const reduced={NEXT_SESSION_SECRET:secret,ADMINISTRATOR_LOGIN:env.ADMINISTRATOR_LOGIN,ADMINISTRATOR_PASSWORD:env.ADMINISTRATOR_PASSWORD};
 const second=await make(reduced);
 assert.equal(await second.verifyTutor(old.token),true);
 assert.equal((await second.verifyWorker(old.d1Session.token)).role,'educator');
 assert.equal((await second.verifyWorker(oldDoc.token)).role,'doctor');
 assert.equal((await second.loginTutor(env.NEXT_TUTOR_LOGIN,env.NEXT_TUTOR_PASSWORD)).ok,false);
 assert.equal((await second.loginStaff('doctor',env.DIRECTOR_LOGIN,env.DIRECTOR_PASSWORD)).ok,false);
 for(const profile of accounts)assert.ok(await second.verifyWorker(tokens[profile]));
 await second.teamLegacyRevoke(reserve.token);
 assert.equal(await second.verifyTutor(old.token),false);assert.equal(await second.verifyWorker(old.d1Session.token),null);assert.equal(await second.verifyWorker(oldDoc.token),null);
 assert.equal((await second.renewStaff('doctor',old.token)).ok,false);
 assert.equal((await second.renewTutor(old.token)).ok,false);
 assert.equal((await second.verifyWorker(parent.token)).role,'parent');
 for(const profile of accounts)assert.ok(await second.verifyWorker(tokens[profile]));
 assert.equal(await second.authorizeStaffGrant({role:'doctor'}),false);
 const docClaims=await second.verifyWorker(tokens.director);assert.equal(await second.authorizeStaffGrant(docClaims),true);
 await second.teamProfileSave(reserve.token,{profile:'director',login:'profile-director',password:'synthetic-new-password',enabled:true});
 assert.equal(await second.verifyWorker(tokens.director),null);assert.equal(await second.authorizeStaffGrant(docClaims),false);
 const third=await make(env);assert.equal(await third.verifyTutor(old.token),false);
 assert.equal((await third.loginTutor(env.NEXT_TUTOR_LOGIN,env.NEXT_TUTOR_PASSWORD)).ok,false);
 assert.ok((await third.loginTeam(env.ADMINISTRATOR_LOGIN,env.ADMINISTRATOR_PASSWORD)).ok);
});

test('all managed roles get a year; short valid sessions upgrade without bypassing revocation',async()=>{
 const DAY=86400000,YEAR=365*DAY;
 let clock=Date.UTC(2026,11,3,12),stored=null;
 const env={NEXT_SESSION_SECRET:secret,NEXT_TUTOR_LOGIN:'synthetic-legacy',NEXT_TUTOR_PASSWORD:'synthetic-legacy-password',NEXT_TUTOR_VERSION:'synthetic-v1',ADMINISTRATOR_LOGIN:'synthetic-reserve',ADMINISTRATOR_PASSWORD:'synthetic-reserve-password'};
 const sql={async begin(_opts,fn){return fn(async(strings,...values)=>{
  const q=strings.join('?');
  if(q.includes('INSERT INTO migration_state')){stored??=values[1];return [[]]}
  if(q.includes('SELECT cursor_value FROM migration_state'))return [[{cursor_value:stored}]];
  if(q.includes('UPDATE migration_state SET cursor_value')){stored=values[0];return [[]]}
  throw Error('Unexpected synthetic state query');
 })}};
 const prepared=await prepareTeamAuth(sql,env);
 const base=createSessionService({sql:fakeDb(),secret,login:env.NEXT_TUTOR_LOGIN,password:env.NEXT_TUTOR_PASSWORD,tutorVersion:env.NEXT_TUTOR_VERSION,now:()=>clock});
 const service=wrapTeamSessions(base,prepared,env,{now:()=>clock});
 const reserve=await service.loginTeam(env.ADMINISTRATOR_LOGIN,env.ADMINISTRATOR_PASSWORD);
 assert.equal(reserve.d1Session.expiresAt,clock+YEAR);
 assert.equal(base.issueEducator().expiresAt,clock+YEAR);
 const parent=await base.issueParent('9000000001');
 assert.equal(parent.expiresAt,clock+YEAR);
 assert.equal((await service.renewTeam(parent.token)).ok,false);
 for(const profile of ['educator','doctor','psychologist','director','administrator']){
  const account={profile,login:'synthetic-'+profile,password:'synthetic-password-'+profile,enabled:true};
  await service.teamProfileSave(reserve.token,account);
  const login=await service.loginTeam(account.login,account.password);
  assert.equal(login.d1Session.expiresAt,clock+YEAR,profile);
  const claims=await service.verifyWorker(login.token);
  assert.equal(claims.teamProfile,profile);
  assert.equal((await service.renewTeam(login.token)).d1Session.token,login.token,'healthy annual login should not rotate');
  const short=signCompatibleWorkerSession({...claims,exp:clock+DAY},secret);
  const upgraded=await service.renewTeam(short);
  assert.equal(upgraded.ok,true);assert.equal(upgraded.d1Session.expiresAt,clock+YEAR);
  assert.notEqual(upgraded.d1Session.token,short);
  assert.equal((await service.verifyWorker(upgraded.d1Session.token)).teamProfile,profile);
  clock+=2*DAY; // Simulates a Mac resuming after the old one-day deadline.
  assert.equal(await service.verifyWorker(short),null);
  assert.ok(await service.verifyWorker(upgraded.d1Session.token));
  assert.equal((await service.renewTeam(short)).ok,false,'expired credentials must not revive');
  await service.teamProfileSave(reserve.token,{profile,login:account.login,enabled:true});
  assert.ok(await service.verifyWorker(upgraded.d1Session.token),'unchanged profile save must retain login');
  await service.teamProfileSave(reserve.token,{...account,password:'synthetic-changed-password-'+profile});
  assert.equal((await service.renewTeam(upgraded.d1Session.token)).ok,false,'password reset revokes renewal');
  const changed=await service.loginTeam(account.login,'synthetic-changed-password-'+profile);
  await service.teamProfileSave(reserve.token,{profile,login:account.login,enabled:false});
  assert.equal((await service.renewTeam(changed.token)).ok,false,'disabled account stays disabled');
 }
 const valid=await service.verifyWorker(reserve.token);
 const nearEnd=signCompatibleWorkerSession({...valid,exp:clock+DAY},secret);
 const upgradedReserve=await service.renewTeam(nearEnd);
 assert.equal(upgradedReserve.d1Session.expiresAt,clock+YEAR);
 const forged=signCompatibleWorkerSession({...valid,exp:clock+DAY,teamVersion:'different-generation'},secret);
 assert.equal((await service.renewTeam(forged)).ok,false);
 const preview=await service.issueStaffPreview(reserve.token,'doctor');
 assert.equal((await service.renewTeam(preview.token)).ok,false);
});
