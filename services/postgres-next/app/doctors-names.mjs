import {fullName} from './doctors-roster.mjs';

// Never use edit-distance surname guesses or first-name-only matching.
const WORD=/^\p{L}{2,}(?:-\p{L}{2,})*$/u;
function normalizeDoctorName(value){
  return fullName(value).replace(/[\u200B\uFEFF]/gu,'')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2212]/gu,'-')
    .replace(/(?<=\p{L})\s*-\s*(?=\p{L})/gu,'-')
    .replace(/(?:\s*[,;]\s*|\s+|\s*\(\s*)\d{1,2}\s*(?:год(?:а)?|лет|л\.?)?\s*\)?$/u,'')
    .replace(/(?:\s*[,;]\s*|\s+|\s*\(\s*)\d{1,2}[./-]\d{1,2}[./-]\d{4}\s*\)?$/u,'')
    .replace(/\s+(?:январь|февраль|март|апрель|май|июнь|июль|август|сентябрь|октябрь|ноябрь|декабрь)(?:\s+\d{4})?$/u,'')
    .replace(/[,;]+/gu,' ').trim().replace(/\s+/gu,' ');
}
export function doctorNameParts(value){
  const words=normalizeDoctorName(value).split(' ');
  return (words.length>=2&&words.length<=4)&&words.every(word=>WORD.test(word))?words:null;
}

// A surname explicitly written in parentheses is a second literal surname.
export function doctorNameOptions(value){
  const cleaned=normalizeDoctorName(value);
  const alternate=/^(\S+)\s*\(\s*([^\s()]+)\s*\)\s+(\S+)(?: (\S+))?$/u.exec(cleaned);
  if(alternate){
    const [,surname,second,given,patronymic]=alternate;
    const rest=patronymic?[given,patronymic]:[given];
    if([surname,second,...rest].every(word=>WORD.test(word)))return [[surname,...rest],[second,...rest]];
  }
  const parts=doctorNameParts(cleaned);
  return parts?[parts]:[];
}

// A pair of surnames explicitly written in the patient folder can bridge the
// registry surname to the internal document name, but only within this folder.
// Never learn a global alias or infer a surname from edit distance.
export function folderSurnameOptions(folder,options){
  const pair=/^(\p{L}{2,}(?:-\p{L}{2,})*)\s*\(\s*(\p{L}{2,}(?:-\p{L}{2,})*)\s*\)(?:\s+.*)?$/u.exec(normalizeDoctorName(folder));
  if(!pair||pair[1]===pair[2])return [];
  const [,a,b]=pair,out=[];
  for(const parts of options){
    if(parts.length<2||parts.length>3)continue;
    for(const i of [0,1]){
      if(parts[i]!==a&&parts[i]!==b)continue;
      const next=[...parts];next[i]=parts[i]===a?b:a;
      // Preserve the other name and patronymic; only the explicit surname changes.
      out.push(next);
    }
  }
  return out;
}

// Existing Medsi name groups are the authoritative alias dictionary. Do not
// transitively merge overlapping groups; an ambiguous alias stays literal.
export function createDoctorNameMatcher(items=[]){
  const groups=new Map();
  for(const item of items){
    const key=fullName(item.baseKey||item.preferredName);
    if(!WORD.test(key))continue;
    for(const word of [item.preferredName,...(Array.isArray(item.variants)?item.variants:[]),key]){
      const value=fullName(word);
      if(!WORD.test(value))continue;
      if(!groups.has(value))groups.set(value,new Set());
      groups.get(value).add(key);
    }
  }
  // Common short form, only when the configured dictionary does not contradict it.
  const builtin=(a,b)=>{
    if(!((a==='вика'&&b==='виктория')||(a==='виктория'&&b==='вика')))return false;
    return [a,b].every(word=>!groups.has(word)||(groups.get(word).size===1&&['вика','виктория'].includes([...groups.get(word)][0])));
  };
  const equivalent=(a,b)=>a===b || builtin(a,b) ||
    (groups.get(a)?.size===1 && groups.get(b)?.size===1 &&
      [...groups.get(a)][0]===[...groups.get(b)][0]);
  function matches(value,parts){
    const words=doctorNameParts(value);
    if(!parts||!words)return false;
    if(parts.length===4||words.length===4)return parts.join(' ')===words.join(' ');
    if(parts[2]&&words[2]&&parts[2]!==words[2])return false;
    // Require one literal matching surname, and allow the given-name alias.
    return [[words[0],words[1]],[words[1],words[0]]].some(([a,b])=>
      (a===parts[0]&&equivalent(b,parts[1])) ||
      (b===parts[1]&&equivalent(a,parts[0])));
  }
  function matchesOptions(value,options,{literal=false}={}){
    if(!options.length)return false;
    // Initials in the document are independent evidence, not a surname-only match.
    // The scanner additionally requires unique ownership and a current episode.
    const initials=/^(\p{L}{2,}(?:-\p{L}{2,})*)(?:\s*\(\s*(\p{L}{2,}(?:-\p{L}{2,})*)\s*\))?\s+(\p{L})\s*\.\s*(?:(\p{L})\s*\.)?$/u.exec(normalizeDoctorName(value));
    if(initials&&!literal){
      const [,surname,alternate,given,patronymic]=initials;
      return options.some(parts=>parts.length>=2&&parts.length<=3&&
        [[parts[0],parts[1]],[parts[1],parts[0]]].some(([last,first])=>
          (last===surname||last===alternate)&&first.startsWith(given)&&
          (!patronymic||!parts[2]||parts[2].startsWith(patronymic))));
    }
    const source=doctorNameOptions(value);
    if(!source.length)return false;
    if(!literal&&source.length===1&&options.length===1)return matches(value,options[0]);
    return source.some(words=>options.some(parts=>{
      if(words.length>3||parts.length>3||parts[2]&&words[2]&&parts[2]!==words[2])return false;
      if(words[0]===parts[0]&&words[1]===parts[1])return true;
      return (source.length===1||options.length===1)&&words[0]===parts[1]&&words[1]===parts[0];
    }));
  }
  return {matches,matchesOptions};
}

export function resolveDoctorFolder(patient,patients,folders,matcher){
  const parts=doctorNameParts(patient.childName);
  if(!parts)return {folder:null,ambiguous:false};
  const candidates=folders.filter(folder=>matcher.matches(folder.name,parts));
  const duplicate=patients.some(other=>other.id!==patient.id && matcher.matches(other.childName,parts));
  const shared=candidates.some(folder=>patients.some(other=>other.id!==patient.id &&
    matcher.matches(folder.name,doctorNameParts(other.childName))));
  const ambiguous=duplicate||shared||candidates.length>1;
  return {folder:!ambiguous&&candidates.length===1?candidates[0]:null,ambiguous};
}

// Staff-confirmed spelling is local to this episode, not a global surname alias.
export function patientNameOptions(patient){
  return [...new Map([patient.childName,patient.registryName].flatMap(doctorNameOptions).map(parts=>[parts.join(' '),parts])).values()];
}
