// Shared staff calendar. Discharges are derived from the patient roster on
// the client; this table contains only explicitly entered non-patient events.
import {randomUUID} from 'node:crypto';
const TYPES=new Set(['therapy','birthday','vacation','party','other']);
const ICONS=new Set([...TYPES,"heart","people","gift","star","coffee","music","book","clock","sun","leaf","briefcase","palette"]);
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function calendarDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2000-01-01'||value>'2100-12-31')return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
}
function monthRange(month){
  if(typeof month!=='string'||!calendarDate(month+'-01'))throw Error('INVALID_CALENDAR_MONTH');
  const next=new Date(month+'-01T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);next.setUTCDate(0);
  return [month+'-01',next.toISOString().slice(0,10)];
}
export function validateWardEvent(input){
  const title=String(input?.title||'').trim(),category=String(input?.category||'');
  const icon=input?.icon==null?'':input.icon;
  if(typeof icon!=='string'||(icon!==''&&!ICONS.has(icon)))throw Error('INVALID_CALENDAR_EVENT');
  const start=String(input?.start||''),end=String(input?.end||start),annual=input?.annual===true;
  if(!title||title.length>160||/[\x00-\x1f\x7f]/.test(title)||!TYPES.has(category)||
    !calendarDate(start)||!calendarDate(end)||end<start||
    (Date.parse(end)-Date.parse(start))/86400000>366||
    (['birthday','party','therapy'].includes(category)&&start!==end)||
    (annual&&(category!=='birthday'||start!==end)))throw Error('INVALID_CALENDAR_EVENT');
  return {title,category,start,end,annual,icon};
}
export function wardEventOccurrence(event,month){
  const [first,last]=monthRange(month);
  if(event.annual){
    const day=month.slice(0,4)+event.start.slice(4);
    return calendarDate(day)&&day>=first&&day<=last?{...event,occurrenceStart:day,occurrenceEnd:day}:null;
  }
  return event.end>=first&&event.start<=last?
    {...event,occurrenceStart:event.start,occurrenceEnd:event.end}:null;
}
const map=row=>({id:row.event_id,title:row.title,category:row.category,start:row.start_date,end:row.end_date,
  annual:row.annual===true,icon:row.icon||'',revision:String(row.revision)});
const SHIFT_ROLES=['nurse','psychologist','educator','night','doctor'];
const RECURRING_STAFF_ROLES=['psychologist','night','doctor'];
// Off-days use JS weekday numbers (Sun=0). Keep each specialty independently replaceable by a future table source.
const DOCTOR_OFF=[
  ['Сушкевич А.Г.',[0,1]],
  ['Рещикова А.М.',[5,6]],
  ['Шкуратова К.Ф.',[1,2,3,4,5]],
  ['Антропова Е.А.',[0,6]]
];
const PSYCHOLOGIST_OFF=[
  ['Азнаурьянц Н.Н.',[0,1]],
  ['Ахмерова П.С.',[2,5,6]],
  ['Живило Е.В.',[0,6]],
  ['Татаринова Е.А.',[0,1]]
];
const NIGHT_ANCHOR=Date.parse('2026-12-01T00:00:00Z');
export function defaultStaffShifts(day){
  if(!calendarDate(day))throw Error('INVALID_SHIFT');
  const date=new Date(day+'T00:00:00Z'),weekday=date.getUTCDay();
  const cycle=((Math.round((+date-NIGHT_ANCHOR)/86400000)%4)+4)%4;
  const working=list=>list.filter(([,off])=>!off.includes(weekday)).map(([name])=>name);
  return {doctor:working(DOCTOR_OFF),psychologist:working(PSYCHOLOGIST_OFF),night:[cycle===1||cycle===2?'Аня':'Настя']};
}
const EDUCATOR_SHIFT_TYPES=new Set(['morning','midday','evening','double','']);
// Recurring weekly educator roster, indexed by UTC weekday of the Moscow calendar date.
const EDUCATOR_WEEK=[
  [['Таня','morning'],['Катя','midday'],['Денис','evening']],
  [['Денис','double'],['Катя','double']],
  [['Инна','morning'],['Катя','midday'],['Лиза','evening'],['Денис','evening']],
  [['Инна','morning'],['Лиза','morning'],['Катя','evening'],['Денис','evening']],
  [['Инна','morning'],['Катя','morning'],['Лиза','evening'],['Денис','evening']],
  [['Лиза','morning'],['Таня','midday'],['Инна','evening']],
  [['Инна','morning'],['Лиза','midday'],['Таня','evening']]
];
export function defaultEducatorShifts(day){
  if(!calendarDate(day))throw Error('INVALID_SHIFT');
  return EDUCATOR_WEEK[new Date(day+'T00:00:00Z').getUTCDay()].map(([name,shift])=>({name,shift}));
}
function resolveShiftRow(day,row){
  const stored=row?JSON.parse(row.names_json):{};
  const names=Object.fromEntries(SHIFT_ROLES.map(role=>[role,Array.isArray(stored[role])?stored[role]:[]]));
  // Existing manually populated days retain their names. New untouched days use the weekly template.
  const override=row?.educator_shifts_json!=null?JSON.parse(row.educator_shifts_json):
    names.educator.length?names.educator.map(name=>({name,shift:defaultEducatorShifts(day).find(e=>e.name===name)?.shift||''})):null;
  const educatorShifts=override??defaultEducatorShifts(day);
  names.educator=educatorShifts.map(e=>e.name);
  const defaults=defaultStaffShifts(day);
  // Old rows contained empty placeholders for these roles. Preserve nonempty manual entries;
  // new rows use explicit per-role overrides, including an intentionally empty day.
  const staffOverrides=row?.staff_overrides_json!=null?JSON.parse(row.staff_overrides_json):
    Object.fromEntries(RECURRING_STAFF_ROLES.filter(role=>names[role].length).map(role=>[role,names[role]]));
  for(const role of RECURRING_STAFF_ROLES)names[role]=Object.hasOwn(staffOverrides,role)?staffOverrides[role]:defaults[role];
  return {names,educatorShifts,override,staffOverrides};
}
export function validateWardShift(input){
  const day=input?.day,revision=input?.revision??'';
  if(!calendarDate(day)||typeof revision!=='string'||(revision&&!ID.test(revision))||
    !input?.names||typeof input.names!=='object'||Array.isArray(input.names)||
    Object.keys(input.names).some(key=>!SHIFT_ROLES.includes(key)))throw Error('INVALID_SHIFT');
  const names={};
  for(const role of SHIFT_ROLES){
    const values=input.names[role];
    // Older cached clients do not send the new night role. Preserve it on save.
    if(role==='night'&&values===undefined)continue;
    if(!Array.isArray(values)||values.length>20||values.some(v=>typeof v!=='string'||!v.trim()||v.trim().length>100||/[\x00-\x1f\x7f]/.test(v)))throw Error('INVALID_SHIFT');
    names[role]=[...new Set(values.map(v=>v.trim()))];
  }
  let educatorShifts;
  if(input.educatorShifts!==undefined){
    if(!Array.isArray(input.educatorShifts)||input.educatorShifts.length!==names.educator.length)throw Error('INVALID_SHIFT');
    educatorShifts=input.educatorShifts.map((item,index)=>{
      if(item?.name!==names.educator[index]||!EDUCATOR_SHIFT_TYPES.has(item?.shift))throw Error('INVALID_SHIFT');
      return {name:item.name,shift:item.shift};
    });
  }
  return {day,revision,names,educatorShifts};
}
export function createWardCalendar(sql){
  let schema;
  const prepare=()=>schema||=(sql`CREATE TABLE IF NOT EXISTS ward_calendar_events (
    event_id text PRIMARY KEY,title text NOT NULL,category text NOT NULL,
    start_date text NOT NULL,end_date text NOT NULL,annual boolean NOT NULL,
    revision text NOT NULL,created_by text NOT NULL,icon text NOT NULL DEFAULT '')`.then(()=>sql`ALTER TABLE ward_calendar_events ADD COLUMN IF NOT EXISTS icon text NOT NULL DEFAULT ''`).catch(error=>{schema=null;throw error}));
  async function list(month){
    const [first,last]=monthRange(month);await prepare();
    const [rows]=await sql`SELECT event_id,title,category,start_date,end_date,annual,revision,icon
      FROM ward_calendar_events WHERE annual=true OR (start_date<=${last} AND end_date>=${first})
      ORDER BY start_date,title,event_id LIMIT 2001`;
    if(rows.length>2000)throw Error('CALENDAR_LIMIT');
    return {ok:true,month,events:rows.map(map).map(event=>wardEventOccurrence(event,month)).filter(Boolean)};
  }
  async function save(input,actor){
    if(!['educator','doctor','psychologist','administrator'].includes(actor))throw Error('INVALID_CALENDAR_ROLE');
    const event=validateWardEvent(input),id=String(input?.id||''),revision=String(input?.revision||'');
    if(!ID.test(id)||revision&&!ID.test(revision))throw Error('INVALID_CALENDAR_EVENT');
    await prepare();
    return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
      const [[old]]=await tx`SELECT event_id,title,category,start_date,end_date,annual,revision,icon
        FROM ward_calendar_events WHERE event_id=${id} FOR UPDATE`;
      if(old){
        const saved=map(old);
        // Old clients omit icon; retain the saved manual preference in that case.
        if(input.icon===undefined)event.icon=saved.icon;
        if(['title','category','start','end','annual','icon'].every(k=>saved[k]===event[k]))return {ok:true,event:saved};
        if(!revision||revision!==saved.revision)throw Error('CALENDAR_CONFLICT');
      }else if(revision)throw Error('CALENDAR_CONFLICT');
      const next=randomUUID();
      await tx`INSERT INTO ward_calendar_events(event_id,title,category,start_date,end_date,annual,revision,created_by,icon)
        VALUES(${id},${event.title},${event.category},${event.start},${event.end},${event.annual},${next},${actor},${event.icon})
        ON CONFLICT(event_id) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,
          start_date=EXCLUDED.start_date,end_date=EXCLUDED.end_date,annual=EXCLUDED.annual,revision=EXCLUDED.revision,icon=EXCLUDED.icon`;
      return {ok:true,event:{id,...event,revision:next}};
    });
  }
  async function remove(input){
    const id=String(input?.id||''),revision=String(input?.revision||'');
    if(!ID.test(id)||!ID.test(revision))throw Error('INVALID_CALENDAR_EVENT');
    await prepare();
    return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
      const [[old]]=await tx`SELECT revision FROM ward_calendar_events WHERE event_id=${id} FOR UPDATE`;
      if(!old)return {ok:true};
      if(old.revision!==revision)throw Error('CALENDAR_CONFLICT');
      await tx`DELETE FROM ward_calendar_events WHERE event_id=${id}`;
      return {ok:true};
    });
  }
  let shiftSchema;
  const prepareShift=()=>shiftSchema||=(sql`CREATE TABLE IF NOT EXISTS ward_staff_shifts (
    shift_date text PRIMARY KEY,names_json text NOT NULL,revision text NOT NULL,updated_by text NOT NULL,educator_shifts_json text,staff_overrides_json text)`.then(()=>sql`ALTER TABLE ward_staff_shifts ADD COLUMN IF NOT EXISTS educator_shifts_json text`).then(()=>sql`ALTER TABLE ward_staff_shifts ADD COLUMN IF NOT EXISTS staff_overrides_json text`).catch(error=>{shiftSchema=null;throw error}));
  async function getShift(day){
    if(!calendarDate(day))throw Error('INVALID_SHIFT');
    await prepareShift();
    const [[row]]=await sql`SELECT names_json,revision,educator_shifts_json,staff_overrides_json FROM ward_staff_shifts WHERE shift_date=${day}`;
    const {names,educatorShifts}=resolveShiftRow(day,row);
    return {ok:true,day,revision:row?.revision||'',names,educatorShifts};
  }
  async function saveShift(input,actor){
    if(!['educator','doctor','psychologist','administrator'].includes(actor))throw Error('INVALID_SHIFT');
    const {day,names,revision,educatorShifts:provided}=validateWardShift(input);
    await prepareShift();
    return sql.begin({isolation:'serializableReadWrite',idempotent:true},async tx=>{
      const [[old]]=await tx`SELECT names_json,revision,educator_shifts_json,staff_overrides_json FROM ward_staff_shifts WHERE shift_date=${day} FOR UPDATE`;
      if((old?.revision||'')!==revision)throw Error('SHIFT_CONFLICT');
      const current=resolveShiftRow(day,old);
      const educatorShifts=provided??names.educator.map(name=>({name,shift:current.educatorShifts.find(e=>e.name===name)?.shift||''}));
      // Do not freeze the default roster when changing another specialty.
      // An explicit empty override is distinct from a day with no override.
      const override=JSON.stringify(educatorShifts)===JSON.stringify(defaultEducatorShifts(day))?null:JSON.stringify(educatorShifts);
      if(!Object.hasOwn(names,'night'))names.night=current.names.night;
      const defaults=defaultStaffShifts(day),staffOverrides={};
      for(const role of RECURRING_STAFF_ROLES){
        if(JSON.stringify(names[role])!==JSON.stringify(defaults[role]))staffOverrides[role]=names[role];
      }
      const next=randomUUID(),serialized=JSON.stringify({...names,educator:override===null?[]:names.educator});
      const storedStaffOverrides=JSON.stringify(staffOverrides);
      await tx`INSERT INTO ward_staff_shifts(shift_date,names_json,revision,updated_by,educator_shifts_json,staff_overrides_json)
        VALUES(${day},${serialized},${next},${actor},${override},${storedStaffOverrides}) ON CONFLICT(shift_date) DO UPDATE SET
        names_json=EXCLUDED.names_json,revision=EXCLUDED.revision,updated_by=EXCLUDED.updated_by,educator_shifts_json=EXCLUDED.educator_shifts_json,staff_overrides_json=EXCLUDED.staff_overrides_json`;
      return {ok:true,day,names,educatorShifts,revision:next};
    });
  }
  return {list,save,remove,getShift,saveShift};
}
