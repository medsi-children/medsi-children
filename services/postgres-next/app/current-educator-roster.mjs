import {createCurrentChildLinkStore} from './current-child-link-store.mjs';
import {effectiveParentRelationship} from './current-parent-relationship.mjs';
import {syncArchivedRelationship} from './parent-directory.mjs';
import {createCurrentReportBackfill} from './current-report-backfill.mjs';
import {canonicalCurrentName} from './current-child-identity.mjs';
const PHONE=/^\d{10}$/;
const ID=/^[A-Za-z0-9_-]{8,128}$/;
const name=x=>String(x||'').trim().normalize('NFC').replace(/\s+/g,' ');
const valid=(x,max=100)=>{const s=name(x);if(!s||s.length>max||/[<>\x00-\x1f]/.test(s))throw Error('Invalid name.');return s};
const validId=x=>{const s=String(x||'');if(!ID.test(s))throw Error('Invalid child ID.');return s};
const roomValue=x=>typeof x==='string'&&/^(?:50[1-9]|510)$/.test(x)?x:null;
const validRoom=x=>{if(x===null)return null;if(roomValue(x)!==null)return x;throw Error('Invalid room number.');};

// Only children with REGISTERED profiles appear in the registered-parent
// directory. The staff source itself keeps the unregistered children.
export function assembleCurrentEducatorRoster({children=[],profiles=[],current=[],
  authenticated=[],heads=[],nameVariants=[],includeWard=false}={}){
  const childById=new Map(children.map(c=>[String(c.child_id),c]));
  const registered=new Map(authenticated.map(x=>[String(x.phone10),x.created_at]));
  // Registration dates are immutable for the current profile generation.
  // Never order by updated_at or the date a report established a child link.
  const timestamp=value=>{const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:null;};
  const earliest=values=>values.reduce((old,v)=>v==null?old:old==null?v:Math.min(old,v),null);
  const linked=new Map(),unlinked=[],review=[];
  for(const p of profiles){
    const phone10=String(p.phone10||'');
    if(!PHONE.test(phone10))continue;
    const childId=String(p.child_id||'');
    const parent={phone10,phone:'8'+phone10,parentName:String(p.parent_name||''),
      relationship:effectiveParentRelationship(p.relationship,p.parent_name),childName:String(p.child_name||''),
      registered:registered.has(phone10),registrationAt:timestamp(registered.get(phone10))??timestamp(p.created_at)};
    if(!childId){if(parent.registered)unlinked.push({...parent,linked:false});continue}
    const child=childById.get(childId);
    if(!child){review.push({...parent,linked:false,reason:'missing-child'});continue}
    if(!linked.has(childId))linked.set(childId,{childId,
      firstName:String(child.registered_first_name||''),surname:String(child.surname||''),
      ...(includeWard?{roomNumber:roomValue(child.educator_room_number)}:{}),
      parents:[],morning:false,evening:false});
    linked.get(childId).parents.push(parent);
  }
  const headMap=new Map(heads.map(x=>[x.kind,x.publication_id]));
  for(const r of current){
    const card=linked.get(String(r.child_id||''));
    if(!card||!card.parents.some(p=>p.phone10===r.phone10)||
      !String(r.text||'').trim()||r.text==='Пока ещё нет отчёта 🙏'||
      r.publication_id!==headMap.get(r.kind))continue;
    if(r.kind==='morning')card.morning=true;
    if(r.kind==='evening')card.evening=true;
  }
  const cards=[...linked.values()].map(c=>({...c,
    registrationAt:earliest(c.parents.filter(p=>p.registered).map(p=>p.registrationAt))??earliest(c.parents.map(p=>p.registrationAt)),
    parents:c.parents.sort((a,b)=>a.parentName.localeCompare(b.parentName,'ru'))}))
    .sort((a,b)=>(a.surname+a.firstName).localeCompare(b.surname+b.firstName,'ru'));
  // Resolve report headings using the same dictionary and ambiguity rules as
  // the current report engine. Do not change registered names or identities.
  const nameKey=value=>name(value).toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
  const preferredByKey=new Map(nameVariants.map(row=>[nameKey(row.preferred_name),row.preferred_name]));
  const reportNames=new Map();
  const firstNames=[...cards.map(c=>c.firstName),...unlinked.concat(review).map(p=>name(p.childName).split(' ')[0])];
  for(const first of new Set(firstNames)){
    const canonical=canonicalCurrentName(first,nameVariants);
    const preferred=preferredByKey.get(canonical);
    // A shared alias (or a preferred spelling that is itself ambiguous) must
    // never silently select a different name family.
    if(preferred&&canonicalCurrentName(preferred,nameVariants)===canonical)reportNames.set(nameKey(first),preferred);
  }
  return {ok:true,children:cards,reportNames:Object.fromEntries(reportNames),
    unlinked:unlinked.sort((a,b)=>a.phone.localeCompare(b.phone)),
    review:review.sort((a,b)=>a.phone.localeCompare(b.phone)),
    counts:{activeChildren:cards.length,
      activeParentProfiles:cards.reduce((n,c)=>n+c.parents.length,0),
      unlinkedProfiles:unlinked.length,reviewProfiles:review.length}};
}
export function createCurrentEducatorRosterStore(sql,{now=()=>Date.now()}={}){
  if(!sql?.begin)throw Error('PostgreSQL required.');
  const linking=createCurrentChildLinkStore(sql,{now});
  const backfill=createCurrentReportBackfill(sql,{now});
  async function list({includeWard=false}={}){
    try{await linking.reconcile()}catch(_){}
    try{await backfill.recover()}catch(_){}
    const data=await sql.begin({isolation:'snapshotReadOnly',idempotent:true},async tx=>{
      const [[children],[profiles],[current],[auth],[heads],[nameVariants]]=await Promise.all([
        tx`SELECT child_id,registered_first_name,surname,educator_room_number FROM children`,
        tx`SELECT phone10,parent_name,relationship,child_name,child_id,created_at FROM parent_profiles`,
        tx`SELECT phone10,child_id,publication_id,kind,text FROM parent_current_reports`,
        tx`SELECT phone10,created_at FROM parent_auth_profiles`,
        tx`SELECT kind,publication_id FROM report_publication_head`,
        tx`SELECT preferred_name,variants_json FROM name_variants ORDER BY base_key`
      ]);
      return assembleCurrentEducatorRoster({children,profiles,current,authenticated:auth,heads,nameVariants,includeWard});
    });
    return data;
  }
  async function update(payload={}){
    const kind=String(payload.kind||'');
    if(kind==='room'){
      const childId=validId(payload.childId),roomNumber=validRoom(payload.roomNumber),expected=validRoom(payload.expectedRoomNumber);
      return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
        const [[child]]=await tx`SELECT educator_room_number FROM children WHERE child_id=${childId} FOR UPDATE`;
        const [parents]=await tx`SELECT phone10 FROM parent_profiles WHERE child_id=${childId}`;
        if(!child||!parents.length||roomValue(child.educator_room_number)!==expected)throw Error('Roster changed; reload.');
        await tx`UPDATE children SET educator_room_number=${roomNumber} WHERE child_id=${childId}`;
        return {ok:true,childId,roomNumber};
      });
    }
    if(kind==='child'){
      const childId=validId(payload.childId);
      const firstName=valid(payload.firstName,70),surname=valid(payload.surname,100);
      return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
        const [[child]]=await tx`SELECT registered_first_name,surname FROM children
          WHERE child_id=${childId} FOR UPDATE`;
        const [parents]=await tx`SELECT phone10 FROM parent_profiles WHERE child_id=${childId}`;
        if(!child||!parents.length||name(child.registered_first_name)!==name(payload.expectedFirstName)||
          name(child.surname)!==name(payload.expectedSurname))throw new Error('Roster changed; reload.');
        await tx`UPDATE children SET registered_first_name=${firstName},surname=${surname}
          WHERE child_id=${childId}`;
        await tx`UPDATE parent_profiles SET child_name=${firstName+' '+surname},
          updated_at=${BigInt(now())} WHERE child_id=${childId}`;
        return {ok:true,childId};
      });
    }
    if(kind==='parent'){
      const phone10=String(payload.phone10||'');
      if(!PHONE.test(phone10))throw Error('Invalid phone.');
      const childId=validId(payload.childId),parentName=valid(payload.parentName,130);
      const relationship=valid(payload.relationship,50);
      return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
        const [[p]]=await tx`SELECT parent_name,relationship,child_id,child_name,profile_generation
          FROM parent_profiles WHERE phone10=${phone10} FOR UPDATE`;
        if(!p||String(p.child_id)!==childId||
          name(p.parent_name)!==name(payload.expectedParentName)||
          name(effectiveParentRelationship(p.relationship,p.parent_name))!==name(payload.expectedRelationship||'Родитель'))
          throw new Error('Roster changed; reload.');
        await tx`UPDATE parent_profiles SET parent_name=${parentName},
          relationship=${relationship},updated_at=${BigInt(now())}
          WHERE phone10=${phone10}`;
        const [[child]]=await tx`SELECT registered_first_name,surname FROM children WHERE child_id=${childId}`;
        await syncArchivedRelationship(tx,{...p,...child,phone10},effectiveParentRelationship(relationship,parentName));
        return {ok:true,phone10};
      });
    }
    throw new Error('Invalid roster update.');
  }
  return {list,update};
}
