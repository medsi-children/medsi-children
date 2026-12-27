import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes} from 'node:crypto';
import {validIsoDate} from './doctors-xlsx.mjs';
import {displayPhysician} from './doctors-local-physician.mjs';

const ID=/^[A-Za-z0-9_-]{43}$/u;
const DAY=86400000;
export const historyDay=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
const money=value=>Number.isSafeInteger(value)&&value>=0&&value<=100_000_000_000;
const maxPayload=24*1024*1024;

// Only the existing displayed fields are retained. Historical cards are
// read-only, contain no parent contact details or editable/current identifiers.
export function snapshotPatient(row){
  const fields=['id','childName','admission','discharge','dischargeSource','eegPlanned','eegCompleted','neuroPlanned','neuroCompleted','walkAllowed','psychologySessions','psychologists','psychologyStatus'];
  return {...Object.fromEntries(fields.filter(key=>Object.hasOwn(row,key)).map(key=>[key,row[key]])),parents:[],editable:false,hideable:false,nameEditable:false,eegEditable:false,neuroEditable:false,walkEditable:false,archived:true};
}
export function archivedPatient(entry,today){
  return entry?.missingCount>=2&&!entry.suppressed&&validIsoDate(entry.card?.admission)&&validIsoDate(entry.card?.discharge)&&entry.card.discharge>=entry.card.admission&&entry.card.discharge<=today;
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

export function createDoctorsHistory({sql,env,roster,source,documents,now=Date.now,rosterVersion=()=>String(now())}){
  const secret=env.NEXT_SESSION_SECRET;
  const enabled=Boolean(sql?.begin&&secret&&env.DOCTORS_GREENWOOD_SHEET_ID);
  // Scoped to the same configured roster and Disk as existing clinical cache;
  // no raw source paths, medical text or names in SQL columns or logs.
  const scope=enabled?createHmac('sha256',secret).update(JSON.stringify(['patient-history-v1',env.DOCTORS_GREENWOOD_SHEET_ID,env.DOCTORS_DISK_ROOT||''])).digest('hex'):'';
  const key=enabled?createHash('sha256').update('medsi-private-patient-history-v1\0').update(secret).digest():null;
  let prepared,working,timer,stopped=true;
  const prepare=()=>prepared||=(async()=>{
    await sql`CREATE TABLE IF NOT EXISTS doctor_patient_history (
      scope text NOT NULL, patient_id text NOT NULL, captured_at bigint NOT NULL, missing_count integer NOT NULL DEFAULT 0,
      suppressed boolean NOT NULL DEFAULT false, card_payload text NOT NULL, document_payload text, PRIMARY KEY(scope,patient_id)
    )`;
    await sql`ALTER TABLE doctor_patient_history ADD COLUMN IF NOT EXISTS discharge_day_key text`;
    await sql`CREATE INDEX IF NOT EXISTS doctor_patient_history_day_idx ON doctor_patient_history(scope,discharge_day_key) WHERE missing_count>=2 AND NOT suppressed`;
    await sql`CREATE TABLE IF NOT EXISTS doctor_hidden_patients (patient_id text PRIMARY KEY, hidden_at timestamptz NOT NULL DEFAULT now())`;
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
      const options={cacheOnly:true,requireHealthy:true,includeHidden:true,includeWalkPermissions:true};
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
        batch.push({id:row.id,hidden:row.hidden===true,card:{...snapshotPatient(row),doctor},docs:snapshot?{view:snapshot.view,documents:snapshot.documents,syncedAt:snapshot.syncedAt}:null,totalKopecks:snapshot?.fresh===false?null:snapshot?.totalKopecks??null,lastKnownTotalKopecks:snapshot?.totalKopecks??null,preliminaryTotalKopecks:snapshot?.fresh===false?null:snapshot?.preliminaryTotalKopecks??null,lastKnownPreliminaryTotalKopecks:snapshot?.preliminaryTotalKopecks??null});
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
            await tx`UPDATE doctor_patient_history SET suppressed=true,missing_count=0 WHERE scope=${scope} AND patient_id=${entry.id}`;
            continue;
          }
          const oldRow=previous.get(entry.id);
          const prior=open(entry.id,oldRow?.card_payload);
          const sameIdentity=prior?.card?.childName===entry.card.childName&&prior.card.admission===entry.card.admission;
          let docPayload=sameIdentity?oldRow?.document_payload||null:null;
          let docFingerprint=sameIdentity?prior?.docFingerprint||null:null;
          if(entry.docs){
            // Identical verified content is not re-encrypted and rewritten
            // every two minutes. IDs include the verified document version.
            const fingerprint=createHash('sha256').update(JSON.stringify([entry.docs.view.doctor,entry.docs.view.types,entry.docs.documents.map(d=>d.id)])).digest('hex');
            if(!docPayload||fingerprint!==docFingerprint){
              try{docPayload=seal(entry.id+':documents',entry.docs);docFingerprint=fingerprint;}
              catch{/* retain an older verified snapshot */}
            }
          }
          const totalKopecks=money(entry.lastKnownTotalKopecks)?entry.lastKnownTotalKopecks:sameIdentity&&money(prior?.totalKopecks)?prior.totalKopecks:null;
          const preliminaryTotalKopecks=money(entry.lastKnownPreliminaryTotalKopecks)?entry.lastKnownPreliminaryTotalKopecks:sameIdentity&&money(prior?.preliminaryTotalKopecks)?prior.preliminaryTotalKopecks:null;
          const payload=seal(entry.id,{card:entry.card,hasDocs:Boolean(docPayload),docFingerprint,totalKopecks,preliminaryTotalKopecks});
          await tx`INSERT INTO doctor_patient_history(scope,patient_id,captured_at,missing_count,suppressed,card_payload,document_payload,discharge_day_key)
            VALUES(${scope},${entry.id},${capturedAt},0,false,${payload},${docPayload},${dayKey(entry.card.discharge)})
            ON CONFLICT(scope,patient_id) DO UPDATE SET captured_at=EXCLUDED.captured_at,missing_count=0,suppressed=false,card_payload=EXCLUDED.card_payload,document_payload=EXCLUDED.document_payload,discharge_day_key=EXCLUDED.discharge_day_key`;
        }
        // A planned discharge date alone (or one temporary missing row) is
        // not an actual departure. Require two complete healthy observations.
        if(latest?.roster_version!==version)await tx`UPDATE doctor_patient_history SET missing_count=LEAST(2,missing_count+1)
          WHERE scope=${scope} AND NOT suppressed AND NOT(patient_id=ANY(${ids}::text[])) AND missing_count<2`;
        // A confirmed same-day discharge belongs to today's financial overview.
        // Never add a prior-day admission again, or count someone who is still in the roster twice.
        const [departed]=await tx`SELECT h.patient_id,h.missing_count,h.suppressed,h.card_payload FROM doctor_patient_history h
          WHERE h.scope=${scope} AND h.discharge_day_key=${dayKey(day)} AND h.missing_count>=2 AND NOT h.suppressed
          AND NOT(h.patient_id=ANY(${ids}::text[])) AND NOT EXISTS(SELECT 1 FROM doctor_hidden_patients d WHERE d.patient_id=h.patient_id)`;
        const dischargeRows=departed.flatMap(row=>{
          const payload=open(row.patient_id,row.card_payload);
          return payload?.card?.discharge===day&&archivedPatient({...payload,missingCount:row.missing_count,suppressed:row.suppressed},day)?[{totalKopecks:payload.totalKopecks??null,preliminaryTotalKopecks:payload.preliminaryTotalKopecks??null}]:[];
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
    return stored.flatMap(row=>{
      const payload=open(row.patient_id,row.card_payload);
      const result=payload?{...payload,docs:patientId?open(row.patient_id+':documents',row.document_payload):null,missingCount:row.missing_count,suppressed:row.suppressed,capturedAt:Number(row.captured_at)}:null;
      return archivedPatient(result,today)?[result]:[];
    });
  }
  async function archive({clinical=false}={}){
    return (await rows()).map(({card,hasDocs,capturedAt})=>{
      const {doctor,...visible}=card;
      return {...visible,archivedAt:new Date(capturedAt).toISOString(),documentsAvailable:clinical&&(hasDocs===true||Boolean(doctor))};
    });
  }
  async function inventory(patientId){
    if(!ID.test(patientId||''))return null;
    const [entry]=await rows(patientId);
    return entry?entry.docs?{...entry.docs.view,doctor:entry.card.doctor??entry.docs.view.doctor,doctorEditable:false}:{status:'missing',types:[],doctor:entry.card.doctor??null,doctorEditable:false}:null;
  }
  async function document(patientId,documentId){
    if(!ID.test(patientId||'')||!ID.test(documentId||''))return null;
    const [entry]=await rows(patientId);
    return entry?.docs?.documents.find(d=>d.id===documentId)||null;
  }
  async function analytics(){
    if(!enabled)return [];
    await prepare();
    const cutoff=historyDay(now()-366*DAY);
    const [stored]=await sql`SELECT to_char(day,'YYYY-MM-DD') AS day,payload FROM doctor_daily_plan_history
      WHERE scope=${scope} AND day>=${cutoff}::date ORDER BY day`;
    return stored.flatMap(row=>{const point=open('day:'+row.day,row.payload);return point?[point]:[];});
  }
  async function cycle(){try{await capture();}catch{console.warn('MEDSI_PATIENT_HISTORY_SNAPSHOT_UNAVAILABLE');}finally{if(!stopped){timer=setTimeout(cycle,120000);timer.unref?.();}}}
  function start(){if(!enabled||!stopped)return;stopped=false;timer=setTimeout(cycle,30000);timer.unref?.();}
  function stop(){stopped=true;clearTimeout(timer);}
  return {enabled,capture,captureBeforeRemoval,start,stop,archive,inventory,document,analytics};
}
