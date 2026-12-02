import test from 'node:test';
import assert from 'node:assert/strict';
import {createParentDirectory,validateParentDirectoryImport,sameDirectoryChild,syncArchivedRelationship,validateDirectoryEdit} from '../app/parent-directory.mjs';

function fixture(){
  const archive=new Map(),currentProfiles=new Set(['9000000001']);
  const sql={async begin(_options,callback){
    const tx=async(strings,...values)=>{
      const q=strings.join('?').replace(/\s+/g,' ').trim();
      if(q.startsWith('SELECT entry_id,phone10,parent_name')){
        const rows=[...archive.values()].sort((a,b)=>Number(b.created_at-a.created_at));
        return [rows];
      }
      if(q.startsWith('INSERT INTO parent_directory_archive')){
        if([...archive.values()].some(row=>row.phone10===values[1]))return [[]];
        const row={entry_id:values[0],phone10:values[1],parent_name:values[2],
          child_name:values[3],child_surname:values[4],source:values[5],
          registered_at:values[6],created_at:values[7]};
        archive.set(row.entry_id,row);
        return [[{entry_id:row.entry_id}]];
      }
      if(q.startsWith('UPDATE parent_directory_archive SET parent_name=')){
        const row=archive.get(values[1]);if(!row||row.parent_name!==values[2])return [[]];row.parent_name=values[0];return [[{entry_id:row.entry_id}]];
      }
      if(q.startsWith('DELETE FROM parent_directory_archive')){
        const had=archive.delete(values[0]);
        return [had?[{entry_id:values[0]}]:[]];
      }
      throw Error('Unexpected SQL: '+q);
    };
    return callback(tx);
  }};
  return {archive,currentProfiles,service:createParentDirectory({sql,now:()=>1720000000000})};
}
const importData=[{phone:'89000000001',parentName:'Тестовый взрослый',
  childName:'Тестовый ребёнок',childSurname:'Синтетический',sourceRow:2},
  {phone:'89000000002',parentName:'Другой взрослый',
  childName:'Второй ребёнок',childSurname:'',sourceRow:3}];
test('legacy import is independent, idempotent and shows contact fields only',async()=>{
  const {service,archive,currentProfiles}=fixture();
  const first=await service.importRows(importData);
  assert.equal(first.inserted,2);assert.equal(first.skipped,0);
  const second=await service.importRows(importData);
  assert.equal(second.inserted,0);assert.equal(second.skipped,2);
  assert.equal(archive.size,2);
  let result=await service.list();
  assert.equal(result.rows.length,2);
  assert.equal(result.rows.find(r=>r.phone==='79000000002').childSurname,'');
  assert.equal(result.rows.every(r=>!Object.hasOwn(r,'registeredAt')&&!Object.hasOwn(r,'source')),true);
  // Simulate discharge: the archive is not bound to the active parent profile.
  currentProfiles.delete('9000000001');
  assert.equal((await service.list()).rows.length,2);
  const entryId=result.rows[0].entryId;
  assert.equal((await service.remove(entryId)).deleted,true);
  assert.equal((await service.list()).rows.length,1);
  assert.equal(currentProfiles.size,0);
});
test('one normalized phone cannot create duplicates from differing rows or reused registration data',async()=>{
  const {service,archive}=fixture();
  const first=await service.importRows([importData[0]]);
  assert.equal(first.inserted,1);
  const second=await service.importRows([
    {...importData[0],phone:'+7 (900) 000-00-01',
      childName:'Другой ребёнок',sourceRow:105}
  ]);
  assert.equal(second.inserted,0);
  assert.equal(second.skipped,1);
  assert.equal(archive.size,1);
  assert.equal((await service.list()).rows[0].childName,'Тестовый ребёнок');
});
test('archive import rejects bad phones and missing required names',()=>{
  assert.throws(()=>validateParentDirectoryImport([]),/1 to 500/);
  assert.throws(()=>validateParentDirectoryImport([{...importData[0],phone:'123'}]),/phone/);
  assert.throws(()=>validateParentDirectoryImport([{...importData[0],parentName:''}]),/names/);
  assert.throws(()=>validateParentDirectoryImport(Array(501).fill(importData[0])),/500/);
});

test('parent surname is preserved from optional CSV column and administrator correction stays in archive',async()=>{
 const {service,archive}=fixture();await service.importRows([{...importData[0],parentName:'Анна',parentSurname:'Примерова'}]);
 let row=(await service.list()).rows[0];assert.equal(row.parentName,'Анна Примерова');
 assert.equal((await service.renameParent(row.entryId,{parentName:'Анна Образцова',expectedParentName:'Анна Примерова'})).updated,true);
 assert.equal((await service.renameParent(row.entryId,{parentName:'Анна Другая',expectedParentName:'Анна Примерова'})).updated,false);
 assert.equal((await service.list()).rows[0].parentName,'Анна Образцова');
 assert.equal(validateParentDirectoryImport([{...importData[0],parentName:'Анна Примерова',parentSurname:'Примерова'}])[0].parentName,'Анна Примерова');
 await assert.rejects(service.renameParent(row.entryId,{parentName:'Анна',expectedParentName:'Анна Образцова'}),/Invalid/);
 const stored=[...archive.values()][0];stored.source='registration';stored.child_name='Лиза Примерова';stored.child_surname='';
 row=(await service.list()).rows[0];assert.equal(row.childSurname,'Примерова');assert.equal(row.childName,'Лиза Примерова');
 stored.source='legacy_import';assert.equal((await service.list()).rows[0].childSurname,'');
});

test('historical relationship uses shared name inference while saved staff roles take priority',async()=>{
 const {service,archive}=fixture();
 await service.importRows([{...importData[0],parentName:'Элеонора Примерова'}, {...importData[1],parentName:'Павел Образцов'}]);
 let rows=(await service.list()).rows;
 assert.equal(rows.find(r=>r.phone==='79000000001').relationship,'Мама');
 assert.equal(rows.find(r=>r.phone==='79000000002').relationship,'Папа');
 const stored=[...archive.values()][0];stored.relationship='Бабушка';
 assert.equal((await service.list()).rows.find(r=>r.phone==='79000000001').relationship,'Бабушка');
});
test('archive role sync never transfers a relationship to another child or recreates a deleted contact',async()=>{
 const row={entry_id:'legacy_synthetic',phone10:'9000000001',child_name:'Лиза',child_surname:'Примерова',linked_profile_generation:''};
 const profile={phone10:'9000000001',child_name:'Лиза Примерова',parent_name:'Анна',profile_generation:'reg_synthetic'};
 assert.equal(sameDirectoryChild(row,profile),true);
 assert.equal(sameDirectoryChild(row,{...profile,child_name:'Лиза Другая'}),false);
 assert.equal(sameDirectoryChild({...row,child_surname:''},profile),false);
 assert.equal(sameDirectoryChild({...row,child_surname:'',parent_name:'Анна'},profile),true);
 assert.equal(sameDirectoryChild({...row,child_surname:'',parent_name:'Ирина'},profile),false);
 let existing=[row],writes=[];
 const tx=async(strings,...values)=>{if(strings[0].includes('SELECT'))return [existing];writes.push(values);return [[]];};
 assert.equal(await syncArchivedRelationship(tx,profile,'Бабушка'),true);
 assert.deepEqual(writes,[['Бабушка','reg_synthetic',row.entry_id]]);
 assert.equal(await syncArchivedRelationship(tx,{...profile,child_name:'Лиза Другая'},'Мама'),false);
 existing=[];assert.equal(await syncArchivedRelationship(tx,profile,'Мама'),false);
 assert.equal(writes.length,1);
});
test('contact edit validates full revision and phone normalization',()=>{
 const fields={parentName:'Анна Примерова',childName:'Лиза',childSurname:'Примерова',phone:'79000000001',relationship:'Бабушка'};
 const body={...fields,expected:fields,phone:'8 (900) 000-00-02'};
 assert.equal(validateDirectoryEdit(body).phone10,'9000000002');
 assert.throws(()=>validateDirectoryEdit({...body,phone:'123'}),/phone/);
 assert.throws(()=>validateDirectoryEdit({...body,expected:{}}),/revision/);
});
