import express from 'express';
import {createHmac, timingSafeEqual} from 'node:crypto';
import {createDoctorsRoster} from './doctors-roster.mjs';
import {createWardCalendar} from './ward-calendar.mjs';
import {isSpecialist,SESSION_YEAR_MS} from './session-auth.mjs';
import permissions from '../../../tutors/staff-permissions.js';
import {allowStaffPreviewDoctors} from './staff-preview-policy.mjs';

const COOKIE = 'medsi_doctor';
const SESSION_SECONDS = SESSION_YEAR_MS/1000;
const fail = (res,status,message) => res.status(status).json({ok:false,message});
function equal(a,b) {
  const first=Buffer.from(String(a)), second=Buffer.from(String(b));
  return first.length===second.length && timingSafeEqual(first,second);
}

export function createDoctorsRouter(services, env) {
  const router=express.Router();
  const login=env.NEXT_TUTOR_LOGIN || env.DOCTORS_LOGIN;
  const password=env.NEXT_TUTOR_PASSWORD || env.DOCTORS_PASSWORD;
  const legacyPair=services.sessions?.legacyDoctorPair||{login,password};
  const legacyAllowed=()=>services.sessions?.legacyAllowed?.()??true;
  const sign=expiry=>createHmac('sha256',env.NEXT_SESSION_SECRET)
    .update(JSON.stringify(['doctor',legacyPair.login,legacyPair.password,expiry])).digest('base64url');
  const roster=services.doctorsRoster || createDoctorsRoster(services.sql,env);
  const calendar=services.wardCalendar||(services.sql?.begin?createWardCalendar(services.sql):null);
  const run=fn=>async(req,res)=>{
    try {const result=await fn(req,res);if(!res.headersSent)return res.json(result);}
    catch {if(!res.headersSent)return fail(res,503,'Сервис временно недоступен.');}
  };
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.use(express.json({limit:'1mb'}));
  // Same-origin JSON only for state-changing routes, including session creation.
  router.use((req,res,next)=>{
    if(req.method==='POST' && (!req.is('application/json') || req.get('sec-fetch-site')==='cross-site'))
      return fail(res,403,'Запрос недоступен.');
    next();
  });
  const attempts=new Map();
  router.post('/login',async(req,res)=>{
    const now=Date.now();
    for(const [key,item] of attempts)if(item.expiry<=now)attempts.delete(key);
    const key=req.ip;
    if (!attempts.has(key) && attempts.size>=5000) return fail(res,429,'Повторите вход через минуту.');
    const attempt=attempts.get(key)||{count:0,expiry:now+60000};
    attempts.set(key,attempt);
    if(++attempt.count>15)return fail(res,429,'Повторите вход через минуту.');
    if (!login||!password||!await legacyAllowed()||!equal(req.body?.login,login) || !equal(req.body?.password,password))
      return fail(res,401,'Неверный логин или пароль.');
    attempts.delete(key);
    const expiry=String(now+SESSION_SECONDS*1000);
    res.cookie(COOKIE,expiry+'.'+sign(expiry),{path:'/doctors/api',httpOnly:true,
      secure:env.DOCTORS_LOCAL_HTTP!=='1',sameSite:'strict',maxAge:SESSION_SECONDS*1000});
    return res.json({ok:true});
  });

  // Read-only shortcut uses the same role-checked worker token as educator
  // chats. The old login-token header is retained only for cached clients.
  const educatorRead=fn=>async(req,res)=>{
    try{
      const token=String(req.get('X-Medsi-Chat-Session')||'');
      const legacy=String(req.get('X-Medsi-Tutor-Session')||'');
      const auth=token&&token.length<=8192&&services.sessions?.verifyWorker
        ?(await services.sessions.verifyWorker(token)||(allowStaffPreviewDoctors(req.method,req.path)?await services.sessions.verifyStaffPreview?.(token):null)):null;
      const allowed=token?auth?.role==='educator'&&!auth.preview:
        !!(legacy&&legacy.length<=8192&&services.sessions?.verifyTutor&&await services.sessions.verifyTutor(legacy));
      if(!allowed)return fail(res,401,'Войдите в панель воспитателей.');
      req.verifiedEducator=Boolean(auth?.role==='educator'&&!auth.preview);
      return res.json(await fn(req));
    }catch{return fail(res,503,'Сервис временно недоступен.');}
  };
  router.get('/educator-session',educatorRead(()=>({ok:true})));
  router.get('/educator-patients',educatorRead(async req=>({
    ok:true,
    patients:(await roster.list({refresh:req.query.refresh==='1',includeHidden:false,includeWalkPermissions:true}))
      .filter(patient=>!patient.hidden)
      .map(({id,childName,parents,admission,discharge,dischargeSource,eegPlanned,eegCompleted,neuroPlanned,neuroCompleted,walkAllowed,psychologySessions,psychologyStatus})=>({
        id,childName,parents:parents||[],admission,discharge,dischargeSource,eegPlanned:eegPlanned??null,
        eegCompleted:eegCompleted??null,eegEditable:eegPlanned===true&&!!admission,neuroPlanned:neuroPlanned??null,neuroCompleted:neuroCompleted??null,neuroEditable:neuroPlanned===true&&!!admission,walkAllowed:walkAllowed===true,walkEditable:true,editable:false,hideable:false,
        ...(req.verifiedEducator&&Array.isArray(psychologySessions)?{psychologySessions,...(psychologyStatus?{psychologyStatus}:{})}:{})
      }))
  })));

  const saveEeg=async(req,res,role)=>{
    if(!['doctor','administrator','educator'].includes(role))return fail(res,403,'Недостаточно прав.');
    const result=await roster.setEegCompleted(req.body?.patientId,req.body?.completed,role);
    return result.ok?res.json(result):fail(res,result.status,result.message);
  };
  router.post('/educator-eeg-completion',run(async(req,res)=>{
    const token=String(req.get('X-Medsi-Chat-Session')||'');
    const auth=token&&token.length<=8192?await services.sessions?.verifyWorker?.(token):null;
    if(auth?.role!=='educator'||auth.preview)return fail(res,401,'Войдите в панель воспитателей.');
    return saveEeg(req,res,'educator');
  }));
  const saveNeuro=async(req,res,role)=>{
    if(!['doctor','administrator','educator'].includes(role))return fail(res,403,'Недостаточно прав.');
    const result=await roster.setNeuroCompleted(req.body?.patientId,req.body?.completed,role);
    return result.ok?res.json(result):fail(res,result.status,result.message);
  };
  router.post('/educator-neuro-completion',run(async(req,res)=>{
    const token=String(req.get('X-Medsi-Chat-Session')||'');
    const auth=token&&token.length<=8192?await services.sessions?.verifyWorker?.(token):null;
    if(auth?.role!=='educator'||auth.preview)return fail(res,401,'Войдите в панель воспитателей.');
    return saveNeuro(req,res,'educator');
  }));
  const saveWalk=async(req,res,role)=>{
    if(!['doctor','administrator','educator'].includes(role))return fail(res,403,'Недостаточно прав.');
    const result=await roster.setWalkAllowed(req.body?.patientId,req.body?.allowed,role);
    return result.ok?res.json(result):fail(res,result.status,result.message);
  };
  router.post('/educator-walk-permission',run(async(req,res)=>{
    const token=String(req.get('X-Medsi-Chat-Session')||'');
    const auth=token&&token.length<=8192?await services.sessions?.verifyWorker?.(token):null;
    if(auth?.role!=='educator'||auth.preview)return fail(res,401,'Войдите в панель воспитателей.');
    return saveWalk(req,res,'educator');
  }));
  const calendarRun=(actor,action)=>async(req,res)=>{
    if(!calendar)return fail(res,503,'Календарь временно недоступен.');
    try{
      const result=action==='list'?await calendar.list(req.query.month):
        action==='save'?await calendar.save(req.body,actor):action==='shift-read'?await calendar.getShift(req.query.day):
        action==='shift-save'?await calendar.saveShift(req.body,actor):action==='staff'?await calendar.staffDirectory():await calendar.remove(req.body);
      return res.json(result);
    }catch(error){
      if(error?.message==='SHIFT_CONFLICT')return fail(res,409,'Список смены изменился. Закройте редактор и откройте его снова.');
      if(error?.message==='INVALID_SHIFT')return fail(res,400,'Проверьте дату и имена сотрудников.');
      if(error?.message==='CALENDAR_CONFLICT')return fail(res,409,'Событие изменилось. Обновите календарь.');
      if(/^INVALID_CALENDAR_/.test(error?.message||''))return fail(res,400,'Проверьте название и даты события.');
      return fail(res,503,'Календарь временно недоступен.');
    }
  };
  const educatorCalendar=action=>async(req,res)=>{
    try{
      const token=String(req.get('X-Medsi-Chat-Session')||'');
      const auth=token&&token.length<=8192?(await services.sessions?.verifyWorker?.(token)||(allowStaffPreviewDoctors(req.method,req.path)?await services.sessions?.verifyStaffPreview?.(token):null)):null;
      if(auth?.role!=='educator'||auth.preview)return fail(res,401,'Войдите в панель воспитателей.');
      return calendarRun('educator',action)(req,res);
    }catch{return fail(res,503,'Календарь временно недоступен.');}
  };
  router.get('/educator-calendar',educatorCalendar('list'));
  router.post('/educator-calendar',educatorCalendar('save'));
  router.post('/educator-calendar/delete',educatorCalendar('remove'));
  router.get('/educator-calendar/staff',educatorCalendar('staff'));
  router.get('/educator-calendar/shift',educatorCalendar('shift-read'));
  router.post('/educator-calendar/shift',educatorCalendar('shift-save'));

  router.use(async(req,res,next)=>{
    const staffToken=String(req.get('X-Medsi-Chat-Session')||'');
    if(staffToken){
      try{
        const worker=await services.sessions?.verifyWorker?.(staffToken);
        const preview=!worker&&allowStaffPreviewDoctors(req.method,req.path)?await services.sessions?.verifyStaffPreview?.(staffToken):null;
        const auth=worker||preview;
        if(!isSpecialist(auth?.role)||auth.preview)return fail(res,401,'Войдите в панель сотрудника.');
        req.staffRole=auth.role;req.staffPreview=Boolean(preview);
        // A server-verified administrator preview may read exactly its
        // selected role's historical data, never authenticate a write.
        req.canReadPatientHistory=['doctor','psychologist'].includes(auth.role);
        req.canReadPlanHistory=auth.role==='doctor';
        // Legacy doctor cookies may use the historical shared educator login.
        // Consultation details require an explicitly verified specialist or administrator role.
        req.canReadPsychologyCounts=['doctor','psychologist','administrator'].includes(auth.role);
        req.canReadPatientDocuments=['doctor','psychologist'].includes(auth.role);
        return next();
      }catch{return fail(res,503,'Сервис временно недоступен.');}
    }
    const token=req.get('cookie')?.split(/;\s*/u).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
    const [expiry,signature,extra]=String(token || '').split('.');
    if (!await legacyAllowed()||!legacyPair.login||!legacyPair.password||extra!==undefined || !/^\d{13}$/.test(expiry) || Number(expiry)<=Date.now() || !equal(signature,sign(expiry)))
      return fail(res,401,'Войдите в панель врачей.');
    req.staffRole='doctor';next();
  });

  router.get('/session',run(()=>({ok:true})));
  router.get('/calendar',(req,res)=>calendarRun(req.staffRole,'list')(req,res));
  router.post('/calendar',(req,res)=>calendarRun(req.staffRole,'save')(req,res));
  router.post('/calendar/delete',(req,res)=>calendarRun(req.staffRole,'remove')(req,res));
  router.get('/calendar/staff',(req,res)=>calendarRun(req.staffRole,'staff')(req,res));
  router.get('/calendar/shift',(req,res)=>calendarRun(req.staffRole,'shift-read')(req,res));
  router.post('/calendar/shift',(req,res)=>calendarRun(req.staffRole,'shift-save')(req,res));
  router.get('/diagnostics',run(()=>({ok:true,sync:services.doctorsPlans?.diagnostics()||null})));
  router.get('/patients',run(async(req)=>({ok:true,
    archiveAvailable:req.canReadPatientHistory===true&&services.doctorsHistory?.enabled===true,
    analyticsAvailable:req.canReadPlanHistory===true&&services.doctorsHistory?.enabled===true,
    patients:(await roster.list({refresh:req.query.refresh==='1',includeHidden:req.query.includeHidden==='1',includeSyncDiagnostics:req.staffRole==='administrator',includeWalkPermissions:req.canReadPsychologyCounts===true})).map(patient=>{
      const {eegPlanned,eegCompleted,neuroPlanned,neuroCompleted,walkAllowed,psychologySessions,psychologists,psychologyStatus,registryName,...base}=patient;
      const {syncIssue,diskWriteStatus,...visible}=base;
      const row=req.staffRole==='administrator'?{...base}:{...visible};
      if(req.canReadPsychologyCounts===true){
        const canMark=!req.staffPreview&&['doctor','administrator'].includes(req.staffRole)&&!patient.hidden;
        row.eegPlanned=eegPlanned??null;row.eegCompleted=eegCompleted??null;
        row.eegEditable=canMark&&eegPlanned===true&&!!patient.admission;
        row.neuroPlanned=neuroPlanned??null;row.neuroCompleted=neuroCompleted??null;
        row.neuroEditable=canMark&&neuroPlanned===true&&!!patient.admission;
        row.walkAllowed=walkAllowed===true;row.walkEditable=canMark;
      }
      if(!req.staffPreview&&req.canReadPsychologyCounts===true&&['doctor','administrator'].includes(req.staffRole)&&patient.hideable&&!patient.hidden){row.nameEditable=true;if(registryName)row.registryName=registryName;}
      if(req.staffPreview){row.editable=false;row.hideable=false;}
      if(req.canReadPatientDocuments===true&&services.doctorsDocuments?.enabled&&!patient.hidden)row.documentsAvailable=true;
      return req.canReadPsychologyCounts===true&&Array.isArray(psychologySessions)?{...row,psychologySessions,...(psychologyStatus?{psychologyStatus}:{})}:row;
    })
  })));
  router.get('/patient-history',run(async(req,res)=>{
    if(!req.canReadPatientHistory)return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsHistory?.enabled)return fail(res,503,'Архив временно недоступен.');
    return {ok:true,patients:await services.doctorsHistory.archive({clinical:req.canReadPatientDocuments===true}),importStatus:await services.doctorsHistory.importStatus?.()};
  }));
  router.get('/plan-history',run(async(req,res)=>{
    if(!req.canReadPlanHistory)return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsHistory?.enabled)return fail(res,503,'Аналитика временно недоступна.');
    return {ok:true,days:await services.doctorsHistory.analytics(),annual:services.doctorsAnnualFinance?.summary()??null};
  }));
  const historyDocument=async(req,res,read)=>{
    if(!req.canReadPatientHistory||!req.canReadPatientDocuments)return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsHistory?.enabled)return fail(res,503,'Архив временно недоступен.');
    const {patientId,documentId}=req.query;
    if(typeof patientId!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(patientId)||read&&(typeof documentId!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(documentId)))return fail(res,400,'Некорректный архивный документ.');
    const snapshot=read?await services.doctorsHistory.document(patientId,documentId):await services.doctorsHistory.inventory(patientId);
    if(!snapshot)return fail(res,404,'Снимок документа недоступен.');
    return read?{ok:true,document:snapshot}:{ok:true,...snapshot,doctorEditable:false};
  };
  router.get('/history-documents',run((req,res)=>historyDocument(req,res,false)));
  router.get('/history-document',run((req,res)=>historyDocument(req,res,true)));
  const documentAccess=async(req,res,read)=>{
    // Never use the historical shared doctor cookie for clinical files.
    if(req.canReadPatientDocuments!==true)return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsDocuments?.enabled)return fail(res,503,'Документы временно недоступны.');
    const {patientId,documentId}=req.query;
    if(typeof patientId!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(patientId))return fail(res,400,'Некорректный пациент.');
    const access=roster.documentAccess?await roster.documentAccess(patientId):null;
    const active=roster.documentAccess?Boolean(access):(await roster.list({includeHidden:false,requireHealthy:true})).some(p=>p.id===patientId&&!p.hidden);
    if(!active)return fail(res,404,'Пациент больше не в списке.');
    if(!read)return {ok:true,...await services.doctorsDocuments.list(patientId,access),doctorEditable:req.staffRole==='doctor'&&!req.staffPreview&&services.doctorsDocuments.physicianEditable===true};
    const doc=await services.doctorsDocuments.read(patientId,documentId,access);
    return doc?{ok:true,document:doc}:fail(res,409,'Документ изменился или не подтверждён. Обновите список документов.');
  };
  router.get('/patient-documents',run((req,res)=>documentAccess(req,res,false)));
  router.post('/patient-treating-doctor',run(async(req,res)=>{
    if(req.staffRole!=='doctor'||req.staffPreview||req.canReadPatientDocuments!==true)return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsDocuments?.physicianEditable)return fail(res,503,'Сохранение врача временно недоступно.');
    const {patientId,doctor}=req.body||{};
    if(typeof patientId!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(patientId))return fail(res,400,'Некорректный пациент.');
    const access=roster.documentAccess?await roster.documentAccess(patientId):null;
    const active=roster.documentAccess?Boolean(access):(await roster.list({includeHidden:false,requireHealthy:true})).some(p=>p.id===patientId&&!p.hidden);
    if(!active)return fail(res,404,'Пациент больше не в списке.');
    const result=await services.doctorsDocuments.savePhysician(patientId,doctor,access);
    return result.ok?res.json(result):fail(res,result.status,result.message);
  }));
  router.get('/patient-document',run((req,res)=>documentAccess(req,res,true)));
  router.post('/patient-name',run(async(req,res)=>{
    if(req.canReadPsychologyCounts!==true||!['doctor','administrator'].includes(req.staffRole))return fail(res,403,'Недостаточно прав.');
    const result=await roster.setPatientName(req.body?.patientId,req.body?.childName,req.staffRole);
    return result.ok?res.json(result):fail(res,result.status,result.message);
  }));
  router.post('/eeg-completion',run(async(req,res)=>{
    if(!req.canReadPsychologyCounts)return fail(res,403,'Недостаточно прав.');
    return saveEeg(req,res,req.staffRole);
  }));
  router.post('/neuro-completion',run(async(req,res)=>{
    if(!req.canReadPsychologyCounts)return fail(res,403,'Недостаточно прав.');
    return saveNeuro(req,res,req.staffRole);
  }));
  router.post('/walk-permission',run(async(req,res)=>{
    if(!req.canReadPsychologyCounts)return fail(res,403,'Недостаточно прав.');
    return saveWalk(req,res,req.staffRole);
  }));
  router.post('/discharge-suggestion',run(async(req,res)=>{
    if(req.staffRole!=='administrator')return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsPlans?.confirmSuggestion)return fail(res,503,'Подсказки временно недоступны.');
    const {patientId,date,revision}=req.body||{};
    const result=await services.doctorsPlans.confirmSuggestion(patientId,date,revision);
    return result.ok?result:fail(res,result.status,result.message);
  }));
  router.post('/discharge-retry',run(async(req,res)=>{
    if(req.staffRole!=='administrator')return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsPlans?.retry)return fail(res,503,'Синхронизация временно недоступна.');
    const result=await services.doctorsPlans.retry(req.body?.patientId);
    return result.ok?result:fail(res,result.status,result.message);
  }));
  router.post('/patient-visibility',async(req,res)=>{
    if(!permissions.can(req.staffRole,'discharge'))return fail(res,403,'Недостаточно прав.');
    try{
      const result=await roster.setHidden(req.body?.patientId,req.body?.hidden);
      return result.ok?res.json({ok:true}):fail(res,result.status,result.message);
    }catch{return fail(res,503,'Не удалось изменить список. Попробуйте ещё раз.');}
  });
  router.get('/phones',run(async()=>({ok:true,patients:(await roster.listBot()).map(({childId,...patient})=>patient)})));
  router.get('/reports',run((req,res)=>permissions.can(req.staffRole,'archive')?services.dashboard.readForEducator():fail(res,403,'Недостаточно прав.')));
  router.get('/parent-directory',run((req,res)=>permissions.can(req.staffRole,'directory')?services.parentDirectory.list():fail(res,403,'Недостаточно прав.')));
  router.post('/discharge',async(req,res)=>{
    if(!permissions.can(req.staffRole,'discharge'))return fail(res,403,'Недостаточно прав.');
    if(!services.doctorsPlans)return fail(res,503,'Сохранение дат временно недоступно.');
    try{
      const {patientId,date,revision,confirmConflict}=req.body||{};
      const result=await services.doctorsPlans.enqueue(patientId,date,revision,confirmConflict===true);
      if(!result.ok)return fail(res,result.status,result.message);
      return res.json(result);
    }catch{return fail(res,503,'Не удалось подтвердить сохранение даты.');}
  });
  router.post('/psychology',run(async (req,res)=>{
    if(!permissions.canSubmitReport(req.staffRole,'psychology'))return fail(res,403,'Недостаточно прав.');
    const {text,submissionId}=req.body || {};
    await services.reports.submit({kind:'psychology',rawText:text,submissionId,authorId:req.staffRole});
    return {ok:true,accepted:true,submissionId};
  }));
  return router;
}
