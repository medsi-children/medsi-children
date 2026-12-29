import {sourceRead} from './source-read.mjs';
import {fullName} from './doctors-roster.mjs';
import {validIsoDate} from './doctors-xlsx.mjs';

const SHEET='5 этаж';
const RANGE='C2:G1007';
const ROSTER_CACHE_MS=25000;

// Only the explicitly configured discharge column may be projected.
const dischargeColumn=value=>{
  const column=String(value||'').trim().toUpperCase();
  if(column && (!/^[A-Z]$/.test(column) || ['C','E','G'].includes(column)))
    throw new Error('Invalid Greenwood discharge column');
  return column;
};
function sheetDate(cell){
  if(cell==null || (cell.v==null && !cell.f))return null;
  // A typed calendar value takes precedence over a display mask (e.g. dd.mm).
  const typed=String(cell.v??'').trim();
  const formatted=String(cell.f||typed).trim().replace(/\s*([./])\s*/gu,'$1');
  const match=/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:\s+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(formatted);
  const iso=match ? [match[3],match[2].padStart(2,'0'),match[1].padStart(2,'0')].join('-') : formatted;
  const raw=/^Date\((\d{4}),(\d{1,2}),(\d{1,2})(?:,(?:[01]?\d|2[0-3]),(?:[0-5]?\d)(?:,(?:[0-5]?\d)(?:,\d{1,3})?)?)?\)$/.exec(typed);
  if(raw){
    if(Number(raw[2])>11)return null;
    const value=[raw[1],String(Number(raw[2])+1).padStart(2,'0'),raw[3].padStart(2,'0')].join('-');
    if(validIsoDate(value))return value;
  }
  if(/^Date\(/u.test(typed))return null;
  if(validIsoDate(typed))return typed;
  return validIsoDate(iso)?iso:null;
}
// Column C contains room labels as well as patient names. Reject only
// identifiable non-patient entries, not incomplete names or missing dates.
function serviceRow(name){
  if(!/\p{L}/u.test(name))return true;
  const normalized=fullName(name).replace(/[.,;:]+$/u,'').trim();
  return /^(?:кабинет(?:\s+.*)?|ординаторская|процедурная|манипуляционная|столовая|игровая|сестринская|пост(?:\s+.*)?|ф\s*\.?\s*и\s*\.?\s*о)$/u.test(normalized);
}
export function decodeGreenwood(text, configuredColumn='') {
  const column=dischargeColumn(configuredColumn);
  const columns=['C','E','G',...(column?[column]:[])];
  const payload=/^\s*(?:\/\*O_o\*\/\s*)?google\.visualization\.Query\.setResponse\(([\s\S]+)\);\s*$/.exec(text)?.[1];
  if(!payload)throw new Error('Unexpected Greenwood response');
  const data=JSON.parse(payload);
  const {cols,rows}=data.table||{};
  if(data.status!=='ok' || !Array.isArray(rows) || cols?.map(col=>col.id).join(',')!==columns.join(','))
    throw new Error('Unexpected Greenwood columns');
  const byId=new Map();
  for(const row of rows){
    const childName=String(row.c?.[0]?.v || '').trim().replace(/\s+/gu,' ');
    const rawDoctor=row.c?.[1]?.v;
    const registryDoctor=typeof rawDoctor==='string'?rawDoctor.trim()||null:null;
    const episode=sheetDate(row.c?.[2]);
    const discharge=column ? sheetDate(row.c?.[3]) : null;
    if(serviceRow(childName))continue;
    const key=fullName(childName)+'|'+(episode||'undated');
    if(byId.has(key))throw new Error('Ambiguous Greenwood row');
    byId.set(key,{key,childName,episode,registryDoctor,discharge:episode && discharge>=episode ? discharge : null});
  }
  return [...byId.values()];
}

export function createGreenwoodSource(env, request=fetch, now=Date.now) {
  const id=env.DOCTORS_GREENWOOD_SHEET_ID;
  let latest=null,expires=0,reading,stale=false,lastComplete=null,lastSuccessAt=null,beforeRemoval=null;
  const refresh=async()=>{
    if(!/^[\w-]+$/.test(id))throw new Error('Invalid Greenwood ID');
    const column=dischargeColumn(env.DOCTORS_GREENWOOD_DISCHARGE_COLUMN);
    const params=new URLSearchParams({sheet:SHEET,range:column?'A2:Z1007':RANGE,headers:'1',tqx:'out:json',
      tq:'select C,E,G'+(column?','+column:'')+' where C is not null'});
    const response=await sourceRead(()=>request('https://docs.google.com/spreadsheets/d/'+id+'/gviz/tq?'+params,{
      redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'text/plain'}
    }));
    if(!response.ok)throw new Error('Greenwood unavailable');
    const body=await response.text();
    if(body.length>1024*1024)throw new Error('Oversized Greenwood response');
    const next=decodeGreenwood(body,column);
    const nextKeys=new Set(next.map(row=>row.key));
    // Capture the previous verified roster before replacing it and pruning its document cache.
    if(latest&&beforeRemoval&&latest.some(row=>!nextKeys.has(row.key))){
      try{await beforeRemoval();}catch{console.warn('MEDSI_PATIENT_HISTORY_BEFORE_REMOVAL_UNAVAILABLE');}
    }
    latest=next;
    lastComplete=new Date().toISOString();lastSuccessAt=now();
  };
  return {configured:Boolean(id),onBeforeRemoval(handler){beforeRemoval=typeof handler==='function'?handler:null;},diagnostics:()=>({lastComplete,stale,counters:{patients:latest?.length||0,withAdmission:latest?.filter(r=>r.episode).length||0,withDischarge:latest?.filter(r=>r.discharge).length||0}}),async read({fresh=false,refresh:force=false,requireHealthy=false,cacheOnly=false,allowLastHealthy=false}={}){
    if(!id)return [];
    if(cacheOnly){
      if(!latest||lastSuccessAt===null||(!allowLastHealthy&&(stale||now()-lastSuccessAt>900000)))throw new Error('Greenwood unavailable');
      return latest;
    }
    if(!reading && (fresh || force || now()>=expires)){
      reading=refresh().then(()=>{stale=false;},()=>{
        stale=true;
        console.warn('MEDSI_DOCTORS_GREENWOOD_STALE');
      }).finally(()=>{expires=now()+ROSTER_CACHE_MS;reading=null;});
    }
    await reading;
    if(!latest || ((fresh||requireHealthy) && stale))throw new Error('Greenwood unavailable');
    return latest;
  }};
}
