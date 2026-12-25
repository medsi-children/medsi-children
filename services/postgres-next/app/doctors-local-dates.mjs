import {createHash,randomUUID} from 'node:crypto';
import {validIsoDate} from './doctors-xlsx.mjs';

// Explicit doctor edits override independently verified read-only Disk dates.
const outcomes={queuedAgain:'writeQueued',backfillQueued:'writeQueued',rebased:'writeRebased',pending:'writePending',needsReview:'writeNeedsReview',busy:'writeBusy',backfillWaiting:'writePlanNotReady',backfillDisabled:'backfillDisabled',backfillStatusBlocked:'backfillStatusBlocked',recheckNeeded:'writePlanNotReady',fileChanged:'fileChanged',registryChanged:'registryChanged',conflict:'conflictUnknown'};
// Never read legacy snapshots or replay old Disk operations.
export function createDoctorsLocalDates({sql,greenwood,listPatients,diskRead}){
  const writer=diskRead?.writer;
  let prepared;
  const prepare=()=>prepared||=(async()=>{
    await sql`CREATE TABLE IF NOT EXISTS doctor_discharge_changes (
      id uuid PRIMARY KEY, patient_id text NOT NULL, version text NOT NULL,
      admission text, desired text NOT NULL, expected jsonb NOT NULL,
      status text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now())`;
    await writer?.prepare();
  })().catch(error=>{prepared=null;throw error;});
  async function latest(client,id){
    const [[row]]=await client`SELECT id,admission,desired,status FROM doctor_discharge_changes
      WHERE patient_id=${id} ORDER BY created_at DESC,id DESC LIMIT 1`;
    return row;
  }
  function view(patient,row,writeStatus,diskDisplay,livePlan){
    const registryAdmission=validIsoDate(patient.episode)?patient.episode:null;
    const plan=diskDisplay?diskDisplay.dates.get(patient.id):livePlan;
    const admission=validIsoDate(plan?.planAdmission)?plan.planAdmission:registryAdmission;
    const registry=admission&&validIsoDate(patient.registryDischarge)&&patient.registryDischarge>=admission
      ?patient.registryDischarge:null;
    const override=admission&&row?.admission===registryAdmission&&validIsoDate(row.desired)&&row.desired>=admission&&
      ['local','pending','conflict','synced'].includes(row.status)?row.desired:null;
    const verified=plan?.status==='verified'&&validIsoDate(plan.discharge)&&plan.discharge>=admission?plan.discharge:null;
    const candidate=plan?.status==='admissionMismatch'&&admission&&validIsoDate(plan.candidateDischarge)&&plan.candidateDischarge>=admission
      ?plan.candidateDischarge:null;
    // Greenwood receives preliminary dates. A verified Disk plan supersedes
    // them. A candidate for a different admission stays behind Greenwood.
    return {admission,discharge:override||verified||registry||candidate,
      dischargeSource:override?'doctor':verified?(plan.kind==='preliminary'?'disk-preliminary':'disk'):registry?'google':candidate?'disk-candidate':null,
      planStatus:plan?.status||(diskRead?'checking':null),
      diskWriteStatus:override?(writeStatus||(writer?.enabled?'notQueued':null)):null,
      unverifiedPlans:plan?.unverified||0,
      revision:createHash('sha256').update(JSON.stringify([patient.id,admission,registry,verified,candidate,plan?.status||null,livePlan?.writeReady?livePlan.targets:[],row?.id||null,writeStatus])).digest('hex'),
      syncConflict:false,editable:Boolean(patient.registry&&admission)};
  }
  async function dates(id,patient,diskDisplay,includeSyncDiagnostics=false){
    if(!patient?.registry)return {admission:null,discharge:null,editable:false,syncConflict:false};
    await prepare();
    const row=await latest(sql,id);
    const live=diskRead?.get(id,patient.episode,diskDisplay?.key),status=await writer?.status(sql,row?.id);
    const result=view({...patient,id},row,status,diskDisplay,live);
    const plan=diskDisplay?diskDisplay.dates.get(id):live;
    for(const field of ['eegPlanned','neuroPlanned'])result[field]=!diskRead?.failure?.()&&typeof plan?.[field]==='boolean'?plan[field]:null;
    const savedScan=diskDisplay?.dates.get(id)?.scan;
    const scan=live||savedScan;
    const targetCount=live?.targets?.length??savedScan?.targetCount??0;
    const planDates=live?[...new Set((live.targets||[]).map(t=>t.discharge).filter(validIsoDate))].sort():savedScan?.planDates||[];
    const manual=result.dischargeSource==='doctor';
    const suggestion=!manual&&live?.monthSuggestion&&live.writeReady?live.monthSuggestion:null;
    if(result.dischargeSource==='google'&&scan?.reason==='sampleDischargeMissing')result.dischargeOnlyInRegistry=true;
    const observedIssue=['reversedDischarge','currentFolderAdmissionMismatch','admissionMismatch','patientMismatch','ambiguousIdentity','templatePlan','unmatchedCandidate',
      'givenNameDiffers','surnameLooksSimilar','patronymicDiffers','sampleUnreadable','sampleIdentityUnverified','samplePeriodDiffers','periodRepairPending','periodNeedsReview','planConflict','ambiguousPlanSheet','ambiguousPlanFields','missingPlanFields','formulaPlanDate','unsupportedDateFormat','invalidPlan',
      'dischargePlaceholder','noFolder','noPlan','otherEpisode','unsupportedFile','diskDenied','diskRateLimited','diskNetwork','diskResourceMissing','fileTooLarge','scanLimit','nestedFolderLimit','folderLimit','missingHash','fileRead','folderRead','diskReadFailed','nameUnrecognized','ambiguousFolder'].includes(scan?.reason);
    const drift=manual&&status==='synced'&&scan?.writeResult==='dateChanged';
    const failure=diskRead?.failure?.();
    const reasonForRead=failure?.reason||scan?.writeError||(observedIssue?scan.reason:null);
    if(drift)result.diskWriteStatus='needsReview';
    if(includeSyncDiagnostics&&(drift||reasonForRead||manual&&status!=='synced')){
      const job=manual?await writer?.detail?.(sql,row?.id):null;
      const scanState=diskRead?.scanState?.(id,patient.episode,diskDisplay?.key);
      const automaticBlank=manual&&writer?.enabled&&job?.reason!=='writeScopeChanged'&&live?.writeReady&&['dischargePlaceholder','planConflict'].includes(scan?.reason)&&['pending','needsReview'].includes(status)&&!failure&&!scan?.writeError;
      const reason=drift?'dateChanged':automaticBlank?'writePending':!manual||status==='synced'?reasonForRead:!writer?.enabled?(diskRead?.disabledReason?.()||'writeDisabled'):job?.reason==='writeScopeChanged'?'writeScopeChanged':
        failure?.reason||scan?.writeError||scan?.reason||job?.reason||
        (scan?.writeResult!=='synced'?outcomes[scan?.writeResult]:null)||
        (!writer?.backfillEnabled&&!job?'backfillDisabled':!live&&scanState?scanState:status==='conflict'?'conflictUnknown':status==='needsReview'?'writeNeedsReview':status==='pending'?'writePending':targetCount?'writeNotQueued':scanState||'scanNotStarted');
      result.syncIssue={reason,targetCount,planDates,...(validIsoDate(scan?.planAdmission)&&targetCount?{planAdmission:scan.planAdmission}:{}),...(suggestion?{suggestion}:{}),...(manual&&live?.monthSuggestion?{confirmedDate:result.discharge,originalDate:live.monthSuggestion.original}:{}),...(['currentFolderAdmissionMismatch','admissionMismatch'].includes(reason)&&validIsoDate(scan?.foundAdmission)?{foundAdmission:scan.foundAdmission,registryAdmission:patient.episode}:{}),checkedAt:failure?.checkedAt|| (scan?.checkedAt?new Date(scan.checkedAt).toISOString():null),checking:diskRead?.syncState?.(id)==='checking'||reason==='scanRunning',retryable:Boolean(diskRead?.diagnostics().enabled),canConfirm:Boolean(suggestion&&result.editable)};
    }
    return result;
  }
  async function enqueue(id,date,revision,{confirmSuggestion=false}={}){
    if(typeof id!=='string'||!validIsoDate(date)||typeof revision!=='string')
      return {ok:false,status:400,message:'Укажите корректную дату выписки.'};
    if(!greenwood.configured)return {ok:false,status:503,message:'Реестр не подключён.'};
    const patients=await listPatients({fresh:true});
    const patient=patients.find(p=>p.id===id);
    if(!patient?.registry)return {ok:false,status:404,message:'Пациент больше не в списке.'};
    if(!validIsoDate(patient.episode))
      return {ok:false,status:400,message:'Проверьте дату поступления и выписки.'};
    const diskDisplay=await diskRead?.readDisplay?.(patients);
    await prepare();
    const saved=await sql.begin({isolation:'serializableReadWrite'},async tx=>{
      await tx`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      const row=await latest(tx,id);
      const writeStatus=await writer?.status(tx,row?.id);
      const livePlan=diskRead?.get(id,patient.episode,diskDisplay?.key);
      const current=view(patient,row,writeStatus,diskDisplay,livePlan);
      if(!current.admission||date<current.admission)return {ok:false,status:400,message:'Проверьте дату поступления и выписки.'};
      if(current.revision!==revision)
        return {ok:false,status:409,message:'Данные изменились. Обновите карточку пациента.'};
      if(confirmSuggestion&&(current.dischargeSource==='doctor'||!livePlan?.writeReady||livePlan.monthSuggestion?.date!==date||!await diskRead.validateSuggestion(id,patient.episode,diskDisplay?.key,date)))
        return {ok:false,status:409,message:'Подсказка уже не актуальна. Обновите карточку пациента.'};
      if(current.dischargeSource==='doctor'&&current.discharge===date&&(!writer?.enabled||writeStatus==='pending'||writeStatus==='synced'&&livePlan?.writeResult!=='dateChanged'))return {ok:true};
      await tx`UPDATE doctor_discharge_changes SET status='superseded'
        WHERE patient_id=${id} AND status='pending'`;
      const operationId=randomUUID();
      await tx`INSERT INTO doctor_discharge_changes(id,patient_id,version,admission,desired,expected,status)
        VALUES(${operationId},${id},${revision},${patient.episode},${date},'{}'::jsonb,'local')`;
      await writer?.enqueue(tx,operationId,patient,date,livePlan);
      return {ok:true};
    });
    if(saved.ok)diskRead?.retry?.(id);
    return saved;
  }
  async function confirmSuggestion(id,date,revision){
    const result=await enqueue(id,date,revision,{confirmSuggestion:true});
    return result;
  }
  async function retry(id){
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id))return {ok:false,status:400,message:'Некорректный пациент.'};
    if(!diskRead?.diagnostics().enabled)return {ok:false,status:409,message:'Яндекс Диск не подключён.'};
    const patient=(await listPatients({fresh:true})).find(p=>p.id===id);
    if(!patient?.registry||!validIsoDate(patient.episode))return {ok:false,status:404,message:'Пациент больше не в актуальном реестре.'};
    return diskRead.retry(id)?{ok:true,queued:true}:{ok:false,status:503,message:'Яндекс Диск временно недоступен.'};
  }
  return {dates,enqueue,retry,confirmSuggestion,readDiskDisplay:patients=>diskRead?.readDisplay?.(patients),diagnostics:()=>({mode:writer?.enabled?'google-disk-write-local':diskRead?'google-disk-read-local':'google-local',
    diskEnabled:Boolean(diskRead?.diagnostics().enabled),registryConfigured:greenwood.configured,
    ...greenwood.diagnostics(),...(diskRead?{disk:diskRead.diagnostics()}: {})})};
}
