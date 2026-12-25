import {validIsoDate} from './doctors-xlsx.mjs';

// A manual assignment belongs only to the current bot roster. It never
// modifies clinical source documents or starts a Disk synchronization.
export function createDoctorsLocalPhysician({sql}){
  let prepared;
  const prepare=()=>prepared||=sql`CREATE TABLE IF NOT EXISTS doctor_local_physicians (
    patient_id text NOT NULL, admission text NOT NULL, doctor text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (patient_id, admission))`.catch(err=>{prepared=null;throw err;});
  const valid=patient=>patient?.registry===true&&typeof patient.id==='string'&&validIsoDate(patient.episode);
  async function read(patient){
    if(!valid(patient))return null;
    await prepare();
    const [[row]]=await sql`SELECT doctor FROM doctor_local_physicians WHERE patient_id=${patient.id} AND admission=${patient.episode}`;
    return row?{doctor:row.doctor,doctorWriteStatus:'local'}:null;
  }
  async function save(patient,value){
    if(!valid(patient))return {ok:false,status:404,message:'Пациент больше не в актуальном реестре.'};
    const doctor=typeof value==='string'?value.trim().replace(/\s+/gu,' ').replace(/\.\s*/gu,'. ').trim():'';
    if(doctor.length>100||!/^\p{Lu}[\p{L}-]+\s+(?:(?:\p{Lu}\s*\.\s*){1,2}|\p{Lu}[\p{L}-]+(?:\s+\p{Lu}[\p{L}-]+)?)$/u.test(doctor))
      return {ok:false,status:400,message:'Укажите фамилию и инициалы или имя врача.'};
    await prepare();
    await sql`INSERT INTO doctor_local_physicians(patient_id,admission,doctor) VALUES(${patient.id},${patient.episode},${doctor})
      ON CONFLICT(patient_id,admission) DO UPDATE SET doctor=EXCLUDED.doctor,updated_at=now()`;
    return {ok:true,doctor,doctorWriteStatus:'local'};
  }
  return {read,save};
}
