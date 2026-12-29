import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import AdmZip from 'adm-zip';
import express from 'express';
import pg from 'pg';
import {createPostgresSql} from '../src/connection.mjs';
import {createDoctorsDiskSnapshot,doctorRosterKey,doctorPatientKey} from '../app/doctors-disk-snapshot.mjs';
import {createDoctorsRouter} from '../app/doctors-router.mjs';
import {calendarDate,validateWardEvent,wardEventOccurrence,createWardCalendar,validateWardShift,defaultEducatorShifts,defaultStaffShifts} from '../app/ward-calendar.mjs';
import {createSessionService,signCompatibleWorkerSession} from '../app/session-auth.mjs';
import {createDoctorsPlans,selectCurrentPlans} from '../app/doctors-plans.mjs';
import {createDoctorsLocalDates} from '../app/doctors-local-dates.mjs';
import {createDoctorsDiskRead,candidateFolder,planIdentityHint,candidateRootPlan,choosePlanEeg,chooseReadOnlyPlan,nearAdmission,collectNestedPlans} from '../app/doctors-disk-read.mjs';
import {smartWritePolicy,repairableDischarge} from '../app/doctors-smart-write.mjs';
import {prepareDoctorWriteGeneration} from '../app/doctors-write-generation.mjs';
import {patientNameOptions,doctorNameParts,doctorNameOptions,createDoctorNameMatcher,resolveDoctorFolder,folderSurnameOptions} from '../app/doctors-names.mjs';
import {createDoctorsDisk,DOCTORS_TEST_ROOT,directDiskChild,validDiskRoot,diskVersion,verifyDiskBytes,testDiskWriteEnabled,diskWritePolicy,allowedPlanWritePath,allowedSmartPlanWritePath,MAX_PLAN_SUBFOLDER_DEPTH} from '../app/doctors-disk.mjs';
import {createGreenwoodSource,decodeGreenwood} from '../app/doctors-greenwood.mjs';
import {createDoctorsRoster,deletionNameMatch,uniqueDeletedPatient} from '../app/doctors-roster.mjs';
import {readPlanDates,readPlanClinicalSummary,repairPlanPeriod,repairPlanSurname,updatePlanDischarge,suggestDischargeMonth} from '../app/doctors-xlsx.mjs';
import {probeDoctorsDisk} from '../../../scripts/probe-doctors-disk.mjs';

const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SHEET='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function book(dates,patient='Тестов Пациент 15 лет'){
  const zip=new AdmZip();
  const add=(path,text)=>zip.addFile(path,Buffer.from(text));
  add('xl/workbook.xml',`<workbook xmlns="${SHEET}" xmlns:r="${REL}"><sheets><sheet name="ДЕТСКИЙ СТАЦИОНАР" r:id="rId1"/></sheets></workbook>`);
  add('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  add('xl/sharedStrings.xml',`<sst xmlns="${SHEET}"><si><t>${dates}</t></si></sst>`);
  add('xl/worksheets/sheet1.xml',`<worksheet xmlns="${SHEET}"><sheetData><row r="4"><c r="B4" t="inlineStr"><is><t>Дата, время:</t></is></c><c r="C4" s="1" t="s"><v>0</v></c><c r="G4" t="s"><v>0</v></c></row><row r="5"><c r="B5" t="inlineStr"><is><t>Ф.И.О. пациента, возраст:</t></is></c><c r="C5" t="inlineStr"><is><t>${patient}</t></is></c></row><row r="6"><c r="F6"><f>C6*D6</f><v>123</v></c></row></sheetData><mergeCells><mergeCell ref="C4:F4"/></mergeCells></worksheet>`);
  return zip.toBuffer();
}
test('Disk sandbox cannot be redirected to a clinical folder and verifies downloaded bytes',async()=>{
  const env={DOCTORS_DISK_ROOT:DOCTORS_TEST_ROOT,DOCTORS_DISK_WRITE_TEST_ROOT:DOCTORS_TEST_ROOT,DOCTORS_DISK_TEST_WRITE:'1'};
  assert.equal(testDiskWriteEnabled(env,{configured:true}),true);
  assert.equal(testDiskWriteEnabled({...env,DOCTORS_DISK_ROOT:'disk:/work',DOCTORS_DISK_WRITE_TEST_ROOT:'disk:/work'},{configured:true}),false);
  assert.equal(testDiskWriteEnabled(env,{configured:false}),false);
  assert.equal(validDiskRoot('disk:/'),true);
  assert.equal(validDiskRoot('disk://'),false);
  assert.equal(validDiskRoot('disk:/folder/'),false);
  assert.equal(directDiskChild('disk:/',{name:'Тестов Пациент',path:'disk:/Тестов Пациент'}),true);
  assert.equal(directDiskChild('disk:/',{name:'Тестов Пациент',path:'disk://Тестов Пациент'}),false);
  assert.equal(directDiskChild('disk:/',{name:'Тестов Пациент',path:'disk:/other/Тестов Пациент'}),false);
  assert.equal(testDiskWriteEnabled({...env,DOCTORS_DISK_ROOT:'disk:/',DOCTORS_DISK_WRITE_TEST_ROOT:'disk:/'},{configured:true}),false);
  assert.equal(validDiskRoot('disk:/test/../work'),false);
  assert.equal(directDiskChild(DOCTORS_TEST_ROOT,{name:'work',path:'disk:/work'}),false);
  assert.equal(directDiskChild(DOCTORS_TEST_ROOT,{name:'..',path:DOCTORS_TEST_ROOT+'/..'}),false);
  assert.equal(directDiskChild(DOCTORS_TEST_ROOT,{name:'Тестов Пациент',path:DOCTORS_TEST_ROOT+'/Тестов Пациент'}),true);
  const bytes=Buffer.from('synthetic');
  assert.equal(verifyDiskBytes(bytes,diskVersion({sha256:hash(bytes)})),true);
  assert.equal(verifyDiskBytes(Buffer.from('wrong'),hash(bytes)),false);
  assert.equal(diskVersion({sha256:'invalid'}),'');
  let calls=0;
  const disk=createDoctorsDisk('synthetic',async()=>{calls++;throw Error('Unexpected request');});
  await assert.rejects(disk.upload('disk:/work/child/plan.xlsx',bytes));
  await assert.rejects(disk.upload('disk:/child/plan.xlsx',bytes));
  await assert.rejects(disk.upload(DOCTORS_TEST_ROOT+'/../plan.xlsx',bytes));
  assert.equal(calls,0);
});
test('production write policy requires explicit approval, current registry and scoped paths',()=>{
  const env={DOCTORS_DISK_ROOT:'disk:/',DOCTORS_DISK_TOKEN:'synthetic',
    DOCTORS_GREENWOOD_SHEET_ID:'synthetic',DOCTORS_DISK_WRITE_ENABLED:'1',
    DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'synthetic-generation-1'};
  const storage={configured:true};
  const policy=diskWritePolicy(env,storage);
  assert.equal(policy.mode,'production');
  assert.equal(policy.root,'disk:/');
  for(const key of ['DOCTORS_DISK_TOKEN','DOCTORS_GREENWOOD_SHEET_ID','DOCTORS_DISK_CONCURRENT_EDIT_ACK','DOCTORS_DISK_WRITE_EPOCH'])
    assert.equal(diskWritePolicy({...env,[key]:''},storage),null);
  assert.equal(diskWritePolicy({...env,DOCTORS_DISK_TEST_WRITE:'1'},storage),null);
  assert.equal(diskWritePolicy(env,{configured:false}),null);
  assert.notEqual(diskWritePolicy({...env,DOCTORS_DISK_WRITE_EPOCH:'synthetic-generation-2'},storage).scope,policy.scope);
  assert.equal(allowedPlanWritePath('disk:/','disk:/Тестов Пациент/План.xlsx'),true);
  for(const path of ['disk:/План.xlsx','disk:/child/sub/План.xlsx','disk:/medsi-doctors-test/План.xlsx','disk:/child/notes.xlsx','disk:/child/../План.xlsx'])
    assert.equal(allowedPlanWritePath('disk:/',path),false);
});
test('read-only OAuth probe reports counts without leaking names, dates or paths',async()=>{
  const root=DOCTORS_TEST_ROOT,folder=root+'/Тестов Пациент',path=folder+'/План.xlsx';
  const bytes=book('01.02.2024-16.02.2024');
  const plan={type:'file',path,name:'План.xlsx',sha256:hash(bytes)};
  let downloads=0;
  const disk={
    async stat(p){return p===root?{type:'dir',path:root}:plan;},
    async list(p){return p===root?[{type:'dir',path:folder,name:'Тестов Пациент'}]:[plan];},
    async download(){downloads++;return bytes;},
    async upload(){assert.fail('Read-only probe must never upload');}
  };
  assert.deepEqual(await probeDoctorsDisk({root,disk}),{ok:true,readOnly:true,folders:1,sampleVerified:false});
  assert.equal(downloads,0);
  const rootDisk={...disk,async stat(){return {type:'dir',path:'disk:/'};},
    async list(){return [{type:'dir',name:'Тестов Пациент',path:'disk:/Тестов Пациент'},
      {type:'file',name:'notes.txt',path:'disk:/notes.txt'}];}};
  assert.deepEqual(await probeDoctorsDisk({root:'disk:/',disk:rootDisk}),{ok:true,readOnly:true,folders:1,sampleVerified:false});
  await assert.rejects(probeDoctorsDisk({root:'disk:/',disk:rootDisk,sample:true}));
  assert.equal(downloads,0);
  assert.deepEqual(await probeDoctorsDisk({root,disk,sample:true}),{ok:true,readOnly:true,folders:1,sampleVerified:true});
  assert.equal(downloads,1);
  await assert.rejects(probeDoctorsDisk({root:'disk:/work',disk,sample:true}));
  await assert.rejects(probeDoctorsDisk({root,disk:{...disk,download:async()=>Buffer.from('wrong')},sample:true}));
});
test('writes only the selected XLSX cell and preserves time, shared references and formulas',()=>{
  const source=book('29.02.2024 12:30 – 01.03.2024 14:00');
  assert.equal(readPlanDates(source).discharge,'2024-03-01');
  const updated=updatePlanDischarge(source,'2024-03-06');
  assert.equal(readPlanDates(updated).discharge,'2024-03-06');
  const after=new AdmZip(updated);
  assert.deepEqual(after.readFile('xl/sharedStrings.xml'),new AdmZip(source).readFile('xl/sharedStrings.xml'));
  const sheet=after.readAsText('xl/worksheets/sheet1.xml');
  assert.match(sheet,/29\.02\.2024 12:30 – 06\.03\.2024 14:00/);
  assert.match(sheet,/<c r="G4" t="s"><v>0<\/v><\/c>/);
  assert.match(sheet,/<f>C6\*D6<\/f>/);
  assert.match(sheet,/<mergeCell ref="C4:F4"/);
  assert.throws(()=>updatePlanDischarge(source,'2024-02-28'));
  assert.throws(()=>readPlanDates(book('29.02.2025')));
  assert.equal(readPlanDates(updatePlanDischarge(book('29.02.2024 — '),'2024-03-03')).discharge,'2024-03-03');
});
test('selects one discharge date by stay, final plan, version and a stable date tie-break',()=>{
  const today='2024-02-08';
  const prior={admission:'2024-01-01',discharge:'2024-01-22',final:true,modified:'3',nameDate:''};
  const current={admission:'2024-02-01',discharge:'2024-02-22',final:false,modified:'1',nameDate:''};
  assert.equal(selectCurrentPlans([prior,current],today).discharge,current.discharge);
  assert.equal(selectCurrentPlans([current,{...current,final:true,discharge:'2024-02-20'}],today).discharge,'2024-02-20');
  assert.equal(selectCurrentPlans([current,{...current,modified:'2',discharge:'2024-02-20'}],today).discharge,'2024-02-20');
  const later={...current,discharge:'2024-02-27'};
  assert.equal(selectCurrentPlans([current,later],today).discharge,later.discharge);
  assert.equal(selectCurrentPlans([later,{...current,discharge:null},current],today).discharge,later.discharge);
});
test('Greenwood accepts only the projected columns and detects ambiguous rows',()=>{
  const row={c:[{v:'Тестов Пациент'},{v:'ТСТ/ПР'},{v:'Date(2024,1,29)',f:'29.02.2024'}]};
  const encode=rows=>'/*O_o*/\ngoogle.visualization.Query.setResponse('+JSON.stringify({
    status:'ok',table:{cols:[{id:'C'},{id:'E'},{id:'G'}],rows}
  })+');';
  assert.equal(decodeGreenwood(encode([row]))[0].episode,'2024-02-29');
  assert.equal(decodeGreenwood(encode([row]))[0].registryDoctor,'ТСТ/ПР');
  assert.throws(()=>decodeGreenwood(encode([row,row])));
  assert.throws(()=>decodeGreenwood('<html>Sign in</html>'));
});
async function emptyDoctorVisibility([query]){
  assert.match(query,/\b(?:doctor_hidden_patients|doctor_patient_names)\b/u,'The roster must not query registered children or contacts');
  return [[]];
}
test('a removed Greenwood row disappears from the roster after a refresh',async()=>{
  const row={c:[{v:'Тестов Пациент'},{v:'ТСТ/ПР'},{v:'Date(2024,1,29)',f:'29.02.2024'}]};
  const env={DOCTORS_GREENWOOD_SHEET_ID:'synthetic',NEXT_SESSION_SECRET:'synthetic-roster-secret'};
  let now=0,rows=[row],requests=0;
  const greenwood=createGreenwoodSource(env,async()=>{
    requests++;
    const response={status:'ok',table:{cols:[{id:'C'},{id:'E'},{id:'G'}],rows}};
    return new Response('google.visualization.Query.setResponse('+JSON.stringify(response)+');');
  },()=>now);
  const roster=createDoctorsRoster(emptyDoctorVisibility,env,{greenwood});
  assert.equal((await roster.list()).length,1);
  let beforeRemoval=0;
  greenwood.onBeforeRemoval(async()=>{beforeRemoval++;assert.equal((await roster.list({cacheOnly:true,requireHealthy:true})).length,1);});
  rows=[];
  assert.equal((await roster.list()).length,1);
  assert.deepEqual(await roster.list({refresh:true}),[]);
  assert.equal(beforeRemoval,1,'snapshot sees previous roster before it is replaced');
  assert.equal(requests,2);
  rows=[row];
  now+=30000;
  assert.equal((await roster.list()).length,1);
  rows=[];
  now+=30000;
  assert.deepEqual(await roster.list(),[]);
});
test('clinical document access reuses a healthy recent roster but refuses stale data',async()=>{
  const row={c:[{v:'Тестов Пациент'},{v:'ТСТ/ПР'},{v:'Date(2024,1,29)',f:'29.02.2024'}]};
  const env={DOCTORS_GREENWOOD_SHEET_ID:'synthetic',NEXT_SESSION_SECRET:'synthetic-roster-secret'};
  let now=0,requests=0,unavailable=false,hidden=[];
  const greenwood=createGreenwoodSource(env,async()=>{
    requests++;
    if(unavailable)return new Response('unavailable',{status:403});
    const response={status:'ok',table:{cols:[{id:'C'},{id:'E'},{id:'G'}],rows:[row]}};
    return new Response('google.visualization.Query.setResponse('+JSON.stringify(response)+');');
  },()=>now);
  const sql=async([query])=>query.includes('SELECT patient_id FROM doctor_hidden_patients')?[hidden]:[[]];
  const roster=createDoctorsRoster(sql,env,{greenwood});
  const [patient]=await roster.currentVisible({requireHealthy:true});
  assert.equal((await roster.currentVisible({requireHealthy:true})).length,1);
  assert.equal(requests,1);
  hidden=[{patient_id:patient.id}];
  assert.deepEqual(await roster.currentVisible({requireHealthy:true}),[]);
  assert.equal(requests,1);
  hidden=[];now+=30000;unavailable=true;
  assert.equal((await roster.currentVisible({requireHealthy:true,cacheOnly:true})).length,1);
  assert.equal(requests,1,'opening documents must not reach Google');
  await assert.rejects(roster.currentVisible({requireHealthy:true}),/Greenwood unavailable/);
  await assert.rejects(roster.currentVisible({requireHealthy:true,cacheOnly:true}),/Greenwood unavailable/);
  assert.equal((await roster.currentVisible()).length,1,'ordinary roster has its existing fallback');
  assert.equal(requests,2);
});
test('Greenwood keeps undated rows and uses an explicitly configured discharge fallback',async()=>{
  const env={DOCTORS_GREENWOOD_SHEET_ID:'synthetic',DOCTORS_GREENWOOD_DISCHARGE_COLUMN:'H',NEXT_SESSION_SECRET:'synthetic-roster-secret'};
  const rows=[
    {c:[{v:'Тестов Пациент'},{v:'ТСТ/ПР'},{v:'Date(2024,1,29)',f:'29.02.2024'},{v:'Date(2024,2,10)',f:'10.03.2024'}]},
    {c:[{v:'Другой Пациент'},null,null,null]}
  ];
  const greenwood=createGreenwoodSource(env,async url=>{
    assert.equal(new URL(url).searchParams.get('tq'),'select C,E,G,H where C is not null');
    return new Response('google.visualization.Query.setResponse('+JSON.stringify({
      status:'ok',table:{cols:[{id:'C'},{id:'E'},{id:'G'},{id:'H'}],rows}
    })+');');
  });
  const sql=emptyDoctorVisibility;
  const roster=createDoctorsRoster(sql,env,{greenwood,plans:{dates:async()=>({admission:null,discharge:null,editable:true})}});
  const [dated,undated]=await roster.list();
  assert.equal(dated.admission,'2024-02-29','registry admission is visible before a Disk plan is found');
  assert.equal(dated.discharge,'2024-03-10');
  assert.equal(undated.discharge,null);
  assert.equal(undated.editable,false);
  const override=createDoctorsRoster(sql,env,{greenwood,plans:{dates:async()=>({discharge:'2024-03-12',editable:true})}});
  assert.equal((await override.list())[0].discharge,'2024-03-12');
  assert.throws(()=>decodeGreenwood('', 'C'));
  assert.throws(()=>decodeGreenwood('', 'E'));
});
test('Greenwood contacts require explicit episode-specific verified links',async()=>{
  const env={NEXT_SESSION_SECRET:'synthetic-roster-secret'};
  const row={key:'тестов пациент|2024-02-29',childName:'Тестов Пациент',episode:'2024-02-29'};
  let rows=[row];
  const greenwood={configured:true,read:async()=>rows};
  const sql=async strings=>/doctor_hidden_patients|doctor_patient_names/.test(strings[0])?emptyDoctorVisibility(strings):
    [[{phone10:'9000000001',parent_name:'Тестовый родитель',
      child_id:'child_synthetic',registered_first_name:'Пациент',surname:'Тестов'}]];
  const roster=createDoctorsRoster(sql,env,{greenwood});
  const [patient]=await roster.list();
  const [bot]=await roster.listBot();
  assert.deepEqual(patient.parents,[]);
  const linked=createDoctorsRoster(sql,{...env,DOCTORS_VERIFIED_CONTACT_LINKS:JSON.stringify([[patient.id,bot.id]])},{greenwood});
  assert.equal((await linked.list())[0].parents.length,1);
  rows=[{...row,key:'тестов пациент|2024-03-29',episode:'2024-03-29'}];
  assert.deepEqual((await linked.list())[0].parents,[]);
  rows=[row];
  const duplicate=createDoctorsRoster(sql,{...env,DOCTORS_VERIFIED_CONTACT_LINKS:JSON.stringify([[patient.id,bot.id],[patient.id,bot.id]])},{greenwood});
  assert.deepEqual((await duplicate.list())[0].parents,[]);
});
test('doctor routes require authorization; doctor cookie cannot publish psychotherapy',async t=>{
  const calls=[];
  const service={sessions:{verifyWorker:async token=>token==='synthetic-psychologist'?{role:'psychologist'}:token==='synthetic-admin'?{role:'administrator'}:token==='synthetic-doctor'?{role:'doctor'}:null},doctorsRoster:{list:async()=>[{id:'synthetic',eegPlanned:false,diskWriteStatus:'needsReview',syncIssue:{reason:'noPlan'}}]},reports:{submit:async opts=>calls.push(opts)},
    doctorsPlans:{diagnostics:()=>({mode:'read-only',counters:{patients:0}}),retry:async id=>({ok:true,id}),confirmSuggestion:async(id,date,revision)=>({ok:true,id,date,revision})}};
  const app=express();
  app.use('/doctors/api',createDoctorsRouter(service,{NEXT_TUTOR_LOGIN:'test',NEXT_TUTOR_PASSWORD:'test-pass',
    NEXT_SESSION_SECRET:'synthetic-key-that-is-more-than-32-characters',DOCTORS_LOCAL_HTTP:'1'}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
  assert.equal((await fetch(base+'/patients',{headers:{'X-Medsi-Chat-Session':'educator'}})).status,401);
  assert.equal((await fetch(base+'/diagnostics')).status,401);
  const login=await fetch(base+'/login',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({login:'test',password:'test-pass'})});
  assert.equal(login.status,200);
  assert.match(login.headers.get('set-cookie'),/Max-Age=31536000(?:;|$)/);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const patientResponse=await fetch(base+'/patients',{headers:{cookie}});
  assert.equal(patientResponse.status,200);
  assert.equal(patientResponse.headers.get('cache-control'),'no-store');
  assert.deepEqual((await patientResponse.json()).patients,[{id:'synthetic'}]);
  const adminHeaders={'X-Medsi-Chat-Session':'synthetic-admin','content-type':'application/json'};
  const [administratorCard]=(await (await fetch(base+'/patients',{headers:adminHeaders})).json()).patients;
  assert.equal(administratorCard.syncIssue.reason,'noPlan');
  assert.equal(administratorCard.eegPlanned,false);
  assert.equal(administratorCard.walkAllowed,false);assert.equal(administratorCard.walkEditable,true);
  for(const [token,expected] of [['synthetic-doctor',{id:'synthetic',eegPlanned:false,eegCompleted:null,eegEditable:false,neuroPlanned:null,neuroCompleted:null,neuroEditable:false,walkAllowed:false,walkEditable:true}],['synthetic-psychologist',{id:'synthetic',eegPlanned:false,eegCompleted:null,eegEditable:false,neuroPlanned:null,neuroCompleted:null,neuroEditable:false,walkAllowed:false,walkEditable:false}]]){
    const response=await fetch(base+'/patients',{headers:{'X-Medsi-Chat-Session':token}});
    assert.deepEqual((await response.json()).patients,[expected]);
  }
  assert.equal((await fetch(base+'/discharge-retry',{method:'POST',headers:{cookie,'content-type':'application/json'},body:'{}'})).status,403);
  assert.equal((await fetch(base+'/discharge-retry',{method:'POST',headers:adminHeaders,body:JSON.stringify({patientId:'synthetic'})})).status,200);
  const proposal={patientId:'synthetic',date:'2026-12-06',revision:'synthetic-revision'};
  assert.equal((await fetch(base+'/discharge-suggestion',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(proposal)})).status,403);
  assert.equal((await fetch(base+'/discharge-suggestion',{method:'POST',headers:adminHeaders,body:JSON.stringify(proposal)})).status,200);
  const diagnostics=await fetch(base+'/diagnostics',{headers:{cookie}});
  assert.equal(diagnostics.headers.get('cache-control'),'no-store');
  assert.deepEqual(await diagnostics.json(),{ok:true,sync:{mode:'read-only',counters:{patients:0}}});
  assert.equal((await fetch(base+'/parent-directory/import',{method:'POST',headers:{cookie,'content-type':'application/json'},body:'{}'})).status,404);
  const publication=await fetch(base+'/psychology',{method:'POST',headers:{cookie,'content-type':'application/json'},
    body:JSON.stringify({text:'Синтетический отчёт',submissionId:'report_fixture',reportType:'morning'})});
  assert.equal(publication.status,403);
  assert.equal(calls.length,0);
  for(const [token,role] of [['synthetic-psychologist','psychologist'],['synthetic-admin','administrator']]){
    const result=await fetch(base+'/psychology',{method:'POST',headers:{'X-Medsi-Chat-Session':token,'content-type':'application/json'},body:JSON.stringify({text:'Синтетический отчёт',submissionId:'report_fixture_'+role,reportType:'morning'})});
    assert.equal(result.status,200);
    assert.equal(calls.at(-1).kind,'psychology');assert.equal(calls.at(-1).authorId,role);
  }
});

test('persists a change and syncs all three current plans across a PostgreSQL-backed restart',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool);
  const patientId='synthetic-'+randomUUID();
  const testRoot=DOCTORS_TEST_ROOT;
  const folder=testRoot+'/Тестов Пациент 15';
  const records=new Map([
    [folder+'/План итог дополнительный.xlsx',book('01.02.2024-16.02.2024')],
    [folder+'/План итог.xlsx',book('01.02.2024-16.02.2024')],
    [folder+'/План ещё.xlsx',book('01.02.2024')],
    [folder+'/Старый итоговый план.xlsx',book('01.01.2023-16.01.2023')],
    [folder+'/Пересекающийся старый план.xlsx',book('25.01.2024-16.02.2024')]
  ]);
  const writes=[],backups=new Map();
  let interrupt=true;
  const stat=path=>({type:'file',name:path.split('/').at(-1),path,
    sha256:hash(records.get(path)),modified:'2024-02-05T00:00:00Z'});
  const disk={
    async list(path){return path===testRoot?[{type:'dir',name:'Тестов Пациент 15',path:folder}]:[...records.keys()].map(stat);},
    async stat(path){return stat(path);},
    async download(path){return records.get(path);},
    async upload(path,bytes){
      if(interrupt && writes.length===1){interrupt=false;throw new Error('Synthetic upload outage');}
      writes.push(path);records.set(path,bytes);
    }
  };
  const storage={configured:true,async hasObject(key){return backups.has(key);},
    async putBuffer(key,bytes,mime){assert.equal(mime,MIME);backups.set(key,bytes);},
    async sha256Object(key){return hash(backups.get(key));}};
  const create=()=>createDoctorsPlans({sql,storage,disk,env:{
    DOCTORS_DISK_ROOT:testRoot,DOCTORS_DISK_WRITE_TEST_ROOT:testRoot,DOCTORS_DISK_TEST_WRITE:'1'
  },listPatients:async()=>[{id:patientId,childName:'Пациент Тестов',episode:'2024-02-01'}]});
  const first=create();
  await first.start();
  first.stop();
  const prior=await first.dates(patientId);
  assert.equal(prior.discharge,'2024-02-16');
  assert.equal((await first.enqueue(patientId,'2024-02-19',prior.revision)).ok,true);
  assert.equal((await first.dates(patientId)).discharge,'2024-02-19');
  const second=create();
  await second.start();
  second.stop();
  assert.equal(writes.length,1);
  const restarted=create();
  await restarted.start();
  restarted.stop();
  assert.equal(backups.size,3);
  assert.equal(writes.length,3);
  for(const path of writes)assert.equal(readPlanDates(records.get(path)).discharge,'2024-02-19');
  assert.equal(readPlanDates(records.get(folder+'/Старый итоговый план.xlsx')).discharge,'2023-01-16');
  assert.equal(readPlanDates(records.get(folder+'/Пересекающийся старый план.xlsx')).discharge,'2024-02-16');
  const synced=await restarted.dates(patientId);
  assert.equal(synced.discharge,'2024-02-19');
  assert.equal((await restarted.enqueue(patientId,'2024-02-25',synced.revision)).ok,true);
  const independentPath=folder+'/План итог.xlsx';
  records.set(independentPath,book('01.02.2024-21.02.2024'));
  const independent=create();
  await independent.start();
  independent.stop();
  const resolved=await independent.dates(patientId);
  assert.equal(resolved.discharge,'2024-02-25');
  assert.equal(resolved.syncConflict,true);
  assert.equal(readPlanDates(records.get(independentPath)).discharge,'2024-02-21');
  assert.equal(writes.length,3);
  const retry=create();
  await retry.start();retry.stop();
  assert.equal(writes.length,3,'a conflicting operation cannot resume automatically');
  assert.equal((await retry.dates(patientId)).syncConflict,true);
  // Explicitly saving after review creates a new operation against the latest snapshot.
  assert.equal((await retry.enqueue(patientId,'2024-02-25',(await retry.dates(patientId)).revision)).status,409);
  assert.equal((await retry.enqueue(patientId,'2024-02-25',(await retry.dates(patientId)).revision,true)).ok,true);
  const confirmed=create();
  await confirmed.start();confirmed.stop();
  assert.equal((await confirmed.dates(patientId)).syncConflict,false);
  assert.equal(readPlanDates(records.get(independentPath)).discharge,'2024-02-25');
  assert.ok([...backups.values()].some(bytes=>readPlanDates(bytes).discharge==='2024-02-21'));
  assert.equal(writes.length,6);
});

test('one broken folder cannot starve other patients, and removed registry rows stop writes',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool);
  const root=DOCTORS_TEST_ROOT;
  const bad={id:'synthetic-'+randomUUID(),childName:'Тестов Пациент',episode:'2024-02-01'};
  const good={id:'synthetic-'+randomUUID(),childName:'Другой Пациент',episode:'2024-02-01'};
  const badPath=root+'/Тестов Пациент';
  const goodPath=root+'/Другой Пациент';
  const path=goodPath+'/План.xlsx';
  let bytes=book('01.02.2024-16.02.2024','Другой Пациент'),writes=0,reads=0,removeDuringWrite=false;
  const stat=()=>({type:'file',name:'План.xlsx',path,sha256:hash(bytes),modified:'2024-02-05T00:00:00Z'});
  const disk={
    async list(requested){
      if(requested===root)return [{type:'dir',name:'Тестов Пациент',path:badPath},{type:'dir',name:'Другой Пациент',path:goodPath}];
      if(requested===badPath)throw new Error('Synthetic broken directory');
      assert.equal(requested,goodPath);
      return [stat()];
    },
    async stat(){return stat();},
    async download(){return bytes;},
    async upload(_path,next){writes++;bytes=next;}
  };
  const backups=new Map();
  const storage={configured:true,async hasObject(key){return backups.has(key);},
    async putBuffer(key,content){backups.set(key,content);},
    async sha256Object(key){return hash(backups.get(key));}};
  const create=()=>createDoctorsPlans({sql,storage,disk,env:{
    DOCTORS_DISK_ROOT:root,DOCTORS_DISK_WRITE_TEST_ROOT:root,DOCTORS_DISK_TEST_WRITE:'1'
  },listPatients:async()=>removeDuringWrite && ++reads>=2?[bad]:[bad,good]});
  const first=create();await first.start();first.stop();
  assert.equal(first.diagnostics().issues.folderList_failed,1);
  assert.equal(first.diagnostics().counters.matched,2);
  const before=await first.dates(good.id);
  assert.equal(before.discharge,'2024-02-16','a preceding broken folder must not stop a good scan');
  assert.equal((await first.enqueue(good.id,'2024-02-19',before.revision)).ok,true);
  removeDuringWrite=true;
  const second=create();await second.start();second.stop();
  assert.equal(writes,0,'patient removed during scan must never be written');
  assert.equal(backups.size,0);
  assert.equal(readPlanDates(bytes).discharge,'2024-02-16');
  assert.equal((await second.dates(good.id)).discharge,'2024-02-19','pending intent is retained without overwriting source');
});

test('root of Disk discovers active patient plans read-only and ignores unrelated folders',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool);
  const id='synthetic-'+randomUUID(),root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План.xlsx';
  const bytes=book('01.02.2024-16.02.2024');
  const plan={type:'file',path,name:'План.xlsx',sha256:hash(bytes),modified:'2024-02-05T00:00:00Z'};
  const visited=[];
  const disk={
    async list(p){visited.push(p);
      if(p===root)return [{type:'dir',name:'Тестов Пациент',path:folder},
        {type:'dir',name:'Scan',path:root+'Scan'},
        {type:'dir',name:'Другой Пациент',path:root+'Другой Пациент'}];
      assert.equal(p,folder);return [plan];
    },
    async stat(p){assert.equal(p,path);return plan;},
    async download(p){assert.equal(p,path);return bytes;},
    async upload(){assert.fail('Root must remain read-only');}
  };
  const create=()=>createDoctorsPlans({sql,disk,storage:{configured:true},env:{
    DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TEST_WRITE:'1',DOCTORS_DISK_WRITE_TEST_ROOT:root
  },listPatients:async()=>[{id,childName:'Тестов Пациент',episode:'2024-02-01',registry:true}]});
  const first=create();await first.start();first.stop();
  const initial=await first.dates(id);
  assert.equal(initial.admission,'2024-02-01');
  assert.equal(initial.discharge,'2024-02-16');
  assert.equal(first.diagnostics().mode,'read-only');
  assert.deepEqual(first.diagnostics().counters,{patients:1,matched:1,withPlans:1,unsafe:0,skipped:0,errors:0});
  assert.deepEqual(visited,[root,folder]);
  assert.equal((await first.enqueue(id,'2024-02-19',initial.revision)).ok,true);
  const second=create();await second.start();second.stop();
  assert.equal((await second.dates(id)).discharge,'2024-02-19');
  assert.equal(readPlanDates(bytes).discharge,'2024-02-16');
  assert.deepEqual(visited,[root,folder,root,folder]);
});

test('production write requires a newly confirmed operation and saves a recovery manifest',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool);
  const id='synthetic-'+randomUUID(),root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План.xlsx';
  const original=book('01.02.2024-16.02.2024');
  let bytes=original,writes=0,cleanupAllowed=false;
  const stat=()=>({type:'file',path,name:'План.xlsx',sha256:hash(bytes),modified:'2024-02-05T00:00:00Z'});
  const disk={
    async list(p){return p===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[stat()];},
    async stat(){return stat();},async download(){return bytes;},
    async upload(p,next){assert.equal(p,path);assert.equal(backups.size,2);writes++;bytes=next;}
  };
  const backups=new Map();
  const storage={configured:true,async hasObject(key){return backups.has(key);},
    async putBuffer(key,body){backups.set(key,body);},async sha256Object(key){return hash(backups.get(key));},
    async removeObject(key){if(!cleanupAllowed)throw new Error('Synthetic cleanup outage');backups.delete(key);return true;}};
  const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic',
    DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'synthetic-generation-1'};
  const create=enabled=>createDoctorsPlans({sql,disk,storage,env:{...env,DOCTORS_DISK_WRITE_ENABLED:enabled?'1':'0'},
    listPatients:async()=>[{id,childName:'Тестов Пациент',episode:'2024-02-01',registry:true}]});
  const read=create(false);await read.start();read.stop();
  assert.equal((await read.enqueue(id,'2024-02-19',(await read.dates(id)).revision)).ok,true);
  const enabled=create(true);await enabled.start();enabled.stop();
  assert.equal(writes,0);
  const waiting=await enabled.dates(id);
  assert.equal(waiting.syncConflict,true);
  assert.equal((await enabled.enqueue(id,'2024-02-19',waiting.revision)).status,409);
  assert.equal((await enabled.enqueue(id,'2024-02-19',waiting.revision,true)).ok,true);
  const next=create(true);await next.start();next.stop();
  assert.equal(writes,1);
  assert.equal(readPlanDates(bytes).discharge,'2024-02-19');
  assert.equal((await next.dates(id)).syncConflict,false);
  const manifest=JSON.parse([...backups.entries()].find(([k])=>k.endsWith('.json'))[1]);
  assert.equal(manifest.path,path);
  assert.equal(manifest.originalSha256,hash(original));
  assert.equal(manifest.replacementSha256,hash(bytes));
  assert.deepEqual(backups.get(manifest.backupKey),original);
  assert.equal(next.diagnostics().issues.backupCleanupFailed,2);
  cleanupAllowed=true;
  const cleanup=create(true);await cleanup.start();cleanup.stop();
  assert.equal(backups.size,0,'successful operations clean up temporary objects after commit, including retries');
  assert.equal(writes,1);
});

test('doctors share the exact educator QR card and modal, therapy hint and shared outline icons',()=>{
  const file=path=>readFileSync(new URL('../../../'+path,import.meta.url),'utf8');
  const doctors=file('doctors.html'),tutors=file('tutors.html');
  for(const selector of [/<section id="tutorQrCard"[\s\S]*?<\/section>/,/<div id="tutorQrModal"[\s\S]*?<\/div>/])
    assert.equal(doctors.match(selector)?.[0],tutors.match(selector)?.[0]);
  assert.match(doctors,/tutors\/qr-code\.js/);
  assert.match(doctors,/tutors\/qr-code\.css/);
  assert.match(doctors,/id="doctorReports"[^>]*menu-card-reports/);
  assert.match(doctors,/staff-card-icon/);
  assert.doesNotMatch(doctors,/menu-twemoji\.js/);
  const panel=file('doctors/panel.js'),educator=file('tutors/full-web.js');
  for(const copy of ['Вставьте отчёт по групповой терапии.','Отчёт сохранён. Можно закрыть приложение.']){
    assert.ok(panel.includes(copy));assert.ok(educator.includes(copy));
  }
  assert.match(file('tutors/parent-directory.js'),/if\(!doctor\)search\.focus\(\);else close\.focus/);
});
test('shared swipe gesture resolves doctor screens and modal close buttons',()=>{
  const source=readFileSync(new URL('../../../chat-overlay/gesture-navigation.js',import.meta.url),'utf8');
  const clicked=[],visible=new Map();
  const button=name=>({click(){clicked.push(name)}});
  const document={
    body:{dataset:{screen:'screenChoose'}},head:{appendChild(){}},
    getElementById(id){return id==='doctorWorkspace'?{}:null},
    querySelector(selector){return visible.get(selector)||null},
    createElement(){return {}},addEventListener(){}
  };
  const window={};
  runInNewContext(source,{window,document});
  const action=()=>window.MedsiGestureNavigation.resolveAction();
  assert.equal(action(),null);
  for(const screen of ['screenPhones','screenPatients','screenTherapy']){
    document.body.dataset.screen=screen;visible.set('#'+screen+' [data-home]',button(screen));
    assert.equal(action()(),true);assert.equal(clicked.at(-1),screen);
  }
  visible.set('#therapyDone:not(.hidden)',{});visible.set('#screenTherapy #therapyAgain',button('done'));
  action()();assert.equal(clicked.at(-1),'done');
  for(const [modal,close] of [['#medsiParentDirectoryDialog:not(.hidden)','#medsiDirectoryClose'],
    ['#tutorQrModal:not(.hidden)','#tutorQrClose'],['#medsiTutorReportLibrary:not(.hidden)','#medsiReportsBack']]){
    visible.set(modal,{});visible.set(close,button(close));action()();assert.equal(clicked.at(-1),close);visible.delete(modal);
  }
  visible.set('dialog.doctor-date-editor[open]',{close(){clicked.push('date')}});
  action()();assert.equal(clicked.at(-1),'date');
});

test('Disk follows only bounded trusted download redirects without sending OAuth to transfer hosts',async()=>{
  const calls=[];
  const bytes=Buffer.from('synthetic');
  const disk=createDoctorsDisk('synthetic-secret',async(url,options)=>{
    calls.push({url:String(url),options});
    if(calls.length===1)return Response.json({href:'https://downloader.disk.yandex.ru/file'});
    if(calls.length===2)return new Response(null,{status:302,headers:{location:'https://storage.yandex.net/file'}});
    return new Response(bytes);
  });
  assert.deepEqual(await disk.download('disk:/synthetic.xlsx'),bytes);
  assert.equal(calls[0].options.headers.Authorization,'OAuth synthetic-secret');
  assert.equal(calls[1].options.headers,undefined);
  assert.equal(calls[2].options.headers,undefined);
  const untrusted=createDoctorsDisk('synthetic',async(url)=>String(url).includes('cloud-api.')
    ?Response.json({href:'https://downloader.disk.yandex.ru/file'})
    :new Response(null,{status:302,headers:{location:'https://example.invalid/file'}}));
  await assert.rejects(untrusted.download('disk:/synthetic.xlsx'),error=>error.doctorDiskCode==='unexpectedTransferHost');
});
test('XLSX dates accept unpadded day and month without losing validation',()=>{
  const bytes=book('1.2.2024-6.2.2024');
  assert.equal(readPlanDates(bytes).admission,'2024-02-01');
  assert.equal(readPlanDates(updatePlanDischarge(bytes,'2024-02-09')).discharge,'2024-02-09');
  assert.throws(()=>readPlanDates(book('30.2.2024')));
});


test('explicit plan fields accept typographic spaces and separators without guessing a year',()=>{
  const bytes=book('с 2 . 3 . 2032 09:00 ‑ 15 / 03 / 2032 10:30');
  assert.equal(readPlanDates(bytes).admission,'2032-03-02');
  assert.equal(readPlanDates(bytes).discharge,'2032-03-15');
  assert.equal(readPlanDates(updatePlanDischarge(bytes,'2032-03-16')).discharge,'2032-03-16');
  assert.throws(()=>readPlanDates(book('2.3-15.3')));
  assert.throws(()=>readPlanDates(book('02.03.2032 25:00')));
});

function modifySyntheticBook(bytes,change){
  const zip=new AdmZip(bytes);
  const path='xl/worksheets/sheet1.xml';
  zip.updateFile(path,Buffer.from(change(zip.readAsText(path))));
  return zip;
}
test('native Excel calendar cells can be read but not overwritten as text',()=>{
  const original=book('01.02.2024');
  const zip=modifySyntheticBook(original,s=>s.replace('<c r="C4" s="1" t="s"><v>0</v></c>','<c r="C4" s="1"><v>45323.5</v></c>'));
  zip.addFile('xl/styles.xml',Buffer.from('<styleSheet xmlns="'+SHEET+'"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'));
  const numeric=zip.toBuffer();
  assert.equal(readPlanDates(numeric).admission,'2024-02-01');
  assert.equal(readPlanDates(numeric).discharge,null);
  assert.throws(()=>updatePlanDischarge(numeric,'2024-02-19'),/read-only/);
  const iso=modifySyntheticBook(original,s=>s.replace('<c r="C4" s="1" t="s"><v>0</v></c>','<c r="C4" t="d"><v>2024-02-01T12:30:00</v></c>')).toBuffer();
  assert.equal(readPlanDates(iso).admission,'2024-02-01');
  const general=modifySyntheticBook(original,s=>s.replace('<c r="C4" s="1" t="s"><v>0</v></c>','<c r="C4"><v>45323</v></c>')).toBuffer();
  assert.throws(()=>readPlanDates(general),/calendar style/);
  const formula=modifySyntheticBook(original,s=>s.replace('<c r="C4" s="1" t="s"><v>0</v></c>','<c r="C4" t="str"><f>A1</f><v>01.02.2024</v></c>')).toBuffer();
  assert.throws(()=>readPlanDates(formula),/Formula plan date cell/);
});
test('date field follows the explicit merged label, never arbitrary neighboring dates',()=>{
  const zip=modifySyntheticBook(book('01.02.2024-19.02.2024'),s=>s.replace('r="C4" s="1"','r="D4" s="1"').replace('<mergeCell ref="C4:F4"/>','<mergeCell ref="B4:C4"/><mergeCell ref="D4:F4"/>'));
  const bytes=zip.toBuffer();
  assert.equal(readPlanDates(bytes).discharge,'2024-02-19');
  assert.equal(readPlanDates(updatePlanDischarge(bytes,'2024-02-20')).discharge,'2024-02-20');
  const absent=modifySyntheticBook(book('01.02.2024'),s=>s.replace('r="C4" s="1"','r="D4" s="1"')).toBuffer();
  assert.throws(()=>readPlanDates(absent),/Missing plan date cell/);
});

test('doctor matching uses Medsi given-name variants, exact surname and unique folder ownership',()=>{
  const matcher=createDoctorNameMatcher([{baseKey:'софия',preferredName:'София',variants:['Соня','Софья']},
    {baseKey:'александр',preferredName:'Александр',variants:['Саша']},
    {baseKey:'александра',preferredName:'Александра',variants:['Саша']}]);
  const parts=doctorNameParts('Тестова София (15 лет)');
  assert.deepEqual(parts,['тестова','софия']);
  assert.ok(matcher.matches('Соня Тестова, 15 л.',parts));
  assert.ok(matcher.matches('Тестова, Софья',parts));
  assert.ok(!matcher.matches('Тестоваа Соня',parts));
  assert.ok(!matcher.matches('Соня',parts));
  assert.ok(!matcher.matches('Тестов Саша',doctorNameParts('Тестов Александр')));
  assert.ok(!matcher.matches('Тестова Соня Ивановна',doctorNameParts('Тестова София Петровна')));
  const patient={id:'a',childName:'Тестова София'},other={id:'b',childName:'Тестова Софья'};
  const folder={name:'Соня Тестова 15',path:'disk:/synthetic'};
  assert.equal(resolveDoctorFolder(patient,[patient],[folder],matcher).folder,folder);
  assert.equal(resolveDoctorFolder(patient,[patient,other],[folder],matcher).folder,null);
  assert.equal(resolveDoctorFolder(patient,[patient],[folder,{name:'Тестова София'}],matcher).ambiguous,true);
});

test('Greenwood parses calendar datetimes without guessing missing admission',()=>{
  const encode=rows=>'google.visualization.Query.setResponse('+JSON.stringify({status:'ok',table:{cols:[{id:'C'},{id:'E'},{id:'G'}],rows}})+');';
  const rows=decodeGreenwood(encode([
    {c:[{v:'Тестов Пациент'},{v:'ТСТ/ПР'},{v:'Date(2024,1,29,12,30,0)'}]},
    {c:[{v:'Другой Пациент'},null,{v:'01.03.2024 09:00'}]},
    {c:[{v:'Третий Пациент'},null,{v:'31.02.2024 09:00'}]}
  ]));
  assert.equal(rows[0].episode,'2024-02-29');
  assert.equal(rows[1].episode,'2024-03-01');
  assert.equal(rows[2].episode,null);
});

test('Google roster uses actual second header row and C E G I projection',async()=>{
  const greenwood=createGreenwoodSource({DOCTORS_GREENWOOD_SHEET_ID:'synthetic',DOCTORS_GREENWOOD_DISCHARGE_COLUMN:'I'},async url=>{
    const params=new URL(url).searchParams;
    assert.equal(params.get('range'),'A2:Z1007');
    assert.equal(params.get('headers'),'1');
    assert.equal(params.get('tq'),'select C,E,G,I where C is not null');
    return new Response('google.visualization.Query.setResponse('+JSON.stringify({status:'ok',table:{
      cols:[{id:'C'},{id:'E'},{id:'G'},{id:'I'}],rows:[{c:[{v:'Тестов Пациент'},{v:'ТСТ/ПР'},{v:'Date(2024,1,1)'},{v:'Date(2024,1,20)'}]}]
    }})+');');
  });
  assert.equal((await greenwood.read())[0].discharge,'2024-02-20');
  assert.equal((await greenwood.read())[0].registryDoctor,'ТСТ/ПР');
  assert.equal(greenwood.diagnostics().counters.withDischarge,1);
});
test('doctor local override survives restart and sheet changes but not a different stay',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool);
  const id='synthetic-'+randomUUID();
  const env={NEXT_SESSION_SECRET:'synthetic-local-secret'};
  let rows=[{key:id+'|2024-02-01',childName:'Тестов Пациент',episode:'2024-02-01',discharge:'2024-02-20'}];
  const greenwood={configured:true,read:async()=>rows,diagnostics:()=>({})};
  const create=()=>{
    const source=createDoctorsRoster(sql,env,{greenwood});
    const local=createDoctorsLocalDates({sql,greenwood,listPatients:source.current});
    return {local,roster:createDoctorsRoster(sql,env,{greenwood,plans:local})};
  };
  const first=create();
  const [patient]=await first.roster.list();
  assert.equal(patient.discharge,'2024-02-20');
  assert.equal(patient.dischargeSource,'google');
  assert.equal(patient.admission,'2024-02-01');
  assert.equal((await first.local.enqueue(patient.id,'2024-02-25',patient.revision)).ok,true);
  rows[0].discharge='2024-02-21';
  const restarted=create();
  const [changed]=await restarted.roster.list();
  assert.equal(changed.discharge,'2024-02-25');
  assert.equal(changed.dischargeSource,'doctor');
  assert.equal((await restarted.local.enqueue(patient.id,'2024-02-26',patient.revision)).status,409);
  assert.equal((await restarted.local.enqueue(patient.id,'2024-01-31',changed.revision)).status,400);
  assert.equal((await restarted.local.enqueue(patient.id,'2024-02-26',changed.revision)).ok,true);
  assert.equal((await restarted.roster.list())[0].discharge,'2024-02-26');
  assert.equal((await restarted.roster.setHidden(patient.id,true)).ok,true);
  const freshPanel=create();
  assert.deepEqual(await freshPanel.roster.list(),[]);
  assert.equal((await freshPanel.roster.list({includeHidden:true}))[0].hidden,true);
  assert.equal((await freshPanel.roster.setHidden(patient.id,false)).ok,true);
  assert.equal((await freshPanel.roster.list())[0].discharge,'2024-02-26');
  await freshPanel.roster.setHidden(patient.id,true);
  rows=[];
  assert.deepEqual(await restarted.roster.list({includeHidden:true}),[]);
  assert.equal((await freshPanel.roster.setHidden(patient.id,false)).status,404);
  assert.equal((await restarted.local.enqueue(patient.id,'2024-02-27',changed.revision)).status,404);
  rows=[{key:id+'|2024-03-01',childName:'Тестов Пациент',episode:'2024-03-01',discharge:'2024-03-15'}];
  const [newStay]=await restarted.roster.list();
  assert.notEqual(newStay.id,patient.id);
  assert.equal(newStay.discharge,'2024-03-15');
  assert.equal(newStay.dischargeSource,'google');
  assert.equal(restarted.local.diagnostics().diskEnabled,false);
  const [[saved]]=await sql`SELECT status FROM doctor_discharge_changes WHERE patient_id=${patient.id} ORDER BY created_at DESC,id DESC LIMIT 1`;
  assert.equal(saved.status,'local');
});

test('Greenwood excludes room labels and punctuation while retaining undated patients',()=>{
  const encode=rows=>'google.visualization.Query.setResponse('+JSON.stringify({status:'ok',table:{
    cols:[{id:'C'},{id:'E'},{id:'G'},{id:'I'}],rows
  }})+');';
  const row=(name,admission=null,discharge=null)=>({c:[{v:name},null,admission,discharge]});
  const result=decodeGreenwood(encode([
    row('Кабинет Психологов'),row('ОРДИНАТОРСКАЯ'),row(','),row('   '),
    row('ФИО'),row('Процедурная'),row('Тестов Пациент',{v:'Date(2024,1,1)'}),
    row('Другой Пациент'),row('Третий',{v:'Date(2024,1,2)'},{v:'Date(2024,1,15)'})
  ]),'I');
  assert.deepEqual(result.map(r=>r.childName),['Тестов Пациент','Другой Пациент','Третий']);
  assert.equal(result[0].discharge,null);
  assert.equal(result[1].episode,null);
  assert.equal(result[2].discharge,'2024-02-15');
});

test('synthetic copies of the observed C2/C3 layout read ranges and single numeric dates',()=>{
  // Use callback instead of ambiguous replacement-group numbers.
  const zip=modifySyntheticBook(book('09.02.2024-23.02.2024'),s=>s.replace(/([BCG])4"/g,(_m,c)=>c+'2"').replace(/([BC])5"/g,(_m,c)=>c+'3"').replace('r="4"','r="2"').replace('r="5"','r="3"').replace('C4:F4','C2:F2'));
  assert.equal(readPlanDates(zip.toBuffer()).discharge,'2024-02-23');
  const numeric=modifySyntheticBook(book('01.02.2024'),s=>s.replace('<c r="C4" s="1" t="s"><v>0</v></c>','<c r="C4" s="1"><v>45323</v></c>'));
  numeric.addFile('xl/styles.xml',Buffer.from('<styleSheet xmlns="'+SHEET+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\\\.mm\\\\.yyyy"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>'));
  assert.deepEqual(readPlanDates(numeric.toBuffer()),{admission:'2024-02-01',discharge:null,patient:'Тестов Пациент 15 лет'});
  assert.throws(()=>readPlanDates(book('00.02.2024-00.02.2024')));
  assert.throws(()=>readPlanDates(book('21.02.2024-12.02.2024')));
});
test('read-only selector prefers explicit final date, detects contradictory duplicates, never infers a discharge',()=>{
  const p={admission:'2024-02-01',discharge:'2024-02-15',rank:2,modified:'2024-02-05T08:00:00Z'};
  assert.equal(chooseReadOnlyPlan([p,{...p,rank:3,discharge:'2024-02-18'}]).discharge,'2024-02-18');
  assert.equal(chooseReadOnlyPlan([{...p,rank:3,discharge:null}]).status,'noDischarge');
  assert.equal(chooseReadOnlyPlan([p,{...p,discharge:'2024-02-16'}]).status,'conflict');
  assert.equal(chooseReadOnlyPlan([p,{...p,discharge:'2024-02-16',modified:'2024-02-05T09:00:00Z'}]).discharge,'2024-02-16');
  const final={...p,rank:3,created:'2024-02-05T08:00:00Z'};
  const uploadedLater={...final,created:'2024-02-05T09:00:00Z',discharge:'2024-02-14'};
  assert.equal(chooseReadOnlyPlan([{...final,modified:'2024-02-06T00:00:00Z'},uploadedLater]).discharge,'2024-02-14');
  assert.equal(chooseReadOnlyPlan([{...p,created:'2024-02-06T00:00:00Z'},uploadedLater]).discharge,'2024-02-14');
  assert.equal(chooseReadOnlyPlan([{...p,nameDate:'2024-02-05'},{...p,nameDate:'2024-02-06',discharge:'2024-02-16'}]).discharge,'2024-02-16');
  const matcher=createDoctorNameMatcher([{baseKey:'софия',preferredName:'София',variants:['Соня','Софья']}]);
  const parts=doctorNameOptions('Тестова София');
  assert.ok(candidateFolder('Тестова Соня сентябрь 2026',parts,matcher));
  assert.ok(candidateFolder('София Тестова 15.02.2010',parts,matcher));
  assert.ok(candidateFolder('Тестовва София',parts,matcher));
  assert.ok(!matcher.matches('Тестовва София',parts),'typo hints never establish ownership');
});
test('read-only scanner checks duplicate folders, plan identity and episode without writes',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',other=root+'Пациент Тестов 15 лет',typo=root+'Тестова Пациент';
  const records=new Map([
    [folder+'/План.xlsx',book('01.02.2024-16.02.2024')],
    [other+'/План итог.xlsx',book('01.02.2024-20.02.2024')],
    [other+'/Старый итоговый план.xlsx',book('01.01.2024-16.01.2024')],
    [typo+'/План итог.xlsx',book('01.02.2024-28.02.2024','Другой Пациент')]
  ]);
  const stat=path=>({type:'file',name:path.split('/').at(-1),path,sha256:hash(records.get(path)),modified:'2024-02-05T00:00:00Z'});
  const disk={async list(path){return path===root?[folder,other,typo].map(path=>({type:'dir',path,name:path.slice(root.length)})):
    [...records.keys()].filter(p=>p.startsWith(path+'/')).map(stat);},
    async stat(path){return stat(path);},async download(path){return records.get(path);},
    async upload(){assert.fail('Read-only scanner cannot upload');}};
  const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic',DOCTORS_DISK_WRITE_ENABLED:'1'},disk,
    listPatients:async()=>[{id:'a',childName:'Тестов Пациент',episode:'2024-02-01'}]});
  await scanner.start();scanner.stop();
  assert.equal(scanner.get('a','2024-02-01').discharge,'2024-02-20');
  assert.equal(scanner.get('a','2024-03-01'),null);
  assert.equal(scanner.diagnostics().issues.unmatchedCandidate,1);
  assert.equal(scanner.diagnostics().issues.otherEpisode,1);
});

test('an explicit alternative surname matches a unique current patient and verifies the file for writing',async()=>{
  const root='disk:/',folder=root+'Образцова';
  const folderPath=folder+'/План.xlsx',rootPath=root+'План итог Примерова.xlsx';
  const files=new Map([
    [folderPath,book('01.02.2024-18.02.2024','Образцова София Сергеевна')],
    [rootPath,book('01.02.2024-20.02.2024','София Примерова Сергеевна')]
  ]);
  const stat=path=>({type:'file',name:path.split('/').at(-1),path,sha256:hash(files.get(path))});
  const disk={async list(path){return path===root?[{type:'dir',path:folder,name:'Образцова'},stat(rootPath)]:[stat(folderPath)];},
    async stat(path){return stat(path);},async download(path){return files.get(path);}};
  const patient={id:'a',childName:'Примерова (Образцова) София Сергеевна',episode:'2024-02-01'};
  const scan=async patients=>{
    const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},
      disk,listPatients:async()=>patients});
    await scanner.start();scanner.stop();
    return scanner.get(patient.id,patient.episode);
  };
  const unique=await scan([patient]);
  assert.equal(unique.discharge,'2024-02-20');
  assert.equal(unique.writeReady,true);
  assert.deepEqual(new Set(unique.targets.map(plan=>plan.path)),new Set([folderPath,rootPath]));
  const namesake={...patient,id:'b',childName:'Образцова София Сергеевна'};
  const ambiguous=await scan([patient,namesake]);
  assert.deepEqual(ambiguous.targets.map(plan=>plan.path),[rootPath]);
  const matcher=createDoctorNameMatcher([{baseKey:'софия',preferredName:'София',variants:['Соня']}]);
  const options=doctorNameOptions(patient.childName);
  assert.ok(!matcher.matchesOptions('Образцова Соня Сергеевна',options));
  assert.ok(!matcher.matchesOptions('Образцова София Ивановна',options));
  assert.ok(!matcher.matchesOptions('Другая София Сергеевна',options));
});

test('smart writer expands date-only numeric cells only on explicit opt-in',()=>{
  const zip=modifySyntheticBook(book('01.02.2024'),s=>s.replace('<c r="C4" s="1" t="s"><v>0</v></c>','<c r="C4" s="1"><v>45323</v></c>'));
  zip.addFile('xl/styles.xml',Buffer.from('<styleSheet xmlns="'+SHEET+'"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'));
  const original=zip.toBuffer();
  assert.throws(()=>updatePlanDischarge(original,'2024-02-20'));
  const next=updatePlanDischarge(original,'2024-02-20',{allowNative:true});
  assert.equal(readPlanDates(next).admission,'2024-02-01');
  assert.equal(readPlanDates(next).discharge,'2024-02-20');
  assert.match(new AdmZip(next).readAsText('xl/worksheets/sheet1.xml'),/<f>C6\*D6<\/f>/);
  assert.deepEqual(new AdmZip(next).readFile('xl/styles.xml'),zip.readFile('xl/styles.xml'));
  const withTime=modifySyntheticBook(original,s=>s.replace('45323','45323.5')).toBuffer();
  assert.throws(()=>updatePlanDischarge(withTime,'2024-02-20',{allowNative:true}),/time/);
});
test('smart write requires a separate generation and root file name remains a hint',()=>{
  const env={DOCTORS_DISK_ROOT:'disk:/',DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic',
    DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-1',DOCTORS_DISK_WRITE_ENABLED:'1'};
  const storage={configured:true,removeObject(){}};
  assert.equal(smartWritePolicy(env,storage),null);
  assert.ok(smartWritePolicy({...env,DOCTORS_DISK_SMART_WRITE_ENABLED:'1'},storage));
  assert.equal(smartWritePolicy({...env,DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'0'},storage),null);
  const parts=doctorNameOptions('Тестов Пациент');
  assert.ok(candidateRootPlan('План итог Тестов.xlsx',parts));
  assert.ok(!candidateRootPlan('План итог Тестович.xlsx',parts));
});
test('doctor edit writes verified folder and root plans, ignores older and unrelated stays, cleans temporary copies',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool),root='disk:/',folder=root+'Тестов Пациент',id='synthetic-'+randomUUID();
  const patient={id,childName:'Тестов Пациент',episode:'2024-02-01',registry:true,registryDischarge:'2024-02-10'};
  const nested=folder+'/Ноябрь',deep=nested+'/Документы';
  const ordinary=folder+'/План.xlsx',final=deep+'/План итог.xlsx',named=root+'План Тестов.xlsx',
    old=nested+'/План старый.xlsx',wrong=deep+'/План чужой.xlsx';
  const records=new Map([[ordinary,book('01.02.2024')],[final,book('01.02.2024-16.02.2024')],
    [named,book('01.02.2024-14.02.2024')],[old,book('01.01.2024-16.01.2024')],
    [wrong,book('01.02.2024-18.02.2024','Другой Пациент')]]);
  const stat=path=>({type:'file',name:path.split('/').at(-1),path,sha256:hash(records.get(path)),modified:'2024-02-05T00:00:00Z'});
  const writes=[],backups=new Map();
  const dir=path=>({type:'dir',path,name:path.split('/').at(-1)});
  const disk={async list(path){return path===root?[dir(folder),stat(named)]:
    [...[nested,deep].map(dir),...[...records.keys()].map(stat)].filter(item=>directDiskChild(path,item));},
    async stat(path){return stat(path);},async download(path){return records.get(path);},
    async upload(path,bytes){assert.ok(backups.size>=6);writes.push(path);records.set(path,bytes);}};
  const storage={configured:true,async hasObject(key){return backups.has(key);},
    async putBuffer(key,bytes){backups.set(key,bytes);},async sha256Object(key){return hash(backups.get(key));},
    async removeObject(key){backups.delete(key);return true;}};
  const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic',
    DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-'+randomUUID()};
  const listPatients=async()=>[patient],greenwood={configured:true,diagnostics:()=>({})};
  const create=()=>{
    const scanner=createDoctorsDiskRead({env,sql,storage,disk,listPatients});
    const local=createDoctorsLocalDates({sql,greenwood,listPatients,diskRead:scanner});
    return {scanner,local};
  };
  const first=create();await first.scanner.start();first.scanner.stop();
  const before=await first.local.dates(id,patient);
  assert.equal(before.discharge,'2024-02-16');
  assert.equal(before.dischargeSource,'disk');
  assert.equal((await first.local.enqueue(id,'2024-02-21',before.revision)).ok,true);
  assert.equal((await first.local.dates(id,patient)).diskWriteStatus,'pending');
  const second=create();await second.scanner.start();second.scanner.stop();
  assert.deepEqual(new Set(writes),new Set([ordinary,final,named]));
  for(const path of writes)assert.equal(readPlanDates(records.get(path)).discharge,'2024-02-21');
  assert.equal(readPlanDates(records.get(old)).discharge,'2024-01-16');
  assert.equal(readPlanDates(records.get(wrong)).discharge,'2024-02-18');
  assert.equal(backups.size,0);
  assert.equal((await second.local.dates(id,patient)).diskWriteStatus,'synced');
  const third=create();await third.scanner.start();third.scanner.stop();
  const current=await third.local.dates(id,patient);
  assert.equal((await third.local.enqueue(id,'2024-02-25',current.revision)).ok,true);
  records.set(final,book('01.02.2024-24.02.2024'));
  const fourth=create();await fourth.scanner.start();fourth.scanner.stop();
  assert.equal(writes.length,3,'independent edit prevents all further writes');
  assert.equal((await fourth.local.dates(id,patient)).diskWriteStatus,'conflict');
  assert.equal((await fourth.local.dates(id,patient,undefined,true)).syncIssue.reason,'dateChanged');
  // With the old baseline restored, conflict recovery is safe without a new edit.
  records.set(final,book('01.02.2024-21.02.2024'));
  const recovered=create();await recovered.scanner.start();recovered.scanner.stop();
  const recoveredAgain=create();await recoveredAgain.scanner.start();recoveredAgain.scanner.stop();
  assert.equal((await recoveredAgain.local.dates(id,patient,undefined,true)).diskWriteStatus,'synced');
  assert.equal((await recoveredAgain.local.dates(id,patient,undefined,true)).syncIssue,undefined);
});

test('backfill migrates only saved current local dates and rebases unrelated workbook changes',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool),root='disk:/',folder=root+'Тестов Пациент',id='synthetic-'+randomUUID();
  const patient={id,childName:'Тестов Пациент',episode:'2024-02-01',registry:true,registryDischarge:'2024-02-10'};
  const nested=folder+'/Ноябрь',deep=nested+'/Документы';
  const ordinary=folder+'/План.xlsx',final=deep+'/План итог.xlsx',named=root+'План Тестов.xlsx',
    old=nested+'/План старый.xlsx',wrong=deep+'/План чужой.xlsx';
  const records=new Map([[ordinary,book('01.02.2024')],[final,book('01.02.2024-16.02.2024')],
    [named,book('01.02.2024-14.02.2024')],[old,book('01.01.2024-16.01.2024')],
    [wrong,book('01.02.2024-18.02.2024','Другой Пациент')]]);
  const stat=path=>({type:'file',name:path.split('/').at(-1),path,sha256:hash(records.get(path)),modified:'2024-02-05T00:00:00Z'});
  const writes=[],backups=new Map();
  const dir=path=>({type:'dir',path,name:path.split('/').at(-1)});
  const disk={async list(path){return path===root?[dir(folder),stat(named)]:
    [...[nested,deep].map(dir),...[...records.keys()].map(stat)].filter(item=>directDiskChild(path,item));},
    async stat(path){return stat(path);},async download(path){return records.get(path);},
    async upload(path,bytes){assert.ok(backups.size>=6);writes.push(path);records.set(path,bytes);}};
  const storage={configured:true,async hasObject(key){return backups.has(key);},
    async putBuffer(key,bytes){backups.set(key,bytes);},async sha256Object(key){return hash(backups.get(key));},
    async removeObject(key){backups.delete(key);return true;}};
  const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic',
    DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-'+randomUUID()};
  const listPatients=async()=>[patient],greenwood={configured:true,diagnostics:()=>({})};
  const create=(mode='on')=>{
    const scanner=createDoctorsDiskRead({env:{...env,DOCTORS_DISK_SMART_WRITE_ENABLED:mode==='off'?'0':'1',
      DOCTORS_DISK_BACKFILL_LOCAL_ENABLED:mode==='backfill'?'1':'0'},sql,storage,disk,listPatients});
    const local=createDoctorsLocalDates({sql,greenwood,listPatients,diskRead:scanner});
    return {scanner,local};
  };
  const cycle=async mode=>{const app=create(mode);await app.scanner.start();app.scanner.stop();return app;};
  await cycle('backfill');assert.equal(writes.length,0,'inferred dates are never backfilled');
  const localOnly=await cycle('off');
  const before=await localOnly.local.dates(id,patient);
  assert.equal((await localOnly.local.enqueue(id,'2024-02-21',before.revision)).ok,true);
  const newer=await localOnly.local.dates(id,patient);
  assert.equal((await localOnly.local.enqueue(id,'2024-02-22',newer.revision)).ok,true);
  await cycle('on');assert.equal(writes.length,0,'backfill needs explicit opt-in');
  const originalList=disk.list;
  disk.list=async path=>path===root?[dir(folder)]:[];
  const waiting=await cycle('backfill');
  assert.equal(waiting.scanner.diagnostics().issues.writeBackfillWaiting,1);
  assert.equal(writes.length,0);
  disk.list=originalList;
  const queued=await cycle('backfill');
  assert.equal(queued.scanner.diagnostics().issues.writeBackfillQueued,1);
  assert.equal((await queued.local.dates(id,patient)).diskWriteStatus,'pending');
  assert.equal(writes.length,0);
  const synced=await cycle('backfill');
  assert.equal((await synced.local.dates(id,patient)).diskWriteStatus,'synced');
  assert.deepEqual(new Set(writes),new Set([ordinary,final,named]));
  for(const path of writes)assert.equal(readPlanDates(records.get(path)).discharge,'2024-02-22');
  assert.equal(readPlanDates(records.get(old)).discharge,'2024-01-16');
  assert.equal(readPlanDates(records.get(wrong)).discharge,'2024-02-18');
  await cycle('backfill');assert.equal(writes.length,3,'restart does not repeat completed backfill');
  const latest=await cycle('backfill');
  const date=await latest.local.dates(id,patient);
  assert.equal((await latest.local.enqueue(id,'2024-02-25',date.revision)).ok,true);
  records.set(final,modifySyntheticBook(records.get(final),s=>s.replace('<f>C6*D6</f>','<f>C6+D6</f>')).toBuffer());
  const rebase=await cycle('backfill');
  assert.equal(rebase.scanner.diagnostics().issues.writeRebased,1);
  assert.equal(writes.length,3);
  const completed=await cycle('backfill');
  assert.equal((await completed.local.dates(id,patient)).diskWriteStatus,'synced');
  assert.equal(writes.length,6);
  assert.equal(readPlanDates(records.get(final)).discharge,'2024-02-25');
  assert.match(new AdmZip(records.get(final)).readAsText('xl/worksheets/sheet1.xml'),/<f>C6\+D6<\/f>/);
  assert.equal(backups.size,0);
  const current=await cycle('backfill');
  assert.equal((await current.local.enqueue(id,'2024-02-26',(await current.local.dates(id,patient)).revision)).ok,true);
  records.set(final,book('01.02.2024-27.02.2024'));
  const conflict=await cycle('backfill');
  assert.equal((await conflict.local.dates(id,patient)).diskWriteStatus,'conflict');
  assert.equal(writes.length,6);
  await cycle('backfill');assert.equal(writes.length,6,'real date conflicts require explicit confirmation');
  // Existing queued date when the plan has not yet been created.
  disk.list=async path=>path===root?[]:[];
  const noFolder=await cycle('backfill');
  const noFolderDate=await noFolder.local.dates(id,patient,await noFolder.local.readDiskDisplay([patient]),true);
  assert.equal(noFolderDate.syncIssue.reason,'noFolder');
  assert.equal((await noFolder.local.enqueue(id,'2024-02-28',noFolderDate.revision)).ok,true);
  disk.list=async path=>path===root?[dir(folder)]:[];
  const noPlan=await cycle('backfill');
  assert.equal((await noPlan.local.dates(id,patient,undefined,true)).syncIssue.reason,'noPlan');
  records.set(ordinary,book('01.02.2024-01.01.2024'));
  disk.list=originalList;
  const retry=await cycle('backfill');
  assert.equal(retry.scanner.diagnostics().issues.writeQueuedAgain,1);
  const afterRetry=await cycle('backfill');
  assert.equal((await afterRetry.local.dates(id,patient,undefined,true)).diskWriteStatus,'synced');
  assert.equal(readPlanDates(records.get(final)).discharge,'2024-02-28');
  assert.equal((await afterRetry.local.dates(id,patient,undefined,true)).syncIssue,undefined);
});

test('display keeps its last complete Disk dates across failures and restarts without reusing write targets',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool);
  const root='disk:/',folder=root+'Тестов Пациент';
  const ordinary=folder+'/План.xlsx',final=folder+'/План итог.xlsx';
  const records=new Map([[ordinary,book('01.02.2024-16.02.2024')],[final,book('01.02.2024-20.02.2024')]]);
  const patient={id:'synthetic-'+randomUUID(),childName:'Тестов Пациент',
    registry:true,episode:'2024-02-01',registryDischarge:'2024-02-22'};
  const listPatients=async()=>[patient];
  const env={DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:randomUUID()};
  const greenwood={configured:true};
  let now=Date.now(),outage=false,unreadable=null;
  const stat=path=>({type:'file',name:path.split('/').at(-1),path,sha256:hash(records.get(path))});
  const disk={async list(path){
    if(outage)throw Error('simulated outage');
    return path===root?[{type:'dir',path:folder,name:'Тестов Пациент'}]:[...records.keys()].map(stat);
  },async stat(path){return stat(path);},async download(path){
    if(path===unreadable)throw Error('simulated file read failure');
    return records.get(path);
  }};
  const create=()=>{
    const scanner=createDoctorsDiskRead({env,sql,disk,listPatients,now:()=>now});
    const local=createDoctorsLocalDates({sql,greenwood,diskRead:scanner,listPatients});
    return {scanner,display:async()=>{
      const snapshot=await local.readDiskDisplay([patient]);
      return local.dates(patient.id,patient,snapshot);
    }};
  };
  const scan=async()=>{
    now+=1000;
    const instance=create();
    await instance.scanner.start();
    instance.scanner.stop();
    return instance;
  };
  assert.equal((await (await scan()).display()).discharge,'2024-02-20');
  assert.equal((await create().display()).discharge,'2024-02-20');
  outage=true;
  assert.equal((await (await scan()).display()).discharge,'2024-02-20');
  outage=false;
  unreadable=final;
  const partial=await scan();
  assert.equal((await partial.display()).discharge,'2024-02-20');
  assert.equal(partial.scanner.get(patient.id,patient.episode).writeReady,false);
  unreadable=null;
  records.delete(final);
  assert.equal((await (await scan()).display()).discharge,'2024-02-16');
  records.clear();
  assert.equal((await (await scan()).display()).discharge,'2024-02-22');
});

test('one-day admission mismatch is only an unconfirmed read candidate, never a write target',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План итог.xlsx';
  const bytes=book('02.02.2024-20.02.2024');
  const item={type:'file',path,name:'План итог.xlsx',sha256:hash(bytes),modified:'2024-02-04T00:00:00Z'};
  const patient={id:'synthetic',childName:'Тестов Пациент Отчество',episode:'2024-02-01'};
  const disk={async list(p){return p===root?[{type:'dir',path:folder,name:'Тестов Пациент'}]:[item];},async stat(){return item;},async download(){return bytes;},async upload(){assert.fail('must not write');}};
  const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});
  await scanner.start();scanner.stop();
  const result=scanner.get(patient.id,patient.episode);
  assert.equal(result.status,'admissionMismatch');
  assert.equal(result.discharge,null);
  assert.equal(result.candidateDischarge,'2024-02-20');
  assert.deepEqual(result.targets,[]);
  assert.equal(result.writeReady,false);
  const matcher=createDoctorNameMatcher([]);
  const parts=doctorNameOptions(patient.childName);
  const identities=[{p:patient,options:parts}];
  const plan={patient:'Тестов Пациент',admission:'2024-02-02',discharge:'2024-02-20'};
  assert.ok(nearAdmission(plan,patient,parts,identities,matcher));
  assert.ok(!nearAdmission({...plan,admission:'2024-02-03'},patient,parts,identities,matcher));
  assert.ok(!nearAdmission({...plan,patient:'Тестов Другой'},patient,parts,identities,matcher));
  assert.ok(!nearAdmission(plan,patient,parts,[...identities,{p:{...patient,id:'duplicate'},options:parts}],matcher));
});

test('nested scanner finds generic final plans, rejects unrelated episodes, and does not certify partial searches',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',nested=folder+'/2024',deep=nested+'/Документы',archive=folder+'/Архив',template=folder+'/Шаблон';
  const current=deep+'/План итог.xlsx',old=archive+'/План итог.xlsx',wrong=deep+'/План другой.xlsx',ordinary=folder+'/План.xlsx',ignored=template+'/План итог.xlsx';
  const files=new Map([[current,book('01.02.2024-23.02.2024')],[old,book('01.01.2024-17.01.2024')],[wrong,book('01.02.2024-28.02.2024','Другой Пациент')],[ordinary,book('01.02.2024-15.02.2024')],[ignored,book('01.02.2024-29.02.2024')]]);
  const dir=path=>({type:'dir',path,name:path.split('/').at(-1)});
  const stat=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(files.get(path))});
  let fail=false;
  const visited=[];
  const disk={async list(path){
    visited.push(path);if(path===deep&&fail)throw Error('unavailable');
    return [...[folder,nested,deep,archive,template].map(dir),...[...files.keys()].map(stat)].filter(item=>directDiskChild(path,item));
  },async stat(path){return stat(path);},async download(path){assert.notEqual(path,ignored);return files.get(path);}};
  const patient={id:'nested',childName:'Тестов Пациент',episode:'2024-02-01'};
  const run=async()=>{
    const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});
    await scanner.start();scanner.stop();return {result:scanner.get(patient.id,patient.episode),issues:scanner.diagnostics().issues};
  };
  const first=await run();
  assert.equal(first.result.discharge,'2024-02-23');
  assert.deepEqual(new Set(first.result.targets.map(t=>t.path)),new Set([ordinary,current]));
  assert.equal(first.issues.nestedFoldersRead,3);
  assert.equal(first.issues.nestedPlansFound,3);
  assert.equal(first.issues.otherEpisode,1);
  assert.equal(first.issues.patientMismatch,1);
  assert.ok(!visited.includes(template));
  fail=true;
  const incomplete=await run();
  assert.equal(incomplete.result.status,'incomplete');
  assert.equal(incomplete.result.discharge,null);
  assert.equal(incomplete.result.writeReady,false);
  assert.equal(incomplete.issues.folderRead,1);
});
test('nested depth and smart write paths share the same boundary',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',counts={};
  let depth=0;
  const result=await collectNestedPlans(folder,async path=>{
    depth++;
    return [{type:'dir',name:'Вложенная',path:path+'/Вложенная'}];
  },counts);
  assert.equal(depth,MAX_PLAN_SUBFOLDER_DEPTH+1);
  assert.equal(result.incomplete,true);
  assert.equal(counts.nestedFolderLimit,1);
  const limit=folder+'/Вложенная'.repeat(MAX_PLAN_SUBFOLDER_DEPTH);
  assert.equal(allowedSmartPlanWritePath(root,limit+'/План.xlsx'),true);
  assert.equal(allowedSmartPlanWritePath(root,limit+'/Ещё/План.xlsx'),false);
  assert.equal(allowedSmartPlanWritePath(root,folder+'/../План.xlsx'),false);
  assert.equal(allowedSmartPlanWritePath(root,folder+'/Шаблон/План.xlsx'),false);
  assert.equal(allowedSmartPlanWritePath(root,folder+'/medsi-doctors-test/План.xlsx'),false);
  assert.equal(allowedSmartPlanWritePath('disk:/Рабочая',folder+'/План.xlsx'),false);
  assert.equal(allowedPlanWritePath(root,folder+'/Вложенная/План.xlsx'),false);
});

test('educator shortcut is authenticated separately and exposes only read-only visible patients',async t=>{
  const listCalls=[];
  const secret='synthetic-key-that-is-more-than-32-characters';
  const sessions=createSessionService({sql:{begin:async()=>({auth:{generation_id:'fixture',created_at:0},profile:{}})},
    secret,login:'test',password:'test-pass',tutorVersion:'test-1'});
  const valid=sessions.loginTutor('test','test-pass');
  const parent=signCompatibleWorkerSession({role:'parent',phone10:'9000000000',authGeneration:'fixture',exp:Date.now()+86400000},secret);
  const expired=signCompatibleWorkerSession({role:'educator',exp:Date.now()-1},secret);
  const preview=signCompatibleWorkerSession({role:'parent',phone10:'9000000000',authGeneration:'fixture',preview:true,exp:Date.now()+86400000},secret);
  const service={
    sessions,
    doctorsRoster:{list:async options=>{
      listCalls.push(options);
      return [
        {id:'fixture-a',childName:'Test Patient',parents:[],admission:'2026-11-01',discharge:'2026-11-30',dischargeSource:'doctor',editable:true,hideable:true,revision:'private',diskWriteStatus:'pending',eegPlanned:true},
        {id:'fixture-b',childName:'Hidden Patient',parents:[],hidden:true}
      ];
    }}
  };
  const app=express();
  app.use('/doctors/api',createDoctorsRouter(service,{NEXT_TUTOR_LOGIN:'test',NEXT_TUTOR_PASSWORD:'test-pass',
    NEXT_SESSION_SECRET:'synthetic-key-that-is-more-than-32-characters',DOCTORS_LOCAL_HTTP:'1'}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
  const headers={'X-Medsi-Chat-Session':valid.d1Session.token};
  for(const endpoint of ['/educator-session','/educator-patients']){
    for(const denied of [{},{'X-Medsi-Tutor-Session':'invalid'},{'X-Medsi-Chat-Session':parent},{'X-Medsi-Chat-Session':expired},{'X-Medsi-Chat-Session':preview},{'X-Medsi-Chat-Session':parent,'X-Medsi-Tutor-Session':valid.token}]){
      assert.equal((await fetch(base+endpoint,{headers:denied})).status,401);
    }
  }
  assert.equal(listCalls.length,0);
  const session=await fetch(base+'/educator-session',{headers});
  assert.equal(session.status,200);assert.equal(session.headers.get('set-cookie'),null);
  assert.equal((await fetch(base+'/educator-session',{headers:{'X-Medsi-Tutor-Session':valid.token}})).status,200);
  const response=await fetch(base+'/educator-patients?includeHidden=1&refresh=1',{headers});
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(listCalls,[{refresh:true,includeHidden:false,includeWalkPermissions:true}]);
  assert.deepEqual((await response.json()).patients,[{
    id:'fixture-a',childName:'Test Patient',parents:[],admission:'2026-11-01',discharge:'2026-11-30',
    dischargeSource:'doctor',eegPlanned:true,eegCompleted:null,eegEditable:true,neuroPlanned:null,neuroCompleted:null,neuroEditable:false,walkAllowed:false,walkEditable:true,editable:false,hideable:false
  }]);
  for(const endpoint of ['/session','/patients','/reports','/diagnostics','/parent-directory','/phones'])
    assert.equal((await fetch(base+endpoint,{headers})).status,401);
  for(const endpoint of ['/discharge','/patient-visibility','/psychology','/educator-patients'])
    assert.equal((await fetch(base+endpoint,{method:'POST',headers:{...headers,'content-type':'application/json'},body:'{}'})).status,401);
});


test('calendar validates dates, annual birthdays and multi-day events',()=>{
  assert.equal(calendarDate('2024-02-29'),true);
  assert.equal(calendarDate('2025-02-29'),false);
  assert.equal(calendarDate('2025-04-31'),false);
  const birthday=validateWardEvent({title:' Тест ',category:'birthday',start:'2024-02-29',annual:true});
  assert.equal(birthday.title,'Тест');
  assert.equal(birthday.icon,'');
  assert.equal(birthday.description,'');
  assert.equal(validateWardEvent({...birthday,description:'  Details\r\nSecond line  '}).description,'Details\nSecond line');
  for(const description of [null,123,'x'.repeat(2001),'bad\x00text'])assert.throws(()=>validateWardEvent({...birthday,description}),/INVALID_CALENDAR_EVENT/);
  assert.equal(validateWardEvent({...birthday,icon:'gift'}).icon,'gift');
  assert.throws(()=>validateWardEvent({...birthday,icon:'<svg>'}),/INVALID_CALENDAR_EVENT/);
  assert.equal(wardEventOccurrence(birthday,'2025-02'),null);
  assert.equal(wardEventOccurrence(birthday,'2028-02').occurrenceStart,'2028-02-29');
  const vacation=validateWardEvent({title:'Тест',category:'vacation',start:'2026-11-28',end:'2026-12-03'});
  assert.equal(wardEventOccurrence(vacation,'2026-12').occurrenceEnd,'2026-12-03');
  assert.equal(wardEventOccurrence(vacation,'2027-01'),null);
  assert.throws(()=>validateWardEvent({...vacation,annual:true}),/INVALID_CALENDAR_EVENT/);
  assert.throws(()=>validateWardEvent({...vacation,category:'discharge'}),/INVALID_CALENDAR_EVENT/);
  assert.throws(()=>validateWardEvent({...vacation,end:'2026-11-27'}),/INVALID_CALENDAR_EVENT/);
  for(const category of ['birthday','party','therapy'])assert.throws(()=>validateWardEvent({...vacation,category}),/INVALID_CALENDAR_EVENT/);
  assert.equal(validateWardEvent({title:'Тест',category:'party',start:'2026-11-29'}).end,'2026-11-29');
  assert.equal(validateWardEvent({...vacation,category:'other'}).end,vacation.end);
});
test('calendar persists shared events and rejects stale revisions',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool),calendar=createWardCalendar(sql),id=randomUUID();
  const input={id,title:'Synthetic event',category:'other',start:'2026-11-29',end:'2026-12-02'};
  const saved=await calendar.save(input,'educator');
  try{
    assert.equal((await calendar.save(input,'educator')).event.revision,saved.event.revision);
    const doctor=createWardCalendar(sql);
    assert.equal((await doctor.list('2026-12')).events.find(e=>e.id===id).title,input.title);
    assert.equal((await doctor.list('2026-12')).events.find(e=>e.id===id).icon,'');
    const updated=await doctor.save({...input,title:'Synthetic updated',description:'Details\nSecond line',icon:'gift',revision:saved.event.revision},'doctor');
    assert.notEqual(updated.event.revision,saved.event.revision);
    assert.equal((await calendar.list('2026-11')).events.find(e=>e.id===id).icon,'gift');
    assert.equal((await calendar.list('2026-12')).events.find(e=>e.id===id).description,'Details\nSecond line');
    assert.equal((await calendar.save({...input,title:'Synthetic updated',revision:updated.event.revision},'educator')).event.description,'Details\nSecond line');
    assert.equal((await calendar.save({...input,title:'Synthetic updated',revision:updated.event.revision},'educator')).event.icon,'gift');
    await assert.rejects(()=>calendar.save({...input,title:'Stale',revision:saved.event.revision},'educator'),/CALENDAR_CONFLICT/);
    await assert.rejects(()=>calendar.remove({id,revision:saved.event.revision}),/CALENDAR_CONFLICT/);
    const cleared=await doctor.save({...input,title:'Synthetic updated',description:'',revision:updated.event.revision},'doctor');
    assert.notEqual(cleared.event.revision,updated.event.revision);
    assert.equal((await calendar.list('2026-12')).events.find(e=>e.id===id).description,'');
    await doctor.remove({id,revision:cleared.event.revision});
    assert.equal((await calendar.list('2026-11')).events.some(e=>e.id===id),false);
  }finally{await sql`DELETE FROM ward_calendar_events WHERE event_id=${id}`;}
});
test('calendar routes share staff data without granting doctor access to educator or parent',async t=>{
  let stored=null;
  const app=express();
  app.use('/doctors/api',createDoctorsRouter({
    doctorsRoster:{list:async()=>[]},
    sessions:{verifyWorker:async token=>token==='educator'?{role:'educator'}:token==='preview'?{role:'educator',preview:true}:token==='parent'?{role:'parent'}:null},
    wardCalendar:{list:async()=>({ok:true,events:stored?[stored]:[]}),save:async(body,actor)=>({ok:true,event:stored={...body,actor}}),remove:async()=>({ok:true})}
  },{DOCTORS_LOGIN:'synthetic-doctor',DOCTORS_PASSWORD:'synthetic-password',NEXT_SESSION_SECRET:'synthetic-test-secret',DOCTORS_LOCAL_HTTP:'1'}));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
  const get=(path,token)=>fetch(base+path,{headers:token?{'X-Medsi-Chat-Session':token}:{}});
  const post=(path,body,headers={})=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  for(const token of [null,'parent','preview'])assert.equal((await get('/educator-calendar?month=2026-11',token)).status,401);
  assert.equal((await post('/educator-calendar',{title:'Synthetic'},{'X-Medsi-Chat-Session':'educator'})).status,200);
  assert.equal((await get('/calendar?month=2026-11','educator')).status,401);
  assert.equal((await post('/discharge',{}, {'X-Medsi-Chat-Session':'educator'})).status,401);
  const login=await post('/login',{login:'synthetic-doctor',password:'synthetic-password'});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const result=await fetch(base+'/calendar?month=2026-11',{headers:{cookie}});
  assert.equal(result.status,200);
  assert.equal((await result.json()).events[0].actor,'educator');
  assert.equal((await post('/calendar',{title:'Synthetic 2'},{cookie,'sec-fetch-site':'cross-site'})).status,403);
  assert.equal((await post('/calendar',{title:'Synthetic 2'},{cookie})).status,200);
  assert.equal((await (await get('/educator-calendar?month=2026-11','educator')).json()).events[0].actor,'doctor');
});

test('daily staff shift validates roles, dates, names and revisions',()=>{
  const input={day:'2026-11-29',names:{nurse:[' Анна ','Анна'],psychologist:[],educator:['Тест'],doctor:[]}};
  assert.deepEqual(validateWardShift(input).names.nurse,['Анна']);
  assert.throws(()=>validateWardShift({...input,day:'2026-02-30'}),/INVALID_SHIFT/);
  assert.throws(()=>validateWardShift({...input,revision:'bad'}),/INVALID_SHIFT/);
  assert.throws(()=>validateWardShift({...input,names:{...input.names,parent:['Тест']}}),/INVALID_SHIFT/);
  assert.throws(()=>validateWardShift({...input,names:{...input.names,nurse:['']}}),/INVALID_SHIFT/);
});
test('daily staff shifts persist across staff roles and reject stale revisions',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool),calendar=createWardCalendar(sql),day='2099-11-29';
  const names={nurse:['Synthetic nurse'],psychologist:[],educator:['Synthetic educator'],night:[],doctor:[]};
  const initial=await calendar.getShift(day);
  try{
    const saved=await calendar.saveShift({day,names,revision:initial.revision},'educator');
    assert.deepEqual((await createWardCalendar(sql).getShift(day)).names,names);
    await assert.rejects(()=>calendar.saveShift({day,names,revision:initial.revision},'doctor'),/SHIFT_CONFLICT/);
    const update=await calendar.saveShift({day,names:{...names,doctor:['Synthetic doctor']},revision:saved.revision},'doctor');
    assert.notEqual(update.revision,saved.revision);
    await assert.rejects(()=>calendar.saveShift({day,names,revision:update.revision},'parent'),/INVALID_SHIFT/);
  }finally{await sql`DELETE FROM ward_staff_shifts WHERE shift_date=${day}`;}
});

test('educator weekly template uses exact weekdays and independent returned objects',()=>{
  const expected=[
    [['Денис','double'],['Катя','double'],['Влада','midday']],
    [['Инна','morning'],['Влада','morning'],['Катя','midday'],['Лиза','evening'],['Денис','evening']],
    [['Инна','morning'],['Лиза','morning'],['Катя','evening'],['Денис','evening']],
    [['Инна','morning'],['Катя','morning'],['Лиза','evening'],['Денис','evening']],
    [['Лиза','morning'],['Таня','midday'],['Инна','evening'],['Влада','evening']],
    [['Инна','morning'],['Лиза','midday'],['Таня','evening'],['Влада','evening']],
    [['Таня','morning'],['Влада','morning'],['Катя','midday'],['Денис','evening']]
  ];
  for(let i=0;i<7;i++){
    const monday=new Date('2026-11-30T00:00:00Z');monday.setUTCDate(monday.getUTCDate()+i);
    assert.deepEqual(defaultEducatorShifts(monday.toISOString().slice(0,10)).map(e=>[e.name,e.shift]),expected[i]);
  }
  const roster=defaultEducatorShifts('2026-11-30');roster[0].name='Changed';
  assert.equal(defaultEducatorShifts('2026-12-07')[0].name,'Денис');
  const input={day:'2026-11-30',names:{nurse:[],psychologist:[],educator:['Денис'],doctor:[]},educatorShifts:[{name:'Денис',shift:'double'}]};
  assert.deepEqual(validateWardShift(input).educatorShifts,input.educatorShifts);
  assert.throws(()=>validateWardShift({...input,educatorShifts:[{name:'Денис',shift:'unknown'}]}),/INVALID_SHIFT/);
});
test('Monday educator schedule changes only from 28 December 2026 and repeats without affecting other weekdays',()=>{
  const past=[{name:'Денис',shift:'double'},{name:'Катя',shift:'double'},{name:'Влада',shift:'midday'}];
  const revised=[{name:'Денис',shift:'midday'},{name:'Катя',shift:'double'},{name:'Влада',shift:'evening'}];
  assert.deepEqual(defaultEducatorShifts('2026-12-21'),past);
  for(const day of ['2026-12-28','2027-01-04','2027-12-27','2099-12-21']){
    assert.deepEqual(defaultEducatorShifts(day),revised);
  }
  for(let offset=1;offset<7;offset++){
    const old=new Date('2026-12-21T00:00:00Z'),now=new Date('2026-12-28T00:00:00Z');
    old.setUTCDate(old.getUTCDate()+offset);now.setUTCDate(now.getUTCDate()+offset);
    assert.deepEqual(defaultEducatorShifts(now.toISOString().slice(0,10)),defaultEducatorShifts(old.toISOString().slice(0,10)));
  }
  const roster=defaultEducatorShifts('2026-12-28');roster[0].shift='morning';
  assert.deepEqual(defaultEducatorShifts('2027-01-04'),revised);
});
test('educator shift template stays live on unrelated saves and supports empty date overrides',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool),calendar=createWardCalendar(sql),day='2099-12-14';
  try{
    const initial=await calendar.getShift(day);
    assert.deepEqual(initial.educatorShifts,[{name:'Денис',shift:'midday'},{name:'Катя',shift:'double'},{name:'Влада',shift:'evening'}]);
    assert.deepEqual(initial.educatorShifts,defaultEducatorShifts(day));
    const saved=await calendar.saveShift({...initial,names:{...initial.names,nurse:['Synthetic nurse']}},'educator');
    const [[row]]=await sql`SELECT educator_shifts_json FROM ward_staff_shifts WHERE shift_date=${day}`;
    assert.equal(row.educator_shifts_json,null);
    const cleared=await calendar.saveShift({...saved,names:{...saved.names,educator:[]},educatorShifts:[]},'doctor');
    assert.deepEqual((await calendar.getShift(day)).names.educator,[]);
    assert.deepEqual((await calendar.getShift('2099-12-21')).educatorShifts,defaultEducatorShifts('2099-12-21'));
    await calendar.saveShift({...cleared,names:{...cleared.names,educator:['Synthetic']},educatorShifts:[{name:'Synthetic',shift:'midday'}]},'educator');
    assert.deepEqual((await calendar.getShift(day)).educatorShifts,[{name:'Synthetic',shift:'midday'}]);
  }finally{await sql`DELETE FROM ward_staff_shifts WHERE shift_date=${day}`;}
});

test('specialist weekly defaults and confirmed December night rotation match the roster',()=>{
 const doctors=[
  ['Рещикова А.М.','Антропова Е.А.'],
  ['Сушкевич А.Г.','Рещикова А.М.','Антропова Е.А.'],
  ['Сушкевич А.Г.','Рещикова А.М.','Антропова Е.А.'],
  ['Сушкевич А.Г.','Рещикова А.М.','Антропова Е.А.'],
  ['Сушкевич А.Г.','Антропова Е.А.'],
  ['Сушкевич А.Г.','Шкуратова К.Ф.'],
  ['Рещикова А.М.','Шкуратова К.Ф.']
 ];
 const psychologists=[
  ['Ахмерова П.С.','Живило Е.В.'],
  ['Азнаурьянц Н.Н.','Живило Е.В.','Татаринова Е.А.'],
  ['Азнаурьянц Н.Н.','Ахмерова П.С.','Живило Е.В.','Татаринова Е.А.'],
  ['Азнаурьянц Н.Н.','Ахмерова П.С.','Живило Е.В.','Татаринова Е.А.'],
  ['Азнаурьянц Н.Н.','Живило Е.В.','Татаринова Е.А.'],
  ['Азнаурьянц Н.Н.','Татаринова Е.А.'],
  ['Ахмерова П.С.']
 ];
 for(let i=0;i<7;i++){
  const date=new Date('2026-11-30T00:00:00Z');date.setUTCDate(date.getUTCDate()+i);
  const roster=defaultStaffShifts(date.toISOString().slice(0,10));
  assert.deepEqual(roster.doctor,doctors[i]);assert.deepEqual(roster.psychologist,psychologists[i]);
 }
 // The confirmed December sheet has two date-specific deviations from 2/2.
 const decemberAnna=new Set([2,3,6,7,10,11,14,15,18,19,22,23,26,27,29,30]);
 const decemberNastya=new Set([1,4,5,8,9,12,13,16,17,20,21,24,25,28]);
 for(let date=1;date<=31;date++){
  const day='2026-12-'+String(date).padStart(2,'0');
  const expected=decemberAnna.has(date)?['Аня']:decemberNastya.has(date)?['Настя']:[];
  assert.deepEqual(defaultStaffShifts(day).night,expected,day);
 }
 assert.deepEqual(defaultStaffShifts('2027-01-01').night,['Настя']);
 assert.deepEqual(defaultStaffShifts('2027-01-02').night,['Настя']);
 assert.deepEqual(defaultStaffShifts('2027-01-03').night,['Аня']);
 assert.deepEqual(defaultStaffShifts('2026-11-30').night,['Настя']);
});
test('night shift corrections follow Moscow calendar dates and preserve explicit overrides',async()=>{
 const client=readFileSync(new URL('../../../tutors/ward-calendar.js',import.meta.url),'utf8').replace('Object.freeze({mount});','Object.freeze({today});');
 for(const [instant,date,expected] of [
  ['2026-12-28T17:00:00Z','2026-12-28',['Настя']],
  ['2026-12-29T17:00:00Z','2026-12-29',['Аня']],
  ['2026-12-29T20:59:59Z','2026-12-29',['Аня']],
  ['2026-12-29T21:00:00Z','2026-12-30',['Аня']],
  ['2026-12-30T17:00:00Z','2026-12-30',['Аня']]
 ]){
  const window={};
  class FixedDate extends Date{constructor(...args){super(...(args.length?args:[instant]))}}
  runInNewContext(client,{window,Date:FixedDate,Intl});
  const day=window.MedsiWardCalendar.today();
  assert.equal(day,date,instant);
  assert.deepEqual(defaultStaffShifts(day).night,expected);
 }
 let row=null;
 const calendar=createWardCalendar(async(strings)=>{
  const query=strings.join('?');
  if(query.includes('SELECT names_json,revision,educator_shifts_json,staff_overrides_json'))return [[row]];
  if(query.includes('SELECT staff_role,staff_name FROM ward_calendar_events'))return [[]];
  if(query.includes('CREATE TABLE')||query.includes('ALTER TABLE'))return [[]];
  throw Error('Unexpected SQL: '+query);
 });
 assert.deepEqual((await calendar.getShift('2026-12-29')).names.night,['Аня']);
 assert.deepEqual((await calendar.getShift('2026-12-31')).names.night,[]);
 row={names_json:JSON.stringify({night:['Настя']}),revision:'synthetic',educator_shifts_json:null,staff_overrides_json:'{}'};
 assert.deepEqual((await calendar.getShift('2026-12-29')).names.night,['Аня'],'old default is not an explicit override');
 row.staff_overrides_json=JSON.stringify({night:['Настя']});
 assert.deepEqual((await calendar.getShift('2026-12-29')).names.night,['Настя'],'explicit replacement still wins');
 assert.deepEqual((await calendar.getShift('2026-12-31')).names.night,['Настя'],'no invented default does not erase a replacement');
 row.staff_overrides_json=JSON.stringify({night:[]});
 assert.deepEqual((await calendar.getShift('2026-12-29')).names.night,[],'explicit empty remains authoritative');
 row.staff_overrides_json=null;
 assert.deepEqual((await calendar.getShift('2026-12-29')).names.night,['Настя'],'legacy nonempty override is preserved');
});
test('the temporary shift exclusion applies from 28 December to all upcoming weekdays, not to the past',()=>{
  for(let offset=0;offset<7;offset++){
    const before=new Date('2026-12-21T00:00:00Z'),after=new Date('2026-12-28T00:00:00Z');
    before.setUTCDate(before.getUTCDate()+offset);after.setUTCDate(after.getUTCDate()+offset);
    const previous=defaultStaffShifts(before.toISOString().slice(0,10));
    const updated=defaultStaffShifts(after.toISOString().slice(0,10));
    assert.deepEqual(updated.psychologist,previous.psychologist.filter(name=>name!=='Азнаурьянц Н.Н.'));
    assert.deepEqual(updated.doctor,previous.doctor);
  }
  assert.ok(defaultStaffShifts('2026-12-22').psychologist.includes('Азнаурьянц Н.Н.'));
  assert.ok(!defaultStaffShifts('2027-01-05').psychologist.includes('Азнаурьянц Н.Н.'));
});
test('existing shift overrides and stale saves cannot restore the removed employee, historical shifts and vacation directory are preserved',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());
 const sql=createPostgresSql(pool),calendar=createWardCalendar(sql),future='2097-12-15',past='2026-12-22';
 const names={nurse:['Азнаурьянц','Synthetic nurse'],educator:['Азнаурьянц Н.Н.','Synthetic educator'],doctor:[],night:[],psychologist:['Наталья Азнаурьянц','Азнаурьянц О.О.','Наталья Другова']};
 const educatorShifts=names.educator.map(name=>({name,shift:'morning'}));
 const overrides={psychologist:names.psychologist,doctor:[],night:[]};
 const stored=JSON.stringify(names);
 try{
  await calendar.getShift(future);
  for(const day of [past,future])await sql`INSERT INTO ward_staff_shifts(shift_date,names_json,revision,updated_by,educator_shifts_json,staff_overrides_json) VALUES(${day},${stored},${randomUUID()},'synthetic',${JSON.stringify(educatorShifts)},${JSON.stringify(overrides)})`;
  const historical=await calendar.getShift(past);assert.deepEqual(historical.plannedNames,names);
  const current=await calendar.getShift(future);
  assert.deepEqual(current.plannedNames.psychologist,['Азнаурьянц О.О.','Наталья Другова']);
  assert.deepEqual(current.names.nurse,['Synthetic nurse']);
  assert.deepEqual(current.plannedEducatorShifts,[{name:'Synthetic educator',shift:'morning'}]);
  assert.deepEqual(current.educatorShifts,current.plannedEducatorShifts);
  const [[raw]]=await sql`SELECT names_json FROM ward_staff_shifts WHERE shift_date=${future}`;
  assert.equal(raw.names_json,stored,'existing source row is not silently rewritten on read');
  const staleNames={...current.plannedNames,psychologist:[...current.plannedNames.psychologist,'Н. Н. Азнаурьянц']};
  const saved=await calendar.saveShift({day:future,revision:current.revision,names:staleNames,educatorShifts:current.plannedEducatorShifts,planned:true},'educator');
  assert.deepEqual(saved.plannedNames.psychologist,current.plannedNames.psychologist);
  assert.deepEqual((await calendar.getShift(future)).plannedNames.psychologist,current.plannedNames.psychologist);
  const [[historicalRow]]=await sql`SELECT names_json FROM ward_staff_shifts WHERE shift_date=${past}`;
  assert.equal(historicalRow.names_json,stored);
  assert.ok((await calendar.staffDirectory()).staff.psychologist.includes('Азнаурьянц Н.Н.'),'vacation directory is not modified');
 }finally{for(const day of [past,future])await sql`DELETE FROM ward_staff_shifts WHERE shift_date=${day}`;}
});
test('staff role overrides remain per-date, preserve hidden nurses and distinguish empty overrides',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());
 const sql=createPostgresSql(pool),calendar=createWardCalendar(sql),day='2099-12-15';
 try{
  const initial=await calendar.getShift(day),defaults=defaultStaffShifts(day);
  for(const role of ['doctor','psychologist','night'])assert.deepEqual(initial.names[role],defaults[role]);
  const saved=await calendar.saveShift({...initial,names:{...initial.names,nurse:['Synthetic nurse'],night:[]}},'educator');
  const [[row]]=await sql`SELECT staff_overrides_json FROM ward_staff_shifts WHERE shift_date=${day}`;
  assert.deepEqual(JSON.parse(row.staff_overrides_json),{night:[]});
  const loaded=await calendar.getShift(day);assert.deepEqual(loaded.names.nurse,['Synthetic nurse']);assert.deepEqual(loaded.names.night,[]);
  assert.deepEqual(loaded.names.doctor,defaults.doctor);
  const legacyNames={...loaded.names};delete legacyNames.night;
  const legacySaved=await calendar.saveShift({...saved,names:legacyNames},'doctor');
  assert.deepEqual(legacySaved.names.night,[]);
  assert.deepEqual((await calendar.getShift('2099-12-16')).names.night,defaultStaffShifts('2099-12-16').night);
 }finally{await sql`DELETE FROM ward_staff_shifts WHERE shift_date=${day}`;}
});

test('staff vacations mask roster without changing planned shifts and remain separate from events',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());
 const sql=createPostgresSql(pool),calendar=createWardCalendar(sql),day='2098-12-01',id=randomUUID();
 const initial=await calendar.getShift(day),employee=initial.names.educator[0];
 try{
  const directory=await calendar.staffDirectory();
  assert.ok(directory.staff.educator.includes(employee));
  const saved=await calendar.save({id,category:'vacation',staffRole:'educator',staffName:employee,start:day,end:'2098-12-07'},'educator');
  const month=await calendar.list('2098-12');
  assert.ok(!month.events.some(e=>e.id===id));assert.ok(month.vacations.some(e=>e.id===id));
  const masked=await calendar.getShift(day);
  assert.ok(!masked.names.educator.includes(employee));assert.deepEqual(masked.plannedNames,initial.names);
  const names={...masked.plannedNames,educator:[...masked.plannedNames.educator,'Synthetic replacement']};
  const educatorShifts=[...masked.plannedEducatorShifts,{name:'Synthetic replacement',shift:'morning'}];
  const replaced=await calendar.saveShift({day,revision:masked.revision,names,educatorShifts,planned:true},'educator');
  assert.ok(!replaced.names.educator.includes(employee));assert.ok(replaced.names.educator.includes('Synthetic replacement'));
  await calendar.remove({id,revision:saved.event.revision});
  assert.ok((await calendar.getShift(day)).names.educator.includes(employee));
 }finally{await sql`DELETE FROM ward_calendar_events WHERE event_id=${id}`;await sql`DELETE FROM ward_staff_shifts WHERE shift_date=${day}`;}
});

test('write generation survives removal or change of the old environment variable without changing pending job scope',async()=>{
 let row=null;
 const sql={async begin(_opts,fn){return fn(async(strings,...values)=>{
  const q=strings.join('?');
  if(q.includes('INSERT INTO migration_state')){row??=values[1];return [[]]}
  if(q.includes('SELECT cursor_value FROM migration_state'))return [[{cursor_value:row}]];
  throw Error('Unexpected generation query');
 })}};
 const env={DOCTORS_DISK_ROOT:'disk:/',DOCTORS_DISK_TOKEN:'synthetic-token',DOCTORS_GREENWOOD_SHEET_ID:'synthetic-registry',DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'synthetic-generation-1'};
 const storage={configured:true,removeObject(){}};
 const original=smartWritePolicy(env,storage);
 assert.equal(await prepareDoctorWriteGeneration(sql,env),env.DOCTORS_DISK_WRITE_EPOCH);
 const {DOCTORS_DISK_WRITE_EPOCH,...reduced}=env;
 const persisted=await prepareDoctorWriteGeneration(sql,reduced);
 assert.equal(persisted,DOCTORS_DISK_WRITE_EPOCH);
 assert.equal(smartWritePolicy({...reduced,DOCTORS_DISK_WRITE_EPOCH:persisted},storage).scope,original.scope);
 assert.equal(await prepareDoctorWriteGeneration(sql,{...env,DOCTORS_DISK_WRITE_EPOCH:'synthetic-generation-2'}),persisted);
 assert.equal(smartWritePolicy({...reduced,DOCTORS_DISK_WRITE_EPOCH:persisted,DOCTORS_DISK_CONCURRENT_EDIT_ACK:'0'},storage),null);
 assert.equal(smartWritePolicy({...reduced,DOCTORS_DISK_WRITE_EPOCH:persisted,DOCTORS_DISK_SMART_WRITE_ENABLED:'0'},storage),null);
 assert.notEqual(smartWritePolicy({...reduced,DOCTORS_DISK_WRITE_EPOCH:persisted,DOCTORS_DISK_TOKEN:'other-token'},storage).scope,original.scope);
 row=null;
 const fresh=await prepareDoctorWriteGeneration(sql,reduced);
 assert.match(fresh,/^[A-Za-z0-9_-]{12,128}$/);
 assert.notEqual(fresh,persisted);
 assert.equal(await prepareDoctorWriteGeneration(sql,reduced),fresh);
 row='invalid';
 await assert.rejects(prepareDoctorWriteGeneration(sql,reduced),/Invalid persisted/);
});

test('alternate Excel layout reads only explicit fields and writes a separate discharge cell',()=>{
 const zip=modifySyntheticBook(book('01/11/2026'),s=>s.replace('Дата, время:','Дата поступления:').replace('Ф.И.О. пациента, возраст:','ФИО пациента').replace('<row r="6">','<row r="6"><c r="B6" t="inlineStr"><is><t>Дата выписки:</t></is></c><c r="C6" t="inlineStr"><is><t>20/11/2026</t></is></c>'));
 zip.updateFile('xl/workbook.xml',Buffer.from(zip.readAsText('xl/workbook.xml').replace('ДЕТСКИЙ СТАЦИОНАР','План обследования и лечения')));
 const source=zip.toBuffer(),before=readPlanDates(source);
 assert.deepEqual(before,{admission:'2026-11-01',discharge:'2026-11-20',patient:'Тестов Пациент 15 лет'});
 const after=updatePlanDischarge(source,'2026-11-27',{allowNative:true});
 assert.equal(readPlanDates(after).discharge,'2026-11-27');
 assert.match(new AdmZip(after).readAsText('xl/worksheets/sheet1.xml'),/27\/11\/2026/);
 assert.deepEqual(new AdmZip(after).readFile('xl/sharedStrings.xml'),zip.readFile('xl/sharedStrings.xml'));
 assert.match(new AdmZip(after).readAsText('xl/worksheets/sheet1.xml'),/<f>C6\*D6<\/f>/);
 const empty=modifySyntheticBook(source,s=>s.replace('<is><t>20/11/2026</t></is>','<is><t></t></is>')).toBuffer();
 assert.equal(readPlanDates(empty).discharge,null);
 assert.equal(readPlanDates(updatePlanDischarge(empty,'2026-11-27',{allowNative:true})).discharge,'2026-11-27');
 const missing=modifySyntheticBook(source,s=>s.replace('<c r="C6" t="inlineStr"><is><t>20/11/2026</t></is></c>','')).toBuffer();
 assert.throws(()=>readPlanDates(missing),error=>error.planCode==='missingPlanFields');
 const admissionOnly=modifySyntheticBook(book('01.11.2026'),s=>s.replace('Дата, время:','Дата поступления:')).toBuffer();
 assert.equal(readPlanDates(admissionOnly).admission,'2026-11-01');assert.throws(()=>updatePlanDischarge(admissionOnly,'2026-11-27',{allowNative:true}),/discharge field/);
 const ambiguous=modifySyntheticBook(source,s=>s.replace('Дата поступления:','Дата, время:')).toBuffer();
 assert.throws(()=>readPlanDates(ambiguous),/Ambiguous/);
 assert.equal(readPlanDates(updatePlanDischarge(book('2026-11-01 – 2026-11-20'),'2026-11-27')).discharge,'2026-11-27');
});
test('dated hospitalization subfolder is searched, old plans excluded and mismatch distinguished',async()=>{
 const root='disk:/',folder=root+'Тестов Пациент, 12',sub=folder+'/госпитализация ноябрь 2026',plan=sub+'/План обследования.xlsx',old=folder+'/План первичный.xlsx';
 const records=new Map([[old,book('01.10.2026-16.10.2026')],[plan,book('01.11.2026-20.11.2026')]]);
 const dir=path=>({type:'dir',path,name:path.split('/').at(-1)});
 const stat=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(records.get(path)),created:path===old?'2026-11-25T00:00:00Z':'2026-11-01T00:00:00Z'});
 const disk={list:async path=>path===root?[dir(folder)]:path===folder?[dir(sub),stat(old)]:[stat(plan)],stat:async path=>stat(path),download:async path=>records.get(path)};
 const patient={id:'a',childName:'Тестов Пациент',episode:'2026-11-01'};
 const scan=async()=>{const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});await scanner.start();scanner.stop();return scanner.get(patient.id,patient.episode)};
 const correct=await scan();assert.equal(correct.discharge,'2026-11-20');assert.deepEqual(correct.targets.map(x=>x.path),[plan]);
 records.set(plan,eegBook('<c r="D15"><v>1</v></c>',{dates:'05.11.2026-20.11.2026',neuroTotal:'<c r="F14"><v>6000</v></c>'}));const mismatch=await scan();assert.equal(mismatch.reason,null);assert.equal(mismatch.planAdmission,'2026-11-05');assert.equal(mismatch.discharge,'2026-11-20');assert.equal(mismatch.targets[0].admission,'2026-11-05');assert.equal(mismatch.eegPlanned,true);assert.equal(mismatch.neuroPlanned,true);
 records.set(plan,book('ноябрь'));const malformed=await scan();assert.equal(malformed.reason,'unsupportedDateFormat');assert.equal(malformed.targets.length,0);
});

test('reversed discharge range can be repaired only with an explicit validated date',()=>{
 const source=book('26.11.2026-06.11.2026','Примерова Александра 11');
 assert.throws(()=>readPlanDates(source),/Invalid plan date order/);
 assert.deepEqual(readPlanDates(source,{allowReversed:true}),{admission:'2026-11-26',discharge:'2026-11-06',patient:'Примерова Александра 11'});
 assert.equal(chooseReadOnlyPlan([{admission:'2026-11-26',discharge:'2026-11-06',rank:2}]).discharge,null);
 assert.throws(()=>updatePlanDischarge(source,'2026-11-06',{allowReversed:true}));
 const repaired=updatePlanDischarge(source,'2026-12-06',{allowNative:true,allowReversed:true});
 assert.equal(readPlanDates(repaired).discharge,'2026-12-06');
 assert.equal(readPlanDates(repaired).admission,'2026-11-26');
 assert.deepEqual(new AdmZip(repaired).readFile('xl/sharedStrings.xml'),new AdmZip(source).readFile('xl/sharedStrings.xml'));
});
test('common short name matches unique surname and stay without overriding conflicting dictionary',async()=>{
 const root='disk:/',folder=root+'Примерова Виктория, 12',sub=folder+'/госпитализация ноябрь 2026',path=sub+'/План обследования.xlsx';
 const source=book('27.11.2026-18.12.2026','Примерова Вика 13');
 const dir=path=>({type:'dir',path,name:path.split('/').at(-1)});
 const stat={type:'file',path,name:'План обследования.xlsx',sha256:hash(source)};
 const disk={list:async path=>path===root?[dir(folder)]:path===folder?[dir(sub)]:[stat],stat:async()=>stat,download:async()=>source};
 const patient={id:'a',childName:'Примерова Виктория Алексеевна',episode:'2026-11-27'};
 const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});
 await scanner.start();scanner.stop();
 const result=scanner.get(patient.id,patient.episode);
 assert.equal(result.discharge,'2026-12-18');assert.equal(result.targets.length,1);
 const matcher=createDoctorNameMatcher([{baseKey:'вероника',preferredName:'Вероника',variants:['Вика']}]);
 assert.equal(matcher.matchesOptions('Примерова Вика',doctorNameOptions(patient.childName)),false);
});

test('month typo suggestion is exact, never guesses another day or an already valid date',()=>{
 assert.equal(suggestDischargeMonth('2026-11-26','2026-11-06'),'2026-12-06');
 assert.equal(suggestDischargeMonth('2026-12-26','2026-12-06'),'2027-01-06');
 assert.equal(suggestDischargeMonth('2026-11-26','2026-10-06'),null);
 assert.equal(suggestDischargeMonth('2026-11-26','2026-12-06'),null);
});

test('administrator confirms a month typo once; confirmed date repairs a newly recognized file after sync',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());
 const sql=createPostgresSql(pool),root='disk:/',folder=root+'Примерова Александра',path=folder+'/План.xlsx',second=folder+'/План дополнительный.xlsx';
 const patient={id:randomUUID().replaceAll('-','')+'synthetic00',childName:'Примерова Александра',episode:'2026-11-26',registry:true};
 const bad=()=>book('26.11.2026-06.11.2026','Примерова Александра 11');
 const originalBadBytes=bad();
 const records=new Map([[path,originalBadBytes]]),backups=new Map(),writes=[];
 const stat=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(records.get(path))});
 const disk={list:async path=>path===root?[{type:'dir',path:folder,name:'Примерова Александра'}]:[...records.keys()].map(stat),stat:async p=>stat(p),download:async p=>records.get(p),upload:async(p,b)=>{writes.push(p);records.set(p,b)}};
 const storage={configured:true,hasObject:async k=>backups.has(k),putBuffer:async(k,b)=>backups.set(k,b),sha256Object:async k=>hash(backups.get(k)),removeObject:async k=>{backups.delete(k);return true}};
 const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic',DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-'+randomUUID()};
 const listPatients=async()=>[patient],greenwood={configured:true,diagnostics:()=>({})};
 const cycle=async()=>{const scanner=createDoctorsDiskRead({env,sql,storage,disk,listPatients});const local=createDoctorsLocalDates({sql,greenwood,listPatients,diskRead:scanner});await scanner.start();scanner.stop();return {scanner,local}};
 const view=async(local,admin=true)=>local.dates(patient.id,patient,await local.readDiskDisplay([patient]),admin);
 const first=await cycle(),before=await view(first.local);
 assert.deepEqual(before.syncIssue.suggestion,{original:'2026-11-06',date:'2026-12-06'});
 assert.equal((await view(first.local,false)).syncIssue,undefined);
 assert.equal(writes.length,0);
 assert.equal((await first.local.confirmSuggestion(patient.id,'2026-12-07',before.revision)).ok,false);
 records.set(path,book('26.11.2026-07.11.2026','Примерова Александра 11'));
 assert.equal((await first.local.confirmSuggestion(patient.id,'2026-12-06',before.revision)).ok,false,'stale source must not confirm');
 // Restore the exact byte version used for the optimistic-lock assertion.
 // Rebuilding a ZIP can change its entry timestamps at a second boundary.
 records.set(path,originalBadBytes);
 assert.equal((await first.local.confirmSuggestion(patient.id,'2026-12-06',before.revision)).ok,true);
 assert.equal((await first.local.confirmSuggestion(patient.id,'2026-12-06',before.revision)).ok,false);
 const pending=await view(first.local);assert.equal(pending.discharge,'2026-12-06');assert.equal(pending.syncIssue.suggestion,undefined);
 const completed=await cycle();assert.equal((await view(completed.local)).syncIssue,undefined);assert.equal(readPlanDates(records.get(path)).discharge,'2026-12-06');
 records.set(second,bad());
 const reopened=await cycle();assert.equal((await view(reopened.local)).diskWriteStatus,'pending');assert.equal((await view(reopened.local)).syncIssue.suggestion,undefined);
 const repaired=await cycle();assert.equal((await view(repaired.local)).diskWriteStatus,'synced');assert.equal((await view(repaired.local)).syncIssue,undefined);
 assert.equal(readPlanDates(records.get(second)).discharge,'2026-12-06');assert.deepEqual(writes,[path,second]);assert.equal(backups.size,0);
 // A later valid edit must stay intact even across repeated background scans.
 records.set(second,book('26.11.2026-09.12.2026','Примерова Александра 11'));
 for(let i=0;i<2;i++){
  const drift=await view((await cycle()).local);
  assert.equal(drift.syncIssue.reason,'dateChanged');
  assert.equal(drift.diskWriteStatus,'needsReview');
  assert.equal(drift.discharge,'2026-12-06');
  assert.equal(readPlanDates(records.get(second)).discharge,'2026-12-09');
  assert.deepEqual(writes,[path,second]);
 }
});

test('surname in parentheses is a folder hint and initials must agree with the document identity',()=>{
 const matcher=createDoctorNameMatcher([]);
 const parts=doctorNameOptions('Примеров Иван Андреевич');
 assert.ok(candidateFolder('Образцов (Примеров)',parts,matcher));
 assert.ok(candidateFolder('Документы Примеров И.А.',parts,matcher));
 assert.ok(matcher.matchesOptions('Примеров И.А.',parts));
 assert.ok(matcher.matchesOptions('Образцов (Примеров) И. А.',parts));
 assert.ok(!matcher.matchesOptions('Примеров П.А.',parts));
 assert.ok(!matcher.matchesOptions('Примеров И.Б.',parts));
 assert.ok(!matcher.matchesOptions('Примеров',parts));
 const alias=folderSurnameOptions('Образцов (Примеров)',parts);
 assert.ok(alias.some(option=>matcher.matchesOptions('Образцов Иван',[option])));
 assert.ok(alias.some(option=>matcher.matchesOptions('Образцов И.А.',[option])));
 assert.ok(!alias.some(option=>matcher.matchesOptions('Образцов П.А.',[option])));
});
test('dated current folder admission and saved manual date take precedence over registry estimate',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());
 const sql=createPostgresSql(pool),root='disk:/',folder=root+'Образцов (Примеров)',sub=folder+'/госпитализация ноябрь 2026',path=sub+'/План.xlsx',old=folder+'/План старый.xlsx';
 const patient={id:randomUUID().replaceAll('-','')+'synthetic00',childName:'Примеров Иван Андреевич',episode:'2026-11-25',registry:true};
 const records=new Map([[path,book('27.11.2026-12.11.2026','Образцов И.А.')],[old,book('01.10.2026-20.10.2026','Примеров И.А.')]]),backups=new Map(),writes=[];
 const dir=path=>({type:'dir',path,name:path.split('/').at(-1)});
 const stat=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(records.get(path))});
 const disk={list:async p=>p===root?[dir(folder)]:p===folder?[dir(sub),stat(old)]:[stat(path)],stat:async p=>stat(p),download:async p=>records.get(p),upload:async(p,b)=>{writes.push(p);records.set(p,b)}};
 const storage={configured:true,hasObject:async k=>backups.has(k),putBuffer:async(k,b)=>backups.set(k,b),sha256Object:async k=>hash(backups.get(k)),removeObject:async k=>{backups.delete(k);return true}};
 const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic',DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-'+randomUUID()};
 const listPatients=async()=>[patient],greenwood={configured:true,diagnostics:()=>({})};
 const cycle=async()=>{const scanner=createDoctorsDiskRead({env,sql,storage,disk,listPatients});const local=createDoctorsLocalDates({sql,greenwood,listPatients,diskRead:scanner});await scanner.start();scanner.stop();return {scanner,local}};
 const view=async(local)=>local.dates(patient.id,patient,await local.readDiskDisplay([patient]),true);
 const first=await cycle(),before=await view(first.local);
 assert.equal(before.admission,'2026-11-27');assert.equal(before.syncIssue.reason,'reversedDischarge');
 assert.equal((await first.local.enqueue(patient.id,'2026-12-15',before.revision)).ok,true);
 const synced=await cycle();assert.equal((await view(synced.local)).diskWriteStatus,'synced');
 assert.equal(readPlanDates(records.get(path)).discharge,'2026-12-15');assert.equal(readPlanDates(records.get(old)).discharge,'2026-10-20');
 // A later accidental reversal must not force another manual edit.
 records.set(path,book('27.11.2026-12.11.2026','Образцов И.А.'));
 const pending=await cycle();assert.equal((await view(pending.local)).diskWriteStatus,'pending');
 const repaired=await cycle();const after=await view(repaired.local);
 assert.equal(after.admission,'2026-11-27');assert.equal(after.discharge,'2026-12-15');assert.equal(after.diskWriteStatus,'synced');assert.equal(after.syncIssue,undefined);
 assert.deepEqual(writes,[path,path]);
});

test('saved date also repairs a plausible same-month typo, not unrelated valid edits',()=>{
 assert.equal(repairableDischarge('2026-11-05','2026-11-12','2026-12-12'),true);
 assert.equal(repairableDischarge('2026-11-20','2026-11-12','2026-12-15'),true);
 assert.equal(repairableDischarge('2026-11-05','2026-11-13','2026-12-12'),false);
 assert.equal(repairableDischarge('2026-11-05','2026-12-10','2026-12-12'),false);
 assert.equal(repairableDischarge('2026-12-05','2026-12-12','2027-01-12'),true);
});

test('folder-scoped surname alias requires given name and remains ambiguous with a second owner',async()=>{
 const root='disk:/',folder=root+'Образцов (Примеров)',path=folder+'/План.xlsx';
 const source=book('01.11.2026-20.11.2026','Образцов Иван Андреевич');
 const stat={type:'file',path,name:'План.xlsx',sha256:hash(source)};
 const disk={list:async p=>p===root?[{type:'dir',path:folder,name:'Образцов (Примеров)'}]:[stat],stat:async()=>stat,download:async()=>source};
 const patient={id:'a',childName:'Примеров Иван Андреевич',episode:'2026-11-01'};
 const scan=async patients=>{const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>patients});await scanner.start();scanner.stop();return scanner.get(patient.id,patient.episode)};
 const unique=await scan([patient]);assert.equal(unique.discharge,'2026-11-20');assert.equal(unique.targets.length,1);
 const duplicate=await scan([patient,{id:'b',childName:'Образцов Иван Андреевич',episode:'2026-11-02'}]);assert.equal(duplicate.targets.length,0);assert.equal(duplicate.reason,'ambiguousIdentity');
});

test('full registry name and short plan name in dated nested folder reconcile a stale job without uploading',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());
 const sql=createPostgresSql(pool),root='disk:/',folder=root+'Примерова Виктория, 12',sub=folder+'/госпитализация ноябрь 2026',path=sub+'/План обследования.xlsx',older=folder+'/План первичный.xlsx';
 const patient={id:randomUUID().replaceAll('-','')+'synthetic00',childName:'Примерова Виктория Алексеевна',episode:'2026-11-25',registry:true};
 const records=new Map([[path,book('27.11.2026-18.12.2026','Примерова Вика 13')],[older,book('01.10.2026-18.10.2026','Примерова Виктория 12')]]),backups=new Map();
 const dir=path=>({type:'dir',path,name:path.split('/').at(-1)});
 const stat=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(records.get(path))});
 const disk={list:async p=>p===root?[dir(folder)]:p===folder?[dir(sub),stat(older)]:[stat(path)],stat:async p=>stat(p),download:async p=>records.get(p),upload:async()=>assert.fail('matching date must not rewrite documents')};
 const storage={configured:true,hasObject:async k=>backups.has(k),putBuffer:async(k,b)=>backups.set(k,b),sha256Object:async k=>hash(backups.get(k)),removeObject:async k=>{backups.delete(k);return true}};
 const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic-'+randomUUID(),DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-'+randomUUID()};
 const listPatients=async()=>[patient],greenwood={configured:true,diagnostics:()=>({})};
 const create=()=>{const scanner=createDoctorsDiskRead({env,sql,storage,disk,listPatients});const local=createDoctorsLocalDates({sql,greenwood,listPatients,diskRead:scanner});return {scanner,local}};
 const cycle=async()=>{const app=create();await app.scanner.start();app.scanner.stop();return app};
 const view=async(local,admin=true)=>local.dates(patient.id,patient,await local.readDiskDisplay([patient]),admin);
 const first=await cycle(),before=await view(first.local);
 assert.equal(before.admission,'2026-11-27');assert.equal(before.discharge,'2026-12-18');
 assert.equal((await first.local.enqueue(patient.id,'2026-12-18',before.revision)).ok,true);
 const [[row]]=await sql`SELECT id FROM doctor_discharge_changes WHERE patient_id=${patient.id}`;
 await sql`UPDATE doctor_smart_write_jobs SET targets='[]'::jsonb,status='needsReview' WHERE id=${row.id}`;
 const restarted=create(),waiting=await view(restarted.local);
 assert.equal(waiting.syncIssue.targetCount,1);assert.deepEqual(waiting.syncIssue.planDates,['2026-12-18']);assert.notEqual(waiting.syncIssue.reason,'checking');
 assert.equal((await view(restarted.local,false)).syncIssue,undefined);
 const completed=await cycle(),after=await view(completed.local);
 assert.equal(after.diskWriteStatus,'synced');assert.equal(after.syncIssue,undefined);
 assert.equal(after.admission,'2026-11-27');assert.equal(after.discharge,'2026-12-18');
 assert.equal(readPlanDates(records.get(older)).discharge,'2026-10-18');
});

test('group therapy workbook recognizes yellow schedule cells across December and January, not green headings',async()=>{
 const {readGroupTherapySchedule,isTherapyYellow}=await import('../app/group-therapy-schedule.mjs');
 for(const color of ['FFFF00','FFF033','FFFFCC'])assert.equal(isTherapyYellow(color),true,color);
 for(const color of ['FFFFFF','E2EFDA','00FF00','FF0000','BFBFBF','FF9900'])assert.equal(isTherapyYellow(color),false,color);
 const bytes=therapyBook({'D6':2,'C7':3,'E8':4,'F9':5,'C13':6,'AG20':2,'D13':7});
 const events=readGroupTherapySchedule(bytes);
 assert.deepEqual(events.map(e=>[e.start,e.title]),[['2026-12-01','Групповая терапия: Специалист Б'],['2026-12-02','Групповая терапия: Специалист А'],['2026-12-03','Групповая терапия: Специалист В'],['2026-12-04','Групповая терапия: Специалист Г'],['2027-01-01','Групповая терапия: Специалист А']]);
 assert.equal(events[0].description,'Сегодня Специалист Б ведёт групповую терапию');
 assert.deepEqual(readGroupTherapySchedule(therapyBook({})),[]);
 assert.throws(()=>readGroupTherapySchedule(bytes,{startYear:2027}),/scheduleDayInvalid/);
 assert.throws(()=>readGroupTherapySchedule(therapyBook({},true)),/scheduleDayInvalid/);
});
function therapyBook(marks,broken=false){
 const zip=new AdmZip(),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 const xml=(tag,content)=>'<'+tag+' xmlns="'+ns+'">'+content+'</'+tag+'>';
 const add=(path,s)=>zip.addFile(path,Buffer.from(s));
 add('xl/workbook.xml','<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Лист1" sheetId="1" r:id="rId1"/></sheets></workbook>');
 add('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
 add('xl/styles.xml',xml('styleSheet','<fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2EFDA"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF033"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFFCC"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor indexed="13"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor theme="7" tint="0.25"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor theme="9" tint="0.8"/></patternFill></fill></fills><cellXfs>'+[0,1,2,3,4,5,6,7].map(i=>'<xf fillId="'+i+'"/>').join('')+'</cellXfs>'));
 add('xl/theme/theme1.xml','<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent6><a:srgbClr val="70AD47"/></a:accent6></a:clrScheme></a:themeElements></a:theme>');
 const cells=new Map(),cell=(r,v,s=0)=>cells.set(r,'<c r="'+r+'" s="'+s+'" t="inlineStr"><is><t>'+v+'</t></is></c>'),col=n=>n<=26?String.fromCharCode(64+n):'A'+String.fromCharCode(64+n-26);
 cell('A2','ГРАФИК ГРУПП');
 const months='ДЕКАБРЬ ЯНВАРЬ ФЕВРАЛЬ МАРТ АПРЕЛЬ МАЙ ИЮНЬ ИЮЛЬ АВГУСТ СЕНТЯБРЬ ОКТЯБРЬ НОЯБРЬ'.split(' '),week='ВС ПН ВТ СР ЧТ ПТ СБ'.split(' ');
 for(let i=0;i<12;i++){
  const row=3+7*i,y=2026+(i?1:0),m=i||12;
  cell('A'+row,months[i]);
  for(let j=0;j<4;j++)cell('A'+(row+3+j),'Специалист '+['А','Б','В','Г'][j]);
  for(let d=1;d<=new Date(Date.UTC(y,m,0)).getUTCDate();d++){
   const c=col(d+2);cell(c+(row+1),week[new Date(Date.UTC(y,m-1,d)).getUTCDay()],1);cell(c+(row+2),String(broken&&i===0&&d===2?3:d),1);
  }
 }
 for(const [r,s] of Object.entries(marks))cell(r,'',s);
 add('xl/worksheets/sheet1.xml',xml('worksheet','<sheetData><row>'+[...cells.values()].join('')+'</row></sheetData>'));
 return zip.toBuffer();
}
test('group therapy sync replaces imported snapshot, retains manual events and last good data on failure',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const {createGroupTherapySchedule}=await import('../app/group-therapy-schedule.mjs');
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());const sql=createPostgresSql(pool),id=randomUUID(),folder='disk:/делопроизводство',name='график групповых терапий.xlsx',path=folder+'/'+name;
 let bytes=therapyBook({D6:2}),missing=false,clock=1,downloads=0;
 const disk={list:async p=>{assert.equal(p,folder);return missing?[]:[{type:'file',name,path}]},stat:async p=>({sha256:hash(bytes)}),download:async p=>{downloads++;return bytes}};
 const schedule=createGroupTherapySchedule({sql,disk,now:()=>clock++,logger:{warn(){}}});
 const calendar=createWardCalendar(sql,{groupTherapy:schedule});
 try{
  await sql`DROP TABLE IF EXISTS ward_group_therapy_snapshot`;
  await calendar.save({id,title:'Manual synthetic therapy',category:'therapy',start:'2026-12-02'},'educator');
  assert.equal(await schedule.start(),true);
  let events=(await calendar.list('2026-12')).events;
  const imported=events.find(e=>e.source==='group-therapy-disk');assert.equal(imported.start,'2026-12-02');
  assert.ok(events.some(e=>e.id===id));assert.equal(await schedule.sync(),true);
  assert.equal(downloads,1,'unchanged version skips download');
  assert.equal((await schedule.diagnostics()).status,'ready');
  assert.equal((await calendar.list('2026-12')).events.filter(e=>e.source==='group-therapy-disk').length,1);
  await assert.rejects(()=>calendar.remove({id:imported.id,revision:randomUUID()}),/INVALID_CALENDAR_EVENT/);
  missing=true;assert.equal(await schedule.sync(),false);assert.equal((await schedule.diagnostics()).lastError,'scheduleFileMissing');assert.equal((await calendar.list('2026-12')).events.filter(e=>e.source==='group-therapy-disk').length,1);
  missing=false;bytes=therapyBook({},true);assert.equal(await schedule.sync(),false);
  assert.equal((await calendar.list('2026-12')).events.filter(e=>e.source==='group-therapy-disk').length,1);
  bytes=therapyBook({C13:3});assert.equal(await schedule.sync(),true);
  assert.equal((await calendar.list('2026-12')).events.filter(e=>e.source==='group-therapy-disk').length,0);
  assert.ok((await calendar.list('2026-12')).events.some(e=>e.id===id));
  const restarted=createGroupTherapySchedule({sql,disk});assert.equal((await restarted.list('2027-01'))[0].start,'2027-01-01');
  bytes=therapyBook({});assert.equal(await schedule.sync(),true);assert.deepEqual(await schedule.list('2027-01'),[]);
 }finally{schedule.stop();await sql`DELETE FROM ward_calendar_events WHERE event_id=${id}`;await sql`DELETE FROM ward_group_therapy_snapshot WHERE source_id='group-therapy-disk'`;}
});


test('group therapy timer retries failed reads in two minutes and resumes normal cadence without downloading unchanged files',async()=>{
 const {createGroupTherapySchedule}=await import('../app/group-therapy-schedule.mjs');
 const folder='disk:/делопроизводство',name='график групповых терапий.xlsx',path=folder+'/'+name;
 let clock=1700000000000,bytes=therapyBook({D6:2}),missing=false,downloads=0,row=null;
 const timers=new Map();let seq=0;
 const sql=async(parts,...values)=>{
   const q=parts.join('?');
   if(q.includes('CREATE TABLE'))return [[]];
   if(q.includes('SELECT checked_at'))return [row?[row]:[]];
   if(q.includes('SELECT events_json'))return [row?[row]:[]];
   if(q.includes('UPDATE ward_group_therapy_snapshot SET')){
     if(!row||row.checked_at!==values[1])return [[]];
     row.checked_at=values[0];return [[row]];
   }
   if(q.includes('INSERT INTO ward_group_therapy_snapshot')){
     row={checked_at:values[0],events_json:values[1]};return [[row]];
   }
   throw Error('Unexpected SQL');
 };
 const disk={list:async()=>missing?[]:[{type:'file',name,path}],stat:async()=>({sha256:hash(bytes)}),download:async()=>{downloads++;return bytes}};
 const schedule=createGroupTherapySchedule({sql,disk,now:()=>clock,logger:{warn(){},info(){}},
  scheduleTimer:(fn,delay)=>{timers.set(++seq,{fn,delay});return seq},cancelTimer:id=>timers.delete(id)});
 const tick=async(expected)=>{
   assert.equal(timers.size,1);const [id,timer]=[...timers][0];
   assert.equal(timer.delay,expected);timers.delete(id);clock+=timer.delay;
   timer.fn();return schedule.sync();
 };
 try{
   assert.equal(await schedule.start(),true);assert.equal(downloads,1);
   const first=await schedule.diagnostics();assert.equal(first.intervalSeconds,900);assert.equal(first.retrySeconds,120);
   assert.equal(await tick(900000),true);assert.equal(downloads,1);
   const latest=await schedule.diagnostics();assert.notEqual(first.lastSuccessfulSyncAt,latest.lastSuccessfulSyncAt);
   missing=true;assert.equal(await tick(900000),false);
   const failure=await schedule.diagnostics();assert.equal(failure.status,'retrying');assert.equal(failure.lastSuccessfulSyncAt,latest.lastSuccessfulSyncAt);assert.equal(failure.lastError,'scheduleFileMissing');
   assert.equal((await schedule.list('2026-12')).length,1);
   missing=false;bytes=therapyBook({C13:3});assert.equal(await tick(120000),true);assert.equal(downloads,2);
   assert.equal((await schedule.diagnostics()).lastError,null);
   assert.equal((await schedule.list('2027-01')).length,1);
   assert.equal([...timers.values()][0].delay,900000);
 }finally{schedule.stop()}
 assert.equal(timers.size,0);
 assert.equal(await schedule.sync(),false);
});

test('plan warnings distinguish an excluded template, a weak match and a conflicting identity',async()=>{
  const root='disk:/', own='Тестов Пациент', weak='Незнакомый Пациент';
  const episode='2024-02-01', patient={id:'synthetic',childName:own,episode};
  const foreign=book('01.02.2024-16.02.2024','Другой Ребёнок');
  const readReason=async ownFile=>{
    const disk={
      async list(path){
        if(path===root)return [own,weak].map(name=>({type:'dir',name,path:root+name}));
        const name=path===root+weak?'План.xlsx':ownFile;
        return name?[{type:'file',name,path:path+'/'+name,sha256:hash(foreign)}]:[];
      },
      async stat(){return {sha256:hash(foreign)};},
      async download(path){assert.doesNotMatch(path,/шаблон/u);return foreign;}
    };
    const scanner=createDoctorsDiskRead({
      env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},
      disk,listPatients:async()=>[patient]
    });
    try{
      await scanner.start();
      const record=scanner.get(patient.id,episode);
      assert.equal(record.discharge,null);
      assert.deepEqual(record.targets,[]);
      return record.reason;
    }finally{scanner.stop();}
  };
  assert.equal(await readReason(null),'unmatchedCandidate');
  assert.equal(await readReason('План шаблон.xlsx'),'templatePlan');
  assert.equal(await readReason('План.xlsx'),'patientMismatch');
});

test('period repair changes only an impossible month or year with a matching other endpoint',()=>{
  const period=['2032-05-04','2032-05-20'];
  for(const raw of ['04.05.2032 08:10 — 20.13.2032 17:15','04.05.2032 — 20.05.2092','04.05.2002 — 20.05.2032']){
    const result=repairPlanPeriod(book(raw),...period);
    assert.deepEqual(readPlanDates(result.bytes),{admission:period[0],discharge:period[1],patient:'Тестов Пациент 15 лет'});
    const xml=new AdmZip(result.bytes).readAsText('xl/worksheets/sheet1.xml');
    if(raw.includes('17:15'))assert.match(xml,/04\.05\.2032 08:10 — 20\.05\.2032 17:15/);
  }
  for(const raw of ['04.05.2032 — 21.05.2032','04.05.2032 — 20.06.2032','04.05.2032 — 21.13.2032',
    '04.05.2092 — 20.05.2092','04.05.2032 — 20.13.2092','04.05.2032']){
    assert.equal(repairPlanPeriod(book(raw),...period),null);
  }
});

test('automatic Disk write requires a matching registry and a second verified plan, retains a backup and is idempotent',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool),root='disk:/',folder=root+'Тестов Пациент',bad=folder+'/План.xlsx',good=folder+'/План итог.xlsx';
  const patient={id:randomUUID(),childName:'Тестов Пациент',episode:'2032-05-04',registryDischarge:'2032-05-20',registry:true};
  const original=book('04.05.2032 — 20.13.2032'),correct=book('04.05.2032 — 20.05.2032');
  const files=new Map([[bad,original]]),backups=new Map(),writes=[];
  const stat=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(files.get(path))});
  const disk={list:async path=>path===root?[{type:'dir',path:folder,name:'Тестов Пациент'}]:[...files.keys()].map(stat),
    stat:async path=>stat(path),download:async path=>files.get(path),upload:async(path,bytes)=>{writes.push(path);files.set(path,bytes);}};
  const storage={configured:true,hasObject:async key=>backups.has(key),putBuffer:async(key,bytes)=>backups.set(key,bytes),
    sha256Object:async key=>hash(backups.get(key)),removeObject:async key=>{backups.delete(key);return true;}};
  const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic-'+randomUUID(),
    DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-'+randomUUID()};
  const cycle=async (rows=[patient])=>{
    const scan=createDoctorsDiskRead({env,sql,storage,disk,listPatients:async()=>rows});
    try{await scan.start();return scan.get(patient.id,patient.episode);}
    finally{scan.stop();}
  };
  assert.equal((await cycle()).reason,'periodNeedsReview');
  assert.deepEqual(writes,[]);
  files.set(good,book('04.05.2032 — 21.05.2032'));
  assert.equal((await cycle()).reason,'periodNeedsReview');
  assert.deepEqual(writes,[]);
  files.set(good,correct);
  await cycle([patient,{...patient,id:randomUUID(),episode:'2032-05-10'}]);
  assert.deepEqual(writes,[]);
  assert.equal((await cycle()).writeResult,'periodRepaired');
  assert.deepEqual(writes,[bad]);
  assert.equal(readPlanDates(files.get(bad)).discharge,patient.registryDischarge);
  assert.equal(backups.size,2);
  const [backupKey]=[...backups.keys()].filter(key=>key.endsWith('.xlsx'));
  assert.deepEqual(backups.get(backupKey),original);
  const manifest=JSON.parse(backups.get(backupKey+'.json'));
  assert.equal(manifest.path,bad);
  assert.equal(manifest.originalSha256,hash(original));
  assert.equal((await cycle()).reason,null);
  assert.deepEqual(writes,[bad]);

  const surnamePath=folder+'/План Тестов Пациент.xlsx';
  files.clear();
  files.set(surnamePath,book('04.05.2032 — 20.05.2032','Тесто Пациент 15 лет'));
  assert.equal((await cycle()).writeResult,'surnameRepaired');
  assert.equal(readPlanDates(files.get(surnamePath)).patient,'Тестов Пациент 15 лет');
  const standard=await cycle();
  assert.equal(standard.targets[0].path,surnamePath);
  assert.deepEqual(writes,[bad,surnamePath]);
});

test('identity hints explain common variations without accepting a mismatched patient',()=>{
  const options=doctorNameOptions('Вымышленная Полина Петровна');
  assert.equal(planIdentityHint('Вымышленная Поля Петровна',options),'givenNameDiffers');
  assert.equal(planIdentityHint('Вымышленая Полина Петровна',options),'surnameLooksSimilar');
  assert.equal(planIdentityHint('Вымышленная Полина Павловна',options),'patronymicDiffers');
  assert.equal(planIdentityHint('Условная Полина Павловна',options),null);
  const mismatch='Вымышленая Полина Петровна';
  assert.equal(createDoctorNameMatcher().matchesOptions(mismatch,options,{literal:true}),false);
});

test('a filled sample can corroborate an exact registry period but never becomes writable',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План образец.xlsx';
  const patient={id:'synthetic',childName:'Тестов Пациент',episode:'2032-05-04',registryDischarge:'2032-05-20'};
  let bytes=book('04.05.2032 — 20.05.2032');
  const stat=()=>({type:'file',name:'План образец.xlsx',path,sha256:hash(bytes)});
  const disk={list:async p=>p===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[stat()],
    stat:async()=>stat(),download:async()=>bytes,upload:async()=>assert.fail('samples are read only')};
  const scan=async()=>{
    const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});
    try{await scanner.start();return scanner.get(patient.id,patient.episode);}
    finally{scanner.stop();}
  };
  const confirmed=await scan();
  assert.equal(confirmed.discharge,patient.registryDischarge);
  assert.deepEqual(confirmed.targets,[]);
  bytes=book('04.05.2032');
  assert.equal((await scan()).reason,'sampleDischargeMissing');
  bytes=book('04.05.2032 — 21.05.2032');
  assert.equal((await scan()).reason,'samplePeriodDiffers');
  bytes=book('04.05.2032 — 20.05.2032','Другой Ребёнок');
  assert.equal((await scan()).reason,'sampleIdentityUnverified');
});

test('one-letter surname difference needs exact folder, filename, and registry dates; match is read-only',async()=>{
  const root='disk:/',folder=root+'Тестовый Пациент',patient={id:'synthetic',childName:'Тестовый Пациент Андреевич',episode:'2032-05-04',registryDischarge:'2032-05-20'};
  let filename='План Тестовый Пациент.xlsx',bytes=book('04.05.2032 — 20.05.2032','Тестовы Пациент');
  const run=async(patients=[patient])=>{
    const stat=()=>({type:'file',name:filename,path:folder+'/'+filename,sha256:hash(bytes)});
    const disk={list:async p=>p===root?[{type:'dir',name:'Тестовый Пациент',path:folder}]:[stat()],
      stat:async()=>stat(),download:async()=>bytes,upload:async()=>assert.fail('mismatched names are read only')};
    const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>patients});
    try{await scanner.start();return scanner.get(patient.id,patient.episode);}
    finally{scanner.stop();}
  };
  const yes=await run();
  assert.equal(yes.kind,'surnameCorroborated');
  assert.equal(yes.discharge,patient.registryDischarge);
  assert.deepEqual(yes.targets,[]);
  assert.equal(yes.writeReady,false);
  assert.equal((await run([patient,{...patient,id:'another',childName:'Тестовы Пациент'}])).discharge,null);
  filename='План.xlsx';
  assert.equal((await run()).reason,'surnameLooksSimilar');
  filename='План Тестовый Пациент.xlsx';
  bytes=book('04.05.2032 — 21.05.2032','Тестовы Пациент');
  assert.equal((await run()).discharge,null);
});

test('surname repair changes only the leading surname in the explicit patient field',()=>{
  const bytes=book('04.05.2032 — 20.05.2032','Тестовы Пациент 15 лет');
  const args={expectedPatient:'Тестовы Пациент 15 лет',surname:'Тестовый',admission:'2032-05-04',discharge:'2032-05-20'};
  const updated=repairPlanSurname(bytes,args);
  assert.deepEqual(readPlanDates(updated.bytes),{admission:args.admission,discharge:args.discharge,patient:'Тестовый Пациент 15 лет'});
  assert.equal(repairPlanSurname(bytes,{...args,expectedPatient:'Другая Запись'}),null);
  assert.equal(repairPlanSurname(bytes,{...args,surname:'Вымышленный'}),null);
  assert.equal(repairPlanSurname(bytes,{...args,discharge:'2032-05-21'}),null);
});

test('a surname typo repeated in the folder and workbook needs two distinct companion documents',async()=>{
  const root='disk:/',folder=root+'Тестовы Пациент',path=folder+'/План Тестовы Пациент.xlsx';
  const patient={id:'synthetic',childName:'Тестовый Пациент Андреевич',episode:'2032-05-04',registryDischarge:'2032-05-20'};
  const bytes=book('04.05.2032 — 20.05.2032','Тестовы Пациент');
  const plan={type:'file',name:'План Тестовы Пациент.xlsx',path,sha256:hash(bytes)};
  const reference=(label,version)=>({type:'file',name:label+' Тестовый Пациент.docx',path:folder+'/'+label+' Тестовый Пациент.docx',sha256:hash(version)});
  const run=async docs=>{
    const disk={list:async p=>p===root?[{type:'dir',name:'Тестовы Пациент',path:folder}]:[plan,...docs],
      stat:async()=>plan,download:async()=>bytes,upload:async()=>assert.fail('read-only stand')};
    const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});
    try{await scanner.start();return scanner.get(patient.id,patient.episode);}
    finally{scanner.stop();}
  };
  const intake=reference('Осмотр','intake'),release=reference('Выписка','release');
  assert.equal((await run([intake])).discharge,null);
  assert.equal((await run([intake,reference('Копия','intake')])).discharge,null);
  const confirmed=await run([intake,release]);
  assert.equal(confirmed.kind,'surnameCorroborated');
  assert.deepEqual(confirmed.targets,[]);
});

function eegBook(quantity,{dates=null,neuroTotal=null,header=true,total='<c r="F15"><f>C15*D15</f><v>6000</v></c>',label='3. Электроэнцефалография',discharge='2032-05-20'}={}){
  const bytes=book(dates??('04.05.2032'+(discharge?' — '+discharge:'')));
  const text=(ref,value)=>`<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  return modifySyntheticBook(bytes,xml=>xml.replace('</sheetData>',
    '<row r="8">'+text('B8','Программы и услуги')+text('D8','Количество услуг')+(header?text('F8','Итого'):'')+'</row>'+
    (neuroTotal===null?'':'<row r="14">'+text('B14','2. Консультация невролога')+'<c r="C14"><v>6000</v></c><c r="D14"><v>1</v></c>'+neuroTotal+'</row>')+
    '<row r="15">'+text('B15',label)+'<c r="C15"><v>6000</v></c>'+
    (quantity??'')+total+'</row>'+
    '<row r="81">'+text('B81','Комплекс диагностики (в том числе ЭЭГ)')+'<c r="D81"><v>1</v></c></row></sheetData>')
    .replace('</mergeCells>','<mergeCell ref="D8:E8"/><mergeCell ref="D15:E15"/></mergeCells>')).toBuffer();
}

test('EEG reads only the total of the dedicated service, not price or quantity',()=>{
  const read=(total,opts)=>readPlanClinicalSummary(eegBook('<c r="D15"><v>1</v></c>',{total,...opts})).eegPlanned;
  assert.equal(read('<c r="F15"><v>6000</v></c>'),true);
  assert.equal(read('<c r="F15"><f>C15*D15</f><v>6000</v></c>'),true);
  assert.equal(read('<c r="F15"><v>0</v></c>'),false);
  assert.equal(read('<c r="F15"><f>C15*D15</f><v>0</v></c>'),false);
  assert.equal(read(''),false); // price=6000 and quantity=1, but total absent
  assert.equal(read('<c r="F15"/>'),false);
  assert.equal(read('<c r="F15" t="str"><f>IF(A1=0,"",6000)</f><v></v></c>'),false);
  assert.equal(read('<c r="F15" t="inlineStr"><is><t>6 000,50</t></is></c>'),true);
  assert.equal(read('<c r="F15" t="inlineStr"><is><t>ЭЭГ</t></is></c>'),null);
  assert.equal(read('<c r="F15"><f>C15*D15</f></c>'),null);
  assert.equal(read('<c r="F15" t="e"><v>#VALUE!</v></c>'),null);
  assert.equal(read('<c r="F15"><v>6000</v></c>',{header:false}),null);
  assert.equal(read('<c r="F15"><v>6000</v></c>',{label:'Комплекс с ЭЭГ'}),null);
  assert.equal(read('',{label:'ЭЭГ',discharge:null}),false);
  assert.equal(readPlanClinicalSummary(eegBook('<c r="D15"><v>0</v></c>')).eegPlanned,true);
  assert.equal(readPlanClinicalSummary(eegBook('')).eegPlanned,true);
  const noEeg=modifySyntheticBook(eegBook('<c r="D15"><v>1</v></c>',{label:'Консультация'}),xml=>xml.replace('Комплекс диагностики (в том числе ЭЭГ)','Комплекс диагностики')).toBuffer();
  assert.equal(readPlanClinicalSummary(noEeg).eegPlanned,false);
  const noServiceHeader=modifySyntheticBook(noEeg,xml=>xml.replace('Программы и услуги','Неизвестный заголовок')).toBuffer();
  assert.equal(readPlanClinicalSummary(noServiceHeader).eegPlanned,null);
});

test('neurologist examination is independent of EEG and uses only its total',()=>{
  const read=(neuroTotal,total)=>readPlanClinicalSummary(eegBook('<c r="D15"><v>1</v></c>',{neuroTotal,total}));
  const one=read('<c r="F14"><v>6000</v></c>','');assert.equal(one.neuroPlanned,true);assert.equal(one.eegPlanned,false);
  const two=read('','<c r="F15"><v>6000</v></c>');assert.equal(two.neuroPlanned,false);assert.equal(two.eegPlanned,true);
  assert.equal(read('<c r="F14"><f>C14*D14</f><v>6000</v></c>','').neuroPlanned,true);
  assert.equal(read('<c r="F14"><v>0</v></c>','').neuroPlanned,false);
  assert.equal(read('<c r="F14" t="e"><v>#REF!</v></c>','').neuroPlanned,null);
});
test('a zero-day discharge placeholder does not hide independently verified clinical services',async()=>{
  const bytes=eegBook('<c r="D15"><v>1</v></c>',{dates:'04.05.2032-00.05.2032',neuroTotal:'<c r="F14"><v>6000</v></c>'});
  const summary=readPlanClinicalSummary(bytes,{allowReversed:true});
  assert.equal(summary.admission,'2032-05-04');assert.equal(summary.discharge,null);
  assert.equal(summary.dischargePlaceholder,true);assert.equal(summary.eegPlanned,true);assert.equal(summary.neuroPlanned,true);
  assert.throws(()=>readPlanDates(bytes),/Invalid plan date/);
  assert.throws(()=>updatePlanDischarge(bytes,'2032-05-20'),/Invalid plan date/);
  const repaired=updatePlanDischarge(bytes,'2032-05-20',{allowPlaceholder:true});
  assert.equal(readPlanDates(repaired).discharge,'2032-05-20');
  assert.equal(readPlanDates(repaired).admission,'2032-05-04');
  assert.equal(readPlanClinicalSummary(repaired).neuroPlanned,true);
  for(const dates of ['00.05.2032-20.05.2032','04.05.2032-00.13.2032','04.05.2032-31.02.2032']){
    assert.throws(()=>readPlanClinicalSummary(eegBook('',{dates})),/Invalid plan date/);
  }
  const root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План.xlsx';
  const patient={id:'synthetic',childName:'Тестов Пациент',episode:'2032-05-04',registry:true,registryDischarge:'2032-05-20'};
  const item={type:'file',path,name:'План.xlsx',sha256:hash(bytes)};
  const disk={list:async p=>p===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[item],stat:async()=>item,download:async()=>bytes,upload:async()=>assert.fail('read only')};
  const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});
  try{await scanner.start();const result=scanner.get(patient.id,patient.episode);
    assert.equal(result.eegPlanned,true);assert.equal(result.neuroPlanned,true);assert.equal(result.discharge,null);
    assert.equal(result.reason,'dischargePlaceholder');assert.equal(result.writeReady,true);
    const display=(await scanner.readDisplay([patient])).dates.get(patient.id);
    assert.equal(display.eegPlanned,true);assert.equal(display.neuroPlanned,true);
  }finally{scanner.stop();}
});
test('clinical consensus is independent of conflicting discharge dates and lower-priority unreadable plans',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',final=folder+'/План итог.xlsx',other=folder+'/План второй итог.xlsx',old=folder+'/План предварительный.xlsx';
  const empty=opts=>eegBook('<c r="D15"><v>1</v></c>',{total:'',neuroTotal:'',...opts});
  const records=new Map([[final,empty({})],[old,empty({dates:'ошибка'})]]);
  const patient={id:'synthetic',childName:'Тестов Пациент',episode:'2032-05-04',registry:true,registryDischarge:'2032-05-20'};
  const item=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(records.get(path))});
  const disk={list:async p=>p===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[...records.keys()].map(item),stat:async p=>item(p),download:async p=>records.get(p)};
  const scan=async()=>{const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});
    try{await scanner.start();return scanner.get(patient.id,patient.episode);}finally{scanner.stop();}};
  const first=await scan();assert.equal(first.eegPlanned,false);assert.equal(first.neuroPlanned,false);
  records.set(other,empty({discharge:'2032-05-21'}));
  const conflict=await scan();assert.equal(conflict.status,'conflict');assert.equal(conflict.discharge,null);assert.equal(conflict.eegPlanned,false);assert.equal(conflict.neuroPlanned,false);
  records.set(other,eegBook('',{discharge:'2032-05-21',neuroTotal:''}));
  const disagree=await scan();assert.equal(disagree.eegPlanned,null);assert.equal(disagree.neuroPlanned,false);
  records.set(other,empty({dates:'ошибка'}));const unknown=await scan();assert.equal(unknown.eegPlanned,null);assert.equal(unknown.neuroPlanned,null);
});
test('a one-day discrepancy with matching registry discharge can display services but never authorize a write',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План итог.xlsx';
  const bytes=eegBook('',{dates:'05.05.2032-20.05.2032',total:'',neuroTotal:''});
  const item={type:'file',path,name:'План итог.xlsx',sha256:hash(bytes)};
  const patient={id:'synthetic',childName:'Тестов Пациент',episode:'2032-05-04',registry:true,registryDischarge:'2032-05-20'};
  const disk={list:async p=>p===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[item],stat:async()=>item,download:async()=>bytes};
  const scan=async p=>{const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[p]});
    try{await scanner.start();return scanner.get(p.id,p.episode);}finally{scanner.stop();}};
  const result=await scan(patient);
  assert.equal(result.status,'admissionMismatch');assert.equal(result.discharge,null);assert.deepEqual(result.targets,[]);
  assert.equal(result.writeReady,false);assert.equal(result.eegPlanned,false);assert.equal(result.neuroPlanned,false);
  const mismatch=await scan({...patient,registryDischarge:'2032-05-21'});
  assert.equal(mismatch.eegPlanned,null);assert.equal(mismatch.neuroPlanned,null);
});
test('a corroborated registry year typo verifies actual plan dates without changing the patient key',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План итог.xlsx';
  const empty=opts=>eegBook('',{dates:'04.05.2032-20.05.2032',total:'',neuroTotal:'',...opts});
  let bytes=empty({});
  const file=()=>({type:'file',path,name:'План итог.xlsx',sha256:hash(bytes)});
  const patient={id:'synthetic',childName:'Тестов Пациент',episode:'2029-05-04',registry:true,registryDischarge:'2032-05-20'};
  const disk={list:async p=>p===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[file()],stat:async()=>file(),download:async()=>bytes,upload:async()=>assert.fail('registry year typo must not authorize writes')};
  const scan=async(p,others=[])=>{const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[p,...others]});
    try{await scanner.start();return {result:scanner.get(p.id,p.episode),display:(await scanner.readDisplay([p,...others])).dates.get(p.id)};}finally{scanner.stop();}};
  const {result,display}=await scan(patient);
  assert.equal(result.episode,patient.episode);assert.equal(result.planAdmission,'2032-05-04');
  assert.equal(result.discharge,'2032-05-20');assert.equal(result.status,'verified');assert.equal(result.reason,null);
  assert.equal(result.eegPlanned,false);assert.equal(result.neuroPlanned,false);assert.equal(result.writeReady,true);assert.equal(result.targets[0].admission,'2032-05-04');
  assert.equal(display.planAdmission,'2032-05-04');assert.equal(display.eegPlanned,false);assert.equal(display.neuroPlanned,false);
  assert.equal((await scan({...patient,registryDischarge:'2032-05-21'})).result.discharge,'2032-05-20');
  assert.equal((await scan({...patient,registryDischarge:'2033-05-21'})).result.eegPlanned,null);
  bytes=empty({dates:'04.05.2032-00.05.2032'});
  const blank=(await scan(patient)).result;assert.equal(blank.planAdmission,'2032-05-04');assert.equal(blank.writeReady,true);assert.equal(blank.targets[0].discharge,null);
  bytes=empty({});
  assert.equal((await scan({...patient,episode:'2029-05-06'})).result.neuroPlanned,null);
  assert.equal((await scan(patient,[{...patient,id:'duplicate',episode:'2031-05-04'}])).result.eegPlanned,null);
  bytes=empty({dates:'04.05.2032-20.09.2032'});
  assert.equal((await scan({...patient,registryDischarge:'2032-09-20'})).result.eegPlanned,null);
});
test('EEG follows the current verified plan, with no guess for coincident conflicting copies',()=>{
  const episode='2032-05-04',base={admission:episode,rank:2,discharge:null};
  const no={...base,eegPlanned:false},yes={...base,eegPlanned:true};
  assert.equal(choosePlanEeg([no],episode),false);
  assert.equal(choosePlanEeg([yes,no],episode),null);
  assert.equal(choosePlanEeg([yes,{...no,rank:3}],episode),false);
  assert.equal(choosePlanEeg([{...yes,admission:'2032-05-05'}],episode),null);
  assert.equal(choosePlanEeg([yes,{...base,eegPlanned:null}],episode),null);
});

test('EEG from a matched Disk plan without a discharge persists in the display snapshot',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',path=folder+'/План.xlsx',episode='2032-05-04';
  const patient={id:'synthetic',childName:'Тестов Пациент',episode,registry:true};
  let bytes=eegBook('<c r="D15"><v>1</v></c>',{discharge:null});
  const file=()=>({type:'file',path,name:'План.xlsx',sha256:hash(bytes)});
  let unavailable=false,now=Date.now();
  const disk={list:async name=>name===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:unavailable?Promise.reject(Error()):[file()],
    stat:async()=>file(),download:async()=>bytes};
  const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient],now:()=>now});
  try{
    await scanner.start();
    assert.equal(scanner.get(patient.id,episode).eegPlanned,true);
    assert.equal((await scanner.readDisplay([patient])).dates.get(patient.id).eegPlanned,true);
    const newcomer={id:'new',childName:'Новый Пациент',episode};
    const changedRoster=await scanner.readDisplay([patient,newcomer]);
    assert.deepEqual(changedRoster.dates.get(patient.id),{eegPlanned:true,neuroPlanned:false});
    assert.equal(changedRoster.dates.has(newcomer.id),false);
    assert.equal((await scanner.readDisplay([{...patient,episode:'2032-05-05'},newcomer])).dates.has(patient.id),false);
    assert.equal((await scanner.readDisplay([{...patient,childName:'Другой Пациент'},newcomer])).dates.has(patient.id),false);
    now+=31*60*1000;
    assert.equal((await scanner.readDisplay([patient,newcomer])).dates.has(patient.id),false);
    bytes=eegBook('<c r="D15"><v>1</v></c>',{discharge:null,total:''});
    now++;
    await scanner.start();
    assert.equal(scanner.get(patient.id,episode).eegPlanned,false);
    assert.equal((await scanner.readDisplay([patient])).dates.get(patient.id).eegPlanned,false);
    unavailable=true;
    now++;
    await scanner.start();
    assert.equal((await scanner.readDisplay([patient])).dates.get(patient.id).eegPlanned,null);
  }finally{scanner.stop();}
});

test('legacy quantity-based snapshot keeps dates but does not report EEG before a fresh scan',async()=>{
  const patient={id:'synthetic',childName:'Тестовый Пациент',episode:'2032-05-04'};
  const now=Date.now(),rosterKey=doctorRosterKey([patient]);
  const old={eegPlanned:true,discharge:'2032-05-20',checkedAt:now,patientKey:doctorPatientKey(patient)};
  const sql=async parts=>parts.join('').includes('SELECT roster_key')?[[{roster_key:rosterKey,scan_started:now,dates:{[patient.id]:old}}]]:[[]];
  const snapshot=createDoctorsDiskSnapshot({sql,env:{},now:()=>now});
  const display=(await snapshot.forRoster([patient])).dates.get(patient.id);
  assert.equal(display.discharge,old.discharge);
  assert.equal(display.eegPlanned,null);
  assert.equal((await snapshot.read(rosterKey))[patient.id].eegPlanned,null);
  assert.equal((await snapshot.forRoster([patient,{id:'new',childName:'Другой Пациент',episode:patient.episode}])).dates.has(patient.id),false);
});

test('a personalized example with the current admission can supply EEG without a discharge',async()=>{
  const root='disk:/',folder=root+'Тестов Пациент',exam=folder+'/План образец.xlsx',episode='2032-05-04';
  const patient={id:'synthetic',childName:'Тестов Пациент',episode,registry:true,registryDischarge:'2032-05-20'};
  let bytes=eegBook('<c r="D15"><v>1</v></c>',{discharge:null});
  const file=()=>({type:'file',path:exam,name:'План образец.xlsx',sha256:hash(bytes)});
  const disk={list:async path=>path===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[file()],
    stat:async()=>file(),download:async()=>bytes,upload:async()=>assert.fail('never write to examples')};
  const scan=async()=>{const scanner=createDoctorsDiskRead({
    env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]
  });try{await scanner.start();return scanner.get(patient.id,episode);}finally{scanner.stop();}};
  const matched=await scan();
  assert.equal(matched.eegPlanned,true);
  assert.equal(matched.discharge,null);
  assert.deepEqual(matched.targets,[]);
  assert.equal(matched.reason,'sampleDischargeMissing');
  bytes=eegBook('<c r="D15"><v>1</v></c>',{discharge:'2032-05-21'});
  assert.equal((await scan()).eegPlanned,null);
});

test('manual EEG completion accepts verified clinical staff and educators only',async t=>{
  const writes=[];
  const services={sessions:{verifyWorker:async token=>['doctor','administrator','educator','psychologist'].includes(token)?{role:token}:null},doctorsRoster:{setEegCompleted:async(id,completed,role)=>{writes.push({id,completed,role});return {ok:true,eegCompleted:completed};},setNeuroCompleted:async(id,completed,role)=>{writes.push({id,completed,role,service:'neuro'});return {ok:true,neuroCompleted:completed};}}};
  const app=express();app.use(createDoctorsRouter(services,{NEXT_SESSION_SECRET:'synthetic-secret'}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(resolve=>server.close(resolve)));await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const mark=(path,role,completed=true)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json','X-Medsi-Chat-Session':role},body:JSON.stringify({patientId:'synthetic',completed})});
  for(const role of ['doctor','administrator'])assert.equal((await mark('/eeg-completion',role)).status,200);
  assert.equal((await mark('/educator-eeg-completion','educator')).status,200);
  assert.equal((await mark('/educator-eeg-completion','educator',false)).status,200);
  assert.equal((await mark('/eeg-completion','psychologist')).status,403);
  assert.equal((await mark('/educator-eeg-completion','doctor')).status,401);
  assert.equal((await mark('/educator-eeg-completion','parent')).status,401);
  assert.deepEqual(writes.map(x=>[x.role,x.completed]),[['doctor',true],['administrator',true],['educator',true],['educator',false]]);
  for(const role of ['doctor','administrator'])assert.equal((await mark('/neuro-completion',role)).status,200);
  assert.equal((await mark('/educator-neuro-completion','educator')).status,200);
  assert.equal((await mark('/neuro-completion','psychologist')).status,403);
  assert.equal((await mark('/educator-neuro-completion','parent')).status,401);
  assert.deepEqual(writes.slice(4).map(x=>[x.role,x.service]),[['doctor','neuro'],['administrator','neuro'],['educator','neuro']]);
});

test('neurologist completion is persisted independently and only for planned current patients',async()=>{
  const rows=[{key:'test-one|2032-05-04',childName:'Тест Первый',episode:'2032-05-04'},
    {key:'test-two|2032-05-04',childName:'Тест Второй',episode:'2032-05-04'}];
  const marks={eeg:new Map(),neuro:new Map()},hidden=new Set();
  const sql=async(strings,...values)=>{
    const query=strings.join('?');
    if(query.includes('CREATE TABLE')||query.includes('SELECT patient_id,display_name'))return [[]];
    if(query.includes('SELECT patient_id FROM doctor_hidden_patients'))return [[...hidden].map(patient_id=>({patient_id}))];
    for(const key of ['eeg','neuro']){
      if(query.includes('SELECT patient_id,completed FROM doctor_'+key+'_completion'))return [[...marks[key]].map(([patient_id,completed])=>({patient_id,completed}))];
      if(query.includes('INSERT INTO doctor_'+key+'_completion')){marks[key].set(values[0],values[1]);return [[]];}
    }
    throw Error('Unexpected SQL');
  };
  const greenwood={configured:true,read:async()=>rows};
  let planned=true;
  const plans={dates:async()=>({eegPlanned:true,neuroPlanned:planned})};
  const roster=createDoctorsRoster(sql,{NEXT_SESSION_SECRET:'synthetic-secret'},{greenwood,plans});
  const [first,second]=await roster.list();
  assert.equal((await roster.setNeuroCompleted(first.id,true,'doctor')).ok,true);
  let [updated,other]=await roster.list();
  assert.equal(updated.neuroCompleted,true);assert.equal(updated.eegCompleted,null);
  assert.equal(other.id,second.id);assert.equal(other.neuroCompleted,null);
  assert.equal((await roster.setEegCompleted(first.id,true,'educator')).ok,true);
  assert.equal((await roster.setNeuroCompleted(first.id,false,'educator')).ok,true);
  [updated]=await roster.list();assert.equal(updated.eegCompleted,true);assert.equal(updated.neuroCompleted,false);
  assert.equal((await roster.setNeuroCompleted(first.id,true,'psychologist')).status,400);
  planned=false;assert.equal((await roster.setNeuroCompleted(first.id,true,'doctor')).status,409);
  planned=true;hidden.add(first.id);assert.equal((await roster.setNeuroCompleted(first.id,true,'doctor')).status,409);
});
test('walk permission defaults to denied, persists for all authorized roles and never crosses patient IDs',async t=>{
  let rows=[{key:'test-one|2026-12-01',childName:'Тест Первый',episode:'2026-12-01'},
    {key:'test-two|2026-12-01',childName:'Тест Второй',episode:'2026-12-01'}];
  const marks=new Map(),hidden=new Set(),writes=[];
  const sql=async(strings,...values)=>{
    const query=strings.join('?');
    if(query.includes('CREATE TABLE')||query.includes('SELECT patient_id,display_name'))return [[]];
    if(query.includes('SELECT patient_id FROM doctor_hidden_patients'))return [[...hidden].map(patient_id=>({patient_id}))];
    if(query.includes('SELECT patient_id,allowed FROM doctor_walk_permissions'))return [[...marks].map(([patient_id,allowed])=>({patient_id,allowed}))];
    if(query.includes('INSERT INTO doctor_walk_permissions')){marks.set(values[0],values[1]);writes.push(values);return [[]];}
    throw Error('Unexpected SQL');
  };
  const env={NEXT_SESSION_SECRET:'synthetic-secret'};
  const greenwood={configured:true,read:async()=>rows};
  const roster=createDoctorsRoster(sql,env,{greenwood});
  const [first,second]=await roster.list({includeWalkPermissions:true});
  assert.equal(first.walkAllowed,false);assert.equal(second.walkAllowed,false);
  const sessions={verifyWorker:async token=>token==='preview'?{role:'educator',preview:true}:['doctor','administrator','educator','psychologist'].includes(token)?{role:token}:null};
  const app=express();app.use(createDoctorsRouter({sessions,doctorsRoster:roster},env));
  const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(resolve=>server.close(resolve)));await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const path=role=>role==='educator'?'/educator-walk-permission':'/walk-permission';
  const write=(role,allowed,patientId=first.id,endpoint=path(role))=>fetch(base+endpoint,{method:'POST',headers:{'content-type':'application/json','X-Medsi-Chat-Session':role},body:JSON.stringify({patientId,allowed})});
  const read=async role=>(await (await fetch(base+(role==='educator'?'/educator-patients':'/patients'),{headers:{'X-Medsi-Chat-Session':role}})).json()).patients;
  for(const role of ['doctor','administrator','educator']){
    const response=await write(role,true);assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true,walkAllowed:true});
    for(const reader of ['doctor','administrator','educator']){
      const current=await read(reader);
      assert.equal(current.find(p=>p.id===first.id).walkAllowed,true);
      assert.equal(current.find(p=>p.id===second.id).walkAllowed,false);
      assert.equal(current.find(p=>p.id===first.id).walkEditable,true);
      if(reader==='educator')assert.equal('psychologySessions' in current[0],false);
    }
    assert.equal((await write(role,false)).status,200);
    assert.equal((await read(role)).find(p=>p.id===first.id).walkAllowed,false);
  }
  assert.equal((await write('psychologist',true)).status,403);
  assert.equal((await write('parent',true)).status,401);
  assert.equal((await write('preview',true,first.id,'/educator-walk-permission')).status,401);
  assert.equal((await write('doctor',true,first.id,'/educator-walk-permission')).status,401);
  assert.equal((await write('doctor','true')).status,400);
  assert.equal((await write('doctor',true,'x'.repeat(43))).status,409);
  const psychologist=(await read('psychologist'))[0];assert.equal(psychologist.walkAllowed,false);assert.equal(psychologist.walkEditable,false);
  assert.equal(writes.length,6);
  assert.equal((await write('doctor',true)).status,200);
  hidden.add(first.id);
  assert.equal((await write('doctor',false)).status,409);
  hidden.clear();
  rows=[{...rows[0],key:'test-one|2026-12-15',episode:'2026-12-15'},rows[1]];
  const changed=await createDoctorsRoster(sql,env,{greenwood}).list({includeWalkPermissions:true});
  assert.equal(changed[0].walkAllowed,false);
});

test('deleting a child hides only a unique matching registry episode',()=>{
  const child={registered_first_name:'Тест',surname:'Примеров'};
  const row={id:'fixture',childName:'Примеров Тест',episode:'2026-12-01'};
  const resolve=(patients,others=[])=>uniqueDeletedPatient(child,patients,others,'2026-12-18');
  assert.equal(resolve([row]),'fixture');
  assert.equal(resolve([{...row,childName:'Тест Примиров'}]),'fixture');
  assert.equal(resolve([{...row,childName:'Примреов Тест'}]),'fixture');
  assert.equal(deletionNameMatch('Тест','Примеров','Тест Пример'),false);
  assert.equal(resolve([{...row,childName:'Другой Примеров'}]),null);
  assert.equal(resolve([row,{...row,id:'second',episode:'2026-12-02'}]),null);
  assert.equal(resolve([row],[{registered_first_name:'Тест',surname:'Примиров'}]),null);
  assert.equal(resolve([{...row,episode:'2026-12-19'}]),null);
  assert.equal(resolve([{...row,episode:null}]),null);
});

test('corrected patient names preserve both literal source spellings',()=>{
 const p={id:'fixture',childName:'Примеров Тест',registryName:'Примиров Тест',episode:'2026-12-01'};
 const options=patientNameOptions(p),matcher=createDoctorNameMatcher([]);
 assert.equal(options.length,2);
 assert.equal(matcher.matchesOptions('Примеров Тест',options),true);
 assert.equal(matcher.matchesOptions('Примиров Тест',options),true);
 assert.equal(matcher.matchesOptions('Приморов Тест',options),false);
 assert.equal(uniqueDeletedPatient({registered_first_name:'Тест',surname:'Примеров'},[p],[],'2026-12-18'),'fixture');
});

test('local display name persists without changing episode ID',async()=>{
 const names=new Map();
 const sql=async (strings,...values)=>{
   const q=strings.join('?');
   if(q.includes('CREATE TABLE'))return [[]];
   if(q.includes('SELECT patient_id,display_name'))return [[...names].map(([patient_id,display_name])=>({patient_id,display_name}))];
   if(q.includes('INSERT INTO doctor_patient_names')){names.set(values[0],values[1]);return [[]];}
   if(q.includes('DELETE FROM doctor_patient_names')){names.delete(values[0]);return [[]];}
   if(q.includes('doctor_hidden_patients'))return [[]];
   throw Error('Unexpected query');
 };
 const greenwood={configured:true,read:async()=>[{key:'fixture|2026-12-01',childName:'Примиров Тест',episode:'2026-12-01'}]};
 const roster=createDoctorsRoster(sql,{NEXT_SESSION_SECRET:'synthetic-secret'},{greenwood});
 const [before]=await roster.current();
 assert.equal((await roster.setPatientName(before.id,'Примеров Тест','educator')).ok,false);
 assert.equal((await roster.setPatientName(before.id,'Примеров Тест','doctor')).ok,true);
 const [after]=await roster.current();
 assert.equal(after.id,before.id);
 assert.equal(after.childName,'Примеров Тест');
 assert.equal(after.registryName,'Примиров Тест');
 assert.equal((await roster.setPatientName(before.id,before.childName,'administrator')).ok,true);
 assert.equal((await roster.current())[0].childName,before.childName);
});

test('undated registry row allows local name correction without creating an admission',async()=>{
 const names=new Map();
 const sql=async(strings,...values)=>{
  const q=strings.join('?');
  if(q.includes('CREATE TABLE')||q.includes('doctor_hidden_patients'))return [[]];
  if(q.includes('SELECT patient_id,display_name'))return [[...names].map(([patient_id,display_name])=>({patient_id,display_name}))];
  if(q.includes('INSERT INTO doctor_patient_names')){names.set(values[0],values[1]);return [[]];}
  throw Error('Unexpected query');
 };
 const greenwood={configured:true,read:async()=>[{key:'fixture|undated',childName:'Примиров Тест',episode:null}]};
 const roster=createDoctorsRoster(sql,{NEXT_SESSION_SECRET:'synthetic-secret'},{greenwood});
 const [before]=await roster.list();
 assert.equal((await roster.setPatientName(before.id,'Примеров Тест','doctor')).ok,true);
 const [after]=await roster.list();
 assert.equal(after.id,before.id);assert.equal(after.childName,'Примеров Тест');assert.equal(after.admission,null);assert.equal(after.editable,false);
});

test('manual discharge fills a missing plan day despite a corroborated registry year typo, without touching unrelated files',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
  t.after(()=>pool.end());
  const sql=createPostgresSql(pool),root='disk:/',folder=root+'Тестов Пациент',path=folder+'/Итоговый план.xlsx',old=folder+'/План архив.xlsx';
  for(const registryDischarge of ['2032-05-20',null]){
    const patient={id:randomUUID().replaceAll('-','')+'synthetic00',childName:'Тестов Пациент',episode:'2029-05-04',registry:true,registryDischarge};
    const oldBytes=book('04.05.2029-18.05.2029'),records=new Map([[path,book('04.05.2032-00.05.2032')],[old,oldBytes]]),backups=new Map(),writes=[];
    const stat=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(records.get(path))});
    const disk={list:async p=>p===root?[{type:'dir',path:folder,name:'Тестов Пациент'}]:[...records.keys()].map(stat),stat:async p=>stat(p),download:async p=>records.get(p),upload:async(p,b)=>{writes.push(p);records.set(p,b)}};
    const storage={configured:true,hasObject:async k=>backups.has(k),putBuffer:async(k,b)=>backups.set(k,b),sha256Object:async k=>hash(backups.get(k)),removeObject:async k=>{backups.delete(k);return true}};
    const env={DOCTORS_DISK_ROOT:root,DOCTORS_DISK_TOKEN:'synthetic',DOCTORS_GREENWOOD_SHEET_ID:'synthetic-'+randomUUID(),DOCTORS_DISK_SMART_WRITE_ENABLED:'1',DOCTORS_DISK_CONCURRENT_EDIT_ACK:'1',DOCTORS_DISK_WRITE_EPOCH:'smart-synthetic-'+randomUUID()};
    const listPatients=async()=>[patient],greenwood={configured:true,diagnostics:()=>({})};
    const cycle=async()=>{const scanner=createDoctorsDiskRead({env,sql,storage,disk,listPatients});const local=createDoctorsLocalDates({sql,greenwood,listPatients,diskRead:scanner});await scanner.start();scanner.stop();return local};
    const view=async local=>local.dates(patient.id,patient,await local.readDiskDisplay([patient]),true);
    const first=await cycle(),before=await view(first);
    assert.equal((await first.enqueue(patient.id,'2032-05-24',before.revision)).ok,true);
    assert.equal((await view(first)).discharge,'2032-05-24');
    let after;
    for(let i=0;i<3;i++){after=await view(await cycle());if(after.diskWriteStatus==='synced')break;}
    assert.equal(after.admission,'2032-05-04');assert.equal(after.discharge,'2032-05-24');assert.equal(after.dischargeSource,'doctor');
    assert.equal(after.diskWriteStatus,'synced');assert.equal(after.syncIssue,undefined);
    assert.equal(readPlanDates(records.get(path)).discharge,'2032-05-24');assert.equal(readPlanDates(records.get(path)).admission,'2032-05-04');
    assert.deepEqual(records.get(old),oldBytes);assert.deepEqual(writes,[path]);assert.equal(backups.size,0);
    // A subsequently cleared date is filled from the saved doctor edit automatically.
    records.set(path,book('04.05.2032-00.05.2032'));
    await cycle();after=await view(await cycle());
    assert.equal(after.diskWriteStatus,'synced');assert.equal(after.syncIssue,undefined);assert.deepEqual(writes,[path,path]);
  }
});

test('professor round plan uses the Total column, not quantity; unknown entries never mean unplanned',()=>{
 const read=(total,opts)=>readPlanClinicalSummary(eegBook('<c r="D15"><v>1</v></c>',{total,label:'3. Обход профессора',...opts})).roundPlanned;
 assert.equal(read('<c r="F15"><v>6000</v></c>'),true);
 assert.equal(read('<c r="F15"><f>C15*D15</f><v>6000</v></c>'),true);
 assert.equal(read(''),false);assert.equal(read('<c r="F15"><v>0</v></c>'),false);
 assert.equal(read('<c r="F15"><f>C15*D15</f></c>'),null);
 assert.equal(read('<c r="F15" t="e"><v>#VALUE!</v></c>'),null);
 assert.equal(read('<c r="F15"><v>6000</v></c>',{header:false}),null);
 assert.equal(read('<c r="F15"><v>6000</v></c>',{label:'Комплекс с обходом профессора'}),null);
 assert.equal(read('<c r="F15"><v>6000</v></c>',{label:'Консультация невролога'}),false);
});

test('professor round uses the current verified final plan, never the older preliminary or an unreadable final file',async()=>{
 const root='disk:/',folder=root+'Тестов Пациент',patient={id:'synthetic-round',childName:'Тестов Пациент',episode:'2032-05-04',registryDischarge:'2032-05-20'};
 const pre=folder+'/План предварительный.xlsx',final=folder+'/План итоговый.xlsx';
 const bytes=total=>eegBook('<c r="D15"><v>1</v></c>',{label:'Еженедельный контроль терапии профессором Макушкиным Е.В.',total});
 const records=new Map([[pre,bytes('<c r="F15"><v>6000</v></c>')],[final,bytes('')]]);
 const item=path=>({type:'file',path,name:path.split('/').at(-1),sha256:hash(records.get(path))});
 const disk={list:async path=>path===root?[{type:'dir',name:'Тестов Пациент',path:folder}]:[...records.keys()].map(item),stat:async p=>item(p),download:async p=>records.get(p)};
 const scan=async()=>{const scanner=createDoctorsDiskRead({env:{DOCTORS_DISK_ROOT:root,DOCTORS_GREENWOOD_SHEET_ID:'synthetic'},disk,listPatients:async()=>[patient]});try{await scanner.start();return scanner.get(patient.id,patient.episode);}finally{scanner.stop();}};
 let result=await scan();assert.equal(result.roundPlanned,false);assert.equal(Object.hasOwn(result,'roundAmount'),false);
 records.set(final,bytes('<c r="F15"><v>6000</v></c>'));result=await scan();assert.equal(result.roundPlanned,true);
 records.set(final,Buffer.from('bad synthetic workbook'));result=await scan();assert.equal(result.roundPlanned,null);
});


test('specific weekly professor therapy control recognizes a positive verified plan total without exposing amounts',()=>{
 const labels=['Еженедельный контроль терапии профессором Макушкиным Е.В.','3) ЕЖЕНЕДЕЛЬНЫЙ  КОНТРОЛЬ ТЕРАПИИ ПРОФЕССОРОМ МАКУШКИНЫМ Е. В.', 'Еженедельный контроль терапии профессором:Макушкиным Е.В.', 'Обход профессора'];
 const read=(label,total)=>readPlanClinicalSummary(eegBook('<c r="D15"><v>9</v></c>',{label,total}));
 for(const label of labels){
  const result=read(label,'<c r="F15"><f>C15*D15</f><v>7250.5</v></c>');
  assert.equal(result.roundPlanned,true);assert.equal(Object.hasOwn(result,'roundAmount'),false);
  assert.equal(read(label,'').roundPlanned,false);assert.equal(read(label,'<c r="F15"><v>0</v></c>').roundPlanned,false);
  assert.equal(read(label,'<c r="F15"><f>C15*D15</f></c>').roundPlanned,null);
 }
 const unrelated=read('Комплекс занятий с профессором','<c r="F15"><v>6000</v></c>');assert.equal(unrelated.roundPlanned,null);
 const localized=read(labels[0],'<c r="F15" t="inlineStr"><is><t>7 250,50</t></is></c>');assert.equal(localized.roundPlanned,true);
});

test('local physician uses the existing PostgreSQL history, never queues another document write',{
  skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
  const {createDoctorsPhysicianStore}=await import('../app/doctors-local-physician.mjs');
  const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),
    database:process.env.PGDATABASE||'postgres',max:2});
  const sql=createPostgresSql(pool);
  const patient={id:'synthetic-'+randomUUID(),registry:true,episode:'2035-02-14'};
  t.after(async()=>{try{await sql`DELETE FROM doctor_treating_physician_changes WHERE patient_id=${patient.id}`;}finally{await pool.end();}});
  const store=createDoctorsPhysicianStore({sql});
  assert.equal(await store.read(patient),null);
  await sql`INSERT INTO doctor_treating_physician_changes(id,patient_id,admission,physician,scope,targets,status)
    VALUES(${randomUUID()},${patient.id},${patient.episode},'Старый Врач','synthetic-old-policy','[]'::jsonb,'pending')`;
  assert.deepEqual(await store.read(patient),{doctor:'Старый Врач',doctorWriteStatus:'local'});
  assert.equal((await store.save(patient,'АБ/ВГ')).ok,true);
  const restarted=createDoctorsPhysicianStore({sql});
  assert.deepEqual(await restarted.read(patient),{doctor:'АБ/ВГ',doctorWriteStatus:'local'});
  const [[saved]]=await sql`SELECT status,scope,targets FROM doctor_treating_physician_changes
    WHERE patient_id=${patient.id} AND physician='АБ/ВГ'`;
  assert.deepEqual(saved,{status:'local',scope:null,targets:[]});
  assert.equal(await restarted.read({...patient,episode:'2036-02-14'}),null);
});

test('encrypted patient history keeps only verified observations across restart and never revives hidden patients',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const {createDoctorsHistory}=await import('../app/doctors-history.mjs');
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());const sql=createPostgresSql(pool);
 const id=randomUUID().replaceAll('-','')+'synthetic00',second=randomUUID().replaceAll('-','')+'synthetic00',doc='z'.repeat(43);
 const first={id,childName:'Синтетический Пациент',registry:true,episode:'2032-01-01',admission:'2032-01-01',discharge:'2032-01-14'};
 let at=Date.parse('2032-01-15T12:00:00Z'),version='observed-1',fail=false,current=[first,{...first,id:second,childName:'Синтетический Другой',discharge:'2032-02-01'}];
 const source={current:async()=>{if(fail)throw Error('offline');return current;}},roster={list:async()=>current};
 let total=10000,preliminary=12000,body='Синтетический текст',docId=doc;
 const documents={enabled:true,snapshotVerified:async p=>p.id===id?{view:{status:'ready',types:[],doctor:'Синтетический Врач'},documents:[{id:docId,blocks:[{kind:'paragraph',text:body}]}],totalKopecks:total,preliminaryTotalKopecks:preliminary,syncedAt:at}:null};
 const env={NEXT_SESSION_SECRET:'synthetic-'+randomUUID(),DOCTORS_GREENWOOD_SHEET_ID:'synthetic-'+randomUUID()};
 const make=()=>createDoctorsHistory({env,sql,roster,source,documents,now:()=>at,rosterVersion:()=>version});
 let svc=make();assert.equal(await svc.capture(),true);
 assert.equal((await svc.analytics())[0].totalKopecks,10000);assert.equal((await svc.analytics())[0].patients,2);
 first.discharge='2032-01-15';total=25000;preliminary=23000;docId='y'.repeat(43);body='Синтетический свежий текст';at+=1000;assert.equal(await svc.captureBeforeRemoval(),true);
 assert.equal((await svc.archive()).length,0);
 current=[current[1]];version='observed-2';at+=120000;await svc.capture();assert.equal((await svc.archive()).length,0);
 at+=120000;await svc.capture();assert.equal((await svc.archive()).length,0,'same healthy cache is not another observation');
 fail=true;at+=120000;await assert.rejects(svc.capture());fail=false;assert.equal((await svc.archive()).length,0);
 version='observed-3';await svc.capture();assert.equal((await svc.archive({clinical:true}))[0].id,id);
 assert.equal((await svc.archive({clinical:true}))[0].documentsAvailable,true);
 assert.equal((await svc.archive({clinical:false}))[0].documentsAvailable,false);
 assert.equal((await svc.archive({clinical:true}))[0].discharge,'2032-01-15');
 assert.equal(await svc.document(id,doc),null);
 assert.equal((await svc.document(id,docId)).blocks[0].text,body);
 const dayPoint=(await svc.analytics())[0];assert.equal(dayPoint.totalKopecks,25000);assert.equal(dayPoint.patients,2);assert.equal(dayPoint.dischargedToday,1);assert.equal(dayPoint.preliminaryTotalKopecks,23000);assert.equal(dayPoint.preliminaryAverageKopecks,23000);assert.equal(dayPoint.preliminaryPlans,1);
 svc=make();assert.equal((await svc.inventory(id)).doctor,'Синтетический Врач');
 await sql`INSERT INTO doctor_hidden_patients(patient_id) VALUES(${id})`;
 assert.equal((await svc.archive()).length,0);assert.equal(await svc.document(id,docId),null);
 await sql`DELETE FROM doctor_hidden_patients WHERE patient_id=${id}`;
 current=[first,...current];version='observed-4';at+=120000;await svc.capture();assert.equal((await svc.archive()).length,0);
 at+=86400000;current=[current[1]];version='observed-5';await svc.capture();const days=await svc.analytics();assert.equal(days.length,2);assert.equal(days[1].dischargedToday,0);assert.equal(days[1].patients,1);assert.equal(days[1].preliminaryTotalKopecks,null);
 const [encrypted]=await sql`SELECT card_payload,document_payload FROM doctor_patient_history WHERE patient_id=${id}`;
 assert.ok(encrypted.length&&encrypted.every(row=>!JSON.stringify(row).includes('Синтетический')));
 assert.equal(await svc.capture(),false);
});
