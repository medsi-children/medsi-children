import test from 'node:test';
import assert from 'node:assert/strict';
import {createNextStandApp,readLegacyAuthConfig,startIsolatedStand,checkNextTestSchema,shouldDispatchPush,pushReadiness} from '../app/stand-server.mjs';
import {createECDH} from 'node:crypto';
import {SCHEMA_INDEXES,SCHEMA_TABLES} from '../src/schema-contract.mjs';

const env={MEDSI_NEXT_STAND:'1',MEDSI_NEXT_PG_ENABLED:'1',NEXT_SESSION_SECRET:'s'.repeat(64),
  NEXT_TUTOR_LOGIN:'staff',NEXT_TUTOR_PASSWORD:'long-fake-test-password',
  NEXT_TUTOR_VERSION:'test-1'};
function fakeServices(){
  return {
    sessions:{verifyWorker:async()=>null,verifyTutor:()=>false,
      loginTutor:()=>({ok:false}),renewTutor:()=>({ok:false})},
    chatStore:{},chatOperations:{},reportReader:{},reports:{},
    dashboard:{},reportHistoryReview:{list:async()=>({ok:true,items:[]}),assign:async()=>({ok:true})},nameVariants:{},passkeys:{},
    parentRegistration:{register:async()=>({ok:true,status:'COMPLETED',parentSession:'dummy'})},
    parentAccess:{request:async()=>({ok:true,status:'PENDING'})},
    parentDeletion:{enqueue:async()=>({ok:true})},
    push:{},dbHealth:async()=>{},
    media:{grantCookie:(_req,_res,next)=>next(),upload:async(_req,res)=>res.status(503).end(),
      open:async(_req,res)=>res.status(404).end()}
  };
}
test('stand refuses to start without explicit isolated mode and tutor credentials',()=>{
  assert.throws(()=>createNextStandApp(fakeServices(),{env:{...env,MEDSI_NEXT_STAND:'0'}}),/explicitly enabled/);
  assert.throws(()=>createNextStandApp(fakeServices(),{env:{...env,NEXT_SESSION_SECRET:'short'}}),/32/);
});
test('stand keeps public entry limited, requires educator auth and closes media by default',async()=>{
  const app=createNextStandApp(fakeServices(),{env});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try{
    let response=await fetch(base+'/__health');
    assert.equal(response.status,200);
    assert.equal((await response.json()).mode,'isolated');

    response=await fetch(base+'/lab/parent-registration',{method:'POST',
      headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(response.status,200);
    assert.equal((await response.json()).status,'COMPLETED');

    response=await fetch(base+'/lab/parent-delete',{method:'POST',
      headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(response.status,401);

    response=await fetch(base+'/media/s3/secret-file');
    assert.equal(response.status,404);
  }finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
});

test('Timeweb liveness stays healthy when a later PostgreSQL probe fails',async()=>{
  const services=fakeServices();
  let dbProbes=0;
  services.dbHealth=async()=>{dbProbes++;throw new Error('Synthetic database failure');};
  const app=createNextStandApp(services,{env});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try{
    const live=await fetch(base+'/health');
    assert.equal(live.status,200);
    assert.deepEqual(await live.json(),{
      ok:true,service:'medsi-next',mode:'isolated',status:'ready'
    });
    const db=await fetch(base+'/__health');
    assert.equal(db.status,503);
    assert.equal(dbProbes,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('legacy browser request envelope remains compatible for tutor login and rejects old writes',async()=>{
  const services=fakeServices();
  services.sessions.verifyTutor=token=>token==='valid-tutor';
  services.sessions.loginTutor=(login,password)=>login==='staff'&&password==='synthetic-pass'
    ?{ok:true,token:'valid-tutor'}:{ok:false,message:'Bad credentials'};
  services.sessions.issueEducator=()=>({token:'fake-educator-session',expiresAt:Date.now()+300000});
  services.chatOperations.listParents=async()=>({ok:true,parents:[]});
  const app=createNextStandApp(services,{env});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  async function call(method,args){
    const response=await fetch(base+'/__session/apps-script',{
      method:'POST',
      headers:{'content-type':'text/plain;charset=UTF-8'},
      body:JSON.stringify({action:'api',method,args})
    });
    return {status:response.status,body:await response.json()};
  }
  try{
    const login=await call('verifyTutorAccess',['staff','synthetic-pass']);
    assert.equal(login.status,200);
    assert.equal(login.body.ok,true);
    assert.equal(login.body.result.token,'valid-tutor');

    const parents=await call('listAvailableParentsForChat',['valid-tutor']);
    assert.equal(parents.status,200);
    assert.deepEqual(parents.body.result,{ok:true,parents:[]});

    const rejected=await call('deleteReportChildByPhone',['89990000001','valid-tutor']);
    assert.equal(rejected.status,400);
    assert.equal(rejected.body.ok,false);
    assert.equal(Object.hasOwn(rejected.body,'result'),false);
  }finally{
    await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
  }
});

test('legacy continuity cannot activate accidentally or with partial signing credentials',()=>{
  assert.deepEqual(readLegacyAuthConfig({}),{});
  assert.deepEqual(readLegacyAuthConfig({NEXT_LEGACY_D1_SESSION_SECRET:'secret-exists'}),{});
  assert.throws(()=>readLegacyAuthConfig({
    MEDSI_NEXT_LEGACY_AUTH_ENABLED:'1',NEXT_LEGACY_D1_SESSION_SECRET:'fake'
  }),/Incomplete legacy/);
  const result=readLegacyAuthConfig({
    MEDSI_NEXT_LEGACY_AUTH_ENABLED:'1',
    NEXT_LEGACY_D1_SESSION_SECRET:'x'.repeat(64),
    NEXT_LEGACY_TUTOR_LOGIN:'old-staff',
    NEXT_LEGACY_TUTOR_PASSWORD:'old-synthetic-password',
    NEXT_LEGACY_TUTOR_VERSION:'old-version'
  });
  assert.equal(result.legacyWorkerSecret.length,64);
  assert.equal(result.legacyTutor.version,'old-version');
});

test('Timeweb can scan HTTP port before a slow database connection, while data routes fail closed',async()=>{
  let release;
  let destroyed=0;
  const started=await startIsolatedStand({...env,PORT:'0'},{
    connect:()=>new Promise(resolve=>{release=resolve;}),
    prepareChildSchema:async()=>{},verifyChildSchema:async()=>{},
    makeServices:()=>fakeServices(),
    makeApp:(services,options)=>createNextStandApp(services,options)
  });
  if(!started.server.listening){
    await new Promise(resolve=>started.server.once('listening',resolve));
  }
  const base='http://127.0.0.1:'+started.server.address().port;
  try {
    const pendingLiveness=await fetch(base+'/health');
    assert.equal(pendingLiveness.status,503);
    const health=await fetch(base+'/__health');
    assert.equal(health.status,503);
    const body=await health.json();
    assert.equal(body.code,'POSTGRES_CONNECT_PENDING');
    const placeholder=await fetch(base+'/');
    assert.equal(placeholder.status,200);
    assert.match(await placeholder.text(),/test stand online/);
    const blocked=await fetch(base+'/lab/parent-registration',{method:'POST',
      headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(blocked.status,503);
    assert.equal((await blocked.json()).code,'NEXT_STAND_NOT_READY');
    release({sql:{},driver:{destroy:async()=>{destroyed++;}}});
    await started.initialize;
    const ready=await fetch(base+'/__health');
    assert.equal(ready.status,200);
    assert.equal((await ready.json()).database,'reachable');
    const live=await fetch(base+'/health');
    assert.equal(live.status,200);
    assert.equal((await live.json()).status,'ready');
    assert.equal(started.status.code,'READY');
  }finally{
    await started.shutdown();
    assert.equal(destroyed,1);
  }
});

test('admission-free schema preparation failure keeps every patient route closed',async()=>{
  const started=await startIsolatedStand({...env,PORT:'0'},{
    connect:async()=>({sql:{},driver:{destroy:async()=>{}}}),
    prepareChildSchema:async()=>{throw new Error('synthetic private database detail')},
    verifyChildSchema:async()=>{},
    makeServices:()=>{throw new Error('must never create services')}
  });
  try{
    if(!started.server.listening)await new Promise(r=>started.server.once('listening',r));
    await started.initialize;
    const base='http://127.0.0.1:'+started.server.address().port;
    const health=await fetch(base+'/__health');
    assert.equal(health.status,503);
    const data=await health.json();
    assert.equal(data.code,'CURRENT_CHILD_SCHEMA_NOT_READY');
    assert.equal(JSON.stringify(data).includes('synthetic private'),false);
    assert.equal((await fetch(base+'/health')).status,503);
    const response=await fetch(base+'/lab/admin/reports/dashboard');
    assert.equal(response.status,503);
  }finally{await started.shutdown()}
});

test('stand exposes safe connection failure status and never uses legacy gateway',async()=>{
  const started=await startIsolatedStand({...env,PORT:'0'},{
    connect:async()=>{throw new Error('PostgreSQL NEXT connection timed out.');}
  });
  try{
    if(!started.server.listening){
      await new Promise(resolve=>started.server.once('listening',resolve));
    }
    await started.initialize;
    const base='http://127.0.0.1:'+started.server.address().port;
    const health=await fetch(base+'/__health');
    assert.equal(health.status,503);
    assert.deepEqual(await health.json(),{
      ok:false,service:'medsi-next',mode:'isolated',database:'unavailable',
      phase:'failed',code:'POSTGRES_CONNECT_FAILED'
    });
    const blocked=await fetch(base+'/tutors');
    assert.equal(blocked.status,503);
  }finally{await started.shutdown();}
});

test('missing test-only secrets are reported on the health endpoint without opening data routes',async()=>{
  const started=await startIsolatedStand({...env,PORT:'0',NEXT_SESSION_SECRET:'short'},
    {connect:async()=>({sql:{},driver:{destroy:async()=>{}}})});
  try{
    if(!started.server.listening){
      await new Promise(resolve=>started.server.once('listening',resolve));
    }
    await started.initialize;
    const base='http://127.0.0.1:'+started.server.address().port;
    const response=await fetch(base+'/__health');
    assert.equal(response.status,503);
    assert.equal((await response.json()).code,'STAND_ENV_INVALID');
  }finally{await started.shutdown();}
});

test('stand identifies invalid authorized-key JSON without displaying its contents',async()=>{
  const started=await startIsolatedStand({...env,PORT:'0'},{
    connect:async()=>{throw new Error('PostgreSQL TLS probe failed.');}
  });
  try{
    if(!started.server.listening)await new Promise(resolve=>started.server.once('listening',resolve));
    await started.initialize;
    const response=await fetch('http://127.0.0.1:'+started.server.address().port+'/__health');
    assert.equal(response.status,503);
    const body=await response.json();
    assert.equal(body.code,'POSTGRES_CONNECT_FAILED');
    assert.equal(body.database,'unavailable');
    assert.equal(JSON.stringify(body).includes('private_key'),false);
  }finally{await started.shutdown();}
});

test('stand pinpoints service initialization versus protected router failures',async()=>{
  for(const {breakAt,expected} of [
    {breakAt:'services',expected:'NEXT_SERVICES_INIT_FAILED'},
    {breakAt:'router',expected:'NEXT_ROUTER_INIT_FAILED'}
  ]){
    const started=await startIsolatedStand({...env,PORT:'0'},{
      connect:async()=>({sql:{},driver:{destroy:async()=>{}}}),
      prepareChildSchema:async()=>{},verifyChildSchema:async()=>{},
      makeServices:()=>breakAt==='services'
        ?(()=>{throw new Error('Synthetic service failure');})():fakeServices(),
      makeApp:()=>{throw new Error('Synthetic router failure');}
    });
    try{
      if(!started.server.listening)await new Promise(resolve=>started.server.once('listening',resolve));
      await started.initialize;
      const response=await fetch('http://127.0.0.1:'+started.server.address().port+'/__health');
      assert.equal(response.status,503);
      assert.equal((await response.json()).code,expected);
    }finally{await started.shutdown();}
  }
});

test('stand reports database configuration failures without leaking secrets',async()=>{
  for(const [internalMessage,expected] of [
    ['PostgreSQL TLS probe failed.','POSTGRES_CONNECT_FAILED'],
    ['PostgreSQL NEXT stand mode must be explicitly enabled.','STAND_ENV_INVALID']
  ]){
    const started=await startIsolatedStand({...env,PORT:'0'},{
      connect:async()=>{throw new Error(internalMessage);}
    });
    try{
      if(!started.server.listening)await new Promise(resolve=>started.server.once('listening',resolve));
      await started.initialize;
      const response=await fetch('http://127.0.0.1:'+started.server.address().port+'/__health');
      assert.equal(response.status,503);
      const body=await response.json();
      assert.equal(body.code,expected);
      assert.equal(body.phase,'failed');
      assert.equal(JSON.stringify(body).includes(internalMessage),false);
    }finally{await started.shutdown();}
  }
});


test('database initialization never reveals private connector errors',async()=>{
  const started=await startIsolatedStand({...env,PORT:'0'}, {
    connect:async()=>{throw new Error('synthetic-password-must-not-leak');}
  });
  try{
    if(!started.server.listening)await new Promise(resolve=>started.server.once('listening',resolve));
    await started.initialize;
    const response=await fetch('http://127.0.0.1:'+started.server.address().port+'/__health');
    assert.equal(response.status,503);
    const body=await response.json();
    assert.equal(body.code,'POSTGRES_CONNECT_FAILED');
    assert.equal(JSON.stringify(body).includes('synthetic-password-must-not-leak'),false);
  }finally{
    await started.shutdown();
  }
});

test('isolated PostgreSQL schema probe requires the exact 27 tables and five indexes',async()=>{
  const queries=[];
  const sql=async(parts,...values)=>{
    queries.push({query:parts.join('?'),values});
    if(parts.join('').includes('information_schema.tables'))return [SCHEMA_TABLES.map(table_name=>({table_name}))];
    if(parts.join('').includes('pg_indexes'))return [SCHEMA_INDEXES.map(indexname=>({indexname}))];
    return [[{n:0}]];
  };
  assert.deepEqual(await checkNextTestSchema(sql),{ok:true});
  assert.equal(queries.length,3);
  for(const {query,values} of queries){
    assert.match(query,/^SELECT (?:table_name FROM information_schema\.tables|indexname FROM pg_indexes|count\(\*\)::integer AS n FROM pg_class)/);
    assert.deepEqual(values,[]);
  }
  const incomplete=async(parts)=>parts.join('').includes('information_schema.tables')
    ?[SCHEMA_TABLES.slice(1).map(table_name=>({table_name}))]
    :parts.join('').includes('pg_indexes')?[SCHEMA_INDEXES.map(indexname=>({indexname}))]:[[{n:0}]];
  await assert.rejects(checkNextTestSchema(incomplete),/approved 27-table contract/);
});

test('schema health is separate from DB connectivity and never exposes SQL errors',async()=>{
  const fake=fakeServices();
  fake.dbSchemaHealth=async()=>{throw new Error('hidden schema/table metadata');};
  const app=createNextStandApp(fake,{env});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const root='http://127.0.0.1:'+server.address().port;
  try{
    const health=await fetch(root+'/__health');
    assert.equal(health.status,200);
    const response=await fetch(root+'/__schema-health');
    assert.equal(response.status,503);
    const failed=await response.json();
    assert.equal(failed.code,'PG_TEST_SCHEMA_NOT_READY');
    assert.equal(JSON.stringify(failed).includes('hidden'),false);
    fake.dbSchemaHealth=async()=>({ok:true});
    const recovered=await fetch(root+'/__schema-health');
    assert.equal(recovered.status,200);
    assert.deepEqual(await recovered.json(),{
      ok:true,service:'medsi-next',mode:'isolated',schema:'reachable',checks:8
    });
  }finally{await new Promise(resolve=>server.close(resolve));}
});


test('canonical report routes on Timeweb accept one write and return a PostgreSQL receipt',async()=>{
  const calls=[];
  const services=fakeServices();
  services.sessions.verifyWorker=async token=>token==='fake-educator-session'
    ? {role:'educator',exp:Date.now()+3600000}:null;
  services.reports={
    submit:async input=>{
      calls.push(input);
      return {ok:true,status:'published',publicationId:'synthetic-publication'};
    },
    status:async id=>({status:'completed',result:{ok:true,publicationId:'synthetic-publication',submissionId:id}})
  };
  const app=createNextStandApp(services,{env});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const session={'X-Medsi-Chat-Session':'fake-educator-session'};
  try{
    const payload={text:'Вымышленный текст терапии',reportType:'psychology',
      submissionId:'synthetic_timeweb_report_001'};
    let res=await fetch(base+'/lab/report-submit',{
      method:'POST',headers:{...session,'content-type':'application/json'},
      body:JSON.stringify(payload)
    });
    assert.equal(res.status,200);
    const receipt=await res.json();
    assert.equal(receipt.accepted,true);
    assert.equal(receipt.submissionId,payload.submissionId);
    assert.equal(calls.length,1);
    assert.equal(calls[0].kind,'psychology');

    res=await fetch(base+'/lab/report-submit/status?submissionId='+payload.submissionId,{
      headers:session
    });
    assert.equal(res.status,200);
    const status=await res.json();
    assert.equal(status.status,'completed');
    assert.equal(status.submissionId,payload.submissionId);
    assert.equal(calls.length,1);

    // Missing route must stay 404; never silently forward to a legacy worker.
    res=await fetch(base+'/lab/report-submit-fallback',{
      method:'POST',headers:{...session,'content-type':'application/json'},
      body:JSON.stringify(payload)
    });
    assert.equal(res.status,404);
    assert.equal(calls.length,1);
  }finally{
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
});

test('broadcast requires educator, previews count and safely retries one recipient failure',async()=>{
  const services=fakeServices();
  services.sessions.verifyWorker=async token=>token==='staff-token'?{role:'educator'}
    :token==='parent-token'?{role:'parent',phone10:'9000000001'}:null;
  services.chatOperations.broadcastRecipients=async()=>[
    {phone:'9000000001',childId:'child-a'},
    {phone:'9000000002',childId:'child-b'}
  ];
  const seen=new Map();
  let failSecond=true;
  services.chatStore.send=async input=>{
    assert.equal(input.side,'educator');
    assert.equal(input.type,'text');
    assert.match(input.clientMessageId,/^broadcast_[a-f0-9]{40}$/);
    const key=input.phone10+'|'+input.clientMessageId;
    if(input.phone10==='9000000002'&&failSecond){failSecond=false;throw new Error('synthetic DB failure')}
    if(seen.has(key)){
      assert.equal(seen.get(key),input.text);
      return {status:'duplicate'};
    }
    seen.set(key,input.text);
    return {status:'created'};
  };
  const app=createNextStandApp(services,{env});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  async function call(path,token,body){
    const response=await fetch(base+path,{method:body?'POST':'GET',
      headers:{'X-Medsi-Chat-Session':token,...(body?{'content-type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    return {status:response.status,result:await response.json()};
  }
  try{
    assert.equal((await call('/lab/broadcast/preview','parent-token')).status,401);
    assert.equal((await call('/lab/broadcast/send','parent-token',{text:'Test'})).status,401);
    const preview=await call('/lab/broadcast/preview','staff-token');
    assert.equal(preview.status,200);
    assert.equal(preview.result.count,2);
    const payload={text:'Тестовое объявление',operationId:'bulk_synthetic_01',signature:preview.result.signature};
    const wrong=await call('/lab/broadcast/send','staff-token',{...payload,signature:'stale'});
    assert.equal(wrong.status,409);assert.equal(seen.size,0);
    const partial=await call('/lab/broadcast/send','staff-token',payload);
    assert.equal(partial.status,200);
    assert.equal(partial.result.complete,false);
    assert.equal(partial.result.delivered,1);
    assert.equal(partial.result.failed,1);
    const retry=await call('/lab/broadcast/send','staff-token',payload);
    assert.equal(retry.status,200);
    assert.equal(retry.result.complete,true);
    assert.equal(retry.result.duplicates,1);
    assert.equal(retry.result.delivered,1);
    assert.equal(seen.size,2);
    const third=await call('/lab/broadcast/send','staff-token',payload);
    assert.equal(third.result.duplicates,2);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('push dispatch needs explicit opt-in plus a valid matching VAPID pair',()=>{
  const ecdh=createECDH('prime256v1');ecdh.generateKeys();
  const vapid={VAPID_PUBLIC_KEY:ecdh.getPublicKey().toString('base64url'),
    VAPID_PRIVATE_KEY:ecdh.getPrivateKey().toString('base64url'),
    VAPID_SUBJECT:'mailto:synthetic@example.invalid'};
  assert.equal(pushReadiness({}),'DISABLED');
  assert.equal(pushReadiness({MEDSI_NEXT_PUSH_DISPATCH_ENABLED:'1'}),'MISSING_VAPID');
  assert.equal(shouldDispatchPush(vapid),false,'missing opt-in never activates dormant queue');
  const enabled={...vapid,MEDSI_NEXT_PUSH_DISPATCH_ENABLED:'1'};
  assert.equal(pushReadiness(enabled),'READY');
  assert.equal(shouldDispatchPush(enabled),true);
  assert.equal(pushReadiness({...enabled,VAPID_SUBJECT:''}),'MISSING_VAPID');
  assert.equal(pushReadiness({...enabled,VAPID_SUBJECT:'no-at-symbol'}),'VAPID_SUBJECT_INVALID');
  assert.equal(pushReadiness({...enabled,VAPID_PRIVATE_KEY:'wrong'}),'VAPID_KEY_PAIR_MISMATCH');
  assert.equal(shouldDispatchPush({...enabled,VAPID_PRIVATE_KEY:'wrong'}),false);
  assert.equal(shouldDispatchPush({...enabled,MEDSI_NEXT_PUSH_DISPATCH_ENABLED:'0'}),false);
});

test('historical parent directory import is administrator-only and preview sessions cannot change it',async()=>{
  const services=fakeServices();
  const calls=[];
  services.sessions.verifyWorker=async token=>{
    if(token==='synthetic-parent')return {role:'parent',phone10:'9000000001'};
    if(token==='synthetic-educator')return {role:'educator',preview:false};
    if(token==='synthetic-admin')return {role:'administrator',preview:false};
    if(token==='synthetic-doctor')return {role:'doctor',preview:false};
    if(token==='synthetic-psychologist')return {role:'psychologist',preview:false};
    if(token==='synthetic-preview')return {role:'educator',preview:true};
    return null;
  };
  services.parentDirectory={
    list:async()=>{calls.push('list');return {ok:true,rows:[]}},
    importRows:async rows=>{calls.push('import');return {ok:true,total:rows.length,inserted:rows.length,skipped:0}},
    editContact:async(id,body)=>{calls.push('edit');return {ok:true,updated:id==='legacy_synthetic_123'&&!!body.expected}},
    renameParent:async(id,body)=>{calls.push('rename');return {ok:true,updated:id==='legacy_synthetic_123'&&body.expectedParentName==='Анна'}},
    remove:async id=>{calls.push('remove');return {ok:true,deleted:id==='legacy_synthetic_123'}}
  };
  const app=createNextStandApp(services,{env}),server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function req(path,token,method='GET',body){
    const response=await fetch(origin+path,{method,
      headers:{'X-Medsi-Chat-Session':token,...(body?{'content-type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{})});
    return {status:response.status,body:await response.json()};
  }
  try{
    for(const token of ['synthetic-parent','synthetic-preview','']){
      assert.notEqual((await req('/lab/admin/parent-directory',token)).status,200);
      assert.notEqual((await req('/lab/admin/parent-directory/import',token,'POST',{rows:[{}]})).status,200);
      assert.notEqual((await req('/lab/admin/parent-directory/legacy_synthetic_123',token,'DELETE')).status,200);
    }
    assert.deepEqual(calls,[]);
    assert.equal((await req('/lab/admin/parent-directory','synthetic-educator')).status,200);
    for(const token of ['synthetic-educator','synthetic-doctor','synthetic-psychologist'])assert.equal((await req('/lab/admin/parent-directory/import',token,'POST',{rows:[{}]})).status,403);
    assert.equal((await req('/lab/admin/parent-directory/import','synthetic-admin','POST',{rows:[{}]})).status,200);
    assert.equal((await req('/lab/admin/parent-directory/legacy_synthetic_123','synthetic-educator','DELETE')).status,200);
    for(const token of ['synthetic-parent','synthetic-preview','synthetic-educator','synthetic-doctor','synthetic-psychologist',''])assert.notEqual((await req('/lab/admin/parent-directory/legacy_synthetic_123/name',token,'POST',{parentName:'Анна Примерова',expectedParentName:'Анна'})).status,200);
    assert.equal((await req('/lab/admin/parent-directory/legacy_synthetic_123/name','synthetic-admin','POST',{parentName:'Анна Примерова',expectedParentName:'Анна'})).status,200);
    for(const token of ['synthetic-parent','synthetic-preview','synthetic-doctor','synthetic-psychologist',''])assert.notEqual((await req('/lab/admin/parent-directory/legacy_synthetic_123/edit',token,'POST',{expected:{}})).status,200);
    for(const token of ['synthetic-educator','synthetic-admin'])assert.equal((await req('/lab/admin/parent-directory/legacy_synthetic_123/edit',token,'POST',{expected:{}})).status,200);
    assert.deepEqual(calls,['list','import','remove','rename','edit','edit']);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('all staff entry routes serve the shared authenticated panel',async()=>{
 const services=fakeServices();services.doctorsRoster={list:async()=>[]};
 const app=createNextStandApp(services,{env:{...env,DOCTORS_LOGIN:'synthetic-doctor',DOCTORS_PASSWORD:'synthetic-doctor-pass',PSYCHOLOGY_LOGIN:'synthetic-psychologist',PSYCHOLOGY_PASSWORD:'synthetic-psychologist-pass',ADMINISTRATOR_LOGIN:'synthetic-admin',ADMINISTRATOR_PASSWORD:'synthetic-admin-password'}});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 try{for(const route of ['/tutors','/doctors','/psychology','/admin','/administrator','/team']){const response=await fetch(base+route);assert.equal(response.status,200,route);const html=await response.text();assert.ok(html.includes('MedsiStaffRole'),route);assert.ok(html.includes('Панель воспитателей, психологов и врачей для связи с родителями, отчётов и списка пациентов'),route);}
 const manifest=await fetch(base+'/staff-manifest.json?role=administrator');assert.equal(manifest.status,200);assert.equal((await manifest.json()).start_url,'/admin');
 }finally{await new Promise(resolve=>server.close(resolve));}
});


test('installable staff pages declare their own manifest in initial HTML even before role credentials are configured',async()=>{
 const services=fakeServices();services.doctorsRoster={list:async()=>[]};
 const app=createNextStandApp(services,{env:{...env}});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const ids=new Set();
  for(const [route,file,id] of [['/tutors','/tutors-manifest.json','/tutors'],['/doctors','/doctors-manifest.json','/doctors'],['/psychology','/psychology-manifest.json','/psychology'],['/admin','/admin-manifest.json','/administrator'],['/team','/team-manifest.json','/team']]){
   const page=await fetch(base+route);assert.equal(page.status,200);
   const html=await page.text();assert.deepEqual([...html.matchAll(/<link[^>]*rel="manifest"[^>]*href="([^"]+)"/g)].map(m=>m[1]),[file]);
   const response=await fetch(base+file);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/application\/manifest\+json/);
   assert.match(response.headers.get('cache-control'),/no-store/);
   const manifest=await response.json();assert.equal(manifest.start_url,route);assert.equal(manifest.scope,route);assert.equal(manifest.id,id);assert.ok(!ids.has(id));ids.add(id);
   assert.equal(manifest.name,'Медси Бот');assert.equal(manifest.short_name,'Медси Бот');
   assert.ok(html.includes('<title>Медси Бот</title>'));
   assert.ok(html.includes('<meta name="apple-mobile-web-app-title" content="Медси Бот">'));
   const launch=await fetch(base+manifest.start_url);assert.ok((await launch.text()).includes('href="'+file+'"'));
  }
  const oldAdmin=await fetch(base+'/administrator');assert.ok((await oldAdmin.text()).includes('href="/admin-manifest.json"'));
  const legacy=await fetch(base+'/staff-manifest.json?role=administrator');assert.equal((await legacy.json()).start_url,'/admin');
  assert.equal((await fetch(base+'/staff-manifest.json?role=constructor')).status,404);
  const parent=await fetch(base+'/manifest.json');const parentManifest=await parent.json();assert.ok(!ids.has(parentManifest.id));assert.equal(parentManifest.name,'Медси Бот');assert.equal(parentManifest.short_name,'Медси');assert.equal(parentManifest.id,'/parent-app-v2');assert.equal(parentManifest.start_url,'/');assert.equal(parentManifest.scope,'/');
  const parentPage=await fetch(base+parentManifest.start_url);assert.ok((await parentPage.text()).includes('rel="manifest" href="/manifest.json"'));
   const oldParentPage=await fetch(base+'/index.html?app=v2');assert.equal(oldParentPage.status,200);assert.ok((await oldParentPage.text()).includes('rel="manifest" href="/manifest.json"'));
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('staff push controls authorize each staff role without granting parent or preview access',async()=>{
 const services=fakeServices(),calls=[];
 services.sessions.verifyTutor=token=>token==='tutor';
 services.sessions.verifyWorker=async token=>['doctor','psychologist','administrator','parent','educator'].includes(token)?{role:token}:token==='preview'?{role:'administrator',preview:true}:null;
 services.push={subscribe:async input=>{calls.push(input);return {ok:true}},unsubscribe:async input=>{calls.push(input);return {ok:true}}};
 const app=createNextStandApp(services,{env});const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
 const post=(path,body)=>fetch(base+'/push/'+path,{method:'POST',headers:{'content-type':'text/plain'},body:JSON.stringify({role:'educator',...body})});
 try{for(const auth of [{tutorToken:'tutor'},...['doctor','psychologist','administrator'].map(staffSession=>({staffSession}))])for(const path of ['subscribe','unsubscribe'])assert.equal((await post(path,auth)).status,200);
  for(const staffSession of ['parent','preview','educator','invalid'])for(const path of ['subscribe','unsubscribe'])assert.equal((await post(path,{staffSession,tutorToken:'tutor'})).status,401);
  assert.equal(calls.length,8);assert.ok(calls.every(c=>c.role==='educator'&&c.phone10===''));
 }finally{await new Promise(resolve=>server.close(resolve));}
});


test('staff can clarify and submit only authorized report kinds without expanding archive edits',async()=>{
 const services=fakeServices(),calls=[];
 services.sessions.verifyWorker=async token=>['educator','doctor','psychologist','administrator','parent'].includes(token)?{role:token}:token==='preview'?{role:'doctor',preview:true}:null;
 services.reports={preview:async input=>{calls.push(['preview',input]);return {ok:true}},submit:async input=>{calls.push(['submit',input]);return {ok:true,status:'published'}}};
 const app=createNextStandApp(services,{env});const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
 const post=(route,role,body)=>fetch(base+'/lab/'+route,{method:'POST',headers:{'content-type':'application/json','X-Medsi-Chat-Session':role},body:JSON.stringify(body)});
 try{
  for(const role of ['educator','doctor','psychologist','administrator'])for(const reportType of ['morning','evening','psychology']){
   const payload={reportType,text:'synthetic',submissionId:'synthetic_'+role+'_'+reportType};
   const allowed=['educator','administrator'].includes(role)||(role==='psychologist'&&reportType==='psychology');
   assert.equal((await post('report-clarify',role,payload)).status,allowed?200:403);
   assert.equal((await post('report-submit',role,payload)).status,allowed?200:403);
   if(allowed){assert.equal(calls.at(-1)[1].kind,reportType);assert.ok(calls.at(-1)[1].authorId.startsWith(role+'_'));}
  }
  assert.equal(calls.length,14);
  for(const role of ['parent','preview','invalid'])for(const route of ['report-clarify','report-submit'])assert.equal((await post(route,role,{reportType:'morning'})).status,401);
  assert.equal((await post('admin/reports/raw','doctor',{kind:'morning',publicationId:'synthetic'})).status,403);
  assert.equal((await post('admin/reports/raw','psychologist',{kind:'evening',publicationId:'synthetic'})).status,403);
  assert.equal((await post('report-clarify','doctor',{reportType:'morning',publicationId:'synthetic'})).status,403);
  assert.equal(calls.length,14);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('hidden staff features reject direct API requests before reaching clinical services',async()=>{
 const services=fakeServices(),calls=[];
 services.sessions.verifyWorker=async token=>token==='director'?{role:'doctor',teamProfile:'director'}:['educator','doctor','psychologist','administrator'].includes(token)?{role:token}:null;
 const called=name=>async()=>{calls.push(name);return {ok:true}};
 services.chatOperations={listChats:called('chats'),thread:called('thread'),markRead:called('read'),pin:called('pin'),mutate:called('mutate'),listParents:called('phones')};
 services.chatStore={send:called('send')};services.dashboard={readForEducator:called('archive')};
 services.parentDirectory={list:called('directory')};services.roster={list:called('roster')};
 services.doctorsRoster={list:async()=>[]};
 const app=createNextStandApp(services,{env}),server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
 const call=(role,route,body)=>fetch(base+route,{method:body?'POST':'GET',headers:{'X-Medsi-Chat-Session':role,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 try{
  for(const role of ['doctor','director','psychologist']){
   const before=calls.length;
   for(const [route,body] of [['/lab/chats'],['/lab/threads/9000000001'],['/lab/messages',{phone:'9000000001',text:'synthetic'}],['/lab/read/9000000001',{}],['/lab/unread/9000000001',{}],['/lab/pin/9000000001',{}],['/lab/edit/synthetic',{}],['/lab/reaction/synthetic',{}],['/lab/delete/synthetic',{}],['/lab/admin/roster']])assert.equal((await call(role,route,body)).status,403,role+' '+route);
   assert.equal(calls.length,before);
   assert.equal((await call(role,'/lab/parents')).status,200);
   for(const route of ['/lab/admin/reports/dashboard','/lab/admin/parent-directory','/doctors/api/reports','/doctors/api/parent-directory'])assert.equal((await call(role,route)).status,role==='psychologist'?403:200,role+' '+route);
  }
  for(const role of ['educator','administrator'])assert.equal((await call(role,'/lab/chats')).status,200);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('staff report history routes reject unsupported roles and use exact child/profile keys',async()=>{
 const services=fakeServices(),calls=[];
 services.sessions.verifyWorker=async token=>token==='director'?{role:'doctor',teamProfile:'director'}:['educator','doctor','psychologist','administrator','parent'].includes(token)?{role:token}:token==='preview'?{role:'administrator',preview:true}:null;
 services.dashboard={readForEducator:async()=>({ok:true}),childHistory:async(...args)=>{calls.push(args);return {ok:true,reports:[]}},therapyCurrent:async()=>({ok:true,report:{text:'synthetic',rawText:'synthetic-source'}}),therapyHistory:async()=>({ok:true,reports:[]})};
 const app=createNextStandApp(services,{env}),server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base='http://127.0.0.1:'+server.address().port;
 try{for(const role of ['educator','doctor','director','psychologist','administrator','parent','preview','invalid']){
   for(const [route,allow] of [['child-report-history?childId=child_a&phone10=9000000001',['educator','doctor','director','administrator']],['therapy/current',['doctor','director','administrator']],['therapy/history',['doctor','director','administrator']]]){
     const result=await fetch(base+'/lab/staff/'+route,{headers:{'X-Medsi-Chat-Session':role}});
     assert.equal(result.status,allow.includes(role)?200:['parent','preview','invalid'].includes(role)?401:403,role+' '+route);
     if(result.ok&&route==='therapy/current'){const value=await result.json();assert.equal(Object.hasOwn(value.report,'rawText'),role==='administrator');}
   }
 }
 assert.equal(calls.length,4);assert.ok(calls.every(args=>args[0]==='child_a'&&args[1]==='9000000001'));
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('staff preview grants are restricted to role-specific read routes and cannot mutate or grant another preview',async()=>{
 const services=fakeServices(),writes=[],reads=[];
 services.sessions.verifyWorker=async token=>token==='admin'?{role:'administrator'}:token==='doctor'?{role:'doctor'}:null;
 services.sessions.issueStaffPreview=async(token,profile)=>token==='admin'&&['educator','doctor','psychologist','director'].includes(profile)?{ok:true,token:'preview-'+profile,profile,staffRole:profile==='director'?'doctor':profile}: {ok:false};
 services.sessions.verifyStaffPreview=async token=>{const profile=String(token).replace(/^preview-/,'');return token.startsWith('preview-')&&['educator','doctor','psychologist','director'].includes(profile)?{role:profile==='director'?'doctor':profile,profile,expiresAt:Date.now()+60000}:null;};
 const read=name=>async()=>{reads.push(name);return {ok:true,reports:[],parents:[],chats:[]}};
 const write=name=>async()=>{writes.push(name);return {ok:true}};
 services.dashboard={readForEducator:read('archive'),therapyCurrent:read('therapy'),therapyHistory:read('history'),childHistory:read('child')};
 services.chatOperations={listChats:read('chats'),thread:read('thread'),listParents:read('parents'),markRead:write('markRead')};
 services.chatStore={send:write('send')};services.reports={submit:write('report')};
 services.doctorsRoster={list:async()=>[],setHidden:write('hide')};
 services.doctorsPlans={enqueue:write('discharge')};
 services.wardCalendar={list:read('calendar'),getShift:read('shift'),save:write('calendar'),saveShift:write('shift')};
 const app=createNextStandApp(services,{env}),server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 const request=(token,route,body)=>fetch(base+route,{method:body?'POST':'GET',headers:{'X-Medsi-Chat-Session':token,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 try{
  assert.equal((await request('admin','/lab/staff-preview',{profile:'director'})).status,200);
  assert.equal((await request('doctor','/lab/staff-preview',{profile:'educator'})).status,403);
  assert.equal((await request('preview-director','/lab/staff-preview',{profile:'educator'})).status,403);
  assert.equal((await request('preview-director','/lab/staff-preview/session')).status,200);
  assert.equal((await request('preview-director','/lab/staff/therapy/history')).status,200);
  assert.equal((await request('preview-director','/lab/admin/reports/dashboard')).status,200);
  assert.equal((await request('preview-director','/lab/chats')).status,403);
  assert.equal((await request('preview-psychologist','/lab/admin/reports/dashboard')).status,403);
  assert.equal((await request('preview-educator','/lab/chats')).status,200);
  assert.equal((await request('preview-educator','/lab/threads/89000000001')).status,200);
  assert.equal((await request('preview-educator','/doctors/api/educator-patients')).status,200);
  assert.equal((await request('preview-director','/doctors/api/patients')).status,200);
  assert.equal((await request('preview-director','/doctors/api/calendar?month=2026-11')).status,200);
  for(const [token,route,body] of [['preview-educator','/lab/messages',{phone:'9000000001',text:'synthetic'}],['preview-educator','/lab/read/9000000001',{}],['preview-educator','/lab/report-submit',{reportType:'morning',text:'synthetic'}],['preview-director','/doctors/api/discharge',{}],['preview-director','/doctors/api/patient-visibility',{}],['preview-director','/doctors/api/calendar',{}],['preview-educator','/doctors/api/educator-calendar/shift',{}]])assert.ok([401,403].includes((await request(token,route,body)).status),route);
  assert.equal(writes.length,0);
 }finally{await new Promise(r=>server.close(r))}
});


test('transient initial database connection recovers without rebinding port or repeating schema work',async()=>{
  let attempts=0,prepared=0,closed=0;
  const started=await startIsolatedStand({...env,PORT:'0'},{
    startupRetryMs:5,
    connect:async()=>{attempts++;if(attempts===1)throw Object.assign(Error('Synthetic temporary outage'),{retryable:true});return {sql:{},driver:{close:async()=>{closed++}}}},
    prepareChildSchema:async()=>{prepared++},verifyChildSchema:async()=>{},
    makeServices:()=>fakeServices()
  });
  try{
    if(!started.server.listening)await new Promise(resolve=>started.server.once('listening',resolve));
    const port=started.server.address().port;
    await started.initialize;
    for(let i=0;i<100&&started.status.code!=='READY';i++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(started.status.code,'READY');
    assert.equal(started.server.address().port,port);
    assert.equal(attempts,2);assert.equal(prepared,1);
    assert.equal((await fetch('http://127.0.0.1:'+port+'/health')).status,200);
  }finally{await started.shutdown()}
  assert.equal(closed,1);
});


test('group therapy diagnostics are separate from liveness and return only integration status',async()=>{
 const fake=fakeServices();
 const status={enabled:true,status:'retrying',lastSuccessfulSyncAt:'2026-01-01T00:00:00.000Z',lastError:'scheduleFileMissing'};
 fake.groupTherapy={diagnostics:async()=>status};
 const server=createNextStandApp(fake,{env}).listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const root='http://127.0.0.1:'+server.address().port;
 try{
  assert.deepEqual(await (await fetch(root+'/__group-therapy-health')).json(),{ok:true,...status});
  fake.groupTherapy.diagnostics=async()=>{throw Error('private path')};
  const failed=await fetch(root+'/__group-therapy-health');
  assert.equal(failed.status,503);assert.deepEqual(await failed.json(),{ok:false,status:'unavailable'});
  assert.equal((await fetch(root+'/health')).status,200);
 }finally{await new Promise(resolve=>server.close(resolve))}
});


test('transient PostgreSQL schema lock and connection loss retry the entire protected startup on the same port',async()=>{
 let connects=0,prepares=0,verifies=0,closed=0,services=0;
 const stand=await startIsolatedStand({...env,PORT:'0'},{startupRetryMs:5,
  connect:async()=>{connects++;return {sql:{},driver:{close:async()=>{closed++;}}}},
  prepareChildSchema:async()=>{if(++prepares===1)throw Object.assign(Error('synthetic lock'),{code:'55P03'});},
  verifyChildSchema:async()=>{if(++verifies===1)throw Object.assign(Error('synthetic disconnected'),{code:'08006'});},
  makeServices:()=>{services++;return fakeServices();}});
 try{
  if(!stand.server.listening)await new Promise(r=>stand.server.once('listening',r));
  const port=stand.server.address().port;await stand.initialize;
  for(let i=0;i<100&&stand.status.code!=='READY';i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(stand.status.code,'READY');assert.equal(stand.server.address().port,port);
  assert.equal(connects,3);assert.equal(prepares,3);assert.equal(verifies,2);assert.equal(services,1);assert.equal(closed,2);
  assert.equal((await fetch('http://127.0.0.1:'+port+'/health')).status,200);
 }finally{await stand.shutdown();}assert.equal(closed,3);
});

test('permanent schema errors remain unready and never loop or construct protected services',async()=>{
 let connects=0,closed=0,services=0;
 const stand=await startIsolatedStand({...env,PORT:'0'},{startupRetryMs:5,
  connect:async()=>{connects++;return {sql:{},driver:{close:async()=>{closed++;}}}},
  prepareChildSchema:async()=>{throw Object.assign(Error('synthetic missing column'),{code:'42703'});},
  makeServices:()=>{services++;return fakeServices();}});
 try{
  await stand.initialize;await new Promise(r=>setTimeout(r,35));
  assert.equal(stand.status.code,'CURRENT_CHILD_SCHEMA_NOT_READY');assert.equal(connects,1);assert.equal(closed,1);assert.equal(services,0);
 }finally{await stand.shutdown();}assert.equal(closed,1);
});
