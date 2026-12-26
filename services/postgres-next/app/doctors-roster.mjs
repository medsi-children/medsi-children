import {createHmac} from 'node:crypto';
import {matchConsultations,consultationYears} from './psychology-consultations.mjs';

export function normalizePhone(value) {
  return /^(?:[78])?(\d{10})$/.exec(String(value || '').replace(/\D/g, ''))?.[1] || '';
}

export function fullName(value) {
  return String(value || '').normalize('NFC').toLocaleLowerCase('ru')
    .replace(/ё/g,'е').trim().replace(/\s+/gu,' ');
}

// Match only a full first name and surname. One surname edit is allowed
// for longer surnames; never resolve competing candidates automatically.
export function deletionNameMatch(first,surname,name){
  first=fullName(first);surname=fullName(surname);
  if(!/^[\p{L}-]{2,80}$/u.test(first)||!/^[\p{L}-]{2,80}$/u.test(surname))return false;
  const parts=fullName(name).split(' ');
  if(parts.length<2)return false;
  const close=(a,b)=>{
    if(a===b)return true;
    if(Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1)return false;
    if(a.length===b.length){
      const diff=[...a].map((x,i)=>x===b[i]?-1:i).filter(i=>i>=0);
      return diff.length===1||(diff.length===2&&diff[1]===diff[0]+1&&a[diff[0]]===b[diff[1]]&&a[diff[1]]===b[diff[0]]);
    }
    const [short,long]=a.length<b.length?[a,b]:[b,a];
    return [...long].some((_,i)=>long.slice(0,i)+long.slice(i+1)===short);
  };
  return (parts[0]===first&&close(surname,parts[1]))||(parts[1]===first&&close(surname,parts[0]));
}
export function uniqueDeletedPatient(child,patients,others,cutoff){
  const matches=patients.filter(p=>[p.childName,p.registryName].some(name=>deletionNameMatch(child.registered_first_name,child.surname,name)));
  if(matches.length!==1)return null;
  const p=matches[0];
  if(!p.episode||p.episode>cutoff)return null;
  if(others.some(other=>[p.childName,p.registryName].some(name=>deletionNameMatch(other.registered_first_name,other.surname,name))))return null;
  return p.id;
}

export function createDoctorsRoster(sql, env, {greenwood, plans, consultations} = {}) {
  const excluded = new Set(String(env.DOCTORS_EXCLUDED_PHONES || '').split(/[,;\n]+/).map(normalizePhone).filter(Boolean));
  const ref = key => createHmac('sha256', env.NEXT_SESSION_SECRET).update('doctor-patient:'+key).digest('base64url');

  // Explicit operator-verified links are episode-scoped opaque IDs. Never infer
  // contact ownership from a similar or even identical name alone.
  const verifiedLinks=(()=>{
    if(!env.DOCTORS_VERIFIED_CONTACT_LINKS)return new Map();
    try{
      const entries=JSON.parse(env.DOCTORS_VERIFIED_CONTACT_LINKS);
      const valid=id=>typeof id==='string' && /^[A-Za-z0-9_-]{43}$/.test(id);
      if(!Array.isArray(entries) || entries.some(pair=>!Array.isArray(pair)||pair.length!==2||!pair.every(valid)))throw Error();
      if(new Set(entries.map(pair=>pair[0])).size!==entries.length || new Set(entries.map(pair=>pair[1])).size!==entries.length)throw Error();
      return new Map(entries);
    }catch{console.warn('MEDSI_DOCTORS_CONTACT_LINKS_INVALID');return new Map();}
  })();
  async function listBot() {
    const [rows] = await sql`SELECT p.phone10,p.parent_name,p.relationship,p.child_name,p.child_id,
      c.registered_first_name,c.surname
      FROM parent_profiles p JOIN parent_auth_profiles a ON a.phone10=p.phone10
      LEFT JOIN children c ON c.child_id=p.child_id ORDER BY p.phone10`;
    const patients = new Map();
    for (const row of rows) {
      const phone = normalizePhone(row.phone10);
      if (!phone || excluded.has(phone)) continue;
      const key = row.child_id ? 'child:'+row.child_id : 'pending:'+phone;
      if (!patients.has(key)) {
        const childName = [row.registered_first_name,row.surname].filter(Boolean).join(' ') || row.child_name;
        patients.set(key, {id:ref(key),childName,parents:[],childId:row.child_id || null});
      }
      patients.get(key).parents.push({phone:'+7'+phone,parentName:row.parent_name,relationship:row.relationship});
    }
    return [...patients.values()];
  }

  async function current(options) {
    if(!greenwood?.configured)return listBot();
    const rows = await greenwood.read(options);
    // The tab contains no verified contact identifier. Keep contacts in the
    // bot's phone directory and avoid assigning them to a possible namesake.
    const patients=rows.map(row=>({id:ref('greenwood:'+row.key),
      childName:row.childName,episode:row.episode,registry:true,registryDischarge:row.discharge||null,registryDoctor:row.registryDoctor??null,parents:[]}));
    await applyNames(patients);
    if(!verifiedLinks.size)return patients;
    const botPatients=new Map((await listBot()).filter(p=>p.childId).map(p=>[p.id,p]));
    const namePair=value=>fullName(value).split(' ').slice(0,2).sort().join(' ');
    for(const patient of patients){
      const bot=botPatients.get(verifiedLinks.get(patient.id));
      if(patient.episode && bot && [patient.childName,patient.registryName].some(name=>namePair(bot.childName)===namePair(name)))patient.parents=bot.parents;
    }
    return patients;
  }

  let nameSchema;
  const prepareNames=()=>nameSchema||=(sql`CREATE TABLE IF NOT EXISTS doctor_patient_names (patient_id text PRIMARY KEY, display_name text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), actor_role text NOT NULL)`
    .catch(error=>{nameSchema=null;throw error;}));
  async function applyNames(patients){
    if(!patients.length)return;
    await prepareNames();
    const [rows]=await sql`SELECT patient_id,display_name FROM doctor_patient_names WHERE patient_id=ANY(${patients.map(p=>p.id)}::text[])`;
    const names=new Map(rows.map(r=>[r.patient_id,r.display_name]));
    for(const p of patients){
      const name=names.get(p.id);
      if(name){p.registryName=p.childName;p.childName=name;}
    }
  }
  async function setPatientName(id,value,actor){
    const name=typeof value==='string'?value.normalize('NFC').trim().replace(/\s+/gu,' '):'';
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id)||!['doctor','administrator'].includes(actor)||
      name.length>160||!/^\p{L}{2,}(?:-\p{L}{2,})*(?: \p{L}{2,}(?:-\p{L}{2,})*){1,2}$/u.test(name))
      return {ok:false,status:400,message:'Укажите имя и фамилию пациента.'};
    const patient=(await current({fresh:true})).find(p=>p.id===id&&p.registry);
    if(!patient)return {ok:false,status:404,message:'Пациент больше не в реестре.'};
    await prepareVisibility();
    const [hidden]=await sql`SELECT patient_id FROM doctor_hidden_patients WHERE patient_id=${id}`;
    if(hidden.length)return {ok:false,status:409,message:'Пациент убран из списка.'};
    const original=patient.registryName||patient.childName;
    if(name===original)await sql`DELETE FROM doctor_patient_names WHERE patient_id=${id}`;
    else await sql`INSERT INTO doctor_patient_names(patient_id,display_name,actor_role) VALUES(${id},${name},${actor}) ON CONFLICT(patient_id) DO UPDATE SET display_name=EXCLUDED.display_name,actor_role=EXCLUDED.actor_role,updated_at=now()`;
    return {ok:true,childName:name,registryName:original};
  }
  let visibilitySchema;
  const prepareVisibility=()=>visibilitySchema||=(sql`CREATE TABLE IF NOT EXISTS doctor_hidden_patients (
    patient_id text PRIMARY KEY, hidden_at timestamptz NOT NULL DEFAULT now())`
    .catch(error=>{visibilitySchema=null;throw error;}));
  async function setHidden(id,hidden){
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id)||typeof hidden!=='boolean')
      return {ok:false,status:400,message:'Не удалось изменить список.'};
    if(!greenwood?.configured||!(await current({fresh:true})).some(patient=>patient.id===id))
      return {ok:false,status:404,message:'Пациент больше не в реестре.'};
    await prepareVisibility();
    if(hidden)await sql`INSERT INTO doctor_hidden_patients(patient_id) VALUES(${id}) ON CONFLICT DO NOTHING`;
    else await sql`DELETE FROM doctor_hidden_patients WHERE patient_id=${id}`;
    return {ok:true};
  }

  // Resolve the current registry episode before deletion, then persist only
  // its opaque ID in the same transaction as the final guardian removal.
  async function deletionSnapshot(){
    if(!greenwood?.configured)return [];
    try{return await current({fresh:true});}catch{return [];}
  }
  async function hideDeletedChild(tx,child,others,snapshot,timestamp){
    const cutoff=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(timestamp));
    const id=uniqueDeletedPatient(child,snapshot,others,cutoff);
    if(!id)return false;
    await tx`CREATE TABLE IF NOT EXISTS doctor_hidden_patients (patient_id text PRIMARY KEY, hidden_at timestamptz NOT NULL DEFAULT now())`;
    await tx`INSERT INTO doctor_hidden_patients(patient_id) VALUES(${id}) ON CONFLICT DO NOTHING`;
    return true;
  }
  let eegSchema;
  const prepareEeg=()=>eegSchema||=(sql`CREATE TABLE IF NOT EXISTS doctor_eeg_completion (
    patient_id text PRIMARY KEY, completed boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), actor_role text NOT NULL)`
    .catch(error=>{eegSchema=null;throw error;}));
  async function setEegCompleted(id,completed,actor){
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id)||typeof completed!=='boolean'||!['doctor','administrator','educator'].includes(actor))
      return {ok:false,status:400,message:'Некорректная отметка ЭЭГ.'};
    const patient=(await list({includeHidden:false})).find(p=>p.id===id);
    if(!patient||patient.eegPlanned!==true||!patient.admission)
      return {ok:false,status:409,message:'ЭЭГ не подтверждена в актуальном плане.'};
    await prepareEeg();
    await sql`INSERT INTO doctor_eeg_completion(patient_id,completed,actor_role) VALUES(${id},${completed},${actor})
      ON CONFLICT(patient_id) DO UPDATE SET completed=EXCLUDED.completed,actor_role=EXCLUDED.actor_role,updated_at=now()`;
    return {ok:true,eegCompleted:completed};
  }
  let neuroSchema;
  const prepareNeuro=()=>neuroSchema||=(sql`CREATE TABLE IF NOT EXISTS doctor_neuro_completion (
    patient_id text PRIMARY KEY, completed boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), actor_role text NOT NULL)`
    .catch(error=>{neuroSchema=null;throw error;}));
  async function setNeuroCompleted(id,completed,actor){
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id)||typeof completed!=='boolean'||!['doctor','administrator','educator'].includes(actor))
      return {ok:false,status:400,message:'Некорректная отметка осмотра.'};
    const patient=(await list({includeHidden:false})).find(p=>p.id===id);
    if(!patient||patient.neuroPlanned!==true||!patient.admission)
      return {ok:false,status:409,message:'Осмотр невролога не подтверждён в актуальном плане.'};
    await prepareNeuro();
    await sql`INSERT INTO doctor_neuro_completion(patient_id,completed,actor_role) VALUES(${id},${completed},${actor})
      ON CONFLICT(patient_id) DO UPDATE SET completed=EXCLUDED.completed,actor_role=EXCLUDED.actor_role,updated_at=now()`;
    return {ok:true,neuroCompleted:completed};
  }
  let walkSchema;
  const prepareWalk=()=>walkSchema||=(sql`CREATE TABLE IF NOT EXISTS doctor_walk_permissions (
    patient_id text PRIMARY KEY, allowed boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), actor_role text NOT NULL)`
    .catch(error=>{walkSchema=null;throw error;}));
  async function setWalkAllowed(id,allowed,actor){
    if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id)||typeof allowed!=='boolean'||!['doctor','administrator','educator'].includes(actor))
      return {ok:false,status:400,message:'Некорректная отметка прогулки.'};
    const patient=(await list({includeHidden:false})).find(p=>p.id===id);
    if(!patient)return {ok:false,status:409,message:'Пациент больше не в списке.'};
    await prepareWalk();
    await sql`INSERT INTO doctor_walk_permissions(patient_id,allowed,actor_role) VALUES(${id},${allowed},${actor})
      ON CONFLICT(patient_id) DO UPDATE SET allowed=EXCLUDED.allowed,actor_role=EXCLUDED.actor_role,updated_at=now()`;
    return {ok:true,walkAllowed:allowed};
  }
  async function documentAccess(patientId) {
    // The roster is already synchronized by the server; no network request or
    // expensive clinical-plan/status calculation on a document navigation.
    if(!greenwood?.configured)return null;
    const rows=await greenwood.read({requireHealthy:true,cacheOnly:true});
    const patients=rows.map(row=>({id:ref('greenwood:'+row.key),childName:row.childName,episode:row.episode,registry:true,registryDischarge:row.discharge||null,registryDoctor:row.registryDoctor??null}));
    const patient=patients.find(p=>p.id===patientId);
    if(!patient)return null;
    await Promise.all([prepareNames(),prepareVisibility()]);
    const [metadata]=await sql`SELECT ids.patient_id,n.display_name,(h.patient_id IS NOT NULL) AS hidden
      FROM unnest(${patients.map(p=>p.id)}::text[]) AS ids(patient_id)
      LEFT JOIN doctor_patient_names n ON n.patient_id=ids.patient_id
      LEFT JOIN doctor_hidden_patients h ON h.patient_id=ids.patient_id`;
    const states=new Map(metadata.map(row=>[row.patient_id,row]));
    if(states.get(patientId)?.hidden!==false)return null;
    for(const p of patients){
      const name=states.get(p.id)?.display_name;
      if(name){p.registryName=p.childName;p.childName=name;}
    }
    return {patient,patients};
  }
  async function currentVisible(options) {
    const patients=await current(options);
    if(!greenwood?.configured||!patients.length)return patients;
    await prepareVisibility();
    const [rows]=await sql`SELECT patient_id FROM doctor_hidden_patients
      WHERE patient_id=ANY(${patients.map(patient=>patient.id)}::text[])`;
    const hidden=new Set(rows.map(row=>row.patient_id));
    return patients.filter(patient=>!hidden.has(patient.id));
  }
  async function list(options) {
    let patients=await current(options);
    const consultationSnapshot=consultations?.configured?consultations.snapshot():null;
    const matched=consultationSnapshot?.status==='ready'?matchConsultations(patients,consultationSnapshot.records):new Map();
    const diskDisplay=await plans?.readDiskDisplay?.(patients);
    const records=consultationSnapshot?.status==='ready'?consultationSnapshot.records:[];
    const years=consultationYears(patients,records);
    const adjusted=years.size?matchConsultations(patients.map(p=>years.has(p.id)?{...p,episode:years.get(p.id)}:p),records):null;
    let hidden=new Set();
    if(greenwood?.configured&&patients.length){
      await prepareVisibility();
      const [rows]=await sql`SELECT patient_id FROM doctor_hidden_patients
        WHERE patient_id=ANY(${patients.map(patient=>patient.id)}::text[])`;
      hidden=new Set(rows.map(row=>row.patient_id));
      if(!options?.includeHidden)patients=patients.filter(patient=>!hidden.has(patient.id));
    }
    const resultRows=await Promise.all(patients.map(async({childId,episode,registry,registryDischarge,registryDoctor,...details})=>{
      const clinical=registry&&!episode?null:await plans?.dates(details.id,{episode,registry,registryDischarge},diskDisplay,options?.includeSyncDiagnostics===true);
      // Keep the actual registry key for visibility, saved edits and Disk scans.
      const corrected=years.get(details.id);
      const useCorrection=corrected&&(!clinical?.admission||clinical.admission===episode)&&
        (!clinical?.discharge||clinical.discharge===registryDischarge)&&
        (!clinical?.dischargeSource||clinical.dischargeSource==='google')&&!greenwood.diagnostics?.().stale&&
        !diskDisplay?.dates.get(details.id)?.scan?.targetCount&&
        !['verified','admissionMismatch','conflict'].includes(clinical?.planStatus);
      const match=(useCorrection?adjusted:matched).get(details.id);
      const psychology=consultationSnapshot?{psychologyStatus:consultationSnapshot.status,psychologists:match?.psychologists||[],psychologySessions:match?.sessions||[]}:{};
      const patient={...details,...psychology,...(registry?{hideable:true,hidden:hidden.has(details.id)}:{})};
      // A row without a verified start date is visible but cannot be assigned
      // contacts or a plan from a possibly different stay.
      if(registry && !episode)return {...patient,admission:null,discharge:null,editable:false};
      const result={...patient,...clinical,admission:clinical?.admission || episode || null,discharge:clinical?.discharge || registryDischarge || null};
      return useCorrection?{...result,admission:corrected,yearAdjusted:true,editable:false}:result;
    }));
    const planned=resultRows.filter(p=>p.eegPlanned===true&&p.admission);
    if(greenwood?.configured&&planned.length){
      await prepareEeg();
      const [rows]=await sql`SELECT patient_id,completed FROM doctor_eeg_completion WHERE patient_id=ANY(${planned.map(p=>p.id)}::text[])`;
      const marks=new Map(rows.map(r=>[r.patient_id,r.completed]));
      for(const p of planned)p.eegCompleted=marks.get(p.id)??null;
    }
    const neuro=resultRows.filter(p=>p.neuroPlanned===true&&p.admission);
    if(greenwood?.configured&&neuro.length){
      await prepareNeuro();
      const [rows]=await sql`SELECT patient_id,completed FROM doctor_neuro_completion WHERE patient_id=ANY(${neuro.map(p=>p.id)}::text[])`;
      const marks=new Map(rows.map(r=>[r.patient_id,r.completed]));
      for(const p of neuro)p.neuroCompleted=marks.get(p.id)??null;
    }
    if(options?.includeWalkPermissions&&resultRows.length){
      await prepareWalk();
      const [rows]=await sql`SELECT patient_id,allowed FROM doctor_walk_permissions WHERE patient_id=ANY(${resultRows.map(p=>p.id)}::text[])`;
      const marks=new Map(rows.map(r=>[r.patient_id,r.allowed===true]));
      for(const p of resultRows)p.walkAllowed=marks.get(p.id)===true;
    }
    return resultRows;
  }
  return {list,listBot,current,currentVisible,documentAccess,setHidden,setEegCompleted,setNeuroCompleted,setWalkAllowed,setPatientName,deletionSnapshot,hideDeletedChild};
}
