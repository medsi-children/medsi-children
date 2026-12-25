import {createHash} from 'node:crypto';
import {allowedSmartPlanWritePath,diskVersion,verifyDiskBytes,diskWritePolicy} from './doctors-disk.mjs';
import {readPlanDates,repairPlanPeriod,repairPlanSurname,updatePlanDischarge,validIsoDate} from './doctors-xlsx.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const keyFor=(id,target)=>'doctor-plan-backups/'+hash(JSON.stringify([id,target.path,target.version]))+'.xlsx';
const samePaths=(a,b)=>a.length===b.length&&a.every(x=>b.some(y=>y.path===x.path));
// A reversed range is never a valid discharge. A same-admission-month date
// exactly one calendar month before the explicit manual date is a narrowly
// scoped month-typo recovery, not a general override of independent edits.
export function repairableDischarge(admission,actual,desired){
  if(!validIsoDate(admission)||!validIsoDate(desired)||desired<admission)return false;
  if(actual===null)return true; // explicit doctor date may fill a verified blank
  if(!validIsoDate(actual))return false;
  if(actual<admission)return true;
  if(actual.slice(0,7)!==admission.slice(0,7)||actual.slice(8)!==desired.slice(8))return false;
  const [y,m]=actual.split('-').map(Number);
  return desired.slice(0,7)===String(y+(m===12?1:0)).padStart(4,'0')+'-'+String(m===12?1:m+1).padStart(2,'0');
}
export function smartWritePolicy(env,storage){
  if(env.DOCTORS_DISK_SMART_WRITE_ENABLED!=='1'||typeof storage?.removeObject!=='function')return null;
  const p=diskWritePolicy({...env,DOCTORS_DISK_WRITE_ENABLED:'1'},storage);
  return p?.mode==='production'?{...p,scope:hash('smart-v1:'+p.scope)}:null;
}
export function createDoctorsSmartWrite({sql,policy,storage,source,root,backfill=false}){
  let prepared;
  const prepare=()=>prepared||=(async()=>{
    await sql`CREATE TABLE IF NOT EXISTS doctor_discharge_changes (
      id uuid PRIMARY KEY, patient_id text NOT NULL, version text NOT NULL,
      admission text, desired text NOT NULL, expected jsonb NOT NULL,
      status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE TABLE IF NOT EXISTS doctor_smart_write_jobs (
      id uuid PRIMARY KEY, patient_id text NOT NULL, admission text NOT NULL,
      desired text NOT NULL, scope text NOT NULL, targets jsonb NOT NULL,
      status text NOT NULL, cleanup_done boolean NOT NULL DEFAULT false)`;
    await sql`ALTER TABLE doctor_smart_write_jobs ADD COLUMN IF NOT EXISTS reason text`;
  })().catch(error=>{prepared=null;throw error;});
  async function status(client,id){
    if(!id)return null;
    const [[job]]=await client`SELECT status,scope FROM doctor_smart_write_jobs WHERE id=${id}`;
    return job?(policy&&job.scope===policy.scope?job.status:job.status==='synced'?'synced':'needsReview'):null;
  }
  async function manualDate(patient){
    await prepare();
    const [[row]]=await sql`SELECT id,admission,desired,status FROM doctor_discharge_changes
      WHERE patient_id=${patient.id} ORDER BY created_at DESC,id DESC LIMIT 1`;
    return row?.admission===patient.episode&&validIsoDate(row.desired)&&['local','pending','conflict','synced'].includes(row.status)?row.desired:null;
  }
  async function detail(client,id){
    if(!id)return null;
    const [[job]]=await client`SELECT status,scope,reason FROM doctor_smart_write_jobs WHERE id=${id}`;
    return job?{status:job.status,reason:policy&&job.scope!==policy.scope&&job.status!=='synced'?'writeScopeChanged':job.reason}:null;
  }
  // A stale admission year must never authorize updates to a historical
  // workbook just because a doctor saved a present-day discharge.
  const readyPlan=(plan,desired)=>Boolean(plan?.writeReady&&plan.targets?.length&&validIsoDate(desired)&&
    validIsoDate(plan.planAdmission)&&desired>=plan.planAdmission&&Date.parse(desired)-Date.parse(plan.planAdmission)<=365*86400000);
  async function enqueue(tx,id,patient,date,plan){
    if(!policy)return;
    await tx`UPDATE doctor_smart_write_jobs SET status='superseded'
      WHERE patient_id=${patient.id} AND status IN ('pending','needsReview','conflict')`;
    const targets=plan?.targets||[];
    const ready=readyPlan(plan,date);
    await tx`INSERT INTO doctor_smart_write_jobs(id,patient_id,admission,desired,scope,targets,status)
      VALUES(${id},${patient.id},${patient.episode},${date},${policy.scope},${JSON.stringify(ready?targets:[])}::jsonb,${ready?'pending':'needsReview'})`;
  }
  async function run(patient,plan,owns,stillCurrent){
    if(!policy)return;
    await prepare();
    return sql.begin({isolation:'serializableReadWrite'},async tx=>{
      const [[lock]]=await tx`SELECT pg_try_advisory_xact_lock(hashtext(${patient.id})) AS owned`;
      if(!lock.owned)return 'busy';
      const [[latest]]=await tx`SELECT id,admission,desired,status FROM doctor_discharge_changes
        WHERE patient_id=${patient.id} ORDER BY created_at DESC,id DESC LIMIT 1`;
      if(!latest||!patient.registry||!validIsoDate(patient.episode)||latest.admission!==patient.episode||
        !validIsoDate(latest.desired)||latest.desired<(plan.planAdmission||patient.episode))return null;
      const [[job]]=await tx`SELECT * FROM doctor_smart_write_jobs WHERE id=${latest.id}`;
      if(!job){
        // Only the latest manual local date for the current stay, with fresh targets.
        // Never replay jobs from old write generations or inferred dates.
        if(!backfill)return 'backfillDisabled';
        if(latest.status!=='local')return 'backfillStatusBlocked';
        if(!readyPlan(plan,latest.desired))return 'backfillWaiting';
        if(!await stillCurrent())return 'backfillWaiting';
        await enqueue(tx,latest.id,patient,latest.desired,plan);
        return 'backfillQueued';
      }
      if(job.scope!==policy.scope)return job.status==='synced'&&plan.reason!=='reversedDischarge'?'synced':'needsReview';
      if(!['pending','needsReview','conflict','synced'].includes(job.status))return job.status;
      const conflict=async(reason)=>{await tx`UPDATE doctor_smart_write_jobs SET status='conflict',reason=${reason} WHERE id=${job.id}`;return 'conflict';};
      if(patient.episode!==job.admission||job.desired!==latest.desired||job.desired<(plan.planAdmission||job.admission))return conflict('episodeChanged');
      // A closed job must not overwrite a later valid edit, even if different
      // current copies now disagree. Require another explicit save.
      if(job.status==='synced'&&plan.writeReady&&plan.targets?.some(t=>
        t.discharge!==job.desired&&!repairableDischarge(t.admission||plan.planAdmission,t.discharge,job.desired)))
        return 'dateChanged';
      // A previously missing plan can become writable without a second doctor edit.
      // Never replace an already established baseline merely because a retry was requested.
      if(!readyPlan(plan,job.desired))return job.status==='synced'&&plan.reason==='reversedDischarge'?'recheckNeeded':job.status;
      // Reconcile obsolete/empty target lists without rewriting a document when
      // every currently verified target already contains the explicit saved date.
      // Do not reopen an old policy generation or accept an ambiguous episode.
      if(job.status!=='synced'&&plan.status!=='conflict'&&plan.targets.every(t=>t.discharge===job.desired)){
        for(const target of plan.targets){
          if(!allowedSmartPlanWritePath(root,target.path))return conflict('unsafePath');
          const bytes=await source.download(target.path),version=diskVersion(await source.stat(target.path));
          if(version!==target.version||!verifyDiskBytes(bytes,version))return 'fileChanged';
          const dates=readPlanDates(bytes);
          if(!owns(dates.patient,target.path)||dates.admission!==(target.admission||job.admission)||dates.discharge!==job.desired)return conflict('verificationMismatch');
        }
        if(!await stillCurrent())return 'registryChanged';
        // Preserve historical backup references for cleanup; no bytes are uploaded.
        await tx`UPDATE doctor_smart_write_jobs SET status='synced',reason=NULL WHERE id=${job.id}`;
        return 'synced';
      }
      // A newly recognized invalid-order file was invisible to older parsers. Extend
      // a known baseline only for reversed dates; never adopt an unrelated valid edit.
      // A completed job can be reopened only if all existing valid dates still agree.
      const targetAdmission=t=>t?.admission||job.admission;
      const reversed=t=>repairableDischarge(targetAdmission(t),t?.discharge,job.desired);
      const oldPresent=job.targets.every(t=>plan.targets.some(c=>c.path===t.path));
      const additions=plan.targets.filter(t=>!job.targets.some(c=>c.path===t.path));
      if(job.status==='synced'){
        const errors=plan.targets.filter(reversed);
        if(!errors.length)return 'synced';
        if(!oldPresent||plan.targets.some(t=>!reversed(t)&&t.discharge!==job.desired))return conflict('targetSetChanged');
        if(errors.some(t=>job.targets.some(c=>c.path===t.path&&targetAdmission(c)!==targetAdmission(t))))return conflict('episodeChanged');
        if(!await stillCurrent())return 'registryChanged';
        const targets=plan.targets.map(t=>{const old=job.targets.find(c=>c.path===t.path);return old?{...t,backupVersions:[...new Set([...(old.backupVersions||[]),old.version])]}:t;});
        await tx`UPDATE doctor_smart_write_jobs SET targets=${JSON.stringify(targets)}::jsonb,status='pending',reason=NULL,cleanup_done=false WHERE id=${job.id}`;
        return 'queuedAgain';
      }
      if(job.targets.length&&oldPresent&&additions.length&&additions.every(reversed)){
        if(!await stillCurrent())return 'registryChanged';
        const targets=plan.targets.map(t=>job.targets.find(c=>c.path===t.path)||t);
        await tx`UPDATE doctor_smart_write_jobs SET targets=${JSON.stringify(targets)}::jsonb,status='pending',reason=NULL,cleanup_done=false WHERE id=${job.id}`;
        return 'queuedAgain';
      }
      if(!job.targets.length){
        if(!await stillCurrent())return 'registryChanged';
        await tx`UPDATE doctor_smart_write_jobs SET targets=${JSON.stringify(plan.targets)}::jsonb,status='pending',reason=NULL WHERE id=${job.id}`;
        return 'queuedAgain';
      }
      if(!samePaths(job.targets,plan.targets))return conflict('targetSetChanged');
      const staged=[],rebased=[];
      for(const target of job.targets){
        if(!allowedSmartPlanWritePath(root,target.path))return conflict('unsafePath');
        const current=plan.targets.find(t=>t.path===target.path);
        const bytes=await source.download(target.path);
        const version=diskVersion(await source.stat(target.path));
        if(version!==current.version||!verifyDiskBytes(bytes,version))return 'fileChanged';
        let dates;try{dates=readPlanDates(bytes,{allowReversed:true,allowPlaceholder:true});}catch{return conflict('invalidPlan');}
        if(!owns(dates.patient,target.path)||dates.admission!==targetAdmission(current)||dates.admission!==targetAdmission(target))return conflict('identityChanged');
        if(dates.discharge===job.desired){rebased.push(target);continue;}
        if(dates.discharge!==target.discharge){
          // Recover invalid-order ranges and exact one-month typos against the explicit manual date.
          // Other independently edited valid dates still require review.
          if(!reversed({...current,discharge:dates.discharge}))return conflict('dateChanged');
          if(!await stillCurrent())return 'registryChanged';
          const targets=job.targets.map(t=>t.path===target.path?{...t,version,discharge:dates.discharge,backupVersions:[...new Set([...(t.backupVersions||[]),t.version])]}:t);
          await tx`UPDATE doctor_smart_write_jobs SET targets=${JSON.stringify(targets)}::jsonb,status='pending',reason=NULL WHERE id=${job.id}`;
          return 'rebased';
        }
        let next;
        try{next=updatePlanDischarge(bytes,job.desired,{allowNative:true,allowReversed:true,allowPlaceholder:true});}catch(error){return conflict(['nativeDateWithTime','formulaPlanDate','ambiguousPlanFields','missingPlanFields','unsupportedDateFormat'].includes(error?.planCode)?error.planCode:'unsupportedLayout');}
        if(version!==target.version){
          rebased.push({...target,version,backupVersions:[...new Set([...(target.backupVersions||[]),target.version])]});
        }else rebased.push(target);
        staged.push({target,bytes,next});
      }
      if(rebased.some((target,index)=>target.version!==job.targets[index].version)){
        if(!await stillCurrent())return 'registryChanged';
        // Commit the verified new baseline before touching remote documents.
        // Retain old versions to clean up recovery objects from partial attempts.
        await tx`UPDATE doctor_smart_write_jobs SET targets=${JSON.stringify(rebased)}::jsonb,status='pending',reason=NULL WHERE id=${job.id}`;
        return 'rebased';
      }
      if(!await stillCurrent())return 'registryChanged';
      for(const entry of staged){
        if(diskVersion(await source.stat(entry.target.path))!==entry.target.version)return 'fileChanged';
      }
      for(const entry of staged){
        const key=keyFor(job.id,entry.target);
        if(!await storage.hasObject(key))await storage.putBuffer(key,entry.bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{ifAbsent:true});
        if(await storage.sha256Object(key)!==hash(entry.bytes))throw Error('Temporary backup verification failed');
        const manifest=Buffer.from(JSON.stringify({operationId:job.id,path:entry.target.path,backupKey:key,
          originalSha256:hash(entry.bytes),replacementSha256:hash(entry.next)}));
        if(!await storage.hasObject(key+'.json'))await storage.putBuffer(key+'.json',manifest,'application/json',{ifAbsent:true});
        if(await storage.sha256Object(key+'.json')!==hash(manifest))throw Error('Temporary manifest verification failed');
      }
      for(const entry of staged){
        if(!await stillCurrent())return 'registryChanged';
        if(diskVersion(await source.stat(entry.target.path))!==entry.target.version)return 'fileChanged';
        try{await source.upload(entry.target.path,entry.next);}catch(error){throw Object.assign(new Error('Upload failed'),{doctorDiskCode:error?.doctorDiskCode==='api_denied'?'upload_denied':error?.doctorDiskCode||'uploadFailed'});}
        if(hash(await source.download(entry.target.path))!==hash(entry.next))throw Object.assign(new Error('Upload verification failed'),{doctorDiskCode:'verificationMismatch'});
      }
      for(const target of job.targets){
        if(!await stillCurrent())return 'registryChanged';
        const bytes=await source.download(target.path);
        if(!verifyDiskBytes(bytes,diskVersion(await source.stat(target.path))))return 'fileChanged';
        const dates=readPlanDates(bytes);
        if(!owns(dates.patient,target.path)||dates.admission!==targetAdmission(target)||dates.discharge!==job.desired)return conflict('verificationMismatch');
      }
      await tx`UPDATE doctor_smart_write_jobs SET status='synced',reason=NULL WHERE id=${job.id}`;
      return 'synced';
    });
  }

  async function repairWithBackup(patient,target,evidence,stillCurrent,buildReplacement,references=[]){
    if(!policy||!patient.registry||!validIsoDate(patient.episode)||!validIsoDate(patient.registryDischarge)||
      evidence&&(target.path===evidence.path||target.version===evidence.version)||
      ![target,...(evidence?[evidence]:[])].every(file=>allowedSmartPlanWritePath(root,file.path)))return null;
    await prepare();
    return sql.begin({isolation:'serializableReadWrite'},async tx=>{
      const [[lock]]=await tx`SELECT pg_try_advisory_xact_lock(hashtext(${patient.id})) AS owned`;
      if(!lock?.owned)return 'busy';
      const [[manual]]=await tx`SELECT id FROM doctor_discharge_changes WHERE patient_id=${patient.id} LIMIT 1`;
      if(manual)return null;
      const verified=async file=>{
        const bytes=await source.download(file.path);
        return diskVersion(await source.stat(file.path))===file.version&&verifyDiskBytes(bytes,file.version)?bytes:null;
      };
      const currentEvidence=evidence?await verified(evidence):null,currentTarget=await verified(target);
      if(evidence&&!currentEvidence||!currentTarget)return 'fileChanged';
      const referencesCurrent=async()=>{
        for(const ref of references)if(diskVersion(await source.stat(ref.path))!==ref.version)return false;
        return true;
      };
      if(!await referencesCurrent())return 'fileChanged';
      const repair=buildReplacement(currentTarget,currentEvidence);
      if(!repair)return null;
      const {replacement,status}=repair;
      const key='doctor-plan-repairs/'+hash(JSON.stringify([policy.scope,target.path,target.version]))+'.xlsx';
      if(!await storage.hasObject(key))await storage.putBuffer(key,currentTarget,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{ifAbsent:true});
      if(await storage.sha256Object(key)!==hash(currentTarget))throw Error('Temporary backup verification failed');
      const manifest=Buffer.from(JSON.stringify({
        path:target.path,backupKey:key,sourceVersion:target.version,
        originalSha256:hash(currentTarget),replacementSha256:hash(replacement.bytes)
      }));
      if(!await storage.hasObject(key+'.json'))await storage.putBuffer(key+'.json',manifest,'application/json',{ifAbsent:true});
      if(await storage.sha256Object(key+'.json')!==hash(manifest))throw Error('Temporary manifest verification failed');
      if(!await stillCurrent())return 'registryChanged';
      if(!await referencesCurrent()||evidence&&diskVersion(await source.stat(evidence.path))!==evidence.version||
        diskVersion(await source.stat(target.path))!==target.version)return 'fileChanged';
      await source.upload(target.path,replacement.bytes);
      if(hash(await source.download(target.path))!==hash(replacement.bytes))
        throw Object.assign(new Error('Upload verification failed'),{doctorDiskCode:'verificationMismatch'});
      return status;
    });
  }
  async function repairPeriod(patient,target,evidence,owns,stillCurrent){
    return repairWithBackup(patient,target,evidence,stillCurrent,(bytes,reference)=>{
      const corroboration=readPlanDates(reference);
      const {episode,registryDischarge}=patient;
      if(corroboration.admission!==episode||corroboration.discharge!==registryDischarge||
        !owns(corroboration.patient,evidence.path))return null;
      const replacement=repairPlanPeriod(bytes,episode,registryDischarge);
      return replacement&&owns(replacement.patient,target.path)?{replacement,status:'periodRepaired'}:null;
    });
  }
  async function repairSurname(patient,target,stillCurrent){
    return repairWithBackup(patient,target,null,stillCurrent,bytes=>{
      const replacement=repairPlanSurname(bytes,{expectedPatient:target.patient,surname:target.surname,
        admission:patient.episode,discharge:patient.registryDischarge});
      return replacement?{replacement,status:'surnameRepaired'}:null;
    },target.references);
  }
  async function cleanup(){
    if(!policy)return;
    await prepare();
    const [jobs]=await sql`SELECT id,targets FROM doctor_smart_write_jobs
      WHERE status='synced' AND scope=${policy.scope} AND cleanup_done=false LIMIT 50`;
    for(const job of jobs){
      for(const target of job.targets){
        for(const version of new Set([target.version,...(target.backupVersions||[])])){
          const key=keyFor(job.id,{...target,version});
          if(await storage.removeObject(key)!==true||await storage.removeObject(key+'.json')!==true)throw Error('Temporary cleanup failed');
        }
      }
      await sql`UPDATE doctor_smart_write_jobs SET cleanup_done=true WHERE id=${job.id}`;
    }
  }
  return {prepare,enqueue,status,detail,manualDate,run,repairPeriod,repairSurname,cleanup,enabled:Boolean(policy),backfillEnabled:Boolean(policy&&backfill)};
}
