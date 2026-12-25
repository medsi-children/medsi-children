import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes} from 'node:crypto';

// Disposable encrypted snapshots of already verified clinical documents.
// No raw files or readable clinical text are persisted; scope changes cannot
// expose records from another account, and expired snapshots are deleted.
export function createDocumentCache({sql,env,now=Date.now}){
  if(!sql||!env.NEXT_SESSION_SECRET||!env.DOCTORS_DISK_ROOT)return null;
  const secret=env.NEXT_SESSION_SECRET;
  const scope=createHmac('sha256',secret).update(JSON.stringify(['documents-v1',env.DOCTORS_DISK_ROOT,env.DOCTORS_DISK_TOKEN||''])).digest('hex');
  const key=createHash('sha256').update('medsi-private-document-cache-v1\0').update(secret).digest();
  const maxBytes=48*1024*1024;
  let prepared;
  const prepare=()=>prepared||=(sql`CREATE TABLE IF NOT EXISTS doctor_document_cache (
    scope text NOT NULL, patient_id text NOT NULL, expires_at timestamptz NOT NULL,
    synced_at timestamptz NOT NULL, payload text NOT NULL, PRIMARY KEY(scope,patient_id)
  )`.catch(error=>{prepared=null;throw error;}));
  function encrypt(patientId,entry){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from(scope+':'+patientId));
    const data=Buffer.concat([cipher.update(JSON.stringify(entry),'utf8'),cipher.final()]);
    if(data.length>maxBytes)throw Error('Document snapshot too large');
    return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
  }
  function decrypt(patientId,payload){
    if(typeof payload!=='string'||payload.length>Math.ceil(maxBytes*4/3)+100)return null;
    try{
      const data=Buffer.from(payload,'base64'),decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
      decipher.setAAD(Buffer.from(scope+':'+patientId));
      decipher.setAuthTag(data.subarray(12,28));
      const entry=JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8'));
      return entry?.expires>now()&&Array.isArray(entry.results)&&typeof entry.identity==='string'&&typeof entry.signature==='string'&&entry.view?entry:null;
    }catch{return null;}
  }
  async function load(){
    await prepare();
    const [rows]=await sql`SELECT patient_id,payload FROM doctor_document_cache WHERE scope=${scope} AND expires_at>${new Date(now()).toISOString()} ORDER BY synced_at DESC LIMIT 100`;
    const result=[];
    for(const row of rows){const entry=decrypt(row.patient_id,row.payload);if(entry)result.push([row.patient_id,entry]);}
    return result;
  }
  async function save(patientId,entry){
    await prepare();const payload=encrypt(patientId,entry);
    await sql`INSERT INTO doctor_document_cache(scope,patient_id,expires_at,synced_at,payload)
      VALUES(${scope},${patientId},${new Date(entry.expires).toISOString()},${new Date(entry.syncedAt).toISOString()},${payload})
      ON CONFLICT(scope,patient_id) DO UPDATE SET expires_at=EXCLUDED.expires_at,synced_at=EXCLUDED.synced_at,payload=EXCLUDED.payload
      WHERE doctor_document_cache.synced_at<=EXCLUDED.synced_at`;
  }
  async function prune(activeIds){
    await prepare();
    await sql`DELETE FROM doctor_document_cache WHERE expires_at<=${new Date(now()).toISOString()}
      OR (scope=${scope} AND NOT(patient_id=ANY(${[...activeIds]}::text[])))`;
  }
  return {load,save,prune};
}
