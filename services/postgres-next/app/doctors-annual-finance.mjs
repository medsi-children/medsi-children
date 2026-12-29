import {createDoctorsDisk,validDiskRoot,directDiskChild,diskVersion,verifyDiskBytes,excludedPlanSegment,MAX_PLAN_SUBFOLDER_DEPTH} from './doctors-disk.mjs';
import {readPlanDates,readPlanTotalKopecks,validIsoDate} from './doctors-xlsx.mjs';
import {doctorNameOptions,createDoctorNameMatcher} from './doctors-names.mjs';
import {withDoctorsHistoricalScan} from './doctors-historical-scan-lock.mjs';
import {hospitalizationFolderMonth} from './doctors-disk-read.mjs';

const YEAR=2026;
const moscowDay=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
const exclusion=name=>excludedPlanSegment(name)||/^(?:истории болезни|check up|scan|промты|больничные|лн)$/iu.test(name.trim());
const kindOf=name=>/план/iu.test(name)?/итог/iu.test(name)?'final':'plan':null;
const validMoney=value=>Number.isSafeInteger(value)&&value>=0;
const parsedTime=value=>Number.isFinite(Date.parse(value))?Date.parse(value):null;

// Keep plan and final independent. A more recent unreadable total may not be
// replaced with an earlier figure. Identical versions are counted only once.
export function latestAnnualAmount(items){
  if(!items.length)return null;
  let candidates=items;
  for(const key of ['modified','created']){
    const stamps=candidates.map(x=>parsedTime(x[key]));
    if(stamps.every(x=>x!==null)){const newest=Math.max(...stamps);candidates=candidates.filter((_,i)=>stamps[i]===newest);}
  }
  const total=candidates[0].totalKopecks;
  return validMoney(total)&&candidates.every(x=>x.totalKopecks===total)?total:null;
}

export function aggregateAnnualPlans(records,{matcher=createDoctorNameMatcher(),reviewFiles=0,asOf=moscowDay(Date.now())}={}){
  const admissions=new Map();
  for(const record of records){
    if(!validIsoDate(record.admission)||record.admission.slice(0,4)!==String(YEAR)||record.admission>asOf)continue;
    if(!admissions.has(record.admission))admissions.set(record.admission,[]);
    admissions.get(record.admission).push(record);
  }
  let episodes=0,ambiguous=0;
  const plans=[],finals=[];
  const related=(a,b)=>a.folder===b.folder||matcher.matchesOptions(a.patient,doctorNameOptions(b.patient))||matcher.matchesOptions(b.patient,doctorNameOptions(a.patient));
  const distinctPatronymic=(a,b)=>{
    const x=doctorNameOptions(a.patient),y=doctorNameOptions(b.patient);
    return x.length===1&&y.length===1&&x[0][2]&&y[0][2]&&x[0][2]!==y[0][2];
  };
  for(const items of admissions.values()){
    const groups=[];
    for(const item of items){
      const linked=groups.filter(g=>g.some(x=>related(x,item)));
      const group=[item,...linked.flat()];
      for(const old of linked)groups.splice(groups.indexOf(old),1);
      groups.push(group);
    }
    for(const group of groups){
      // A folder collision or ambiguous alias is a review item, not two
      // confirmed admissions. Never expose the identity in this summary.
      if(group.some(a=>group.some(b=>distinctPatronymic(a,b)||a.folder===b.folder&&!matcher.matchesOptions(a.patient,doctorNameOptions(b.patient))&&!matcher.matchesOptions(b.patient,doctorNameOptions(a.patient))))){
        ambiguous++;continue;
      }
      episodes++;
      plans.push(latestAnnualAmount(group.filter(x=>x.kind==='plan')));
      finals.push(latestAnnualAmount(group.filter(x=>x.kind==='final')));
    }
  }
  const summarize=values=>{
    const verified=values.filter(validMoney),sum=verified.reduce((n,x)=>n+x,0);
    return {count:verified.length,totalKopecks:verified.length&&Number.isSafeInteger(sum)?sum:null,averageKopecks:verified.length&&Number.isSafeInteger(sum)?Math.round(sum/verified.length):null};
  };
  return {year:YEAR,asOf,episodes,reviewFiles,ambiguous,plan:summarize(plans),final:summarize(finals),status:reviewFiles||ambiguous?'partial':'ready'};
}

// Only plan workbooks are opened. Never download Word reports, copy clinical
// text to logs, expose per-child data or rely on filesystem creation dates.
// The authenticated server already owns the Disk access; this is read-only.
export async function scanAnnualFinance({source,root,matcher=createDoctorNameMatcher(),asOf=moscowDay(Date.now())}){
  if(!validDiskRoot(root))throw Error('Invalid finance root');
  const files=[],queue=[{path:root,ancestors:[],depth:0}],seen=new Set();
  let reviewFiles=0;
  for(let i=0;i<queue.length;i++){
    const {path,ancestors,depth}=queue[i];
    if(seen.has(path))continue;seen.add(path);
    if(seen.size>5000||files.length>10000)throw Error('Finance scan limit');
    let entries;
    try{entries=await source.list(path);}catch{if(path===root)throw Error('Finance source unavailable');reviewFiles++;continue;}
    for(const entry of entries){
      if(!directDiskChild(path,entry)||exclusion(entry.name)||entry.name.startsWith('~$'))continue;
      if(entry.type==='dir'){
        if(depth<MAX_PLAN_SUBFOLDER_DEPTH+2)queue.push({path:entry.path,ancestors:[...ancestors,entry],depth:depth+1});
        else reviewFiles++;
      }else if(entry.type==='file'&&kindOf(entry.name)&&/\.xlsx?$/iu.test(entry.name)){
        if(/\.xlsx$/iu.test(entry.name))files.push({entry,ancestors});else reviewFiles++;
      }
    }
  }
  const records=[];
  for(let i=0;i<files.length;i+=2){
    await Promise.all(files.slice(i,i+2).map(async({entry,ancestors})=>{
      try{
        const version=diskVersion(entry);if(!version)throw Error();
        const bytes=await source.download(entry.path),current=await source.stat(entry.path);
        if(current.path!==entry.path||current.name!==entry.name||!verifyDiskBytes(bytes,version)||!verifyDiskBytes(bytes,diskVersion(current)))throw Error();
        const dates=readPlanDates(bytes,{allowPlaceholder:true});
        if(!validIsoDate(dates.admission))throw Error();
        if(dates.admission.slice(0,4)!==String(YEAR)||dates.admission>asOf)return;
        const month=hospitalizationFolderMonth(entry.path);
        if(month&&month!==dates.admission.slice(0,7))throw Error();
        const patientOptions=doctorNameOptions(dates.patient);
        const folder=ancestors.slice().reverse().find(a=>doctorNameOptions(a.name).length&&matcher.matchesOptions(a.name,patientOptions));
        if(!patientOptions.length||!folder)throw Error();
        const kind=kindOf(entry.name);
        records.push({folder:folder.path,patient:dates.patient,admission:dates.admission,kind,
          modified:current.modified||entry.modified,created:current.created||entry.created,
          totalKopecks:readPlanTotalKopecks(bytes,{preliminary:kind==='plan'})});
      }catch{reviewFiles++;}
    }));
  }
  return aggregateAnnualPlans(records,{matcher,reviewFiles,asOf});
}

export function createAnnualFinance({env,disk,nameVariants,now=Date.now}){
  const root=env.DOCTORS_DISK_ROOT;
  const source=validDiskRoot(root)&&(disk||(env.DOCTORS_DISK_TOKEN?createDoctorsDisk(env.DOCTORS_DISK_TOKEN):null));
  let cached=null,pending=null,retryAt=0;
  // A bounded background sweep is shared by all viewers. Only aggregates
  // survive the sweep; on restart we safely reconstruct from source.
  function summary(){
    const asOf=moscowDay(now());
    if(!source)return {year:YEAR,status:'unavailable'};
    if((!cached||cached.asOf!==asOf||now()>=retryAt)&&!pending&&now()>=retryAt){
      pending=(async()=>{
        try{
          const variants=nameVariants?.list?await nameVariants.list():{items:[]};
          cached=await withDoctorsHistoricalScan(()=>scanAnnualFinance({source,root,matcher:createDoctorNameMatcher(variants.items||[]),asOf}));
          retryAt=now()+(cached.status==='partial'?900000:3600000);
        }catch{retryAt=now()+300000;if(!cached)cached={year:YEAR,asOf,status:'unavailable'};}
        finally{pending=null;}
      })();
    }
    return cached?{...cached,...(pending?{refreshing:true}:{})}:{year:YEAR,asOf,status:'loading'};
  }
  return {summary};
}
