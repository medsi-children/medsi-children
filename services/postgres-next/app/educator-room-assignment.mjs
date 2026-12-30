import {fullName} from './doctors-roster.mjs';

const word=/^\p{L}{2,}(?:-\p{L}{2,})*$/u;
const pair=(first,surname)=>{
  const names=[fullName(first),fullName(surname)];
  return names.every(n=>word.test(n))?names.sort().join(' '):null;
};
const patientPairs=patient=>new Set([patient.childName,patient.registryName].flatMap(value=>{
  const parts=fullName(value).split(' ');
  return parts.length>=2&&parts.length<=3&&parts.every(n=>word.test(n))?[pair(parts[0],parts[1])]:[];
}).filter(Boolean));

// This is presentation-only enrichment, never an identity or access link.
// Verify uniqueness both ways, including records that will not be rendered.
export function assignEducatorRooms(children,patients,visibleIds,readRoom){
  const childKeys=new Map(),edges=new Map(),reverse=new Map();
  for(const child of children){
    const id=String(child.child_id),key=pair(child.registered_first_name,child.surname);
    if(!key)continue;
    if(!childKeys.has(key))childKeys.set(key,new Set());
    childKeys.get(key).add(id);
  }
  for(const patient of patients){
    if(!patient.registry)continue;
    const matches=new Set([...patientPairs(patient)].flatMap(key=>[...(childKeys.get(key)||[])]));
    reverse.set(patient.id,matches);
    for(const id of matches){
      if(!edges.has(id))edges.set(id,[]);
      edges.get(id).push(patient);
    }
  }
  const rooms=new Map();
  for(const [id,matches] of edges){
    if(matches.length!==1)continue;
    const patient=matches[0];
    if(reverse.get(patient.id).size!==1||!visibleIds.has(patient.id))continue;
    const room=readRoom(patient,patients);
    if(typeof room==='string'&&/^[1-9]\d{0,3}$/.test(room))rooms.set(id,room);
  }
  return rooms;
}
