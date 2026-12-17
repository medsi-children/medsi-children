import {createHash} from 'node:crypto';
import {parseChatGallery} from './chat-gallery.mjs';
import {purgeCurrentRegisteredChild} from './current-child-deletion.mjs';
import {canonicalRegisteredName} from './parent-admission-matching.mjs';
import {deletedSourceKey} from './deleted-source-guard.mjs';
const phoneDigest=value=>'sha256:'+createHash('sha256').update(String(value)).digest('hex');
const PHONE=/^\d{10}$/;
// Accept IDs from both current and previously cached educator panels.
const OP=/^(?:del|delete)_[A-Za-z0-9_-]{12,125}$/;
const num=n=>BigInt(n);
const phoneOf=p=>String(p||'').replace(/\D/g,'').slice(-10);
const MAX_ATTEMPTS=6;
const LEASE_MS=10*60*1000;

export function deletionMediaIds(rows){
  const files=new Set();
  for(const row of rows){
    const id=String(row.file_id||'');
    if(!id)continue;
    if(id.startsWith('gallery:')){
      const items=parseChatGallery(id);
      if(!items)throw Error('Unrecognized chat gallery');
      for(const item of items)files.add(item.fileId);
    }else files.add(id);
  }
  return [...files];
}

export async function hasOtherMediaReferences(tx,media,phone10){
  // Include upload ownership as well as standalone and grouped messages.
  // Preserve even soft-deleted messages until their normal retention ends.
  const [messages]=await tx`SELECT phone10 FROM chat_messages WHERE file_id=${media}
    OR (type='gallery' AND POSITION(${JSON.stringify(media)} IN file_id)>0)`;
  const [uploads]=await tx`SELECT phone10 FROM chat_media WHERE file_id=${media}`;
  return [...messages,...uploads].some(row=>row.phone10!==phone10);
}


// Raw educator sources are deliberately never edited by deletion.
export async function purgeUnreferencedChild(tx,childId,timestamp,{guardOldSources=true}={}){
  const [remaining]=await tx`SELECT phone10 FROM parent_profiles WHERE child_id=${childId}`;
  const [stays]=await tx`SELECT admission_id FROM admissions WHERE child_id=${childId}`;
  if(remaining.length)return false;
  for(const stay of stays){
    const [references]=await tx`SELECT phone10 FROM parent_profiles WHERE admission_id=${stay.admission_id}`;
    if(references.length)return false;
  }
  const [[child]]=await tx`SELECT registered_first_name,surname FROM children WHERE child_id=${childId}`;
  const stayIds=new Set(stays.map(row=>String(row.admission_id)));
  const [owners]=await tx`SELECT owner_key,record_json FROM report_ownership`;
  let lastOwnedAt=0;
  for(const owner of owners){
    let record;try{record=JSON.parse(owner.record_json)}catch{continue}
    const owned=record&&(stayIds.has(String(record.childAdmissionId||''))||
      (Array.isArray(record.phones)&&record.phones.some(contact=>stayIds.has(String(contact).split('|')[1]))));
    if(owned){
      lastOwnedAt=Math.max(lastOwnedAt,Number(record.at)||0);
      await tx`UPDATE report_ownership SET record_json=${JSON.stringify({blocked:true,at:timestamp})},updated_at=${num(timestamp)} WHERE owner_key=${owner.owner_key}`;
    }
  }
  // A future deletion fences current sources. Repairing old orphans fences
  // only sources known to have belonged to that old stay, not fresh reports.
  const cutoff=guardOldSources?timestamp:lastOwnedAt;
  if(child&&cutoff){
    const [variants]=await tx`SELECT base_key,preferred_name,variants_json FROM name_variants`;
    const canonical=canonicalRegisteredName(child.registered_first_name,variants);
    if(!canonical)throw new Error('Child name needs review before deletion.');
    const [[prior]]=await tx`SELECT record_json FROM report_ownership WHERE owner_key=${deletedSourceKey(canonical)}`;
    let previous=0;try{previous=Number(JSON.parse(prior?.record_json||'{}').cutoff)||0}catch{throw new Error('Deletion source guard needs review.');}
    await tx.upsert`INSERT INTO report_ownership (owner_key,record_json,updated_at)
      VALUES (${deletedSourceKey(canonical)},${JSON.stringify({cutoff:Math.max(cutoff,previous)})},${num(timestamp)})`;
  }
  for(const stay of stays){
    await tx`DELETE FROM parent_current_reports WHERE admission_id=${stay.admission_id}`;
    await tx`DELETE FROM parent_report_history WHERE admission_id=${stay.admission_id}`;
  }
  await tx`DELETE FROM parent_registration_attempts WHERE child_id=${childId}`;
  const [completed]=await tx`SELECT operation_id,phone10 FROM parent_deletion_queue WHERE child_id=${childId} AND status=${'completed'}`;
  for(const job of completed){
    const digest=String(job.phone10||'').startsWith('sha256:')?job.phone10:phoneDigest(job.phone10);
    await tx`UPDATE parent_deletion_queue SET phone10=${digest},parent_name=${''},child_id=${''},admission_id=${''},profile_generation=${''} WHERE operation_id=${job.operation_id}`;
  }
  await tx`DELETE FROM admissions WHERE child_id=${childId}`;
  await tx`DELETE FROM children WHERE child_id=${childId}`;
  return true;
}

export function createParentDeletionService({sql,removeMedia,enabled=false,now=()=>Date.now(),currentChildMode=false,doctorsRoster}) {
  if(!sql?.begin)throw new Error('Deletion requires a PostgreSQL query client.');
  const read=fn=>sql.begin({isolation:'snapshotReadOnly',idempotent:true},fn);
  const write=fn=>sql.begin({isolation:'serializableReadWrite',idempotent:true},fn);
  const ensureEnabled=()=>{
    if(!enabled)throw new Error('Parent deletion temporarily disabled until migration audit.');
  };
  async function enqueue({phone,operationId}) {
    ensureEnabled();
    const phone10=phoneOf(phone),id=String(operationId||'');
    if(!PHONE.test(phone10)||!OP.test(id))throw new Error('Invalid parent deletion request.');
    const snapshot=currentChildMode&&doctorsRoster?await doctorsRoster.deletionSnapshot():[];
    return write(async tx=>{
      const [[existing]]=await tx`SELECT operation_id,phone10,status FROM parent_deletion_queue WHERE operation_id=${id}`;
      if(existing){
        if(existing.phone10!==phone10&&existing.phone10!==phoneDigest(phone10))throw new Error('Invalid parent deletion identifier collision.');
        return {ok:true,accepted:true,operationId:id,status:existing.status,duplicate:true};
      }
      const [jobs]=await tx`SELECT operation_id,phone10,status FROM parent_deletion_queue WHERE phone10=${phone10}`;
      const pending=jobs.find(j=>['pending','retry','processing','failed'].includes(j.status));
      if(pending)return {ok:true,accepted:true,operationId:pending.operation_id,status:pending.status,duplicate:true};
      const [[profile]]=currentChildMode
        ?await tx`SELECT phone10,parent_name,child_id,profile_generation
          FROM parent_profiles WHERE phone10=${phone10}`
        :await tx`SELECT phone10,parent_name,child_id,admission_id,profile_generation
          FROM parent_profiles WHERE phone10=${phone10}`;
      if(!profile)return {ok:false,code:'PROFILE_NOT_FOUND'};
      const timestamp=now();
      if(currentChildMode){
        await tx.upsert`INSERT INTO parent_deletion_queue
          (operation_id,phone10,parent_name,child_id,profile_generation,
          status,attempts,last_error,created_at,updated_at)
          VALUES (${id},${phone10},${String(profile.parent_name||'')},
            ${String(profile.child_id||'')},${String(profile.profile_generation||'')},
            ${'pending'},${num(0)},${''},${num(timestamp)},${num(timestamp)})`;
      }else{
        await tx.upsert`INSERT INTO parent_deletion_queue
          (operation_id,phone10,parent_name,child_id,admission_id,profile_generation,
          status,attempts,last_error,created_at,updated_at)
          VALUES (${id},${phone10},${String(profile.parent_name||'')},
            ${String(profile.child_id||'')},${String(profile.admission_id||'')},
            ${String(profile.profile_generation||'')},${'pending'},${num(0)},${''},
            ${num(timestamp)},${num(timestamp)})`;
      }
      // Logical deletion first: all parent tokens are rejected immediately.
      // Other guardians retain their child. The last guardian removes the
      // clinical roster identity too, instead of leaving an invisible active stay.
      await tx`DELETE FROM parent_profiles WHERE phone10=${phone10}`;
      if(profile.child_id){
        if(currentChildMode){
          const [[child]]=doctorsRoster&&snapshot.length?await tx`SELECT registered_first_name,surname FROM children WHERE child_id=${profile.child_id}`:[[]];
          const removed=await purgeCurrentRegisteredChild(tx,profile.child_id,timestamp);
          if(removed&&child){
            const [others]=await tx`SELECT registered_first_name,surname FROM children`;
            await doctorsRoster.hideDeletedChild(tx,child,others,snapshot,timestamp);
          }
        }
        else await purgeUnreferencedChild(tx,profile.child_id,timestamp);
      }
      await tx`UPDATE parent_access_requests SET status=${'DENIED'},decision=${'REVOKED'},
        updated_at=${num(timestamp)} WHERE phone10=${phone10}`;
      return {ok:true,accepted:true,operationId:id,status:'pending'};
    });
  }
  async function status(operationId) {
    const id=String(operationId||'');
    if(!OP.test(id))throw new Error('Invalid parent deletion identifier.');
    return read(async tx=>{
      const [[row]]=await tx`SELECT operation_id,phone10,child_id,status,attempts,last_error,updated_at
        FROM parent_deletion_queue WHERE operation_id=${id}`;
      if(!row)return {ok:true,operationId:id,status:'not_found'};
      return {ok:true,operationId:id,phone:PHONE.test(row.phone10)?'8'+row.phone10:'',status:row.status,
        attempts:Number(row.attempts||0),message:row.last_error||'',updatedAt:Number(row.updated_at||0)};
    });
  }
  async function pending() {
    return read(async tx=>{
      const [rows]=await tx`SELECT operation_id,phone10,child_id,status,attempts,last_error,updated_at
        FROM parent_deletion_queue`;
      return {ok:true,operations:rows.filter(j=>['pending','retry','processing','failed'].includes(j.status))
        .sort((a,b)=>Number(b.updated_at||0)-Number(a.updated_at||0)).slice(0,30)
        .map(j=>({operationId:j.operation_id,phone:j.phone10,childName:'',
          status:j.status,attempts:Number(j.attempts||0),message:j.last_error||'',updatedAt:Number(j.updated_at||0)}))};
    });
  }
  async function retry(operationId) {
    ensureEnabled();
    const id=String(operationId||'');
    if(!OP.test(id))throw new Error('Invalid parent deletion identifier.');
    return write(async tx=>{
      const [[row]]=await tx`SELECT operation_id,status FROM parent_deletion_queue WHERE operation_id=${id}`;
      if(!row)return {ok:false,code:'NOT_FOUND'};
      if(row.status==='failed'){
        await tx`UPDATE parent_deletion_queue SET status=${'retry'},attempts=${num(0)},
          last_error=${''},updated_at=${num(now())} WHERE operation_id=${id}`;
        return {ok:true,operationId:id,status:'retry'};
      }
      return {ok:true,operationId:id,status:row.status};
    });
  }
  async function claim() {
    return write(async tx=>{
      const [jobs]=await tx`SELECT operation_id,phone10,status,attempts,updated_at,created_at
        FROM parent_deletion_queue`;
      // Prevent two simultaneous deletion jobs from each deciding that the
      // other is keeping a shared object, and then both dropping their rows.
      if(jobs.some(r=>r.status==='processing'&&Number(r.updated_at||0)>=now()-LEASE_MS))return null;
      const candidate=jobs.filter(r=>['pending','retry'].includes(r.status)||
          (r.status==='processing'&&Number(r.updated_at||0)<now()-LEASE_MS))
        .sort((a,b)=>Number(a.created_at||0)-Number(b.created_at||0))[0];
      if(!candidate)return null;
      await tx`UPDATE parent_deletion_queue
        SET status=${'processing'},attempts=${num(Number(candidate.attempts||0)+1)},
        updated_at=${num(now())} WHERE operation_id=${candidate.operation_id}`;
      return {...candidate,attempts:Number(candidate.attempts||0)+1};
    });
  }
  async function processNext() {
    ensureEnabled();
    if(typeof removeMedia!=='function')throw new Error('Secure S3 cleanup is not configured.');
    const job=await claim();
    if(!job)return {ok:true,skipped:true};
    const phone10=job.phone10,id=job.operation_id;
    try {
      const rows=await read(async tx=>{
        const [messages]=await tx`SELECT file_id FROM chat_messages WHERE phone10=${phone10}`;
        const [uploads]=await tx`SELECT file_id FROM chat_media WHERE phone10=${phone10}`;
        return [...messages,...uploads];
      });
      const keys=deletionMediaIds(rows);
      if(keys.length>20000)throw new Error('Media cleanup batch too large.');
      for(const media of keys) {
        if(media.startsWith('kv:')||media.startsWith('r2:')){
          throw new Error('Legacy media must be migrated before profile deletion.');
        }
        if(!media.startsWith('s3:'))continue;
        const key=media.slice(3);
        if(!/^(?:chat\/[A-Za-z0-9._-]{8,180}|[a-f0-9-]{36}\.[a-z0-9]{2,5})$/.test(key)){
          throw new Error('Unrecognized S3 object identifier.');
        }
        const shared=await read(tx=>hasOtherMediaReferences(tx,media,phone10));
        if(!shared)await removeMedia(key);
      }
      await write(async tx=>{
        // Two parents of one child keep independent histories and accounts.
        const [[current]]=await tx`SELECT operation_id,status FROM parent_deletion_queue WHERE operation_id=${id}`;
        if(!current||current.status!=='processing')throw new Error('Parent deletion lease lost.');
        const [[recreated]]=await tx`SELECT phone10 FROM parent_profiles WHERE phone10=${phone10}`;
        if(recreated)throw new Error('Parent profile was recreated during deletion.');
        const [[auth]]=await tx`SELECT user_handle FROM parent_auth_profiles WHERE phone10=${phone10}`;
        if(auth?.user_handle)await tx`DELETE FROM parent_passkeys WHERE user_handle=${auth.user_handle}`;
        for(const table of ['chat_messages','chat_message_dedup','chat_thread_state','chat_pins',
          'chat_sessions','chat_media','parent_auth_profiles','parent_auth_challenges','parent_registration_attempts',
          'parent_access_requests','push_subscriptions','push_outbox',
          'parent_current_reports','parent_report_history']) {
          // Identifier is statically allowlisted, only the phone is parameterized.
          await tx`DELETE FROM ${sql.identifier(table)} WHERE phone10 = ${phone10}`;
        }
        if(currentChildMode){
          await tx`UPDATE parent_deletion_queue SET status=${'completed'},last_error=${''},
            phone10=${phoneDigest(phone10)},parent_name=${''},child_id=${''},profile_generation=${''},
            updated_at=${num(now())} WHERE operation_id=${id}`;
        }else{
          await tx`UPDATE parent_deletion_queue SET status=${'completed'},last_error=${''},
            phone10=${phoneDigest(phone10)},parent_name=${''},child_id=${''},admission_id=${''},profile_generation=${''},
            updated_at=${num(now())} WHERE operation_id=${id}`;
        }
      });
      return {ok:true,operationId:id,status:'completed'};
    }catch(_error) {
      const final=job.attempts>=MAX_ATTEMPTS;
      await write(async tx=>{
        await tx`UPDATE parent_deletion_queue SET
          status=${final?'failed':'retry'},
          last_error=${'Не удалось завершить удаление. Проверьте журнал сервера.'},
          updated_at=${num(now())} WHERE operation_id=${id} AND status=${'processing'}`;
      });
      return {ok:false,operationId:id,status:final?'failed':'retry'};
    }
  }
  return {enqueue,status,pending,retry,processNext};
}
