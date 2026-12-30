import {assignEducatorRooms} from './educator-room-assignment.mjs';
import express from 'express';
import path from 'node:path';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
// PostgreSQL is the only database connector accepted by the NEXT runtime.
// Only retry known transient failures in pre-readiness, idempotent database work.
// Configuration, authentication and schema-contract errors remain fail-closed.
function transientStartupError(error){
  const code=String(error?.code||'');
  return error?.retryable===true || /^08[A-Z0-9]{3}$/.test(code) ||
    ['ECONNREFUSED','ECONNRESET','EPIPE','ETIMEDOUT','EHOSTUNREACH','ENETUNREACH','EAI_AGAIN',
     '57P01','57P02','57P03','53300','40001','40P01','55P03','57014'].includes(code);
}
async function closeDatabaseDriver(driver) {
  const closer=typeof driver?.close==='function' ? ()=>driver.close()
    :typeof driver?.destroy==='function' ? ()=>driver.destroy():null;
  if(!closer)return;
  let timer;
  try{
    await Promise.race([
      Promise.resolve().then(closer).catch(()=>{}),
      new Promise(resolve=>{
        timer=setTimeout(resolve,3000);
        timer.unref?.();
      })
    ]);
  }finally{if(timer)clearTimeout(timer);}
}
import {createDoctorsRoster} from './doctors-roster.mjs';
import {createGreenwoodSource} from './doctors-greenwood.mjs';
import {createPsychologyConsultations} from './psychology-consultations.mjs';
import {createDoctorsLocalDates} from './doctors-local-dates.mjs';
import {createDoctorsDiskRead} from './doctors-disk-read.mjs';
import {createDoctorsDocuments} from './doctors-documents.mjs';
import {createDoctorsPhysicianStore} from './doctors-local-physician.mjs';
import {createDocumentCache} from './doctors-document-cache.mjs';
import {createGroupTherapySchedule} from './group-therapy-schedule.mjs';
import {createWardCalendar} from './ward-calendar.mjs';
import {prepareDoctorWriteGeneration} from './doctors-write-generation.mjs';
import {createDoctorsRouter} from './doctors-router.mjs';
import {createDoctorsHistory} from './doctors-history.mjs';
import {createAnnualFinance} from './doctors-annual-finance.mjs';
import {createSessionService,configuredStaffRoles,isSpecialist} from './session-auth.mjs';
import {prepareTeamAuth,wrapTeamSessions} from './team-auth.mjs';
import {createCurrentParentReportReader} from './current-parent-report-reader.mjs';
import {prepareCurrentChildSchema} from './current-child-schema.mjs';
import {createCurrentReportSubmissionService} from './current-report-submission-service.mjs';
import {createCurrentEducatorDashboardStore} from './current-educator-dashboard.mjs';
import {createCurrentEducatorRosterStore} from './current-educator-roster.mjs';
import {createCurrentEducatorReportEditsStore} from './current-educator-report-edits.mjs';
import {createCurrentReportHistoryReview} from './current-report-history-review.mjs';
import {createCurrentParentRegistrationService} from './current-parent-registration.mjs';
import {createChatStore} from './chat-store.mjs';
import {createChatOperations} from './chat-operations.mjs';
import {createNameVariantsStore} from './name-variants-store.mjs';
import {createPushService} from './push-service.mjs';
import {verifyVapidKeyPair} from './push-continuity.mjs';
import {createParentPasskeyService} from './parent-passkeys.mjs';
import {createParentAccessService} from './parent-access.mjs';
import {createParentDeletionService} from './parent-deletion.mjs';
import {createParentDirectory} from './parent-directory.mjs';
import {createMediaService} from './media-service.mjs';
import {createNextLabRouter} from './api-router.mjs';
import {createLegacyBridge} from './legacy-bridge.mjs';
import {createMigrationImportRouter} from './migration-import-router.mjs';
import {schemaMatches} from '../src/schema-contract.mjs';

const ROOT=fileURLToPath(new URL('../../../',import.meta.url));
const require=createRequire(import.meta.url);
const phone10=value=>String(value||'').replace(/\D/g,'').slice(-10);
const PHONE=/^\d{10}$/;
const PUBLIC_ASSETS=[
  '/favicon.ico','/apple-touch-icon.png','/apple-touch-icon2.png',
  '/manifest.json','/tutors-manifest.json','/sw.js'
];

function requireEnv(env) {
  // The PostgreSQL stand is opt-in and never falls back to a legacy proxy.
  if(env.MEDSI_NEXT_STAND!=='1' || env.MEDSI_NEXT_PG_ENABLED!=='1')
    throw new Error('PostgreSQL NEXT stand mode must be explicitly enabled.');
  const fields=env.ADMINISTRATOR_LOGIN&&String(env.ADMINISTRATOR_PASSWORD||'').length>=12?['NEXT_SESSION_SECRET']:['NEXT_SESSION_SECRET','NEXT_TUTOR_LOGIN','NEXT_TUTOR_PASSWORD','NEXT_TUTOR_VERSION'];
  for(const field of fields){
    if(!String(env[field]||'').trim())throw new Error('NEXT stand missing '+field);
  }
  if(String(env.NEXT_SESSION_SECRET).length<32)throw new Error('NEXT session secret must be at least 32 characters.');
}
// Disabled by default; enable only after clinical identity and push capture audit.
// A partial config is unsafe: it would silently log out some existing devices.
export function readLegacyAuthConfig(env) {
  if(env.MEDSI_NEXT_LEGACY_AUTH_ENABLED!=='1')return {};
  const fields=[
    'NEXT_LEGACY_D1_SESSION_SECRET','NEXT_LEGACY_TUTOR_LOGIN',
    'NEXT_LEGACY_TUTOR_PASSWORD','NEXT_LEGACY_TUTOR_VERSION'
  ];
  if(fields.some(field=>!String(env[field]||'').trim()) ||
     String(env.NEXT_LEGACY_D1_SESSION_SECRET).length<32) {
    throw new Error('Incomplete legacy identity migration credentials.');
  }
  return {
    legacyWorkerSecret:env.NEXT_LEGACY_D1_SESSION_SECRET,
    legacyTutor:{login:env.NEXT_LEGACY_TUTOR_LOGIN,
      password:env.NEXT_LEGACY_TUTOR_PASSWORD,
      version:env.NEXT_LEGACY_TUTOR_VERSION}
  };
}
// Read-only schema probe for the isolated test stand.
// LIMIT 0 validates table/column resolution without reading patient rows.
export async function checkNextTestSchema(sql) {
  if(typeof sql!=='function')throw new Error('PostgreSQL query adapter unavailable.');
  const [[tables],[indexes],[otherRelations]] = await Promise.all([
    sql`SELECT table_name FROM information_schema.tables
      WHERE table_schema='public' AND table_type='BASE TABLE'`,
    sql`SELECT indexname FROM pg_indexes WHERE schemaname='public'`,
    sql`SELECT count(*)::integer AS n FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname NOT IN ('public','pg_catalog','information_schema')
        AND n.nspname NOT LIKE 'pg_toast%'
        AND n.nspname NOT LIKE 'pg_temp_%'
        AND n.nspname NOT LIKE 'pg_toast_temp_%'
        AND c.relkind IN ('r','p','v','m','S','f','i','I')`
  ]);
  if(!schemaMatches(tables.map(row=>row.table_name),
      indexes.map(row=>row.indexname),otherRelations[0]?.n)){
    throw new Error('PostgreSQL schema does not match the approved 27-table contract.');
  }
  return {ok:true};
}

export async function checkCurrentChildSchema(sql) {
  // Read-only column probe, no patient rows, before enabling the new backend.
  const [columns]=await sql`SELECT table_name,column_name FROM information_schema.columns
    WHERE table_schema=${'public'} AND table_name IN
      (${'children'},${'parent_profiles'},${'parent_current_reports'},
       ${'parent_report_history'},${'raw_reports'},${'report_publication_head'})`;
  const keys=new Set(columns.map(c=>c.table_name+'.'+c.column_name));
  for(const item of ['children.child_id','parent_profiles.child_id',
    'parent_current_reports.child_id','parent_report_history.child_id',
    'raw_reports.publication_id','report_publication_head.publication_id']){
    if(!keys.has(item))throw new Error('Current-child schema incomplete.');
  }
  return {ok:true};
}
export function createNextServices({sql,env=process.env,team=null}) {
  requireEnv(env);
  // Only registered-child identity is used by live routes. The former
  // admission-based services are retained in source temporarily for older
  // test fixtures but never instantiated by this server.
  const authEnv=team?.authEnv||env;
  const legacySessions=createSessionService({
    sql,secret:env.NEXT_SESSION_SECRET,login:authEnv.NEXT_TUTOR_LOGIN,
    password:authEnv.NEXT_TUTOR_PASSWORD,tutorVersion:authEnv.NEXT_TUTOR_VERSION,
    currentChildMode:true,staffCredentials:configuredStaffRoles(authEnv),...readLegacyAuthConfig(authEnv)
  });
  const sessions=team?wrapTeamSessions(legacySessions,team,env):legacySessions;
  const reportReader=createCurrentParentReportReader(sql);
  // Disabled push means no new queue rows. Reports and chats still save normally.
  const queuePush=shouldDispatchPush(env);
  const reports=createCurrentReportSubmissionService(sql,{queuePush});
  const chatOperations=createChatOperations(sql),chatStore=createChatStore(sql,{queuePush});
  const dashboard=createCurrentEducatorDashboardStore(sql);
  const nameVariants=createNameVariantsStore(sql);
  const reportEdits=createCurrentEducatorReportEditsStore(sql);
  const reportHistoryReview=createCurrentReportHistoryReview(sql);
  const push=createPushService({sql,env,authorizeStaffGrant:sessions.authorizeStaffGrant});
  const parentRegistration=createCurrentParentRegistrationService({sql,sessions});
  const parentAccess=createParentAccessService({sql,sessions});
  const parentDirectory=createParentDirectory({sql});
  const storage=require('../../../lib/s3-storage.js');
  const greenwood=createGreenwoodSource({...env,DOCTORS_GREENWOOD_DISCHARGE_COLUMN:'I'});
  const source=createDoctorsRoster(sql,env,{greenwood});
  const doctorsDiskRead=createDoctorsDiskRead({env,listPatients:source.current,nameVariants,sql,storage});
  const groupTherapy=createGroupTherapySchedule({sql,env});
  const wardCalendar=createWardCalendar(sql,{groupTherapy});
  const doctorsPlans=createDoctorsLocalDates({sql,greenwood,listPatients:source.current,diskRead:doctorsDiskRead});
  const consultations=createPsychologyConsultations(env);
  const doctorsRoster=createDoctorsRoster(sql,env,{greenwood,plans:doctorsPlans,consultations});
  const doctorsDocuments=createDoctorsDocuments({env,physicianStore:createDoctorsPhysicianStore({sql}),persistence:createDocumentCache({sql,env}),listPatients:source.current,listActivePatients:doctorsRoster.currentVisible,nameVariants,diskRead:doctorsDiskRead,getPatientDates:(p,display)=>doctorsPlans.dates(p.id,p,display)});
  const roster=createCurrentEducatorRosterStore(sql,{roomAssignments:async children=>{
    const options={requireHealthy:true,cacheOnly:true};
    const [patients,visible]=await Promise.all([source.current(options),doctorsRoster.currentVisible(options)]);
    return assignEducatorRooms(children,patients,new Set(visible.map(p=>p.id)),doctorsDocuments.roomNumberFor);
  }});
  const doctorsHistory=createDoctorsHistory({sql,env,roster:doctorsRoster,source,documents:doctorsDocuments,consultations,rosterVersion:()=>greenwood.diagnostics().lastComplete});
  const doctorsAnnualFinance=createAnnualFinance({env,nameVariants,sql});
  greenwood.onBeforeRemoval(doctorsHistory.captureBeforeRemoval);
  const parentDeletion=createParentDeletionService({sql,currentChildMode:true,doctorsRoster,
    enabled:env.MEDSI_NEXT_DELETION_ENABLED==='1',
    removeMedia:async key=>{
      if(!storage.configured)throw new Error('Private S3 storage is not configured.');
      if(!await storage.removeChatObject(key))throw Error('S3_MEDIA_CLEANUP_FAILED');
    }
  });
  const passkeys=env.PARENT_PASSKEY_RP_ID&&env.PARENT_PASSKEY_ORIGIN
    ?createParentPasskeyService({sql,sessions,env})
    :Object.fromEntries(['authenticationOptions','authenticationVerify','hasPasskey',
       'registrationOptions','registrationVerify'].map(method=>[method,
      async()=>{throw new Error('Passkeys unavailable until origin and RP ID are configured.');}]));
  const media=createMediaService({sql,sessions,secret:env.NEXT_SESSION_SECRET,
    storage,currentChildMode:true});
  const dbHealth=async()=>{await sql`SELECT 1 AS connected`;};
  const dbSchemaHealth=()=>checkCurrentChildSchema(sql);
  return {sessions,reportReader,reports,chatOperations,chatStore,dashboard,roster,
    nameVariants,reportEdits,reportHistoryReview,push,parentRegistration,parentAccess,parentDirectory,parentDeletion,passkeys,dbHealth,dbSchemaHealth,media,sql,storage,doctorsDiskRead,doctorsDocuments,doctorsHistory,doctorsAnnualFinance,doctorsPlans,doctorsRoster,groupTherapy,wardCalendar,consultations};
}

// Fail closed. Deployments must never replay dormant push queues merely
// because VAPID credentials were already configured.
// Do not silently accept an enabled flag when there is no usable VAPID
// identity. Public/private mismatch makes browser subscriptions undeliverable.
export function pushReadiness(env={}) {
  if(env.MEDSI_NEXT_PUSH_DISPATCH_ENABLED!=='1')return 'DISABLED';
  if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY||!env.VAPID_SUBJECT)
    return 'MISSING_VAPID';
  if(!verifyVapidKeyPair(env.VAPID_PUBLIC_KEY,env.VAPID_PRIVATE_KEY))
    return 'VAPID_KEY_PAIR_MISMATCH';
  if(!/^(mailto:|https:\/\/)/i.test(String(env.VAPID_SUBJECT)))
    return 'VAPID_SUBJECT_INVALID';
  return 'READY';
}
export function shouldDispatchPush(env={}) {
  return pushReadiness(env)==='READY';
}

function handler(fn) {
  return async(req,res)=>{
    try {
      const result=await fn(req,res);
      if(!res.headersSent&&result!==undefined)res.json(result);
    }catch(error) {
      const message=String(error?.message||'');
      const unauthorized=/^Unauthorized/.test(message);
      const expired=error?.code==='PUSH_SUBSCRIPTION_EXPIRED';
      const forbidden=/^(Forbidden|Subscription belongs)/.test(message);
      const subscriptionAccountMismatch=message.startsWith('Subscription belongs');
      const userError=/^(Invalid |Unauthorized|Unsupported |Parent profile|Request |Forbidden|Subscription belongs)/.test(message);
      if(!res.headersSent)res.status(expired?409:unauthorized?401:forbidden?403:userError?400:503).json({
        ok:false,...(expired?{code:'PUSH_SUBSCRIPTION_EXPIRED'}:{}),
        ...(subscriptionAccountMismatch?{code:'PUSH_ACCOUNT_MISMATCH'}:{}),
        message:expired?'Подписка устарела, требуется обновление.':userError
          ?'Некорректный или недоступный запрос.':'Сервис временно недоступен.'
      });
    }
  };
}
export function createNextStandApp(services,{env=process.env,root=ROOT}={}) {
  requireEnv(env);
  const app=express();
  app.disable('x-powered-by');
  app.use((_req,res,next)=>{
    res.setHeader('cache-control','no-store');
    res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','no-referrer');
    next();
  });
  // Timeweb's liveness probe must not depend on an external database query.
  // This router is only installed after the protected services are initialized.
  // The separate /__health endpoint remains the PostgreSQL connectivity check.
  app.get('/health',(_req,res)=>{
    res.json({ok:true,service:'medsi-next',mode:'isolated',status:'ready'});
  });
  app.get('/__health',handler(async()=>{
    if(typeof services.dbHealth!=='function')throw new Error('PostgreSQL health probe unavailable.');
    await services.dbHealth();
    return {ok:true,service:'medsi-next',mode:'isolated',database:'reachable'};
  }));

  // Independent, read-only integration diagnostics; no names, paths, tokens
  // or workbook contents, and never part of Timeweb's liveness probe.
  app.get('/__group-therapy-health',async(_req,res)=>{
    try{
      if(typeof services.groupTherapy?.diagnostics!=='function')throw Error('Unavailable');
      const status=await services.groupTherapy.diagnostics();
      return res.json({ok:true,...status});
    }catch(_){return res.status(503).json({ok:false,status:'unavailable'});}
  });

  // Separate from /__health: DB connectivity can succeed even without schema.
  // No patient data, schema errors or query text are included in the response.
  app.get('/__schema-health',async(_req,res)=>{
    if(typeof services.dbSchemaHealth!=='function') {
      return res.status(503).json({ok:false,service:'medsi-next',
        mode:'isolated',schema:'unavailable',code:'PG_TEST_SCHEMA_UNAVAILABLE'});
    }
    try{
      await services.dbSchemaHealth();
      return res.json({ok:true,service:'medsi-next',mode:'isolated',
        schema:'reachable',checks:8});
    }catch(_){
      return res.status(503).json({ok:false,service:'medsi-next',
        mode:'isolated',schema:'unavailable',code:'PG_TEST_SCHEMA_NOT_READY'});
    }
  });

  const legacy=createLegacyBridge({
    sessions:services.sessions,reportReader:services.reportReader,
    chatOperations:services.chatOperations,reportSubmission:services.reports,
    parentRegistration:services.parentRegistration,parentAccess:services.parentAccess
  });
  app.use('/__migration/import',createMigrationImportRouter({sql:services.sql,storage:services.storage,env}));
  const staffLoginAttempts=new Map();
  app.post(['/__session/api','/__session/apps-script'],express.text({type:'*/*',limit:'64kb'}),handler(async req=>{
    let payload;
    try{payload=JSON.parse(String(req.body||''));}catch(_){throw new Error('Invalid legacy payload.');}
    if(payload?.action!=='api')throw new Error('Invalid legacy action.');
    if(['verifyStaffAccess','verifyTeamAccess','verifyTutorAccess'].includes(payload.method)){
      if(req.get('sec-fetch-site')==='cross-site')throw Error('Unauthorized.');
      const now=Date.now(),key=String(req.ip||req.socket?.remoteAddress||'unknown');
      for(const [k,v] of staffLoginAttempts)if(v.until<=now)staffLoginAttempts.delete(k);
      if(!staffLoginAttempts.has(key)&&staffLoginAttempts.size>=5000)return {ok:true,result:{ok:false,message:'Повторите вход через минуту.'}};
      const limit=staffLoginAttempts.get(key)||{until:now+60000,count:0};staffLoginAttempts.set(key,limit);
      if(++limit.count>15)return {ok:true,result:{ok:false,message:'Повторите вход через минуту.'}};
    }
    if(['teamProfiles','teamProfileSave','teamLegacyRevoke'].includes(payload.method)&&req.get('sec-fetch-site')==='cross-site')throw Error('Unauthorized.');
    return {ok:true,result:await legacy(payload.method,payload.args||[])};
  }));
  if(!services.media?.grantCookie||!services.media?.upload||!services.media?.open){
    throw new Error('Protected media backend must be present before standing up the app.');
  }
  app.use('/lab',services.media.grantCookie,createNextLabRouter(services));

  // Web Push is authorized at this same origin. The legacy push worker is
  // deliberately never contacted in isolated stand mode.
  const push=express.Router();
  push.use(express.text({type:'*/*',limit:'64kb'}));
  async function pushAuth(payload) {
    if(payload.role==='parent'){
      const phone=phone10(payload.phone);
      const auth=await services.sessions.verifyWorker(String(payload.parentSession||''));
      if(!PHONE.test(phone)||!auth||auth.role!=='parent'||auth.phone10!==phone||auth.preview) {
        throw new Error('Unauthorized.');
      }
      return {role:'parent',phone10:phone};
    }
    if(payload.role==='educator'){
      if(payload.staffSession){
        const auth=await services.sessions.verifyWorker(String(payload.staffSession));
        if(isSpecialist(auth?.role)&&!auth.preview)return {role:'educator',phone10:'',staffGrant:{role:auth.role,...(auth.teamProfile?{teamProfile:auth.teamProfile,teamVersion:auth.teamVersion}:{})}};
        throw new Error('Unauthorized.');
      }
      if(await services.sessions.verifyTutor(String(payload.tutorToken||''))){
        const auth=await services.sessions.verifyWorker(String(payload.tutorToken||''));
        return {role:'educator',phone10:'',...(auth?.teamProfile?{staffGrant:{role:auth.role,teamProfile:auth.teamProfile,teamVersion:auth.teamVersion}}:{})};
      }
    }
    throw new Error('Unauthorized.');
  }
  const parsePayload=req=>{
    let data;
    try{data=JSON.parse(String(req.body||'{}'));}catch(_){throw new Error('Invalid push payload.');}
    return data;
  };
  push.post('/subscribe',handler(async req=>{
    const data=parsePayload(req),auth=await pushAuth(data);
    return services.push.subscribe({...auth,subscription:data.subscription});
  }));
  push.post('/unsubscribe',handler(async req=>{
    const data=parsePayload(req),auth=await pushAuth(data);
    return services.push.unsubscribe({...auth,endpoint:data.endpoint,reason:data.reason});
  }));
  app.use('/push',push);
  // Media is private: chat headers authorize upload; short-lived HttpOnly
  // cookie + active chat-message ownership authorizes browser image loading.
  app.post('/chat-upload',handler((req,res)=>services.media.upload(req,res)));
  app.get('/media/s3/:key',handler((req,res)=>services.media.open(req,res)));
  app.all('/media/*path',(_req,res)=>res.status(404).end());
  app.all(['/lab/bot-log','/__bot-log-view'],(_req,res)=>res.status(410).json({ok:false}));

  // Replace the hard-coded old VAPID public key at runtime. Never send a
  // secret or VAPID private key in a browser script.
  app.get('/notify-client.js',handler(async (_req,res)=>{
    const script=await readFile(path.join(root,'notify-client.js'),'utf8');
    const pub=String(env.VAPID_PUBLIC_KEY||'');
    // A missing current VAPID configuration must never expose a stale
    // hard-coded key from the previous push infrastructure.
    const updated=script.replace(/const VAPID_PUBLIC_KEY = '[^']*';/,
      'const VAPID_PUBLIC_KEY = '+JSON.stringify(pub)+';');
    res.type('application/javascript').send(updated);
  }));
  // Initial HTML must declare the correct PWA before the browser parses it.
  // Manifests contain public app metadata only; role credentials are checked by
  // session-auth, not by the ability to install a shortcut.
  const staffApps=Object.freeze({
    educator:{url:'/tutors',id:'/tutors',manifest:'/tutors-manifest.json',name:'Воспитатели'},
    doctor:{url:'/doctors',id:'/doctors',manifest:'/doctors-manifest.json',name:'Врачи'},
    psychologist:{url:'/psychology',id:'/psychology',manifest:'/psychology-manifest.json',name:'Психологи'},
    administrator:{url:'/admin',id:'/administrator',manifest:'/admin-manifest.json',name:'Администратор'},
    team:{url:'/team',id:'/team',manifest:'/team-manifest.json',name:'Команда'}
  });
  const staffManifest=role=>handler(async(_req,res)=>{
    const entry=staffApps[role];
    const base=JSON.parse(await readFile(path.join(root,'tutors-manifest.json'),'utf8'));
    return res.type('application/manifest+json').send({...base,
      id:entry.id,start_url:entry.url,scope:entry.url,
      description:'Защищённая панель Медси: '+entry.name});
  });
  for(const role of Object.keys(staffApps))app.get(staffApps[role].manifest,staffManifest(role));
  app.get('/staff-manifest.json',(req,res)=>{
    const role=String(req.query.role||'');
    if(!Object.hasOwn(staffApps,role))return res.status(404).end();
    return staffManifest(role)(req,res);
  });
  const send=(file)=> (_req,res)=>res.sendFile(path.join(root,file));
  const sendStaff=role=>handler(async(_req,res)=>{
    const entry=staffApps[role];
    const html=await readFile(path.join(root,'tutors.html'),'utf8');
    const page=html.replace('href="/tutors-manifest.json"','href="'+entry.manifest+'"');
    return res.type('html').send(page);
  });
  app.get(['/','/index.html'],send('index.html'));
  app.get(['/team','/team/','/team.html'],sendStaff('team'));
  app.get(['/tutors','/tutors/','/tutors.html'],sendStaff('educator'));
  app.get(['/admin','/admin/','/admin.html','/administrator','/administrator/','/administrator.html'],sendStaff('administrator'));
  app.use('/doctors/api',createDoctorsRouter(services,env));
  app.get(['/doctors','/doctors/','/doctors.html'],(req,res)=>{
    if(!(req.query.view==='patients'&&req.query.from==='tutors'))
      return sendStaff('doctor')(req,res);
    return res.sendFile('doctors.html',{root});
  });
  app.use('/doctors',express.static(path.join(root,'doctors'),{index:false}));
  app.get(['/psychology','/psychology/','/psychology.html'],sendStaff('psychologist'));
  const opt={dotfiles:'ignore',index:false,etag:true,maxAge:0};
  for(const dir of ['parents','chat-overlay','tutors','psychology']){
    app.use('/'+dir,express.static(path.join(root,dir),opt));
  }
  app.get(PUBLIC_ASSETS,express.static(root,opt));
  app.use((_req,res)=>res.status(404).end());
  return app;
}

// This is a stand-only bootstrap listener. Timeweb scans for an open port
// while PostgreSQL connectivity is being checked, so the port must
// open before any network I/O. All data routes fail closed until NEXT is ready.
export async function startIsolatedStand(env=process.env,{
  connect,
  prepareChildSchema=prepareCurrentChildSchema,
  verifyChildSchema=checkCurrentChildSchema,
  makeServices=createNextServices,
  makeApp=createNextStandApp,
  externalServer=null,
  installHandler=null,
  startupRetryMs=2000
}={}) {
  if(env.MEDSI_NEXT_STAND!=='1' || env.MEDSI_NEXT_PG_ENABLED!=='1' || typeof connect!=='function') {
    throw new Error('PostgreSQL NEXT stand mode and connector must be explicitly enabled.');
  }
  const state={phase:'connecting',code:'POSTGRES_CONNECT_PENDING'};
  let backend=null,driver=null,ticker=null,stopped=false,working=false,startupTimer=null,startupAttempts=0;
  const app=express();
  app.disable('x-powered-by');
  app.use((_req,res,next)=>{
    res.setHeader('cache-control','no-store');
    res.setHeader('x-content-type-options','nosniff');
    res.setHeader('referrer-policy','no-referrer');
    next();
  });
  app.get('/__health',(req,res)=>{
    if(backend)return backend(req,res);
    return res.status(503).json({
      ok:false,service:'medsi-next',mode:'isolated',
      database:'unavailable',phase:state.phase,code:state.code
    });
  });
  app.use((req,res,next)=>{
    if(backend)return backend(req,res,next);
    // The platform probes HTTP / while discovering a newly created stand.
    // A safe 200 placeholder signals a live Node.js process; /__health
    // continues to return a truthful 503 until PostgreSQL and services are ready.
    if(req.method==='GET' && (req.path==='/'||req.path==='/index.html')) {
      return res.status(200).type('text/plain; charset=utf-8')
        .send('Medsi NEXT test stand online. Database status: '+state.code);
    }
    return res.status(503).json({
      ok:false,code:'NEXT_STAND_NOT_READY',phase:state.phase
    });
  });
  const port=Number(env.PORT??3000);
  // In Timeweb, the dependency-free CommonJS bootstrap has already bound
  // the port. Attach the protected Express router to that SAME server.
  if(Boolean(externalServer)!==Boolean(installHandler)){
    throw new Error('NEXT standalone HTTP handoff must be complete.');
  }
  const server=externalServer||app.listen(port,'0.0.0.0',()=>{
    console.log('MEDSI_NEXT_STAND_HTTP_LISTENING');
  });
  if(externalServer)installHandler(app);
  let doctorsDiskRead,doctorsDocuments,doctorsHistory,groupTherapy;
  const releaseDriver=async()=>{const current=driver;driver=null;await closeDatabaseDriver(current);};
  const shutdown=async()=>{
    stopped=true;
    if(startupTimer){clearTimeout(startupTimer);startupTimer=null;}
    doctorsDiskRead?.stop();doctorsDocuments?.stop();doctorsHistory?.stop();groupTherapy?.stop();
    if(ticker)clearInterval(ticker);
    await new Promise(resolve=>server.close(resolve));
    await releaseDriver();
  };
  process.once('SIGTERM',()=>{void shutdown().then(()=>process.exit(0));});
  process.once('SIGINT',()=>{void shutdown().then(()=>process.exit(0));});

  const initializeAttempt=async()=>{
    if(stopped||backend)return;
    state.phase='connecting';
    const startedAt=Date.now();
    const stage=code=>{state.code=code;console.log('MEDSI_NEXT_STARTUP_STAGE',code,'elapsed_ms='+Math.max(0,Date.now()-startedAt));};
    let connection=null;
    try{
      requireEnv(env);
      stage('POSTGRES_CONNECT_PENDING');
      connection=await connect(env);
      if(stopped){
        await closeDatabaseDriver(connection?.driver);
        return;
      }
      driver=connection.driver;
      // Make report ownership available via child_id, then retire the old
      // hospital schema where possible. No clinical report data is deleted.
      stage('CURRENT_CHILD_COLUMNS_PENDING');
      const prepared=await prepareChildSchema(connection.sql);
      if(stopped)return;
      await verifyChildSchema(connection.sql);
      if(stopped)return;
      console.log('MEDSI_CURRENT_CHILD_COLUMNS_READY');
      if(prepared?.deferred)console.warn('MEDSI_ADMISSIONS_RETIREMENT_DEFERRED');
      else if(prepared?.ok)console.log('MEDSI_ADMISSIONS_RETIREMENT_COMPLETE');
      stage('NEXT_SERVICES_PENDING');
      const team=makeServices===createNextServices?await prepareTeamAuth(connection.sql,env):null;
      if(stopped)return;
      // The production write generation is persisted before starting the disk worker.
      // No environment mutation, and no dependence on the retired rollout flag.
      const generation=makeServices===createNextServices?await prepareDoctorWriteGeneration(connection.sql,env):null;
      if(stopped)return;
      const runtimeEnv=generation?{...env,DOCTORS_DISK_WRITE_EPOCH: generation}:env;
      const services=makeServices({sql:connection.sql,env:runtimeEnv,team});
      stage('NEXT_ROUTER_PENDING');
      const actualApp=makeApp(services,{env});
      // Backend only becomes visible once its entire security middleware,
      // sessions, and routes have been constructed successfully.
      backend=actualApp;
      state.phase='ready';
      state.code='READY';
      console.log('MEDSI_NEXT_STAND_READY','elapsed_ms='+Math.max(0,Date.now()-startedAt));
      doctorsDiskRead=services.doctorsDiskRead;
      void Promise.resolve().then(()=>doctorsDiskRead?.start()).catch(()=>console.warn('MEDSI_DOCTORS_SYNC_START_FAILED'));
      doctorsDocuments=services.doctorsDocuments;
      void Promise.resolve().then(()=>doctorsDocuments?.start()).catch(()=>console.warn('MEDSI_DOCUMENT_SYNC_START_FAILED'));
      doctorsHistory=services.doctorsHistory;
      void Promise.resolve().then(()=>doctorsHistory?.start()).catch(()=>console.warn('MEDSI_PATIENT_HISTORY_START_FAILED'));
      setTimeout(()=>{if(!stopped)void Promise.resolve().then(()=>services.doctorsAnnualFinance?.summary()).catch(()=>console.warn('MEDSI_ANNUAL_FINANCE_START_FAILED'));},180000).unref?.();
      groupTherapy=services.groupTherapy;
      void Promise.resolve().then(()=>groupTherapy?.start()).catch(()=>console.warn('MEDSI_THERAPY_SYNC_START_FAILED'));
      void Promise.resolve().then(()=>services.consultations?.refresh()).catch(()=>console.warn('MEDSI_PSYCHOLOGY_CONSULTATIONS_UNAVAILABLE'));
      // Report the catalog-only schema check even if the public endpoint is unreachable.
      if(typeof services.dbSchemaHealth==='function'){
        void Promise.resolve().then(()=>services.dbSchemaHealth()).then(
          ()=>console.log('MEDSI_NEXT_SCHEMA_READY'),
          async()=>{
            try{
              const [rows]=await connection.sql`
                SELECT count(*)::integer AS relation_count
                FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname NOT IN ('pg_catalog','information_schema')
                  AND n.nspname NOT LIKE 'pg_toast%'
                  AND n.nspname NOT LIKE 'pg_temp_%'
                  AND c.relkind IN ('r','p','v','m','S','f','i','I')
              `;
              const count=rows[0]?.relation_count;
              if(Number.isSafeInteger(count)&&count>=0){
                console.warn('MEDSI_NEXT_SCHEMA_NOT_READY relation_count='+count);
                return;
              }
            }catch(_){
              // Never write database error details to the application log.
            }
            console.warn('MEDSI_NEXT_SCHEMA_CATALOG_UNAVAILABLE');
          }
        );
      }
      const pushState=pushReadiness(env);
      const dispatchPush=pushState==='READY';
      // Safe operational codes only: no patient details, subscription endpoints
      // or private keys are ever written to the Timeweb log.
      console.log('MEDSI_PUSH_READINESS_'+pushState);
      if(dispatchPush&&typeof services.push?.subscriptionCounts==='function'){
        void services.push.subscriptionCounts().then(counts=>{
          console.log('MEDSI_PUSH_ENABLED_SUBSCRIPTIONS educator='+counts.educator+
            ' parent='+counts.parent);
          if(!counts.educator)console.warn('MEDSI_PUSH_NO_EDUCATOR_SUBSCRIPTIONS');
          if(!counts.parent)console.warn('MEDSI_PUSH_NO_PARENT_SUBSCRIPTIONS');
        },()=>console.warn('MEDSI_PUSH_SUBSCRIPTION_COUNTS_UNAVAILABLE'));
      }
      const processDeletion=env.MEDSI_NEXT_DELETION_ENABLED==='1';
      if(dispatchPush||processDeletion){
        let lastMediaSweep=0,sweepingMedia=false;
        const runBackgroundJobs=async()=>{
          if(working||stopped)return;
          working=true;
          try{
            if(dispatchPush){
              // Never flood all devices after an outage or a new deployment.
              // Historical queue rows are marked expired, never sent.
              try{await services.push.expireStale(80)}
              catch(_){console.warn('MEDSI_PUSH_EXPIRE_STALE_FAILED')}
              const ids=await services.push.pendingEvents(12);
              for(const id of ids){
                if(stopped)break;
                try{await services.push.deliverEvent(id)}
                catch(_){console.warn('MEDSI_PUSH_EVENT_PROCESSING_FAILED')}
              }
            }
            if(processDeletion){
              const cleanup=await services.parentDeletion.processNext();
              if(cleanup.ok===false)console.warn('NEXT_PARENT_DELETION_RETRY_REQUIRED');
              // The bounded sweep is independent of push/deletion processing.
              // Only one sweep per instance; row locks protect across replicas.
              if(!sweepingMedia&&Date.now()-lastMediaSweep>=60*60*1000&&typeof services.media.sweepAbandoned==='function'){
                sweepingMedia=true;lastMediaSweep=Date.now();
                void services.media.sweepAbandoned().catch(()=>console.warn('NEXT_MEDIA_SWEEP_RETRY_REQUIRED'))
                  .finally(()=>{sweepingMedia=false});
              }
            }
          }catch(_){
            console.warn('MEDSI_BACKGROUND_QUEUE_UNAVAILABLE');
          }finally{working=false;}
        };
        // Do not strand the first new message for a full 30-second tick.
        ticker=setInterval(runBackgroundJobs,10000);
        ticker.unref();
        setImmediate(runBackgroundJobs);
      }
    }catch(error){
      // No raw errors: they can contain connection strings or patient data.
      const msg=String(error?.message||'');
      const failedAt=state.code;
      const code=msg.includes('PostgreSQL NEXT stand mode') ||
        msg.includes('NEXT stand missing') ||
        msg.includes('NEXT session secret') ||
        msg.includes('stand mode and connector') ?'STAND_ENV_INVALID'
        :msg.includes('Incomplete legacy identity migration credentials')
        ?'STAND_LEGACY_AUTH_INVALID'
        :msg.includes('PostgreSQL TLS probe failed')?'POSTGRES_CONNECT_FAILED'
        :failedAt==='POSTGRES_CONNECT_PENDING'?'POSTGRES_CONNECT_FAILED'
        :failedAt==='CURRENT_CHILD_COLUMNS_PENDING'?'CURRENT_CHILD_SCHEMA_NOT_READY'
        :failedAt==='NEXT_SERVICES_PENDING'?'NEXT_SERVICES_INIT_FAILED'
        :failedAt==='NEXT_ROUTER_PENDING'?'NEXT_ROUTER_INIT_FAILED'
        :'NEXT_STARTUP_FAILED';
      state.phase='failed';
      state.code=code;
      console.error('MEDSI_NEXT_STAND_BOOT_FAILED:',code);
      // SQLSTATE is a fixed PostgreSQL category, never SQL or record contents.
      if(/^[0-9A-Z]{5}$/.test(String(error?.code||'')))
        console.error('MEDSI_NEXT_STARTUP_SQLSTATE_'+error.code);
      await releaseDriver();
      const retryableStage=['POSTGRES_CONNECT_PENDING','CURRENT_CHILD_COLUMNS_PENDING','NEXT_SERVICES_PENDING'].includes(failedAt);
      if(!stopped&&!backend&&retryableStage&&transientStartupError(error)){
        const delay=Math.min(30000,Math.max(1,startupRetryMs)*2**Math.min(startupAttempts++,4));
        console.warn('MEDSI_POSTGRES_STARTUP_RETRY delay_ms='+delay+' stage='+failedAt);
        startupTimer=setTimeout(()=>{startupTimer=null;void initializeAttempt()},delay);
        startupTimer.unref?.();
      }
    }
  };
  const initialize=initializeAttempt();
  return {app,server,get services(){return backend?true:null;},
    get status(){return {...state};},initialize,shutdown};
}
