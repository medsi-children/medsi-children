import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createNextLabRouter} from '../app/api-router.mjs';

// Synthetic HTTP contract: staff and preview sessions never acknowledge
// private parent notifications, even when they can open a read-only chat.
async function fixture() {
  const calls=[];
  const sessions={
    verifyWorker: async token=>({
      'parent-a':{role:'parent',phone10:'9000000001'},
      'parent-b':{role:'parent',phone10:'9000000002'},
      'educator':{role:'educator',phone10:''},
      'doctor':{role:'doctor',phone10:''},
      'administrator':{role:'administrator',phone10:''},
      'psychologist':{role:'psychologist',phone10:''},
      'preview':{role:'parent',phone10:'9000000001',preview:true}
    })[token]||null
  };
  const services={
    sessions,
    chatStore:{send:async(payload)=>{calls.push({op:'send',payload});return {status:'created',messageKey:'synthetic-message'}}},
    chatOperations:{markRead:async(role,phone)=>{calls.push({role,phone});return {ok:true}}},
    reportReader:{markRead:async()=>{calls.push({op:'report-read'});return {ok:true}}},
    reports:{submit:async payload=>{calls.push({op:'report',payload});return {ok:true}},preview:async()=>({ok:true})},dashboard:{readForEducator:async()=>({ok:true})},roster:{list:async options=>{calls.push({op:'roster-read',options});return {ok:true,children:[]}},update:async payload=>{calls.push({op:'roster-write',payload});return {ok:true}}},reportEdits:{update:async()=>({ok:true})},nameVariants:{list:async()=>({ok:true})},passkeys:{},
    reportHistoryReview:{list:async()=>({ok:true,items:[]}),assign:async payload=>{calls.push({op:'history-assign',payload});return {ok:true,assigned:true}}},
    parentRegistration:{},parentAccess:{},parentDeletion:{},push:{}
  };
  const app=express();
  app.use('/lab',createNextLabRouter(services));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  async function markRead(token,phone='9000000001') {
    const response=await fetch(base+'/lab/read-parent/'+phone,{
      method:'POST',headers:token?{'X-Medsi-Chat-Session':token}:{},
    });
    return {status:response.status,body:await response.json()};
  }
  const close=()=>new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
  return {calls,base,markRead,close};
}

test('only parent can acknowledge their own chat messages',async()=>{
  const f=await fixture();
  try{
    const res=await f.markRead('parent-a');
    assert.equal(res.status,200);
    assert.equal(res.body.ok,true);
    assert.deepEqual(f.calls,[{role:'parent',phone:'9000000001'}]);
  }finally{await f.close();}
});

test('staff, other parent, preview and anonymous users cannot mark parent messages read',async()=>{
  const f=await fixture();
  try {
    for(const token of ['educator','parent-b','preview','']) {
      const result=await f.markRead(token);
      assert.ok([401,403].includes(result.status),token+': '+result.status);
      assert.equal(result.body.ok,false);
    }
    assert.equal(f.calls.length,0);
  }finally{await f.close();}
});

test('preview and foreign parent cannot send messages or mark reports read',async()=>{
  const f=await fixture();
  async function attempt(token,path,body) {
    const response=await fetch(f.base+'/lab/'+path,{
      method:'POST',headers:{
        'content-type':'application/json','X-Medsi-Chat-Session':token
      },body:JSON.stringify(body)
    });
    return {status:response.status,body:await response.json()};
  }
  try {
    const msg={phone:'9000000001',side:'parent',type:'text',
      text:'synthetic-only',clientMessageId:'synthetic-0001'};
    for(const token of ['preview','parent-b']) {
      const result=await attempt(token,'messages',msg);
      assert.equal(result.status,403,token);
      assert.equal(result.body.ok,false);
    }
    const report=await attempt('preview','report-read',{kind:'morning',version:'synthetic-v1'});
    assert.equal(report.status,403);
    assert.equal(report.body.ok,false);
    assert.deepEqual(f.calls,[]);
  }finally{await f.close();}
});

test('only an educator can list or assign historical report blocks',async()=>{
  const f=await fixture();
  async function request(token,method,path,body){
    const response=await fetch(f.base+'/lab/'+path,{method,headers:{
      ...(token?{'X-Medsi-Chat-Session':token}:{}),...(body?{'content-type':'application/json'}:{})
    },...(body?{body:JSON.stringify(body)}:{})});
    return {status:response.status,body:await response.json()};
  }
  try{
    for(const token of ['', 'parent-a','preview']){
      assert.equal((await request(token,'GET','admin/reports/history-review')).status,401);
      assert.equal((await request(token,'POST','admin/reports/history-review/assign',{targetKey:'child:synthetic'})).status,401);
    }
    assert.equal((await request('educator','GET','admin/reports/history-review')).status,200);
    const assigned=await request('educator','POST','admin/reports/history-review/assign',{targetKey:'child:synthetic'});
    assert.equal(assigned.status,200);assert.equal(assigned.body.assigned,true);
    assert.equal(f.calls.filter(x=>x.op==='history-assign').length,1);
  }finally{await f.close();}
});

test('specialist API retains authorized therapy publication and denies hidden operations',async()=>{
 const f=await fixture();
 const req=async(token,path,body)=>{const r=await fetch(f.base+'/lab/'+path,{method:body?'POST':'GET',headers:{'X-Medsi-Chat-Session':token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()}};
 try{
  for(const role of ['doctor','psychologist']){
   assert.equal((await req(role,'admin/reports/dashboard')).status,role==='doctor'?200:403);
   for(const path of ['parent-delete','admin/roster/edit','admin/reports/edit','broadcast/send','parent-preview'])assert.equal((await req(role,path,{})).status,401,path);
   assert.equal((await req(role,'admin/name-variants')).status,401);
   for(const reportType of ['morning','evening','psychology'])assert.equal((await req(role,'report-submit',{reportType,text:'synthetic'})).status,role==='psychologist'&&reportType==='psychology'?200:403);
   assert.equal((await req(role,'admin/reports/raw',{kind:'evening',text:'synthetic'})).status,403);
   const sent=await req(role,'messages',{phone:'9000000001',side:'educator',senderRole:'educator',type:'text',text:'synthetic',clientMessageId:'synthetic-0001'});
   assert.equal(sent.status,403);
  }

  assert.equal((await req('psychologist','admin/reports/raw',{kind:'psychology',text:'synthetic'})).status,403);
  assert.equal((await req('parent-a','messages',{phone:'9000000001',side:'educator',senderRole:'doctor',text:'synthetic'})).status,403);
  assert.equal((await req('parent-a','messages',{phone:'9000000001',side:'parent',senderRole:'doctor',text:'synthetic'})).status,200);
  assert.equal(f.calls.at(-1).payload.senderRole,'parent');
 }finally{await f.close()}
});

test('administrator can edit all staff report types and roster but cannot acknowledge parent messages',async()=>{
 const f=await fixture();
 const req=async(path,body)=>fetch(f.base+'/lab/'+path,{method:body?'POST':'GET',headers:{'X-Medsi-Chat-Session':'administrator',...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 try{
  for(const kind of ['morning','evening','psychology']){
   assert.equal((await req('report-submit',{reportType:kind,text:'synthetic'})).status,200);
   assert.equal((await req('admin/reports/raw',{kind,text:'synthetic'})).status,200);
   assert.equal((await req('admin/reports/edit',{kind,text:'synthetic'})).status,200);
  }
  assert.equal((await req('admin/roster/edit',{})).status,200);
  assert.equal((await req('admin/name-variants')).status,200);
  assert.equal((await f.markRead('administrator')).status,401);
  const sent=await req('messages',{phone:'9000000001',side:'educator',senderRole:'doctor',text:'synthetic'});
  assert.equal(sent.status,200);assert.equal((await sent.json()).message.senderRole,'administrator');
 }finally{await f.close()}
});


test('manual room assignment reads and writes only for educators and administrators',async()=>{
 const f=await fixture();
 const payload={kind:'room',childId:'child_synthetic_123',roomNumber:'501',expectedRoomNumber:null};
 try{
  for(const [role,allowed] of [['educator',true],['administrator',true],['doctor',false],['psychologist',false],['parent-a',false],['preview',false],['',false]]){
   const headers={'X-Medsi-Chat-Session':role,'content-type':'application/json'};
   const read=await fetch(f.base+'/lab/admin/roster',{headers});
   const write=await fetch(f.base+'/lab/admin/roster/edit',{method:'POST',headers,body:JSON.stringify(payload)});
   assert.equal(read.status===200,allowed,role+' read');assert.equal(write.status===200,allowed,role+' write');
  }
  assert.deepEqual(f.calls.filter(x=>x.op==='roster-read').map(x=>x.options),[{includeWard:true},{includeWard:true}]);
  assert.deepEqual(f.calls.filter(x=>x.op==='roster-write').map(x=>x.payload),[payload,payload]);
 }finally{await f.close()}
});
