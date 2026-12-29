import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createPostgresSql} from '../src/connection.mjs';
import {createDoctorsHistory} from '../app/doctors-history.mjs';
import {archiveFinalServices,archiveNeedsLatestPlan,archivePlanObservations,enrichArchivedClinical,matchArchivedConsultations} from '../app/doctors-archive-clinical.mjs';

const cell=(text,colSpan=1)=>({text:String(text??''),rowSpan:1,colSpan});
const date='2032-01-01',end='2032-01-14';
const card={id:'a'.repeat(43),childName:'Тестовый Пациент',admission:date,discharge:end};
function plan(type,rows,{headers=['Программы и услуги','Цена','Количество','Итого'],id='d'.repeat(43)}={}){
 return {id,type,date,blocks:[{kind:'table',title:'ДЕТСКИЙ СТАЦИОНАР',rows:[headers.map(t=>cell(t)),...rows.map(r=>r.map(t=>cell(t)))]}]};
}
const services=[['ЭЭГ','1200','1','1200'],['Осмотр невролога','1800','1','1800'],['КПТ-ИК','1000','4','4000']];
const sheet=(...documents)=>({view:{status:'ready',types:[]},documents});
test('only final positive quantities or explicit actual counts verify completion; prices and preliminary plans do not',()=>{
 const preliminary=enrichArchivedClinical(card,sheet(plan('plan',services)));
 assert.equal(preliminary.eegPlanned,true);assert.equal(preliminary.neuroPlanned,true);
 assert.equal(preliminary.eegCompleted,undefined);assert.equal(preliminary.neuroCompleted,undefined);
 assert.equal(preliminary.psychologySessions[0].items[0].planned,4);
 assert.equal(preliminary.psychologySessions[0].items[0].done,null);
 const final=enrichArchivedClinical(card,sheet(plan('final',services)));
 assert.equal(final.eegCompleted,true);assert.equal(final.neuroCompleted,true);
 assert.deepEqual(final.psychologySessions[0].items[0],{label:'КПТ-ИК',planned:4,done:4,remaining:0,needsReview:false});
 const original=plan('plan',[['КПТ-ИК','1000','8','8000']]);
 const reconciled=enrichArchivedClinical(card,sheet(original,plan('final',services)));
 assert.deepEqual(reconciled.psychologySessions[0].items[0],{label:'КПТ-ИК',planned:8,done:4,remaining:4,needsReview:false});
 const priceOnly=enrichArchivedClinical(card,sheet(plan('final',[['ЭЭГ','1200','1','0'],['Осмотр невролога','1800','','1800']])));
 assert.equal(priceOnly.eegCompleted,undefined);assert.equal(priceOnly.neuroCompleted,undefined);
 assert.equal(priceOnly.neuroPlanned,true);
 const actual=enrichArchivedClinical(card,sheet(plan('plan',[['ЭЭГ','0','0','1','0']],{headers:['Программы и услуги','Цена','Количество','Сделано','Итого']})));
 assert.equal(actual.eegCompleted,true);
 assert.equal(enrichArchivedClinical({...card,eegCompleted:false},sheet(plan('final',services))).eegCompleted,false,'manual negative mark remains intact');
 assert.equal(enrichArchivedClinical(final,sheet(plan('final',[['ЭЭГ','1200','0','0']]))).eegCompleted,false,'explicit zero revokes only inferred mark');
 assert.equal(enrichArchivedClinical(final,sheet(plan('final',[['ЭЭГ','1200','','']]))).eegCompleted,true,'unknown refresh retains prior evidence');
 assert.equal(enrichArchivedClinical({...card,neuroCompleted:true},sheet(plan('final',[['Осмотр невролога','0','0','0']]))).neuroCompleted,true);
});
test('old stay, conflicting final copies, merged columns, missing cached quantities and unrelated services are not misattributed',()=>{
 const old={...plan('final',services),date:'2031-01-01'};
 assert.equal(enrichArchivedClinical(card,sheet(old)).eegCompleted,undefined);
 const conflict=plan('final',[['ЭЭГ','1200','0','0'],['Осмотр невролога','1800','1','1800']],{id:'e'.repeat(43)});
 const result=enrichArchivedClinical(card,sheet(plan('final',services),conflict));
 assert.equal(result.eegCompleted,undefined);assert.equal(result.neuroCompleted,true);
 const malformed=plan('final',[['ЭЭГ','1200','=SUM(1)','1200'],['Консультация психиатра','1800','2','3600']]);
 assert.equal(enrichArchivedClinical(card,sheet(malformed)).eegCompleted,undefined);
 assert.equal(enrichArchivedClinical(card,sheet(malformed)).psychologySessions,undefined);
 const merged={type:'final',date,blocks:[{kind:'table',title:'ДЕТСКИЙ СТАЦИОНАР',rows:[
 [cell('Программы и услуги',2),cell('Цена'),cell('Количество'),cell('Итого')],
 [cell('ЭЭГ',2),cell('1200'),cell('1'),cell('1200')]
 ]}]};
 assert.equal(archivePlanObservations(merged).get('eeg').done,1);
 const unrelated={...plan('final',services).blocks[0],title:'Чужой лист'};
 const combined=plan('final',[['ЭЭГ','1200','1','1200']]);
 combined.blocks.push(unrelated);
 assert.equal(enrichArchivedClinical(card,sheet(combined)).neuroCompleted,undefined,'never use another visible sheet');
 const alternate={...combined,blocks:[{...unrelated,title:'План',rows:[
 [cell('Ф.И.О. пациента'),cell(card.childName)],
 [cell('Дата, время'),cell('01.01.2032 – 14.01.2032')],
 ...unrelated.rows]}]};
 assert.equal(enrichArchivedClinical(card,sheet(alternate)).neuroCompleted,true);
 assert.equal(enrichArchivedClinical({...card,childName:'Другой Пациент'},sheet(alternate)).neuroCompleted,undefined);
});
test('psychologist worksheet exact course is used without recent-cohort guessing; known actual count is preserved',()=>{
 const record={parts:['тестовый','пациент'],admission:date,discharge:end,psychologist:'Психолог Тестовый',key:'кпт-ик',label:'КПТ-ИК',done:2,planned:4};
 const matches=matchArchivedConsultations([card],[record,{...record,admission:'2032-02-01',done:9}]);
 assert.equal(matches.get(card.id).sessions[0].items[0].done,2);
 const result=enrichArchivedClinical(card,sheet(plan('final',services)),matches.get(card.id));
 assert.equal(result.psychologySessions.length,1);
 assert.equal(result.psychologySessions[0].items[0].done,2,'do not replace actual worksheet evidence with billed counts');
 const unknownPlan=matchArchivedConsultations([card],[{...record,planned:null}]);
 const noDuplicate=enrichArchivedClinical(card,sheet(plan('final',services)),unknownPlan.get(card.id));
 assert.equal(noDuplicate.psychologySessions.length,1);
 assert.equal(noDuplicate.psychologySessions[0].items[0].done,2);
 assert.equal(noDuplicate.psychologySessions[0].items[0].planned,null);
 assert.equal(matchArchivedConsultations([card],[record],[{...card,id:'b'.repeat(43),episode:date}]).size,0);
 assert.equal(matchArchivedConsultations([{...card,admission:null}],[record]).size,0);
});
test('PostgreSQL archive repairs verified snapshots only, leaves active data and manual marks unchanged',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());const sql=createPostgresSql(pool);
 const id=randomUUID().replaceAll('-','')+'synthetic00',activeId=randomUUID().replaceAll('-','')+'synthetic00';
 let at=Date.parse('2032-01-15T12:00:00Z'),version='one';
 const departed={...card,id,registry:true,episode:date,eegCompleted:false};
 const active={...departed,id:activeId,childName:'Другой Тестовый'};
 let current=[departed,active];
 const source={current:async()=>current},roster={list:async()=>current};
 const snapshot={status:'ready',records:[{parts:['тестовый','пациент'],admission:date,discharge:end,psychologist:'Психолог Тестовый',key:'кпт-ик',label:'КПТ-ИК',done:3,planned:4}]};
 const consultations={configured:true,snapshot:()=>snapshot};
 let history,loads=0;
 const documents={enabled:true,snapshotVerified:async p=>({...sheet(plan('final',services)),syncedAt:at}),historicalNameMatches:async patients=>c=>patients.some(p=>p.childName===c.childName),
  async *historicalFolders(){
    yield {matches:p=>p.childName===departed.childName,async load(){
      loads++;
      // Simulate clinical repair committing while a historic Disk request is in flight.
      await history.repairArchiveClinical();
      return {patient:departed,admission:date,discharge:end,docs:sheet(plan('final',services))};
    }};
  }
 };
 const env={NEXT_SESSION_SECRET:'synthetic-'+randomUUID(),DOCTORS_GREENWOOD_SHEET_ID:'synthetic-'+randomUUID()};
 history=createDoctorsHistory({sql,env,roster,source,documents,consultations,now:()=>at,rosterVersion:()=>version});
 await history.capture();await history.backfill();current=[active];at+=120000;version='two';await history.capture();at+=120000;version='three';await history.capture();
 assert.equal((await history.archive({clinical:true})).length,1);
 assert.equal(await history.backfill(),false,'concurrent clinical enrichment causes historic CAS miss rather than overwriting');
 assert.equal(loads,1);
 const [stored]=await history.archive({clinical:true});
 assert.equal(stored.id,id);assert.equal(stored.eegCompleted,false);assert.equal(stored.neuroCompleted,true);
 assert.deepEqual(stored.archiveFinalServices,{available:true,present:true,eeg:true,neuro:true,round:false});
 assert.equal((await history.archive({clinical:false}))[0].archiveFinalServices,undefined);
 assert.equal(stored.psychologySessions[0].items[0].done,3);
 assert.equal((await history.archive({clinical:false}))[0].psychologySessions,undefined);
 assert.equal(active.neuroCompleted,undefined,'never mutate the actual live roster');
 assert.ok(await history.document(id,'d'.repeat(43)));
 at+=15*60*1000;
 assert.equal(await history.backfill(),true,'bounded retry uses current enriched card');
 assert.equal(loads,2);
 assert.equal((await history.archive({clinical:true}))[0].psychologySessions[0].items[0].done,3);
});

test('archive binary neurology and professor derive solely from positive verified final Total, not quantity/price',()=>{
 const final=plan('final',[['ЭЭГ','1200','1200'],['Осмотр невролога','1800','0'],['Обход профессора','3000','3000']],{headers:['Программы и услуги','Цена','Итого']});
 const result=archiveFinalServices(card,sheet(final));
 assert.deepEqual(result,{available:true,present:true,eeg:true,neuro:false,round:true});
 const preliminary=plan('plan',services);
 assert.deepEqual(archiveFinalServices(card,sheet(preliminary)),{available:true,present:true,source:'plan',plannedServices:{eeg:true,neuro:true,round:false},eeg:null,neuro:null,round:null});
 const priceOnly=plan('final',[['ЭЭГ','1200','0'],['Осмотр невролога','1800','']],{headers:['Программы и услуги','Цена','Итого']});
 assert.deepEqual(archiveFinalServices(card,sheet(priceOnly)),{available:true,present:true,eeg:false,neuro:false,round:false});
 const merged={type:'final',date,blocks:[{kind:'table',title:'ДЕТСКИЙ СТАЦИОНАР',rows:[
 [cell('Программы и услуги'),cell('Цена'),cell('Итого',2)],
 [cell('Осмотр невролога'),cell('1800'),cell(''),cell('1800')]
 ]}]};
 assert.equal(archiveFinalServices(card,sheet(merged)).neuro,true,'positive cached Total under merged heading is an approved service');
 const outside={...merged,blocks:[{...merged.blocks[0],rows:[
 [cell('Программы и услуги'),cell('Цена'),cell('Итого',2),cell('Цена другая')],
 [cell('Осмотр невролога'),cell('1800'),cell(''),cell(''),cell('1800')]
 ]}]};
 assert.equal(archiveFinalServices(card,sheet(outside)).neuro,false,'never substitute a numeric price outside the Total heading span');
 const original={type:'round',date:'2032-01-03',blocks:[]};
 assert.equal(archiveFinalServices(card,sheet(original)).round,true,'actual result is independently verified');
 assert.equal(archiveFinalServices({...card,eegCompleted:true},sheet(preliminary)).eeg,true,'retain genuine manual evidence if final unavailable');
 assert.equal(archiveFinalServices({...card,eegCompleted:true,archiveClinicalEvidence:{eeg:'archive-plan'}},sheet(preliminary)).eeg,null,'preliminary inference not independent manual evidence');
 const other={...final,date:'2031-01-01'};
 assert.equal(archiveFinalServices(card,sheet(other)).available,false);
});

test('archive fallback uses only selected latest ordinary plan, no completion without explicit actual, and final always wins',()=>{
 const old=plan('plan',[['ЭЭГ','1200','1','1200'],['КПТ-ИК','1000','8','8000']],{id:'o'.repeat(43)});
 const latest=plan('plan',[['Осмотр невролога','1800','1','1800'],['Обход профессора','3000','1','3000'],['КПТ-ИК','1000','3','3000']],{id:'n'.repeat(43)});
 const ambiguous=sheet(old,latest);
 assert.equal(archiveNeedsLatestPlan(card,ambiguous),true);
 assert.equal(archiveNeedsLatestPlan(card,{...ambiguous,latestPlanIds:[]}),true);
 assert.equal(archiveNeedsLatestPlan(card,{...ambiguous,latestPlanIds:null}),true);
 assert.equal(archiveNeedsLatestPlan(card,{...ambiguous,latestPlanIds:['missing']}),true);
 assert.equal(archiveFinalServices(card,ambiguous).available,false,'never guess newest from opaque IDs');
 const selected={...ambiguous,latestPlanIds:[latest.id]};
 const result=enrichArchivedClinical(card,selected);
 assert.equal(archiveNeedsLatestPlan(card,selected),false);
 assert.deepEqual(result.archiveFinalServices.plannedServices,{eeg:false,neuro:true,round:true});
 assert.equal(result.archiveFinalServices.neuro,null);
 assert.equal(result.archiveFinalServices.round,null);
 assert.equal(result.psychologySessions[0].items[0].planned,3);
 assert.equal(result.psychologySessions[0].items[0].done,null);
 const final=plan('final',[['ЭЭГ','1200','1','1200']],{id:'f'.repeat(43)});
 const approved=archiveFinalServices(card,{...selected,documents:[old,latest,final]});
 assert.equal(approved.source,undefined);assert.equal(approved.eeg,true);assert.equal(approved.neuro,false);assert.equal(approved.round,false);
 const unavailable={...selected,view:{status:'ready',types:[{type:'final',status:'unavailable'}]}};
 assert.equal(archiveFinalServices(card,unavailable).available,false);
 const another={...latest,date:'2031-01-01'};
 assert.equal(archiveFinalServices(card,{...sheet(another),latestPlanIds:[another.id]}).available,false);
 const explicit=plan('plan',[['ЭЭГ','0','0','1','0']],{headers:['Программы и услуги','Цена','Количество','Сделано','Итого']});
 assert.equal(archiveFinalServices(card,sheet(explicit)).eeg,true,'separate explicit actual result is not a planned assignment');
});

test('PostgreSQL v3 repair retains a saved final and resolves only an ambiguous legacy ordinary plan by verified selection',{
 skip:!process.env.MEDSI_DOCTORS_TEST_PG_PORT
},async t=>{
 const pool=new pg.Pool({host:'127.0.0.1',port:Number(process.env.MEDSI_DOCTORS_TEST_PG_PORT),database:process.env.PGDATABASE||'postgres',max:2});
 t.after(()=>pool.end());const sql=createPostgresSql(pool);
 const first={...card,id:randomUUID().replaceAll('-','')+'synthetic00',registry:true,episode:date,childName:'Тестовый Первый'};
 const second={...card,id:randomUUID().replaceAll('-','')+'synthetic00',registry:true,episode:date,childName:'Тестовый Второй'};
 const final=plan('final',[['ЭЭГ','1200','1','1200']],{id:'f'.repeat(43)});
 const old=plan('plan',[['ЭЭГ','1200','1','1200']],{id:'o'.repeat(43)});
 const latest=plan('plan',[['Осмотр невролога','1800','1','1800'],['Обход профессора','3000','1','3000']],{id:'n'.repeat(43)});
 const snapshot=(documents,selected)=>({view:{status:'ready',types:['plan','final'].map(type=>({type,status:documents.some(d=>d.type===type)?'available':'missing',documents:documents.filter(d=>d.type===type).map(d=>({id:d.id}))}))},documents,...(selected?{latestPlanIds:selected}:{})});
 let at=Date.parse('2032-01-15T12:00:00Z'),version='one',current=[first,second],missingFinal=false,loads=0;
 const source={current:async()=>current},roster={list:async()=>current};
 const documents={enabled:true,snapshotVerified:async p=>({...p.id===first.id?snapshot(missingFinal?[latest]:[final,latest],[latest.id]):snapshot([old,latest]),syncedAt:at}),
  historicalNameMatches:async patients=>c=>patients.some(p=>p.childName===c.childName),
  async *historicalFolders(){
    yield {matches:p=>p.childName===second.childName,async load(){
      loads++;
      return {patient:second,admission:date,discharge:end,docs:snapshot([old,latest],[latest.id]),preliminaryTotalKopecks:480000};
    }};
  }
 };
 const env={NEXT_SESSION_SECRET:'synthetic-'+randomUUID(),DOCTORS_GREENWOOD_SHEET_ID:'synthetic-'+randomUUID()};
 const history=createDoctorsHistory({sql,env,roster,source,documents,now:()=>at,rosterVersion:()=>version});
 await history.capture();await history.backfill();
 missingFinal=true;at+=120000;version='two';await history.capture();
 current=[];at+=120000;version='three';await history.capture();at+=120000;version='four';await history.capture();
 await history.repairArchiveClinical();
 const before=new Map((await history.archive({clinical:true})).map(c=>[c.id,c]));
 assert.equal(before.get(first.id).archiveFinalServices.eeg,true,'saved approved final survives a later ordinary-only snapshot');
 assert.equal(before.get(first.id).archiveFinalServices.source,undefined);
 assert.equal(before.get(second.id).archiveFinalServices.available,false,'legacy conflict is not guessed');
 await history.backfill();
 assert.equal(loads,1);
 const after=new Map((await history.archive({clinical:true})).map(c=>[c.id,c]));
 assert.equal(after.get(second.id).archiveFinalServices.source,'plan');
 assert.equal(after.get(second.id).archiveFinalServices.plannedServices.neuro,true);
 assert.equal(after.get(second.id).archiveFinalServices.neuro,null);
 await sql`UPDATE doctor_patient_history SET clinical_summary_version=2 WHERE patient_id=${second.id}`;
 await history.repairArchiveClinical();
 const [[row]]=await sql`SELECT clinical_summary_version FROM doctor_patient_history WHERE patient_id=${second.id}`;
 assert.equal(row.clinical_summary_version,3);
 assert.ok(await history.document(first.id,final.id));
 const inv=await history.inventory(second.id),ordinary=inv.types.find(t=>t.type==='plan');
 assert.equal(ordinary.documents[0].id,latest.id,'latest plan document appears first');
});
