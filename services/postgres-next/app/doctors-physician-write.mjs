import {createHash,randomUUID} from 'node:crypto';
import {allowedSmartPlanWritePath,diskVersion,verifyDiskBytes} from './doctors-disk.mjs';
import {normalizePlanPhysician,readPlanDates,readPlanPhysician,updatePlanPhysician,validIsoDate} from './doctors-xlsx.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const keyFor=(id,target)=>'doctor-plan-backups/physician-'+hash(JSON.stringify([id,target.path,target.version]))+'.xlsx';
const ready=plan=>Boolean(plan?.writeReady&&plan.physicianTargets?.length);
export function createDoctorsPhysicianWrite({sql,policy,source,root,storage}){
  let prepared;
  const prepare=()=>prepared||=(async()=>{
    await sql`CREATE TABLE IF NOT EXISTS doctor_treating_physician_changes (
      id uuid PRIMARY KEY, patient_id text NOT NULL, admission text NOT NULL,
      physician text NOT NULL, scope text, targets jsonb NOT NULL,
      status text NOT NULL, cleanup_done boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE INDEX IF NOT EXISTS doctor_treating_physician_patient ON doctor_treating_physician_changes(patient_id,admission,created_at DESC)`;
  })().catch(error=>{prepared=null;throw error;});
  async function latest(client,patient){
    const [[row]]=await client`SELECT * FROM doctor_treating_physician_changes
      WHERE patient_id=${patient.id} AND admission=${patient.episode} ORDER BY created_at DESC,id DESC LIMIT 1`;
    return row||null;
  }
  async function read(patient){
    if(!patient?.registry||!validIsoDate(patient.episode))return null;
    await prepare();
    const row=await latest(sql,patient);
    if(!row)return null;
    return {doctor:row.physician,doctorWriteStatus:row.scope!==(policy?.scope??null)&&row.status!=='synced'?'needsReview':row.status};
  }
  async function save(patient,value,plan){
    const doctor=normalizePlanPhysician(value);
    if(!doctor)return {ok:false,status:400,message:'Укажите фамилию и инициалы или имя врача.'};
    if(!patient?.registry||!validIsoDate(patient.episode))return {ok:false,status:404,message:'Пациент больше не в актуальном реестре.'};
    await prepare();
    return sql.begin({isolation:'serializableReadWrite'},async tx=>{
      await tx`SELECT pg_advisory_xact_lock(hashtext(${patient.id}))`;
      const id=randomUUID(),status=policy?'pending':'local';
      const targets=policy&&ready(plan)?plan.physicianTargets:[];
      await tx`INSERT INTO doctor_treating_physician_changes(id,patient_id,admission,physician,scope,targets,status)
        VALUES(${id},${patient.id},${patient.episode},${doctor},${policy?.scope??null},${JSON.stringify(targets)}::jsonb,${status})`;
      return {ok:true,doctor,doctorWriteStatus:status};
    });
  }
  async function run(patient,plan,owns,stillCurrent){
    if(!policy||!patient.registry||!validIsoDate(patient.episode))return null;
    await prepare();
    return sql.begin({isolation:'serializableReadWrite'},async tx=>{
      const [[lock]]=await tx`SELECT pg_try_advisory_xact_lock(hashtext(${patient.id})) AS owned`;
      if(!lock?.owned)return 'busy';
      const job=await latest(tx,patient);
      if(!job||job.scope!==policy.scope||job.status==='local')return null;
      const status=async value=>{await tx`UPDATE doctor_treating_physician_changes SET status=${value} WHERE id=${job.id}`;return value;};
      if(!ready(plan))return job.status;
      if(job.status==='synced'){
        // Do not silently overwrite an independent subsequent doctor edit.
        if(plan.physicianTargets.some(t=>t.doctor!==job.physician))return status('needsReview');
        return 'synced';
      }
      if(job.status==='needsReview')return 'needsReview';
      if(!job.targets.length){
        if(!await stillCurrent())return 'registryChanged';
        await tx`UPDATE doctor_treating_physician_changes SET targets=${JSON.stringify(plan.physicianTargets)}::jsonb WHERE id=${job.id}`;
        return 'queuedAgain';
      }
      const current=new Map(plan.physicianTargets.map(t=>[t.path,t]));
      if(current.size!==job.targets.length||job.targets.some(t=>!current.has(t.path)))return status('needsReview');
      const staged=[],rebased=[];
      let done=0,blocked=0;
      for(const target of job.targets){
        const fresh=current.get(target.path);
        if(!allowedSmartPlanWritePath(root,target.path)||fresh.admission!==target.admission){blocked++;rebased.push(target);continue;}
        let bytes,version,dates,field;
        try{
          bytes=await source.download(target.path);version=diskVersion(await source.stat(target.path));
          if(version!==fresh.version||!verifyDiskBytes(bytes,version))return 'fileChanged';
          dates=readPlanDates(bytes,{allowReversed:true,allowPlaceholder:true});
          field=readPlanPhysician(bytes);
        }catch{return 'fileChanged';}
        if(!owns(dates.patient,target.path)||dates.admission!==target.admission){blocked++;rebased.push(target);continue;}
        if(field?.doctor===job.physician){done++;rebased.push(target);continue;}
        if(!field||field.doctor!==target.doctor){blocked++;rebased.push(target);continue;}
        let next;
        try{next=updatePlanPhysician(bytes,job.physician);}catch{blocked++;rebased.push(target);continue;}
        const baseline={...target,version,backupVersions:[...new Set([...(target.backupVersions||[]),...(target.version===version?[]:[target.version])])]};
        staged.push({target:baseline,bytes,next});rebased.push(baseline);
      }
      if(rebased.some((target,i)=>target.version!==job.targets[i].version)){
        if(!await stillCurrent())return 'registryChanged';
        await tx`UPDATE doctor_treating_physician_changes SET targets=${JSON.stringify(rebased)}::jsonb WHERE id=${job.id}`;
        return 'queuedAgain';
      }
      if(!await stillCurrent())return 'registryChanged';
      for(const entry of staged){
        if(diskVersion(await source.stat(entry.target.path))!==entry.target.version)return 'fileChanged';
        const key=keyFor(job.id,entry.target);
        if(!await storage.hasObject(key))await storage.putBuffer(key,entry.bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{ifAbsent:true});
        if(await storage.sha256Object(key)!==hash(entry.bytes))throw Error('Temporary physician backup verification failed');
        const manifest=Buffer.from(JSON.stringify({operationId:job.id,path:entry.target.path,backupKey:key,originalSha256:hash(entry.bytes),replacementSha256:hash(entry.next)}));
        if(!await storage.hasObject(key+'.json'))await storage.putBuffer(key+'.json',manifest,'application/json',{ifAbsent:true});
        if(await storage.sha256Object(key+'.json')!==hash(manifest))throw Error('Temporary physician manifest verification failed');
      }
      for(const entry of staged){
        if(!await stillCurrent()||diskVersion(await source.stat(entry.target.path))!==entry.target.version)return done?await status('partial'):'fileChanged';
        try{
          await source.upload(entry.target.path,entry.next);
          if(hash(await source.download(entry.target.path))!==hash(entry.next))return status('partial');
          done++;
        }catch{return await status(done?'partial':'pending');}
      }
      if(done===job.targets.length){
        // Reconfirm the entire group, not just the individual PUT receipts.
        for(const target of job.targets){
          try{
            if(!await stillCurrent())return status('partial');
            const bytes=await source.download(target.path),version=diskVersion(await source.stat(target.path));
            if(!verifyDiskBytes(bytes,version))return status('partial');
            const dates=readPlanDates(bytes,{allowReversed:true,allowPlaceholder:true});
            if(!owns(dates.patient,target.path)||dates.admission!==target.admission||readPlanPhysician(bytes)?.doctor!==job.physician)return status('partial');
          }catch{return status('partial');}
        }
        return status('synced');
      }
      return status(done?'partial':blocked?'needsReview':'pending');
    });
  }
  async function cleanup(){
    if(!policy)return;
    await prepare();
    const [jobs]=await sql`SELECT id,targets FROM doctor_treating_physician_changes WHERE status='synced' AND scope=${policy.scope} AND cleanup_done=false LIMIT 50`;
    for(const job of jobs){
      for(const target of job.targets)for(const version of new Set([target.version,...(target.backupVersions||[])])){
        const key=keyFor(job.id,{...target,version});
        if(await storage.hasObject(key)&&await storage.removeObject(key)!==true)throw Error('Physician backup cleanup failed');
        if(await storage.hasObject(key+'.json')&&await storage.removeObject(key+'.json')!==true)throw Error('Physician manifest cleanup failed');
      }
      await sql`UPDATE doctor_treating_physician_changes SET cleanup_done=true WHERE id=${job.id}`;
    }
  }
  return {read,save,run,cleanup};
}
