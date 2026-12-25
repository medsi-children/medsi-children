import {createDoctorsDisk,validDiskRoot,directDiskChild,diskVersion,verifyDiskBytes,isPlan,MAX_PLAN_SUBFOLDER_DEPTH,excludedPlanSegment} from './doctors-disk.mjs';
import {readPlanClinicalSummary,readPlanPhysician,repairPlanPeriod,validIsoDate,suggestDischargeMonth} from './doctors-xlsx.mjs';
import {doctorNameOptions,patientNameOptions,createDoctorNameMatcher,folderSurnameOptions} from './doctors-names.mjs';
import {fullName} from './doctors-roster.mjs';
import {createDoctorsDiskSnapshot,doctorRosterKey,doctorPatientKey} from './doctors-disk-snapshot.mjs';
import {smartWritePolicy,createDoctorsSmartWrite} from './doctors-smart-write.mjs';
import {createDoctorsPhysicianWrite} from './doctors-physician-write.mjs';

const increment=(counts,key)=>{counts[key]=(counts[key]||0)+1;};
export function diskFailureReason(error){
  const code=String(error?.doctorDiskCode||'');
  if(/denied/i.test(code))return /upload/i.test(code)?'uploadDenied':'diskDenied';
  if(/rateLimited/i.test(code))return 'diskRateLimited';
  if(/Network|serverError|downloadBody/i.test(code))return 'diskNetwork';
  if(/notFound/i.test(code))return 'diskResourceMissing';
  if(code==='fileTooLarge')return 'fileTooLarge';
  if(code==='directoryLimit')return 'scanLimit';
  if(code==='verificationMismatch')return code;
  if(/^upload/i.test(code))return 'uploadFailed';
  if(/Temporary (?:backup|manifest)/.test(error?.message||''))return 'backupFailed';
  return 'diskReadFailed';
}
export function hospitalizationFolderMonth(path){
  const months=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
  for(const segment of String(path||'').split('/').slice(0,-1).reverse()){
    const match=/^госпитализаци[яи]\s*[-–—:]?\s+([а-яё]+)\s+(\d{4})(?:\s*г\.?)?$/iu.exec(segment.trim());
    if(match){const month=months.indexOf(match[1].toLocaleLowerCase('ru'));if(month>=0)return match[2]+'-'+String(month+1).padStart(2,'0');}
  }
  return null;
}
const identityHints=['givenNameDiffers','surnameLooksSimilar','patronymicDiffers'];
const parseReasons=['ambiguousPlanSheet','ambiguousPlanFields','missingPlanFields','formulaPlanDate','unsupportedDateFormat','invalidPlan'];
function periodTyposReason(result,counts,autoRepair){
  if(result.kind==='sample'||result.kind==='surnameCorroborated')return null;
  if(result.dischargePlaceholder&&result.status!=='incomplete'&&result.status!=='conflict'&&!result.discharge)return 'dischargePlaceholder';
  if(result.sampleReview&&counts.templatePlan&&result.status!=='incomplete'&&result.status!=='conflict')return result.sampleReview;
  if(counts.periodTypo&&result.status!=='incomplete'&&result.status!=='conflict'){
    return autoRepair?'periodRepairPending':'periodNeedsReview';
  }
  return planReason(result,counts);
}
function planReason(result,counts){
  if(result.status==='incomplete')return ['diskDenied','diskRateLimited','diskNetwork','diskResourceMissing','fileTooLarge','scanLimit','nestedFolderLimit','folderLimit','missingHash','fileRead','folderRead'].find(k=>counts[k])||'diskReadFailed';
  if(result.status==='conflict')return 'planConflict';
  if(result.status==='admissionMismatch'||counts.admissionOffOneDay)return 'admissionMismatch';
  if(result.targets?.some(t=>validIsoDate(t.discharge)&&t.discharge<result.episodeForCheck))return 'reversedDischarge';
  if(result.targets?.length&&result.writeReady)return null;
  if(counts.currentFolderAdmissionMismatch)return 'currentFolderAdmissionMismatch';
  if(result.currentFolderParseReason)return result.currentFolderParseReason;
  if(result.status==='noCurrentPlan'||result.status==='unverified'||result.status==='noDischarge'){
    const hints=identityHints.filter(reason=>counts[reason]);
    return ['ambiguousIdentity',...(hints.length===1?hints:[]),'patientMismatch',...parseReasons,
      'otherEpisode','unsupportedFile','templatePlan','unmatchedCandidate'].find(reason=>counts[reason])||'noPlan';
  }
  return result.status;
}
const rank=name=>/итог/iu.test(name)?3:/предв/iu.test(name)?1:2;
const excluded=name=>/^(?:план обследования и лечения образец|истории болезни|check up|scan|промты|больничные|лн)$/iu.test(name.trim());
const fileDate=name=>{
  const matches=[...name.matchAll(/(?:^|[^\d])(\d{1,2})[.](\d{1,2})[.](\d{4})(?!\d)/gu)]
    .map(m=>[m[3],m[2].padStart(2,'0'),m[1].padStart(2,'0')].join('-')).filter(validIsoDate);
  return matches.length===1?matches[0]:null;
};
// A one-letter folder typo is a search hint ONLY. A date is accepted only
// after the internal patient name and admission independently verify it.
function oneEdit(a,b){
  if(a===b||Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1)return false;
  if(a.length>b.length)[a,b]=[b,a];
  let i=0,j=0,edits=0;
  while(i<a.length&&j<b.length){
    if(a[i]===b[j]){i++;j++;continue;}
    if(++edits>1)return false;
    if(a.length===b.length)i++;
    j++;
  }
  return edits+(b.length-j)===1;
}
function singleName(value){
  const options=doctorNameOptions(value);
  return options.length===1&&options[0].length<=3?options[0]:null;
}
function similarSurname(original,expected){
  return original&&expected&&original[1]===expected[1]&&
    (!original[2]||!expected[2]||original[2]===expected[2])&&
    (original[0]===expected[0]||oneEdit(original[0],expected[0]));
}
function corroboratedSurnameTypo({documentName,patient,patients,folder,file,companions}){
  const original=singleName(documentName),expected=singleName(patient.childName);
  if(!similarSurname(original,expected)||original[0]===expected[0])return null;
  if(patients.some(other=>other.id!==patient.id&&patientNameOptions(other).some(
    words=>similarSurname(original,words)||similarSurname(expected,words))))return null;
  const folderParts=singleName(folder.name);
  if(!folderParts||folderParts[1]!==expected[1]||
    folderParts[2]&&expected[2]&&folderParts[2]!==expected[2])return null;
  const wordsOf=name=>fullName(name).match(/\p{L}+(?:-\p{L}+)*/gu)||[];
  const filename=wordsOf(file.name);
  if(!filename.includes(expected[1]))return null;
  if(folderParts[0]===expected[0]&&filename.includes(expected[0])&&!filename.includes(original[0]))return [];

  // A local spelling error may have propagated into the folder and workbook name.
  // Require two distinct companion documents in that folder with the registry spelling.
  if(folderParts[0]!==original[0]||!filename.includes(original[0])||filename.includes(expected[0]))return null;
  const references=new Map();
  for(const item of companions){
    if(item.type!=='file'||!directDiskChild(folder.path,item)||excludedPlanSegment(item.name)||
      !/\.docx$/iu.test(item.name)||item.name.startsWith('~$'))continue;
    const words=wordsOf(item.name);
    const version=diskVersion(item);
    if(version&&words.includes(expected[0])&&words.includes(expected[1])&&!words.includes(original[0]))
      references.set(version,{path:item.path,version});
  }
  return references.size>=2?[...references.values()].slice(0,2):null;
}
export function planIdentityHint(documentName,options){
  const hints=new Set();
  for(const inside of doctorNameOptions(documentName)){
    if(inside.length>3)continue;
    for(const registry of options){
      if(registry.length>3)continue;
      if(inside[0]===registry[0]&&inside[1]!==registry[1])hints.add('givenNameDiffers');
      if(inside[1]===registry[1]&&oneEdit(inside[0],registry[0]))hints.add('surnameLooksSimilar');
      if(inside[0]===registry[0]&&inside[1]===registry[1]&&inside[2]&&registry[2]&&inside[2]!==registry[2])
        hints.add('patronymicDiffers');
    }
  }
  return hints.size===1?[...hints][0]:null;
}
export function candidateFolder(name,options,matcher){
  if(matcher.matchesOptions(name,options))return true;
  // Whole-word surname/name hints anywhere, including a parenthesized alternate surname.
  // These only discover files: the document's own identity must still match.
  const tokens=fullName(name).match(/\p{L}+(?:-\p{L}+)*/gu)||[];
  if(options.some(parts=>parts.slice(0,2).some(word=>word.length>=3&&tokens.includes(word))))return true;
  const source=doctorNameOptions(name);
  return source.some(words=>options.some(parts=>{
    if(parts.length>3||words.length>3||parts[2]&&words[2]&&parts[2]!==words[2])return false;
    return [[words[0],words[1]],[words[1],words[0]]].some(([a,b])=>
      (a===parts[0]&&oneEdit(b,parts[1]))||(b===parts[1]&&oneEdit(a,parts[0])));
  }));
}

// Never invent a discharge from a single admission date, and never pick
// the largest date merely because it is largest. Resolve duplicates by
// document class, then the full Disk timestamp or the date in the filename.
function currentPlanVersions(candidates){
  if(!candidates.length)return [];
  const priority=Math.max(...candidates.map(p=>p.rank));
  let top=candidates.filter(p=>p.rank===priority);
  // Compare creation times only when every candidate exposes one.
  for(const field of ['created','modified']){
    const times=top.map(p=>Date.parse(p[field]));
    if(times.every(Number.isFinite)){
      const newest=Math.max(...times);
      top=top.filter((_,index)=>times[index]===newest);
    }
  }
  if(top.length>1&&top.every(p=>p.nameDate)){
    const latest=top.map(p=>p.nameDate).sort().at(-1);
    top=top.filter(p=>p.nameDate===latest);
  }
  return top;
}
function planEegConsensus(plans,field="eegPlanned"){
  const values=plans.map(plan=>plan[field]);
  return values.length&&typeof values[0]==='boolean'&&values.every(value=>value===values[0])?values[0]:null;
}
export function choosePlanEeg(plans,episode,field="eegPlanned"){
  return planEegConsensus(currentPlanVersions(plans.filter(plan=>plan.admission===episode&&
    (!plan.discharge||validIsoDate(plan.discharge)&&plan.discharge>=episode))),field);
}
export function chooseReadOnlyPlan(plans){
  const dated=plans.filter(p=>validIsoDate(p.discharge)&&p.discharge>=p.admission);
  if(!dated.length)return {status:plans.length?'noDischarge':'noCurrentPlan',discharge:null};
  // Determine the current version before trusting a discharge. A newly
  // cleared final plan must not silently resurrect an old preliminary date.
  // Reversed ranges follow the separate confirmed month-repair path.
  const candidates=plans.filter(p=>!p.discharge||validIsoDate(p.discharge)&&p.discharge>=p.admission);
  const top=currentPlanVersions(candidates);
  const priority=top[0].rank;
  if(top.some(p=>!p.discharge))return {status:'conflict',discharge:null};
  const dates=new Set(top.map(p=>p.discharge));
  if(dates.size!==1)return {status:'conflict',discharge:null};
  return {status:'verified',discharge:[...dates][0],kind:priority===3?'final':priority===2?'ordinary':'preliminary'};
}

// A discrepancy is evidence for review, not a verified hospitalization.
// Require a literal name pair, unique among the active registry, plus a
// one-calendar-day difference and an explicit discharge.
export function nearAdmission(plan,patient,options,identities,matcher){
  if(!validIsoDate(plan.admission)||!validIsoDate(patient.episode)||!validIsoDate(plan.discharge)||
    plan.discharge<patient.episode||Math.abs(Date.parse(plan.admission)-Date.parse(patient.episode))!==86400000)return false;
  if(!matcher.matchesOptions(plan.patient,options,{literal:true}))return false;
  const owners=identities.filter(x=>matcher.matchesOptions(plan.patient,x.options));
  return owners.length===1&&owners[0].p.id===patient.id;
}
// A registry year typo can be corroborated by the actual treatment plan:
// exact day/month, registry discharge anchors the actual year, a plausible
// short stay, and a literal identity unique among all active patients. The
// verified plan date supersedes the stale registry. Keep its original key;
// explicit manual writes still require identity, current file and hash checks.
export function registryYearMismatch(plan,patient,options,identities,matcher,manualDate=null){
  const anchor=validIsoDate(manualDate)?manualDate:patient.registryDischarge;
  if(!validIsoDate(plan.admission)||!validIsoDate(patient.episode)||!validIsoDate(anchor)||
    plan.admission===patient.episode||plan.admission.slice(5)!==patient.episode.slice(5))return false;
  const registryCorrectedDays=(Date.parse(anchor)-Date.parse(plan.admission))/86400000;
  const registryOriginalDays=(Date.parse(anchor)-Date.parse(patient.episode))/86400000;
  const plannedDays=plan.discharge?(Date.parse(plan.discharge)-Date.parse(plan.admission))/86400000:null;
  if(registryCorrectedDays<0||registryCorrectedDays>90||registryOriginalDays>=0&&registryOriginalDays<=90||
    plannedDays!==null&&(!validIsoDate(plan.discharge)||plannedDays<0||plannedDays>90))return false;
  if(!matcher.matchesOptions(plan.patient,options,{literal:true}))return false;
  const owners=identities.filter(x=>matcher.matchesOptions(plan.patient,x.options));
  return owners.length===1&&owners[0].p.id===patient.id;
}
export function candidateRootPlan(name,options){
  const tokens=fullName(name).match(/\p{L}+(?:-\p{L}+)*/gu)||[];
  return options.some(parts=>parts.slice(0,2).some(word=>word.length>=4&&tokens.includes(word)));
}
// Walk only descendants of a matched patient folder. Partial traversals
// must never certify a date or enqueue a write from an incomplete file set.
export async function collectNestedPlans(folder,list,counts,stopped=()=>false,{samplePlans=null}={}){
  const queue=[{path:folder,depth:0}],seen=new Set([folder]),plans=[];
  let incomplete=false;
  for(let index=0;index<queue.length;index++){
    if(stopped())return {plans:[],incomplete:true};
    const {path,depth}=queue[index];
    let items;
    try{items=await list(path);}
    catch(error){increment(counts,'folderRead');increment(counts,diskFailureReason(error));incomplete=true;continue;}
    if(depth>0)increment(counts,'nestedFoldersRead');
    for(const item of items){
      if(!directDiskChild(path,item))continue;
      if(excludedPlanSegment(item.name)){
        if(isPlan(item)){
          increment(counts,'templatePlan');
          // Keep examples out of regular candidates and from all write targets.
          if(samplePlans&&samplePlans.length<9&&/образец|шаблон/iu.test(item.name))samplePlans.push(item);
        }
        continue;
      }
      if(item.type==='dir'){
        if(seen.has(item.path))continue;
        if(depth>=MAX_PLAN_SUBFOLDER_DEPTH||queue.length>=256){
          increment(counts,'nestedFolderLimit');incomplete=true;continue;
        }
        seen.add(item.path);queue.push({path:item.path,depth:depth+1});
      }else if(item.type==='file'&&/план/iu.test(item.name)&&!item.name.startsWith('~$')&&!isPlan(item)){
        increment(counts,'unsupportedFile');
      }else if(isPlan(item)){
        if(plans.length>=1000){
          increment(counts,'folderLimit');return {plans,incomplete:true};
        }
        plans.push(item);
        if(depth>0)increment(counts,'nestedPlansFound');
      }
    }
  }
  return {plans,incomplete};
}
export function createDoctorsDiskRead({env,listPatients,nameVariants,disk,sql,storage,now=Date.now}){
  const root=env.DOCTORS_DISK_ROOT;
  const policy=sql?smartWritePolicy(env,storage):null;
  const source=validDiskRoot(root)&&(disk||(env.DOCTORS_DISK_TOKEN?
    createDoctorsDisk(env.DOCTORS_DISK_TOKEN,fetch,{writeRoot:policy?.root||null,allowRootPlans:Boolean(policy)}):null));
  const writer=sql?createDoctorsSmartWrite({sql,policy,storage,source,root,backfill:env.DOCTORS_DISK_BACKFILL_LOCAL_ENABLED!=='0'}):null;
  const physicianWriter=sql?createDoctorsPhysicianWrite({sql,policy,storage,source,root}):null;
  const enabled=Boolean(source&&env.DOCTORS_GREENWOOD_SHEET_ID);
  const disabledReason=()=>!env.DOCTORS_DISK_TOKEN&&!disk?'diskTokenMissing':!validDiskRoot(root)?'diskRootMissing':!env.DOCTORS_GREENWOOD_SHEET_ID?'registryMissing':env.DOCTORS_DISK_SMART_WRITE_ENABLED!=='1'?'writeDisabled':env.DOCTORS_DISK_CONCURRENT_EDIT_ACK!=='1'?'writeNotApproved':!storage?.configured||typeof storage?.removeObject!=='function'?'writeStorageUnavailable':'writePolicyBlocked';
  const interval=Math.min(12*60*60*1000,Math.max(60000,Number(env.DOCTORS_DISK_INTERVAL_MS)||300000));
  const snapshot=enabled?createDoctorsDiskSnapshot({sql,env,now}):null;
  let results=new Map(),cache=new Map(),running=false,stopped=false,timer,lastComplete=null,currentRosterKey=null,failed=false,cycleError=null,issues={},counters={};
  const retryQueued=new Set();let activeRetries=new Set(),failureAt=null,followUp=false;
  const retry=id=>{
    if(!enabled||stopped)return false;
    retryQueued.add(id);
    if(!running){clearTimeout(timer);void cycle();}
    return true;
  };
  const retryState=id=>retryQueued.has(id)?'checking':null;
  const get=(id,episode,rosterKey)=>{
    if(rosterKey!==undefined&&rosterKey!==currentRosterKey)return null;
    const result=results.get(id);
    if(!result||result.episode!==episode)return null;
    if(failed||now()-result.checkedAt>interval*3)return null;
    return result;
  };
  function scanState(id,episode,rosterKey){
    if(failed)return cycleError||'diskReadFailed';
    if(running||retryQueued.has(id))return 'scanRunning';
    if(!lastComplete)return 'scanNotStarted';
    if(rosterKey!==undefined&&rosterKey!==currentRosterKey)return 'scanRosterChanged';
    const result=results.get(id);
    if(!result||result.episode!==episode)return 'scanPatientMissing';
    if(now()-result.checkedAt>interval*3)return 'scanExpired';
    return null;
  }
  async function validateSuggestion(id,episode,rosterKey,date){
    const plan=get(id,episode,rosterKey);
    if(!plan?.writeReady||plan.monthSuggestion?.date!==date||retryQueued.has(id)||activeRetries.has(id))return false;
    try{for(const t of plan.targets)if(diskVersion(await source.stat(t.path))!==t.version)return false;}
    catch{return false;}
    return get(id,episode,rosterKey)===plan;
  }
  async function cycle(){
    if(!enabled||stopped||running)return;
    running=true;
    clearTimeout(timer);
    activeRetries=new Set(retryQueued);retryQueued.clear();followUp=false;
    const scanStarted=now();
    const next=new Map(),nextCache=new Map(),counts={},stats={patients:0,matched:0,withDischarge:0};
    try{
      const patients=await listPatients({fresh:true});
      const rosterKey=doctorRosterKey(patients);
      const previous=await snapshot.read(rosterKey);
      const display=Object.create(null);
      const variants=await nameVariants?.list()||{items:[],revision:''};
      const matcher=createDoctorNameMatcher(variants.items);
      const identities=patients.map(p=>({p,options:patientNameOptions(p)}));
      const rootItems=await source.list(root);
      const folders=rootItems.filter(x=>x.type==='dir'&&directDiskChild(root,x)&&
        !excludedPlanSegment(x.name)&&!excluded(x.name));
      const rootPlans=rootItems.filter(x=>isPlan(x)&&directDiskChild(root,x)&&!excludedPlanSegment(x.name));
      const unsupportedRootPlans=rootItems.filter(x=>x.type==='file'&&/план/iu.test(x.name)&&!x.name.startsWith('~$')&&!isPlan(x)&&directDiskChild(root,x)&&!excludedPlanSegment(x.name));
      stats.patients=patients.length;
      stats.withCandidateDischarge=0;
      const folderCache=new Map();
      const listFolder=async path=>{
        if(!folderCache.has(path))folderCache.set(path,await source.list(path));
        return folderCache.get(path);
      };
      const scanOrder=[...identities].sort((a,b)=>Number(activeRetries.has(b.p.id))-Number(activeRetries.has(a.p.id)));
      for(const {p,options} of scanOrder){
        if(stopped)return;
        const patientCounts={};
        let result={status:'noCurrentPlan',discharge:null};
        let incomplete=false;
        const folderForFile=path=>{
          const prefix=root.endsWith('/')?root:root+'/';
          if(typeof path!=='string'||!path.startsWith(prefix))return '';
          const segments=path.slice(prefix.length).split('/');
          return segments.length>1?segments[0]:'';
        };
        const matchingOwners=(name,path,episode,requireAll=false)=>{
          const folder=folderForFile(path);
          const matches=identities.map(x=>({
            x,direct:matcher.matchesOptions(name,x.options),
            alias:folderSurnameOptions(folder,x.options).some(option=>matcher.matchesOptions(name,[option]))
          })).filter(m=>m.direct||m.alias);
          // Aliases and initials need a unique owner across the entire active roster.
          const all=requireAll||/\p{L}\s*\./u.test(name)||matches.some(m=>m.alias);
          return matches.filter(m=>all||m.x.p.episode===episode).map(m=>m.x);
        };
        const owns=(name,path)=>{
          const owners=matchingOwners(name,path,p.episode);
          return owners.length===1&&owners[0].p.id===p.id;
        };
        let autoRepair=null,surnameRepair=null,manualDatePromise;
        const manualDate=()=>manualDatePromise??=(writer?.manualDate(p)||Promise.resolve(null));
        const candidates=options.length&&p.episode?folders.filter(f=>candidateFolder(f.name,options,matcher)):[];
        const rootCandidates=rootPlans.filter(f=>candidateRootPlan(f.name,options));
        const unsupported=unsupportedRootPlans.filter(f=>candidateRootPlan(f.name,options));
        if(unsupported.length)patientCounts.unsupportedFile=unsupported.length;
        if(!options.length||!p.episode)result.status=!options.length?'nameUnrecognized':'missingAdmission';
        else if(!candidates.length&&!rootCandidates.length)result.status=unsupported.length?'unsupportedFile':'noFolder';
        else if(candidates.length>12)result.status='ambiguousFolder';
        else{
          stats.matched++;
          let plans=[];const near=[],monthMismatch=[],yearMismatch=[],periodTypos=[],samplePlans=[],surnamePlans=[];
          let unverified=0,strongUnverified=0,currentFolderParseReason=null;
          const unreadableRanks=[];
          const exactOwner=(name,path)=>{
            if(!matcher.matchesOptions(name,options,{literal:true}))return false;
            const owners=matchingOwners(name,path,p.episode,true);
            return owners.length===1&&owners[0].p.id===p.id;
          };
          const reportMismatch=(owners,matchedFolder)=>{
            increment(patientCounts,owners.length>1?'ambiguousIdentity':matchedFolder?'patientMismatch':'unmatchedCandidate');
          };
          for(const folder of [...candidates,...(rootCandidates.length?[{path:root,root:true}]:[])]){
            const matchedFolder=!folder.root&&matcher.matchesOptions(folder.name,options);
            let items;
            try{
              if(folder.root)items=rootCandidates;
              else{
                const folderCounts={};
                const found=await collectNestedPlans(folder.path,listFolder,folderCounts,()=>stopped,{samplePlans:matchedFolder?samplePlans:null});
                for(const [key,value] of Object.entries(folderCounts)){
                  if(key==='templatePlan'&&!matchedFolder)continue;
                  patientCounts[key]=(patientCounts[key]||0)+value;
                }
                items=found.plans;
                incomplete||=found.incomplete;
              }
            }catch{increment(patientCounts,'folderRead');incomplete=true;continue;}
            if(items.length>1000){increment(patientCounts,'folderLimit');incomplete=true;continue;}
            for(const file of items){
              if(stopped)return;
              const version=diskVersion(file);
              if(!version){increment(patientCounts,'missingHash');incomplete=true;continue;}
              let scannedBytes;
              let parsed=nextCache.get(file.path)||cache.get(file.path);
              if(parsed?.version!==version){
                try{
                  const bytes=scannedBytes=await source.download(file.path);
                  if(diskVersion(await source.stat(file.path))!==version||!verifyDiskBytes(bytes,version))throw Error('hash');
                  try{parsed={version,dates:readPlanClinicalSummary(bytes,{allowReversed:true}),physician:readPlanPhysician(bytes)};}
                  catch(error){parsed={version,invalid:true,reason:parseReasons.includes(error?.planCode)?error.planCode:'invalidPlan'};}
                }catch(error){increment(patientCounts,'fileRead');increment(patientCounts,diskFailureReason(error));incomplete=true;continue;}
              }
              nextCache.set(file.path,parsed);
              const suspect=parsed.invalid?parsed.reason==='unsupportedDateFormat':
                Math.abs(Date.parse(parsed.dates.discharge)-Date.parse(parsed.dates.admission))>=365*86400000;
              if(matchedFolder&&validIsoDate(p.registryDischarge)&&suspect){
                try{
                  const bytes=scannedBytes||await source.download(file.path);
                  if(!verifyDiskBytes(bytes,version))throw Error('hash');
                  const repair=repairPlanPeriod(bytes,p.episode,p.registryDischarge);
                  if(repair&&exactOwner(repair.patient,file.path)){
                    periodTypos.push({path:file.path,version});
                    continue;
                  }
                }catch(error){increment(patientCounts,'fileRead');increment(patientCounts,diskFailureReason(error));incomplete=true;continue;}
              }
              const folderMonth=hospitalizationFolderMonth(file.path);
              const inCurrentFolder=folderMonth===p.episode?.slice(0,7);
              if(parsed.invalid){if(matchedFolder){strongUnverified++;unreadableRanks.push(rank(file.name));}increment(patientCounts,'invalidPlan');if(parsed.reason!=='invalidPlan')increment(patientCounts,parsed.reason);if(inCurrentFolder)currentFolderParseReason=parsed.reason;unverified++;continue;}
              const d=parsed.dates;
              const plan={...d,path:file.path,version,physician:parsed.physician,rank:rank(file.name),created:file.created,
                modified:file.modified,nameDate:fileDate(file.name)};
              if(d.admission!==p.episode){
                // A dated hospitalization folder corroborates the plan's admission month.
                // A unique internal identity and a unique episode are still required.
                if(inCurrentFolder&&d.admission.slice(0,7)===folderMonth){
                  const owners=matchingOwners(d.patient,file.path,p.episode,true);
                  if(owners.length===1&&owners[0].p.id===p.id)monthMismatch.push(plan);
                  else{reportMismatch(owners,matchedFolder);unverified++;}
                }else if(d.admission.slice(5)===p.episode.slice(5)&&registryYearMismatch(d,p,options,identities,matcher,await manualDate())){
                  yearMismatch.push(plan);increment(patientCounts,'registryYearMismatch');
                }else if(nearAdmission(d,p,options,identities,matcher)){
                  near.push(plan);increment(patientCounts,'admissionOffOneDay');
                }else if(inCurrentFolder){
                  const owners=matchingOwners(d.patient,file.path,p.episode);
                  if(owners.length===1&&owners[0].p.id===p.id){increment(patientCounts,'currentFolderAdmissionMismatch');}
                  else{reportMismatch(owners,matchedFolder);unverified++;}
                }else if(matcher.matchesOptions(d.patient,options))increment(patientCounts,'otherEpisode');
                else reportMismatch([],matchedFolder);
                continue;
              }
              const owners=matchingOwners(d.patient,file.path,d.admission);
              if(owners.length!==1||owners[0].p.id!==p.id){
                // Corroborate a one-letter discrepancy for reading only. A
                // spelling hypothesis must never authorize a file update.
                const days=(Date.parse(d.discharge)-Date.parse(d.admission))/86400000;
                if(!owners.length&&!folder.root&&d.discharge===p.registryDischarge&&days>=0&&days<=90){
                  const references=corroboratedSurnameTypo({
                    documentName:d.patient,patient:p,patients,folder,file,companions:folderCache.get(folder.path)||[]
                  });
                  if(references){surnamePlans.push({...plan,references});continue;}
                }
                reportMismatch(owners,matchedFolder);
                if(!owners.length&&matchedFolder){
                  const hint=planIdentityHint(d.patient,options);
                  if(hint)increment(patientCounts,hint);
                }
                unverified++;continue;
              }
              if(validIsoDate(d.discharge)&&d.discharge<d.admission)increment(patientCounts,'reversedDischarge');
              plans.push(plan);
            }
          }
          // Keep the registry episode as the stable key for saved manual dates.
          // Adopt the actual plan admission when the dated current folder identifies
          // exactly one stay and no exact-stay document contradicts it.
          let planAdmission=p.episode;
          const datedAdmissions=new Set(monthMismatch.map(t=>t.admission));
          const yearAdmissions=new Set(yearMismatch.map(t=>t.admission));
          // The stale registry year can also match a genuine archived stay.
          // Only discard that exact-old-year group when its entire period is
          // explicitly complete before the independently anchored current stay.
          if(yearAdmissions.size===1&&plans.length&&plans.every(t=>validIsoDate(t.discharge)&&t.discharge>=t.admission&&t.discharge<[...yearAdmissions][0])){
            increment(patientCounts,'historicalRegistryYear');
            plans=[];
          }
          const episodeConflict=datedAdmissions.size>1||plans.length>0&&datedAdmissions.size>0||
            yearAdmissions.size>1||yearMismatch.length>0&&(plans.length>0||datedAdmissions.size>0||near.length>0);
          if(!plans.length&&datedAdmissions.size===1){
            planAdmission=[...datedAdmissions][0];plans=[...monthMismatch];
            // An undated/root near-match is not a second episode when it has the same admission.
            for(let i=near.length-1;i>=0;i--)if(near[i].admission===planAdmission){plans.push(near[i]);near.splice(i,1);}
            monthMismatch.length=0;delete patientCounts.admissionOffOneDay;
          }
          if(periodTypos.length===1&&!yearMismatch.length&&!incomplete&&!unverified&&!near.length&&!datedAdmissions.size&&
            !patientCounts.currentFolderAdmissionMismatch&&!patientCounts.ambiguousIdentity&&!patientCounts.patientMismatch&&
            plans.length&&plans.every(t=>t.admission===p.episode&&t.discharge===p.registryDischarge)&&
            !patientCounts.otherEpisode){
            const evidence=plans.find(t=>matcher.matchesOptions(t.patient,options,{literal:true})&&
              matchingOwners(t.patient,t.path,p.episode,true).length===1);
            if(evidence)autoRepair={target:periodTypos[0],evidence,owns:exactOwner};
          }
          let confirmedSample=false,sampleReview=null;
          const eligibleSampleEeg=[];
          let sampleEegConflict=false;
          if(!plans.length&&!yearMismatch.length&&!periodTypos.length&&!near.length&&!datedAdmissions.size&&!incomplete&&
            !patientCounts.patientMismatch&&!patientCounts.ambiguousIdentity&&!strongUnverified&&
            samplePlans.length>0&&samplePlans.length<=8&&validIsoDate(p.registryDischarge)&&p.registryDischarge>=p.episode){
            let agreeing=0,conflict=false;
            const reviews=new Set();
            for(const file of samplePlans){
              try{
                const version=diskVersion(file);
                if(!version){conflict=true;sampleEegConflict=true;reviews.add('sampleUnreadable');break;}
                const bytes=await source.download(file.path);
                if(!verifyDiskBytes(bytes,version)||diskVersion(await source.stat(file.path))!==version){conflict=true;sampleEegConflict=true;reviews.add('sampleUnreadable');break;}
                const row=readPlanClinicalSummary(bytes);
                if(!exactOwner(row.patient,file.path)){reviews.add('sampleIdentityUnverified');continue;}
                if(row.admission===p.episode&&(!row.discharge||row.discharge===p.registryDischarge)){
                  eligibleSampleEeg.push(row);
                  if(row.discharge)agreeing++;
                  else{reviews.add('sampleDischargeMissing');conflict=true;}
                }
                else{
                  reviews.add(row.admission===p.episode&&!row.discharge?'sampleDischargeMissing':'samplePeriodDiffers');
                  if(row.admission===p.episode){conflict=true;sampleEegConflict=true;}
                }
              }catch{conflict=true;sampleEegConflict=true;reviews.add('sampleUnreadable');}
            }
            confirmedSample=agreeing>0&&!conflict;
            if(!confirmedSample&&reviews.size===1)[sampleReview]=reviews;
          }
          const confirmedSurname=surnamePlans.length===1&&!plans.length&&!yearMismatch.length&&!periodTypos.length&&!near.length&&
            !datedAdmissions.size&&!incomplete&&!strongUnverified&&!patientCounts.patientMismatch&&!patientCounts.ambiguousIdentity;
          if(confirmedSurname){
            const surname=/^\p{L}+(?:-\p{L}+)*/u.exec(p.childName.trim())?.[0];
            if(surname)surnameRepair={...surnamePlans[0],surname};
          }
          result=confirmedSurname?{status:'verified',discharge:p.registryDischarge,kind:'surnameCorroborated'}:
            confirmedSample?{status:'verified',discharge:p.registryDischarge,kind:'sample'}:chooseReadOnlyPlan(plans);
          const yearFinal=yearMismatch.some(t=>t.rank===3);
          const yearUnreadable=strongUnverified&&(!yearFinal||unreadableRanks.some(r=>r>=3));
          const yearCorroborated=!incomplete&&!episodeConflict&&!yearUnreadable&&!periodTypos.length&&
            !plans.length&&!near.length&&!monthMismatch.length&&!surnamePlans.length&&yearAdmissions.size===1&&
            !patientCounts.patientMismatch&&!patientCounts.ambiguousIdentity;
          if(yearCorroborated){
            planAdmission=[...yearAdmissions][0];
            plans=[...yearMismatch];
            result=chooseReadOnlyPlan(plans);
          }
          if(episodeConflict)result={status:'conflict',discharge:null};
          if(incomplete)result={status:'incomplete',discharge:null};
          // Never override a verified exact-stay date or an exact-stay conflict.
          // Near-stay dates are usable for display only.
          if(!result.discharge&&!incomplete&&result.status!=='conflict'&&near.length){
            const selected=chooseReadOnlyPlan(near);
            result=selected.discharge?{status:'admissionMismatch',discharge:null,candidateDischarge:selected.discharge,kind:selected.kind}:selected;
          }
          if(!result.discharge&&!result.candidateDischarge&&unverified&&!incomplete&&result.status!=='conflict')result.status='unverified';
          const reversed=plans.filter(t=>validIsoDate(t.discharge)&&t.discharge<planAdmission);
          const suggested=new Set(reversed.map(t=>suggestDischargeMonth(planAdmission,t.discharge)));
          const expected=suggested.size===1?[...suggested][0]:null;
          const monthSuggestion=expected&&!incomplete&&!near.length&&!monthMismatch.length&&!unverified&&result.status!=='conflict'&&plans.every(t=>!t.discharge||t.discharge<planAdmission||t.discharge===expected)?{original:reversed[0].discharge,date:expected}:null;
          if(periodTypos.length)increment(patientCounts,'periodTypo');
          // An unreadable older/lower-priority document cannot supersede an
          // independently verified final plan for the current stay. A same
          // or higher-priority unreadable document still prevents a decision.
          const verifiedFinal=(yearCorroborated?yearMismatch:plans).some(t=>t.rank===3&&t.admission===planAdmission&&(!t.discharge||t.discharge>=planAdmission));
          const clinicalUnreadable=strongUnverified&&(!verifiedFinal||unreadableRanks.some(r=>r>=3));
          // Dates can disagree while service totals independently agree.
          // Keep the discharge conflict, but require the same verified stay
          // and consensus among the current versions for each service.
          // The existing nearAdmission gate requires a unique literal
          // identity and a one-day difference. Matching the registry's
          // explicit discharge independently corroborates that stay for
          // service display only. Do not adopt a date or create write targets.
          const nearAdmissions=new Set(near.map(t=>t.admission));
          const corroboratedNear=!plans.length&&near.length>0&&nearAdmissions.size===1&&
            !unverified&&!strongUnverified&&!monthMismatch.length&&!sampleEegConflict&&
            validIsoDate(p.registryDischarge)&&near.every(t=>t.discharge===p.registryDischarge);
          const planned=field=>incomplete||clinicalUnreadable||periodTypos.length||episodeConflict?null:
            confirmedSurname?planEegConsensus(surnamePlans,field):
            eligibleSampleEeg.length&&!sampleEegConflict?planEegConsensus(eligibleSampleEeg,field):
            yearCorroborated?choosePlanEeg(yearMismatch,planAdmission,field):
            corroboratedNear?choosePlanEeg(near,[...nearAdmissions][0],field):choosePlanEeg(plans,planAdmission,field);
          const dischargePlaceholder=plans.some(t=>t.dischargePlaceholder);
          const eegPlanned=planned('eegPlanned'),neuroPlanned=planned('neuroPlanned'),roundPlanned=planned('roundPlanned');
          result={...result,eegPlanned,neuroPlanned,roundPlanned,dischargePlaceholder,sampleReview,episodeForCheck:planAdmission,planAdmission,monthSuggestion,targets:plans.map(({path,version,discharge,admission})=>({path,version,discharge,...(admission!==p.episode?{admission}:{})})).sort((a,b)=>a.path.localeCompare(b.path)),
            physicianTargets:plans.map(({path,version,admission,physician})=>({path,version,admission,doctor:physician?.doctor??null})).sort((a,b)=>a.path.localeCompare(b.path)),
            writeReady:!incomplete&&(!yearMismatch.length||yearCorroborated)&&!near.length&&!episodeConflict&&!periodTypos.length&&!confirmedSample&&!confirmedSurname&&!(result.status==='conflict'&&clinicalUnreadable),unverified,currentFolderParseReason,
            ...(monthMismatch.length&&!plans.length?{foundAdmission:monthMismatch.sort((a,b)=>(Date.parse(b.created)||0)-(Date.parse(a.created)||0)||(Date.parse(b.modified)||0)-(Date.parse(a.modified)||0))[0].admission}:{}),
            ...(near.length&&!plans.length?{foundAdmission:near[0].admission}:{}),
            ...(yearCorroborated?{foundAdmission:planAdmission}:{})};
        }
        result.reason=periodTyposReason(result,patientCounts,autoRepair&&writer?.enabled);
        for(const [key,value] of Object.entries(patientCounts))counts[key]=(counts[key]||0)+value;
        if(writer?.enabled){
          try{
            const stillCurrent=async()=>{
              if(stopped)return false;
              const fresh=await listPatients({fresh:true});
              const freshVariants=await nameVariants?.list()||{revision:''};
              return doctorRosterKey(fresh)===rosterKey&&freshVariants.revision===variants.revision&&
                fresh.find(candidate=>candidate.id===p.id)?.registryDischarge===p.registryDischarge;
            };
            let repaired=null;
            if(autoRepair){
              repaired=await writer.repairPeriod(p,autoRepair.target,autoRepair.evidence,autoRepair.owns,stillCurrent);
              if(repaired==='periodRepaired')followUp=true;
              if(!repaired)result.reason='periodNeedsReview';
            }

            if(surnameRepair&&!autoRepair&&!p.registryName){
              repaired=await writer.repairSurname(p,surnameRepair,stillCurrent);
              if(repaired==='surnameRepaired')followUp=true;
            }
            const status=repaired||await writer.run(p,result,owns,stillCurrent);
            if(status){increment(counts,'write'+status[0].toUpperCase()+status.slice(1));result.writeResult=status;if(['queuedAgain','backfillQueued','rebased','busy','registryChanged','fileChanged'].includes(status))followUp=true;if(status==='synced'&&result.writeReady&&['reversedDischarge','dischargePlaceholder','planConflict'].includes(result.reason)){result.monthSuggestion=null;result.reason=null;}}
            if(!repaired){try{
              const physicianStatus=await physicianWriter?.run(p,result,owns,stillCurrent);
              if(['queuedAgain','busy','registryChanged','fileChanged'].includes(physicianStatus))followUp=true;
            }catch{increment(counts,'physicianWriteFailed');}}
          }catch(error){increment(counts,'writeFailed');result.writeError=diskFailureReason(error);}
        }
        increment(counts,result.status);
        if(result.discharge)stats.withDischarge++;
        if(result.candidateDischarge)stats.withCandidateDischarge++;
        const checkedAt=now();
        next.set(p.id,{...result,episode:p.episode,checkedAt});
        if(incomplete){
          if(Object.hasOwn(previous,p.id))display[p.id]={...previous[p.id],eegPlanned:null,neuroPlanned:null};
        }else if(typeof result.eegPlanned==='boolean'||typeof result.neuroPlanned==='boolean'||result.discharge||result.candidateDischarge||result.writeReady&&result.targets?.length&&validIsoDate(result.planAdmission)){
          const {status,discharge,candidateDischarge,kind,planAdmission,eegPlanned,neuroPlanned}=result;
          display[p.id]={status,discharge,candidateDischarge,kind,planAdmission,eegPlanned,neuroPlanned,checkedAt};
        }
        // Persist only non-path diagnostic evidence, including a failed/no-plan scan.
        // Presentation fallback never becomes a source of write authorization.
        const scan={checkedAt,reason:result.reason,writeResult:result.writeResult,writeError:result.writeError,targetCount:result.targets?.length||0,foundAdmission:result.foundAdmission,planAdmission:result.targets?.length&&result.writeReady?result.planAdmission:null,planDates:[...new Set((result.targets||[]).map(t=>t.discharge).filter(validIsoDate))].sort()};
        display[p.id]={...(display[p.id]||{}),patientKey:doctorPatientKey(p),scan};
      }
      try{await writer?.cleanup();}catch{increment(counts,'cleanupFailed');}
      try{await physicianWriter?.cleanup();}catch{increment(counts,'physicianCleanupFailed');}
      try{await snapshot.publish(rosterKey,scanStarted,display);}catch{increment(counts,'snapshotFailed');}
      results=next;currentRosterKey=rosterKey;cache=nextCache;issues=counts;counters=stats;lastComplete=new Date(now()).toISOString();failed=false;cycleError=null;failureAt=null;
    }catch(error){failed=true;cycleError=diskFailureReason(error);issues={cycleFailed:1};failureAt=new Date(now()).toISOString();}
    finally{running=false;activeRetries.clear();if(!stopped){timer=setTimeout(cycle,retryQueued.size?0:followUp?Math.min(interval,30000):interval);timer.unref?.();}}
  }
  const syncState=id=>retryState(id)||(activeRetries.has(id)?'checking':null);
  async function savePhysician(id,value){
    if(!physicianWriter)return {ok:false,status:503,message:'Сохранение врача временно недоступно.'};
    const patient=(await listPatients({fresh:true})).find(p=>p.id===id);
    const saved=await physicianWriter.save(patient,value,patient?get(id,patient.episode):null);
    if(saved.ok)retry(id);
    return saved;
  }
  return {get,retry,syncState,scanState,validateSuggestion,disabledReason,savePhysician,readPhysician:patient=>physicianWriter?.read(patient),failure:()=>failed?{reason:cycleError,checkedAt:failureAt}:null,readDisplay:patients=>snapshot?.forRoster(patients),writer,start:cycle,stop(){stopped=true;clearTimeout(timer);},diagnostics:()=>({enabled,writeEnabled:Boolean(writer?.enabled),backfillEnabled:Boolean(writer?.backfillEnabled),running,lastComplete,failed,counters,issues})};
}
