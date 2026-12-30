import test from 'node:test';
import assert from 'node:assert/strict';
import {assignEducatorRooms} from '../app/educator-room-assignment.mjs';
const child=(id,first,surname)=>({child_id:id,registered_first_name:first,surname});
const patient=(id,name,registered)=>({id,childName:name,registryName:registered,registry:true});
const read=()=> '507';
test('exact normalized first name and surname; tolerate order, case and ё, but no guesses',()=>{
 const children=[child('a',' Алёна ','Тестова'),child('b','Лёша','Т.'),child('c','Иван','Несовпадов')];
 const patients=[patient('p','ТЕСТОВА   АЛЕНА Ивановна'),patient('q','Тестов Леша'),patient('r','Иван Нессовпадов')];
 assert.deepEqual([...assignEducatorRooms(children,patients,new Set(['p','q','r']),read)],[['a','507']]);
});
test('namesakes, conflicting aliases and hidden matches are not assigned wards',()=>{
 const children=[child('a','Алёна','Тестова'),child('b','Павел','Примеров')];
 const pats=[patient('p','Тестова Алёна','Павел Примеров')];
 assert.equal(assignEducatorRooms(children,pats,new Set(['p']),read).size,0);
 assert.equal(assignEducatorRooms([...children,child('c','Алёна','Тестова')],[patient('p','Тестова Алёна')],new Set(['p']),read).size,0);
 assert.equal(assignEducatorRooms(children,[patient('p','Тестова Алёна'),patient('q','Алёна Тестова')],new Set(['p']),read).size,0);
 assert.equal(assignEducatorRooms(children,[patient('p','Тестова Алёна')],new Set(),read).size,0);
 assert.equal(assignEducatorRooms(children,[patient('p','Тестова Алёна')],new Set(['p']),()=>null).size,0);
});
