import test from 'node:test';
import assert from 'node:assert/strict';
import {assembleCurrentEducatorRoster,createCurrentEducatorRosterStore} from '../app/current-educator-roster.mjs';
const childId='child_synthetic_001';
const child={child_id:childId,registered_first_name:'Тестовый',surname:'Ребёнок'};
const profiles=[{child_id:childId,phone10:'9000000001',parent_name:'Условный родитель'}];
test('manual room starts blank, remains per child and does not appear outside authorized roster',()=>{
 for(const value of [undefined,null,'501','510','511','503/504',501]){
  const children=[{...child,educator_room_number:value}];
  const row=assembleCurrentEducatorRoster({children,profiles,includeWard:true}).children[0];
  assert.equal(row.roomNumber,['501','510'].includes(value)?value:null);
  assert.equal(Object.hasOwn(assembleCurrentEducatorRoster({children,profiles}).children[0],'roomNumber'),false);
 }
});
test('manual selection, move and clear use the same locked stable child and reject stale/invalid writes',async()=>{
 let record={educator_room_number:null},parents=[{phone10:'9000000001'}],writes=[];
 const sql={begin:async(_,cb)=>cb(async(strings,...values)=>{
  const q=strings.join('?').replace(/\s+/g,' ');
  if(q.startsWith('SELECT educator_room_number FROM children'))return [[record]];
  if(q.startsWith('SELECT phone10 FROM parent_profiles'))return [parents];
  if(q.startsWith('UPDATE children SET educator_room_number=')){assert.equal(values[1],childId);record.educator_room_number=values[0];writes.push(values[0]);return [[]];}
  throw Error('Unexpected SQL '+q);
 })};
 const store=createCurrentEducatorRosterStore(sql);
 const set=(roomNumber,expectedRoomNumber)=>store.update({kind:'room',childId,roomNumber,expectedRoomNumber});
 assert.deepEqual(await set('501',null),{ok:true,childId,roomNumber:'501'});
 await assert.rejects(()=>set('502',null),/Roster changed/);
 assert.equal((await set('510','501')).roomNumber,'510');
 assert.equal((await set(null,'510')).roomNumber,null);
 for(const value of ['500','511','???',501,undefined,'506.0',''])await assert.rejects(()=>set(value,null),/Invalid room/);
 parents=[];await assert.rejects(()=>set('501',null),/Roster changed/);parents=[{phone10:'9000000001'}];
 record=undefined;await assert.rejects(()=>set('501',null),/Roster changed/);
 assert.deepEqual(writes,['501','510',null]);
});
