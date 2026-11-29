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
  return {list,save,remove};
}
