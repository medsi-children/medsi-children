import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {createDoctorsRouter} from '../app/doctors-router.mjs';
import {consultationService,parseConsultationRows,matchConsultations,createPsychologyConsultations} from '../app/psychology-consultations.mjs';
const header=['ПАЦИЕНТ','АМБУЛАТОР','СТАЦИОНАР','УСЛУГА','СДЕЛАНО'];
const doctor='Синтетический Психолог';
const fixture=[
 header,['НОЯБРЬ 2025'],['Условный Пациент','','26.11-17.12','ИК-8','7'],['ДЕКАБРЬ'],['ЯНВАРЬ'],
 ['НОЯБРЬ 2026'],['ДЕКАБРЬ'],['Условный Пациент','','26.11-17.12','ИК-8','3'],
 ['Пациент Условный','','26.11-17.12','КПТ-ИК-3','1'],
 ['Условный Пациент','','26.11-17.12','ОСР','1'],
 ['Условный Пациент','','26.11-17.12','Гипнотерапия','2'],
 ['Другой Пациент','','26.11-17.13','ИК-6','2'],
 ['Условный Пациент','15.12.2026','','ИК','1'],
 ['Условный Пациент','','26.11-17.12','ПС-7','']
];
test('service labels and explicit counts, missing data stay unknown',()=>{
 for(const value of ['ИК-8','индивидуальное занятие-8','индивидуальная консультация-8','ИНДИВ ЗАНЯТИЕ-8']){
  assert.deepEqual(consultationService(value),{key:'ик',label:'ИК',planned:8});
 }
 assert.equal(consultationService('КПТ-ИК-3').planned,3);
 assert.equal(consultationService('КПТ').label,'КПТ');
 assert.equal(consultationService('СОПР 7').planned,7);
 assert.equal(consultationService('ОСР').planned,1);
 assert.equal(consultationService('ИНДИВ ЗАНЯТИЕ').planned,null);
});
test('year sections, unique exact identity and admission, independent service counts',()=>{
 const rows=parseConsultationRows(fixture,doctor);
 const patients=[{id:'current',childName:'Пациент Условный',episode:'2026-11-26'},{id:'other',childName:'Другой Условный',episode:'2026-11-26'}];
 const result=matchConsultations(patients,rows);
 assert.equal(result.size,1);
 const current=result.get('current');
 assert.deepEqual(current.psychologists,[doctor]);
 const items=current.sessions[0].items;
 assert.deepEqual(items.map(i=>[i.label,i.planned,i.done,i.remaining]),[
  ['ИК',8,3,5],['КПТ-ИК',3,1,2],['ОСР',1,1,0],
  ['Гипнотерапия',null,2,null],['ПС',7,null,null]
 ]);
 assert.equal(matchConsultations([...patients,{id:'duplicate',childName:'Условный Пациент',episode:'2026-11-26'}],rows).size,0);
 assert.equal(matchConsultations([{id:'undated',childName:'Условный Пациент'}],rows).size,0);
 assert.equal(matchConsultations([{id:'surname',childName:'Условный Другой',episode:'2026-11-26'}],rows).size,0);
 const old=matchConsultations([{id:'old',childName:'Условный Пациент',episode:'2025-11-26'}],rows);
 assert.equal(old.get('old').sessions[0].items[0].remaining,1);
});
test('year inferred from actual dates, cross-year and malformed values are guarded',()=>{
 const rows=parseConsultationRows([header,['НОЯБРЬ'],['Условный Пациент','17.11.2026','26.11-17.12','ИК-8','3'],['ДЕКАБРЬ'],['Тестовый Пациент','','28.12-10.01','ИК-3','0'],['ЯНВАРЬ'],['Другой Пациент','','05.01-','ИК-4','1']],doctor);
 assert.deepEqual(rows.map(x=>[x.admission,x.discharge]),[['2026-11-26','2026-12-17'],['2026-12-28','2027-01-10'],['2027-01-05',null]]);
 assert.equal(parseConsultationRows([header,['ДЕКАБРЬ'],['Условный Пациент','','10.12-25.12','ИК-8','3']],doctor).length,0);
 assert.throws(()=>parseConsultationRows([['неверно']],doctor),/HEADER/);
});
test('conflicting totals, over-completion and multiple psychologists are not misrepresented',()=>{
 const rows=parseConsultationRows([header,['ДЕКАБРЬ 2026'],['Условный Пациент','','09.12-25.12','ИК-8','2'],['Условный Пациент','','09.12-25.12','ИК-8','3'],['Условный Пациент','','09.12-25.12','КПТ-ИК-3','4']],doctor);
 const extra=parseConsultationRows([header,['ДЕКАБРЬ 2026'],['Условный Пациент','','09.12-25.12','ОСР','0']],'Второй Психолог');
 const result=matchConsultations([{id:'p',childName:'Условный Пациент',episode:'2026-12-09'}],[...rows,...extra]).get('p');
 assert.equal(result.psychologists.length,2);
 assert.ok(result.sessions[0].items.every(i=>i.needsReview&&i.remaining===null));
 assert.equal(result.sessions[1].items[0].remaining,1);
});
test('consultations cache coalesces, refreshes independently and clears unconfirmed data on failure',async()=>{
 let time=0,calls=0,fail=false;
 const source=createPsychologyConsultations({}, {now:()=>time,read:async()=>{calls++;if(fail)throw Error('synthetic sensitive text');return ['synthetic'];},logger:{warn(){}}});
 assert.equal(source.snapshot().status,'loading');await Promise.all([source.refresh(),source.refresh()]);
 assert.equal(calls,1);assert.deepEqual(source.snapshot(),{status:'ready',records:['synthetic']});
 time=24999;await source.refresh();assert.equal(calls,1);
 time=25001;fail=true;await source.refresh();assert.deepEqual(source.snapshot(),{status:'unavailable',records:[]});
 assert.equal(calls,2);assert.equal(createPsychologyConsultations({}).configured,false);
});
test('staff API filters counts from educator and administrator, keeps names, denies parents',async(t)=>{
 const patient={id:'synthetic',childName:'Условный Пациент',parents:[],psychologyStatus:'ready',psychologists:[doctor],psychologySessions:[{psychologist:doctor,items:[{label:'ИК',planned:8,done:3,remaining:5}]}]};
 const services={sessions:{verifyWorker:async token=>['educator','doctor','psychologist','administrator','parent'].includes(token)?{role:token}:null,legacyAllowed:()=>false},doctorsRoster:{list:async()=>[patient]}};
 const app=express();app.use('/doctors/api',createDoctorsRouter(services,{NEXT_TUTOR_LOGIN:'synthetic',NEXT_TUTOR_PASSWORD:'synthetic',NEXT_SESSION_SECRET:'s'.repeat(64)}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
 for(const role of ['educator','doctor','psychologist','administrator']){
  const endpoint=role==='educator'?'/educator-patients':'/patients';
  const response=await fetch(base+endpoint,{headers:{'X-Medsi-Chat-Session':role}});
  assert.equal(response.status,200,role);const row=(await response.json()).patients[0];
  assert.deepEqual(row.psychologists,[doctor]);assert.equal(Object.hasOwn(row,'psychologySessions'),['doctor','psychologist'].includes(role));
 }
 for(const endpoint of ['/patients','/educator-patients'])assert.equal((await fetch(base+endpoint,{headers:{'X-Medsi-Chat-Session':'parent'}})).status,401);
});

test('additional individual and diagnostic services stay distinct; unknown codes are not invented',()=>{
 assert.equal(consultationService('арт терапия').label,'Арт-терапия');
 assert.equal(consultationService('Векслер').label,'Векслер');
 assert.equal(consultationService('panss').label,'PANSS');
 assert.equal(consultationService('ППР-10').planned,10);
 assert.equal(consultationService('сопр5').planned,5);
 assert.notEqual(consultationService('КПТ-СС-3').key,consultationService('КПТ-ИК-3').key);
 assert.notEqual(consultationService('ППИ').label,consultationService('ПХИ').label);
});
test('explicit supplementary plan is used, informal or conflicting statements are not guessed',()=>{
 const rows=parseConsultationRows([header,['ДЕКАБРЬ 2026'],
 ['Условный Пациент','','09.12-25.12','ИНДИВ ЗАНЯТИЕ','2','План: 6 занятий'],
 ['Условный Пациент','','09.12-25.12','КПТ','1','3*2'],
 ['Условный Пациент','','09.12-25.12','ППР-8','3','назначено 6 занятий']],doctor);
 const items=matchConsultations([{id:'synthetic',childName:'Условный Пациент',episode:'2026-12-09'}],rows).get('synthetic').sessions[0].items;
 assert.deepEqual(items.map(i=>[i.planned,i.remaining,i.needsReview]),[[6,4,false],[null,null,false],[null,null,true]]);
});

test('diagnostics default to one and zero is not blank; original codes are short',()=>{
 for(const code of ['ОСР','ППИ','ПХИ','РППИ','пато','Векслер','PANSS','диагностика','тест Векслера'])assert.equal(consultationService(code).planned,1,code);
 for(const code of ['ППР','СС','СД','ПС','СОПР','КПТ-СС','КПТ-ИК'])assert.equal(consultationService(code+'-6').label,code);
 const rows=parseConsultationRows([header,['ДЕКАБРЬ 2026'],['Условный Пациент','','09.12-25.12','ППИ','0'],['Условный Пациент','','09.12-25.12','ПХИ','']],doctor);
 const items=matchConsultations([{id:'synthetic',childName:'Условный Пациент',episode:'2026-12-09'}],rows).get('synthetic').sessions[0].items;
 assert.deepEqual(items.map(i=>[i.label,i.planned,i.done,i.remaining]),[['ППИ',1,0,1],['ПХИ',1,null,null]]);
});
test('Tatarinova shows completed only, including explicitly numbered courses and diagnoses',()=>{
 const rows=parseConsultationRows([header,['ДЕКАБРЬ 2026'],['Условный Пациент','','09.12-25.12','СОПР-7','3','План: 6 занятий'],['Условный Пациент','','09.12-25.12','ИНДИВ ЗАНЯТИЕ','0'],['Условный Пациент','','09.12-25.12','ОСР','1']], 'Екатерина Татаринова');
 const items=matchConsultations([{id:'synthetic',childName:'Условный Пациент',episode:'2026-12-09'}],rows).get('synthetic').sessions[0].items;
 assert.deepEqual(items.map(i=>[i.label,i.planned,i.done,i.remaining,i.needsReview]),[['СОПР',null,3,null,false],['ИК',null,0,null,false],['ОСР',null,1,null,false]]);
});
