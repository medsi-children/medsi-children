import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import AdmZip from 'adm-zip';
import express from 'express';
import {createDoctorNameMatcher} from '../app/doctors-names.mjs';
import {createDoctorsDocuments,readMedicalDocument,verifyMedicalDocument} from '../app/doctors-documents.mjs';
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
const note=(who=name,date='14.02.2035')=>book(p('Первичный осмотр')+p('Пациент: '+who)+p('Дата осмотра: '+date)+p('Врач: Тестовый врач')+p('Тестовый абзац: сохраняется дословно.'));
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
 const list=await svc.list(id);assert.equal(list.status,'ready');assert.equal(list.doctor,'Тестовый врач');
 const intakeList=list.types.find(x=>x.type==='intake');assert.equal(intakeList.documents.length,1);assert.equal(list.types.find(x=>x.type==='round').status,'unverified');
 assert.doesNotMatch(JSON.stringify(list),/Тестовый абзац|Другой Пациент|disk:\//u);
 const docId=intakeList.documents[0].id;
 assert.equal((await svc.read(id,docId)).blocks.at(-1).text,'Тестовый абзац: сохраняется дословно.');
 assert.equal(await svc.read(id,'x'.repeat(43)),null);
 records.set(intake,note('Другой Пациент'));assert.equal(await svc.read(id,docId),null);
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
 assert.equal(opened.blocks.at(-1).text,'Тестовый абзац: сохраняется дословно.');
 assert.deepEqual(counts,{root:1,folder:1,download:2,stat:3});
 time+=300001;await svc.refreshAll();
 assert.deepEqual(counts,{root:2,folder:2,download:2,stat:3});
 records.set(intake,book(p('Первичный осмотр')+p('Пациент: '+name)+p('Дата осмотра: 14.02.2035')+p('Обновлено.')));
 await svc.refreshAll();
 assert.equal(counts.download,3);
 assert.equal(await svc.read(id,docId),null);
 const freshId=(await svc.list(id)).types.find(x=>x.type==='intake').documents[0].id;
 assert.notEqual(freshId,docId);
 assert.equal((await svc.read(id,freshId)).blocks.at(-1).text,'Обновлено.');
 all=[patient,{...patient,id:'b'.repeat(43)}];
 assert.equal(await svc.read(id,freshId),null,'a new namesake invalidates previously verified content');
 const inventory=await svc.list(id);assert.equal(inventory.status,'ambiguous');
 active=[];all=[];await svc.refreshAll();
 assert.equal(await svc.read(id,freshId),null);
});
