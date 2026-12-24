import {createHash} from 'node:crypto';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const MAX_AGE_MS=24*60*60*1000;
const EEG_ROSTER_FALLBACK_MS=30*60*1000;
const EEG_RULE='total-v1';
// Old persisted results were based on quantity. Keep dates, but never display
// those EEG flags until a scan has checked the actual Total column.
const currentEeg=value=>value.eegRule===EEG_RULE?value:{...value,eegPlanned:null,neuroPlanned:null};
export const doctorPatientKey=patient=>digest([patient.id,patient.childName,patient.episode,...(patient.registryName?[patient.registryName]:[])]);

export function doctorRosterKey(patients){
  return digest(patients.map(p=>[p.id,p.childName,p.episode,...(p.registryName?[p.registryName]:[])]).sort((a,b)=>a[0].localeCompare(b[0])));
}

// Presentation only. Keep file paths and versions in the live scanner, where
// ownership and the current file set must be checked before writing.
export function createDoctorsDiskSnapshot({sql,env,now}){
  const scope=digest(['doctor-disk-read-v1',env.DOCTORS_GREENWOOD_SHEET_ID,env.DOCTORS_DISK_ROOT,env.DOCTORS_DISK_TOKEN]);
  let prepared,local=null;
  const prepare=()=>prepared||=(sql`CREATE TABLE IF NOT EXISTS doctor_disk_read_snapshots (
    scope text PRIMARY KEY, roster_key text NOT NULL, scan_started bigint NOT NULL, dates jsonb NOT NULL)`
    .catch(error=>{prepared=null;throw error;}));

  async function loadSnapshot(){
    if(sql){
      try{
        await prepare();
        const [[row]]=await sql`SELECT roster_key,scan_started,dates FROM doctor_disk_read_snapshots WHERE scope=${scope}`;
        if(row&&(!local||Number(row.scan_started)>=local.scanStarted))
          local={rosterKey:row.roster_key,scanStarted:Number(row.scan_started),dates:row.dates};
      }catch{/* Keep the last in-process snapshot. */}
    }
    return local;
  }
  async function read(rosterKey){
    const snapshot=await loadSnapshot();
    return snapshot?.rosterKey===rosterKey?Object.fromEntries(Object.entries(snapshot.dates).map(([id,value])=>[id,currentEeg(value)])):{};
  }

  async function publish(rosterKey,scanStarted,dates){
    dates=Object.fromEntries(Object.entries(dates).map(([id,value])=>[id,{...value,eegRule:EEG_RULE}]));
    if(!local||scanStarted>local.scanStarted)local={rosterKey,scanStarted,dates};
    if(!sql)return;
    await prepare();
    await sql`INSERT INTO doctor_disk_read_snapshots(scope,roster_key,scan_started,dates)
      VALUES(${scope},${rosterKey},${scanStarted},${JSON.stringify(dates)}::jsonb)
      ON CONFLICT(scope) DO UPDATE SET roster_key=EXCLUDED.roster_key,
        scan_started=EXCLUDED.scan_started,dates=EXCLUDED.dates
      WHERE doctor_disk_read_snapshots.scan_started<EXCLUDED.scan_started`;
  }

  async function forRoster(patients){
    const key=doctorRosterKey(patients);
    const snapshot=await loadSnapshot();
    const at=now();
    if(snapshot?.rosterKey!==key){
      // A roster update must not erase a recently verified EEG from the
      // unchanged patient and admission while the next scan is pending.
      // Keep other date and write decisions on the exact-roster path.
      const dates=new Map();
      for(const patient of patients){
        const value=snapshot?.dates?.[patient.id];
        if(value?.patientKey===doctorPatientKey(patient)&&value.eegRule===EEG_RULE&&value.checkedAt>=at-EEG_ROSTER_FALLBACK_MS){
          const flags=Object.fromEntries(['eegPlanned','neuroPlanned'].filter(field=>typeof value[field]==='boolean').map(field=>[field,value[field]]));
          if(Object.keys(flags).length)dates.set(patient.id,flags);
        }
      }
      return {key,dates};
    }
    const dates=snapshot.dates;
    const cutoff=at-MAX_AGE_MS;
    return {key,dates:new Map(Object.entries(dates).flatMap(([id,value])=>{
      const fresh=value.checkedAt>=cutoff,scanFresh=value.scan?.checkedAt>=cutoff;
      if(fresh)return [[id,{...currentEeg(value),...(!scanFresh?{scan:undefined}:{})}]];
      return scanFresh?[[id,{scan:value.scan}]]:[];
    }))};
  }
  return {read,publish,forRoster};
}
