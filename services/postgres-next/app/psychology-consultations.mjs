import {sourceRead} from './source-read.mjs';
import {createSign} from 'node:crypto';
import {patientNameOptions,doctorNameOptions} from './doctors-names.mjs';

// Never read payment/bonus columns, persist clinical data, or log source rows.
// Supplemental notes are parsed only for unambiguous explicit planned counts.
const PROVIDERS=[
 {sheet:'ТАТАРИНОВА',name:'Екатерина Татаринова',dates:'B:D',done:'F:G',planColumnOnly:true},
 {sheet:'АХМЕРОВА',name:'Полина Ахмерова',dates:'C:E',done:'G:H'},
 {sheet:'АЗНАУРЬЯНЦ',name:'Наталья Азнаурьянц',dates:'C:E',done:'G:H'},
 {sheet:'ЖИВИЛО',name:'Елена Живило',dates:'B:D',done:'F:G'}
];
const MONTHS=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const CACHE_MS=25000,MAX_BODY=2*1024*1024;
const clean=v=>String(v??'').normalize('NFC').replace(/[\u200B\uFEFF]/gu,'').trim().replace(/\s+/gu,' ');
const norm=v=>clean(v).toLocaleLowerCase('ru').replace(/ё/g,'е');
const monthHeader=v=>{
 const m=/^([а-яё]+)(?:\s+(20\d{2}))?$/u.exec(norm(v));
 const month=m?MONTHS.indexOf(m[1])+1:0;
 return month>0?{month,year:m[2]?Number(m[2]):null}:null;
};
const iso=(y,m,d)=>{
 if(!Number.isInteger(y)||y<2000||y>2100||m<1||m>12||d<1||d>31)return null;
 const value=[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
 const at=new Date(value+'T00:00:00Z');
 return Number.isFinite(at.getTime())&&at.toISOString().slice(0,10)===value?value:null;
};
const dateParts=v=>{
 const value=clean(v);
 const isoDate=/^(20\d{2})-(\d{2})-(\d{2})$/u.exec(value);
 if(isoDate)return {y:+isoDate[1],m:+isoDate[2],d:+isoDate[3]};
 const m=/^(\d{1,2})\s*([./])\s*(\d{1,2})(?:\s*\2\s*(20\d{2}|\d{2}))?\.?$/u.exec(value);
 if(!m)return null;
 return {d:+m[1],m:+m[3],y:m[4]?2000+Number(m[4])%100:null};
};
const day=String.raw`(?:20\d{2}-\d{2}-\d{2}|\d{1,2}\s*[./]\s*\d{1,2}(?:\s*[./]\s*(?:20\d{2}|\d{2}))?\.?)`;
const span=new RegExp('^(?:с\\s+)?('+day+')\\s*(?:[-‐‑‒–—−]|по)\\s*('+day+')?$','iu');
function yearNear(month,refMonth,refYear){
 if(month-refMonth>6)return refYear-1;
 if(refMonth-month>6)return refYear+1;
 return refYear;
}
function period(value,section){
 const parts=span.exec(clean(value));
 if(!parts)return null; // isolated ambulatory dates are not admissions
 const start=dateParts(parts[1]),end=parts[2]?dateParts(parts[2]):null;
 if(!start||parts[2]&&!end)return null;
 const refYear=section?.year;
 if(!start.y&&!end?.y&&!refYear)return null;
 const startYear=start.y||(end?.y?yearNear(start.m,end.m,end.y):yearNear(start.m,section.month,refYear));
 const admission=iso(startYear,start.m,start.d);
 if(!admission)return null;
 const endYear=end?(end.y||yearNear(end.m,start.m,startYear)):null;
 const discharge=end?iso(endYear,end.m,end.d):null;
 if(end&&(!discharge||discharge<admission))return null;
 if(refYear&&Math.abs((startYear-refYear)*12+start.m-section.month)>2)return null;
 return {admission,discharge,explicitStart:Boolean(start.y)};
}
function sections(rows){
 const out=[];
 for(let i=1;i<rows.length;i++){
  const h=monthHeader(rows[i][0]);
  if(h)out.push({...h,headerYear:h.year,index:i,offset:out.length?out.at(-1).offset+(h.month-out.at(-1).month+12)%12:0});
 }
 // Use explicit dates/years as anchors, never the current year by default.
 const anchors=new Set();
 for(let i=0;i<out.length;i++){
  const s=out[i],next=out[i+1]?.index??rows.length,years=new Set();
  for(let j=s.index+1;j<next;j++){
   for(const cell of [rows[j][1],rows[j][2]]){
    const value=clean(cell),range=span.exec(value);
    for(const text of range?range.slice(1):[value]){
     const parts=dateParts(text);
     if(!parts?.y||!iso(parts.y,parts.m,parts.d))continue;
     const {m,y}=parts;
     const near=yearNear(s.month,m,y);
     if(Math.abs((near-y)*12+s.month-m)<=2)years.add(near);
    }
   }
  }
  s.conflict=!s.year&&years.size>1;
  s.evidence=s.year??(years.size===1?[...years][0]:null);
  if(s.evidence)anchors.add(s.evidence*12+s.month-1-s.offset);
 }
 // Keep strict date inference separate from the display cohort. Explicit
 // month/year headings establish chronology even if a patient's date is
 // mistyped. Never use that chronology to repair a source document.
 const headings=new Set(out.filter(s=>s.headerYear).map(s=>s.headerYear*12+s.month-1-s.offset));
 const headingAnchor=headings.size===1?[...headings][0]:null;
 const dateAnchor=anchors.size===1?[...anchors][0]:null;
 const cohortAnchor=headingAnchor??dateAnchor;
 const tailOffset=out.at(-1)?.offset??-100;
 return out.map(s=>({...s,
  year:dateAnchor===null?(s.evidence||null):s.conflict?null:Math.floor((dateAnchor+s.offset)/12),
  cohortMonth:cohortAnchor===null?(s.evidence?s.evidence*12+s.month-1:null):cohortAnchor+s.offset,
  recentTail:tailOffset-s.offset<=2
 }));
}
const int=v=>/^\d{1,3}$/u.test(clean(v))?Number(clean(v)):null;
export function consultationService(value){
 const raw=norm(value).replace(/[–—−]/gu,'-').replace(/\s*-\s*/gu,'-');
 if(!raw||raw.length>100)return null;
 const count=/(?:[\s-]+|(?<=[а-яё]))(\d{1,3})$/u.exec(raw);
 const planned=count?int(count[1]):null;
 const base=(count?raw.slice(0,count.index):raw).trim();
 let key=base,label='Дополнительное занятие',single=false;
 // Different CBT modalities and diagnostic services stay separate.
 if(/(?:^|[\s-])кпт(?:$|[\s-])|^заняти[ея].*кпт/u.test(base)){
  if(/(?:^|-)сс(?:-|$)/u.test(base)){key='кпт-сс';label='КПТ-СС';}
  else if(/(?:^|-)ик(?:-|$)/u.test(base)){key='кпт-ик';label='КПТ-ИК';}
  else {key='кпт';label='КПТ';}
 }
 else if(/^(?:ик|пик|индив(?:идуальн\p{L}*)?\.?\s+(?:заняти\p{L}*|консультаци\p{L}*))(?:\s+(?:первичн\p{L}*|повторн\p{L}*))?$/u.test(base)){key='ик';label='ИК';}
 else if(/^(?:оср|обследован\p{L}*)$/u.test(base)){key='оср';label='ОСР';single=true;}
 else if(/^(?:пс|сопр|психологическое сопровождение)$/u.test(base)){key=base==='пс'?'пс':'сопровождение';label=base==='пс'?'ПС':'СОПР';}
 else if(/^(?:птс|психотерапевтическое сопровождение)$/u.test(base)){key='птс';label='ПТС';}
 else if(/^гипнотерапи/u.test(base)){key='гипнотерапия';label='Гипнотерапия';}
 else if(/^арт[\s-]?терапи/u.test(base)){key='арт-терапия';label='Арт-терапия';}
 else if(base==='векслер'){key='векслер';label='Векслер';single=true;}
 else if(/^(?:panss|панс|пансс)$/u.test(base)){key='panss';label='PANSS';single=true;}
 else if(/^(?:пхи|рппи|ппи|пато)$/u.test(base)){key=base;label=base.toLocaleUpperCase('ru');single=true;}
 else if(/^(?:диагностик\p{L}*|тест\p{L}*(?:\s+[\p{L}-]+)?)$/u.test(base)){key=base;label=base[0].toLocaleUpperCase('ru')+base.slice(1);single=true;}
 else if(base==='семейка'||/^семейн\p{L}*\s+консультаци\p{L}*$/u.test(base)){key='семейная';label='Семейная консультация';}
 else if(/^семейн\p{L}*\s+(?:психотерапи\p{L}*|сесси\p{L}*)$/u.test(base)){key='семейная';label='Семейное занятие';}
 else if(/^[а-яё]{2,6}(?:-[а-яё]{2,6})?$/u.test(base)){
  // Unverified internal codes are retained as a short discriminator, never
  // expanded into invented clinical terminology.
  label=base.toLocaleUpperCase('ru');
 }else if(!/^[\p{L}\s-]+$/u.test(base)){label='Дополнительное занятие';}
 else if(/^(?:индив\p{L}*|групп\p{L}*|семейн\p{L}*|психолог\p{L}*|психотерап\p{L}*|заняти\p{L}*|консультац\p{L}*|коррекц\p{L}*|терапи\p{L}*|тест\p{L}*|тренинг\p{L}*)/u.test(base)&&base.length<=55){
  label=base[0].toLocaleUpperCase('ru')+base.slice(1);
 }
 return {key,label,planned:planned??(single?1:null)};
}
export function explicitNotePlan(value){
 const s=norm(value);
 // No arithmetic, bare numbers, informal split assignments, prices or
 // free-text guesses. Only a whole, explicitly identified plan statement.
 const match=/^(?:план(?:ируется)?|запланировано|назначено|всего)\s*[:=-]?\s*(\d{1,3})(?:\s+(?:заняти[еяй]|сеанс(?:а|ов)?|консультаци[яий]))?\.?$/u.exec(s)
  ||/^(\d{1,3})\s+(?:заняти[еяй]|сеанс(?:а|ов)?|консультаци[яий])\s+(?:запланировано|назначено)\.?$/u.exec(s);
 return match?int(match[1]):null;
}
// This provider's dedicated column can contain a plain count. Keep the
// existing conservative note policy for every other provider.
const planHeader=value=>/^доп\.?\s*инфа\s*\/\s*план$/u.test(norm(value));
export function dedicatedNotePlan(value,service){
 const s=norm(value);
 const plain=int(s);
 if(plain!==null)return plain;
 const product=/^(\d{1,3})\s*[*×]\s*(\d{1,3})$/u.exec(s);
 if(product){
  const count=Number(product[1])*Number(product[2]);
  return count<=999?count:null;
 }
 const family=/^семейка\s+(\d{1,3})$/u.exec(s);
 if(family&&service?.key==='семейная')return int(family[1]);
 return explicitNotePlan(s);
}
export function parseConsultationRows(rows,psychologist,{planColumnOnly=PROVIDERS.some(p=>p.name===psychologist&&p.planColumnOnly),retainUncertain=false}={}){
 if(!Array.isArray(rows)||!rows.length||norm(rows[0][2])!=='стационар'||norm(rows[0][3])!=='услуга'||norm(rows[0][4])!=='сделано')
  throw Error('CONSULTATIONS_HEADER_MISMATCH');
 const periods=sections(rows),out=[],pending=[],confirmed=new Map();let s=null,next=0;
 // An invalid month in the end date cannot identify a stay. A second service
 // in the same section must independently establish one and only one end.
 const courseKey=(parts,dates)=>JSON.stringify([s?.index,parts,dates.admission]);
 for(let i=1;i<rows.length;i++){
  if(periods[next]?.index===i){s=periods[next++];continue;}
  const row=rows[i],options=doctorNameOptions(row[0]),parts=options[0];
  if(!parts||parts.length>3)continue;
  const service=consultationService(row[3]);
  if(!service)continue;
  let dates=period(row[2],s),badEnd=null;
  if(!dates){
   const range=span.exec(clean(row[2]));
   const end=dateParts(range?.[2]);
   if(end&&!end.y&&end.m>12&&end.d>=1&&end.d<=31&&s?.year){
    dates=period(range[1]+'-',s);
    if(dates)badEnd=end;
   }
   if(!dates){
    // Retain a clearly inpatient row even when its dates cannot be parsed.
    // A standalone ambulatory/check-up date is not a hospital course.
    const station=clean(row[2]),ambulatory=clean(row[1]);
    const inpatient=Boolean(range)||(!ambulatory&&(!station||/^стационар/iu.test(station)));
    if(!retainUncertain||!s||!inpatient)continue;
    dates={admission:null,discharge:null,explicitStart:false};
   }
  }
  const notePlan=planColumnOnly?(planHeader(rows[0][5])?dedicatedNotePlan(row[5],service):null):explicitNotePlan(row[5]);
  const planConflict=!planColumnOnly&&notePlan!==null&&service.planned!==null&&notePlan!==service.planned;
  const planned=planColumnOnly?notePlan:planConflict?null:service.planned??notePlan;
  const done=int(row[4]);
  const datedMonth=dates.admission?dates.admission.split('-').map(Number):null;
  const sourceCohort=retainUncertain?(s?{month:s.month,absolute:s.cohortMonth,tail:s.recentTail,order:s.index}:
   datedMonth?{month:datedMonth[1],absolute:datedMonth[0]*12+datedMonth[1]-1,tail:false,order:0}:null):null;
  // A genuinely empty record is not an invented appointment.
  if(retainUncertain&&!dates.admission&&done===null&&planned===null)continue;
  const record={parts,options,psychologist,...dates,...service,planned,done,planConflict,...(sourceCohort?{sourceCohort}:{})};
  const key=courseKey(options,dates);
  if(badEnd){
   pending.push({key,record,day:badEnd.d});
   continue;
  }
  if(dates.discharge){
   if(!confirmed.has(key))confirmed.set(key,new Set());
   confirmed.get(key).add(dates.discharge);
  }
  out.push(record);
 }
 for(const {key,record,day} of pending){
  const ends=confirmed.get(key);
  const discharge=ends?.size===1?[...ends][0]:null;
  if(discharge&&Number(discharge.slice(-2))===day)out.push({...record,discharge,requiresRegistryEnd:true});
  else if(retainUncertain&&record.sourceCohort)out.push({...record,admission:null,discharge:null,explicitStart:false});
 }
 return out;
}
const matchesName=(a,b)=>a&&b&&a.length<=3&&b.length<=3&&
 (!a[2]||!b[2]||a[2]===b[2])&&
 ((a[0]===b[0]&&a[1]===b[1])||(a[0]===b[1]&&a[1]===b[0]));
const matchOptions=(a,b)=>a.some(x=>b.some(y=>matchesName(x,y)));

// Display-only repair. A different year cannot authorize a file write,
// carry over a saved date or identify a second stay of the same child.
export function consultationYears(patients,records){
 const corrections=new Map();
 const people=patients.map(p=>({p,names:patientNameOptions(p)}));
 for(const {p,names} of people){
  const end=p.registryDischarge;
  if(!p.episode||!end||!names.length||Date.parse(end)-Date.parse(p.episode)<365*86400000)continue;
  if(people.some(other=>other.p.id!==p.id&&matchOptions(names,other.names)))continue;
  const relevant=records.filter(r=>r.admission&&!r.requiresRegistryEnd&&matchOptions(names,r.options||[r.parts]));
  if(relevant.some(r=>r.admission===p.episode))continue;
  const candidates=relevant.filter(r=>r.discharge===end||r.admission.slice(5)===p.episode.slice(5));
  const starts=new Set(candidates.map(r=>r.admission));
  if(starts.size!==1||!candidates.some(r=>r.explicitStart&&r.discharge===end))continue;
  const [start]=starts;
  const duration=(Date.parse(end)-Date.parse(start))/86400000;
  if(start.slice(5)!==p.episode.slice(5)||!(duration>=0&&duration<=90))continue;
  if(candidates.some(r=>r.discharge&&r.discharge!==end))continue;
  corrections.set(p.id,start);
 }
 return corrections;
}
// A current worksheet cohort is independent of the exact hospital admission.
// Use the preceding/current/following month, including cross-year sections.
// For an unanchored sheet only its recent tail is eligible, never all history.
function recentCohort(record,now,patient){
 const cohort=record.sourceCohort;
 if(!cohort)return false;
 const local=new Date(now+3*3600000);
 const current=local.getUTCFullYear()*12+local.getUTCMonth();
 if(Number.isInteger(cohort.absolute)){
  if(Math.abs(cohort.absolute-current)>1)return false;
  // Only rule out an unmistakably older course: a prior month, a credible
  // completed period, and a substantial gap before a recent admission.
  // An ordinary admission mismatch or bad year cannot reject a current row.
  if(cohort.absolute<current&&record.discharge&&patient?.episode){
   const [y,m]=record.discharge.split('-').map(Number);
   const [py,pm]=patient.episode.split('-').map(Number);
   const gap=(Date.parse(patient.episode)-Date.parse(record.discharge))/86400000;
   if(Math.abs(y*12+m-1-cohort.absolute)<=1&&py*12+pm-1===current&&gap>=14)return false;
  }
  return true;
 }
 if(!cohort.tail||![current-1,current,current+1].some(m=>m%12+1===cohort.month))return false;
 // Without any credible month-year anchor, a clearly historical dated row
 // must not be relabelled as a current course merely by the patient's name.
 if(record.admission){
  const [y,m]=record.admission.split('-').map(Number);
  if(Math.abs(y*12+m-1-current)>2)return false;
 }
 return true;
}
export function matchConsultations(patients,records,{now=Date.now()}={}){
 const result=new Map(),candidates=patients.map(p=>({p,options:patientNameOptions(p)}));
 for(const record of records){
  const named=candidates.filter(({options})=>matchOptions(options,record.options||[record.parts]));
  const exact=record.admission?named.filter(({p})=>p.episode===record.admission&&(!record.requiresRegistryEnd||p.registryDischarge===record.discharge)):[];
  let found=exact.length===1?exact[0]:null;
  // Never choose between two same-name current patients on an uncertain
  // date. A unique full-name match in a recent cohort is sufficient.
  if(!found&&named.length===1&&recentCohort(record,now,named[0].p))found=named[0];
  if(!found)continue;
  const id=found.p.id;
  if(!result.has(id))result.set(id,new Map());
  const byPsych=result.get(id);
  if(!byPsych.has(record.psychologist))byPsych.set(record.psychologist,new Map());
  const services=byPsych.get(record.psychologist);
  if(!services.has(record.key))services.set(record.key,[]);
  services.get(record.key).push({...record,exact:exact.includes(found),recent:recentCohort(record,now,found.p)});
 }
 return new Map([...result].map(([id,byPsych])=>[id,{
  psychologists:[...byPsych.keys()],
  sessions:[...byPsych].map(([psychologist,services])=>({psychologist,items:[...services.values()].map(rows=>{
   // A current worksheet cohort takes precedence over historical exact
   // dates (which may themselves be a wrong registry year). Within that
   // cohort prefer exact evidence; otherwise use the latest section.
   // Conflicting repeats stay unknown rather than being added together.
   const recent=rows.filter(r=>r.recent);
   const source=recent.length?recent:rows;
   const exact=source.filter(r=>r.exact);
   const latestOrder=Math.max(...source.map(x=>x.sourceCohort?.order??-1));
   const scoped=exact.length?exact:source.filter(r=>r.sourceCohort?.order===latestOrder);
   const selected=scoped.length?scoped:source;
   const unique=new Map(selected.map(r=>[JSON.stringify([...(exact.length?[r.discharge]:[]),r.planned,r.done,Boolean(r.planConflict)]),r]));
   const first=selected[0],unambiguous=unique.size===1&&!selected.some(r=>r.planConflict);
   const planned=unambiguous?first.planned:null,done=unique.size===1?first.done:null;
   return {label:first.label,planned,done,remaining:planned!==null&&done!==null&&done<=planned?planned-done:null,needsReview:!unambiguous||planned!==null&&done!==null&&done>planned};
  })}))
 }]));
}
// Same read-only Visualization API transport as Greenwood. Keep the configured
// ID outside the public repository. Never log the URL or returned cell values.
const gvizColumns=p=>p.dates==='B:D'?['A','B','C','D','F','G']:['A','C','D','E','G','H'];
function gvizCell(cell,index){
 if(cell?.v==null)return '';
 if((index===4||index===5)&&typeof cell.v==='number')return cell.v;
 const raw=String(cell.v);
 if(index===1||index===2){
  const date=/^Date\((\d{4}),(\d{1,2}),(\d{1,2})(?:,\d+(?:,\d+){1,3})?\)$/u.exec(raw);
  if(date){
   if(!iso(Number(date[1]),Number(date[2])+1,Number(date[3])))return '';
   return date[3]+'.'+(Number(date[2])+1)+'.'+date[1];
  }
 }
 return typeof cell.v==='string'?cell.v:cell.f??cell.v;
}
export function decodeConsultationGviz(text,provider){
 const payload=/^\s*(?:\/\*O_o\*\/\s*)?google\.visualization\.Query\.setResponse\(([\s\S]+)\);\s*$/u.exec(text)?.[1];
 if(!payload)throw Error('CONSULTATIONS_RESPONSE_INVALID');
 const data=JSON.parse(payload),{cols,rows}=data.table||{},expected=gvizColumns(provider);
 if(data.status!=='ok'||!Array.isArray(cols)||cols.map(c=>c.id).join(',')!==expected.join(',')||!Array.isArray(rows))
  throw Error('CONSULTATIONS_RESPONSE_INVALID');
 if(rows.length>10000)throw Error('CONSULTATIONS_ROW_LIMIT');
 // Header labels, not typed data rows: GViz otherwise drops header strings
 // in predominantly numeric/date columns. Retain all month headings.
 const values=[cols.map(c=>c.label),...rows.map(row=>expected.map((_,i)=>gvizCell(row.c?.[i],i)))];
 return parseConsultationRows(values,provider.name,{planColumnOnly:provider.planColumnOnly??PROVIDERS.some(p=>p.name===provider.name&&p.planColumnOnly),retainUncertain:true});
}
function gvizReader(env,request){
 return async()=>{
  const id=env.PSYCHOLOGY_CONSULTATIONS_SHEET_ID;
  if(!/^[\w-]{10,150}$/u.test(id))throw Error('CONSULTATIONS_CONFIG_INVALID');
  const results=await Promise.all(PROVIDERS.map(async p=>{
   const columns=gvizColumns(p);
   const params=new URLSearchParams({sheet:p.sheet,range:'A1:'+columns.at(-1),headers:'1',tqx:'out:json',tq:'select '+columns.join(',')+' where A is not null'});
   const r=await sourceRead(()=>request('https://docs.google.com/spreadsheets/d/'+encodeURIComponent(id)+'/gviz/tq?'+params,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'text/plain'}}));
   if(!r.ok)throw Error('CONSULTATIONS_READ_UNAVAILABLE');
   const body=await r.text();
   if(body.length>MAX_BODY)throw Error('CONSULTATIONS_RESPONSE_LIMIT');
   return decodeConsultationGviz(body,p);
  }));
  return results.flat();
 };
}
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
function privateReader(env,request,now){
 let token=null,expires=0;
 async function accessToken(){
  if(token&&now()<expires)return token;
  let credentials;
  try{credentials=JSON.parse(Buffer.from(env.PSYCHOLOGY_CONSULTATIONS_SERVICE_ACCOUNT_B64,'base64').toString('utf8'));}catch{throw Error('CONSULTATIONS_AUTH_INVALID');}
  if(!credentials?.client_email||!credentials?.private_key)throw Error('CONSULTATIONS_AUTH_INVALID');
  const iat=Math.floor(now()/1000),head=b64({alg:'RS256',typ:'JWT'}),body=b64({iss:credentials.client_email,scope:'https://www.googleapis.com/auth/spreadsheets.readonly',aud:'https://oauth2.googleapis.com/token',iat,exp:iat+3600});
  const signature=createSign('RSA-SHA256').update(head+'.'+body).sign(credentials.private_key,'base64url');
  const r=await request('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:head+'.'+body+'.'+signature})});
  if(!r.ok)throw Error('CONSULTATIONS_AUTH_UNAVAILABLE');
  const data=await r.json();
  if(typeof data.access_token!=='string'||!Number.isFinite(Number(data.expires_in)))throw Error('CONSULTATIONS_AUTH_INVALID');
  token=data.access_token;expires=now()+Math.max(0,Number(data.expires_in)*1000-60000);
  return token;
 }
 return async()=>{
  const id=env.PSYCHOLOGY_CONSULTATIONS_SHEET_ID;
  if(!/^[\w-]{10,150}$/u.test(id))throw Error('CONSULTATIONS_CONFIG_INVALID');
  const params=new URLSearchParams({majorDimension:'ROWS',valueRenderOption:'FORMATTED_VALUE'});
  for(const p of PROVIDERS)for(const range of ['A:A',p.dates,p.done])params.append('ranges',"'"+p.sheet+"'!"+range);
  const auth=await accessToken();
  const r=await sourceRead(()=>request('https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(id)+'/values:batchGet?'+params,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+auth,Accept:'application/json'}}));
  if(r.status===401){token=null;expires=0;}
  if(!r.ok)throw Error('CONSULTATIONS_READ_UNAVAILABLE');
  const text=await r.text();
  if(text.length>MAX_BODY)throw Error('CONSULTATIONS_RESPONSE_LIMIT');
  const ranges=JSON.parse(text).valueRanges;
  if(!Array.isArray(ranges)||ranges.length!==PROVIDERS.length*3)throw Error('CONSULTATIONS_RESPONSE_INVALID');
  return PROVIDERS.flatMap((p,i)=>{
   const [names,dates,done]=ranges.slice(i*3,i*3+3).map(range=>range.values||[]);
   const n=Math.max(names.length,dates.length,done.length);
   if(n>10000)throw Error('CONSULTATIONS_ROW_LIMIT');
   const rows=Array.from({length:n},(_,j)=>[names[j]?.[0],dates[j]?.[0],dates[j]?.[1],dates[j]?.[2],done[j]?.[0],done[j]?.[1]]);
   return parseConsultationRows(rows,p.name,{planColumnOnly:Boolean(p.planColumnOnly),retainUncertain:true});
  });
 };
}
export function createPsychologyConsultations(env={}, {request=fetch,now=Date.now,read=null,logger=console}={}){
 const configured=Boolean(read||env.PSYCHOLOGY_CONSULTATIONS_SHEET_ID);
 const load=read||(env.PSYCHOLOGY_CONSULTATIONS_SERVICE_ACCOUNT_B64?privateReader(env,request,now):gvizReader(env,request));
 let records=[],status=configured?'loading':'disabled',until=0,pending=null;
 function refresh(){
  if(!configured||pending||now()<until)return pending||Promise.resolve();
  pending=Promise.resolve().then(load).then(value=>{if(!Array.isArray(value))throw Error();records=value;status='ready';})
   .catch(()=>{records=[];status='unavailable';logger.warn('MEDSI_PSYCHOLOGY_CONSULTATIONS_UNAVAILABLE');})
   .finally(()=>{until=now()+CACHE_MS;pending=null;});
  return pending;
 }
 return {configured,refresh,snapshot(){void refresh();return {status,records};}};
}
