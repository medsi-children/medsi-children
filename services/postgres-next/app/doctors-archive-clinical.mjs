import {consultationService,matchConsultations} from './psychology-consultations.mjs';
import {patientNameOptions,createDoctorNameMatcher} from './doctors-names.mjs';
import {validIsoDate} from './doctors-xlsx.mjs';

// Archived spreadsheet snapshots already passed the patient's name, course,
// file hash and worksheet validation. Do not treat price or a template
// quantity by itself as a completed clinical service.
const norm=v=>String(v??'').normalize('NFC').replace(/\s+/gu,' ').trim().toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s*[:：]\s*$/u,'');
const number=v=>{
  const clean=norm(v).replace(/[\s\u00a0\u202f]/gu,'').replace(',','.');
  if(!/^\d+(?:\.\d+)?$/u.test(clean))return null;
  const n=Number(clean);return Number.isFinite(n)&&n<=1000000000?n:null;
};
const count=v=>{const n=number(v);return Number.isSafeInteger(n)&&n<=999?n:null;};
const labelHeader=/^(?:программы и услуги|наименование услуг|наименование программы и услуги)$/u;
const quantityHeader=/^(?:количество(?: услуг| занятий| сеансов| консультаций)?|кол-?во|к-во)$/u;
const actualHeader=/^(?:сделано|выполнено|оказано|факт|фактически|фактическое количество|количество фактически оказанных услуг|количество выполненных услуг)$/u;
const amountHeader=/^итого(?:\s*\(руб\.?\))?$/u;
const eeg=/^(?:\d+\s*[.)]\s*)?(?:электроэнцефалография(?:\s*\(ээг\))?|ээг)\s*[.]?$/u;
const neuro=/^(?:\d+\s*[.)]\s*)?(?:(?:первичная |повторная )?консультация (?:врача[- ]?)?невролога|(?:первичный |повторный )?осмотр (?:врача[- ]?)?невролога)\s*[.]?$/u;
const round=/^(?:\d+\s*[.)]\s*)?(?:(?:клинический\s+)?обход\s+(?:профессора|проф\.?)|еженедельный\s+контроль\s+терапии\s+профессором(?:(?:\s+|\s*[:–—-]\s*)макушкин(?:ым)?\s+е\s*\.?\s*в\s*\.?)?)\s*[.]?$/u;
const psych=/^(?:психолог\p{L}*|психотерап\p{L}*|(?:индивидуальн\p{L}*|группов\p{L}*|семейн\p{L}*)\s+(?:психолог\p{L}*|психотерап\p{L}*|консультаци\p{L}*|заняти\p{L}*)|(?:консультаци\p{L}*|заняти\p{L}*|прием|осмотр)\s+(?:медицинского\s+|клинического\s+)?психолога|(?:арт[ -]?терапи\p{L}*|гипнотерапи\p{L}*|кпт(?:[ -](?:ик|сс))?|ик|пик|пс|сопр|птс|оср|пхи|рппи|ппи|пато|векслер|panss|пансс?))(?=$|[\s(.,-])/u;
function service(value){
  const n=norm(value).replace(/^\d+\s*[.)]\s*/u,'');
  if(eeg.test(n))return {key:'eeg'};
  if(neuro.test(n))return {key:'neuro'};
  if(round.test(n))return {key:'round'};
  if(!psych.test(n))return null;
  const parsed=consultationService(n);
  return parsed?{key:'psych:'+parsed.key,label:parsed.label==='Дополнительное занятие'?String(value).trim():parsed.label}:null;
}
function expandTable(rows){
  const grid=[],occupied=new Map();
  for(let r=0;r<rows.length;r++){
    const line=[];line.widths={};let column=0;
    for(const cell of rows[r]||[]){
      while(occupied.has(r+':'+column)){line[column]='';column++;}
      const width=Number.isInteger(cell.colSpan)&&cell.colSpan>0&&cell.colSpan<=128?cell.colSpan:1;
      const height=Number.isInteger(cell.rowSpan)&&cell.rowSpan>0&&cell.rowSpan<=1500?cell.rowSpan:1;
      line[column]=cell.text;line.widths[column]=width;
      for(let y=r;y<Math.min(rows.length,r+height);y++)for(let x=column;x<column+width;x++){
        if(y!==r||x!==column)occupied.set(y+':'+x,true);
      }
      for(let x=1;x<width;x++)line[column+x]='';
      column+=width;
    }
    grid.push(line);
  }
  return grid;
}
function header(row){
  const find=re=>row.flatMap((v,i)=>re.test(norm(v))?[i]:[]);
  const names=find(labelHeader),qty=find(quantityHeader),actual=find(actualHeader),totals=find(amountHeader);
  if(names.length!==1||totals.length!==1)return null;
  const [label]=names,[amount]=totals;
  if(amount<=label)return null;
  const quantity=qty.length===1&&qty[0]>label?qty[0]:undefined;
  const done=actual.length===1&&actual[0]>label?actual[0]:undefined;
  return {label,amount,quantity,done,amountWidth:row.widths?.[amount]||1,quantityWidth:row.widths?.[quantity]||1,doneWidth:row.widths?.[done]||1};
}
const identityHeader=/^(?:ф\.?\s*и\.?\s*о\.?\s*(?:пациента|ребенка)?|фамилия,?\s*имя,?\s*отчество(?: пациента)?)(?:\s*[,;]\s*возраст)?$/u;
const dateHeader=/^(?:период пребывания в стационаре|сроки госпитализации|дата\s*,\s*время|дата и время|дата\s*\/\s*время|дата и время госпитализации|период госпитализации|срок госпитализации|даты госпитализации|дата поступления(?: в стационар)?|дата госпитализации)$/u;
function verifiedAlternateSheet(block,card){
  if(!card||!validIsoDate(card.admission))return false;
  const rows=expandTable(block.rows),matcher=createDoctorNameMatcher([]);
  const adjacent=re=>rows.flatMap(row=>row.flatMap((v,i)=>re.test(norm(v))?[row.slice(i+1).find(x=>norm(x))]:[]));
  const names=adjacent(identityHeader),dates=adjacent(dateHeader);
  const local=card.admission.split('-').reverse().join('.');
  return names.length===1&&matcher.matchesOptions(names[0],patientNameOptions(card))&&dates.length===1&&
     (String(dates[0]||'').includes(card.admission)||String(dates[0]||'').includes(local));
}
export function archivePlanObservations(document,card){
  if(!['plan','final'].includes(document?.type)||!Array.isArray(document.blocks))return null;
  const observed=new Map();
  const visible=document.blocks.filter(b=>b.kind==='table'&&Array.isArray(b.rows));
  const canonical=visible.filter(b=>norm(b.title)==='детский стационар');
  const selected=canonical.length?canonical:visible.filter(b=>verifiedAlternateSheet(b,card));
  // The workbook viewer includes all visible sheets, but ownership was
  // validated on exactly one clinical worksheet. Do not mix other sheets.
  if(selected.length!==1)return null;
  let tables=0,mentions={eeg:false,neuro:false,round:false};
  for(const block of selected){
    const rows=expandTable(block.rows);
    for(const row of rows)for(const value of row){const n=norm(value);if(/ээг|электроэнцефалограф/u.test(n))mentions.eeg=true;if(/невролог/u.test(n))mentions.neuro=true;if(/профессор|обход\s+проф|контроль\s+терапии/u.test(n))mentions.round=true;}
    let columns=null;
    for(const row of rows){
      const h=header(row);
      if(h){columns=h;tables++;continue;}
      if(!columns)continue;
      const s=service(row[columns.label]);if(!s)continue;
      const valueAt=(column,width,read)=>{
        if(column==null)return null;
        const values=row.slice(column,column+width).filter(v=>norm(v)!=='');
        return values.length===1?read(values[0]):null;
      };
      const amount=valueAt(columns.amount,columns.amountWidth,number),quantity=valueAt(columns.quantity,columns.quantityWidth,count),actual=valueAt(columns.done,columns.doneWidth,count);
      // Positive actual count explicitly recorded is sufficient, including
      // a genuinely free service. In an explicitly final plan the ordinary
      // quantity column is accepted as actual only with a positive row Total.
      // User's archive-specific rule: recorded final quantities are done.
      const done=document.type==='final'?(actual!==null?actual:amount>0?quantity:amount===0&&quantity===0?0:null):actual;
      const planned=amount===null&&done===null?null:amount>0||done>0;
      // Neurology and professor are binary archive statuses. The operator
      // confirmed that a positive service row in the verified final Total
      // is the approved result, even if quantity is blank or absent.
      const approved=document.type==='final'?(actual===0?false:actual>0||amount>0?true:amount===0?false:null):null;
      const observation={...s,planned,quantity:amount>0?quantity:null,done,approved};
      if(!observed.has(s.key))observed.set(s.key,[]);
      observed.get(s.key).push(observation);
    }
  }
  if(!tables)return null;
  for(const key of ['eeg','neuro','round'])if(!observed.has(key)&&!mentions[key])observed.set(key,[{key,planned:false,quantity:null,done:null,approved:document.type==='final'?false:null}]);
  // A repeated service row could be a separate billing line or a duplicate
  // template. Never sum or choose one without independent confirmation.
  return new Map([...observed].map(([key,rows])=>{
    const same=rows.every(r=>r.planned===rows[0].planned&&r.quantity===rows[0].quantity&&r.done===rows[0].done&&r.approved===rows[0].approved);
    const approved=rows.some(r=>r.approved===true)?true:rows.every(r=>r.approved===false)?false:null;
    return [key,same?rows[0]:{key,label:rows[0].label,planned:null,quantity:null,done:null,approved}];
  }));
}
function consensus(maps,key,field){
  const values=maps.map(m=>m?.get(key)?.[field]??null);
  return values.length&&values[0]!==null&&values.every(v=>v===values[0])?values[0]:null;
}
const countKnown=value=>Number.isSafeInteger(value)&&value>=0;
function mergePsychology(previous,confirmed,planItems,{replacePlan=false}={}){
  const groups=(Array.isArray(previous)?previous:[]).map(g=>({...g,items:g.items.map(i=>({...i}))}));
  // Actual verified worksheet entries are authoritative, but a missing
  // worksheet field cannot erase a retained known completion.
  for(const group of confirmed?.sessions||[]){
    let target=groups.find(g=>norm(g.psychologist)===norm(group.psychologist));
    if(!target){target={psychologist:group.psychologist,items:[]};groups.push(target);}
    for(const item of group.items){
      const old=target.items.find(i=>norm(i.label)===norm(item.label));
      if(!old)target.items.push(item);
      else{
        const done=countKnown(item.done)?item.done:old.done??null;
        const planned=countKnown(item.planned)?item.planned:old.planned??null;
        Object.assign(old,{...item,done,planned,remaining:countKnown(done)&&countKnown(planned)&&done<=planned?planned-done:null,needsReview:item.needsReview||countKnown(done)&&countKnown(planned)&&done>planned});
      }
    }
  }
  const inferred='Психологические услуги';
  // This group describes the final/ordinary plan, not an invented therapist.
  const aggregate=groups.find(g=>g.psychologist===inferred);
  if(aggregate)groups.splice(groups.indexOf(aggregate),1);
  const items=[];
  for(const item of planItems){
    // Avoid assigning a general billed service to an individual therapist.
    // If a uniquely matched therapist has explicit actual data, keep it.
    const named=groups.flatMap(g=>g.items).filter(i=>norm(i.label)===norm(item.label));
    if(named.length){
      // A similarly labelled provider-specific record already represents
      // this service. Do not duplicate its completed count under a generic
      // invoice group or assign the invoice to a guessed provider.
      continue;
    }
    const prior=aggregate?.items?.find(i=>norm(i.label)===norm(item.label));
    const done=countKnown(item.done)?item.done:prior?.done??null;
    const planned=countKnown(item.planned)?item.planned:prior?.planned??null;
    items.push({...item,done,planned,remaining:countKnown(done)&&countKnown(planned)&&done<=planned?planned-done:null,needsReview:item.needsReview||countKnown(done)&&countKnown(planned)&&done>planned});
  }
  // An incomplete refresh retains previously established aggregate data.
  for(const prior of aggregate?.items||[]){
    if((!replacePlan||countKnown(prior.done))&&!items.some(i=>norm(i.label)===norm(prior.label))&&!groups.some(g=>g.items.some(i=>norm(i.label)===norm(prior.label))))items.push(prior);
  }
  if(items.length)groups.push({psychologist:inferred,items});
  return groups;
}
function coursePlanDocuments(card,snapshot,kind){
  return (snapshot?.documents||[]).filter(d=>d.type===kind&&d.date===card.admission&&validIsoDate(card.admission));
}
function selectedOrdinaryPlans(card,snapshot){
  const plans=coursePlanDocuments(card,snapshot,'plan');
  if(Array.isArray(snapshot?.latestPlanIds)&&snapshot.latestPlanIds.length){
    const selected=new Set(snapshot.latestPlanIds);
    return plans.filter(doc=>selected.has(doc.id));
  }
  // Old snapshots predate source version metadata. A single verified plan
  // is usable immediately; conflicting multiple versions require repair,
  // not a guessed most recent document.
  if(plans.length===1)return plans;
  if(plans.length>1){
    const first=JSON.stringify(plans[0].blocks);
    if(plans.every(p=>JSON.stringify(p.blocks)===first))return plans.slice(0,1);
  }
  return [];
}
function knownFinalSource(card,snapshot){
  if(coursePlanDocuments(card,snapshot,'final').length)return true;
  const type=snapshot?.view?.types?.find(t=>t.type==='final');
  return ['available','unavailable','unverified','loading','stale'].includes(type?.status);
}
export function archiveNeedsLatestPlan(card,snapshot){
  return !knownFinalSource(card,snapshot)&&snapshot?.latestPlanIds===undefined&&coursePlanDocuments(card,snapshot,'plan').length>1&&!selectedOrdinaryPlans(card,snapshot).length;
}
export function archiveFinalServices(card,snapshot){
  const finalDocs=coursePlanDocuments(card,snapshot,'final');
  const final=finalDocs.map(doc=>archivePlanObservations(doc,card));
  const available=final.length>0&&final.every(Boolean);
  const resolved={available,present:knownFinalSource(card,snapshot)};
  const ordinary=!resolved.present?selectedOrdinaryPlans(card,snapshot).map(doc=>archivePlanObservations(doc,card)):[];
  if(ordinary.length&&ordinary.every(Boolean)){
    resolved.available=true;resolved.present=true;resolved.source='plan';
    resolved.plannedServices={};
    for(const key of ['eeg','neuro','round'])resolved.plannedServices[key]=consensus(ordinary,key,'planned');
  }
  for(const key of ['eeg','neuro','round']){
    const approved=consensus(final,key,'approved');
    // Keep an explicit manual result intact when a final source is missing;
    // earlier inferred roster statuses are not independent confirmations.
    const manual=card[key+'Completed']===true&&card.archiveClinicalEvidence?.[key]!=='archive-plan';
    const original=key==='round'&&(snapshot?.documents||[]).some(d=>d.type==='round');
    const actualOrdinary=resolved.source==='plan'&&consensus(ordinary,key,'done')>0;
    resolved[key]=original?true:available?approved===true:manual||actualOrdinary?true:null;
  }
  return resolved;
}
export function enrichArchivedClinical(card,snapshot,confirmed){
  const final=coursePlanDocuments(card,snapshot,'final').map(doc=>archivePlanObservations(doc,card)),plan=selectedOrdinaryPlans(card,snapshot).map(doc=>archivePlanObservations(doc,card));
  const best=final.length?final:knownFinalSource(card,snapshot)?[]:plan,updated={...card,archiveFinalServices:archiveFinalServices(card,snapshot)};
  const evidence={...(card.archiveClinicalEvidence||{})};
  for(const key of ['eeg','neuro']){
    const finalPlanned=consensus(final,key,'planned'),preliminaryPlanned=consensus(plan,key,'planned');
    const planned=finalPlanned===true||preliminaryPlanned===true?true:finalPlanned??preliminaryPlanned;
    const done=consensus(best,key,'done');
    if(planned===true||countKnown(done)&&done>0)updated[key+'Planned']=true;
    else if(planned===false&&updated[key+'Planned']!==true)updated[key+'Planned']=false;
    // Do not overwrite any recorded manual yes/no with inferred billing.
    const completedKey=key+'Completed';
    if(countKnown(done)&&done>0&&(updated[completedKey]!==true&&updated[completedKey]!==false||evidence[key]==='archive-plan')){
      updated[completedKey]=true;evidence[key]='archive-plan';
    }else if(done===0&&evidence[key]==='archive-plan'){
      // An actual explicit zero may revoke an inferred mark, never a manually
      // confirmed mark preserved in the prior roster snapshot.
      updated[completedKey]=false;
    }
  }
  if(Object.keys(evidence).length)updated.archiveClinicalEvidence=evidence;
  const keys=new Set([...final,...(best.length?plan:[])].flatMap(m=>m?[...m.keys()]:[])),items=[];
  for(const key of keys){
    if(!key.startsWith('psych:'))continue;
    // The preliminary planned denominator remains the denominator when
    // independently verified. Final quantity is actual; it is a fallback
    // planned denominator only if there was no known original count.
    const planned=consensus(plan,key,'quantity')??consensus(final,key,'quantity'),done=consensus(best,key,'done');
    const label=[...best,...plan].find(m=>m?.get(key))?.get(key)?.label;
    if(!label||planned===null&&done===null)continue;
    const requested=planned??(countKnown(done)?done:null);
    items.push({label,planned:requested,done,remaining:requested!==null&&done!==null&&done<=requested?requested-done:null,needsReview:requested!==null&&done!==null&&done>requested});
  }
  const sessions=mergePsychology(card.psychologySessions,confirmed,items,{replacePlan:updated.archiveFinalServices.source==='plan'});
  if(sessions.length||updated.archiveFinalServices.source==='plan'&&Array.isArray(card.psychologySessions)){updated.psychologySessions=sessions;updated.psychologyStatus='ready';updated.psychologists=sessions.filter(g=>g.psychologist!=='Психологические услуги').map(g=>g.psychologist);}
  return updated;
}
// Historical consultations must match full name and exact admission; the
// existing active-roster recent-cohort fallback is deliberately not used.
export function matchArchivedConsultations(cards,records,active=[]){
  const matcher=createDoctorNameMatcher([]);
  const candidates=[...cards,...active].filter(c=>validIsoDate(c.admission||c.episode)).map(c=>({...c,episode:c.admission||c.episode,registryDischarge:c.discharge||c.registryDischarge}));
  const matching=records.filter(r=>{
    if(!validIsoDate(r.admission))return false;
    const options=r.options||[r.parts];
    const byName=candidates.filter(c=>patientNameOptions(c).some(x=>options.some(y=>y&&matcher.matchesOptions(x.join(' '),[y]))));
    const exact=byName.filter(c=>c.episode===r.admission&&(!r.requiresRegistryEnd||c.registryDischarge===r.discharge));
    return exact.length===1&&cards.some(c=>c.id===exact[0].id);
  });
  // Source records are scoped to one exact candidate before passing the
  // parser. Prevent any later recent-cohort fallback by clearing its flags.
  return matchConsultations(candidates,matching.map(r=>({...r,sourceCohort:null})));
}
