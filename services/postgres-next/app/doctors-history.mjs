import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes} from 'node:crypto';
import {validIsoDate} from './doctors-xlsx.mjs';
import {fullName} from './doctors-roster.mjs';
import {withDoctorsHistoricalScan} from './doctors-historical-scan-lock.mjs';
import {archiveFinalServices,archiveNeedsLatestPlan,enrichArchivedClinical,matchArchivedConsultations} from './doctors-archive-clinical.mjs';
import {displayPhysician} from './doctors-local-physician.mjs';

const ID=/^[A-Za-z0-9_-]{43}$/u;
const DAY=86400000;
export const historyDay=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
const money=value=>Number.isSafeInteger(value)&&value>=0&&value<=100_000_000_000;
const maxPayload=24*1024*1024;

// Only the existing displayed fields are retained. Historical cards are
// read-only, contain no parent contact details or editable/current identifiers.
export function snapshotPatient(row){
  const fields=['id','childName','registryName','admission','discharge','dischargeSource','eegPlanned','eegCompleted','neuroPlanned','neuroCompleted','walkAllowed','psychologySessions','psychologists','psychologyStatus'];
  return {...Object.fromEntries(fields.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]])),parents:[],editable:false,hideable:false,nameEditable:false,eegEditable:false,neuroEditable:false,walkEditable:false,archived:true};
}
export function archivedPatient(entry,today){
  return entry?.missingCount>=2&&!entry.suppressed&&Boolean(entry.card?.childName)&&
    (!entry.card?.admission||validIsoDate(entry.card.admission)&&entry.card.admission<=today);
}
export function archiveDocumentsComplete(snapshot){
  return Boolean(snapshot?.documents?.length&&Array.isArray(snapshot.view?.types)&&snapshot.view.types.length&&
    snapshot.view.types.every(type=>['available','missing'].includes(type.status)));
}
export function mergeArchiveDocuments(previous,fresh){
  if(!previous)return fresh;
  if(!fresh?.documents?.length)return previous;
  const docs=[],seen=new Map(),replacement=new Map();
  for(const doc of [...fresh.documents,...(previous.documents||[])]){
    // Identical verified copies need not appear twice merely because Disk
    // metadata changed. Never deduplicate distinct blocks or document types.
    const fingerprint=createHash('sha256').update(JSON.stringify([doc.type,doc.blocks])).digest('hex');
    if(seen.has(fingerprint)){replacement.set(doc.id,seen.get(fingerprint));continue;}
    seen.set(fingerprint,doc.id);docs.push(doc);
  }
  const ids=new Set(docs.map(doc=>doc.id));
  const types=new Map();
  for(const row of [...(previous.view?.types||[]),...(fresh.view?.types||[])]){
    const old=types.get(row.type);
    const documents=[...(row.documents||[]),...(old?.documents||[])].filter((doc,i,list)=>ids.has(doc.id)&&list.findIndex(x=>x.id===doc.id)===i);
    types.set(row.type,{...old,...row,documents,status:documents.length?'available':row.status});
  }
  const selected=fresh.latestPlanIds?.length?fresh.latestPlanIds:previous.latestPlanIds??fresh.latestPlanIds;
  const latestPlanIds=Array.isArray(selected)?[...new Set(selected.map(id=>replacement.get(id)||id).filter(id=>ids.has(id)))]:selected;
  return {...fresh,view:{...previous.view,...fresh.view,types:[...types.values()],doctor:fresh.view?.doctor||previous.view?.doctor||null},documents:docs,latestPlanIds};
}
export function dailyPlanPoint(rows){
  const current=rows.filter(row=>!row.hidden);
  const known=current.filter(row=>money(row.totalKopecks));
  const sum=known.reduce((n,row)=>n+row.totalKopecks,0);
  return {patients:current.length,plans:known.length,totalKopecks:known.length||!current.length?sum:null,averageKopecks:known.length?Math.round(sum/known.length):null};
}

// A preliminary plan is a separate observation, never substitute it for an
// unavailable final total or add the two. Both can exist for one patient.
export function dailyPreliminaryPoint(rows){
  const current=rows.filter(row=>!row.hidden);
  const known=current.filter(row=>money(row.preliminaryTotalKopecks));
  const sum=known.reduce((n,row)=>n+row.preliminaryTotalKopecks,0);
  return {preliminaryPatients:current.length,preliminaryPlans:known.length,preliminaryTotalKopecks:known.length||!current.length?sum:null,preliminaryAverageKopecks:known.length?Math.round(sum/known.length):null};
}

// Choose each series independently: a partial final-plan scan must not erase
// a complete financial observation, nor block newly observed preliminary sums.
function keepPrevious(previous,current,plans,patients){
  if(current[plans]===current[patients])return false;
  if(previous[plans]===previous[patients]&&Number.isInteger(previous[plans]))return true;
  return previous[plans]>0&&current[plans]===0;
}
export function chooseDailyPlanPoint(previous,current){
  if(!previous||previous.day!==current.day)return current;
  const final=keepPrevious(previous,current,'plans','patients')?previous:current;
  if(!Object.hasOwn(previous,'preliminaryPlans')&&!Object.hasOwn(current,'preliminaryPlans'))return final;
  const preliminary=!Object.hasOwn(current,'preliminaryPlans')||keepPrevious(previous,current,'preliminaryPlans','preliminaryPatients')?previous:current;
  return {...final,preliminaryPatients:preliminary.preliminaryPatients,preliminaryPlans:preliminary.preliminaryPlans,
    preliminaryTotalKopecks:preliminary.preliminaryTotalKopecks,preliminaryAverageKopecks:preliminary.preliminaryAverageKopecks,preliminaryObservedAt:preliminary.preliminaryObservedAt};
}

export function createDoctorsHistory({sql,env,roster,source,documents,consultations,now=Date.now,rosterVersion=()=>String(now())}){
  const secret=env.NEXT_SESSION_SECRET;
  const enabled=Boolean(sql?.begin&&secret&&env.DOCTORS_GREENWOOD_SHEET_ID);
  // Scoped to the same configured roster and Disk as existing clinical cache;
  // no raw source paths, medical text or names in SQL columns or logs.
  const scope=enabled?createHmac('sha256',secret).update(JSON.stringify(['patient-history-v1',env.DOCTORS_GREENWOOD_SHEET_ID,env.DOCTORS_DISK_ROOT||''])).digest('hex'):'';
  const key=enabled?createHash('sha256').update('medsi-private-patient-history-v1\0').update(secret).digest():null;
  let prepared,working,clinicalWorking,timer,stopped=true,backfillWorking,firstBackfillVersion,backfillRetryAt=0;
  const prepare=()=>prepared||=(async()=>{
    await sql`CREATE TABLE IF NOT EXISTS doctor_patient_history (
      scope text NOT NULL, patient_id text NOT NULL, captured_at bigint NOT NULL, missing_count integer NOT NULL DEFAULT 0,
      suppressed boolean NOT NULL DEFAULT false, card_payload text NOT NULL, document_payload text, PRIMARY KEY(scope,patient_id)
    )`;
    await sql`ALTER TABLE doctor_patient_history ADD COLUMN IF NOT EXISTS discharge_day_key text`;
    await sql`ALTER TABLE doctor_patient_history ADD COLUMN IF NOT EXISTS clinical_summary_version integer NOT NULL DEFAULT 0`;
    await sql`ALTER TABLE doctor_patient_history ADD COLUMN IF NOT EXISTS clinical_psych_checked_at bigint NOT NULL DEFAULT 0`;
    await sql`CREATE INDEX IF NOT EXISTS doctor_patient_history_day_idx ON doctor_patient_history(scope,discharge_day_key) WHERE missing_count>=2 AND NOT suppressed`;
    await sql`CREATE TABLE IF NOT EXISTS doctor_hidden_patients (patient_id text PRIMARY KEY, hidden_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE TABLE IF NOT EXISTS doctor_history_backfill (scope text PRIMARY KEY, completed_at bigint NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS doctor_daily_plan_history (
      scope text NOT NULL, day date NOT NULL, observed_at bigint NOT NULL, roster_version text NOT NULL, payload text NOT NULL, PRIMARY KEY(scope,day)
    )`;
  })().catch(error=>{prepared=null;throw error;});
  const dayKey=day=>validIsoDate(day)?createHmac('sha256',secret).update(scope+':discharge:'+day).digest('hex'):null;
  function seal(id,value){
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
    cipher.setAAD(Buffer.from(scope+':'+id));
    const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
    if(data.length>maxPayload)throw Error('Snapshot too large');
    return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
  }
  function open(id,encoded){
    if(typeof encoded!=='string'||encoded.length>Math.ceil(maxPayload*4/3)+100)return null;
    try{
      const data=Buffer.from(encoded,'base64'),decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
      decipher.setAAD(Buffer.from(scope+':'+id));decipher.setAuthTag(data.subarray(12,28));
      return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8'));
    }catch{return null;}
  }
  async function capture({beforeRemoval=false}={}){
    if(!enabled)return false;
    if(working)return working;
    working=(async()=>{
      // Both calls reuse the healthy Greenwood cache and existing Disk/clinical
      // snapshots. No new folder crawl or financial request to Yandex.
      const options={cacheOnly:true,requireHealthy:true,includeHidden:true,includeWalkPermissions:true,allowLastHealthy:beforeRemoval};
      const version=rosterVersion();
      if(typeof version!=='string'||!version||version.length>100)return false;
      const registry=await source.current(options),rows=await roster.list(options);
      if(rosterVersion()!==version)return false;
      if(!Array.isArray(registry)||!Array.isArray(rows)||registry.length!==rows.length||rows.length>1000)return false;
      const byId=new Map(registry.map(p=>[p.id,p]));
      if(byId.size!==registry.length||new Set(rows.map(p=>p.id)).size!==rows.length||rows.some(p=>!ID.test(p.id)||!byId.has(p.id)))return false;
      const capturedAt=now(),day=historyDay(capturedAt);
      const batch=[];
      for(const row of rows){
        let snapshot=null;
        if(!row.hidden&&documents?.enabled){
          try{snapshot=await documents.snapshotVerified(byId.get(row.id),registry,{lastKnown:beforeRemoval});}catch{/* missing source remains unknown */}
        }
        let doctor=snapshot?.view?.doctor??displayPhysician(byId.get(row.id).registryDoctor);
        if(!row.hidden&&!snapshot&&documents?.snapshotPhysician)try{doctor=await documents.snapshotPhysician(byId.get(row.id));}catch{/* roster value remains */}
        batch.push({id:row.id,hidden:row.hidden===true,card:{...snapshotPatient(row),doctor},docs:snapshot?{view:snapshot.view,documents:snapshot.documents,latestPlanIds:snapshot.latestPlanIds,syncedAt:snapshot.syncedAt}:null,totalKopecks:snapshot?.fresh===false?null:snapshot?.totalKopecks??null,lastKnownTotalKopecks:snapshot?.totalKopecks??null,preliminaryTotalKopecks:snapshot?.fresh===false?null:snapshot?.preliminaryTotalKopecks??null,lastKnownPreliminaryTotalKopecks:snapshot?.preliminaryTotalKopecks??null});
      }
      if(rosterVersion()!==version)return false;
      await prepare();
      return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
        // Prevent old concurrent snapshots from restoring stale status or
        // incrementing absence more than once for the same observation.
        await tx`SELECT pg_advisory_xact_lock(hashtext(${scope}))`;
        const [[latest]]=await tx`SELECT observed_at,roster_version FROM doctor_daily_plan_history WHERE scope=${scope} ORDER BY observed_at DESC LIMIT 1`;
        if(latest?.observed_at!=null&&Number(latest.observed_at)>=capturedAt)return false;
        const ids=batch.map(p=>p.id);
        const [old]=await tx`SELECT patient_id,card_payload,document_payload FROM doctor_patient_history WHERE scope=${scope} AND patient_id=ANY(${ids}::text[])`;
        const previous=new Map(old.map(p=>[p.patient_id,p]));
        for(const entry of batch){
          if(entry.hidden){
            // Hidden/deleted patients must never be re-exposed by a snapshot.
            const payload=seal(entry.id,{card:entry.card,hasDocs:false});
            await tx`INSERT INTO doctor_patient_history(scope,patient_id,captured_at,missing_count,suppressed,card_payload)
              VALUES(${scope},${entry.id},${capturedAt},0,true,${payload})
              ON CONFLICT(scope,patient_id) DO UPDATE SET suppressed=true,missing_count=0`;
            continue;
          }
          const oldRow=previous.get(entry.id);
          const prior=open(entry.id,oldRow?.card_payload);
          const sameIdentity=prior?.card?.childName===entry.card.childName&&prior.card.admission===entry.card.admission;
          let docPayload=sameIdentity?oldRow?.document_payload||null:null;
          let docFingerprint=sameIdentity?prior?.docFingerprint||null:null;
          let docComplete=sameIdentity?prior?.docComplete===true:false;
          let missingPlan=sameIdentity?prior?.missingPlan!==false:true;
          if(entry.docs){
            // Identical verified content is not re-encrypted and rewritten
            // every two minutes. IDs include the verified document version.
            const fingerprint=createHash('sha256').update(JSON.stringify([entry.docs.view.doctor,entry.docs.view.types,entry.docs.documents.map(d=>d.id),entry.docs.latestPlanIds])).digest('hex');
            if(!docPayload||fingerprint!==docFingerprint){
              try{const priorDocs=docPayload?open(entry.id+':documents',docPayload):null;
                const partial=!entry.docs.documents.length||entry.docs.view?.types?.some(type=>['unavailable','unverified','loading','stale'].includes(type.status))||
                  priorDocs?.documents?.some(d=>d.type==='final')&&!entry.docs.documents.some(d=>d.type==='final');
                const merged=partial?mergeArchiveDocuments(priorDocs,entry.docs):entry.docs;
                docPayload=seal(entry.id+':documents',merged);docFingerprint=fingerprint;docComplete=archiveDocumentsComplete(merged);missingPlan=!['plan','final'].every(kind=>merged.view?.types?.some(type=>type.type===kind&&type.status==='available'));}
              catch{/* retain an older verified snapshot */}
            }
          }
          const totalKopecks=money(entry.lastKnownTotalKopecks)?entry.lastKnownTotalKopecks:sameIdentity&&money(prior?.totalKopecks)?prior.totalKopecks:null;
          const preliminaryTotalKopecks=money(entry.lastKnownPreliminaryTotalKopecks)?entry.lastKnownPreliminaryTotalKopecks:sameIdentity&&money(prior?.preliminaryTotalKopecks)?prior.preliminaryTotalKopecks:null;
          const payload=seal(entry.id,{card:entry.card,hasDocs:Boolean(docPayload),docComplete,missingPlan,docFingerprint,totalKopecks,preliminaryTotalKopecks});
          await tx`INSERT INTO doctor_patient_history(scope,patient_id,captured_at,missing_count,suppressed,card_payload,document_payload,discharge_day_key)
            VALUES(${scope},${entry.id},${capturedAt},0,false,${payload},${docPayload},${dayKey(entry.card.discharge)})
            ON CONFLICT(scope,patient_id) DO UPDATE SET captured_at=EXCLUDED.captured_at,missing_count=0,suppressed=false,card_payload=EXCLUDED.card_payload,document_payload=EXCLUDED.document_payload,discharge_day_key=EXCLUDED.discharge_day_key,clinical_summary_version=0,clinical_psych_checked_at=0`;
        }
        // A planned discharge date alone (or one temporary missing row) is
        // not an actual departure. Require two complete healthy observations.
        if(beforeRemoval)return true;
        if(latest?.roster_version!==version)await tx`UPDATE doctor_patient_history SET missing_count=LEAST(2,missing_count+1)
          WHERE scope=${scope} AND NOT suppressed AND NOT(patient_id=ANY(${ids}::text[])) AND missing_count<2`;
        // A confirmed same-day discharge belongs to today's financial overview.
        // Never add a prior-day admission again, or count someone who is still in the roster twice.
        const [departed]=await tx`SELECT h.patient_id,h.missing_count,h.suppressed,h.card_payload FROM doctor_patient_history h
          WHERE h.scope=${scope} AND h.discharge_day_key=${dayKey(day)} AND h.missing_count>=2 AND NOT h.suppressed
          AND NOT(h.patient_id=ANY(${ids}::text[])) AND NOT EXISTS(SELECT 1 FROM doctor_hidden_patients d WHERE d.patient_id=h.patient_id)`;
        const dischargeRows=departed.flatMap(row=>{
          const payload=open(row.patient_id,row.card_payload);
          return payload?.card?.discharge===day&&validIsoDate(payload.card.admission)&&payload.card.admission<=day&&archivedPatient({...payload,missingCount:row.missing_count,suppressed:row.suppressed},day)?[{totalKopecks:payload.totalKopecks??null,preliminaryTotalKopecks:payload.preliminaryTotalKopecks??null}]:[];
        });
        const observedAt=new Date(capturedAt).toISOString(),allRows=[...batch,...dischargeRows];
        const point={day,observedAt,...dailyPlanPoint(allRows),...dailyPreliminaryPoint(allRows),preliminaryObservedAt:observedAt,dischargedToday:dischargeRows.length};
        const [[todayRow]]=await tx`SELECT payload FROM doctor_daily_plan_history WHERE scope=${scope} AND day=${day}::date`;
        const best=chooseDailyPlanPoint(open('day:'+day,todayRow?.payload),point);
        await tx`INSERT INTO doctor_daily_plan_history(scope,day,observed_at,roster_version,payload)
          VALUES(${scope},${day}::date,${capturedAt},${version},${seal('day:'+day,best)})
          ON CONFLICT(scope,day) DO UPDATE SET observed_at=EXCLUDED.observed_at,roster_version=EXCLUDED.roster_version,payload=EXCLUDED.payload
          WHERE doctor_daily_plan_history.observed_at<EXCLUDED.observed_at`;
        return true;
      });
    })().finally(()=>{working=null;});
    return working;
  }
  async function captureBeforeRemoval(){
    if(working)await working;
    return capture({beforeRemoval:true});
  }
  async function rows(patientId=null){
    if(!enabled)return [];
    await prepare();
    const registry=await source.current({cacheOnly:true,requireHealthy:true});
    const ids=registry.map(r=>r.id);
    // Do not briefly expose a returned patient, or a hidden/deleted child
    // whose snapshot has not been refreshed yet.
    const [stored]=await sql`SELECT h.patient_id,h.captured_at,h.missing_count,h.suppressed,h.card_payload,CASE WHEN ${patientId}::text IS NULL THEN NULL ELSE h.document_payload END AS document_payload
      FROM doctor_patient_history h WHERE h.scope=${scope} AND h.missing_count>=2 AND NOT h.suppressed
      AND NOT(h.patient_id=ANY(${ids}::text[]))
      AND (${patientId}::text IS NULL OR h.patient_id=${patientId})
      AND NOT EXISTS(SELECT 1 FROM doctor_hidden_patients d WHERE d.patient_id=h.patient_id)
      ORDER BY h.captured_at DESC LIMIT 2000`;
    const today=historyDay(now());
    const candidates=stored.flatMap(row=>{
      const payload=open(row.patient_id,row.card_payload);
      const result=payload?{...payload,docs:patientId?open(row.patient_id+':documents',row.document_payload):null,missingCount:row.missing_count,suppressed:row.suppressed,capturedAt:Number(row.captured_at)}:null;
      return archivedPatient(result,today)?[result]:[];
    });
    const filtered=[];
    const matchesCurrent=documents?.historicalNameMatches?await documents.historicalNameMatches(registry):null;
    for(const result of candidates){
      // A returning patient may have a new episode-scoped roster ID.
      if(matchesCurrent?.(result.card))continue;
      if(result.card.discharge&&(!validIsoDate(result.card.discharge)||result.card.discharge>today||validIsoDate(result.card.admission)&&result.card.discharge<result.card.admission))
        result.card={...result.card,discharge:null,dischargeSource:null};
      filtered.push(result);
    }
    return filtered.sort((a,b)=>String(b.card.discharge||'').localeCompare(String(a.card.discharge||''))||String(a.card.childName).localeCompare(String(b.card.childName),'ru'));
  }
  async function archive({clinical=false}={}){
    return (await rows()).map(({card,hasDocs,capturedAt})=>{
      const {doctor,registryName,archiveClinicalEvidence,archiveFinalServices:finalServices,eegPlanned,eegCompleted,neuroPlanned,neuroCompleted,psychologySessions,psychologists,psychologyStatus,...visible}=card;
      const details=clinical?{archiveFinalServices:finalServices,eegPlanned,eegCompleted,neuroPlanned,neuroCompleted,psychologySessions,psychologists,psychologyStatus}:{};
      return {...visible,...details,archivedAt:new Date(capturedAt).toISOString(),documentsAvailable:clinical&&(hasDocs===true||Boolean(doctor))};
    });
  }
  async function inventory(patientId){
    if(!ID.test(patientId||''))return null;
    const [entry]=await rows(patientId);
    if(!entry)return null;
    if(!entry.docs)return {status:'missing',types:[],doctor:entry.card.doctor??null,doctorEditable:false};
    const final=archiveFinalServices(entry.card,entry.docs);
    const selected=new Set(entry.docs.latestPlanIds||[]);
    const types=(entry.docs.view.types||[]).map(type=>{
      if(type.type==='round')return {...type,archiveFinal:final.round,planned:final.source==='plan'?(final.round===true?true:final.plannedServices.round):final.round};
      if(type.type==='plan'&&selected.size)return {...type,documents:[...(type.documents||[])].sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id)))};
      return type;
    });
    return {...entry.docs.view,types,doctor:entry.card.doctor??entry.docs.view.doctor,doctorEditable:false};
  }
  async function document(patientId,documentId){
    if(!ID.test(patientId||'')||!ID.test(documentId||''))return null;
    const [entry]=await rows(patientId);
    return entry?.docs?.documents.find(d=>d.id===documentId)||null;
  }
  async function importStatus(){
    if(!enabled)return 'unavailable';
    await prepare();
    const [done]=await sql`SELECT completed_at FROM doctor_history_backfill WHERE scope=${scope}`;
    return done.length?'complete':backfillRetryAt>now()?'partial':'loading';
  }
  async function analytics(){
    if(!enabled)return [];
    await prepare();
    const cutoff=historyDay(now()-366*DAY);
    const [stored]=await sql`SELECT to_char(day,'YYYY-MM-DD') AS day,payload FROM doctor_daily_plan_history
      WHERE scope=${scope} AND day>=${cutoff}::date ORDER BY day`;
    return stored.flatMap(row=>{const point=open('day:'+row.day,row.payload);return point?[point]:[];});
  }
  async function repairArchiveClinical(){
    if(!enabled)return false;
    if(clinicalWorking)return clinicalWorking;
    clinicalWorking=(async()=>{
      await prepare();
      const registry=await source.current({cacheOnly:true,requireHealthy:true});
      const archived=await rows();
      if(!archived.length)return true;
      const snapshot=consultations?.configured?consultations.snapshot():null;
      const ready=snapshot?.status==='ready';
      const confirmed=ready?matchArchivedConsultations(archived.map(e=>e.card),snapshot.records,registry):new Map();
      const ids=archived.map(e=>e.card.id);
      // Read only encrypted candidate metadata. Decrypt one document snapshot
      // at a time; no clinical text enters the logs, current roster or HTTP.
      const [pending]=await sql`SELECT patient_id,card_payload,clinical_summary_version,clinical_psych_checked_at
        FROM doctor_patient_history WHERE scope=${scope} AND patient_id=ANY(${ids}::text[]) AND missing_count>=2 AND NOT suppressed
        AND (clinical_summary_version<3 OR (${ready} AND clinical_psych_checked_at=0))
        ORDER BY captured_at DESC LIMIT 100`;
      for(const row of pending){
        const id=row.patient_id,prior=open(id,row.card_payload);
        if(!prior?.card)continue;
        const [[stored]]=await sql`SELECT document_payload FROM doctor_patient_history WHERE scope=${scope} AND patient_id=${id}
          AND card_payload=${row.card_payload} AND missing_count>=2 AND NOT suppressed`;
        if(!stored)continue;
        const docs=stored.document_payload?open(id+':documents',stored.document_payload):null;
        const card=enrichArchivedClinical(prior.card,docs,confirmed.get(id));
        const needsLatestPlan=archiveNeedsLatestPlan(card,docs);
        if(needsLatestPlan&&!prior.needsLatestPlan)backfillRetryAt=0;
        const payload=seal(id,{...prior,card,needsLatestPlan,...(stored.document_payload&&!docs?{docComplete:false,hasDocs:false}:{})});
        await sql`UPDATE doctor_patient_history SET card_payload=${payload},clinical_summary_version=3,
          clinical_psych_checked_at=CASE WHEN ${ready} THEN ${now()} ELSE clinical_psych_checked_at END
          WHERE scope=${scope} AND patient_id=${id} AND missing_count>=2 AND NOT suppressed
          AND card_payload=${row.card_payload} AND document_payload IS NOT DISTINCT FROM ${stored.document_payload??null}::text
          AND NOT EXISTS(SELECT 1 FROM doctor_hidden_patients d WHERE d.patient_id=${id})`;
      }
      return true;
    })().finally(()=>{clinicalWorking=null;});
    return clinicalWorking;
  }
  async function backfill(){
    if(!documents?.historicalFolders||now()<backfillRetryAt)return;
    if(backfillWorking)return backfillWorking;
    const version=rosterVersion();
    if(!firstBackfillVersion){firstBackfillVersion=version;return;}
    if(version===firstBackfillVersion)return; // two complete observations
    await prepare();
    const [done]=await sql`SELECT completed_at FROM doctor_history_backfill WHERE scope=${scope}`;
    const repairing=done.length>0;
    backfillWorking=withDoctorsHistoricalScan(async()=>{
      const [old]=await sql`SELECT patient_id,card_payload,missing_count,suppressed,captured_at FROM doctor_patient_history WHERE scope=${scope}`;
      const known=old.flatMap(row=>{const data=open(row.patient_id,row.card_payload);return data?.card?[{...row,...data}]:[];});
      let incomplete=false;
      const needsRepair=row=>row.missing_count>=2&&!row.suppressed&&(!row.docComplete||row.needsLatestPlan===true||
        !row.historicalImport&&row.missingPlan!==false&&Number(row.captured_at)>=now()-7*DAY);
      if(repairing&&!known.some(needsRepair)){backfillRetryAt=now()+15*60*1000;return true;}
      for await(const folder of documents.historicalFolders()){
        if(folder.ambiguous){incomplete=true;continue;}
        let registry=await source.current({cacheOnly:true,requireHealthy:true});
        if(registry.some(folder.matches))continue;
        const matching=known.filter(row=>folder.matches(row.card));
        // Never reconstruct hidden, active, or ambiguous historic identities.
        if(matching.some(row=>row.suppressed||row.missing_count<2))continue;
        if(matching.length>1){incomplete=true;continue;}
        const existing=matching[0];
        if(repairing&&(!existing||!needsRepair(existing)))continue;
        let oldPayload=null,priorDocs=null;
        if(existing){
          const [[stored]]=await sql`SELECT document_payload FROM doctor_patient_history WHERE scope=${scope} AND patient_id=${existing.patient_id}`;
          oldPayload=stored?.document_payload??null;priorDocs=oldPayload?open(existing.patient_id+':documents',oldPayload):null;
          // Even older snapshots may be complete, but during the one-time
          // import verify missing types against the historic folder.
          if(!existing.needsLatestPlan&&priorDocs?.view?.types?.length&&priorDocs.view.types.every(x=>x.status==='available'))continue;
        }
        let loaded;try{loaded=await folder.load({admission:existing?.card.admission,discharge:existing?.card.discharge,knownPatient:Boolean(existing)});}catch{incomplete=true;continue;}
        if(!loaded)continue;
        const {patient,admission,discharge}=loaded,today=historyDay(now());
        const docs=mergeArchiveDocuments(priorDocs,loaded.docs);
        if(admission&&admission>today)continue;
        if(existing&&existing.card.admission!==admission&&existing.card.admission)continue;
        registry=await source.current({cacheOnly:true,requireHealthy:true});
        if(registry.some(folder.matches))continue;
        const id=existing?.patient_id||patient.id;
        // A prior explicit hide may predate any stored history card. Check the
        // actual Greenwood HMAC identity whenever its source date is known.
        const possibleIds=[id,...new Set([patient.childName,patient.registryName||patient.childName,...(existing?[existing.card.childName]:[])].map(name=>
          createHmac('sha256',secret).update('doctor-patient:greenwood:'+fullName(name)+'|'+(admission||'undated')).digest('base64url')))];
        const card=existing?{...existing.card,admission:existing.card.admission||admission,discharge:existing.card.discharge||discharge,doctor:existing.card.doctor||docs.view.doctor}
          :{...snapshotPatient({id,childName:patient.childName,registryName:patient.registryName,admission,discharge:discharge&&discharge<=today?discharge:null,dischargeSource:discharge&&discharge<=today?'disk':null}),doctor:docs.view.doctor};
        const clinicalCard=enrichArchivedClinical(card,docs,null);
        const payload=seal(id,{card:clinicalCard,needsLatestPlan:archiveNeedsLatestPlan(clinicalCard,docs),hasDocs:docs.documents.length>0,docComplete:archiveDocumentsComplete(docs),missingPlan:!['plan','final'].every(kind=>docs.view?.types?.some(type=>type.type===kind&&type.status==='available')),historicalImport:existing?existing.historicalImport===true:true,docFingerprint:null,totalKopecks:existing?.totalKopecks??null,preliminaryTotalKopecks:money(loaded.preliminaryTotalKopecks)?loaded.preliminaryTotalKopecks:existing?.preliminaryTotalKopecks??null});
        const documentPayload=docs.documents.length?seal(id+':documents',docs):null;
        await sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
          await tx`SELECT pg_advisory_xact_lock(hashtext(${scope}))`;
          const [hidden]=await tx`SELECT patient_id FROM doctor_hidden_patients WHERE patient_id=ANY(${possibleIds}::text[])`;
          if(hidden.length)return;
          if(existing){
            // A clinical enrichment may finish while Disk is being read.
            // Compare both encrypted snapshots, never overwrite a newer card.
            const [updated]=await tx`UPDATE doctor_patient_history SET card_payload=${payload},document_payload=${documentPayload},discharge_day_key=${dayKey(card.discharge)},clinical_summary_version=0
              WHERE scope=${scope} AND patient_id=${id} AND missing_count>=2 AND NOT suppressed AND document_payload IS NOT DISTINCT FROM ${oldPayload}::text
              AND card_payload=${existing.card_payload} RETURNING patient_id`;
            if(!updated.length)incomplete=true;
          }
          else await tx`INSERT INTO doctor_patient_history(scope,patient_id,captured_at,missing_count,suppressed,card_payload,document_payload,discharge_day_key)
            VALUES(${scope},${id},${now()},2,false,${payload},${documentPayload},${dayKey(card.discharge)}) ON CONFLICT DO NOTHING`;
        });
      }
      if(incomplete)throw Error('Historical document scan incomplete');
      if(repairing){backfillRetryAt=now()+15*60*1000;return true;}
      await sql`INSERT INTO doctor_history_backfill(scope,completed_at) VALUES(${scope},${now()}) ON CONFLICT DO NOTHING`;
      backfillRetryAt=now()+15*60*1000;console.info('MEDSI_PATIENT_HISTORY_BACKFILL_COMPLETE');return true;
    }).catch(()=>{backfillRetryAt=now()+15*60*1000;console.warn('MEDSI_PATIENT_HISTORY_BACKFILL_UNAVAILABLE');return false;}).finally(()=>{backfillWorking=null;});
    return backfillWorking;
  }
  async function cycle(){try{await source.current({requireHealthy:true,refresh:true});if(await capture()){void backfill().catch(()=>console.warn('MEDSI_PATIENT_HISTORY_BACKFILL_UNAVAILABLE'));await repairArchiveClinical();}}catch{console.warn('MEDSI_PATIENT_HISTORY_SNAPSHOT_UNAVAILABLE');}finally{if(!stopped){timer=setTimeout(cycle,120000);timer.unref?.();}}}
  function start(){if(!enabled||!stopped)return;stopped=false;timer=setTimeout(cycle,30000);timer.unref?.();}
  function stop(){stopped=true;clearTimeout(timer);}
  return {enabled,capture,captureBeforeRemoval,backfill,repairArchiveClinical,importStatus,start,stop,archive,inventory,document,analytics};
}
