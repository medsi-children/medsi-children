const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'chat-overlay', 'transport.js'), 'utf8');

function transport(fetch, provider, timerHooks={}) {
  const window = { location: { origin: 'https://example.test' } };
  if (provider) window.MedsiEducatorSession = provider;
  const document = {
    getElementById: () => null,
    createElement: () => ({}),
    querySelectorAll: () => [],
    addEventListener: () => {},
    documentElement: {},
    head: { appendChild: () => {} }
  };
  class MutationObserver { observe() {} }
  vm.runInNewContext(source, {
    window, document, fetch, MutationObserver, AbortController,
    setTimeout:timerHooks.setTimeout||setTimeout,clearTimeout:timerHooks.clearTimeout||clearTimeout,
    crypto: { randomUUID: () => 'one-send-id' }
  });
  return window.MedsiOverlayTransport;
}

test('educator reads use the current session even when an open screen holds an older one', async () => {
  const keys=[];
  const chat=transport(async(_url,options)=>{keys.push(options.headers['X-Medsi-Chat-Session']);return {ok:true,status:200,json:async()=>({ok:true,parents:[]})}},
    {get:async()=>({token:'current-key'}),renew:async()=>{throw new Error('Unexpected renewal')}});
  await chat.parents({token:'old-screen-key',expiresAt:1});
  assert.deepEqual(keys,['current-key']);
});

test('a rejected educator key is renewed once and the same operation is retried', async () => {
  const keys=[],ids=[];let renewals=0;
  const chat=transport(async(_url,options)=>{
    keys.push(options.headers['X-Medsi-Chat-Session']);ids.push(JSON.parse(options.body).clientMessageId);
    return keys.length===1?{ok:false,status:401,json:async()=>({ok:false,code:'SESSION_EXPIRED'})}
      :{ok:true,status:200,json:async()=>({ok:true})};
  },{get:async()=>({token:'rejected'}),renew:async token=>{assert.equal(token,'rejected');renewals++;return {token:'renewed'}}});
  await chat.sendMessage({token:'old-screen-key'},'educator','0000000000',{type:'text',text:'Synthetic'});
  assert.deepEqual(keys,['rejected','renewed']);assert.equal(renewals,1);assert.equal(ids[0],ids[1]);
});

test('an unavailable educator authorization never causes an endless renewal loop', async () => {
  let renewals=0,calls=0;
  const chat=transport(async()=>{calls++;return {ok:false,status:401,json:async()=>({ok:false,message:'Denied'})}},
    {get:async()=>({token:'rejected'}),renew:async()=>{renewals++;return {token:'still-rejected'}}});
  await assert.rejects(chat.parents({token:'old'}),/Denied/);
  assert.equal(renewals,1);assert.equal(calls,2);
});

test('simultaneous educator session renewals share one authorization request', async () => {
  const full=fs.readFileSync(path.join(__dirname,'..','tutors','full-web.js'),'utf8');
  const helper=full.slice(full.indexOf('  function requestFreshD1()'),full.indexOf('  function scheduleD1Warm()'));
  let calls=0,resolve;
  const context={staffPreview:false,requireCurrentTeam(){},checkTeamRole:()=>true,callApi:async()=>{calls++;return new Promise(r=>{resolve=r})},extractD1:x=>x.d1Session,saveAuth(){},tutorToken:'synthetic',authReady:true,d1RefreshPromise:null};
  vm.runInNewContext(helper+';globalThis.renew=requestFreshD1;',context);
  const first=context.renew(),second=context.renew();
  assert.equal(first,second);assert.equal(calls,1);
  resolve({d1Session:{token:'renewed'}});await Promise.all([first,second]);
});

test('only educator text receives conservative punctuation spacing', async () => {
  const requests = [];
  const chat = transport(async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  });
  const raw = 'Первое , второе. Третье ,четвёртое\nПятое .Шестое ( интересное )';
  const fixed = 'Первое, второе. Третье, четвёртое\nПятое. Шестое (интересное)';
  assert.equal(chat.normalizeEducatorText(raw), fixed);
  assert.equal(chat.normalizeEducatorText(fixed), fixed);
  for (const sample of ['Первое , Второе', 'Первое ,Второе', 'Первое,Второе', 'Первое . Второе', 'Первое .Второе', 'Первое.Второе']) {
    assert.equal(chat.normalizeEducatorText(sample), sample.includes(',') ? 'Первое, Второе' : 'Первое. Второе');
  }
  assert.equal(chat.normalizeEducatorText('Книжки ( интересные), раскраски ( милые ) и (  вложенные ( детали )  ).'),
    'Книжки (интересные), раскраски (милые) и (вложенные (детали)).');
  assert.equal(chat.normalizeEducatorText('Ссылка: https://example.test/(путь) и строка ( \nтекст\n)'),
    'Ссылка: https://example.test/(путь) и строка (\nтекст\n)');
  assert.equal(chat.normalizeEducatorText('В 17:00, 09.10.2026 — 3.14 и 1,5; т.д. А.С. https://example.test/путь,текст'),
    'В 17:00, 09.10.2026 — 3.14 и 1,5; т.д. А.С. https://example.test/путь,текст');

  await chat.sendMessage({ token: 'session' }, 'educator', '9991112233', { type: 'text', text: raw });
  await chat.sendMessage({ token: 'session' }, 'parent', '9991112233', { type: 'text', text: raw });
  await chat.sendMessage({ token: 'session' }, 'educator', '9991112233', { type: 'video', text: raw, fileId: 'video-id' });
  await chat.edit({ token: 'session' }, 'educator', 'message-1', raw);
  await chat.edit({ token: 'session' }, 'parent', 'message-2', raw);
  assert.deepEqual(requests.map(request => request.text), [fixed, raw, raw, fixed, raw]);
});

test('a lost send response retries the same message id', async () => {
  const requests = [];
  const chat = transport(async (_url, options) => {
    requests.push(JSON.parse(options.body));
    if (requests.length === 1) throw new TypeError('VPN disconnected');
    return { ok: true, status: 200, json: async () => ({ ok: true, message: { messageKey: 'saved' } }) };
  });
  const result = await chat.sendMessage({ token: 'session' }, 'parent', '9991112233', { type: 'text', text: 'Привет' });
  assert.equal(result.message.messageKey, 'saved');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].clientMessageId, 'one-send-id');
  assert.deepEqual(requests[0], requests[1]);
});

test('an access denial is not retried', async () => {
  let calls = 0;
  const chat = transport(async () => {
    calls += 1;
    return { ok: false, status: 403, json: async () => ({ ok: false, message: 'Forbidden' }) };
  });
  await assert.rejects(chat.sendMessage({ token: 'session' }, 'parent', '9991112233', { type: 'text', text: 'Привет' }), /Forbidden/);
  assert.equal(calls, 1);
});

test('a temporary Timeweb gateway error gets one more attempt', async () => {
  let calls = 0;
  const chat = transport(async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 502, json: async () => ({ ok: false, code: 'UPSTREAM_UNAVAILABLE' }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, message: { messageKey: 'saved' } }) };
  });
  const result = await chat.sendMessage({ token: 'session' }, 'parent', '9991112233', { type: 'text', text: 'Привет' });
  assert.equal(result.message.messageKey, 'saved');
  assert.equal(calls, 2);
});

test('other writes remain single-attempt operations', async () => {
  let calls = 0;
  const chat = transport(async () => { calls += 1; throw new TypeError('network failed'); });
  await assert.rejects(chat.markRead({ token: 'session' }, 'parent', '9991112233'));
  assert.equal(calls, 1);
});

test('a lost report receipt retries the identical report and submission id', async () => {
  const requests=[];
  const chat=transport(async(_url,options)=>{
    const payload=JSON.parse(options.body);requests.push(payload);
    if(requests.length===1)throw new TypeError('VPN disconnected after save');
    return {ok:true,status:200,json:async()=>({ok:true,accepted:true,submissionId:payload.submissionId})};
  });
  const payload={reportType:'morning',text:'Лена — Синтетический текст.',submissionId:'report_synthetic_retry'};
  const receipt=await chat.reportSubmit({token:'session'},payload);
  assert.equal(receipt.submissionId,payload.submissionId);
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0],requests[1]);
});


test('psychologist single-attempt report write does not silently resend through a second route', async () => {
  const requests=[];
  const chat=transport(async (url, options) => {
    requests.push({url,body:JSON.parse(options.body)});
    throw new TypeError('VPN disconnected');
  });
  const payload={reportType:'psychology',text:'Вымышленный текст.',submissionId:'report_one_timeweb_123'};
  await assert.rejects(chat.reportSubmit({token:'session'},payload,{retryTransientWrite:false}));
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,'https://example.test/lab/report-submit');
  assert.equal(requests[0].body.submissionId,payload.submissionId);
});

test('psychology uses a shorter Timeweb write deadline while educator keeps 35 seconds',async()=>{
  const delays=[];
  const timers={setTimeout:(_callback,ms)=>{delays.push(ms);return 1},clearTimeout(){}};
  const chat=transport(async(_url,options)=>({
    ok:true,status:200,
    json:async()=>({ok:true,accepted:true,submissionId:JSON.parse(options.body).submissionId})
  }),null,timers);
  const payload={reportType:'psychology',text:'Вымышленный текст.',submissionId:'report_timeout_ci_123'};
  await chat.reportSubmit({token:'synthetic'},payload,{retryTransientWrite:false,writeTimeoutMs:15000});
  await chat.reportSubmit({token:'synthetic'},{...payload,reportType:'morning'});
  assert.deepEqual(delays,[15000,35000]);
});

test('educator uploads 500 MiB videos in bounded parts and retries only a failed part',async()=>{
  const MiB=1024*1024, size=25*MiB, calls=[],progress=[];
  let failed=false;
  const chat=transport(async(_url,opts)=>{
    const action=opts.headers['X-Medsi-Upload-Action'];
    const part=Number(opts.headers['X-Medsi-Part-Number']||0);
    calls.push([action,part,opts.body?.size||0]);
    if(action==='init')return {ok:true,status:200,json:async()=>({ok:true,ticket:'ticket',partBytes:8*MiB,parts:[1]})};
    if(action==='part'&&part===2&&!failed){failed=true;throw new Error('temporary network loss')}
    if(action==='complete')return {ok:true,status:200,json:async()=>({ok:true,fileId:'s3:chat/fixture.mp4',type:'video',url:'/media/s3/fixture'})};
    return {ok:true,status:200,json:async()=>({ok:true})};
  },{get:async()=>({token:'educator'}),renew:async()=>{throw Error('unexpected renewal')}},{
    setTimeout:(fn,ms)=>{if(ms<10000)fn();return 1},clearTimeout(){}
  });
  const file={size,type:'video/mp4',name:'synthetic.mp4',slice:(start,end)=>({size:end-start})};
  assert.equal(chat.maxVideoUploadBytes,500*MiB);
  const result=await chat.upload({token:'educator'},'9991112233',file,(bytes,total)=>progress.push([bytes,total]));
  assert.equal(result.fileId,'s3:chat/fixture.mp4');
  assert.deepEqual(calls,[['init',0,0],['part',2,8*MiB],['part',2,8*MiB],['part',3,8*MiB],['part',4,MiB],['complete',0,0]]);
  assert.deepEqual(progress,[[8*MiB,size],[16*MiB,size],[24*MiB,size],[25*MiB,size]]);
  await assert.rejects(chat.upload({token:'educator'},'9991112233',{...file,size:501*MiB}),/500 МБ/);
  const parent=transport(async()=>{throw Error('network should not be used')});
  await assert.rejects(parent.upload({token:'parent'},'9991112233',{...file,size:101*MiB}),/100 МБ/);
});
test('multipart initialization failure keeps the former direct-upload path for supported file sizes',async()=>{
  const calls=[],MiB=1024*1024;
  const chat=transport(async(_url,opts)=>{
    calls.push(opts.headers['X-Medsi-Upload-Action']||'direct');
    if(calls.at(-1)==='init')return {ok:false,status:411,json:async()=>({ok:false,code:'UPLOAD_LENGTH_REQUIRED'})};
    return {ok:true,status:200,json:async()=>({ok:true,fileId:'s3:chat/fixture.mp4',type:'video'})};
  },{get:async()=>({token:'educator'})});
  await chat.upload({token:'educator'},'9991112233',{size:30*MiB,type:'video/mp4',name:'test.mp4'});
  assert.deepEqual(calls,['init','direct']);
});

test('preview never renews as a normal employee session',async()=>{
 const full=fs.readFileSync(path.join(__dirname,'..','tutors','full-web.js'),'utf8');
 const helper=full.slice(full.indexOf('  function requestFreshD1()'),full.indexOf('  function scheduleD1Warm()'));
 const context={staffPreview:true,callApi:async()=>{throw Error('Must not contact ordinary login')},tutorToken:'preview-token',authReady:true,d1RefreshPromise:null};
 vm.runInNewContext(helper+';globalThis.renew=requestFreshD1;',context);
 await assert.rejects(context.renew(),/Время просмотра истекло/);
});

test('parent video above 20 MiB uses resumable parts while retaining the 100 MiB limit',async()=>{
  const MiB=1024*1024,calls=[];
  const chat=transport(async(_url,opts)=>{
    const action=opts.headers['X-Medsi-Upload-Action'];calls.push(action);
    if(action==='init')return {ok:true,status:200,json:async()=>({ok:true,ticket:'fixture',partBytes:8*MiB,parts:[1]})};
    if(action==='part')return {ok:true,status:200,json:async()=>({ok:true})};
    if(action==='complete')return {ok:true,status:200,json:async()=>({ok:true,type:'video',fileId:'s3:chat/fixture.mp4'})};
    throw Error('Unexpected direct upload');
  });
  const result=await chat.upload({token:'parent'},'9991112233',{type:'video/mp4',name:'synthetic.mp4',size:25*MiB,slice:(start,end)=>({size:end-start})});
  assert.equal(result.type,'video');
  assert.deepEqual(calls,['init','part','part','part','complete']);
});

test('small video retries silently with the same upload ID and confirms progress only on success',async()=>{
  const ids=[],progress=[];let calls=0;
  const chat=transport(async(_url,opts)=>{
    ids.push(opts.headers['X-Medsi-Upload-Id']);calls++;
    if(calls<3)throw new TypeError('temporary network loss');
    return {ok:true,status:200,json:async()=>({ok:true,type:'video',fileId:'s3:chat/synthetic.mp4'})};
  },null,{setTimeout:(fn,ms)=>{if(ms<10000)fn();return 1},clearTimeout(){}});
  const file={type:'video/mp4',name:'synthetic.mp4',size:1024};
  await chat.upload({token:'synthetic'},'9991112233',file,(bytes,total)=>progress.push([bytes,total]));
  assert.equal(calls,3);assert.equal(new Set(ids).size,1);assert.deepEqual(progress,[[1024,1024]]);
});
