'use strict';

const crypto = require('crypto');
const {
  S3Client,
  HeadBucketCommand,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  CreateMultipartUploadCommand, UploadPartCommand, ListPartsCommand,
  CompleteMultipartUploadCommand, AbortMultipartUploadCommand, ListMultipartUploadsCommand
} = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');

const bucket = String(process.env.S3_BUCKET || '').trim();
const endpoint = String(process.env.S3_ENDPOINT || 'https://s3.twcstorage.ru').replace(/\/$/, '');
const region = String(process.env.S3_REGION || 'ru-1');
const accessKeyId = String(process.env.S3_ACCESS_KEY || '').trim();
const secretAccessKey = String(process.env.S3_SECRET_KEY || '').trim();
const configured = Boolean(bucket && accessKeyId && secretAccessKey);

const client = configured ? new S3Client({
  endpoint,
  region,
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey }
}) : null;

function decodeFileName(value) {
  const raw = String(value || 'attachment');
  try { return decodeURIComponent(raw); } catch (_) { return raw; }
}

const SAFE_MEDIA_TYPES = new Map([
  ['image/jpeg', { mediaType: 'image', extension: '.jpg' }],
  ['image/png', { mediaType: 'image', extension: '.png' }],
  ['image/webp', { mediaType: 'image', extension: '.webp' }],
  ['image/gif', { mediaType: 'image', extension: '.gif' }],
  ['image/heic', { mediaType: 'image', extension: '.heic' }],
  ['image/heif', { mediaType: 'image', extension: '.heif' }],
  ['image/avif', { mediaType: 'image', extension: '.avif' }],
  ['video/mp4', { mediaType: 'video', extension: '.mp4' }],
  ['video/quicktime', { mediaType: 'video', extension: '.mov' }],
  ['video/webm', { mediaType: 'video', extension: '.webm' }],
  ['video/x-m4v', { mediaType: 'video', extension: '.m4v' }],
  ['video/x-msvideo', { mediaType: 'video', extension: '.avi' }],
  ['audio/mp4', { mediaType: 'audio', extension: '.m4a' }],
  ['audio/webm', { mediaType: 'audio', extension: '.webm' }],
  ['audio/ogg', { mediaType: 'audio', extension: '.ogg' }]
]);

function mediaDefinition(contentType) {
  return SAFE_MEDIA_TYPES.get(String(contentType || '').toLowerCase().split(';')[0].trim()) || null;
}

function extensionFor(contentType, fileName) {
  const definition = mediaDefinition(contentType);
  return definition ? definition.extension : '';
}

function safeUploadId(value) {
  const id = String(value || '').trim();
  return /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/.test(id) ? id : '';
}

async function health() {
  if (!configured) return { configured: false, ok: true, mode: 'cloudflare-media' };
  const startedAt = Date.now();
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return { configured: true, ok: true, mode: 'timeweb-s3', latencyMs: Date.now() - startedAt };
  } catch (error) {
    return { configured: true, ok: false, mode: 'timeweb-s3', latencyMs: Date.now() - startedAt, message: error.message };
  }
}

async function uploadStream({ body, contentType, contentLength, fileName, uploadId, reserve }) {
  if (!configured) throw new Error('S3_NOT_CONFIGURED');
  const decodedName = decodeFileName(fileName);
  const definition = mediaDefinition(contentType);
  if (!definition) {
    const error = new Error('Можно прикреплять только фото, видео или голосовые сообщения.');
    error.code = 'UNSUPPORTED_MEDIA';
    throw error;
  }
  const safeContentType = String(contentType || '').toLowerCase().split(';')[0].trim();
  const normalizedUploadId = safeUploadId(uploadId);
  const key = normalizedUploadId
    ? 'chat/' + normalizedUploadId + extensionFor(safeContentType, decodedName)
    : crypto.randomUUID() + extensionFor(safeContentType, decodedName);

  if(reserve)await reserve(key);

  // A retry carries the same upload id. If the first request completed but its
  // response was lost, reuse that immutable object instead of creating or
  // overwriting another copy. Drain the duplicate HTTP request body so the
  // connection can close cleanly.
  const confirmObject=async()=>{
    try{
      const head=await client.send(new HeadObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(20000)});
      if(Number(head.ContentLength)!==Number(contentLength)||String(head.ContentType||'')!==safeContentType)throw Error('MEDIA_OBJECT_MISMATCH');
      return true;
    }catch(error){if(isMissing(error))return false;throw error;}
  };
  if (normalizedUploadId && await confirmObject()) {
    if (body && typeof body.resume === 'function') body.resume();
    return { key, mediaType: definition.mediaType, reused: true };
  }

  const uploader = new Upload({
    client,
    params: {
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: safeContentType,
      ContentDisposition: 'inline',
      Metadata: {
        originalname: encodeURIComponent(decodedName).slice(0, 900),
        ...(normalizedUploadId ? { uploadid: normalizedUploadId } : {})
      },
      ...(Number(contentLength) > 0 ? { ContentLength: Number(contentLength) } : {})
    },
    queueSize: 3,
    partSize: 5 * 1024 * 1024,
    leavePartsOnError: false
  });
  await uploader.done();
  if(!await confirmObject())throw Error('MEDIA_OBJECT_MISSING');
  return { key, mediaType: definition.mediaType };
}

async function getObject(key, range, abortSignal) {
  if (!configured) throw new Error('S3_NOT_CONFIGURED');
  return client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: String(key || ''),
    ...(range ? { Range: String(range) } : {})
  }), abortSignal ? {abortSignal} : undefined);
}

async function putBuffer(key, body, contentType, {ifAbsent=false}={}) {
  if (!configured) throw new Error('S3_NOT_CONFIGURED');
  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: String(key || ''),
    Body: body,
    ContentType: String(contentType || 'application/octet-stream'),
    ContentDisposition: 'inline',
    ...(ifAbsent ? { IfNoneMatch: '*' } : {})
  }));
}

async function hasObject(key) {
  if (!configured) return false;
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: String(key || '') }));
    return true;
  } catch (error) {
    const status = error && (error.$metadata?.httpStatusCode || error.statusCode);
    if (status === 404 || error?.name === 'NotFound' || error?.name === 'NoSuchKey') return false;
    throw error;
  }
}

async function removeObject(key) {
  if (!configured) return false;
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: String(key || '') }));
  return true;
}

async function sha256Object(key) {
  if (!configured) throw new Error('S3_NOT_CONFIGURED');

  const object = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: String(key || '')
  }));
  const hash = crypto.createHash('sha256');
  const body = object.Body;

  if (!body) throw new Error('S3_OBJECT_BODY_MISSING');

  if (typeof body[Symbol.asyncIterator] === 'function') {
    for await (const chunk of body) hash.update(chunk);
  } else {
    hash.update(Buffer.from(await body.transformToByteArray()));
  }

  return hash.digest('hex');
}


// Private video multipart uploads. No public signed URLs or browser S3 credentials.
// The API validates the key, owner, length and part number before invoking these.
const VIDEO_KEY=/^chat\/large-[a-f0-9]{64}\.[a-z0-9]{2,5}$/;
const MULTIPART_CHAT_KEY=/^chat\/(?:large-)?[a-f0-9]{64}\.[a-z0-9]{2,5}$/;
function checkVideoKey(key){
  if(!configured||!VIDEO_KEY.test(key))throw Error('INVALID_VIDEO_OBJECT');
}
function isMissing(error){
  return error?.$metadata?.httpStatusCode===404||['NotFound','NoSuchKey','NoSuchUpload'].includes(error?.name);
}
async function videoHead(key){
  checkVideoKey(key);
  try{
    const head=await client.send(new HeadObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(20000)});
    return {length:Number(head.ContentLength),contentType:String(head.ContentType||'')};
  }catch(error){if(isMissing(error))return null;throw error;}
}
async function videoUploads(prefix){
  if(!configured||!(prefix==='chat/'||MULTIPART_CHAT_KEY.test(prefix)))throw Error('INVALID_VIDEO_PREFIX');
  let keyMarker,uploadMarker;
  const result=[];
  do{
    const page=await client.send(new ListMultipartUploadsCommand({
      Bucket:bucket,Prefix:prefix,KeyMarker:keyMarker,UploadIdMarker:uploadMarker,MaxUploads:1000
    }),{abortSignal:AbortSignal.timeout(20000)});
    for(const item of page.Uploads||[]){
      if(MULTIPART_CHAT_KEY.test(item.Key||'')&&(prefix==='chat/'||item.Key===prefix)&&item.UploadId)
        result.push({key:item.Key,uploadId:item.UploadId,initiated:item.Initiated});
    }
    if(!page.IsTruncated||(prefix==='chat/'&&result.length>=1000))break;
    if(!page.NextKeyMarker)throw Error('VIDEO_UPLOAD_LIST_INCOMPLETE');
    keyMarker=page.NextKeyMarker;uploadMarker=page.NextUploadIdMarker;
  }while(true);
  return result;
}
async function beginVideoUpload({key,contentType,fileName}){
  checkVideoKey(key);
  const definition=mediaDefinition(contentType);
  if(definition?.mediaType!=='video'||!key.endsWith(definition.extension))throw Error('UNSUPPORTED_VIDEO');
  const existing=(await videoUploads(key))[0];
  if(existing)return existing.uploadId;
  const result=await client.send(new CreateMultipartUploadCommand({
    Bucket:bucket,Key:key,ContentType:contentType,ContentDisposition:'inline',
    Metadata:{originalname:encodeURIComponent(decodeFileName(fileName)).slice(0,900)}
  }),{abortSignal:AbortSignal.timeout(20000)});
  if(!result.UploadId)throw Error('VIDEO_UPLOAD_ID_MISSING');
  return result.UploadId;
}
async function videoParts(key,uploadId){
  checkVideoKey(key);
  const response=await client.send(new ListPartsCommand({Bucket:bucket,Key:key,UploadId:uploadId,MaxParts:1000}),
    {abortSignal:AbortSignal.timeout(20000)});
  // The API allows at most 63 parts. More indicates an inconsistent upload.
  if(response.IsTruncated)throw Error('VIDEO_PARTS_INCOMPLETE');
  return (response.Parts||[]).map(part=>({number:part.PartNumber,size:Number(part.Size),etag:part.ETag}));
}
async function putVideoPart({key,uploadId,number,body}){
  checkVideoKey(key);
  const part=await client.send(new UploadPartCommand({
    Bucket:bucket,Key:key,UploadId:uploadId,PartNumber:number,Body:body,ContentLength:body.length
  }),{abortSignal:AbortSignal.timeout(90000)});
  if(!part.ETag)throw Error('VIDEO_PART_NOT_CONFIRMED');
}
async function completeVideoUpload({key,uploadId,parts}){
  checkVideoKey(key);
  await client.send(new CompleteMultipartUploadCommand({
    Bucket:bucket,Key:key,UploadId:uploadId,
    MultipartUpload:{Parts:parts.map(part=>({PartNumber:part.number,ETag:part.etag}))}
  }),{abortSignal:AbortSignal.timeout(120000)});
}
async function abortVideoUpload(key,uploadId){
  if(!configured||!MULTIPART_CHAT_KEY.test(key))throw Error('INVALID_CHAT_MULTIPART_OBJECT');
  try{
    await client.send(new AbortMultipartUploadCommand({Bucket:bucket,Key:key,UploadId:uploadId}),
      {abortSignal:AbortSignal.timeout(20000)});
  }catch(error){if(!isMissing(error))throw error;}
}
async function removeChatObject(key){
  // Only the dedicated large-video prefix requires an immediate multipart abort.
  if(VIDEO_KEY.test(key))for(const item of await videoUploads(key))await abortVideoUpload(key,item.uploadId);
  await client.send(new DeleteObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(20000)});
  return true;
}

module.exports = {
  configured,
  bucket,
  health,
  uploadStream,
  getObject,
  putBuffer,
  hasObject,
  removeObject,
  sha256Object,
  mediaDefinition,
  videoHead, videoUploads, beginVideoUpload, videoParts, putVideoPart,
  completeVideoUpload, abortVideoUpload, removeChatObject
};
