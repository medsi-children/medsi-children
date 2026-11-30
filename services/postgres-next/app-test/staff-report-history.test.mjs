import test from 'node:test';
import assert from 'node:assert/strict';
import {createCurrentEducatorDashboardStore} from '../app/current-educator-dashboard.mjs';
test('staff child snapshots are read-only and scoped to the currently linked child and parent',async()=>{
 const calls=[];const sql={async begin(opts,fn){assert.equal(opts.isolation,'snapshotReadOnly');return fn(async(strings,...args)=>{const q=strings.join('?');calls.push({q,args});if(q.includes('JOIN children'))return [args[0]==='9000000001'&&args[1]==='child_a'?[{child_id:'child_a'}]:[]];if(q.includes('FROM parent_report_history')){assert.deepEqual(args,['9000000001','child_a']);assert.match(q,/kind IN \('morning','evening'\)/);return [[{kind:'morning',report_date:'2026-11-29',text:'Синтетический отчёт.',captured_at:100n}]]}throw Error('Unexpected query')})}};
 const store=createCurrentEducatorDashboardStore(sql);
 assert.deepEqual(await store.childHistory('child_b','9000000001'),{ok:false,code:'NOT_FOUND'});assert.equal(calls.length,1);
 const result=await store.childHistory('child_a','9000000001');assert.equal(result.reports.length,1);assert.equal(result.reports[0].reportDate,'2026-11-29');assert.equal(result.reports[0].kind,'morning');assert.match(result.reports[0].text,/Синтетический отчёт/);
 await assert.rejects(store.childHistory('child_a','bad'),/Invalid/);
});
test('shared therapy history uses latest source per day and legacy snapshots only on missing dates',async()=>{
 const sql={async begin(opts,fn){assert.equal(opts.isolation,'snapshotReadOnly');return fn(async(strings)=>{const q=strings.join('?');if(q.includes('report_publication_head'))return [[{publication_id:'pub',report_date:'2026-11-29',normalized_text:'Тема: Учебная.',raw_text:'Учебный источник.',submitted_at:123n}]];if(q.includes('FROM raw_reports WHERE')){assert.match(q,/DISTINCT ON \(report_date\)/);assert.match(q,/revision DESC/);return [[{report_date:'2026-11-29',text:'Тема: Учебная.',captured_at:123n}]]}if(q.includes('NOT EXISTS'))return [[{report_date:'2026-11-27',text:'Старый учебный отчёт.',captured_at:100n}]];throw Error('Unexpected query')})}};
 const store=createCurrentEducatorDashboardStore(sql),current=await store.therapyCurrent(),history=await store.therapyHistory();
 assert.equal(current.report.publicationId,'pub');assert.deepEqual(history.reports.map(r=>[r.reportDate,r.kind]),[['2026-11-29','psychology'],['2026-11-27','psychology']]);
});
