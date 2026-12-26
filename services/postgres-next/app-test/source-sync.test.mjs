import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceRead} from '../app/source-read.mjs';
import {decodeGreenwood} from '../app/doctors-greenwood.mjs';
import {createDoctorsRoster} from '../app/doctors-roster.mjs';
import {createDoctorsLocalDates} from '../app/doctors-local-dates.mjs';
import {chooseReadOnlyPlan} from '../app/doctors-disk-read.mjs';
import {parseConsultationRows,matchConsultations,consultationYears} from '../app/psychology-consultations.mjs';

const header=['Пациент','','Стационар','Услуга','Сделано'];
const name='Условная-Тестовая Фаина';
const rows=(...spans)=>parseConsultationRows([header,...spans.map(s=>[name,'',s,'ИК-4',0])],'Тестовый специалист');
const p={id:'synthetic',childName:name,episode:'2030-12-27',registryDischarge:'2034-01-08'};
const course=rows('27.12.2033 — 8.1.2034','27.12-08.01.2034');
const sql=async()=>[[]];

test('year repair is corroborated by the full discharge and explicit admission, across New Year',()=>{
 assert.equal(consultationYears([p],course).get(p.id),'2033-12-27');
 for(const records of [[],course.slice(1),rows('27.12.2033-09.01.2034'),[...course,...rows('27.12.2030-05.01.2031')],rows('27.12.2032-08.01.2034')]){
  assert.equal(consultationYears([p],records).size,0);
 }
 assert.equal(consultationYears([p,{...p,id:'second',episode:'2033-12-27'}],course).size,0);
 assert.equal(consultationYears([{...p,episode:'2033-12-27'}],course).size,0);
});

test('correct display and consultation counts without changing identity, manual dates or write targets',async()=>{
 const raw={key:'fixture',childName:name,episode:p.episode,discharge:p.registryDischarge};
 const greenwood={configured:true,read:async()=>[raw]};
 const consultations={configured:true,snapshot:()=>({status:'ready',records:course})};
 let manual=false;
 const plans={dates:async(id,ctx)=>{
  assert.equal(ctx.episode,p.episode);
  return manual?{dischargeSource:'doctor',discharge:'2034-01-10'}:{dischargeSource:'google',editable:true};
 }};
 const roster=createDoctorsRoster(sql,{NEXT_SESSION_SECRET:'synthetic-secret'},{greenwood,consultations,plans});
 const [card]=await roster.list();
 assert.equal(card.admission,'2033-12-27');
 assert.equal(card.editable,false);
 assert.equal(card.psychologySessions[0].items.length,1);
 assert.equal(card.psychologySessions[0].items[0].done,0);
 const [base]=await roster.current();
 assert.equal(card.id,base.id);
 assert.equal(base.episode,p.episode);
 manual=true;
 const [override]=await roster.list();
 assert.equal(override.discharge,'2034-01-10');
 assert.equal(override.admission,p.episode);
 assert.deepEqual(override.psychologists,[]);
});

test('current consultation groups survive verified Disk dates without touching the old registry identity',async()=>{
 const today=new Date(Date.now()+3*3600000);
 const year=today.getUTCFullYear(),month=today.getUTCMonth()+1,mm=String(month).padStart(2,'0');
 const heading=today.toLocaleString('ru-RU',{month:'long',timeZone:'UTC'})+' '+year;
 const sourceAdmission=year+'-'+mm+'-13',oldAdmission=(year-3)+'-'+mm+'-13',discharge=year+'-'+mm+'-27';
 const record=parseConsultationRows([header,[heading],[name,'',`13.${mm}.${year}-27.${mm}.${year}`,'ИК-4','3']],'Тестовый специалист',{retainUncertain:true});
 const greenwood={configured:true,read:async()=>[{key:'fixture',childName:name,episode:oldAdmission,discharge}]};
 const consultations={configured:true,snapshot:()=>({status:'ready',records:record})};
 const plans={dates:async(id,ctx)=>{
  assert.equal(ctx.episode,oldAdmission);
  return {admission:sourceAdmission,discharge,dischargeSource:'disk',planStatus:'verified',editable:false};
 }};
 const roster=createDoctorsRoster(sql,{NEXT_SESSION_SECRET:'synthetic-secret'},{greenwood,consultations,plans});
 const [card]=await roster.list();
 assert.equal(card.admission,sourceAdmission);
 assert.equal(card.dischargeSource,'disk');
 assert.deepEqual(card.psychologySessions[0].items.map(i=>[i.label,i.done,i.planned]),[['ИК',3,4]]);
 assert.equal((await roster.current())[0].id,card.id);
 assert.equal((await roster.current())[0].episode,oldAdmission);
});

test('nonbreaking hyphens, alternate surname, slash dates and ISO periods require a unique match',()=>{
 const records=parseConsultationRows([header,['МАРТ 2035'],
  ['Условная ‑ Тестовая (Макетная) Фаина','','с 2 / 03 по 09 / 03 / 35','ИК-5','0'],
  ['Фаина Макетная','','2035-03-02 — 2035-03-09','ОСР','1'],
  ['Фаина Макетная','','2035-03-02','ИК','3'],
  ['Фаина Макетная','','30.02.2035-05.03.2035','ИК','3']
 ],'Тестовый специалист');
 assert.equal(records.length,2);
 const patient={id:'a',childName:'Макетная Фаина',episode:'2035-03-02'};
 assert.equal(matchConsultations([patient],records).get('a').sessions[0].items.length,2);
 assert.equal(matchConsultations([patient,{...patient,id:'b'}],records).size,0);
 assert.equal(matchConsultations([{...patient,episode:'2034-03-02'}],records).size,0);
});
test('conflicting local year anchors cannot inherit an unrelated section year',()=>{
 const records=parseConsultationRows([header,['ЯНВАРЬ 2031'],['ФЕВРАЛЬ'],
  [name,'10.02.2031','12.02-15.02','ИК','0'],[name,'10.02.2032','12.02-15.02','ИК','0']
 ],'Тестовый специалист');
 assert.deepEqual(records,[]);
});
test('typed calendar outranks its mask, invalid typed dates stay unknown',()=>{
 const input=v=>'google.visualization.Query.setResponse('+JSON.stringify({status:'ok',table:{cols:[{id:'C'},{id:'E'},{id:'G'}],rows:[{c:[{v:name},null,v]}]}})+');';
 const episode=v=>decodeGreenwood(input(v))[0].episode;
 assert.equal(episode({v:'Date(2032,1,29)',f:'01.03.2032'}),'2032-02-29');
 assert.equal(episode({v:'Date(2031,1,29)',f:'01.03.2031'}),null);
 assert.equal(episode({v:'2 / 3 / 2031'}),'2031-03-02');
 assert.equal(episode({v:'2.3'}),null);
});
test('a blank final cannot revive a stale discharge',()=>{
 const old={rank:1,admission:'2031-04-04',discharge:'2031-04-18'};
 const cleared={...old,rank:3,discharge:null};
 assert.equal(chooseReadOnlyPlan([old,cleared]).status,'conflict');
 assert.equal(chooseReadOnlyPlan([cleared]).status,'noDischarge');
});
test('one bounded read retry, no retry for denied access or long throttling',async()=>{
 for(const status of [403,404,429,503]){
  let count=0;
  const r=await sourceRead(async()=>++count===1?new Response(null,{status,headers:{'retry-after':status===429?'120':'0'}}):new Response(),async()=>{});
  assert.equal(count,status===503?2:1);
  assert.equal(r.status,status===503?200:status);
 }
 let calls=0;
 await assert.rejects(sourceRead(async()=>{calls++;throw new TypeError('synthetic');},async()=>{}));
 assert.equal(calls,2);
});
test('later source edits surface for review even if an earlier operation succeeded',async()=>{
 const plan={status:'verified',discharge:'2034-01-10',targets:[{discharge:'2034-01-10'}],writeResult:'dateChanged'};
 const diskRead={get:()=>plan,diagnostics:()=>({enabled:true}),writer:{enabled:true,prepare:async()=>{},status:async()=>'synced'}};
 const local=createDoctorsLocalDates({sql:async ([q])=>q.includes('SELECT id,admission')?[[{admission:p.episode,desired:'2034-01-08',status:'local'}]]:[[]],diskRead});
 const read=admin=>local.dates(p.id,{...p,registry:true},undefined,admin);
 assert.equal((await read(true)).syncIssue.reason,'dateChanged');
 assert.equal((await read(true)).discharge,'2034-01-08');
 assert.equal((await read(false)).syncIssue,undefined);
 const auto=createDoctorsLocalDates({sql,diskRead});
 const verified=await auto.dates(p.id,{...p,registry:true},undefined,true);
 assert.equal(verified.discharge,'2034-01-10');
 assert.equal(verified.dischargeSource,'disk');
 assert.equal(verified.syncIssue,undefined);
 const uncertain=createDoctorsLocalDates({sql,diskRead:{
  get:()=>({status:'admissionMismatch',candidateDischarge:'2034-01-10',reason:'admissionMismatch'}),
  diagnostics:()=>({enabled:true})
 }});
 const fallback=await uncertain.dates(p.id,{...p,registry:true},undefined,true);
 assert.equal(fallback.discharge,p.registryDischarge);
 assert.equal(fallback.dischargeSource,'google');
 assert.equal(fallback.syncIssue.reason,'admissionMismatch');
});

test('invalid end month requires both another service in the section and the registry discharge',()=>{
 const person={...p,episode:'2035-09-04',registryDischarge:'2035-09-20'};
 const bad=[name,'','04.09-20.19','ОСР','1'];
 const other=[name,'','04.09-20.09','ИК-5','2'];
 const parse=(...items)=>parseConsultationRows([header,['СЕНТЯБРЬ 2035'],...items],'Тестовый специалист');
 const count=(person,items)=>matchConsultations([person],items).get(person.id)?.sessions[0].items.length;
 assert.equal(parse(bad).length,0);
 assert.equal(count(person,parse(bad,other)),2);
 assert.equal(count({...person,registryDischarge:'2035-09-21'},parse(bad,other)),1);
 assert.equal(count(person,parse(other,[name,'','04.09-21.19','ППИ',1])),1);
 assert.equal(parse(bad,other,[name,'','04.09-21.09','ИК-5','2']).length,2);
 assert.equal(parse(bad,['Октябрь 2035'],other).length,1);
});

test('a matched plan without a discharge uses the registry as an informational fallback',async()=>{
 const plans=createDoctorsLocalDates({sql,diskRead:{get:()=>({status:'noCurrentPlan',reason:'sampleDischargeMissing'})}});
 const result=await plans.dates(p.id,{...p,registry:true},undefined,true);
 assert.equal(result.discharge,p.registryDischarge);
 assert.equal(result.dischargeSource,'google');
 assert.equal(result.dischargeOnlyInRegistry,true);
 assert.equal(result.syncIssue,undefined);
});
