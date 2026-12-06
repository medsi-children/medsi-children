import {pipeline} from 'node:stream/promises';
import {createMediaPreviews} from './media-previews.mjs';
import {parseChatGallery} from './chat-gallery.mjs';
import {isStaff} from './session-auth.mjs';
import permissions from '../../../tutors/staff-permissions.js';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';

const MAX_UPLOAD_BYTES=100*1024*1024,MAX_AUDIO_BYTES=20*1024*1024;
const MAX_VIDEO_BYTES=500*1024*1024,PART_BYTES=8*1024*1024;
const VIDEO_MIN_BYTES=20*1024*1024,VIDEO_TICKET_AGE=24*60*60*1000;
const ABANDONED_AGE=48*60*60*1000;
const VIDEO_KEY=/^chat\/large-[a-f0-9]{64}\.[a-z0-9]{2,5}$/;
const MAX_COOKIE_AGE=20*60*1000;
const PHONE=/^\d{10}$/;
const UPLOAD_ID=/^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;
const KEY=/^(?:chat\/[a-f0-9]{64}\.[a-z0-9]{2,5}|chat\/[A-Za-z0-9._-]{8,180}|[a-f0-9-]{36}\.[a-z0-9]{2,5})$/;
export const isChatMediaKey=key=>typeof key==='string'&&KEY.test(key);
const COOKIE='medsi_media_session';
const sha=(v)=>createHash('sha256').update(v).digest('hex');
const uint=(n)=>BigInt(n);

function safeEq(a,b) {
  const left=Buffer.from(String(a||'')),right=Buffer.from(String(b||''));
  return left.length===right.length && timingSafeEqual(left,right);
}
function cookieValue(cookieString) {
  const chunk=String(cookieString||'').split(';').map(s=>s.trim())
    .find(s=>s.startsWith(COOKIE+'='));
  return chunk?chunk.slice(COOKIE.length+1):'';
}
function parseClaims(value,secret,now) {
  if(!value||value.length>2048)return null;
  const parts=value.split('.');
  if(parts.length!==2||!safeEq(createHmac('sha256',secret).update(parts[0]).digest('base64url'),parts[1]))return null;
  try {
    const claims=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8'));
    if(!claims||claims.exp<=now||claims.exp>now+MAX_COOKIE_AGE+1000 ||
       (claims.role!=='parent'&&!isStaff(claims.role)) ||
       (claims.role==='parent'&&!PHONE.test(claims.phone10)))return null;
    return claims;
  }catch(_){return null;}
}
export function createMediaService({sql,sessions,storage,secret,now=()=>Date.now(),currentChildMode=false}) {
  if(!sql?.begin||!sessions?.verifyWorker||!storage||String(secret||'').length<32) {
    throw new Error('Protected media service requires PostgreSQL, sessions, S3 and signing key.');
  }
  const read=fn=>sql.begin({isolation:'snapshotReadOnly',idempotent:true},fn);
  const write=fn=>sql.begin({isolation:'serializableReadWrite',idempotent:true},fn);

  const preview=createMediaPreviews();

  async function activePhone(tx,phone10) {
    if(currentChildMode){
      const [[profile]]=await tx`SELECT phone10,child_id FROM parent_profiles WHERE phone10=${phone10}`;
      if(!profile)return false;
      if(!String(profile.child_id||'').trim())return true;
      const [[child]]=await tx`SELECT child_id FROM children WHERE child_id=${profile.child_id}`;
      return !!child&&String(child.child_id)===String(profile.child_id);
    }
    const [[profile]]=await tx`SELECT phone10,child_id,admission_id FROM parent_profiles WHERE phone10=${phone10}`;
    if(!profile)return false;
    // Registration opens the chat before clinical matching is complete.
    // Media follows that same chat eligibility, while partial/stale links
    // still require a valid active admission.
    if(!String(profile.child_id||'').trim()&&!String(profile.admission_id||'').trim())return true;
    const [[admission]]=await tx`SELECT status FROM admissions WHERE admission_id=${profile.admission_id}`;
    return admission?.status==='active';
  }
  async function grantCookie(req,res,next) {
    try {
      const token=String(req.get('x-medsi-chat-session')||'');
      const auth=token?await sessions.verifyWorker(token):null;
      if(auth&&(permissions.can(auth.role,'chats')||(auth.role==='parent'&&PHONE.test(auth.phone10)))) {
        const exp=Math.min(Number(auth.exp||0),now()+MAX_COOKIE_AGE);
        if(exp>now()){
          const payload=Buffer.from(JSON.stringify({
            role:auth.role,phone10:auth.role==='parent'?auth.phone10:'',exp,
            ...(auth.teamProfile?{teamProfile:auth.teamProfile,teamVersion:auth.teamVersion}:{})
          })).toString('base64url');
          const signature=createHmac('sha256',secret).update(payload).digest('base64url');
          res.cookie(COOKIE,payload+'.'+signature,{
            maxAge:Math.max(0,exp-now()),path:'/media',secure:true,httpOnly:true,
            sameSite:'strict',priority:'high'
          });
        }
      }
      next();
    }catch(_){next();}
  }
  async function authenticateRequest(req,phone10) {
    const auth=await sessions.verifyWorker(String(req.get('x-medsi-chat-session')||''));
    if(!auth||auth.preview||(auth.role!=='parent'&&!permissions.can(auth.role,'chats'))||
      (auth.role==='parent'&&auth.phone10!==phone10))return null;
    const active=await read(tx=>activePhone(tx,phone10));
    return active?auth:null;
  }
  function videoTicket(claims){
    const body=Buffer.from(JSON.stringify(claims)).toString('base64url');
    return body+'.'+createHmac('sha256',secret).update('video:'+body).digest('base64url');
  }
  function verifyVideoTicket(raw,phone10){
    if(!raw||raw.length>8192)return null;
    const [body,signature,...extra]=raw.split('.');
    if(extra.length||!safeEq(createHmac('sha256',secret).update('video:'+body).digest('base64url'),signature))return null;
    try{
      const ticket=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));
      if(ticket.phone10!==phone10||!VIDEO_KEY.test(ticket.key)||!ticket.uploadId||
         !Number.isSafeInteger(ticket.length)||ticket.length<=VIDEO_MIN_BYTES||ticket.length>MAX_VIDEO_BYTES||
         !Number.isFinite(ticket.exp)||ticket.exp<=now()||ticket.exp>now()+VIDEO_TICKET_AGE||
         storage.mediaDefinition(ticket.contentType)?.mediaType!=='video')return null;
      return ticket;
    }catch{return null;}
  }
  const partLength=(length,number)=>Math.min(PART_BYTES,length-(number-1)*PART_BYTES);
  function confirmedParts(parts,length){
    return parts.filter(p=>Number.isSafeInteger(p.number)&&p.number>=1&&
      p.number<=Math.ceil(length/PART_BYTES)&&p.size===partLength(length,p.number)&&p.etag)
      .sort((a,b)=>a.number-b.number);
  }
  async function profileGeneration(tx,phone10,lock=false){
    const [[profile]]=lock
      ?await tx`SELECT phone10,profile_generation FROM parent_profiles WHERE phone10=${phone10} FOR UPDATE`
      :await tx`SELECT phone10,profile_generation FROM parent_profiles WHERE phone10=${phone10}`;
    if(!profile||!await activePhone(tx,phone10))return null;
    return String(profile.profile_generation||'');
  }
  function videoResult(res,key){
    return res.json({ok:true,type:'video',fileId:'s3:'+key,url:'/media/s3/'+encodeURIComponent(key)});
  }
  async function videoUpload(req,res,phone10,auth,action){
    if(!isStaff(auth.role)&&auth.role!=='parent')return res.status(403).json({ok:false,code:'UNAUTHORIZED'});
    const maxVideoBytes=auth.role==='parent'?MAX_UPLOAD_BYTES:MAX_VIDEO_BYTES;
    if(!storage.beginVideoUpload||!storage.videoHead)return res.status(503).json({ok:false,code:'VIDEO_UNAVAILABLE'});
    try{
      if(action==='init'){
        const length=Number(req.get('x-medsi-upload-size')),rawId=String(req.get('x-medsi-upload-id')||'');
        const contentType=String(req.get('content-type')||'').toLowerCase().split(';')[0].trim();
        const definition=storage.mediaDefinition(contentType);
        if(definition?.mediaType!=='video')return res.status(415).json({ok:false,code:'UNSUPPORTED_MEDIA'});
        if(!Number.isSafeInteger(length)||length<=VIDEO_MIN_BYTES||length>maxVideoBytes)
          return res.status(413).json({ok:false,code:'FILE_TOO_LARGE'});
        if(!UPLOAD_ID.test(rawId))return res.status(400).json({ok:false,code:'INVALID_UPLOAD_ID'});
        // Reserve the private object before transferring bytes. A negative
        // timestamp means pending: chat-store will not publish that object.
        const result=await sql.begin({isolation:'serializableReadWrite'},async tx=>{
          const generation=await profileGeneration(tx,phone10,true);
          if(generation===null)return {denied:true};
          const key='chat/large-'+sha([phone10,generation,rawId,contentType,length].join(' '))+definition.extension;
          const fileId='s3:'+key;
          const [[row]]=await tx`SELECT phone10,uploaded_at FROM chat_media WHERE file_id=${fileId} FOR UPDATE`;
          if(row&&row.phone10!==phone10)throw Error('VIDEO_OWNER_CONFLICT');
          const head=await storage.videoHead(key);
          if(head){
            if(head.length!==length||head.contentType!==contentType)throw Error('VIDEO_OBJECT_MISMATCH');
            await tx.upsert`INSERT INTO chat_media (file_id,phone10,uploaded_at) VALUES (${fileId},${phone10},${uint(now())})`;
            return {key,complete:true};
          }
          if(row&&Number(row.uploaded_at)>0)throw Error('VIDEO_OBJECT_MISSING');
          await tx.upsert`INSERT INTO chat_media (file_id,phone10,uploaded_at) VALUES (${fileId},${phone10},${-uint(now())})`;
          const uploadId=await storage.beginVideoUpload({key,contentType,fileName:String(req.get('x-file-name')||'video')});
          const parts=confirmedParts(await storage.videoParts(key,uploadId),length).map(p=>p.number);
          return {key,parts,ticket:videoTicket({phone10,generation,key,uploadId,length,contentType,exp:now()+VIDEO_TICKET_AGE})};
        });
        if(result.denied)return res.status(401).json({ok:false,code:'UNAUTHORIZED'});
        if(result.complete)return videoResult(res,result.key);
        return res.json({ok:true,ticket:result.ticket,parts:result.parts,partBytes:PART_BYTES});
      }
      const ticket=verifyVideoTicket(String(req.get('x-medsi-upload-ticket')||''),phone10);
      if(!ticket)return res.status(400).json({ok:false,code:'INVALID_VIDEO_TICKET'});
      if(ticket.length>maxVideoBytes)return res.status(413).json({ok:false,code:'FILE_TOO_LARGE'});
      const fileId='s3:'+ticket.key;
      const reserved=async(tx,lock=false)=>{
        if(await profileGeneration(tx,phone10,lock)!==ticket.generation)return null;
        const [[row]]=lock
          ?await tx`SELECT phone10,uploaded_at FROM chat_media WHERE file_id=${fileId} FOR UPDATE`
          :await tx`SELECT phone10,uploaded_at FROM chat_media WHERE file_id=${fileId}`;
        return row?.phone10===phone10?row:null;
      };
      if(action==='part'){
        const number=Number(req.get('x-medsi-part-number')),length=Number(req.headers['content-length']);
        if(!Number.isSafeInteger(number)||number<1||number>Math.ceil(ticket.length/PART_BYTES)||
           length!==partLength(ticket.length,number))
          return res.status(400).json({ok:false,code:'INVALID_VIDEO_PART'});
        const row=await read(tx=>reserved(tx));
        if(!row)return res.status(401).json({ok:false,code:'UNAUTHORIZED'});
        if(Number(row.uploaded_at)>=0)return res.status(409).json({ok:false,code:'VIDEO_ALREADY_COMPLETED'});
        const chunks=[];let bytes=0;
        for await(const chunk of req){
          bytes+=chunk.length;
          if(bytes>length)throw Error('VIDEO_PART_TOO_LARGE');
          chunks.push(chunk);
        }
        if(bytes!==length)throw Error('VIDEO_PART_TRUNCATED');
        await storage.putVideoPart({key:ticket.key,uploadId:ticket.uploadId,number,body:Buffer.concat(chunks,bytes)});
        return res.json({ok:true});
      }
      if(action==='complete'){
        const result=await sql.begin({isolation:'serializableReadWrite'},async tx=>{
          const row=await reserved(tx,true);
          if(!row)return 'denied';
          let head=await storage.videoHead(ticket.key);
          if(!head){
            if(Number(row.uploaded_at)>=0)throw Error('VIDEO_OBJECT_MISSING');
            const parts=confirmedParts(await storage.videoParts(ticket.key,ticket.uploadId),ticket.length);
            if(parts.length!==Math.ceil(ticket.length/PART_BYTES)||!parts.every((part,index)=>part.number===index+1))return 'incomplete';
            // S3 completes atomically; retrying a lost response checks HEAD first.
            await storage.completeVideoUpload({key:ticket.key,uploadId:ticket.uploadId,parts});
            head=await storage.videoHead(ticket.key);
          }
          if(!head||head.length!==ticket.length||head.contentType!==ticket.contentType)throw Error('VIDEO_OBJECT_MISMATCH');
          await tx`UPDATE chat_media SET uploaded_at=${uint(now())} WHERE file_id=${fileId}`;
          return 'ready';
        });
        if(result==='denied')return res.status(401).json({ok:false,code:'UNAUTHORIZED'});
        if(result==='incomplete')return res.status(409).json({ok:false,code:'VIDEO_PARTS_INCOMPLETE'});
        return videoResult(res,ticket.key);
      }
      return res.status(400).json({ok:false,code:'INVALID_VIDEO_ACTION'});
    }catch{
      return res.status(503).json({ok:false,code:'VIDEO_UPLOAD_FAILED',message:'Не удалось загрузить видео. Попробуйте ещё раз.'});
    }
  }
  async function sweepAbandoned(){
    if(!storage.configured||!storage.removeChatObject)return {removed:0};
    const cutoff=now()-ABANDONED_AGE;
    // Keep historical or imported objects unless they are registered uploads
    // and no message (including galleries and deleted messages) refers to them.
    const [rows]=await read(tx=>tx`SELECT m.file_id FROM chat_media m
      WHERE m.file_id LIKE 's3:chat/%' AND
        ((m.uploaded_at>0 AND m.uploaded_at<${uint(cutoff)}) OR
         (m.uploaded_at<0 AND m.uploaded_at> ${-uint(cutoff)}))
        AND NOT EXISTS (SELECT 1 FROM chat_messages c WHERE c.file_id=m.file_id OR
          (c.type='gallery' AND POSITION(('"' || m.file_id || '"') IN c.file_id)>0))
      ORDER BY ABS(m.uploaded_at) LIMIT 20`);
    let removed=0;
    for(const {file_id:fileId} of rows){
      const key=String(fileId||'').slice(3);
      if(!isChatMediaKey(key))continue;
      const deleted=await sql.begin({isolation:'serializableReadWrite'},async tx=>{
        const [[row]]=await tx`SELECT phone10,uploaded_at FROM chat_media WHERE file_id=${fileId} FOR UPDATE`;
        if(!row||!Number(row.uploaded_at)||Math.abs(Number(row.uploaded_at))>=cutoff)return false;
        const [references]=await tx`SELECT phone10 FROM chat_messages WHERE file_id=${fileId}
          OR (type='gallery' AND POSITION(${JSON.stringify(fileId)} IN file_id)>0)`;
        if(references.length)return false;
        if(!await storage.removeChatObject(key))throw Error('MEDIA_CLEANUP_FAILED');
        await tx`DELETE FROM chat_media WHERE file_id=${fileId}`;
        return true;
      });
      if(deleted)removed++;
    }
    // An initiation response or DB commit can be lost. Abort only stale
    // incomplete multipart sessions under our private chat prefix.
    if(storage.videoUploads&&storage.abortVideoUpload){
      const uploads=await storage.videoUploads('chat/');
      for(const item of uploads.slice(0,1000)){
        if(Number(new Date(item.initiated))>0&&Number(new Date(item.initiated))<cutoff){
          // A user may have resumed an old multipart session recently.
          const [[owner]]=await read(tx=>tx`SELECT uploaded_at FROM chat_media WHERE file_id=${'s3:'+item.key}`);
          if(!owner||Math.abs(Number(owner.uploaded_at))<cutoff)
            await storage.abortVideoUpload(item.key,item.uploadId);
        }
      }
    }
    return {removed};
  }
  async function upload(req,res) {
    const phone10=String(req.get('x-medsi-phone')||'').replace(/\D/g,'').slice(-10);
    const auth=PHONE.test(phone10)?await authenticateRequest(req,phone10):null;
    if(!auth){
      return res.status(401).json({ok:false,code:'UNAUTHORIZED'});
    }
    if(!storage.configured)return res.status(503).json({ok:false,code:'S3_NOT_CONFIGURED'});
    const action=String(req.get('x-medsi-upload-action')||'');
    if(action)return videoUpload(req,res,phone10,auth,action);
    const length=Number(req.headers['content-length']);
    if(!Number.isSafeInteger(length)||length<=0)return res.status(411).json({ok:false,code:'UPLOAD_LENGTH_REQUIRED'});
    const audio=/^audio\//i.test(String(req.get('content-type')||''));
    if(length>(audio?MAX_AUDIO_BYTES:MAX_UPLOAD_BYTES))return res.status(413).json({ok:false,code:'FILE_TOO_LARGE'});
    const rawId=String(req.get('x-medsi-upload-id')||'');
    if(!UPLOAD_ID.test(rawId))return res.status(400).json({ok:false,code:'INVALID_UPLOAD_ID'});
    try{
      const generation=await read(tx=>profileGeneration(tx,phone10));
      if(generation===null)return res.status(401).json({ok:false,code:'UNAUTHORIZED'});
      const scopedId=sha([phone10,generation,rawId].join('\0'));
      const result=await storage.uploadStream({
        body:req,contentType:String(req.get('content-type')||''),
        contentLength:length,fileName:String(req.get('x-file-name')||'attachment'),
        uploadId:scopedId,
        reserve:key=>write(async tx=>{
          if(await profileGeneration(tx,phone10,true)!==generation)throw Error('MEDIA_SESSION_CLOSED');
          const fileId='s3:'+key;
          const [[existing]]=await tx`SELECT phone10,uploaded_at FROM chat_media WHERE file_id=${fileId} FOR UPDATE`;
          if(existing&&existing.phone10!==phone10)throw Error('Media owner conflict.');
          if(!existing||Number(existing.uploaded_at)<0)
            await tx.upsert`INSERT INTO chat_media (file_id,phone10,uploaded_at)
              VALUES (${fileId},${phone10},${-uint(now())})`;
        })
      });
      const fileId='s3:'+result.key;
      const registered=await write(async tx=>{
        if(await profileGeneration(tx,phone10,true)!==generation)return false;
        const [[existing]]=await tx`SELECT phone10 FROM chat_media WHERE file_id=${fileId} FOR UPDATE`;
        if(existing&&existing.phone10!==phone10)throw new Error('Media owner conflict.');
        await tx.upsert`INSERT INTO chat_media (file_id,phone10,uploaded_at)
          VALUES (${fileId},${phone10},${uint(now())})`;
        return true;
      });
      if(!registered){
        // The recipient was removed during the transfer. Its generation-scoped
        // object cannot belong to a newly registered profile.
        const [references]=await read(tx=>tx`SELECT phone10 FROM chat_messages WHERE file_id=${fileId}
          OR (type='gallery' AND POSITION(${JSON.stringify(fileId)} IN file_id)>0)`);
        if(!references.length&&storage.removeChatObject)await storage.removeChatObject(result.key);
        return res.status(401).json({ok:false,code:'UNAUTHORIZED'});
      }
      return res.json({ok:true,type:result.mediaType,fileId,
        url:'/media/s3/'+encodeURIComponent(result.key)});
    }catch(error){
      const invalid=error?.code==='UNSUPPORTED_MEDIA';
      return res.status(invalid?415:503).json({ok:false,
        code:invalid?'UNSUPPORTED_MEDIA':'UPLOAD_FAILED',
        message:invalid?'Допускаются только фото, видео и голосовые сообщения.':'Не удалось загрузить файл.'});
    }
  }
  async function open(req,res) {
    const started=Date.now();
    const claims=parseClaims(cookieValue(req.headers.cookie),secret,now());
    const key=String(req.params.key||'');
    if(!claims||!isChatMediaKey(key)||!storage.configured)return res.status(404).end();
    if(isStaff(claims.role)&&(!permissions.can(claims.role,'chats')||(sessions.authorizeStaffGrant&&!await sessions.authorizeStaffGrant(claims))))return res.status(404).end();
    const fileId='s3:'+key;
    const allowed=await read(async tx=>{
      const [messages]=await tx`SELECT phone10,status FROM chat_messages
        WHERE file_id=${fileId}`;
      const relevant=messages.filter(m=>m.status==='active'&&
        (isStaff(claims.role)||m.phone10===claims.phone10));
      for(const row of relevant) {
        if(await activePhone(tx,row.phone10))return true;
      }
      // Gallery media is stored as a validated item list inside one
      // message. Match the entire JSON string and independently validate
      // membership before authorizing any individual S3 object.
      const [groups]=await tx`SELECT phone10,status,file_id FROM chat_messages
        WHERE type=${'gallery'} AND POSITION(${JSON.stringify(fileId)} IN file_id)>0`;
      for(const row of groups){
        if(row.status!=='active'||(!isStaff(claims.role)&&row.phone10!==claims.phone10))continue;
        const items=parseChatGallery(row.file_id);
        if(items?.some(item=>item.fileId===fileId)&&await activePhone(tx,row.phone10))return true;
      }
      return false;
    });
    if(!allowed)return res.status(404).end();
    const authMs=Date.now()-started;
    try{
      if(req.query?.variant==='preview'){
        const buffer=await preview(key,signal=>storage.getObject(key,undefined,signal));
        res.setHeader('server-timing','auth;dur='+authMs+',preview;dur='+(Date.now()-started-authMs));
        res.setHeader('content-type','image/jpeg');
        res.setHeader('content-length',String(buffer.length));
        res.setHeader('cache-control','private, no-store');
        res.setHeader('x-content-type-options','nosniff');
        return res.status(200).end(buffer);
      }
      const object=await storage.getObject(key,req.get('range')||undefined);
      res.setHeader('server-timing','auth;dur='+authMs+',s3;dur='+(Date.now()-started-authMs));
      if(object.ContentType)res.setHeader('content-type',object.ContentType);
      if(object.ContentDisposition)res.setHeader('content-disposition',object.ContentDisposition);
      if(object.ContentLength!=null)res.setHeader('content-length',String(object.ContentLength));
      if(object.ContentRange)res.setHeader('content-range',object.ContentRange);
      res.setHeader('cache-control','private, no-store');
      res.setHeader('accept-ranges',object.AcceptRanges||'bytes');
      res.setHeader('x-content-type-options','nosniff');
      res.status(object.ContentRange?206:200);
      if(object.Body&&typeof object.Body.pipe==='function'){
        await pipeline(object.Body,res);
      }else if(object.Body){
        res.end(Buffer.from(await object.Body.transformToByteArray()));
      }else res.end();
    }catch(error){
      const status=Number(error?.$metadata?.httpStatusCode||error?.statusCode);
      if(!res.headersSent)res.status(status===404?404:503).end();
    }
  }
  return {grantCookie,upload,open,sweepAbandoned,parseMediaCookie:v=>parseClaims(cookieValue(v),secret,now())};
}
