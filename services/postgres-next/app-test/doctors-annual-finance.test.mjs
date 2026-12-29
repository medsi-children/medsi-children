import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import AdmZip from 'adm-zip';
import {aggregateAnnualPlans,latestAnnualAmount,scanAnnualFinance,createAnnualFinance,chooseAnnualSnapshot,createAnnualFinanceStore} from '../app/doctors-annual-finance.mjs';

const asOf='2026-12-29';
const row=(patient,admission,kind,totalKopecks,extra={})=>({patient,folder:'disk:/'+patient,admission,kind,totalKopecks,created:'2026-01-02T00:00:00Z',modified:'2026-02-01T00:00:00Z',...extra});
test('annual cohort deduplicates versions, separates repeat admissions and plan kinds, excludes other years and nulls',()=>{
  const results=aggregateAnnualPlans([
    row('Тестов Пациент','2026-01-01','plan',10000),
    row('Тестов Пациент','2026-01-01','plan',12000,{modified:'2026-02-02T00:00:00Z'}),
    row('Тестов Пациент','2026-01-01','plan',12000,{folder:'disk:/archive/Тестов Пациент',modified:'2026-02-02T00:00:00Z'}),
    row('Пациент Тестов','2026-01-01','final',9000),
    row('Тестов Пациент','2026-02-01','plan',30000),
    row('Тестов Пациент','2026-02-01','final',null),
    row('Синтетичен Другой','2026-03-01','final',0),
    row('Синтетичен Будущий','2026-12-31','plan',99999),
    row('Синтетичен Старый','2025-12-01','plan',99999),
  ],{asOf});
  assert.equal(results.episodes,3);
  assert.deepEqual(results.plan,{count:2,totalKopecks:42000,averageKopecks:21000});
  assert.deepEqual(results.final,{count:2,totalKopecks:9000,averageKopecks:4500});
  assert.equal(JSON.stringify(results).includes('Тестов'),false);
});
test('latest missing and conflicting versions stay unknown, not older totals or zero',()=>{
  const early=row('Тестов Пациент','2026-01-01','plan',10000);
  assert.equal(latestAnnualAmount([early,{...early,totalKopecks:null,modified:'2026-02-03T00:00:00Z'}]),null);
  assert.equal(latestAnnualAmount([early,{...early,totalKopecks:20000}]),null);
  assert.equal(latestAnnualAmount([early,{...early,totalKopecks:20000,modified:null}]),null);
  assert.equal(latestAnnualAmount([{...early,modified:'2026-03-01T00:00:00Z'},{...early,totalKopecks:20000,created:'2026-01-03T00:00:00Z'}]),20000,'creation time identifies the latest version before modification breaks ties');
  assert.equal(latestAnnualAmount([{...early,totalKopecks:0}]),0);
  assert.equal(aggregateAnnualPlans([row('Тестов Пациент','2026-01-01','plan',null)],{asOf}).plan.totalKopecks,null);
});
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const text=(ref,value)=>'<c r="'+ref+'" t="inlineStr"><is><t>'+value+'</t></is></c>';
function book(patient,dates,total){
  const zip=new AdmZip(),add=(p,v)=>zip.addFile(p,Buffer.from(v));
  add('xl/workbook.xml','<workbook xmlns="'+NS+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ДЕТСКИЙ СТАЦИОНАР" r:id="r1"/></sheets></workbook>');
  add('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>');
  add('xl/worksheets/sheet1.xml','<worksheet xmlns="'+NS+'"><sheetData><row r="1">'+text('B1','Ф.И.О. пациента, возраст')+text('C1',patient)+'</row><row r="2">'+text('B2','Дата, время')+text('C2',dates)+'</row><row r="5">'+text('B5','Программы и услуги')+text('F5','Итого')+'</row><row r="10">'+text('B10','Итого к оплате')+(total===null?'':'<c r="F10"><v>'+total+'</v></c>')+'</row></sheetData><mergeCells><mergeCell ref="B10:E10"/></mergeCells></worksheet>');
  return zip.toBuffer();
}
test('real XLSX extraction traverses archived and repeated appointment directories without reading Word records',async()=>{
  const root='disk:/synthetic',map=new Map(),bytes=new Map(),downloads=[];
  const mkdir=(parent,name)=>{
    const path=parent+'/'+name;
    map.get(parent).push({name,path,type:'dir'});map.set(path,[]);return path;
  };
  map.set(root,[]);
  const add=(parent,name,b,modified='2026-02-01T00:00:00Z')=>{
    const path=parent+'/'+name,item={name,path,type:'file',sha256:createHash('sha256').update(b).digest('hex'),created:'2026-01-02T00:00:00Z',modified};
    map.get(parent).push(item);bytes.set(path,{item,b});
  };
  const kid=mkdir(root,'Тестов Пациент'),jan=mkdir(kid,'Госпитализация январь 2026'),old=mkdir(jan,'старые'),feb=mkdir(kid,'Госпитализация февраль 2026');
  add(old,'План.xlsx',book('Тестов Пациент','01.01.2026 — 15.01.2026',100));
  add(jan,'План.xlsx',book('Тестов Пациент','01.01.2026 — 15.01.2026',120),'2026-02-02T00:00:00Z');
  add(jan,'Итоговый план.xlsx',book('Тестов Пациент','01.01.2026 — 15.01.2026',110));
  add(feb,'План.xlsx',book('Тестов Пациент','01.02.2026 — 15.02.2026',200));
  add(feb,'Первичный осмотр.docx',Buffer.from('must not download'));
  const archive=mkdir(root,'Архив'),another=mkdir(archive,'Примеров Другой');
  add(another,'Итоговый план.xlsx',book('Примеров Другой','01.03.2026 — 15.03.2026',190));
  add(another,'План 2025.xlsx',book('Примеров Другой','01.03.2025 — 15.03.2025',999));
  const source={list:async p=>map.get(p),download:async p=>{downloads.push(p);return bytes.get(p).b;},stat:async p=>bytes.get(p).item};
  const result=await scanAnnualFinance({source,root,asOf});
  assert.equal(result.status,'ready');
  assert.equal(result.episodes,3);
  assert.deepEqual(result.plan,{count:2,totalKopecks:32000,averageKopecks:16000});
  assert.deepEqual(result.final,{count:2,totalKopecks:30000,averageKopecks:15000});
  assert.equal(downloads.some(p=>p.endsWith('.docx')),false);
  const service=createAnnualFinance({env:{DOCTORS_DISK_ROOT:root},disk:source,nameVariants:{list:async()=>({items:[]})},now:()=>Date.parse(asOf+'T12:00:00Z')});
  assert.equal(service.summary().status,'loading');
  for(let i=0;i<50&&service.summary().status==='loading';i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(service.summary().final.totalKopecks,30000);
});

test('durable annual snapshot keeps complete coverage on partial scan and accepts a verified downward correction',async()=>{
  const ready={year:2026,asOf,status:'ready',episodes:2,reviewFiles:0,ambiguous:0,plan:{count:2,totalKopecks:300,averageKopecks:150},final:{count:1,totalKopecks:100,averageKopecks:100}};
  const partial={...ready,status:'partial',episodes:1,reviewFiles:1,plan:{count:1,totalKopecks:100,averageKopecks:100}};
  assert.deepEqual(chooseAnnualSnapshot(ready,partial),{...ready,stale:true,reviewFiles:1});
  const empty={...ready,episodes:0,plan:{count:0,totalKopecks:null,averageKopecks:null},final:{count:0,totalKopecks:null,averageKopecks:null}};
  assert.deepEqual(chooseAnnualSnapshot(ready,empty),{...ready,stale:true},'an unexpectedly empty folder cannot erase a verified nonempty history');
  const corrected={...ready,plan:{count:2,totalKopecks:200,averageKopecks:100}};
  assert.deepEqual(chooseAnnualSnapshot(ready,corrected),corrected);
  const rows=new Map();
  const sql=async(q,...args)=>{
    const query=q.join('?');
    if(/SELECT (?:observed_at,)?payload FROM/u.test(query))return [[...(rows.has(args[0])?[rows.get(args[0])]:[])]];
    if(/INSERT INTO doctor_annual_finance/u.test(query)){rows.set(args[0],{observed_at:args[1],payload:args[2]});return [[]];}
    return [[]];
  };
  sql.begin=async(_opts,fn)=>fn(sql);
  const env={DOCTORS_DISK_ROOT:'disk:/synthetic',DOCTORS_DISK_TOKEN:'synthetic-only',NEXT_SESSION_SECRET:'synthetic-secret'};
  let store=createAnnualFinanceStore({sql,env});
  assert.equal(await store.load(),null);
  await store.save(ready,1);
  assert.ok([...rows.values()].every(row=>!row.payload.includes('totalKopecks')));
  store=createAnnualFinanceStore({sql,env});
  assert.deepEqual(await store.load(),ready,'survives service restart');
  const service=createAnnualFinance({env,disk:{list:async()=>{throw Error('offline');}},persistence:store,now:()=>Date.parse(asOf+'T12:00:00Z')});
  assert.equal(service.summary().status,'loading');
  for(let i=0;i<50&&(service.summary().status==='loading'||service.summary().refreshing);i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(service.summary().plan.totalKopecks,300);
  assert.equal(service.summary().stale,true);

  assert.equal((await store.save(partial,2)).plan.totalKopecks,300);
  assert.equal((await store.load()).stale,true);
  assert.deepEqual(await store.save(corrected,3),corrected);
  assert.equal(await createAnnualFinanceStore({sql,env:{...env,DOCTORS_DISK_TOKEN:'other'}}).load(),null,'different Disk credentials cannot access snapshot');
  const row=rows.values().next().value;
  row.payload=Buffer.from('tampered').toString('base64');
  assert.equal(await store.load(),null);
});
