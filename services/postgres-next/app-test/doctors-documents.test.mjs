import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import AdmZip from 'adm-zip';
import express from 'express';
import {createDoctorNameMatcher} from '../app/doctors-names.mjs';
import {createDoctorsDocuments,readMedicalDocument,verifyMedicalDocument,orderRoomNumber} from '../app/doctors-documents.mjs';
import {createDoctorsRouter} from '../app/doctors-router.mjs';
const id='a'.repeat(43),name='Примеров Тестовый',root='disk:/',folder=root+name;
const patient={id,childName:name,registry:true,episode:'2035-02-14',registryDischarge:'2035-02-28'};
const p=text=>'<w:p><w:r><w:t>'+text+'</w:t></w:r></w:p>';
const cell=(text,props='')=>'<w:tc><w:tcPr>'+props+'</w:tcPr>'+p(text)+'</w:tc>';
const tr=(...cells)=>'<w:tr>'+cells.join('')+'</w:tr>';
function book(body){
 const zip=new AdmZip();
 zip.addFile('word/document.xml',Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'</w:body></w:document>'));
 return zip.toBuffer();
}
const note=(who=name,date='14.02.2035')=>book(p('Первичный осмотр')+p('Пациент: '+who)+p('Дата осмотра: '+date)+p('Лечащий врач: Тестовый врач')+p('Тестовый абзац: сохраняется дословно.'));
const doses=book('<w:tbl>'+tr(cell('Ф.И.О. '+name,'<w:gridSpan w:val="4"/>'))+tr(cell('ПРЕПАРАТ/ДАТА'),cell('14.02.2035','<w:gridSpan w:val="3"/>'))+tr(cell(''),cell('У'),cell('Д'),cell('В'))+tr(cell('Препарат А'),cell('1'),cell(''),cell('0'))+'</w:tbl>');
const file=(path,bytes)=>({path,name:path.split('/').at(-1),type:'file',sha256:createHash('sha256').update(bytes).digest('hex')});
test('read-only Word blocks preserve text, table merges, empty versus zero and exact current identity',()=>{
 const blocks=readMedicalDocument(doses,'docx');
 assert.equal(blocks[0].kind,'table');assert.equal(blocks[0].rows[1][1].colSpan,3);
 assert.deepEqual(blocks[0].rows[3].map(x=>x.text),['Препарат А','1','','0']);
 const matcher=createDoctorNameMatcher([]);
 const context={kind:'intake',patient,patients:[patient],matcher,folder:name,admission:patient.episode,discharge:patient.registryDischarge,file:{name:'Первичный осмотр.docx'}};
 assert.equal(verifyMedicalDocument({...context,bytes:note()}).doctor,'Тестовый врач');
 assert.equal(verifyMedicalDocument({...context,bytes:note('Другой Пациент')}),null);
 assert.equal(verifyMedicalDocument({...context,bytes:note(name,'14.02.2034')}),null);
 assert.equal(verifyMedicalDocument({...context,patients:[patient,{...patient,id:'b'.repeat(43)}],bytes:note()}),null);
 const orders=verifyMedicalDocument({...context,kind:'orders',file:{name:'лист назначений.docx'},bytes:doses});
 assert.equal(orders.date,'2035-02-14');assert.equal(orders.blocks[0].rows[3][3].text,'0');
});

function weeklyOrders(dates,{who=name,body='Синтетическая запись',birth='15.03.2020',label=null,heading='ПРЕПАРАТ/ДАТА'}={}){
  return book('<w:tbl>'+
    (who===null?'':tr(cell((label??'Ф.И.О. '+who)+', '+birth)))+
    tr(cell(heading),...dates.map(d=>cell(d)))+
    tr(cell(body),...dates.map(()=>cell('')))+
    '</w:tbl>');
}
test('source orders remain readable from confirmed patient folder regardless of stay, without changing written dates',()=>{
  const context={kind:'orders',patient,patients:[patient],matcher:createDoctorNameMatcher([]),folder:name,admission:patient.episode,discharge:patient.registryDischarge,file:{name:'лист назначений.docx',created:'2035-02-25',modified:'2035-02-27'}};
  const old=verifyMedicalDocument({...context,bytes:weeklyOrders(['25.11.2034','26.11.2034','31.11.2034'])});
  assert.equal(old.date,'2034-11-25');assert.equal(old.dateKind,'period');
  assert.equal(old.blocks[0].rows[1][3].text,'31.11.2034','invalid date is neither normalized nor used as a date');
  const current=verifyMedicalDocument({...context,bytes:weeklyOrders(['14.02.2035','15.02.2035'])});
  assert.equal(current.date,'2035-02-14');
  const withoutPeriod=verifyMedicalDocument({...context,bytes:weeklyOrders(['31.11.2034'])});
  assert.equal(withoutPeriod.date,'2035-02-27');assert.equal(withoutPeriod.dateKind,'file','file metadata is clearly distinguished from clinical dates');
  assert.ok(verifyMedicalDocument({...context,bytes:weeklyOrders(['21.01.2035'],{who:null})}),'unlabelled but genuine order sheet in uniquely confirmed folder');
  assert.equal(verifyMedicalDocument({...context,bytes:weeklyOrders(['14.02.2035'],{who:'Другой Пациент'})}),null);
  assert.equal(verifyMedicalDocument({...context,bytes:weeklyOrders(['14.02.2035'],{label:'Ф.И.О.: ?'})}),null);
  assert.equal(verifyMedicalDocument({...context,bytes:weeklyOrders(['14.02.2035'],{heading:'Иная таблица'})}),null);
  assert.equal(verifyMedicalDocument({...context,folder:'Другой Пациент',bytes:weeklyOrders(['14.02.2035'])}),null);
  assert.equal(verifyMedicalDocument({...context,patients:[patient,{...patient,id:'b'.repeat(43)}],bytes:weeklyOrders(['14.02.2035'],{who:null})}),null);
});
test('newest order sheet opens first; distinct weeks and same-week clinical records remain accessible, exact copies do not repeat',async()=>{
  const first=folder+'/Лист назначений 01.docx',copy=folder+'/Лист назначений 01 копия.docx',sameWeek=folder+'/Лист назначений 01 дополнение.docx',laterPeriod=folder+'/Лист назначений 02.docx',creationFallback=folder+'/Лист назначений 03.docx',foreign=folder+'/Лист назначений чужой.docx';
  const original=weeklyOrders(['12.01.2035','13.01.2035']);
  const records=new Map([[first,{bytes:original,created:'2035-02-18',modified:'2035-02-19'}]]);
  const info=(path)=>{const {bytes,created,modified}=records.get(path);return {...file(path,bytes),created,modified};};
  const disk={list:async path=>path===root?[{type:'dir',name,path:folder}]:[...records.keys()].map(info),stat:async p=>info(p),download:async p=>records.get(p).bytes};
  const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[patient],disk});
  await svc.refreshAll();const staleId=(await svc.list(id)).types.find(x=>x.type==='orders').documents[0].id;
  records.set(copy,{bytes:original,created:'2035-02-20',modified:'2035-02-26'});
  records.set(sameWeek,{bytes:weeklyOrders(['12.01.2035','13.01.2035'],{body:'Вторая синтетическая запись'}),created:'2035-02-21',modified:'2035-02-25'});
  records.set(laterPeriod,{bytes:weeklyOrders(['15.02.2035','16.02.2035']),created:'2035-02-22',modified:'2035-02-23'});
  records.set(creationFallback,{bytes:weeklyOrders(['01.01.2035','02.01.2035']),created:'2035-02-24'});
  records.set(foreign,{bytes:weeklyOrders(['14.02.2035'],{who:'Другой Пациент'}),created:'2035-02-28',modified:'2035-02-28'});
  await svc.refreshAll();
  const order=(await svc.list(id)).types.find(x=>x.type==='orders');
  assert.equal(order.status,'available');
  assert.deepEqual(order.documents.map(x=>x.date),['2035-01-12','2035-01-12','2035-01-01','2035-02-15']);
  assert.notEqual(order.documents[0].id,staleId);
  assert.equal(await svc.read(id,staleId),null,'superseded exact copy is not exposed as a second document');
  assert.equal((await svc.read(id,order.documents[1].id)).blocks[0].rows[2][0].text,'Вторая синтетическая запись');
  assert.equal((await svc.snapshotVerified(patient,[patient])).documents.filter(x=>x.type==='orders').length,4);
});

test('Excel viewer retains visible values, merges, and cached formulas without evaluating anything',()=>{
 const zip=new AdmZip();
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 zip.addFile('xl/workbook.xml',Buffer.from('<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="План" r:id="rId1"/></sheets></workbook>'));
 zip.addFile('xl/_rels/workbook.xml.rels',Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'));
 zip.addFile('xl/worksheets/sheet1.xml',Buffer.from('<worksheet xmlns="'+ns+'"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Заголовок</t></is></c></row><row r="2"><c r="A2"><v>0</v></c><c r="C2"><f>2*3</f><v>6</v></c></row></sheetData><mergeCells><mergeCell ref="A1:C1"/></mergeCells></worksheet>'));
 const [table]=readMedicalDocument(zip.toBuffer(),'xlsx');assert.equal(table.rows[0][0].colSpan,3);
 assert.deepEqual(table.rows[1].map(x=>x.text),['0','','6']);
});
test('inventory exposes only current verified documents and refuses a changed file or a guessed id',async()=>{
 const intake=folder+'/Первичный осмотр.docx',orders=folder+'/лист назначений.docx',wrong=folder+'/Обход профессора.docx',history=folder+'/Первичный осмотр старый.docx';
 const records=new Map([[intake,note()],[orders,doses],[wrong,note('Другой Пациент')],[history,note(name,'14.02.2034')]]);
 const disk={list:async path=>path===root?[{type:'dir',name,path:folder}]:[...records].map(([p,b])=>file(p,b)),stat:async p=>file(p,records.get(p)),download:async p=>records.get(p)};
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[patient],disk});
 await svc.refreshAll();const list=await svc.list(id);assert.equal(list.status,'ready');assert.equal(list.doctor,null);
 const intakeList=list.types.find(x=>x.type==='intake');assert.equal(intakeList.documents.length,1);assert.equal(list.types.find(x=>x.type==='round').status,'unverified');
 assert.doesNotMatch(JSON.stringify(list),/Тестовый абзац|Другой Пациент|disk:\//u);
 const docId=intakeList.documents[0].id;
 assert.equal((await svc.read(id,docId)).blocks.at(-1).text,'Тестовый абзац: сохраняется дословно.');
 assert.equal(await svc.read(id,'x'.repeat(43)),null);
 records.set(intake,note('Другой Пациент'));await svc.refreshAll();assert.equal(await svc.read(id,docId),null);
});
test('clinical document routes are limited to verified doctors and psychologists, or administrator verified read-only clinical view, not direct admin, educator or shared cookies',async t=>{
 const roles={d:{role:'doctor'},p:{role:'psychologist'},a:{role:'administrator'},e:{role:'educator'},preview:{role:'doctor',preview:true}};
 let calls=0;
 const services={sessions:{verifyWorker:async token=>roles[token],verifyStaffPreview:async token=>token==='eye-doctor'?{role:'doctor',profile:'doctor'}:token==='eye-psychologist'?{role:'psychologist',profile:'psychologist'}:token==='eye-educator'?{role:'educator',profile:'educator'}:null},doctorsRoster:{list:async()=>[{id}]},doctorsDocuments:{enabled:true,list:async()=>{calls++;return {status:'ready',types:[]}},read:async()=>{calls++;return {blocks:[]}}}};
 const app=express();app.use('/doctors/api',createDoctorsRouter(services,{NEXT_TUTOR_LOGIN:'test',NEXT_TUTOR_PASSWORD:'password',NEXT_SESSION_SECRET:'synthetic-secret'}));
 const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(r=>server.close(r)));await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
 for(const role of ['d','p','a','e','preview','eye-doctor','eye-psychologist','eye-educator']){
   const expected=['d','p','eye-doctor','eye-psychologist'].includes(role)?200:role==='a'?403:401;
   for(const route of ['/patient-documents?patientId='+id,'/patient-document?patientId='+id+'&documentId='+'b'.repeat(43)]){
     const result=await fetch(base+route,{headers:{'X-Medsi-Chat-Session':role}});assert.equal(result.status,expected);assert.equal(result.headers.get('cache-control'),'no-store');
   }
 }
 const login=await fetch(base+'/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({login:'test',password:'password'})});
 assert.equal((await fetch(base+'/patient-documents?patientId='+id,{headers:{cookie:login.headers.get('set-cookie').split(';')[0]}})).status,403);
 assert.equal(calls,8);
 const [previewCard]=(await (await fetch(base+'/patients',{headers:{'X-Medsi-Chat-Session':'eye-doctor'}})).json()).patients;
 assert.equal(previewCard.documentsAvailable,true);assert.equal(previewCard.editable,false);assert.equal(previewCard.neuroEditable,false);
 assert.equal((await fetch(base+'/discharge',{method:'POST',headers:{'X-Medsi-Chat-Session':'eye-doctor','content-type':'application/json'},body:'{}'})).status,401);
});
test('undated professor note may use an explicitly labelled current file date, but not an older file',()=>{
 const bytes=book(p('Обход профессора')+p('Пациент: '+name+', 14.02.2020 г.р.')+p('Синтетическое заключение.'));
 const ctx={bytes,kind:'round',patient,patients:[patient],matcher:createDoctorNameMatcher([]),folder:name,admission:patient.episode,discharge:patient.registryDischarge};
 assert.equal(verifyMedicalDocument({...ctx,file:{name:'Обход профессора.docx',created:'2034-02-14T05:00:00Z',modified:'2035-02-20T08:00:00Z'}}),null);
 const result=verifyMedicalDocument({...ctx,file:{name:'Обход профессора.docx',created:'2035-02-20T05:00:00Z',modified:'2035-02-20T08:00:00Z'}});
 assert.equal(result.dateKind,'file');assert.equal(result.date,'2035-02-20');
});

test('background document cache warms the inventory, reuses versioned content, and refreshes only changed files',async()=>{
 const intake=folder+'/Первичный осмотр.docx',orders=folder+'/лист назначений.docx';
 const records=new Map([[intake,note()],[orders,doses]]);
 const counts={root:0,folder:0,download:0,stat:0};
 let active=[patient],all=[patient],time=1000000;
 const disk={
  list:async path=>{if(path===root){counts.root++;return [{type:'dir',name,path:folder}];}counts.folder++;return [...records].map(([p,b])=>file(p,b));},
  stat:async p=>{counts.stat++;return file(p,records.get(p));},
  download:async p=>{counts.download++;return records.get(p);}
 };
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>all,listActivePatients:async()=>active,disk,now:()=>time});
 await svc.refreshAll();
 assert.deepEqual(counts,{root:1,folder:1,download:2,stat:2});
 const lists=await Promise.all([svc.list(id),svc.list(id)]);
 const docId=lists[0].types.find(x=>x.type==='intake').documents[0].id;
 assert.deepEqual(lists[0],lists[1]);
 assert.deepEqual(counts,{root:1,folder:1,download:2,stat:2});
 const opened=await svc.read(id,docId);
 assert.equal(typeof opened.syncedAt,'string');
 assert.equal(opened.blocks.at(-1).text,'Тестовый абзац: сохраняется дословно.');
 assert.deepEqual(counts,{root:1,folder:1,download:2,stat:2});
 time+=300001;await svc.refreshAll();
 assert.deepEqual(counts,{root:2,folder:2,download:2,stat:2});
 records.set(intake,book(p('Первичный осмотр')+p('Пациент: '+name)+p('Дата осмотра: 14.02.2035')+p('Обновлено.')));
 await svc.refreshAll();
 assert.equal(counts.download,3);
 assert.equal(await svc.read(id,docId),null);
 const freshId=(await svc.list(id)).types.find(x=>x.type==='intake').documents[0].id;
 assert.notEqual(freshId,docId);
 assert.equal((await svc.read(id,freshId)).blocks.at(-1).text,'Обновлено.');
 all=[patient,{...patient,id:'b'.repeat(43)}];
 assert.equal(await svc.read(id,freshId),null,'a new namesake invalidates previously verified content');
 await svc.refreshAll();const inventory=await svc.list(id);assert.equal(inventory.status,'ambiguous');
 active=[];all=[];await svc.refreshAll();
 assert.equal(await svc.read(id,freshId),null);
});

test('visit date and birth date in one Word paragraph are not confused; undated intake uses current file date only',()=>{
 const mixed=book('<w:p><w:r><w:t>Дата осмотра: 14.02.2035</w:t><w:br/><w:t>Пациент: '+name+', 07.06.2020 г.р.</w:t></w:r></w:p>'+p('Синтетическое примечание'));
 const context={kind:'intake',patient,patients:[patient],matcher:createDoctorNameMatcher([]),folder:name,admission:patient.episode,discharge:patient.registryDischarge,file:{name:'Первичный осмотр.docx',created:'2035-02-14',modified:'2035-02-15'}};
 assert.equal(verifyMedicalDocument({...context,bytes:mixed}).dateKind,'document');
 const undated=book(p('Первичный осмотр')+p('Пациент: '+name)+p('Лечащий врач: Тестовый врач'));
 const result=verifyMedicalDocument({...context,bytes:undated});
 assert.equal(result.dateKind,'file');assert.equal(result.doctor,'Тестовый врач');
 assert.equal(verifyMedicalDocument({...context,bytes:undated,file:{...context.file,created:'2034-02-14'}}),null);
 assert.equal(verifyMedicalDocument({...context,bytes:note(name,'14.02.2034')}),null,'explicit conflicting date cannot fall back to file timestamp');
});

test('clinical documents use the same verified persisted admission as the roster',async()=>{
 const actual={...patient,episode:'2032-02-14'},path=folder+'/Консультация профессора.docx';
 const bytes=book(p('Консультация профессора')+p('Пациент: '+name)+p('Дата консультации: 20.02.2035'));
 const disk={list:async p=>p===root?[{type:'dir',name,path:folder}]:[file(path,bytes)],stat:async()=>file(path,bytes),download:async()=>bytes};
 const display={dates:new Map([[id,{planAdmission:patient.episode}]])};
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[actual],disk,
  diskRead:{readDisplay:async rows=>{assert.equal(rows[0].episode,'2032-02-14');return display;}},
  getPatientDates:async(p,verified)=>{assert.equal(verified,display);return {admission:verified.dates.get(p.id).planAdmission,discharge:patient.registryDischarge};}});
 await svc.refreshAll();const list=await svc.list(id);
 assert.equal(list.types.find(x=>x.type==='round').documents.length,1);
});

test('cold inventory does not await Disk, and warm document opens without any Disk access',async()=>{
 const path=folder+'/Первичный осмотр.docx',bytes=note();
 let release,downloads=0,stats=0;
 const blocker=new Promise(resolve=>{release=resolve;});
 const disk={list:async p=>{await blocker;return p===root?[{type:'dir',name,path:folder}]:[file(path,bytes)];},
  stat:async()=>{stats++;return file(path,bytes);},download:async()=>{downloads++;return bytes;}};
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[patient],disk});
 const loading=await svc.list(id);assert.equal(loading.status,'loading');assert.equal(downloads,0);
 release();await svc.refreshAll();
 const list=await svc.list(id);assert.equal(list.status,'ready');
 const docId=list.types.find(x=>x.type==='intake').documents[0].id;
 const before={downloads,stats};
 await svc.read(id,docId);await svc.read(id,docId);await svc.list(id);
 assert.deepEqual({downloads,stats},before);
});

test('different checksum algorithms in Disk listing and stat verify the same bytes; failed transfer is not a missing file',async()=>{
 const path=folder+'/Первичный осмотр.docx',round=folder+'/Обход профессора.docx',bytes=note();
 const disk={list:async p=>p===root?[{type:'dir',name,path:folder}]:[
  {path,name:path.split('/').at(-1),type:'file',md5:createHash('md5').update(bytes).digest('hex')},
  file(round,bytes)],stat:async p=>file(p,bytes),
  download:async p=>{if(p===round)throw Error('synthetic outage');return bytes;}};
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[patient],disk});
 await svc.refreshAll();const list=await svc.list(id);
 assert.equal(list.types.find(x=>x.type==='intake').documents.length,1);
 assert.equal(list.types.find(x=>x.type==='round').status,'unavailable');
});

test('warm document navigation skips dates, dictionary and plan snapshot lookups; unrelated roster changes reuse downloads',async()=>{
 const path=folder+'/Первичный осмотр.docx',bytes=note();
 const counts={download:0,dates:0,variants:0,display:0,roster:0};
 let patients=[patient];
 const disk={list:async p=>p===root?[{type:'dir',name,path:folder}]:[file(path,bytes)],stat:async()=>file(path,bytes),download:async()=>{counts.download++;return bytes;}};
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},
  listPatients:async()=>{counts.roster++;return patients;},disk,
  nameVariants:{list:async()=>{counts.variants++;return {items:[]};}},diskRead:{readDisplay:async()=>{counts.display++;return null;}},
  getPatientDates:async()=>{counts.dates++;return {admission:patient.episode,discharge:patient.registryDischarge};}});
 await svc.refreshAll();
 const before={...counts},access={patient,patients};
 const inventory=await svc.list(id,access),docId=inventory.types.find(x=>x.type==='intake').documents[0].id;
 assert.ok(await svc.read(id,docId,access));
 assert.deepEqual(counts,before,'warm HTTP route already checked roster; no additional lookups');
 patients=[patient,{...patient,id:'b'.repeat(43),childName:'Другой Ребёнок'}];
 await svc.refreshAll();
 assert.equal(counts.download,before.download,'unrelated new child cannot invalidate verified document versions');
 const second={patient,patients};
 assert.ok(await svc.read(id,docId,second));
});

test('verified snapshots can be restored after restart without waiting for a Disk scan',async()=>{
 const path=folder+'/Первичный осмотр.docx',bytes=note(),saved=new Map();
 let diskCalls=0,unavailable=false;
 const disk={list:async p=>{diskCalls++;if(unavailable)throw Error('synthetic unavailable');return p===root?[{type:'dir',name,path:folder}]:[file(path,bytes)];},stat:async()=>file(path,bytes),download:async()=>bytes};
 const persistence={load:async()=>[...saved],save:async(k,v)=>saved.set(k,structuredClone(v)),prune:async()=>{}};
 const options={env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[patient],disk,persistence};
 const first=createDoctorsDocuments(options);await first.refreshAll();
 const inventory=await first.list(id),docId=inventory.types.find(x=>x.type==='intake').documents[0].id;
 unavailable=true;const second=createDoctorsDocuments(options);second.start();
 await new Promise(resolve=>setImmediate(resolve));second.stop();
 const calls=diskCalls;
 assert.equal((await second.list(id)).status,'ready');
 assert.ok(await second.read(id,docId));assert.equal(diskCalls,calls);
});

test('durable clinical cache encrypts payload, binds it to scope and patient, and rejects tampering',async()=>{
 const {createDocumentCache}=await import('../app/doctors-document-cache.mjs');
 let rows=[];
 const sql=async(strings,...args)=>{
   const query=strings.join('?');
   if(/CREATE TABLE/.test(query))return [[]];
   if(/INSERT INTO/.test(query)){rows=[{scope:args[0],patient_id:args[1],payload:args[4]}];return [[]];}
   if(/SELECT patient_id,payload/.test(query))return [rows.filter(row=>row.scope===args[0])];
   if(/DELETE FROM/.test(query)){rows=rows.filter(row=>args[2].includes(row.patient_id));return [[]];}
   throw Error('unexpected synthetic query');
 };
 const env={NEXT_SESSION_SECRET:'synthetic-secret',DOCTORS_DISK_ROOT:root},now=()=>1000000;
 const svc=createDocumentCache({sql,env,now});
 const entry={identity:'identity',signature:'signature',expires:now()+1000,syncedAt:now(),view:{status:'ready'},results:[{text:'PRIVATE SYNTHETIC CONTENT'}]};
 await svc.save(id,entry);assert.doesNotMatch(rows[0].payload,/PRIVATE|SYNTHETIC/);
 assert.deepEqual(await svc.load(),[[id,entry]]);
 assert.deepEqual(await createDocumentCache({sql,env:{...env,DOCTORS_DISK_TOKEN:'another-account'},now}).load(),[]);
 const original=rows[0].payload;rows[0].patient_id='b'.repeat(43);assert.deepEqual(await svc.load(),[]);
 rows[0].patient_id=id;rows[0].payload=original.slice(0,-12)+'AAAAAAAAAAAA';assert.deepEqual(await svc.load(),[]);
 await svc.prune(new Set());assert.deepEqual(rows,[]);
});

test('professor note accepts explicit surname and initials only when uniquely tied to the current child',()=>{
 const full={...patient,childName:'Примеров Тестовый Отчественный'};
 const ctx={kind:'round',patient:full,patients:[full],matcher:createDoctorNameMatcher([]),folder:full.childName,admission:patient.episode,discharge:patient.registryDischarge,file:{name:'Обход профессора.docx'}};
 for(const text of ['Пациент: Примеров Т. О.','Ф.И.О. пациента Примеров Т.О.']){
  const bytes=book(p('Обход профессора')+p(text)+p('Дата обхода: 20.02.2035'));
  assert.ok(verifyMedicalDocument({...ctx,bytes}));
  assert.equal(verifyMedicalDocument({...ctx,bytes,patients:[full,{...full,id:'b'.repeat(43),childName:'Примеров Тимур Олегович'}]}),null);
 }
});

test('encrypted document snapshots round-trip in isolated PostgreSQL and are pruned on discharge', {skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT},async t=>{
 const {createDocumentCache}=await import('../app/doctors-document-cache.mjs');
 const {createPostgresSql}=await import('../src/connection.mjs');
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());const sql=createPostgresSql(pool);
 const {randomUUID}=await import('node:crypto'),env={NEXT_SESSION_SECRET:'synthetic-'+randomUUID(),DOCTORS_DISK_ROOT:'disk:/medsi-doctors-test'};
 const svc=createDocumentCache({sql,env});
 const entry={identity:'synthetic-identity',signature:'synthetic-signature',expires:Date.now()+60000,syncedAt:Date.now(),view:{status:'ready'},results:[{text:'PRIVATE SYNTHETIC CONTENT'}]};
 await svc.save(id,entry);assert.deepEqual(await svc.load(),[[id,entry]]);
 await svc.prune(new Set([id]));assert.deepEqual(await svc.load(),[[id,entry]]);
 await svc.prune(new Set());assert.deepEqual(await svc.load(),[]);
});

test('document access uses one lightweight query against a cached roster and refuses hidden or absent children',async()=>{
 const {createDoctorsRoster}=await import('../app/doctors-roster.mjs');
 const row={key:'тестов пациент|2035-02-14',childName:'Тестов Пациент',episode:'2035-02-14',registryDoctor:'ТСТ/ПР'};
 const env={NEXT_SESSION_SECRET:'synthetic-secret'};
 const {createHmac}=await import('node:crypto'),target=createHmac('sha256',env.NEXT_SESSION_SECRET).update('doctor-patient:greenwood:'+row.key).digest('base64url');
 let hidden=false,queries=0,rows=[row];
 const greenwood={configured:true,read:async options=>{assert.equal(options.cacheOnly,true);return rows;}};
 const sql=async(strings)=>{const query=strings.join('?');if(query.includes('CREATE TABLE'))return [[]];assert.match(query,/FROM unnest/);queries++;return [[{patient_id:target,display_name:'Тестовый Пациент',hidden}]];};
 const roster=createDoctorsRoster(sql,env,{greenwood});
 const access=await roster.documentAccess(target);assert.equal(access.patient.childName,'Тестовый Пациент');assert.equal(access.patient.registryName,'Тестов Пациент');assert.equal(access.patient.registryDoctor,'ТСТ/ПР');
 assert.equal(queries,1);
 hidden=true;assert.equal(await roster.documentAccess(target),null);assert.equal(queries,2);
 rows=[];assert.equal(await roster.documentAccess(target),null);assert.equal(queries,2);
});

function clinicalPlan(physicianRows){
 const zip=new AdmZip(),ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 zip.addFile('xl/workbook.xml',Buffer.from('<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ДЕТСКИЙ СТАЦИОНАР" r:id="rId1"/></sheets></workbook>'));
 zip.addFile('xl/_rels/workbook.xml.rels',Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'));
 const rows=[['Ф.И.О. пациента',name],['Период пребывания в стационаре','14.02.2035 - 28.02.2035'],...Array.from({length:110},()=>['Синтетическая услуга']),...physicianRows];
 const sheet=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row>').join('');
 zip.addFile('xl/worksheets/sheet1.xml',Buffer.from('<worksheet xmlns="'+ns+'"><sheetData>'+sheet+'</sheetData></worksheet>'));
 return zip.toBuffer();
}

test('current plan and final recognize generic physician labels, initials, split cells and late footer; explicit label wins',()=>{
 const ctx={kind:'plan',patient,patients:[patient],matcher:createDoctorNameMatcher([]),folder:name,admission:patient.episode,discharge:patient.registryDischarge,file:{name:'План.xlsx'}};
 for(const row of [['ВРАЧ Примеров А.Г.'],['ВРАЧ:','Примеров А. Г.'],['ВРАЧ','Примеров','А.Г.'],['Врач: Примеров Артём Григорьевич']]){
  const expected=row.join(' ').replace(/^ВРАЧ:?\s*/iu,'');
  const bytes=clinicalPlan([row]);
  assert.equal(verifyMedicalDocument({...ctx,bytes}).doctor,expected);
  assert.equal(verifyMedicalDocument({...ctx,kind:'final',bytes}).doctor,expected);
 }
 const spaced=clinicalPlan([['ВРАЧ','','','Примеров','','А.Г.']]);
 assert.equal(verifyMedicalDocument({...ctx,bytes:spaced}).doctor,'Примеров А.Г.');
 const noCross=clinicalPlan([['ВРАЧ','','Служебное поле'],['Примеров А.Г.']]);
 assert.equal(verifyMedicalDocument({...ctx,bytes:noCross}).doctor,null);
 const explicit=clinicalPlan([['ВРАЧ Другов В.В.'],['Лечащий врач','Примеров А.Г.']]);
 assert.equal(verifyMedicalDocument({...ctx,bytes:explicit}).doctor,'Примеров А.Г.');
 const misleading=clinicalPlan([['Врач психиатр'],['Врач-невролог','Примеров А.Г.'],['Врач:',''],['Пациент','Другов П.П.'],['ВРАЧ','Профессор Другов В.В.']]);
 assert.equal(verifyMedicalDocument({...ctx,bytes:misleading}).doctor,null);
 const ambiguous=clinicalPlan([['ВРАЧ Примеров А.Г.'],['ВРАЧ Другов В.В.']]);
 assert.equal(verifyMedicalDocument({...ctx,bytes:ambiguous}).doctor,null);
 const round=book(p('Обход профессора')+p('Пациент: '+name)+p('Дата обхода: 20.02.2035')+p('Врач: Другов В.В.')+p('Лечащий врач: Примеров А.Г.'));
 assert.equal(verifyMedicalDocument({...ctx,kind:'round',file:{name:'Обход профессора.docx'},bytes:round}).doctor,'Примеров А.Г.');
 const fioDoctor=book(p('Обход профессора')+p('Пациент: '+name)+p('Дата обхода: 20.02.2035')+p('Ф.И.О. лечащего врача: Примеров А.Г.'));
 assert.equal(verifyMedicalDocument({...ctx,kind:'round',file:{name:'Обход профессора.docx'},bytes:fioDoctor}).doctor,'Примеров А.Г.');
 const genericRound=book(p('Обход профессора')+p('Пациент: '+name)+p('Дата обхода: 20.02.2035')+p('Врач: Другов В.В.'));
 assert.equal(verifyMedicalDocument({...ctx,kind:'round',file:{name:'Обход профессора.docx'},bytes:genericRound}).doctor,null);
});

test('registry doctor wins over all plan authors, including stale document cache',async t=>{
 const planPath=folder+'/План.xlsx',finalPath=folder+'/Итоговый план.xlsx',intakePath=folder+'/Первичный осмотр.docx',roundPath=folder+'/Обход профессора.docx';
 const records=new Map([[planPath,clinicalPlan([['ВРАЧ Примеров А.Г.']])],[finalPath,clinicalPlan([['ВРАЧ Другов В.В.']])],[intakePath,note()],[roundPath,book(p('Обход профессора')+p('Пациент: '+name)+p('Дата обхода: 20.02.2035')+p('Лечащий врач: Четвертов А.Б.'))]]);
 let unavailable=false,calls=0;const saved=new Map();
 const disk={list:async p=>{calls++;if(unavailable)throw Error('offline');return p===root?[{type:'dir',name,path:folder}]:[...records].map(([path,bytes])=>file(path,bytes));},stat:async p=>file(p,records.get(p)),download:async p=>records.get(p)};
 const persistence={load:async()=>[...saved],save:async(k,v)=>saved.set(k,structuredClone(v)),prune:async()=>{}};
 const registry={...patient,registryDoctor:'ТСТ/ПР'};
 const options={env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[registry],disk,persistence};
 const first=createDoctorsDocuments(options);await first.refreshAll();
 assert.equal((await first.list(id)).doctor,'ТСТ/ПР');
 const app=express();app.use('/doctors/api',createDoctorsRouter({
  sessions:{verifyWorker:async token=>token==='d'?{role:'doctor'}:null},
  doctorsRoster:{list:async()=>[{id}]},doctorsDocuments:first
 },{NEXT_SESSION_SECRET:'synthetic-secret'}));
 const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(r=>server.close(r)));await once(server,'listening');
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/doctors/api/patient-documents?patientId='+id,{headers:{'X-Medsi-Chat-Session':'d'}});
 assert.equal(response.status,200);assert.equal((await response.json()).doctor,'ТСТ/ПР');
 // Simulate older cache built before plan physician recognition.
 const old=saved.get(id);old.view.doctor='Другов В.В.';for(const r of old.results)r.doc.doctor=null;
 unavailable=true;const second=createDoctorsDocuments(options);second.start();await new Promise(r=>setImmediate(r));second.stop();
 const count=calls;const inventory=await second.list(id);assert.equal(inventory.doctor,'ТСТ/ПР');
 const docId=inventory.types.find(x=>x.type==='final').documents[0].id;
 assert.equal((await second.read(id,docId)).doctor,'Другов В.В.');assert.equal(calls,count);
 unavailable=false;records.delete(finalPath);await first.refreshAll();assert.equal((await first.list(id)).doctor,'ТСТ/ПР');
 registry.registryDoctor=null;assert.equal((await first.list(id)).doctor,null,'an empty registry physician never falls back to a plan author');
 records.delete(planPath);await first.refreshAll();assert.equal((await first.list(id)).doctor,null);
 // An otherwise valid note may carry a generic signature, not the treating physician.
 records.set(intakePath,book(p('Первичный осмотр')+p('Пациент: '+name)+p('Дата осмотра: 14.02.2035')+p('Врач: Подписант А.Б.')));
 await first.refreshAll();assert.equal((await first.list(id)).doctor,null);
 records.delete(roundPath);await first.refreshAll();assert.equal((await first.list(id)).doctor,null);
});

test('document inventory combines current plan flag and verified folder result without a new disk read',async()=>{
 let now=1000000,planned=true,amount=6000,calls=0,broken=false;
 const path=folder+'/Заключение профессора.docx',actual=book(p('Обход профессора')+p('Пациент: '+name)+p('Дата обхода: 20.02.2035'));
 const records=new Map();const disk={list:async p=>{calls++;return p===root?[{type:'dir',name,path:folder}]:[...records].map(([key,b])=>file(key,b));},stat:async p=>file(p,records.get(p)),download:async p=>{if(broken)throw Error('synthetic outage');return records.get(p);}};
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret',DOCTORS_DOCUMENT_INTERVAL_MS:60000},listPatients:async()=>[patient],disk,now:()=>now,diskRead:{get:(pid,episode)=>{assert.equal(pid,id);assert.equal(episode,patient.episode);return planned===null?null:{roundPlanned:planned,roundAmount:amount};}}});
 const round=async()=>{const before=calls;const type=(await svc.list(id)).types.find(x=>x.type==='round');assert.equal(calls,before);return type;};
 await svc.refreshAll();assert.equal((await round()).planned,true);assert.equal((await round()).status,'missing');assert.equal(Object.hasOwn(await round(),'amount'),false);
 amount=12000;assert.equal(Object.hasOwn(await round(),'amount'),false,'legacy scanner amount is not exposed even with unchanged cached inventory');
 planned=false;assert.equal((await round()).planned,false);assert.equal(Object.hasOwn(await round(),'amount'),false);planned=null;assert.equal((await round()).planned,null);assert.equal(Object.hasOwn(await round(),'amount'),false);
 records.set(path,note('Другой Пациент'));await svc.refreshAll();assert.equal((await round()).status,'unverified');
 records.set(path,actual);broken=true;await svc.refreshAll();assert.equal((await round()).status,'unavailable');
 broken=false;planned=false;await svc.refreshAll();const confirmed=await round();assert.equal(confirmed.status,'available');assert.equal(confirmed.documents.length,1);assert.equal(Object.hasOwn(confirmed,'amount'),false);
 records.delete(path);await svc.refreshAll();now+=61000;const stale=(await svc.list(id)).types.find(x=>x.type==='round');assert.equal(stale.status,'stale');
});

test('physician XLSX writer replaces only the plan field, preserves unrelated cells and rejects ambiguous/formula fields',async()=>{
 const {readPlanPhysician,updatePlanPhysician}=await import('../app/doctors-xlsx.mjs');
 for(const rows of [
   [['ВРАЧ Примеров А.Г.'],['Невролог: Другов В.В.']],
   [['ВРАЧ','','Примеров','','А.Г.'],['Невролог: Другов В.В.']],
   [['Лечащий врач','Примеров А.Г.'],['ВРАЧ Другов В.В.']],
   [['Лечащий врач',''],['Невролог: Другов В.В.']]
 ]){
   const bytes=clinicalPlan(rows);
   assert.ok(readPlanPhysician(bytes));
   const next=updatePlanPhysician(bytes,'Синтетиков А.Б.');
   assert.equal(readPlanPhysician(next).doctor,'Синтетиков А. Б.');
   const oldRows=readMedicalDocument(bytes,'xlsx')[0].rows;
   const newRows=readMedicalDocument(next,'xlsx')[0].rows;
   assert.deepEqual(newRows.slice(0,112),oldRows.slice(0,112));
   assert.deepEqual(newRows.at(-1),oldRows.at(-1));
 }
 assert.throws(()=>updatePlanPhysician(clinicalPlan([['ВРАЧ Примеров А.Г.'],['ВРАЧ Другов В.В.']]),'Синтетиков А.Б.'));
 assert.throws(()=>updatePlanPhysician(clinicalPlan([['ВРАЧ-невролог','Примеров А.Г.']]),'Синтетиков А.Б.'));
 assert.throws(()=>updatePlanPhysician(clinicalPlan([['Лечащий врач','','']]),'Синтетиков А.Б.'));
 assert.throws(()=>updatePlanPhysician(clinicalPlan([['ВРАЧ','']]),'Синтетиков А.Б.'));
 const zip=new AdmZip(clinicalPlan([['ВРАЧ Примеров А.Г.']]));
 const xml=zip.readAsText('xl/worksheets/sheet1.xml').replace('<is><t>ВРАЧ Примеров А.Г.</t></is>','<f>1</f><v>ВРАЧ Примеров А.Г.</v>');
 zip.updateFile('xl/worksheets/sheet1.xml',Buffer.from(xml));
 assert.throws(()=>updatePlanPhysician(zip.toBuffer(),'Синтетиков А.Б.'));
 const hidden=new AdmZip(clinicalPlan([['ВРАЧ Примеров А.Г.']]));
 hidden.updateFile('xl/workbook.xml',Buffer.from(hidden.readAsText('xl/workbook.xml').replace('<sheet name=','<sheet state="hidden" name=')));
 assert.throws(()=>updatePlanPhysician(hidden.toBuffer(),'Синтетиков А.Б.'));
});

test('manual physician override is persistent, episode-scoped and role-limited; never writes any plan',async t=>{
 const {createDoctorsPhysicianStore}=await import('../app/doctors-local-physician.mjs');
 const rowState=[];const sql=async(strings,...args)=>{
  const query=strings.join('?');
  if(query.includes('CREATE '))return [[]];
  if(query.includes('pg_advisory_xact_lock'))return [[]];
  if(query.includes('SELECT physician FROM doctor_treating_physician_changes'))return [[rowState.filter(r=>r.patient_id===args[0]&&r.admission===args[1]).at(-1)].filter(Boolean)];
  if(query.includes('INSERT INTO doctor_treating_physician_changes')){
   const [id,patient_id,admission,physician]=args;
   assert.match(query,/NULL,'\[\]'::jsonb,'local'/);
   rowState.push({id,patient_id,admission,physician,status:'local'});return [[]];
  }
  throw Error('Unsupported synthetic SQL');
 };
 sql.begin=async(_options,callback)=>callback(sql);
 const ordinary=folder+'/План.xlsx',final=folder+'/Итоговый план.xlsx',word=folder+'/Первичный осмотр.docx';
 const records=new Map([[ordinary,clinicalPlan([['ВРАЧ Примеров А.Г.']])],[final,clinicalPlan([['ВРАЧ Другов В.В.']])],[word,note()]]);
 const originalHashes=[...records].map(([path,bytes])=>[path,createHash('sha256').update(bytes).digest('hex')]);
 let writes=0,reads=0;
 const disk={list:async path=>{reads++;return path===root?[{type:'dir',name,path:folder}]:[...records].map(([path,bytes])=>file(path,bytes));},stat:async path=>file(path,records.get(path)),download:async path=>records.get(path),upload:async()=>{writes++;throw Error('must never upload');}};
 const registry={...patient,registryDoctor:'ЕА/КФ'};
 const local=createDoctorsPhysicianStore({sql});
 const options={env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[registry],disk,physicianStore:local};
 const documents=createDoctorsDocuments(options);
 await documents.refreshAll();
 assert.equal((await documents.list(id)).doctor,'Екатерина Андреевна, Кристина Федоровна');
 // Legacy pending entries remain local display overrides, never queued for Disk.
 rowState.push({patient_id:id,admission:patient.episode,physician:'Старый Врач',status:'pending'});
 assert.deepEqual(await local.read(patient),{doctor:'Старый Врач',doctorWriteStatus:'local'});
 assert.equal((await documents.list(id)).doctor,'Старый Врач');
 const roles={d:{role:'doctor'},p:{role:'psychologist'},a:{role:'administrator'}};
 const app=express();app.use('/doctors/api',createDoctorsRouter({
  sessions:{verifyWorker:async token=>roles[token],verifyStaffPreview:async token=>token==='eye'?{role:'doctor',profile:'doctor'}:null},
  doctorsRoster:{list:async()=>[{id}]},doctorsDocuments:documents
 },{NEXT_SESSION_SECRET:'synthetic-secret'}));
 const server=app.listen(0,'127.0.0.1');t.after(()=>new Promise(r=>server.close(r)));await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
 const post=(role,doctor,pid=id)=>fetch(base+'/patient-treating-doctor',{method:'POST',headers:{'X-Medsi-Chat-Session':role,'content-type':'application/json'},body:JSON.stringify({patientId:pid,doctor})});
 assert.equal((await post('p','Синтетиков А.Б.')).status,403);
 assert.equal((await post('a','Синтетиков А.Б.')).status,403);
 assert.equal((await post('eye','Синтетиков А.Б.')).status,401);
 assert.equal((await post('d','123')).status,400);
 assert.equal((await post('d','Синтетиков А.Б.','x'.repeat(43))).status,404);
 const count=reads;
 const saved=await post('d','Синтетиков А.Б.');assert.equal(saved.status,200);
 assert.equal((await saved.json()).doctorWriteStatus,'local');
 assert.equal(reads,count,'manual save must not read or write Disk');
 const restored=createDoctorsPhysicianStore({sql});
 assert.deepEqual(await restored.read(patient),{doctor:'Синтетиков А. Б.',doctorWriteStatus:'local'});
 const inventory=await (await fetch(base+'/patient-documents?patientId='+id,{headers:{'X-Medsi-Chat-Session':'d'}})).json();
 assert.equal(inventory.doctor,'Синтетиков А. Б.');assert.equal(inventory.doctorEditable,true);
 const expanded=await post('d','АМ/ЕА');assert.equal(expanded.status,200);
 assert.equal((await expanded.json()).doctor,'Анастасия Михайловна, Екатерина Андреевна');
 assert.equal((await post('d','АБ/ВГ')).status,200);
 registry.registryDoctor='ДР';
 await documents.refreshAll();
 assert.equal((await documents.list(id)).doctor,'АБ/ВГ','local override wins over subsequent Google refresh');
 assert.equal(writes,0);assert.deepEqual([...records].map(([path,bytes])=>[path,createHash('sha256').update(bytes).digest('hex')]),originalHashes);
 assert.equal(await restored.read({...patient,episode:'2036-02-14'}),null);
});


test('Greenwood physician labels are expanded individually, unknown entries and the source order are retained',async()=>{
 const {displayPhysician,normalizeLocalPhysician}=await import('../app/doctors-local-physician.mjs');
 assert.equal(displayPhysician('саг'),'Сушкевич Антон Геннадьевич');
 assert.equal(displayPhysician('Еа / кф'),'Екатерина Андреевна, Кристина Федоровна');
 assert.equal(displayPhysician('АМ/ЕА/КФ'),'Анастасия Михайловна, Екатерина Андреевна, Кристина Федоровна');
 assert.equal(displayPhysician('САГ/НЗ'),'Сушкевич Антон Геннадьевич, НЗ');
 assert.equal(displayPhysician('НЗ/ПР'),'НЗ/ПР');
 assert.equal(displayPhysician(''),null);
 assert.equal(displayPhysician('Примеров А. Б.'),'Примеров А. Б.');
 assert.equal(normalizeLocalPhysician('Екатерина Андреевна, Кристина Федоровна'),'Екатерина Андреевна, Кристина Федоровна');
 assert.equal(normalizeLocalPhysician('САГ/АМ'),'САГ/АМ');
});

test('educator ward comes only from the latest verified order period, not timestamps or older admissions',async()=>{
 const first=folder+'/Лист назначений 1.docx',second=folder+'/Лист назначений 2.docx',third=folder+'/Лист назначений 3.docx';
 const order=(dates,heading)=>book('<w:tbl>'+tr(cell('Ф.И.О. '+name))+(heading||'')+tr(cell('ПРЕПАРАТ/ДАТА'),...dates.map(x=>cell(x)))+tr(cell('Палата 999'),cell('1'))+'</w:tbl>');
 const old=order(['14.02.2035','15.02.2035'],tr(cell('Палата № 501')));
 const latest=order(['16.02.2035','17.02.2035'],tr(cell('Палата'),cell('503')));
 const records=new Map([[first,old],[second,latest]]);
 let time=Date.parse('2035-02-20T08:00:00Z'),downloads=0;
 const info=path=>({...file(path,records.get(path)),modified:path===first?'2035-02-28':'2035-02-17'});
 const disk={list:async path=>path===root?[{type:'dir',name,path:folder}]:[...records.keys()].map(info),stat:async p=>info(p),download:async p=>{downloads++;return records.get(p)}};
 const svc=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic-secret'},listPatients:async()=>[patient],disk,now:()=>time});
 await svc.refreshAll();
 assert.equal(svc.roomNumberFor(patient,[patient]),'503');
 assert.equal(downloads,2,'reading the ward did not fetch documents');
 assert.equal(svc.roomNumberFor(patient,[patient,{...patient,id:'b'.repeat(43)}]),null);
 records.set(third,order(['16.02.2035','17.02.2035'],tr(cell('Палата № 504'))));await svc.refreshAll();
 assert.equal(svc.roomNumberFor(patient,[patient]),null,'conflicting latest sheets');
 records.set(third,order(['18.02.2035','19.02.2035'],''));await svc.refreshAll();
 assert.equal(svc.roomNumberFor(patient,[patient]),null,'no stale fallback to older room');
 records.set(third,order(['25.02.2035','26.02.2035'],tr(cell('Палата № 505'))));await svc.refreshAll();
 assert.equal(svc.roomNumberFor(patient,[patient]),'503','future-only sheet cannot supersede actual period');
 records.set(third,order(['31.02.2035'],tr(cell('Палата № 505'))));await svc.refreshAll();
 assert.equal(svc.roomNumberFor(patient,[patient]),null,'unknown actual date');
 records.set(third,Buffer.from('corrupt'));await svc.refreshAll();
 assert.equal(svc.roomNumberFor(patient,[patient]),null,'unverified order may be newest');
 records.delete(third);await svc.refreshAll();assert.equal(svc.roomNumberFor(patient,[patient]),'503');
 time+=300001; assert.equal(svc.roomNumberFor(patient,[patient]),null,'stale snapshot is not reused');
});

test('ward form field refuses ambiguous values even on the same line',()=>{
 for(const value of ['503/504','503, 504','503 или 504','503 504','15.02.2035','503а','Палата № 504']){
  const blocks=readMedicalDocument(book(p('Палата № '+value)+ '<w:tbl>'+tr(cell('ПРЕПАРАТ/ДАТА'),cell('14.02.2035'))+'</w:tbl>'),'docx');
  assert.equal(orderRoomNumber(blocks),null,value);
 }
});
