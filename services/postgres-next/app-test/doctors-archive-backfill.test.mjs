import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createPostgresSql} from '../src/connection.mjs';
import {createGreenwoodSource} from '../app/doctors-greenwood.mjs';
import {createDoctorsRoster} from '../app/doctors-roster.mjs';
const emptyDoctorVisibility=async([query])=>{assert.match(query,/doctor_hidden_patients|doctor_patient_names/u);return [[]];};
test('first healthy refresh after a Google outage retains the previous roster for the removal hook only',async()=>{
  const row={c:[{v:'Тестов Пациент'},{v:'ТСТ/ПР'},{v:'Date(2024,1,29)',f:'29.02.2024'}]};
  const env={DOCTORS_GREENWOOD_SHEET_ID:'synthetic',NEXT_SESSION_SECRET:'synthetic-roster-secret'};
  let now=0,rows=[row],unavailable=false,calls=0;
  const greenwood=createGreenwoodSource(env,async()=>{
    if(unavailable)return new Response('unavailable',{status:403});
    return new Response('google.visualization.Query.setResponse('+JSON.stringify({status:'ok',table:{cols:[{id:'C'},{id:'E'},{id:'G'}],rows}})+');');
  },()=>now);
  const roster=createDoctorsRoster(emptyDoctorVisibility,env,{greenwood});
  await roster.list();
  unavailable=true;now+=30000;
  await assert.rejects(roster.list({refresh:true,requireHealthy:true}));
  await assert.rejects(roster.list({cacheOnly:true,requireHealthy:true}));
  greenwood.onBeforeRemoval(async()=>{
    calls++;
    assert.equal((await roster.list({cacheOnly:true,requireHealthy:true,allowLastHealthy:true})).length,1);
  });
  rows=[];unavailable=false;now+=30000;
  assert.deepEqual(await roster.list({refresh:true,requireHealthy:true}),[]);
  assert.equal(calls,1);
});

test('historical archive backfill is one-time, excludes current names and retains verified documents after restart',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const {createDoctorsHistory}=await import('../app/doctors-history.mjs');
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());const sql=createPostgresSql(pool);
 const id='a'.repeat(43),doc='d'.repeat(43),activeId='b'.repeat(43);
 const patient={id,childName:'Тестовый Архив',registry:true},active={id:activeId,childName:'Тестовый Активный',registry:true,admission:'2032-01-01'};
 let current=[active],version='one',at=Date.parse('2032-01-15T12:00:00Z'),passes=0,loaded=0;
 const documents={
  enabled:true,async snapshotVerified(){return null;},
  async *historicalFolders(){passes++;
   for(const p of [patient,active])yield {patient:p,matches:other=>other.childName===p.childName,async load(){
    loaded++;return {patient:p,admission:null,discharge:null,docs:{view:{status:'ready',types:[{type:'orders',status:'available',documents:[{id:doc}]}]},documents:[{id:doc,blocks:[{kind:'paragraph',text:'Синтетический текст'}]}],syncedAt:at}};
   }};
  },
  async historicalNameMatches(registry){return card=>registry.some(p=>p.childName===card.childName);}
 };
 const env={NEXT_SESSION_SECRET:'synthetic-'+randomUUID(),DOCTORS_GREENWOOD_SHEET_ID:'synthetic-'+randomUUID()};
 const source={current:async()=>current},roster={list:async()=>current};
 const make=()=>createDoctorsHistory({env,sql,roster,source,documents,now:()=>at,rosterVersion:()=>version});
 let history=make();
 await history.capture();await history.backfill();assert.equal(passes,0);
 version='two';at+=120000;await history.capture();await history.backfill();
 assert.equal(passes,1);assert.equal(loaded,1);
 assert.deepEqual((await history.archive({clinical:true})).map(x=>[x.id,x.discharge,x.documentsAvailable]),[[id,null,true]]);
 assert.equal((await history.inventory(id)).types[0].documents[0].id,doc);
 assert.equal((await history.document(id,doc)).blocks[0].text,'Синтетический текст');
 history=make();await history.backfill();version='three';await history.backfill();assert.equal(passes,1);
 current=[{...patient,id:'c'.repeat(43),admission:'2032-01-15'}];
 assert.equal((await history.archive()).length,0);assert.equal(await history.document(id,doc),null);
});

test('Disk-only folders exclude service names and require independent ownership before displaying anonymous orders',async()=>{
 const {createDoctorsDocuments}=await import('../app/doctors-documents.mjs');
 const {createHash}=await import('node:crypto');
 const {default:AdmZip}=await import('adm-zip');
 const root='disk:/',name='Примеров Тестовый 14 лет',folder=root+name;
 const p=value=>'<w:p><w:r><w:t>'+value+'</w:t></w:r></w:p>';
 const c=value=>'<w:tc>'+p(value)+'</w:tc>';
 const tr=(...values)=>'<w:tr>'+values.map(c).join('')+'</w:tr>';
 function word(body){const zip=new AdmZip();zip.addFile('word/document.xml',Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'</w:body></w:document>'));return zip.toBuffer();}
 const orders=folder+'/Лист назначений.docx',intake=folder+'/Первичный осмотр.docx';
 const records=new Map([[orders,word('<w:tbl>'+tr('ПРЕПАРАТ/ДАТА','14.02.2035')+tr('Синтетическая запись','1')+'</w:tbl>')]]);
 const dirs=[{type:'dir',name,path:folder},{type:'dir',name:'Истории болезни',path:root+'Истории болезни'},{type:'dir',name:'Check Up',path:root+'Check Up'}];
 const stat=path=>({path,name:path.split('/').at(-1),type:'file',sha256:createHash('sha256').update(records.get(path)).digest('hex')});
 const disk={list:async path=>path===root?dirs:[...records.keys()].map(stat),stat:async p=>stat(p),download:async p=>records.get(p)};
 const docs=createDoctorsDocuments({env:{DOCTORS_DISK_ROOT:root,NEXT_SESSION_SECRET:'synthetic'},disk,listPatients:async()=>[]});
 const folders=await Array.fromAsync(docs.historicalFolders());assert.equal(folders.length,1);
 let snapshot=await folders[0].load();assert.equal(snapshot.patient.childName,'Примеров Тестовый');
 assert.equal(snapshot.docs.documents.length,0,'self-derived name is not independent proof of an anonymous sheet');
 assert.equal(snapshot.admission,null);assert.equal(snapshot.discharge,null);
 records.set(intake,word(p('Первичный осмотр')+p('Пациент: Примеров Тестовый')+p('Дата осмотра: 14.02.2035')));
 snapshot=await folders[0].load();assert.equal(snapshot.docs.documents.length,2,'named intake independently confirms the folder owner');
 dirs.push({type:'dir',name:'Примеров Тестовый',path:root+'Примеров Тестовый'});
 const ambiguous=await Array.fromAsync(docs.historicalFolders());assert.equal(ambiguous.length,2);assert.ok(ambiguous.every(x=>x.ambiguous===true));
});

test('historic partial document recovery keeps existing verified documents and adds new types without duplicate copies',async()=>{
 const {mergeArchiveDocuments,archiveDocumentsComplete}=await import('../app/doctors-history.mjs');
 const oldDoc={id:'a',type:'orders',blocks:[{kind:'paragraph',text:'Синтетическое назначение'}]};
 const duplicate={...oldDoc,id:'b'},newDoc={id:'c',type:'intake',blocks:[{kind:'paragraph',text:'Синтетический осмотр'}]};
 const old={view:{types:[{type:'orders',status:'available',documents:[{id:'a'}]},{type:'intake',status:'unavailable',documents:[]}]},documents:[oldDoc]};
 const fresh={view:{types:[{type:'orders',status:'available',documents:[{id:'b'}]},{type:'intake',status:'available',documents:[{id:'c'}]}]},documents:[duplicate,newDoc]};
 assert.equal(archiveDocumentsComplete(old),false);
 const merged=mergeArchiveDocuments(old,fresh);
 assert.deepEqual(merged.documents.map(d=>d.id),['b','c']);assert.equal(archiveDocumentsComplete(merged),true);
 assert.equal(mergeArchiveDocuments(old,{view:{types:[]},documents:[]}),old);
 const partial={view:{types:[{type:'orders',status:'unavailable',documents:[]},{type:'intake',status:'available',documents:[{id:'c'}]}]},documents:[newDoc]};
 const supplemented=mergeArchiveDocuments(old,partial);
 assert.equal(supplemented.view.types.find(t=>t.type==='orders').status,'available');
 assert.ok(supplemented.documents.some(d=>d.id==='a'));
});
