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
