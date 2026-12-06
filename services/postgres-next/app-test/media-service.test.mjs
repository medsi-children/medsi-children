import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {Readable} from 'node:stream';
import {createMediaService} from '../app/media-service.mjs';
import {createChatGallery} from '../app/chat-gallery.mjs';

const key='chat/'+'b'.repeat(64)+'.jpg', phone='9991112233', other='9994445566';
function harness({unlinked=false,closed=false}={}) {
  const state={media:new Map(),messages:new Map(),reads:0,generation:'gen1',active:true,parts:new Map(),head:null};
  const sql={begin:async(_opts,fn)=>{
   const tx=async(strings,...values)=>{
    const query=strings.join('?').replace(/\s+/g,' ');
    if(query.includes('FROM parent_profiles'))return [state.active?[{phone10:values[0],child_id:unlinked?'':'child',admission_id:unlinked?'':'adm',profile_generation:state.generation}]:[]];
    if(query.includes('FROM admissions'))return [[{status:closed?'closed':'active'}]];
    if(query.includes('FROM chat_media')){
      const row=state.media.get(values[0]);
      return [row?[row]:[]];
    }
    if(query.includes('FROM chat_messages')){
      return [state.messages.get(values[0])||[]];
    }
    if(query.includes('INSERT INTO chat_media')){
      state.media.set(values[0],{file_id:values[0],phone10:values[1],uploaded_at:values[2]});
      return [];
    }
    if(query.includes('UPDATE chat_media SET uploaded_at')){state.media.get(values[1]).uploaded_at=values[0];return [];}
    throw Error('Unexpected test query');
   };
   tx.upsert=tx;
   return fn(tx);
  }};
  const storage={configured:true,uploadStream:async({reserve})=>{await reserve?.(key);return {key,mediaType:'image'}},
    getObject:async()=>{state.reads++;return {ContentType:'image/jpeg',
      ContentLength:3,Body:{transformToByteArray:async()=>new Uint8Array([1,2,3])}}}};
  const sessions={verifyWorker:async token=>{
    if(token==='parent')return {role:'parent',phone10:phone,exp:Date.now()+600000};
    if(token==='educator')return {role:'educator',phone10:'',exp:Date.now()+600000};
    return null;
  }};
  const service=createMediaService({sql,storage,sessions,secret:'m'.repeat(64)});
  const response=()=>{
    const res={headers:{},statusCode:200,cookies:[],body:null,
      cookie(name,value,options){this.cookies.push({name,value,options});return this;},
      status(code){this.statusCode=code;return this;},
      json(body){this.body=body;return this;},
      end(body){this.body=body;return this;},
      setHeader(name,value){this.headers[name]=value;return this;}};
    return res;
  };
  return {service,state,response,storage};
}
test('S3 upload binds file identifier to verified active parent phone',async()=>{
  const {service,state,response}=harness();
  const headers={'x-medsi-phone':'8'+phone,'x-medsi-chat-session':'parent',
    'x-medsi-upload-id':'random-id-0000000001','content-type':'image/jpeg',
    'x-file-name':'test.jpg'};
  const req={headers:{'content-length':'123'},get:k=>headers[k.toLowerCase()]};
  const res=response();
  await service.upload(req,res);
  assert.equal(res.body.ok,true);
  assert.equal(state.media.get('s3:'+key).phone10,phone);
  assert.equal(res.body.fileId,'s3:'+key);
  const denied=response();
  await service.upload({...req,get:k=>k==='x-medsi-chat-session'?'invalid':req.get(k)},denied);
  assert.equal(denied.statusCode,401);
  assert.equal(denied.body.ok,false);
});
test('media cookies are HttpOnly and cannot reveal another parent chat',async()=>{
  const {service,state,response}=harness();
  const headers={'x-medsi-chat-session':'parent'};
  const issued=response();
  await service.grantCookie({get:k=>headers[k.toLowerCase()]},issued,()=>{});
  const item=issued.cookies[0];
  assert.equal(item.name,'medsi_media_session');
  assert.equal(item.options.httpOnly,true);
  assert.equal(item.options.secure,true);
  assert.equal(item.options.sameSite,'strict');
  assert.equal(service.parseMediaCookie(item.name+'='+item.value).phone10,phone);
  const read=async()=>{const res=response();await service.open({
    params:{key},headers:{cookie:item.name+'='+item.value},get:()=>''},res);return res};
  state.messages.set('s3:'+key,[{phone10:other,status:'active'}]);
  let result=await read();
  assert.equal(result.statusCode,404);
  assert.equal(state.reads,0);
  state.messages.set('s3:'+key,[{phone10:phone,status:'active'}]);
  result=await read();
  assert.equal(result.statusCode,200);
  assert.deepEqual([...result.body],[1,2,3]);
  assert.equal(result.headers['cache-control'],'private, no-store');
});


test('unlinked registered chat supports photo uploads for parent and educator; closed admission stays denied',async()=>{
  for(const token of ['parent','educator']){
    const {service,state,response}=harness({unlinked:true});
    const headers={'x-medsi-phone':phone,'x-medsi-chat-session':token,
      'x-medsi-upload-id':'unlinked-photo-001','content-type':'image/jpeg','x-file-name':'synthetic.jpg'};
    const res=response();
    await service.upload({headers:{'content-length':'123'},get:k=>headers[k.toLowerCase()]},res);
    assert.equal(res.statusCode,200);assert.equal(res.body.ok,true);
    assert.equal(state.media.get('s3:'+key).phone10,phone);
  }
  const {service,state,response}=harness({closed:true});
  const headers={'x-medsi-phone':phone,'x-medsi-chat-session':'parent'};
  const denied=response();
  await service.upload({headers:{'content-length':'123'},get:k=>headers[k.toLowerCase()]},denied);
  assert.equal(denied.statusCode,401);assert.equal(state.media.size,0);
});

test('private media in an active gallery stays accessible to its parent only',async()=>{
  const {service,state,response}=harness();
  const cookie=response();await service.grantCookie({get:k=>k==='x-medsi-chat-session'?'parent':''},cookie,()=>{});
  const credentials=cookie.cookies[0];
  const gallery=createChatGallery([
    {fileId:'s3:'+key,type:'image'},
    {fileId:'s3:chat/'+ 'c'.repeat(64)+'.jpg',type:'image'}
  ]);
  const open=async()=>{const res=response();await service.open({
    params:{key},headers:{cookie:credentials.name+'='+credentials.value},get:()=>''},res);return res};
  state.messages.set('gallery',[{phone10:other,status:'active',file_id:gallery}]);
  assert.equal((await open()).statusCode,404);
  state.messages.set('gallery',[{phone10:phone,status:'active',file_id:gallery}]);
  assert.equal((await open()).statusCode,200);
  state.messages.set('gallery',[{phone10:phone,status:'deleted',file_id:gallery}]);
  assert.equal((await open()).statusCode,404);
});

test('cached gallery previews still require current message ownership',async()=>{
  const {service,state,response,storage}=harness();
  const bytes=await sharp({create:{width:1600,height:1200,channels:3,background:'#123456'}}).jpeg().toBuffer();
  storage.getObject=async()=>{state.reads++;return {ContentType:'image/jpeg',ContentLength:bytes.length,Body:Readable.from([bytes])};};
  const issued=response();
  await service.grantCookie({get:()=> 'parent'},issued,()=>{});
  const cookie=issued.cookies[0];
  const read=async()=>{const res=response();await service.open({
    params:{key},query:{variant:'preview'},headers:{cookie:cookie.name+'='+cookie.value},get:()=>''
  },res);return res;};
  state.messages.set('s3:'+key,[{phone10:phone,status:'active'}]);
  const first=await read();
  assert.equal(first.statusCode,200);
  assert.equal((await sharp(first.body).metadata()).width,640);
  assert.equal(first.headers['cache-control'],'private, no-store');
  await read();assert.equal(state.reads,1);
  state.messages.set('s3:'+key,[{phone10:other,status:'active'}]);
  assert.equal((await read()).statusCode,404);
  assert.equal(state.reads,1);
});

test('large videos use authenticated resumable parts and confirm the final object before publication',async()=>{
  const {service,state,response,storage}=harness();
  const MiB=1024*1024,length=25*MiB;
  let starts=0,completes=0,objectKey='';
  Object.assign(storage,{
    mediaDefinition:type=>type==='video/mp4'?{mediaType:'video',extension:'.mp4'}:null,
    videoHead:async()=>state.head,
    beginVideoUpload:async({key})=>{starts++;objectKey=key;return 'multipart-fixture'},
    videoParts:async()=>[...state.parts.values()],
    putVideoPart:async({number,body})=>state.parts.set(number,{number,size:body.length,etag:'etag-'+number}),
    completeVideoUpload:async({parts})=>{
      completes++;state.head={length:parts.reduce((n,p)=>n+p.size,0),contentType:'video/mp4'};
    }
  });
  async function request(action,extras={},size=0,token='educator'){
    const headers={'x-medsi-phone':phone,'x-medsi-chat-session':token,
      'x-medsi-upload-action':action,'content-type':'video/mp4',
      'x-medsi-upload-id':'video-fixture-001','x-medsi-upload-size':String(length),...extras};
    const req=Readable.from(size?[Buffer.alloc(size)]:[]);
    req.headers={'content-length':String(size)};
    req.get=k=>headers[k.toLowerCase()];
    const res=response();await service.upload(req,res);return res;
  }
  assert.equal((await request('init',{'x-medsi-upload-size':String(101*MiB)},0,'parent')).statusCode,413);
  assert.equal((await request('init',{'x-medsi-upload-size':String(501*MiB)})).statusCode,413);
  assert.equal((await request('init',{'content-type':'image/jpeg'})).statusCode,415);
  const init=await request('init',{},0,'parent');assert.equal(init.statusCode,200);assert.equal(init.body.partBytes,8*MiB);
  assert.equal(init.body.fileId,undefined);
  const fileId='s3:'+objectKey;
  assert.ok(Number(state.media.get(fileId).uploaded_at)<0);
  const ticket={'x-medsi-upload-ticket':init.body.ticket};
  assert.equal((await request('part',{...ticket,'x-medsi-part-number':'1'},MiB)).statusCode,400);
  assert.equal((await request('part',{...ticket,'x-medsi-part-number':'1'},8*MiB,'parent')).statusCode,200);
  assert.equal((await request('complete',ticket)).statusCode,409);assert.equal(completes,0);
  const resumed=await request('init');
  assert.deepEqual(resumed.body.parts,[1]);assert.equal(starts,2);
  assert.equal((await request('part',{'x-medsi-upload-ticket':resumed.body.ticket+'x','x-medsi-part-number':'2'},8*MiB)).statusCode,400);
  for(const [number,size] of [[2,8*MiB],[3,8*MiB],[4,MiB]]){
    assert.equal((await request('part',{...ticket,'x-medsi-part-number':String(number)},size)).statusCode,200);
  }
  const completed=await request('complete',ticket,0,'parent');
  assert.equal(completed.body.fileId,fileId);
  assert.equal(completes,1);assert.ok(Number(state.media.get(fileId).uploaded_at)>0);
  assert.equal((await request('complete',ticket)).body.fileId,fileId);
  assert.equal((await request('init')).body.fileId,fileId);
  assert.equal(completes,1);
  state.generation='gen2';assert.equal((await request('complete',ticket)).statusCode,401);
});

test('voice upload uses the private chat ownership record and enforces a smaller size limit',async()=>{
  const {service,state,response,storage}=harness();
  const voiceKey='chat/'+'c'.repeat(64)+'.m4a';
  storage.uploadStream=async({reserve,contentType})=>{
    assert.equal(contentType,'audio/mp4');await reserve(voiceKey);
    return {key:voiceKey,mediaType:'audio'};
  };
  const headers={'x-medsi-phone':phone,'x-medsi-chat-session':'parent','x-medsi-upload-id':'synthetic-voice-001','content-type':'audio/mp4'};
  const req={headers:{'content-length':'123'},get:k=>headers[k.toLowerCase()]};
  const res=response();await service.upload(req,res);
  assert.equal(res.body.type,'audio');assert.equal(res.body.fileId,'s3:'+voiceKey);
  assert.equal(state.media.get('s3:'+voiceKey).phone10,phone);
  const oversized=response();await service.upload({...req,headers:{'content-length':String(21*1024*1024)}},oversized);
  assert.equal(oversized.statusCode,413);
});
