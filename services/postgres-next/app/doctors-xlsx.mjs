import AdmZip from 'adm-zip';
import {DOMParser, XMLSerializer} from '@xmldom/xmldom';
import {posix} from 'node:path';

const SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships';
const DATE = '((?:\\d{1,2}\\s*\\.\\s*\\d{1,2}\\s*\\.\\s*\\d{4}|\\d{1,2}\\s*/\\s*\\d{1,2}\\s*/\\s*\\d{4}|\\d{4}-\\d{2}-\\d{2}))';
const TIME = '(?:\\s+(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?)?';
const RANGE = new RegExp('^(\\s*(?:с\\s+)?)'+DATE+'('+TIME+')(?:(\\s*(?:[-‐‑‒–—−]|по)\\s*)(?:'+DATE+'('+TIME+'))?)?(\\s*)$', 'iu');

export function validIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === value;
}

// Only suggest an exact one-month shift of a reversed same-month range.
// Never roll an invalid calendar day into another month or infer a date.
export function suggestDischargeMonth(admission,discharge){
  if(!validIsoDate(admission)||!validIsoDate(discharge)||discharge>=admission||admission.slice(0,7)!==discharge.slice(0,7))return null;
  const [year,month,day]=discharge.split('-').map(Number);
  const next=String(year+(month===12?1:0)).padStart(4,'0')+'-'+String(month===12?1:month+1).padStart(2,'0')+'-'+String(day).padStart(2,'0');
  return validIsoDate(next)&&next>=admission?next:null;
}
function calendarParts(value){
  const digits=value.match(/\d+/g);
  if(!digits||digits.length!==3)return null;
  const [a,b,c]=digits;
  return a.length===4?{year:+a,month:+b,day:+c}:{year:+c,month:+b,day:+a};
}
function repairDateToken(token,expected,other,field){
  const actual=calendarParts(token),wanted=calendarParts(expected);
  if(!actual||actual.day!==wanted.day)return null;
  const order=token.includes('-')?['year','month','day']:['day','month','year'];
  let component=null;
  if(actual.month===13&&actual.year===wanted.year)component='month';
  if(actual.month===wanted.month&&actual.year!==wanted.year){
    const asIso=[String(actual.year).padStart(4,'0'),String(actual.month).padStart(2,'0'),String(actual.day).padStart(2,'0')].join('-');
    const orderDays=(Date.parse(asIso)-Date.parse(other))/86400000;
    const duration=field==='admission'?-orderDays:orderDays;
    if(actual.year===0||validIsoDate(asIso)&&(duration<=-365||duration>=365))component='year';
  }
  if(!component)return null;
  let index=0;
  return token.replace(/\d+/g,part=>order[index++]===component?String(wanted[component]).padStart(part.length,'0'):part);
}

// A zero day is used as an explicit unknown-discharge placeholder in
// clinical templates. It is not a date. Only an explicit saved doctor
// discharge may replace this placeholder.
function unknownDischargeDay(token){
  if(typeof token!=='string')return false;
  const compact=token.replace(/\s/gu,'');
  const match=/^00[./](\d{1,2})[./](\d{4})$/.exec(compact)||/^(\d{4})-(\d{2})-00$/.exec(compact);
  if(!match)return false;
  const [year,month]=compact.includes('-')?[match[1],match[2]]:[match[2],match[1]];
  return validIsoDate(year+'-'+month.padStart(2,'0')+'-01');
}

function toIso(date) {
  if (!date) return null;
  if(validIsoDate(date))return date;
  const [day,month,year] = date.replace(/\s/gu,'').split(/[./]/);
  const iso = [year,month.padStart(2,'0'),day.padStart(2,'0')].join('-');
  if (!validIsoDate(iso)) throw new Error('Invalid plan date');
  return iso;
}

const list = (node, name, ns = SHEET) => Array.from(node.getElementsByTagNameNS(ns, name));
const cellText = node => list(node, 't').map(t => t.textContent).join('');

function readXml(zip, name) {
  const entry = zip.getEntry(name);
  if (!entry || entry.header.size > 12 * 1024 * 1024) throw new Error('Missing or oversized XLSX entry');
  const xml = entry.getData().toString('utf8');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported XLSX XML');
  return new DOMParser().parseFromString(xml, 'application/xml');
}

const colNumber=column=>[...column].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
function colName(number){
  let result='';
  for(;number>0;number=Math.floor((number-1)/26))result=String.fromCharCode(65+(number-1)%26)+result;
  return result;
}
function cellAddress(ref){
  const match=/^([A-Z]{1,3})([1-9]\d*)$/.exec(ref);
  return match ? {column:colNumber(match[1]),row:Number(match[2])}:null;
}
function nativeDate(zip,workbook,cell,raw){
  const type=cell.getAttribute('t');
  if(type==='d'){
    const match=/^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?Z?)?$/.exec(raw);
    if(!match || !validIsoDate(match[1]))throw new Error('Invalid native Excel date');
    return match[1];
  }
  if(type && type!=='n')throw new Error('Unsupported plan date cell');
  if(!/^\d+(?:\.\d+)?$/.test(raw))throw new Error('Invalid native Excel date');
  if(!zip.getEntry('xl/styles.xml'))throw new Error('Numeric date without calendar style');
  const styles=readXml(zip,'xl/styles.xml');
  const xf=list(list(styles,'cellXfs')[0]||styles,'xf')[Number(cell.getAttribute('s')||0)];
  const format=Number(xf?.getAttribute('numFmtId')||0);
  const custom=list(styles,'numFmt').find(n=>Number(n.getAttribute('numFmtId'))===format)?.getAttribute('formatCode')||'';
  // Only accept explicit calendar formats. Never turn a general number into a date.
  const tokens=custom.replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]/g,'').toLowerCase();
  if(![14,15,16,17,22].includes(format) && !(format>=164 && /y/.test(tokens) && /m/.test(tokens) && /d/.test(tokens) && !tokens.includes(';')))
    throw new Error('Numeric date without calendar style');
  const number=Number(raw);
  const serial=Math.floor(number);
  const epoch1904=['1','true'].includes(list(workbook,'workbookPr')[0]?.getAttribute('date1904'));
  if(!Number.isFinite(number) || serial>2958465 || serial<(epoch1904?0:61))throw new Error('Invalid native Excel date');
  const date=new Date(Date.UTC(epoch1904?1904:1899,epoch1904?0:11,epoch1904?1:30)+serial*86400000);
  if(!Number.isFinite(+date))throw new Error('Invalid native Excel date');
  const iso=date.toISOString().slice(0,10);
  if(!validIsoDate(iso))throw new Error('Invalid native Excel date');
  return iso;
}

const planError=(code,message)=>Object.assign(new Error(message),{planCode:code});
const labelText=value=>String(value||'').normalize('NFC').replace(/\s+/gu,' ').trim().replace(/\s*[:：]\s*$/u,'');
const identityLabel=/^(?:Ф\.?\s*И\.?\s*О\.?\s*(?:пациента|реб[её]нка)?|Фамилия,?\s*имя,?\s*отчество(?: пациента)?)(?:\s*[,;]\s*возраст)?$/iu;
const rangeLabel=/^(?:Период пребывания в стационаре|Сроки госпитализации|Дата\s*,\s*время|Дата и время|Дата\s*\/\s*время|Дата\s+и\s+время\s+госпитализации|Период госпитализации|Срок госпитализации|Даты госпитализации|Дата поступления\s*[-–—/]\s*(?:дата\s*)?выписки)$/iu;
const admissionLabel=/^Дата\s+(?:поступления(?: в стационар)?|госпитализации)(?:\s*[,;]\s*время)?$/iu;
const dischargeLabel=/^(?:Планируемая\s+дата\s+выписки|Дата\s+(?:планируемой\s+)?выписки|Предполагаемая\s+дата\s+выписки)$/iu;
// A template can list an EEG price and quantity even when the service is not
// ordered. Only a positive amount in the dedicated service row’s Total counts.
const EEG_SERVICE=/^(?:\d+\s*[.)]\s*)?(?:электроэнцефалография(?:\s*\(ээг\))?|ээг)\s*[.]?$/iu;
const NEURO_SERVICE=/^(?:\d+\s*[.)]\s*)?(?:(?:первичная |повторная )?консультация (?:врача[- ]?)?невролога|(?:первичный |повторный )?осмотр (?:врача[- ]?)?невролога)\s*[.]?$/iu;
// Exact service names only. A mention in a package is not proof of a round.
const ROUND_SERVICE=/^(?:\d+\s*[.)]\s*)?(?:(?:клинический\s+)?обход\s+(?:профессора|проф\.?)|еженедельный\s+контроль\s+терапии\s+профессором(?:(?:\s+|\s*[:–—-]\s*)макушкин(?:ым)?\s+е\s*\.?\s*в\s*\.?)?)\s*[.]?$/iu;
function readServiceAmount(document,cells,value,service,mention){
  const total=/^итого(?:\s*\(руб\.?\))?$/iu;
  const services=cells.filter(cell=>!list(cell,'f').length&&service.test(labelText(value(cell))));
  if(!services.length){
    // A readable service table with no EEG mention has no planned EEG.
    // Unrecognized EEG labels/complex packages and missing headers remain unknown.
    if(cells.some(cell=>mention.test(labelText(value(cell)))))return null;
    const serviceHeaders=cells.filter(cell=>!list(cell,'f').length&&/^(?:программы и услуги|наименование услуг|наименование программы и услуги)$/iu.test(labelText(value(cell))));
    const totalHeaders=cells.filter(cell=>!list(cell,'f').length&&total.test(labelText(value(cell))));
    return serviceHeaders.some(cell=>{
      const a=cellAddress(cell.getAttribute('r'));
      return a&&totalHeaders.some(header=>{
        const b=cellAddress(header.getAttribute('r'));
        return b&&b.row===a.row&&b.column>a.column;
      });
    })?0:null;
  }
  if(services.length!==1)return null;
  const position=cellAddress(services[0].getAttribute('r'));
  if(!position)return null;
  const headers=cells.flatMap(cell=>{
    if(list(cell,'f').length||!total.test(labelText(value(cell))))return [];
    const address=cellAddress(cell.getAttribute('r'));
    return address&&address.row<position.row&&address.column>position.column?[address]:[];
  }).sort((a,b)=>b.row-a.row);
  const first=headers[0];
  if(!first||headers[1]?.row===first.row)return null;
  const merges=list(document,'mergeCell').map(node=>node.getAttribute('ref').split(':').map(cellAddress))
    .filter(([start,end])=>start&&end&&first.row>=start.row&&first.row<=end.row&&
      first.column>=start.column&&first.column<=end.column);
  if(merges.length>1||merges.some(([start,end])=>start.row!==first.row||start.column!==first.column||end.row>=position.row))return null;
  const right=merges[0]?.[1].column??first.column;
  const entries=[];
  for(const cell of cells){
    const a=cellAddress(cell.getAttribute('r'));
    if(!a||a.row!==position.row||a.column<first.column||a.column>right)continue;
    const type=cell.getAttribute('t');
    if(['e','b','d'].includes(type))return null;
    const raw=value(cell).trim();
    // Excel formulas with a cached result are valid. A formula with no
    // calculated result is unknown, not an empty/unscheduled service.
    if(list(cell,'f').length&&(!list(cell,'v').length||!raw&&type!=='str'))return null;
    if(raw)entries.push(raw);
  }
  if(!entries.length)return 0;
  if(entries.length!==1||!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d+)?$/u.test(entries[0]))return null;
  const number=Number(entries[0].replace(/[ \u00a0\u202f]/gu,'').replace(',','.'));
  return Number.isFinite(number)?number:null;
}
function readServiceTotal(document,cells,value,service,mention){
  const amount=readServiceAmount(document,cells,value,service,mention);
  return amount===null?null:amount>0;
}

function inspect(bytes,{allowReversed=false,repair=null,includeEeg=false,allowPlaceholder=false}={}) {
  if (bytes.length > 16 * 1024 * 1024) throw new Error('Oversized XLSX');
  const zip = new AdmZip(bytes);
  const workbook = readXml(zip, 'xl/workbook.xml');
  const allSheets=list(workbook,'sheet');
  const sheets=allSheets.filter(s=>labelText(s.getAttribute('name')).toLocaleUpperCase('ru')==='ДЕТСКИЙ СТАЦИОНАР');
  if(sheets.length>1)throw planError('ambiguousPlanSheet','Ambiguous plan sheet');
  if(sheets.length===1)return inspectSheet(zip,workbook,sheets[0],allowReversed,repair,includeEeg,allowPlaceholder);
  if(repair)return {patient:''};
  // Alternate sheet names: require exactly one sheet with explicit patient and date fields.
  const candidates=[],errors=[];
  for(const sheet of allSheets.slice(0,32)){
    try{const parsed=inspectSheet(zip,workbook,sheet,allowReversed,repair,includeEeg,allowPlaceholder);if(parsed.patient)candidates.push(parsed);}
    catch(error){errors.push(error);}
  }
  if(candidates.length===1&&allSheets.length<=32)return candidates[0];
  if(candidates.length>1||allSheets.length>32)throw planError('ambiguousPlanSheet','Ambiguous plan sheet');
  throw errors.find(e=>e.planCode&&e.planCode!=='missingPlanFields')||planError('missingPlanFields','Missing plan sheet or fields');
}
function inspectSheet(zip,workbook,sheet,allowReversed,repair,includeEeg,allowPlaceholder){
  const id = sheet.getAttributeNS(REL, 'id');
  const relationships = readXml(zip, 'xl/_rels/workbook.xml.rels');
  const link = list(relationships, 'Relationship', PACKAGE).find(r => r.getAttribute('Id') === id);
  if (!link || link.getAttribute('TargetMode') === 'External') throw new Error('Missing sheet relationship');
  const target = link.getAttribute('Target');
  const path = target.startsWith('/') ? target.slice(1) : posix.normalize(posix.join('xl', target));
  if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) throw new Error('Unsupported sheet path');
  const document = readXml(zip, path);
  const strings = zip.getEntry('xl/sharedStrings.xml')
    ? list(readXml(zip, 'xl/sharedStrings.xml'), 'si').map(cellText) : [];
  const cells = list(document, 'c');
  const value = cell => {
    const raw = list(cell, 'v')[0]?.textContent;
    if (cell.getAttribute('t') === 's') return strings[Number(raw)] || '';
    return cell.getAttribute('t') === 'inlineStr' ? cellText(cell) : raw || '';
  };
  function adjacent(pattern) {
    const labels = cells.filter(cell => pattern.test(labelText(value(cell))));
    if (labels.length > 1) throw planError('ambiguousPlanFields','Ambiguous plan field');
    if (!labels.length) return null;
    const address=cellAddress(labels[0].getAttribute('r'));
    if(!address)throw new Error('Unsupported plan field position');
    const merges=list(document,'mergeCell').map(node=>node.getAttribute('ref').split(':').map(cellAddress))
      .filter(([start,end])=>start && end && address.column>=start.column && address.column<=end.column &&
        address.row>=start.row && address.row<=end.row);
    if(merges.length>1 || merges.some(([start])=>start.column!==address.column || start.row!==address.row))
      throw planError('ambiguousPlanFields','Ambiguous plan field');
    const column=(merges[0]?.[1]?.column||address.column)+1;
    if(column>16384)throw new Error('Unsupported plan field position');
    const ref=colName(column)+address.row;
    const found=cells.filter(cell=>cell.getAttribute('r')===ref);
    if(found.length>1)throw planError('ambiguousPlanFields','Ambiguous plan field');
    if(!found.length)throw planError('missingPlanFields','Missing plan date cell or patient value');
    return found[0];
  }
  const patient=adjacent(identityLabel);
  const identity=patient?value(patient).trim():'';
  const combined=adjacent(rangeLabel);
  const admissionCell=adjacent(admissionLabel);
  const dischargeCell=adjacent(dischargeLabel);
  if(patient&&list(patient,'f').length)throw planError('ambiguousPlanFields','Formula patient identity');
  if(!identity)throw planError('missingPlanFields','Missing patient field');
  // Automatic repair is limited to the explicit text range or two labelled cells.
  // Both dates must be visible and one must already match the corroborated period.
  if(repair){
    if(combined&&(admissionCell||dischargeCell))throw planError('ambiguousPlanFields','Ambiguous date fields');
    const textMatch=cell=>cell&&!list(cell,'f').length&&['s','inlineStr','str'].includes(cell.getAttribute('t'))?RANGE.exec(value(cell)):null;
    const cell=combined||admissionCell, first=textMatch(cell), last=textMatch(dischargeCell);
    const separate=Boolean(dischargeCell);
    if(!first||separate&&(!last||first[4]||last[4])||!separate&&!first[5])return {patient:''};
    const start=first[2],end=separate?last[2]:first[5];
    const valid=(token,date)=>{try{return toIso(token)===date;}catch{return false;}};
    const startCorrect=valid(start,repair.admission),endCorrect=valid(end,repair.discharge);
    if(startCorrect===endCorrect)return {patient:''};
    const field=startCorrect?'discharge':'admission';
    const original=startCorrect?end:start;
    const corrected=repairDateToken(original,repair[field],repair[startCorrect?'admission':'discharge'],field);
    if(!corrected)return {patient:''};
    const [,prefix,a,time,separator,b,endTime,suffix]=startCorrect&&separate?last:first;
    const replacement=separate?prefix+corrected+time+suffix:
      prefix+(startCorrect?a:corrected)+time+separator+(startCorrect?corrected:b)+endTime+suffix;
    return {zip,workbook,document,path,dates:startCorrect&&separate?dischargeCell:cell,
      admission:repair.admission,discharge:repair.discharge,patient:identity,replacement};
  }
  const eegPlanned=includeEeg?readServiceTotal(document,cells,value,EEG_SERVICE,/(?:ээг|электроэнцефалограф)/iu):null;
  const roundPlanned=includeEeg?readServiceTotal(document,cells,value,ROUND_SERVICE,/профессор|обход\s+проф|контроль\s+терапии/iu):null;
  const neuroPlanned=includeEeg?readServiceTotal(document,cells,value,NEURO_SERVICE,/(?:невролог)/iu):null;
  const readDate=(cell,allowEmpty=false)=>{
    if(!cell)throw planError('missingPlanFields','Missing plan date cell');
    if(list(cell,'f').length)throw planError('formulaPlanDate','Formula plan date cell');
    const raw=value(cell).trim();
    if(!raw){if(allowEmpty)return {admission:null,discharge:null,match:null};throw planError('missingPlanFields','Empty plan date cell');}
    const textDate=['s','inlineStr','str'].includes(cell.getAttribute('t'));
    const match=textDate?RANGE.exec(value(cell)):null;
    if(textDate&&!match)throw planError('unsupportedDateFormat','Unsupported plan date range');
    try{
      if(allowEmpty&&(includeEeg||allowPlaceholder)&&match&&!match[4]&&unknownDischargeDay(match[2]))return {admission:null,discharge:null,match,dischargePlaceholder:true};
      const admission=match?toIso(match[2]):nativeDate(zip,workbook,cell,raw);
      const dischargePlaceholder=Boolean((includeEeg||allowPlaceholder)&&match&&unknownDischargeDay(match[5]));
      const discharge=dischargePlaceholder?null:match?toIso(match[5]):null;
      if(discharge&&discharge<admission&&!allowReversed)throw Error('Invalid plan date order');
      return {admission,discharge,match,...(dischargePlaceholder?{dischargePlaceholder:true}:{})};
    }catch(error){throw planError('unsupportedDateFormat',error.message);}
  };
  if(combined&&(admissionCell||dischargeCell))throw planError('ambiguousPlanFields','Ambiguous combined and separate date fields');
  if(admissionCell&&dischargeCell){
    const first=readDate(admissionCell),last=readDate(dischargeCell,true);
    if(first.discharge||last.discharge||!allowReversed&&last.admission&&last.admission<first.admission)throw planError('unsupportedDateFormat','Invalid separate plan dates');
    return {zip,workbook,document,path,sheetState:sheet.getAttribute('state'),dates:dischargeCell,match:last.match,admission:first.admission,discharge:last.admission,patient:identity,identityCell:patient,eegPlanned,neuroPlanned,roundPlanned,separate:true,...(last.dischargePlaceholder?{dischargePlaceholder:true}:{})};
  }
  // An admission-only label can contain a date range in existing templates.
  const dates=combined||admissionCell;
  if(!dates||dischargeCell)throw planError('missingPlanFields','Missing plan date cell');
  const parsed=readDate(dates);
  // An explicitly admission-only value must never be expanded into a discharge range.
  const admissionOnly=!combined&&!parsed.discharge&&!parsed.match?.[4];
  return {zip,workbook,document,path,sheetState:sheet.getAttribute('state'),dates,...parsed,patient:identity,identityCell:patient,eegPlanned,neuroPlanned,roundPlanned,admissionOnly};
}

export function readPlanDates(bytes,options) {
  const {admission, discharge, patient} = inspect(bytes,options);
  return {admission, discharge, patient};
}

export function readPlanClinicalSummary(bytes,{allowReversed=false}={}){
  const {admission,discharge,patient,eegPlanned,neuroPlanned,roundPlanned,dischargePlaceholder}=inspect(bytes,{allowReversed,includeEeg:true});
  return {admission,discharge,patient,eegPlanned,neuroPlanned,roundPlanned,...(dischargePlaceholder?{dischargePlaceholder:true}:{})};
}

// Financial snapshots use only an explicitly labelled workbook grand total.
// Cached Excel values are read, never evaluated or reconstructed from prices.
export function readPlanTotalKopecks(bytes,{preliminary=false}={}){
  try{
    const plan=inspect(bytes,{allowReversed:true,allowPlaceholder:true});
    if(plan.sheetState&&plan.sheetState!=='visible')return null;
    const strings=plan.zip.getEntry('xl/sharedStrings.xml')?list(readXml(plan.zip,'xl/sharedStrings.xml'),'si').map(cellText):[];
    const cells=list(plan.document,'c');
    const value=cell=>{
      const raw=list(cell,'v')[0]?.textContent||'';
      return cell.getAttribute('t')==='inlineStr'?cellText(cell):cell.getAttribute('t')==='s'?strings[Number(raw)]||'':raw;
    };
    const hiddenRows=new Set(list(plan.document,'row').filter(r=>['1','true'].includes(r.getAttribute('hidden'))).map(r=>Number(r.getAttribute('r'))));
    const hiddenCols=list(plan.document,'col').filter(c=>['1','true'].includes(c.getAttribute('hidden'))).map(c=>[+c.getAttribute('min'),+c.getAttribute('max')]);
    const visible=a=>a&&!hiddenRows.has(a.row)&&!hiddenCols.some(([min,max])=>a.column>=min&&a.column<=max);
    const entries=cells.map(cell=>({cell,a:cellAddress(cell.getAttribute('r')),text:labelText(value(cell))})).filter(e=>visible(e.a));
    const merges=list(plan.document,'mergeCell').map(node=>node.getAttribute('ref').split(':').map(cellAddress)).filter(([a,b])=>a&&b);
    const right=e=>merges.find(([a,b])=>a.row===e.a.row&&a.column===e.a.column&&b.row===a.row)?.[1].column??e.a.column;
    const bare=/^итого(?:\s*\(руб\.?\))?$/iu;
    const explicit=/^(?:итого|всего)(?:\s+(?:к оплате|по плану|за весь период|за период пребывания|стоимость услуг|сумма))?(?:\s*(?:\(руб\.?\)|руб\.?|₽))?$/iu;
    const overall=/^(?:общая|итоговая|полная)\s+(?:стоимость|сумма)(?:\s+(?:лечения|плана|услуг|к оплате|за весь период))?(?:\s*\(руб\.?\))?$/iu;
    const preliminaryTotal=/^(?:предварительная|плановая|планируемая)\s+(?:стоимость|сумма)(?:\s+(?:лечения|плана|услуг|к оплате|за весь период))?(?:\s*\(руб\.?\))?$/iu;
    const headers=entries.filter(e=>/^(?:программы и услуги|наименование услуг|наименование программы и услуги)$/iu.test(e.text));
    const footer=[];
    for(const head of headers){
      const totals=entries.filter(e=>e.a.row===head.a.row&&e.a.column>head.a.column&&bare.test(e.text));
      if(totals.length!==1)continue;
      const total=totals[0],end=right(total);
      const nextHeader=headers.filter(e=>e.a.row>head.a.row).sort((a,b)=>a.a.row-b.a.row)[0]?.a.row??Infinity;
      for(const label of entries){
        if(label.a.row<=head.a.row||label.a.row>=nextHeader||right(label)>=end||list(label.cell,'f').length||!(explicit.test(label.text)||overall.test(label.text)||(preliminary&&preliminaryTotal.test(label.text))))continue;
        const amounts=entries.filter(e=>e.a.row===label.a.row&&e.a.column>=total.a.column&&e.a.column<=end&&e.a.column>right(label));
        // A missing/uncomputed total is not an amount of zero.
        const nonempty=amounts.filter(e=>value(e.cell).trim()||list(e.cell,'f').length);
        const candidate=nonempty.length===1?nonempty[0]:null;
        let amount=null;
        if(candidate&&!['e','b','d'].includes(candidate.cell.getAttribute('t'))){
          const raw=value(candidate.cell).trim().replace(/\s*(?:₽|руб\.?|р\.?)$/iu,'').trim();
          if(/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d{1,2})?$/u.test(raw)){
            const [rub,cents='']=raw.replace(/[ \u00a0\u202f]/gu,'').replace(',','.').split('.');
            const kopecks=Number(rub)*100+Number(cents.padEnd(2,'0'));
            if(Number.isSafeInteger(kopecks)&&kopecks>=0&&kopecks<=100_000_000_000)amount=kopecks;
          }
        }
        footer.push({amount,priority:bare.test(label.text)||/^всего$/iu.test(label.text)?0:1});
      }
    }
    const strong=footer.filter(x=>x.priority===1),eligible=strong.length?strong:footer;
    return eligible.length===1?eligible[0].amount:null;
  }catch{return null;}
}

// Only the identified physician field in the same verified plan sheet is
// writable. Never infer a physician from service rows, signatures or notes.
export function normalizePlanPhysician(value){
  if(typeof value!=='string'||value.length>100)return null;
  const text=value.trim().replace(/\s+/gu,' ');
  if(!/^\p{Lu}[\p{L}-]+\s+(?:(?:\p{Lu}\s*\.\s*){1,2}|\p{Lu}[\p{L}-]+(?:\s+\p{Lu}[\p{L}-]+)?)$/u.test(text))return null;
  return text.replace(/\.\s*/gu,'. ').trim();
}
function physicianField(plan){
  if(plan.sheetState&&plan.sheetState!=='visible')return null;
  const strings=plan.zip.getEntry('xl/sharedStrings.xml')?list(readXml(plan.zip,'xl/sharedStrings.xml'),'si').map(cellText):[];
  const cells=list(plan.document,'c');
  const value=c=>{const raw=list(c,'v')[0]?.textContent||'';return c.getAttribute('t')==='s'?strings[Number(raw)]||'':c.getAttribute('t')==='inlineStr'?cellText(c):raw;};
  const merges=list(plan.document,'mergeCell').map(node=>node.getAttribute('ref').split(':').map(cellAddress));
  const rows=list(plan.document,'row'),hiddenRows=new Set(rows.filter(r=>['1','true'].includes(r.getAttribute('hidden'))).map(r=>Number(r.getAttribute('r'))));
  const hiddenCols=list(plan.document,'col').filter(c=>['1','true'].includes(c.getAttribute('hidden'))).map(c=>[Number(c.getAttribute('min')),Number(c.getAttribute('max'))]);
  const visible=a=>a&&!hiddenRows.has(a.row)&&!hiddenCols.some(([min,max])=>a.column>=min&&a.column<=max);
  const writable=c=>c&&!list(c,'f').length&&(!c.getAttribute('t')||['inlineStr','s','str'].includes(c.getAttribute('t')));
  const byAddress=new Map(cells.map(c=>[c.getAttribute('r'),c]));
  const right=a=>merges.find(([start,end])=>start&&end&&start.row===a.row&&start.column===a.column)?.[1]?.column||a.column;
  const adjacent=(a,{blank=false}={})=>{
    const candidates=[];
    for(let i=right(a)+1;i<=right(a)+4;i++){
      const c=byAddress.get(colName(i)+a.row);
      if(!c||!visible({row:a.row,column:i}))continue;
      if(value(c).trim())return c;
      candidates.push(c);
    }
    return blank&&candidates.length===1&&cellAddress(candidates[0].getAttribute('r'))?.column===right(a)+1?candidates[0]:null;
  };
  const fields=[];
  for(const label of cells){
    const address=cellAddress(label.getAttribute('r'));
    if(!visible(address)||!writable(label))continue;
    const raw=value(label).trim();
    const m=/^(лечащий\s+врач|леч\.\s*врач|врач|ф\.?\s*и\.?\s*о\.?\s+лечащего\s+врача|ф\.?\s*и\.?\s*о\.?\s+врача)(?=$|[\s:：–—])([\s:：–—]*)(.*)$/iu.exec(raw);
    if(!m)continue;
    const explicit=/лечащ|^леч\./iu.test(m[1]);
    let first=label,tail=null,prefix=m[1]+m[2],doctor=normalizePlanPhysician(m[3]);
    if(!doctor){
      if(m[3]){
        if(!/^\p{Lu}[\p{L}-]+$/u.test(m[3]))continue;
        tail=adjacent(address);
        if(!writable(tail))continue;
        doctor=normalizePlanPhysician(m[3]+' '+value(tail));
        if(!doctor)continue;
      }else{
        first=adjacent(address,{blank:true});prefix='';
        if(!writable(first))continue;
        const text=value(first).trim();
        if(!text){if(!explicit)continue;doctor='';}
        else{
          doctor=normalizePlanPhysician(text);
          if(!doctor&&/^\p{Lu}[\p{L}-]+$/u.test(text)){
            tail=adjacent(cellAddress(first.getAttribute('r')));
            if(writable(tail))doctor=normalizePlanPhysician(text+' '+value(tail));
          }
          if(!doctor)continue;
        }
      }
    }
    fields.push({first,tail,prefix,doctor,explicit});
  }
  const explicit=fields.filter(f=>f.explicit),eligible=explicit.length?explicit:fields;
  return eligible.length===1?eligible[0]:null;
}
export function readPlanPhysician(bytes){
  try{const plan=inspect(bytes,{allowReversed:true,allowPlaceholder:true});const field=physicianField(plan);return field?{doctor:field.doctor}:null;}catch{return null;}
}
export function updatePlanPhysician(bytes,value){
  const desired=normalizePlanPhysician(value);
  if(!desired)throw Error('Invalid treating physician');
  const plan=inspect(bytes,{allowReversed:true,allowPlaceholder:true}),field=physicianField(plan);
  if(!field)throw Error('Unconfirmed physician field');
  if(field.doctor===desired)return bytes;
  const write=(cell,text)=>{
    const inline=plan.document.createElementNS(SHEET,'is'),t=plan.document.createElementNS(SHEET,'t');
    t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');
    t.appendChild(plan.document.createTextNode(text));inline.appendChild(t);
    const previous=list(cell,'v')[0]||list(cell,'is')[0];
    if(previous)cell.replaceChild(inline,previous);else cell.appendChild(inline);
    cell.setAttribute('t','inlineStr');
  };
  const [surname,...rest]=desired.split(' ');
  write(field.first,field.prefix+(field.tail?surname:desired));
  if(field.tail)write(field.tail,rest.join(' '));
  plan.zip.updateFile(plan.path,Buffer.from(new XMLSerializer().serializeToString(plan.document)));
  const next=plan.zip.toBuffer(),check=inspect(next,{allowReversed:true,allowPlaceholder:true});
  if(check.patient!==plan.patient||check.admission!==plan.admission||check.discharge!==plan.discharge||readPlanPhysician(next)?.doctor!==desired)throw Error('Physician verification failed');
  return next;
}

export function repairPlanPeriod(bytes,admission,discharge){
  if(!validIsoDate(admission)||!validIsoDate(discharge))return null;
  const days=(Date.parse(discharge)-Date.parse(admission))/86400000;
  if(days<0||days>90)return null;
  const repair={admission,discharge};
  let plan;
  try{plan=inspect(bytes,{repair});}catch{return null;}
  if(!plan.replacement)return null;
  try{return {patient:plan.patient,bytes:writePlanText(plan,plan.replacement,discharge)};}catch{return null;}
}

export function repairPlanSurname(bytes,{expectedPatient,surname,admission,discharge}){
  if(!/^\p{L}{5,}(?:-\p{L}{2,})*$/u.test(surname))return null;
  let plan;
  try{plan=inspect(bytes);}catch{return null;}
  if(plan.patient!==expectedPatient||plan.admission!==admission||plan.discharge!==discharge)return null;
  const original=/^\p{L}{5,}(?:-\p{L}{2,})*/u.exec(plan.patient)?.[0];
  if(!original||original.length===plan.patient.length)return null;
  const left=original.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const right=surname.toLocaleLowerCase('ru').replace(/ё/g,'е');
  let i=0;
  while(i<left.length&&i<right.length&&left[i]===right[i])i++;
  const sameLength=left.length===right.length;
  const oneChange=left!==right&&(sameLength?left.slice(i+1)===right.slice(i+1):
    left.length===right.length+1?left.slice(i+1)===right.slice(i):
    right.length===left.length+1&&left.slice(i)===right.slice(i+1));
  if(!oneChange)return null;
  const patient=(original===original.toLocaleUpperCase('ru')?surname.toLocaleUpperCase('ru'):surname)+plan.patient.slice(original.length);
  const updated=writePlanText({...plan,dates:plan.identityCell,patient,separate:false},patient,discharge);
  return {bytes:updated,patient};
}

export function updatePlanDischarge(bytes, date, {allowNative=false,allowReversed=false,allowPlaceholder=false}={}) {
  const plan = inspect(bytes,{allowReversed,allowPlaceholder});
  if (!validIsoDate(date) || date < plan.admission) throw new Error('Invalid discharge date');
  if (date === plan.discharge) return bytes;
  if(plan.admissionOnly)throw planError('missingPlanFields','Missing separate discharge field');
  // A separate discharge field can preserve its native date/time representation.
  if(plan.separate){
    const cell=plan.dates,raw=list(cell,'v')[0]?.textContent||'',type=cell.getAttribute('t');
    if(plan.match){
      const [,prefix,original,time,,, ,suffix]=plan.match;
      const formatted=/^\d{4}-\d{2}-\d{2}$/.test(original)?date:date.split('-').reverse().join(original.includes('/')?'/':'.');
      return writePlanText(plan,prefix+formatted+time+suffix,date);
    }
    if(raw){
      if(!allowNative)throw planError('nativeDateReadOnly','Native plan date cell is read-only');
      let replacement;
      if(type==='d')replacement=date+raw.slice(10);
      else{
        const epoch1904=['1','true'].includes(list(plan.workbook,'workbookPr')[0]?.getAttribute('date1904'));
        const serial=Math.round((Date.parse(date)-Date.UTC(epoch1904?1904:1899,epoch1904?0:11,epoch1904?1:30))/86400000);
        const fraction=raw.includes('.')?raw.slice(raw.indexOf('.')):'';
        replacement=String(serial)+fraction;
      }
      list(cell,'v')[0].textContent=replacement;
      return verifyUpdatedPlan(plan,date);
    }
    // Only an explicitly labelled existing empty discharge cell is writable.
    return writePlanText(plan,date.split('-').reverse().join('.'),date);
  }
  // Reading a native date is safe; do not replace its numeric/date representation with text.
  if(!plan.match&&!allowNative)throw planError('nativeDateReadOnly','Native plan date cell is read-only');
  const raw=list(plan.dates,'v')[0]?.textContent||'';
  if(!plan.match && !(/^\d+$/.test(raw)||/^\d{4}-\d{2}-\d{2}$/.test(raw)))
    throw planError('nativeDateWithTime','Native date with time is not supported for writing');
  const [, prefix, start, startTime, separator, , endTime, suffix] = plan.match||
    ['', '',plan.admission.split('-').reverse().join('.'),'','–','','',''];
  const end=plan.match?.[5]||start;
  const formatted=/^\d{4}-\d{2}-\d{2}$/.test(end)?date:date.split('-').reverse().join(end.includes('/')?'/':'.');
  const replacement = prefix+start+startTime+(separator || '–')+formatted+(endTime || '')+suffix;
  return writePlanText(plan,replacement,date);
}
function writePlanText(plan,replacement,date){
  // Own the replacement string in this cell. The original shared string may be used elsewhere.
  const inline = plan.document.createElementNS(SHEET, 'is');
  const t = plan.document.createElementNS(SHEET, 't');
  t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
  t.appendChild(plan.document.createTextNode(replacement));
  inline.appendChild(t);
  const previous = list(plan.dates, 'v')[0] || list(plan.dates, 'is')[0];
  if(previous)plan.dates.replaceChild(inline,previous);
  else if(plan.separate&&!plan.discharge)plan.dates.appendChild(inline);
  else throw planError('missingPlanFields','Missing plan date cell value');
  plan.dates.setAttribute('t', 'inlineStr');
  return verifyUpdatedPlan(plan,date);
}
function verifyUpdatedPlan(plan,date){
  plan.zip.updateFile(plan.path, Buffer.from(new XMLSerializer().serializeToString(plan.document)));
  const updated = plan.zip.toBuffer();
  const check = readPlanDates(updated);
  if (check.admission !== plan.admission || check.discharge !== date || check.patient !== plan.patient)
    throw new Error('Plan date verification failed');
  return updated;
}
