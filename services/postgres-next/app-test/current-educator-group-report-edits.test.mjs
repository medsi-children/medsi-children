import test from 'node:test';
import assert from 'node:assert/strict';
import {createCurrentEducatorReportEditsStore} from '../app/current-educator-report-edits.mjs';
const childId='child_001',phones=['9000000001','9000000002'];
const input={childId,phone10:phones[0],phone10s:phones,kind:'morning',expectedText:'Old.',text:'New.'};
function fixture({foreign=false,stale=false}={}){
 const calls=[];
 const tx=async(strings,...args)=>{const q=strings.join('?').replace(/\s+/g,' ').trim();calls.push({q,args});
  if(q.startsWith('SELECT child_id FROM children'))return [[{child_id:childId}]];
  if(q.startsWith('SELECT publication_id FROM report_publication_head'))return [[{publication_id:'pub_001'}]];
  if(q.startsWith('SELECT child_id FROM parent_profiles'))return [[{child_id:foreign&&args[0]===phones[1]?'child_002':childId}]];
  if(q.startsWith('SELECT publication_id,revision'))return [[{child_id:childId,publication_id:'pub_001',revision:2,text:stale&&args[0]===phones[1]?'Changed.':'Old.'}]];
  if(q.startsWith('SELECT report_date'))return [[{report_date:'2026-11-30'}]];
  return [[]];};tx.upsert=tx;
 return {calls,store:createCurrentEducatorReportEditsStore({begin:async(options,fn)=>{assert.equal(options.isolation,'serializableReadWrite');return fn(tx)}})};
}
test('one shared edit updates current and history for both linked recipients',async()=>{const {calls,store}=fixture();assert.equal((await store.update(input)).ok,true);assert.equal(calls.filter(c=>c.q.startsWith('UPDATE parent_current_reports')).length,2);assert.equal(calls.filter(c=>c.q.startsWith('INSERT INTO parent_report_history')).length,2)});
test('shared edit validates every recipient before writing any report',async()=>{for(const opts of [{foreign:true},{stale:true}]){const {store,calls}=fixture(opts);await assert.rejects(store.update(input),/registered|changed/);assert.equal(calls.filter(c=>/^(UPDATE|INSERT)/.test(c.q)).length,0)}});
