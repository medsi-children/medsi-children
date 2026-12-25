import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {createDoctorsRouter} from '../app/doctors-router.mjs';
import {consultationService,parseConsultationRows,matchConsultations,createPsychologyConsultations,decodeConsultationGviz} from '../app/psychology-consultations.mjs';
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
test('staff API provides attributed consultations and read-only status to all verified staff, denies parents',async(t)=>{
 const patient={id:'synthetic',childName:'Условный Пациент',parents:[],eegPlanned:true,psychologyStatus:'ready',psychologists:[doctor],psychologySessions:[{psychologist:doctor,items:[{label:'ИК',planned:8,done:3,remaining:5}]}]};
 const services={sessions:{verifyWorker:async token=>['educator','doctor','psychologist','administrator','parent'].includes(token)?{role:token}:null,legacyAllowed:()=>false},doctorsRoster:{list:async()=>[patient]}};
 const app=express();app.use('/doctors/api',createDoctorsRouter(services,{NEXT_TUTOR_LOGIN:'synthetic',NEXT_TUTOR_PASSWORD:'synthetic',NEXT_SESSION_SECRET:'s'.repeat(64)}));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/doctors/api';
 for(const role of ['educator','doctor','psychologist','administrator']){
  const endpoint=role==='educator'?'/educator-patients':'/patients';
  const response=await fetch(base+endpoint,{headers:{'X-Medsi-Chat-Session':role}});
  assert.equal(response.status,200,role);const row=(await response.json()).patients[0];
  assert.equal(Object.hasOwn(row,'psychologists'),false);
  assert.equal(row.eegPlanned,true);
  assert.equal(row.walkAllowed,false);
  assert.equal(row.walkEditable,role!=='psychologist');
  assert.equal(row.psychologyStatus,'ready');
  assert.deepEqual(row.psychologySessions,patient.psychologySessions);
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
test('Tatarinova uses its dedicated plan column while service and completed counts stay independent',()=>{
 const rows=parseConsultationRows([[...header,'ДОП ИНФА/\nПЛАН'],['ДЕКАБРЬ 2026'],
  ['Условный Пациент','','09.12-25.12','ИНДИВ ЗАНЯТИЕ','4','3*2'],
  ['Условный Пациент','','09.12-25.12','СЕМЕЙКА','1','семейка 5'],
  ['Условный Пациент','','09.12-25.12','КПТ','3',3],
  ['Условный Пациент','','09.12-25.12','ОСР','1',''],
  ['Условный Пациент','','09.12-25.12','СОПР-7','2','План: 6 занятий'],
  ['Условный Пациент','','09.12-25.12','ППР','0','оплачено 5'],
  ['Условный Пациент','','09.12-25.12','ПХИ','','2'],
  ['Условный Пациент','','09.12-25.12','ППИ','3','2']], 'Екатерина Татаринова');
 const items=matchConsultations([{id:'synthetic',childName:'Условный Пациент',episode:'2026-12-09'}],rows).get('synthetic').sessions[0].items;
 assert.deepEqual(items.map(i=>[i.label,i.planned,i.done,i.remaining,i.needsReview]),[
  ['ИК',6,4,2,false],['Семейная консультация',5,1,4,false],['КПТ',3,3,0,false],
  ['ОСР',null,1,null,false],['СОПР',6,2,4,false],['ППР',null,0,null,false],
  ['ПХИ',2,null,null,false],['ППИ',2,3,null,true]
 ]);
 // Without a verified plan header, or with a blank/unknown entry, keep
 // the old completion-only result. A family note cannot reclassify IK.
 const fallback=parseConsultationRows([header,['ДЕКАБРЬ 2026'],['Условный Пациент','','09.12-25.12','СОПР-7','3','6']], 'Екатерина Татаринова');
 assert.equal(fallback[0].planned,null);
 const uncertain=parseConsultationRows([[...header,'ДОП ИНФА/ПЛАН'],['ДЕКАБРЬ 2026'],
  ['Условный Пациент','','09.12-25.12','ИК','2','семейка 5'],
  ['Условный Пациент','','09.12-25.12','КПТ','1','3*2+1'],
  ['Условный Пациент','','09.12-25.12','ОСР','1','50*50']], 'Екатерина Татаринова');
 assert.deepEqual(uncertain.map(row=>[row.label,row.planned]),[['ИК',null],['КПТ',null],['ОСР',null]]);
 const other=parseConsultationRows([[...header,'ДОП ИНФА/ПЛАН'],['ДЕКАБРЬ 2026'],
  ['Условный Пациент','','09.12-25.12','ИК','4','3*2']],doctor);
 assert.equal(other[0].planned,null);
});

test('Tatarinova retains completion-only rows for each independently matched child',()=>{
 const rows=parseConsultationRows([[...header,'ДОП ИНФА/ПЛАН'],['ДЕКАБРЬ 2026'],
  ['Первый Условный','','09.12-25.12','ИК','3',''],
  ['Второй Условный','','09.12-25.12','СЕМЕЙКА','1',''],
  ['Третий Условный','','09.12-25.12','ИК','4','6']
 ],'Екатерина Татаринова');
 const matched=matchConsultations(['Первый','Второй','Третий'].map((name,i)=>({id:String(i),childName:name+' Условный',episode:'2026-12-09'})),rows);
 assert.equal(matched.size,3);
 assert.deepEqual([...matched.values()].map(p=>p.sessions[0].items.map(i=>[i.label,i.done,i.planned])),[
  [['ИК',3,null]],[['Семейная консультация',1,null]],[['ИК',4,6]]
 ]);
});

test('current cohort resolves unique full names despite wrong registry year, one-day discrepancy and malformed dates',()=>{
 const now=Date.parse('2035-12-25T10:00:00Z');
 const provider='Тестовый специалист';
 const rows=parseConsultationRows([header,['НОЯБРЬ 2034'],
  ['Первый Условный','','10.11.2034-20.11.2034','ППИ','1'],
  ['ДЕКАБРЬ 2035'],
  ['Первый Условный','','13.12.2035-27.12.2035','ППИ','0'],
  ['Второй Условный','','16.12.2035-30.12.2035','СС-1','1'],
  ['Второй Условный','','16.12.2036-30.12.2036','КПТ-СС-3','0'],
  ['Третий Условный','','04.12-20.19','ИК-5','2'],
  ['Четвертый Условный','','','ОСР','1'],
  ['Пятый Условный','20.12.2035','чекап','ИК','1'],
  ['ЯНВАРЬ'],
  ['Второй Условный','','16.12-30.12','ИК-9','5']
 ],provider,{retainUncertain:true});
 const people=[
  {id:'first',childName:'Первый Условный',episode:'2032-12-13',registryDischarge:'2035-12-27'},
  {id:'second',childName:'Второй Условный',episode:'2035-12-15',registryDischarge:'2035-12-30'},
  {id:'third',childName:'Третий Условный',episode:'2035-12-04'},
  {id:'fourth',childName:'Четвертый Условный',episode:null},
  {id:'fifth',childName:'Пятый Условный',episode:'2035-12-20'},
  {id:'other',childName:'Второй Другой',episode:'2035-12-15'}
 ];
 const result=matchConsultations(people,rows,{now});
 const counts=id=>result.get(id)?.sessions.flatMap(s=>s.items.map(i=>[i.label,i.done,i.planned]));
 assert.deepEqual(counts('first'),[['ППИ',0,1]]);
 assert.deepEqual(counts('second'),[['СС',1,1],['КПТ-СС',0,3],['ИК',5,9]]);
 assert.deepEqual(counts('third'),[['ИК',2,5]]);
 assert.deepEqual(counts('fourth'),[['ОСР',1,1]]);
 assert.equal(counts('fifth'),undefined);assert.equal(counts('other'),undefined);
 assert.ok(!matchConsultations([...people,{id:'duplicate',childName:'Второй Условный',episode:'2035-12-14'}],rows,{now}).has('second'));
 const old=matchConsultations(people,rows,{now:Date.parse('2036-05-01T10:00:00Z')});
 assert.equal(old.size,0,'old courses cannot reappear just by name');
});
test('unanchored current tail is eligible without fabricating a date; old matching stays excluded',()=>{
 const now=Date.parse('2035-12-25T10:00:00Z');
 const rows=parseConsultationRows([header,['ЯНВАРЬ'],
  ['Условный Пациент','','10.01-20.01','ПХИ','1'],
  ['НОЯБРЬ'],['Условный Пациент','','10.11-20.11','ИК-2','1'],
  ['ДЕКАБРЬ'],['ЯНВАРЬ'],['Условный Пациент','','16.12-30.12','ИК-9','5']
 ],doctor,{retainUncertain:true});
 assert.equal(rows.at(-1).admission,null);
 const p={id:'synthetic',childName:'Условный Пациент',episode:'2035-12-15',registryDischarge:'2035-12-30'};
 const items=matchConsultations([p],rows,{now}).get(p.id).sessions[0].items;
 assert.deepEqual(items.map(i=>[i.label,i.done,i.planned]),[['ИК',5,9]]);
});
test('a clearly finished prior course is not shown as a new current course',()=>{
 const now=Date.parse('2035-12-25T10:00:00Z');
 const rows=parseConsultationRows([header,['НОЯБРЬ 2035'],
  ['Условный Пациент','','01.11.2035-10.11.2035','ИК-3','3'],
  ['ДЕКАБРЬ 2035']],doctor,{retainUncertain:true});
 assert.equal(matchConsultations([{id:'synthetic',childName:'Условный Пациент',episode:'2035-12-15'}],rows,{now}).size,0);
});
function gvizFixture(columns,rows){
 const labels=['ПАЦИЕНТ','АМБУЛАТОР','СТАЦИОНАР','УСЛУГА','СДЕЛАНО','ДОП.ИНФА'];
 return '/*O_o*/\ngoogle.visualization.Query.setResponse('+JSON.stringify({status:'ok',table:{cols:columns.map((id,i)=>({id,label:labels[i]})),rows:rows.map(row=>({c:row.map(v=>v==null?null:typeof v==='object'?v:{v})}))}})+');';
}
test('GViz reads typed headers and dates without losing zero or month anchors',()=>{
 const provider={name:'Елена Живило',dates:'B:D'};
 const cols=['A','B','C','D','F','G'];
 const body=gvizFixture(cols,[['НОЯБРЬ'],['Условный Пациент',{v:'Date(2026,10,17)',f:'17.11'},'26.11-17.12','ППИ',0],['ДЕКАБРЬ'],['Другой Пациент',null,'09.12-25.12','ППР-10',{v:3,f:'3,00'}],['Другой Пациент',null,'09.12-25.12','ПХИ',null]]);
 const rows=decodeConsultationGviz(body,provider);
 assert.deepEqual(rows.map(r=>[r.admission,r.label,r.planned,r.done]),[['2026-11-26','ППИ',1,0],['2026-12-09','ППР',10,3],['2026-12-09','ПХИ',1,null]]);
 assert.throws(()=>decodeConsultationGviz(body,{...provider,dates:'C:E'}),/RESPONSE_INVALID/);
 assert.throws(()=>decodeConsultationGviz('<html>Sign in</html>',provider),/RESPONSE_INVALID/);
});
test('Tatarinova GViz retains an explicit plan header, numeric cells and distinct family service',()=>{
 const provider={name:'Екатерина Татаринова',dates:'B:D'};
 const cols=['A','B','C','D','F','G'];
 const body=gvizFixture(cols,[['ДЕКАБРЬ 2026'],
  ['Условный Пациент',null,'09.12-25.12','ИК',4,'3*2'],
  ['Условный Пациент',null,'09.12-25.12','СЕМЕЙКА',1,'семейка 5'],
  ['Условный Пациент',null,'09.12-25.12','КПТ',3,{v:3,f:'3,00'}]
 ]).replace('ДОП.ИНФА','ДОП ИНФА/ПЛАН');
 assert.deepEqual(decodeConsultationGviz(body,provider).map(r=>[r.label,r.done,r.planned]),[['ИК',4,6],['Семейная консультация',1,5],['КПТ',3,3]]);
});
test('sheet ID alone enables the Greenwood-style read-only transport for all four tabs',async()=>{
 const requests=[];
 const source=createPsychologyConsultations({PSYCHOLOGY_CONSULTATIONS_SHEET_ID:'synthetic-sheet-id'},{request:async(url,options)=>{
  const u=new URL(url),sheet=u.searchParams.get('sheet'),cols=sheet==='ТАТАРИНОВА'||sheet==='ЖИВИЛО'?['A','B','C','D','F','G']:['A','C','D','E','G','H'];
  requests.push(sheet);
  assert.equal(u.origin,'https://docs.google.com');assert.match(u.pathname,/\/gviz\/tq$/);
  assert.equal(u.searchParams.get('headers'),'1');assert.equal(u.searchParams.get('tq'),'select '+cols.join(',')+' where A is not null');
  assert.equal(options.headers.Authorization,undefined);assert.equal(options.method,undefined);assert.equal(options.redirect,'error');
  return {ok:true,text:async()=>gvizFixture(cols,[['ДЕКАБРЬ 2026'],['Условный Пациент',null,'09.12-25.12','ИК-8',3]])};
 },logger:{warn(){}}});
 assert.equal(source.configured,true);await source.refresh();const snapshot=source.snapshot();
 assert.equal(snapshot.status,'ready');assert.equal(requests.length,4);assert.equal(snapshot.records.length,4);
 assert.equal(snapshot.records.find(r=>r.psychologist==='Екатерина Татаринова').planned,null);
 assert.equal(snapshot.records.find(r=>r.psychologist==='Полина Ахмерова').planned,8);
});
test('GViz permission or schema failure is isolated, no partial roster or OAuth fallback',async()=>{
 let time=0,failed=false,calls=0;
 const source=createPsychologyConsultations({PSYCHOLOGY_CONSULTATIONS_SHEET_ID:'synthetic-sheet-id'},{now:()=>time,request:async(url)=>{
  calls++;const u=new URL(url),sheet=u.searchParams.get('sheet'),cols=sheet==='ТАТАРИНОВА'||sheet==='ЖИВИЛО'?['A','B','C','D','F','G']:['A','C','D','E','G','H'];
  return {ok:!failed||sheet!=='ЖИВИЛО',text:async()=>gvizFixture(cols,[['ДЕКАБРЬ 2026'],['Условный Пациент',null,'09.12-25.12','ИК-8',3]])};
 },logger:{warn(){}}});
 await source.refresh();assert.equal(source.snapshot().status,'ready');
 time=25001;failed=true;await source.refresh();assert.deepEqual(source.snapshot(),{status:'unavailable',records:[]});assert.equal(calls,8);
 const bad=createPsychologyConsultations({PSYCHOLOGY_CONSULTATIONS_SHEET_ID:'synthetic-sheet-id',PSYCHOLOGY_CONSULTATIONS_SERVICE_ACCOUNT_B64:'invalid'},{request:async()=>{throw Error('must not fetch')},logger:{warn(){}}});
 await bad.refresh();assert.equal(bad.snapshot().status,'unavailable');
});
