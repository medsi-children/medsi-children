import {createHash} from 'node:crypto';
import {effectiveParentRelationship} from './current-parent-relationship.mjs';

const PHONE=/^\d{10}$/;
const ENTRY=/^[A-Za-z0-9_-]{12,180}$/;
const sha=value=>createHash('sha256').update(value,'utf8').digest('hex');
const clean=value=>String(value??'').trim().replace(/\s+/gu,' ').slice(0,160);
function normalizePhone(value){
  const digits=String(value??'').replace(/\D/g,'');
  if(digits.length===10&&PHONE.test(digits))return digits;
  if(digits.length===11&&['7','8'].includes(digits[0]))return digits.slice(1);
  throw new Error('Invalid archive phone.');
}
export function validateParentDirectoryImport(rows){
  if(!Array.isArray(rows)||rows.length<1||rows.length>500)
    throw new Error('Import must contain 1 to 500 records.');
  return rows.map((item,i)=>{
    const phone10=normalizePhone(item?.phone??item?.phone10);
    const enteredName=clean(item?.parentName),parentSurname=clean(item?.parentSurname);
    const parentName=clean([enteredName,parentSurname&&!enteredName.toLocaleLowerCase('ru-RU').split(/\s+/u).includes(parentSurname.toLocaleLowerCase('ru-RU'))?parentSurname:''].filter(Boolean).join(' '));
    const childName=clean(item?.childName);
    const childSurname=clean(item?.childSurname);
    if(!enteredName||!parentName||!childName)throw new Error('Archive row is missing required names.');
    const sourceRow=Number(item?.sourceRow??i+2);
    if(!Number.isSafeInteger(sourceRow)||sourceRow<2||sourceRow>100000)
      throw new Error('Invalid archive source row.');
    const entryId='legacy_'+sha([sourceRow,phone10,parentName,childName,childSurname].join('\u0000')).slice(0,48);
    return {entryId,phone10,parentName,childName,childSurname};
  });
}

// Match an existing registration generation first; otherwise require the
// same normalized phone AND complete child name. A reused phone alone
// must not transfer a relationship from another family.
const identity=value=>clean(value).normalize('NFC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
function childKey(first,surname){
  const words=identity(first).split(/\s+/u).filter(Boolean),last=identity(surname);
  if(last&&words.length>1&&words.at(-1)?.replace(/\.$/,'')===last[0])words.pop();
  if(last&&!words.includes(last))words.push(last);
  return words.length>=2?words.sort().join(' '):'';
}
export function sameDirectoryChild(row,profile){
  const generation=String(profile.profile_generation||'');
  if(generation&&(row.linked_profile_generation===generation||row.entry_id==='registration_'+generation))return true;
  const key=childKey(row.child_name,row.child_surname);
  if(key)return [childKey(profile.child_name,''),childKey(profile.registered_first_name,profile.surname)].includes(key);
  // In older imports a child may have only a given name. Accept that narrow
  // case only with the same phone (checked by caller), child first name and
  // parent first name. Never ignore an existing contradictory surname.
  const first=identity(row.child_name),currentFirst=identity(profile.registered_first_name)||identity(profile.child_name).split(' ')[0];
  const parentFirst=identity(row.parent_name).split(' ')[0];
  return Boolean(!identity(row.child_surname)&&first&&!first.includes(' ')&&first===currentFirst&&parentFirst&&parentFirst===identity(profile.parent_name).split(' ')[0]);
}
export async function syncArchivedRelationship(tx,profile,relationship){
  if(!PHONE.test(String(profile.phone10||'')))return false;
  const generation=String(profile.profile_generation||'');
  const [rows]=await tx`SELECT entry_id,child_name,child_surname,linked_profile_generation,phone10,parent_name FROM parent_directory_archive
    WHERE phone10=${profile.phone10} OR (linked_profile_generation=${generation} AND linked_profile_generation<>'') FOR UPDATE`;
  const linked=generation?rows.filter(row=>row.linked_profile_generation===generation):[];
  if(linked.length>1)return false;
  const row=linked[0]||rows.find(row=>row.phone10===profile.phone10&&sameDirectoryChild(row,profile));
  if(!row)return false;
  await tx`UPDATE parent_directory_archive SET relationship=${relationship},linked_profile_generation=${generation}
    WHERE entry_id=${row.entry_id}`;
  return true;
}
function contactRow(row){
  return {
    entryId:row.entry_id,phone:'7'+row.phone10,
    parentName:row.parent_name,childName:row.child_name,
    relationship:effectiveParentRelationship(row.relationship,row.parent_name),
    childSurname:row.child_surname||(['registration','current_profile'].includes(row.source)&&/^\p{L}[\p{L}-]+\s+\p{L}[\p{L}-]+$/u.test(clean(row.child_name))?clean(row.child_name).split(/\s+/u)[1]:'')
  };
}
const editFields=['parentName','childName','childSurname','phone','relationship'];
export function validateDirectoryEdit(body){
  if(!body?.expected||editFields.some(key=>typeof body.expected[key]!=='string'||body.expected[key].length>160))
    throw Error('Invalid contact revision.');
  const fields={};
  for(const key of ['parentName','childName','childSurname','relationship']){
    const value=body[key];
    if(typeof value!=='string'||value.trim().length>(key==='relationship'?50:160)||/[<>\x00-\x1f]/.test(value))throw Error('Invalid contact field.');
    fields[key]=clean(value);
  }
  if(!fields.parentName&&!fields.childName)throw Error('Invalid contact names.');
  fields.phone10=normalizePhone(body.phone);
  return fields;
}
export function createParentDirectory({sql,now=()=>Date.now()}={}){
  if(!sql?.begin)throw new Error('PostgreSQL archive storage required.');
  const read=fn=>sql.begin({isolation:'snapshotReadOnly',idempotent:true},fn);
  const write=fn=>sql.begin({isolation:'serializableReadWrite',idempotent:true},fn);
  async function list(){
    const [rows]=await read(tx=>tx`SELECT entry_id,phone10,parent_name,child_name,child_surname,source,relationship
      FROM parent_directory_archive ORDER BY created_at DESC,entry_id DESC LIMIT 5000`);
    // The directory only exposes contact information. Technical storage
    // timestamps and record origins are intentionally not part of its API.
    return {ok:true,rows:rows.map(contactRow)};
  }
  async function importRows(rows){
    const source=validateParentDirectoryImport(rows);
    const inserted=await write(async tx=>{
      let count=0;
      for(const row of source){
        const [added]=await tx`INSERT INTO parent_directory_archive
          (entry_id,phone10,parent_name,child_name,child_surname,source,registered_at,created_at)
          VALUES (${row.entryId},${row.phone10},${row.parentName},
            ${row.childName},${row.childSurname},${'legacy_import'},${null},${BigInt(now())})
          ON CONFLICT (phone10) DO NOTHING RETURNING entry_id`;
        count+=added.length;
      }
      return count;
    });
    return {ok:true,total:source.length,inserted,skipped:source.length-inserted};
  }
  async function remove(entryId){
    const id=String(entryId||'');
    if(!ENTRY.test(id))throw new Error('Invalid archive identifier.');
    const [deleted]=await write(tx=>tx`DELETE FROM parent_directory_archive
      WHERE entry_id=${id} RETURNING entry_id`);
    return {ok:true,deleted:deleted.length>0};
  }
  async function renameParent(entryId,body){
    const id=String(entryId||''),parentName=clean(body?.parentName),expected=body?.expectedParentName;
    if(!ENTRY.test(id)||typeof expected!=='string'||expected.length>160||String(body?.parentName||'').trim().length>160||parentName.split(/\s+/u).length<2)
      throw Error('Invalid parent contact name.');
    const [changed]=await write(tx=>tx`UPDATE parent_directory_archive SET parent_name=${parentName} WHERE entry_id=${id} AND parent_name=${expected} RETURNING entry_id`);
    return {ok:true,updated:changed.length===1};
  }
  async function editContact(entryId,body){
    const id=String(entryId||'');if(!ENTRY.test(id))throw Error('Invalid archive identifier.');
    const next=validateDirectoryEdit(body);
    return write(async tx=>{
      const [[old]]=await tx`SELECT entry_id,phone10,parent_name,child_name,child_surname,source,relationship,linked_profile_generation
        FROM parent_directory_archive WHERE entry_id=${id}`;
      if(!old||editFields.some(key=>contactRow(old)[key]!==body.expected[key]))return {ok:true,updated:false};
      const current=contactRow(old),generation=String(old.linked_profile_generation||'');
      // Lock the active profile before the archive, the same order used by roster edits.
      const [profiles]=await tx`SELECT phone10,parent_name,child_name,relationship,profile_generation,child_id
        FROM parent_profiles WHERE phone10=${old.phone10} OR (profile_generation=${generation} AND profile_generation<>'') FOR UPDATE`;
      const linked=profiles.filter(profile=>generation&&profile.profile_generation===generation);
      let active=linked.length===1?linked[0]:null;
      if(!active&&linked.length===0){
        const candidate=profiles.find(profile=>profile.phone10===old.phone10);
        if(candidate){
          const [[child]]=await tx`SELECT registered_first_name,surname FROM children WHERE child_id=${candidate.child_id||''}`;
          if(sameDirectoryChild(old,{...candidate,...child}))active=candidate;
        }
      }
      const [[locked]]=await tx`SELECT entry_id,phone10,parent_name,child_name,child_surname,source,relationship,linked_profile_generation
        FROM parent_directory_archive WHERE entry_id=${id} FOR UPDATE`;
      if(!locked||editFields.some(key=>contactRow(locked)[key]!==body.expected[key])||locked.linked_profile_generation!==old.linked_profile_generation)return {ok:true,updated:false};
      const [[duplicate]]=await tx`SELECT entry_id FROM parent_directory_archive WHERE phone10=${next.phone10} AND entry_id<>${id}`;
      if(duplicate)return {ok:true,updated:false,duplicate:true};
      // Explicitly editing a relationship updates the matched active profile.
      // Other contact edits are archive-only: no login, chat or patient identity changes.
      const role=next.relationship||'Родитель';
      const roleChanged=role!==current.relationship;
      if(active&&roleChanged){
        await tx`UPDATE parent_profiles SET relationship=${role},updated_at=${BigInt(now())} WHERE phone10=${active.phone10}`;
      }
      const storedRole=roleChanged?role:old.relationship||'';
      const link=active?String(active.profile_generation||''):generation;
      const [[saved]]=await tx`UPDATE parent_directory_archive SET parent_name=${next.parentName},child_name=${next.childName},
        child_surname=${next.childSurname},phone10=${next.phone10},relationship=${storedRole},linked_profile_generation=${link}
        WHERE entry_id=${id} RETURNING entry_id,phone10,parent_name,child_name,child_surname,source,relationship`;
      return {ok:true,updated:Boolean(saved),row:saved?contactRow(saved):null};
    });
  }
  return {list,importRows,remove,renameParent,editContact};
}
