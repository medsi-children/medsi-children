import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import AdmZip from 'adm-zip';
import express from 'express';
import {readPlanTotalKopecks} from '../app/doctors-xlsx.mjs';
import {archivedPatient,dailyPlanPoint,dailyPreliminaryPoint,chooseDailyPlanPoint,historyDay,snapshotPatient,createDoctorsHistory} from '../app/doctors-history.mjs';
import {createDoctorsRouter} from '../app/doctors-router.mjs';

const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const text=(ref,value)=>'<c r="'+ref+'" t="inlineStr"><is><t>'+value+'</t></is></c>';
function book(footer,options={}){
  const zip=new AdmZip(),add=(p,v)=>zip.addFile(p,Buffer.from(v));
  add('xl/workbook.xml','<workbook xmlns="'+NS+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ДЕТСКИЙ СТАЦИОНАР" r:id="r1"/></sheets></workbook>');
  add('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>');
  add('xl/worksheets/sheet1.xml','<worksheet xmlns="'+NS+'"><sheetData><row r="1">'+text('B1','Ф.И.О. пациента, возраст')+text('C1','Тестов Пациент')+'</row><row r="2">'+text('B2','Дата, время')+text('C2','01.01.2032 — 15.01.2032')+'</row><row r="5">'+text('B5','Программы и услуги')+text('C5','Цена')+text('D5','Количество')+(options.noHeader?'':text('F5','Итого'))+'</row><row r="6">'+text('B6','Услуга')+'<c r="C6"><v>99999</v></c><c r="F6"><v>1000</v></c></row>'+footer+'</sheetData><mergeCells><mergeCell ref="B10:E10"/></mergeCells></worksheet>');
  return zip.toBuffer();
}
const footer=(label,cell)=>'<row r="10">'+text('B10',label)+cell+'</row>';
test('whole-plan total never substitutes a service price or an unevaluated formula',()=>{
  assert.equal(readPlanTotalKopecks(book(footer('Итого к оплате','<c r="F10"><f>SUM(F6:F9)</f><v>1000.25</v></c>'))),100025);
  assert.equal(readPlanTotalKopecks(book(footer('Итого',text('F10','27 500,50 руб.')))),2750050);
  assert.equal(readPlanTotalKopecks(book(footer('Итого','<c r="F10"><v>0</v></c>'))),0);
  for(const row of ['',footer('Итого','<c r="F10"><f>SUM(F6:F9)</f></c>'),footer('Итого','<c r="F10" t="e"><v>#REF!</v></c>'),footer('Итого','<c r="C10"><v>9999</v></c>'),footer('Итого','<c r="F10"><v>-100</v></c>')]){
    assert.equal(readPlanTotalKopecks(book(row)),null);
  }
  assert.equal(readPlanTotalKopecks(book(footer('Итого','<c r="F10"><v>123</v></c>'),{noHeader:true})),null);
  assert.equal(readPlanTotalKopecks(book(footer('Итого','<c r="F10"><v>123</v></c>')+'<row r="11">'+text('B11','Итого')+'<c r="F11"><v>200</v></c></row>')),null);
  assert.equal(readPlanTotalKopecks(book(footer('Итого','<c r="F10"><v>123</v></c>')+'<row r="11">'+text('B11','Итого к оплате')+'<c r="F11"><v>200</v></c></row>')),20000);
});
test('daily snapshot uses comparable verified plans, unknown is not a zero and Moscow determines the day',()=>{
  assert.equal(historyDay(Date.parse('2032-01-15T21:30:00Z')),'2032-01-16');
  assert.deepEqual(dailyPlanPoint([{totalKopecks:10000},{totalKopecks:25000},{totalKopecks:null},{totalKopecks:99999,hidden:true}]),{patients:3,plans:2,totalKopecks:35000,averageKopecks:17500});
  assert.deepEqual(dailyPlanPoint([{totalKopecks:null}]),{patients:1,plans:0,totalKopecks:null,averageKopecks:null});
  assert.deepEqual(dailyPlanPoint([]),{patients:0,plans:0,totalKopecks:0,averageKopecks:null});
});
test('a later partial or failed document refresh cannot erase a complete daily observation',()=>{
 const full={day:'2032-01-15',plans:2,patients:2,totalKopecks:3000};
 const partial={...full,plans:1,totalKopecks:1000};
 assert.equal(chooseDailyPlanPoint(full,partial),full);
 assert.equal(chooseDailyPlanPoint(partial,full),full);
 assert.equal(chooseDailyPlanPoint(partial,{...partial,plans:0,totalKopecks:null}),partial);
 assert.equal(chooseDailyPlanPoint(full,{...partial,day:'2032-01-16'}).day,'2032-01-16');
});
test('archive requires real absence, never guesses a discharge date or grants edit rights',()=>{
  const card=snapshotPatient({id:'a'.repeat(43),childName:'Тестов Пациент',admission:'2032-01-01',discharge:'2032-01-15',editable:true,parents:[{phone:'+79999999999'}],syncIssue:{},eegEditable:true});
  assert.deepEqual(card.parents,[]);assert.equal(card.eegEditable,false);assert.equal(card.editable,false);assert.equal(card.syncIssue,undefined);
  assert.equal(archivedPatient({card,missingCount:1},'2032-01-15'),false);
  assert.equal(archivedPatient({card,missingCount:2},'2032-01-14'),true);
  assert.equal(archivedPatient({card,missingCount:2},'2032-01-15'),true);
  assert.equal(archivedPatient({card,missingCount:2,suppressed:true},'2032-01-15'),false);
  assert.equal(archivedPatient({card:{...card,discharge:null},missingCount:2},'2032-01-15'),true);
  assert.equal(archivedPatient({card:{...card,admission:null,discharge:null},missingCount:2},'2032-01-15'),true);
});
test('history and finance endpoints require independently verified roles',async t=>{
  const id='a'.repeat(43),doc='b'.repeat(43),roles={doctor:{role:'doctor',teamProfile:'doctor'},director:{role:'doctor',teamProfile:'director'},psych:{role:'psychologist',teamProfile:'psychologist'},admin:{role:'administrator',teamProfile:'administrator'},ed:{role:'educator'},preview:{role:'doctor',teamProfile:'director',preview:true}};
  const calls=[],writes=[];
  const previews=Object.fromEntries(['doctor','director','psychologist','educator'].map(profile=>['eye-'+profile,{role:profile==='director'?'doctor':profile,profile}]));
  const services={sessions:{verifyWorker:async token=>roles[token],verifyStaffPreview:async token=>previews[token]},doctorsRoster:{list:async()=>[],setHidden:async()=>{writes.push('hide');return {ok:true};}},doctorsHistory:{enabled:true,archive:async opts=>{calls.push(opts.clinical);return [];},inventory:async()=>({status:'ready'}),document:async()=>({id:doc,blocks:[]}),analytics:async()=>[]}};
  const app=express();app.use('/doctors/api',createDoctorsRouter(services,{NEXT_TUTOR_LOGIN:'synthetic',NEXT_TUTOR_PASSWORD:'synthetic',NEXT_SESSION_SECRET:'synthetic'}));
  const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(r=>server.close(r)));await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
  for(const [role,history,finance,clinical] of [['doctor',200,200,200],['director',200,200,200],['psych',200,403,200],['admin',403,403,403],['ed',401,401,401],['preview',401,401,401],['eye-doctor',200,200,200],['eye-director',200,200,200],['eye-psychologist',200,403,200],['eye-educator',401,401,401],['forged-director',401,401,401]]){
    const headers={'X-Medsi-Chat-Session':role};
    for(const [route,status] of [['/patient-history',history],['/plan-history',finance],['/history-documents?patientId='+id,clinical],['/history-document?patientId='+id+'&documentId='+doc,clinical]]){
      const response=await fetch(base+route,{headers});assert.equal(response.status,status,role+': '+route);assert.equal(response.headers.get('cache-control'),'no-store');
    }
    const response=await fetch(base+'/patients',{headers});
    if(response.ok){const data=await response.json();assert.equal(data.archiveAvailable,history===200);assert.equal(data.analyticsAvailable,finance===200);}
  }
  assert.deepEqual(calls,[true,true,true,true,true,true]);
  const educatorRoster=await fetch(base+'/educator-patients',{headers:{'X-Medsi-Chat-Session':'ed'}});
  assert.equal(educatorRoster.status,200);
  assert.equal((await educatorRoster.json()).archiveAvailable,undefined);
  for(const token of Object.keys(previews)){
    for(const route of ['/patient-history','/plan-history','/history-documents','/history-document','/patient-visibility']){
      const response=await fetch(base+route,{method:'POST',headers:{'X-Medsi-Chat-Session':token,'content-type':'application/json'},body:JSON.stringify({patientId:id,hidden:true})});
      assert.equal(response.status,401,token+' POST '+route);
    }
  }
  assert.deepEqual(writes,[]);
  for(const token of ['psych','ed','admin','eye-psychologist','eye-educator','forged-director']){
    const response=await fetch(base+'/plan-history?profile=director&role=doctor',{headers:{'X-Medsi-Chat-Session':token}});
    assert.equal(response.status,['ed','eye-educator','forged-director'].includes(token)?401:403,'client profile hints never grant financial access');
  }
  const login=await fetch(base+'/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'synthetic',password:'synthetic'})});
  const cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(base+'/plan-history',{headers:{cookie}})).status,403);
  assert.equal((await fetch(base+'/patient-history',{headers:{cookie}})).status,403);
});

test('financial snapshot is drawn from already verified document cache, not a second Disk scan',async()=>{
 const {createDoctorsDocuments}=await import('../app/doctors-documents.mjs');
 const {createHash}=await import('node:crypto');
 const id='a'.repeat(43),name='Тестов Пациент',folder='disk:/'+name,at=Date.parse('2032-01-15T12:00:00Z');
 const patient={id,childName:name,episode:'2032-01-01',registry:true,registryDischarge:'2032-01-15'};
 const path=folder+'/Итоговый план.xlsx',bytes=book(footer('Итого','<c r="F10"><v>123.50</v></c>'));
 let counts=0;const stat=p=>({path:p,name:p.split('/').at(-1),type:'file',sha256:createHash('sha256').update(bytes).digest('hex'),created:'2032-01-14T12:00:00Z',modified:'2032-01-14T12:00:00Z'});
 const disk={list:async p=>{counts++;return p==='disk:/'?[{type:'dir',name,path:folder}]:[stat(path)];},stat:async p=>{counts++;return stat(p);},download:async()=>{counts++;return bytes;}};
 const docs=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:'disk:/',NEXT_SESSION_SECRET:'synthetic'},disk,listPatients:async()=>[patient],now:()=>at});
 await docs.refreshAll();
 const before=counts,snapshot=await docs.snapshotVerified(patient,[patient]);
 assert.equal(counts,before,'snapshot must not rescan Disk');
 assert.equal(snapshot.totalKopecks,12350);
 assert.equal(snapshot.documents.length,1);
 assert.equal(snapshot.documents[0].originalUrl,undefined);
 assert.equal((await docs.snapshotVerified(patient,[patient,{...patient,id:'b'.repeat(43)}])),null,'name collision blocks the snapshot');
});


test('preliminary and final plans are distinct financial series; missing amounts are not zero',()=>{
 const rows=[{preliminaryTotalKopecks:12000,totalKopecks:null},{preliminaryTotalKopecks:24000,totalKopecks:28000},{preliminaryTotalKopecks:null,totalKopecks:30000},{hidden:true,preliminaryTotalKopecks:99999,totalKopecks:99999}];
 assert.deepEqual(dailyPreliminaryPoint(rows),{preliminaryPatients:3,preliminaryPlans:2,preliminaryTotalKopecks:36000,preliminaryAverageKopecks:18000});
 assert.deepEqual(dailyPlanPoint(rows),{patients:3,plans:2,totalKopecks:58000,averageKopecks:29000});
 assert.deepEqual(dailyPreliminaryPoint([{preliminaryTotalKopecks:null}]),{preliminaryPatients:1,preliminaryPlans:0,preliminaryTotalKopecks:null,preliminaryAverageKopecks:null});
 const prev={day:'2032-01-15',patients:2,plans:2,totalKopecks:90000,averageKopecks:45000,observedAt:'earlier'};
 const next={...prev,patients:3,plans:1,totalKopecks:10000,observedAt:'later',preliminaryPatients:3,preliminaryPlans:3,preliminaryTotalKopecks:120000,preliminaryAverageKopecks:40000,preliminaryObservedAt:'later'};
 const merged=chooseDailyPlanPoint(prev,next);
 assert.equal(merged.totalKopecks,90000);assert.equal(merged.patients,2);assert.equal(merged.preliminaryTotalKopecks,120000);assert.equal(merged.preliminaryPatients,3);assert.equal(merged.preliminaryAverageKopecks,40000);
 const partial={...next,preliminaryPlans:0,preliminaryTotalKopecks:null,preliminaryAverageKopecks:null,plans:3,totalKopecks:130000};
 const final=chooseDailyPlanPoint(merged,partial);
 assert.equal(final.totalKopecks,130000);assert.equal(final.preliminaryTotalKopecks,120000);
});
test('actual verified preliminary file gives plan amount even without a final file; equivalent latest totals never mix',async()=>{
 const {createDoctorsDocuments}=await import('../app/doctors-documents.mjs');
 const {createHash}=await import('node:crypto');
 const id='a'.repeat(43),name='Тестов Пациент',folder='disk:/'+name,at=Date.parse('2032-01-15T12:00:00Z');
 const patient={id,childName:name,episode:'2032-01-01',registry:true,registryDischarge:'2032-01-15'};
 const planPath=folder+'/План обследования.xlsx',finalPath=folder+'/Итоговый план.xlsx';
 const plan=book(footer('Предварительная стоимость','<c r="F10"><v>35000.50</v></c>'));
 assert.equal(readPlanTotalKopecks(plan),null);assert.equal(readPlanTotalKopecks(plan,{preliminary:true}),3500050);
 const final=book(footer('Итого','<c r="F10"><v>45000</v></c>'));
 const files=new Map([[planPath,plan]]);let count=0,time=at;
 const stat=p=>({path:p,name:p.split('/').at(-1),type:'file',sha256:createHash('sha256').update(files.get(p)).digest('hex'),created:'2032-01-14T12:00:00Z',modified:'2032-01-14T12:00:00Z'});
 const disk={list:async p=>{count++;return p==='disk:/'?[{type:'dir',name,path:folder}]:[...files.keys()].map(stat);},stat:async p=>{count++;return stat(p);},download:async p=>{count++;return files.get(p);}};
 const docs=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:'disk:/',NEXT_SESSION_SECRET:'synthetic'},disk,listPatients:async()=>[patient],now:()=>time});
 await docs.refreshAll();let before=count,point=await docs.snapshotVerified(patient,[patient]);
 assert.equal(count,before);assert.equal(point.preliminaryTotalKopecks,3500050);assert.equal(point.totalKopecks,null);
 files.set(finalPath,final);time+=300001;await docs.refreshAll();before=count;point=await docs.snapshotVerified(patient,[patient]);
 assert.equal(count,before);assert.equal(point.preliminaryTotalKopecks,3500050);assert.equal(point.totalKopecks,4500000);
});

test('historical Disk provider verifies folder-bound documents and skips ambiguous folders',async()=>{
 const {createDoctorsDocuments}=await import('../app/doctors-documents.mjs');
 const {createHash}=await import('node:crypto');
 const name='Тестов Пациент',folder='disk:/'+name,at=Date.parse('2032-01-15T12:00:00Z');
 const path=folder+'/Итоговый план.xlsx',bytes=book(footer('Итого','<c r="F10"><v>123.50</v></c>'));
 const dir={type:'dir',name,path:folder};
 const file={path,name:path.split('/').at(-1),type:'file',sha256:createHash('sha256').update(bytes).digest('hex'),created:'2032-01-14T12:00:00Z',modified:'2032-01-14T12:00:00Z'};
 const disk={list:async p=>p==='disk:/'?[dir]:[file],stat:async p=>file,download:async()=>bytes};
 const docs=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:'disk:/',NEXT_SESSION_SECRET:'synthetic'},disk,listPatients:async()=>[],now:()=>at});
 const [entry]=await Array.fromAsync(docs.historicalFolders());
 assert.equal(entry.matches({childName:name}),true);
 assert.equal(entry.matches({childName:'Другой Пациент'}),false);
 const loaded=await entry.load();
 assert.equal(loaded.admission,'2032-01-01');assert.equal(loaded.discharge,'2032-01-15');
 assert.equal(loaded.docs.documents.length,1);assert.equal(loaded.docs.view.types.find(t=>t.type==='final').status,'available');
 assert.equal(loaded.docs.documents[0].originalUrl,undefined);
 const match=await docs.historicalNameMatches([{childName:name,episode:'2032-02-01'}]);
 assert.equal(match({childName:name}),true,'returned patient with new episode stays out of archive');
});

test('ordinary plan selector uses newest creation then modification in live and historical verified snapshots',async()=>{
 const {createDoctorsDocuments}=await import('../app/doctors-documents.mjs');
 const {createHash}=await import('node:crypto');
 const id='a'.repeat(43),name='Тестов Пациент',folder='disk:/'+name,at=Date.parse('2032-01-15T12:00:00Z');
 const patient={id,childName:name,episode:'2032-01-01',registry:true,registryDischarge:'2032-01-15'};
 const records=new Map();
 for(const [suffix,created,modified,total] of [['1','2032-01-12','2032-01-15',11000],['2','2032-01-13','2032-01-13',22000],['3','2032-01-13','2032-01-14',33000]]){
   const path=folder+'/План обследования '+suffix+'.xlsx';
   records.set(path,{bytes:book(footer('Предварительная стоимость','<c r="F10"><v>'+total+'</v></c>')),created,modified});
 }
 const stat=p=>({path:p,name:p.split('/').at(-1),type:'file',sha256:createHash('sha256').update(records.get(p).bytes).digest('hex'),created:records.get(p).created,modified:records.get(p).modified});
 const disk={list:async p=>p==='disk:/'?[{type:'dir',name,path:folder}]:[...records.keys()].map(stat),stat:async p=>stat(p),download:async p=>records.get(p).bytes};
 const docs=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:'disk:/',NEXT_SESSION_SECRET:'synthetic'},disk,listPatients:async()=>[patient],now:()=>at});
 await docs.refreshAll();
 const snapshot=await docs.snapshotVerified(patient,[patient]);
 assert.equal(snapshot.latestPlanIds.length,1);assert.equal(snapshot.preliminaryTotalKopecks,3300000);
 const [entry]=await Array.fromAsync(docs.historicalFolders()),loaded=await entry.load();
 assert.equal(loaded.docs.latestPlanIds.length,1);assert.equal(loaded.preliminaryTotalKopecks,3300000);
 assert.ok(loaded.docs.documents.some(d=>d.id===loaded.docs.latestPlanIds[0]));
});
