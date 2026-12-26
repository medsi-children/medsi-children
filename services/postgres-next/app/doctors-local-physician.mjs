import {randomUUID} from 'node:crypto';
import {normalizePlanPhysician,validIsoDate} from './doctors-xlsx.mjs';

// Preserve existing local edits (including edits made under the former
// synchronization policy) using the existing episode-scoped table. This
// service has deliberately no Disk, Sheets, or backup-storage dependency.
export function normalizeLocalPhysician(value){
  const text=typeof value==='string'?value.normalize('NFC').trim().replace(/\s+/gu,' '):'';
  if(!text||text.length>100)return null;
  if(/^\p{L}{1,8}(?:\s*\/\s*\p{L}{1,8})*$/u.test(text))return text;
  return normalizePlanPhysician(text);
}
export function createDoctorsPhysicianStore({sql}){
  let prepared;
  const prepare=()=>prepared||=(async()=>{
    await sql`CREATE TABLE IF NOT EXISTS doctor_treating_physician_changes (
      id uuid PRIMARY KEY, patient_id text NOT NULL, admission text NOT NULL,
      physician text NOT NULL, scope text, targets jsonb NOT NULL,
      status text NOT NULL, cleanup_done boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now())`;
    await sql`CREATE INDEX IF NOT EXISTS doctor_treating_physician_patient ON doctor_treating_physician_changes(patient_id,admission,created_at DESC)`;
  })().catch(error=>{prepared=null;throw error;});
  const valid=patient=>patient?.registry&&validIsoDate(patient.episode);
  async function read(patient){
    if(!valid(patient))return null;
    await prepare();
    const [[row]]=await sql`SELECT physician FROM doctor_treating_physician_changes
      WHERE patient_id=${patient.id} AND admission=${patient.episode} ORDER BY created_at DESC,id DESC LIMIT 1`;
    // A previous pending/partial/synced operation is now only an override.
    return row?{doctor:row.physician,doctorWriteStatus:'local'}:null;
  }
  async function save(patient,value){
    const doctor=normalizeLocalPhysician(value);
    if(!doctor)return {ok:false,status:400,message:'Укажите врача: фамилию и инициалы или сокращение из реестра.'};
    if(!valid(patient))return {ok:false,status:404,message:'Пациент больше не в актуальном реестре.'};
    await prepare();
    return sql.begin({isolation:'serializableReadWrite'},async tx=>{
      await tx`SELECT pg_advisory_xact_lock(hashtext(${patient.id}))`;
      await tx`INSERT INTO doctor_treating_physician_changes(id,patient_id,admission,physician,scope,targets,status)
        VALUES(${randomUUID()},${patient.id},${patient.episode},${doctor},NULL,'[]'::jsonb,'local')`;
      return {ok:true,doctor,doctorWriteStatus:'local'};
    });
  }
  return {read,save};
}
