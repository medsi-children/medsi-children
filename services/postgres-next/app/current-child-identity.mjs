import reportValidation from '../../../tutors/report-validation.js';

// Pure, admission-free identity decisions for CURRENT parent registrations.
// Staff authors own the source text; no registration or matching changes it.
// Persistent child IDs are created only for registered children, never for
// names mentioned in an unregistered child's staff report.
const clean=v=>String(v??'').normalize('NFC').trim().replace(/\s+/gu,' ');
const norm=v=>clean(v).toLocaleLowerCase('ru-RU').replace(/ё/gu,'е');
const firstUpper=v=>v?v[0].toLocaleUpperCase('ru-RU')+v.slice(1):'';
const WORD=/^[\p{L}-]{1,100}$/u;
const HEADER=/^\s*([\p{L}-]{2,70})(?:[ \t]+([\p{L}-]{1,100})\.?)?[ \t]*[:：—–-][ \t]*(.*)$/u;
const GENERAL=/^\s*(?:общий\s+комментарий|сегодня\s+у\s+ребят\s+были|для\s+врачей|активности|итоги|дата|отчет\s+по\s+детям)\s*[:：]/iu;
const ACTIVE_KINDS=new Set(['morning','evening']);
// Room numbers in staff notes are layout markers, not a child's observation.
// Keep this deliberately narrow: only standalone 501–512 (optionally
// prefixed by "Палата", "пал." or №) can be removed. Phrases such as
// "в палате 503" and all other numbers must survive untouched.
const STANDALONE_ROOM=/^[ \t]*(?:(?:палата|пал\.)[ \t]*(?:№[ \t]*)?|№[ \t]*)?(?:50[1-9]|51[0-2])[ \t]*[.:;]?[ \t]*$/iu;
export function isCurrentRoomNumberLine(line){
  return STANDALONE_ROOM.test(String(line??''));
}
export function stripCurrentRoomNumberLines(text){
  return String(text??'').replace(/\r\n?/g,'\n')
    .split('\n').filter(line=>!isCurrentRoomNumberLine(line)).join('\n');
}

function preferredName(name,variants){
  const entered=norm(name);
  if(!entered)return null;
  const entries=(variants||[]).filter(v=>{
    let forms=v.variants_json??v.variants??[];
    if(typeof forms==='string'){try{forms=JSON.parse(forms)}catch{forms=forms.split(',')}}
    if(!Array.isArray(forms))forms=[];
    return [v.preferred_name??v.preferredName,...forms].some(x=>norm(x)===entered);
  });
  if(entries.length>1)return null;
  return entries.length?norm(entries[0].preferred_name??entries[0].preferredName):entered;
}
export function canonicalCurrentName(name,nameVariants=[]){return preferredName(name,nameVariants)}
export function parseCurrentParentChildName(raw){
  const words=clean(raw).split(' ').filter(Boolean);
  if(!words.length||words.length>2||!words.every(x=>WORD.test(x)))return null;
  return {first:words[0],surname:words[1]||''};
}
export function currentStaffPublications(rows=[],today){
  // Latest publication of each report kind for the newest local report date.
  // Never use the previous day's report as proof that a child is still here.
  const valid=(rows||[]).filter(r=>ACTIVE_KINDS.has(String(r.kind))&&
    /^\d{4}-\d\d-\d\d$/.test(String(r.report_date||'')));
  const lastDate=valid.reduce((a,r)=>String(r.report_date)>a?String(r.report_date):a,'');
  if(!lastDate||today&&lastDate!==today)return [];
  const newest=new Map();
  for(const row of valid.filter(r=>r.report_date===lastDate)){
    const old=newest.get(row.kind);
    if(!old||Number(row.submitted_at||0)>Number(old.submitted_at||0))newest.set(row.kind,row);
  }
  return [...newest.values()];
}
// Normalize decorations only in an explicit child-like heading. The body is
// captured separately: punctuation and emoji in observations remain untouched.
export function normalizeCurrentStaffHeaderLine(line){
  if(HEADER.test(line))return line;
  const candidate=String(line||'').replace(/^[^\p{L}\p{N}\r\n]+/u,'');
  // An occasional staff heading contains the child's age instead of a
  // separator: "Имя Ф., 12 лет. Наблюдение." Accept only this precise
  // first-name + surname-initial form. The age remains in the observation.
  // Assignment still requires the unique current child and surname match.
  const aged=/^([А-ЯЁ][а-яё-]{1,69})[ \t]+([А-ЯЁ][а-яё]{0,5})\.[ \t]*,[ \t]*([1-9]|1[0-7])[ \t]+(лет|года|год)\.[ \t]+(\S.*)$/u.exec(candidate);
  if(aged)return aged[1]+' '+aged[2]+'.: '+aged[3]+' '+aged[4]+'. '+aged[5];
  const match=/^([\p{L}-]{2,70})[ \t!！﹗‼⁈⁉❗❕❢❣\uFE0E\uFE0F]*(?:([\p{L}-]{1,100}\.?)[ \t!！﹗‼⁈⁉❗❕❢❣\uFE0E\uFE0F]*)?([:：—–-])([ \t]*)(.*)$/u.exec(candidate);
  return match?match[1]+(match[2]?' '+match[2]:'')+match[3]+match[4]+match[5]:line;
}
// Normalize new/corrected source only; never reinterpret an old owner index.
// An inline boundary requires sentence-ending punctuation followed by an
// explicit name-shaped heading and separator, not just a mention of a name.
export function normalizeCurrentStaffSource(text){
  return String(text??'').replace(/\r\n?|[\u0085\u2028\u2029]/g,'\n')
    .replace(/[\u00A0\u202F\u2000-\u200A]/g,' ')
    .replace(/[\u200B\uFEFF]/g,'')
    .replace(/([\p{L}\p{N}»”")\]][.!?…]+)[ \t]+(?=[А-ЯЁ][А-ЯЁа-яё-]{1,69}(?:[ \t]+[А-ЯЁ][а-яё-]{0,69}\.?)?[ \t]*(?::|：|[—–]|-(?=[ \t]))[ \t]+\S)/gu,'$1\n');
}
// Keep the stored header/index grammar intact. For a fresh publication only,
// fold clear prose continuations into the preceding child paragraph before
// storing it. The exact original source is stored separately by the planner.
// Do not merge unknown name-like headings, nor attach across a section/ward.
export function normalizeFreshStaffReportSource(text){
  const output=[];
  let previous=-1, insideChild=false;
  for(const raw of normalizeCurrentStaffSource(text).split('\n')){
    const line=normalizeCurrentStaffHeaderLine(raw);
    if(isCurrentRoomNumberLine(line)||GENERAL.test(line)){
      insideChild=false;
      previous=-1;
    }else{
      const header=HEADER.exec(line);
      const prose=header&&reportValidation.isReportProseLead(header[1]);
      if(prose&&insideChild&&previous>=0){
        output[previous]=output[previous].trimEnd()+' '+raw.trimStart();
        continue;
      }
      if(header&&!prose)insideChild=true;
      if(line.trim())previous=output.length;
    }
    output.push(line);
  }
  return output.join('\n');
}

// Stored publications retain their original numeric ownership boundaries.
// New publications canonicalize headings before storing normalized_text.
// Reparse legacy decorations only through an explicit source correction.
export function parseCurrentStaffBlocks(text,nameVariants=[],{stored=false}={}){
  const blocks=[];
  let current=null;
  const lines=(stored?String(text||'').replace(/\r\n?/g,'\n'):normalizeFreshStaffReportSource(text)).split('\n');
  for(let lineIndex=0;lineIndex<lines.length;lineIndex++){
    const line=lines[lineIndex];
    if(isCurrentRoomNumberLine(line))continue;
    if(GENERAL.test(line)){current=null;continue}
    const m=HEADER.exec(line);
    if(m){
      const key=preferredName(m[1],nameVariants);
      // Name-like headings are structural boundaries even if nobody has registered.
      current=key?{canonical:key,name:firstUpper(m[1]),prefix:norm(m[2]).replace(/\.$/,''),body:[m[3]],lineIndex}:null;
      if(current)blocks.push(current);
    }else if(current)current.body.push(line);
  }
  return blocks;
}
export function registeredChildRoster({profiles=[],children=[]}={}){
  const used=new Set((profiles||[]).map(p=>String(p.child_id||'')).filter(Boolean));
  return (children||[]).filter(c=>used.has(String(c.child_id)));
}
// Return the UNIQUE CURRENT CHILD ID (never a prior admission id).
export function matchRegisteredChild({childName,profiles=[],children=[],nameVariants=[]}={}){
  const person=parseCurrentParentChildName(childName);
  const canonical=person&&preferredName(person.first,nameVariants);
  if(!canonical)return null;
  const candidates=registeredChildRoster({profiles,children})
    .filter(c=>preferredName(c.registered_first_name,nameVariants)===canonical);
  if(!candidates.length)return null;
  const expected=norm(person.surname);
  const matches=expected?candidates.filter(c=>norm(c.surname)===expected):candidates;
  return matches.length===1?{childId:String(matches[0].child_id),kind:'registered'}:null;
}
// Authoritative unmatched source enrollment. Conflicts never yield guesses.
export function matchCurrentSource({childName,publications=[],profiles=[],children=[],
  nameVariants=[],today}={}){
  const person=parseCurrentParentChildName(childName);
  const canonical=person&&preferredName(person.first,nameVariants);
  if(!canonical)return {status:'invalid'};
  const sameRegistered=registeredChildRoster({profiles,children})
    .filter(c=>preferredName(c.registered_first_name,nameVariants)===canonical);
  const existing=matchRegisteredChild({childName,profiles,children,nameVariants});
  // When the parent supplied only a first name, a newly appeared namesake
  // makes even an old unique registered child ambiguous.
  const availableToday=currentStaffPublications(publications,today);
  const reportRows=(publications||[]).filter(r=>ACTIVE_KINDS.has(String(r.kind))&&/^\d{4}-\d\d-\d\d$/.test(String(r.report_date||'')));
  const latestDate=reportRows.reduce((a,r)=>String(r.report_date)>a?String(r.report_date):a,'');
  const daysOld=today&&latestDate?Math.floor((Date.parse(today+'T00:00:00Z')-Date.parse(latestDate+'T00:00:00Z'))/86400000):Infinity;
  const recentFallback=!availableToday.length&&daysOld>=0&&daysOld<=7;
  const dateRows=reportRows.filter(r=>r.report_date===(availableToday.length?today:recentFallback?latestDate:''));
  const newestByKind=new Map();
  for(const row of dateRows){const prior=newestByKind.get(row.kind);if(!prior||Number(row.submitted_at||0)>Number(prior.submitted_at||0))newestByKind.set(row.kind,row);}
  const available=[...newestByKind.values()];
  // The newest submitted report is the authoritative roster signal.
  // A newer evening report with two explicit Sasha prefixes supersedes a
  // morning bare "Sasha" without resurrecting either old identity.
  const source=available.length?[...available].sort((a,b)=>
    Number(b.submitted_at||0)-Number(a.submitted_at||0)).slice(0,1):[];
  const witnessed=source.flatMap(r=>parseCurrentStaffBlocks(r.normalized_text||r.raw_text,nameVariants,{stored:true})
    .map(b=>({...b,kind:r.kind}))).filter(b=>b.canonical===canonical);
  if(existing&&(!person.surname&&witnessed.some((b,i)=>i>0)))
    return {status:'ambiguous',reason:'new-namesake-in-source'};
  if(existing)return {status:'linked',...existing};
  // An existing current namesake with a conflicting surname cannot be
  // overridden by a bare heading; a second child needs explicit staff initials.
  const selected=source;
  if(!selected.length)return {status:'pending',reason:'no-current-publication'};
  const blocks=selected.flatMap(r=>parseCurrentStaffBlocks(r.normalized_text||r.raw_text,nameVariants,{stored:true})
    .map((b,index)=>({...b,index,publicationId:r.publication_id,reportDate:r.report_date,kind:r.kind,
      owner:r.blockOwners?.[index]})));
  const candidates=blocks.filter(b=>b.canonical===canonical);
  if(!candidates.length)return {status:'pending',reason:'no-current-block'};
  // With no publication today, only an explicit, matching surname prefix in
  // the last week's latest roster can establish a new child identity. A bare
  // first name is insufficient evidence for a late registration.
  if(recentFallback&&candidates.some(b=>!b.prefix))
    return {status:'pending',reason:'recent-block-needs-surname-evidence'};
  // Different daily publications may describe the same child; each kind must
  // remain internally unique, and any explicit surname prefixes must agree.
  for(const kind of ACTIVE_KINDS){
    const inKind=candidates.filter(b=>b.kind===kind);
    if(inKind.length>1&&inKind.some(b=>!b.prefix))
      return {status:'ambiguous',reason:'duplicate-bare-headings'};
    if(inKind.length>1&&new Set(inKind.map(b=>b.prefix)).size!==inKind.length)
      return {status:'ambiguous',reason:'duplicate-prefixes'};
  }
  const personSurname=norm(person.surname);
  const possible=candidates.filter(b=>!b.prefix||
    personSurname&&personSurname.startsWith(b.prefix));
  if(!possible.length)return {status:!personSurname&&candidates.some(b=>b.prefix)?'ambiguous':'pending',
    reason:!personSurname?'missing-surname':'surname-conflict'};
  if(possible.some(b=>b.owner?.blocked||b.owner?.childId))
    return {status:'pending',reason:'block-already-reviewed'};
  if(possible.length!==candidates.length&&possible.some(b=>!b.prefix))
    return {status:'ambiguous',reason:'bare-with-namesakes'};
  // A bare matching heading is only safe when it is the single child of that
  // name in every present source and no OTHER currently registered child of
  // that name competes for the block.
  const bare=possible.some(b=>!b.prefix);
  if(bare&&(sameRegistered.length||candidates.some(b=>b.prefix)))
    return {status:'ambiguous',reason:'unqualified-with-namesake'};
  const explicit=new Set(candidates.map(b=>b.prefix).filter(Boolean));
  if(explicit.size>1&&!personSurname)
    return {status:'ambiguous',reason:'multiple-surname-prefixes'};
  if(sameRegistered.length&&possible.some(b=>b.prefix&&
    sameRegistered.some(c=>norm(c.surname).startsWith(b.prefix))))
    return {status:'ambiguous',reason:'already-registered-owner'};
  if(candidates.some(b=>b.prefix)&&!personSurname)
    return {status:'ambiguous',reason:'missing-surname'};
  const matchingPrefixes=[...explicit].filter(p=>personSurname.startsWith(p));
  if(explicit.size&&matchingPrefixes.length!==1)return {status:'ambiguous',reason:'initial-conflict'};
  return {status:'new',canonical,firstName:firstUpper(canonical),
    surname:person.surname,sourceDate:selected[0].report_date,
    publicationId:possible[0].publicationId,blockIndex:possible[0].index};
}
// For each published block choose the shortest distinctive family prefix.
// A family prefix is a DISPLAY label only. Stored authored source stays intact.
export function shortestCurrentSurnamePrefixes(children=[],nameVariants=[]){
  const result=new Map();
  for(const child of children){
    const own=norm(child.surname),key=preferredName(child.registered_first_name,nameVariants);
    if(!own||!key)continue;
    const others=children.filter(c=>String(c.child_id)!==String(child.child_id)&&
      preferredName(c.registered_first_name,nameVariants)===key).map(c=>norm(c.surname));
    let prefix='';
    for(let n=1;n<=own.length;n++)if(others.every(s=>!s.startsWith(own.slice(0,n)))){
      prefix=firstUpper(String(child.surname).slice(0,n))+(n===1?'.':'');break;
    }
    if(prefix)result.set(String(child.child_id),prefix);
  }
  return result;
}
