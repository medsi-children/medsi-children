import {displayPhysician} from './doctors-local-physician.mjs';
import {createHash,createHmac} from 'node:crypto';
import {posix} from 'node:path';
import AdmZip from 'adm-zip';
import {DOMParser} from '@xmldom/xmldom';
import {createDoctorsDisk,validDiskRoot,directDiskChild,diskVersion,verifyDiskBytes,excludedPlanSegment} from './doctors-disk.mjs';
import {readPlanClinicalSummary,readPlanTotalKopecks,validIsoDate} from './doctors-xlsx.mjs';
import {hospitalizationFolderMonth} from './doctors-disk-read.mjs';
import {createDoctorNameMatcher,patientNameOptions,folderSurnameOptions,doctorNameOptions} from './doctors-names.mjs';

export const DOCUMENT_TYPES=Object.freeze([
  ['intake','Первичный осмотр'],['orders','Лист назначений'],['plan','План обследования и лечения'],
  ['final','Итоговый план'],['round','Обход профессора']
]);
const WORD='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const SHEET='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const children=(el,tag)=>Array.from(el?.childNodes||[]).filter(n=>n.nodeType===1&&(!tag||n.localName===tag));
const descendants=(el,tag,ns)=>Array.from(el?.getElementsByTagNameNS(ns,tag)||[]);
const field=(el,key)=>el?.getAttributeNS(WORD,key)||el?.getAttribute('w:'+key)||'';
const MAX_FILES=24;
const MAX_TEXT=350_000;
const docError=()=>Error('Unsupported medical document');
const historicalExcluded=name=>excludedPlanSegment(name)||/^(?:истории болезни|check up|scan|промты|больничные|лн|общие документы|список пациентов|медицинские документы)$/iu.test(name.trim());
const historicalRootExcluded=name=>historicalExcluded(name)||/^(?:госпитализаци[яи]|архив|старые)(?:\s+.*)?$/iu.test(name.trim());
function displayHistoricalName(value){
  const [parts]=doctorNameOptions(value);
  return parts?.map(word=>word.split('-').map(part=>part.charAt(0).toLocaleUpperCase('ru')+part.slice(1)).join('-')).join(' ')||null;
}
const kindOf=name=>{
  if(/план/iu.test(name)&&/итог/iu.test(name))return 'final';
  if(/план/iu.test(name)&&(/\.xlsx$/iu.test(name)||/обслед|лечен|предв|^план[ ._]/iu.test(name)))return 'plan';
  if(/лист.*назначен|назначен.*лист/iu.test(name))return 'orders';
  if(/первичн.*осмотр|осмотр.*первичн/iu.test(name))return 'intake';
  if(/(?:обход|заключени|консультаци|осмотр|отч[её]т).*проф|проф.*(?:обход|заключени|консультаци|осмотр|отч[её]т)/iu.test(name))return 'round';
  return null;
};
function safeZip(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length>16*1024*1024)throw docError();
  const zip=new AdmZip(bytes),entries=zip.getEntries();
  if(entries.length>1500||entries.reduce((n,e)=>n+e.header.size,0)>40*1024*1024)throw docError();
  return zip;
}
function xml(zip,path){
  const entry=zip.getEntry(path);
  if(!entry||entry.header.size>12*1024*1024)throw docError();
  const raw=entry.getData().toString('utf8');
  if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw docError();
  const doc=new DOMParser({onError:()=>{throw docError();}}).parseFromString(raw,'application/xml');
  if(!doc.documentElement||doc.getElementsByTagName('parsererror').length)throw docError();
  return doc;
}
function paragraph(el){
  let text='';
  // Preserve current document text, line breaks and tabs, not deleted revisions.
  function visit(n){
    for(const c of children(n)){
      if(['del','moveFrom','instrText','drawing','pict','object'].includes(c.localName))continue;
      if(c.namespaceURI===WORD&&c.localName==='t')text+=c.textContent;
      else if(c.namespaceURI===WORD&&c.localName==='tab')text+='\t';
      else if(c.namespaceURI===WORD&&['br','cr'].includes(c.localName))text+='\n';
      else visit(c);
    }
  }
  visit(el);
  const props=children(el,'pPr')[0],style=field(children(props,'pStyle')[0],'val');
  const boldRuns=children(el,'r').filter(r=>descendants(r,'t',WORD).some(t=>t.textContent.trim()));
  const isBold=r=>children(children(r,'rPr')[0],'b').some(b=>!['0','false','off'].includes(field(b,'val')));
  const allBold=boldRuns.length&&boldRuns.every(isBold);
  let prefix='';
  for(const run of boldRuns){if(!isBold(run))break;prefix+=descendants(run,'t',WORD).map(n=>n.textContent).join('');}
  const headingPrefix=(!allBold&&prefix.trim().length>2&&prefix.length<140&&text.startsWith(prefix)&&/[.:]\s*$/.test(prefix))?prefix:null;
  return {kind:'paragraph',text,heading:/heading|заголовок|title/iu.test(style)||Boolean(allBold&&text.length<140),...(headingPrefix?{headingPrefix}:{})};
}
function docxTable(el){
  const rows=[],active=new Map();
  for(const tr of children(el,'tr')){
    let column=0;
    const row=[],next=new Map();
    for(const tc of children(tr,'tc')){
      const props=children(tc,'tcPr')[0],span=Math.max(1,Math.min(128,Number(field(children(props,'gridSpan')[0],'val'))||1));
      const vm=children(props,'vMerge')[0],value=children(tc).filter(x=>x.localName==='p').map(p=>paragraph(p).text).join('\n');
      if(children(tc,'tbl').length)throw docError(); // never silently omit a nested clinical table
      const previous=active.get(column);
      if(vm&&field(vm,'val')!=='restart'&&previous&&!value.trim()&&previous.colSpan===span){previous.rowSpan++;next.set(column,previous);}
      else{const cell={text:value,colSpan:span,rowSpan:1};row.push(cell);if(vm)next.set(column,cell);}
      column+=span;
      if(column>128)throw docError();
    }
    active.clear();for(const [k,v] of next)active.set(k,v);
    rows.push(row);
    if(rows.length>1500)throw docError();
  }
  return {kind:'table',rows};
}
function wordDocument(zip){
  const body=descendants(xml(zip,'word/document.xml'),'body',WORD)[0];
  if(!body)throw docError();
  const blocks=[];
  for(const node of children(body)){
    if(node.namespaceURI!==WORD)continue;
    if(node.localName==='p'){const block=paragraph(node);if(block.text.trim())blocks.push(block);}
    else if(node.localName==='tbl')blocks.push(docxTable(node));
    // Word content controls may contain clinically meaningful text.
    else if(node.localName==='sdt'){
      for(const content of children(node,'sdtContent'))for(const item of children(content)){
        if(item.localName==='p'){const block=paragraph(item);if(block.text.trim())blocks.push(block);}
        else if(item.localName==='tbl')blocks.push(docxTable(item));
      }
    }
  }
  if(descendants(body,'drawing',WORD).length||descendants(body,'pict',WORD).length)blocks.push({kind:'notice',text:'Графические элементы документа доступны в оригинале.'});
  return blocks;
}
function coordinate(ref){const m=/^([A-Z]{1,3})([1-9]\d*)$/.exec(ref||'');if(!m)return null;return [Number(m[2]),[...m[1]].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)];}
function sheetBlocks(zip){
  const workbook=xml(zip,'xl/workbook.xml'),rels=xml(zip,'xl/_rels/workbook.xml.rels');
  const links=new Map(Array.from(rels.documentElement.childNodes).filter(n=>n.nodeType===1&&n.getAttribute('TargetMode')!=='External').map(n=>[n.getAttribute('Id'),n.getAttribute('Target')]));
  const strings=zip.getEntry('xl/sharedStrings.xml')?descendants(xml(zip,'xl/sharedStrings.xml'),'si',SHEET).map(si=>descendants(si,'t',SHEET).map(n=>n.textContent).join('')):[];
  let styles=[],formats=new Map();
  if(zip.getEntry('xl/styles.xml')){
    const root=xml(zip,'xl/styles.xml');
    styles=children(descendants(root,'cellXfs',SHEET)[0],'xf').map(n=>Number(n.getAttribute('numFmtId')));
    formats=new Map(descendants(root,'numFmt',SHEET).map(n=>[Number(n.getAttribute('numFmtId')),n.getAttribute('formatCode')]));
  }
  const epoch1904=['1','true'].includes(descendants(workbook,'workbookPr',SHEET)[0]?.getAttribute('date1904'));
  const out=[],sheets=descendants(workbook,'sheet',SHEET);
  if(sheets.length>12)throw docError();
  for(const sheet of sheets){
    // Hidden worksheet data is not part of the visible original document.
    if(sheet.getAttribute('state')&&sheet.getAttribute('state')!=='visible')continue;
    const target=links.get(sheet.getAttributeNS(REL,'id'));
    if(!target)throw docError();
    const path=target.startsWith('/')?target.slice(1):posix.normalize(posix.join('xl',target));
    if(!/^xl\/worksheets\/[^/]+\.xml$/.test(path))throw docError();
    const data=xml(zip,path),cells=new Map(),merge=new Map(),covered=new Set();
    let maxRow=0,maxCol=0;
    const hiddenRows=new Set(descendants(data,'row',SHEET).filter(n=>['1','true'].includes(n.getAttribute('hidden'))).map(n=>Number(n.getAttribute('r'))));
    const hiddenCols=descendants(data,'col',SHEET).filter(n=>['1','true'].includes(n.getAttribute('hidden'))).map(n=>[Number(n.getAttribute('min')),Number(n.getAttribute('max'))]);
    for(const c of descendants(data,'c',SHEET)){
      const rc=coordinate(c.getAttribute('r'));if(!rc)continue;
      const [r,col]=rc;if(hiddenRows.has(r)||hiddenCols.some(([a,b])=>col>=a&&col<=b))continue;
      const t=c.getAttribute('t'),raw=descendants(c,'v',SHEET)[0]?.textContent??'';
      let value=t==='s'?strings[Number(raw)]??'':t==='inlineStr'?descendants(c,'t',SHEET).map(n=>n.textContent).join(''):raw;
      const formula=descendants(c,'f',SHEET)[0];
      if(formula&&raw==='')value='='+formula.textContent;
      if(t==='b')value=raw==='1'?'TRUE':'FALSE';
      const style=styles[Number(c.getAttribute('s')||0)],format=formats.get(style)||'';
      if((!t||t==='n')&&raw!==''&&!formula&&/^\d+(?:\.\d+)?$/.test(raw)&&
        ([14,15,16,17,22].includes(style)||/d{1,4}[^a-z]*m{1,4}[^a-z]*y{2,4}/iu.test(format))){
        const date=new Date(Date.UTC(epoch1904?1904:1899,epoch1904?0:11,epoch1904?1:30)+Math.floor(Number(raw))*86400000);
        if(Number.isFinite(+date))value=date.toISOString().slice(0,10).split('-').reverse().join('.');
      }
      if(!value)continue;
      if(r>1500||col>128)throw docError();
      maxRow=Math.max(maxRow,r);maxCol=Math.max(maxCol,col);cells.set(r+':'+col,value);
    }
    for(const m of descendants(data,'mergeCell',SHEET)){
      const [a,b]=m.getAttribute('ref').split(':').map(coordinate);if(!a||!b)continue;
      if(!cells.has(a.join(':')))continue;
      if(b[0]>1500||b[1]>128)throw docError();
      maxRow=Math.max(maxRow,b[0]);maxCol=Math.max(maxCol,b[1]);
      merge.set(a.join(':'),[b[0]-a[0]+1,b[1]-a[1]+1]);
      for(let r=a[0];r<=b[0];r++)for(let c=a[1];c<=b[1];c++)if(r!==a[0]||c!==a[1]){if(cells.has(r+':'+c))throw docError();covered.add(r+':'+c);}
    }
    if(maxRow*maxCol>35000)throw docError();
    if(!maxRow)continue;
    const rows=[];
    for(let r=1;r<=maxRow;r++){
      const row=[];
      for(let c=1;c<=maxCol;c++){
        const key=r+':'+c;if(covered.has(key))continue;
        const [rowSpan,colSpan]=merge.get(key)||[1,1];
        row.push({text:cells.get(key)||'',rowSpan,colSpan});
      }
      rows.push(row);
    }
    out.push({kind:'table',title:sheet.getAttribute('name'),rows});
  }
  return out;
}
export function readMedicalDocument(bytes,extension){
  const zip=safeZip(bytes),blocks=extension==='docx'?wordDocument(zip):extension==='xlsx'?sheetBlocks(zip):[];
  if(!blocks.length||JSON.stringify(blocks).length>MAX_TEXT)throw docError();
  return blocks;
}
const entries=blocks=>blocks.flatMap(b=>b.kind==='paragraph'?[b.text]:b.kind==='table'?b.rows.flatMap(row=>row.map(c=>c.text)):[]).flatMap(text=>String(text).split('\n'));
function normalizedName(value){
  const text=String(value||'').trim();
  // Preserve the dots, otherwise a legitimate surname and initials is
  // truncated to a one-letter given name that the shared matcher rejects.
  const initials=/^([\p{L}-]{2,})[ \t]+(\p{L})\s*\.\s*(?:(\p{L})\s*\.)?/u.exec(text);
  if(initials)return initials[1]+' '+initials[2]+'.'+(initials[3]?' '+initials[3]+'.':'');
  return text.match(/^([\p{L}-]+(?:[ \t]+[\p{L}-]+){1,2})/u)?.[1]||'';
}
function namesFrom(lines){
  const found=[];
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    if(/^(?:ф\s*\.?\s*и\s*\.?\s*о\s*\.?|фио)\s+(?:лечащего\s+врача|врача|родителя|представителя|специалиста)(?=$|[\s:：–—-])/iu.test(line))continue;
    const field=/^(?:ф\s*\.?\s*и\s*\.?\s*о\s*\.?|фамилия,?\s*имя,?\s*отчество)(?:\s+(?:пациента|реб[ёе]нка|больного))?\s*[:–—-]?\s*(.*)$/iu.exec(line);
    const marked=/^пациент(?:ка)?\s*[:–—-]\s*(.*)$/iu.exec(line);
    const capital=/^пациент(?:ка)?\s+([А-ЯЁ][а-яё-]+\s+[А-ЯЁ][а-яё-]+(?:\s+[А-ЯЁ][а-яё-]+)?)(?:[,.\s]|$)/u.exec(line);
    const alone=/^пациент(?:ка)?$/iu.test(line);
    const value=(field?.[1]||marked?.[1]||capital?.[1]||(field||marked||alone?lines[i+1]:null));
    const name=normalizedName(value);if(name)found.push(name);
  }
  return [...new Set(found)];
}
const rawDatesIn=text=>[...String(text).matchAll(/(?<!\d)(?:(\d{1,2})[./](\d{1,2})[./](\d{4})|(\d{4})-(\d{2})-(\d{2}))(?!\d)/gu)]
 .map(m=>m[4]?[m[4],m[5],m[6]].join('-'):[m[3],m[2].padStart(2,'0'),m[1].padStart(2,'0')].join('-'));
const datesIn=text=>rawDatesIn(text).filter(validIsoDate);
// An order sheet is a source document in the uniquely matched patient folder,
// not a statement that its prescriptions belong to the present admission.
// The table header supplies its visible period; never use the birth date.
function orderPeriod(blocks){
  const found=[];let hasHeader=false;
  for(const block of blocks.slice(0,45))if(block.kind==='table'){
    for(const row of block.rows.slice(0,5))if(row.some(c=>/препарат\s*[/\\]?\s*дата/iu.test(c.text))){
      hasHeader=true;found.push(...row.flatMap(c=>rawDatesIn(c.text)));
    }
  }
  return {hasHeader,dates:[...new Set(found.filter(validIsoDate))].sort()};
}
// Only an explicitly labelled ward in the form heading counts. Never treat a
// medication, dose, birth date, text in the treatment history or filename as a ward.
export function orderRoomNumber(blocks){
  const values=new Set();let unclear=false;
  const label=/(?:^|[\s;,(])(?:№\s*палаты|палата|номер\s+палаты|пал\.\s*№)(?!\p{L})\s*(?:№|N[оo]?\.?)?\s*[:：–—-]?\s*/giu;
  const numeric=/^([1-9]\d{0,3})(?=$|\s|[,;.)])/u;
  function scan(cells){
    for(let i=0;i<cells.length;i++){
      const text=String(cells[i]||'').trim();
      for(const match of text.matchAll(label)){
        const suffix=text.slice(match.index+match[0].length).trim();
        const value=suffix||String(cells[i+1]||'').trim();
        const parsed=numeric.exec(value);
        if(!parsed||/^\d+\s*(?:[.,;/–—-]|или|и)\s*\d/iu.test(value)||/^\d+\s+\d/u.test(value))unclear=true;
        else values.add(parsed[1]);
      }
    }
  }
  for(const block of blocks.slice(0,20)){
    if(block.kind==='paragraph')scan(block.text.split('\n'));
    else if(block.kind==='table'){
      for(const row of block.rows.slice(0,7)){
        if(row.some(c=>/препарат\s*[/\\]?\s*дата/iu.test(c.text)))return !unclear&&values.size===1?[...values][0]:null;
        scan(row.map(c=>c.text));
      }
    }
  }
  return null;
}
export function latestOrderRoom(results,admission,today){
  if(!validIsoDate(admission)||!validIsoDate(today)||admission>today)return null;
  let latest='',rooms=[];
  for(const item of results){
    if(item.metadata.type!=='orders')continue;
    if(item.ordersFolderVerified!==true)return null;
    const {dates}=orderPeriod(item.doc.blocks);
    // Without actual document dates we cannot establish which sheet supersedes it.
    if(!dates.length)return null;
    const date=dates.filter(d=>d>=admission&&d<=today).at(-1);
    if(!date||date<latest)continue;
    if(date>latest){latest=date;rooms=[];}
    rooms.push(orderRoomNumber(item.doc.blocks));
  }
  return rooms.length&&rooms[0]&&rooms.every(room=>room===rooms[0])?rooms[0]:null;
}
function wordDates(blocks){
  const found=[];
  for(const [index,b] of blocks.slice(0,45).entries()){
    if(b.kind==='paragraph'){
      // A single Word paragraph can contain explicit line breaks between the
      // visit date and the birth date. Never interpret the latter as a visit.
      for(const value of b.text.split('\n')){
        const line=value.trim();
        if(/^дата\s*(?:осмотра|обследования|обхода|консультации|посещения|проведения|поступления|:)/iu.test(line)&&!/^дата\s*рождения/iu.test(line))found.push(...datesIn(line));
        else if(/^(?:обход\s+профессора|первичный.*осмотр)/iu.test(line))found.push(...datesIn(line));
        else if(index<8&&/^\d{1,2}[./]\d{1,2}[./]\d{4}(?:\s+(?:в\s*)?\d{1,2}:\d{2})?\s*$/u.test(line))found.push(...datesIn(line));
      }
    }else{
      for(const row of b.rows.slice(0,7))if(row.some(c=>/^дата\s*(?:осмотра|обхода|обследования|:)/iu.test(c.text)))found.push(...row.filter(c=>!/(?:дата\s*рождения|г\.\s*р\.)/iu.test(c.text)).flatMap(c=>datesIn(c.text)));
    }
  }
  return [...new Set(found)].sort();
}
function treatingDoctor(blocks,kind,{explicitOnly=false}={}){
  if(!['intake','plan','final','round'].includes(kind))return null;
  const plan=['plan','final'].includes(kind);
  const sheets=plan?blocks.filter(b=>b.kind==='table'&&/^детский\s+стационар$/iu.test(b.title?.trim()||'')):[];
  // The standard plan sheet is authoritative; otherwise use the sole visible
  // sheet with the explicit patient identity field, not unrelated worksheets.
  const relevant=plan?(sheets.length?sheets:blocks.filter(b=>b.kind==='table'&&b.rows.some(row=>row.some(c=>/^(?:ф\.?\s*и\.?\s*о\.?\s*(?:пациента|реб[её]нка)?|фамилия,?\s*имя,?\s*отчество(?: пациента)?)(?:\s*[,;]\s*возраст)?\s*:?$/iu.test(c.text.trim()))))):blocks;
  if(plan&&relevant.length!==1)return null;
  const explicit=new Map(),generic=new Map();
  const lines=text=>String(text).split('\n').map(s=>s.trim()).filter(Boolean);
  const name=value=>{
    const candidate=String(value||'').trim().replace(/\s+/gu,' ');
    if(candidate.length>100||/^(?:врач|профессор|невролог|психолог|психиатр|педиатр|консультант|специалист|заведующ\p{L}*|лечащ\p{L}*|пациент\p{L}*)(?=$|\s|[-–—])/iu.test(candidate))return null;
    if(!/^[\p{L}-]{2,}\s+(?:(?:\p{L}\s*\.\s*){1,2}|[\p{L}-]{2,}(?:\s+[\p{L}-]{2,})?)$/u.test(candidate))return null;
    return candidate;
  };
  function scan(row){
    for(let i=0;i<row.length;i++){
      const match=/^(лечащий\s+врач|леч\.\s*врач|врач|ф\.?\s*и\.?\s*о\.?\s+лечащего\s+врача|ф\.?\s*и\.?\s*о\.?\s+врача)(?=$|[\s:：–—])\s*[:：–—]?\s*(.*)$/iu.exec(row[i]);
      if(!match)continue;
      const labelled=/лечащ|^леч\./iu.test(match[1]);
      if(!labelled&&(kind==='round'||explicitOnly))continue;
      // The form may place its value in a separate Excel cell with blank
      // spacer columns. Never scan into another row or past nonempty text.
      const nextNonempty=start=>{
        const limit=Math.min(row.length,start+(plan?4:1));
        for(let j=start;j<limit;j++)if(row[j])return j;
        return -1;
      };
      const index=match[2]?i:nextNonempty(i+1);
      const raw=match[2]||(index>=0?row[index]:'');
      const tailIndex=index>=0?nextNonempty(index+1):-1;
      const candidate=name(raw)||(/^[\p{L}-]{2,}$/u.test(raw)&&tailIndex>=0?name(raw+' '+row[tailIndex]):null);
      if(candidate&&(!plan||labelled||/^\p{Lu}[\p{L}-]+\s+\p{Lu}/u.test(candidate))){const group=labelled?explicit:generic,key=candidate.toLocaleLowerCase('ru').replace(/\.\s*/gu,'.');if(!group.has(key))group.set(key,candidate);}
    }
  }
  let paragraphs=[];
  const flush=()=>{scan(paragraphs);paragraphs=[];};
  for(const block of relevant){
    if(block.kind==='paragraph')paragraphs.push(...lines(block.text));
    else{flush();if(block.kind==='table')for(const row of block.rows)scan(row.flatMap(c=>lines(c.text).length?lines(c.text):['']));}
  }
  flush();
  // A conflicting label is not a reliable attribution.
  return explicit.size===1?[...explicit.values()][0]:explicit.size?null:generic.size===1?[...generic.values()][0]:null;
}
function owner(name,patient,patients,matcher,folder){
  const matches=patients.filter(p=>matcher.matchesOptions(name,[...patientNameOptions(p),...folderSurnameOptions(folder,patientNameOptions(p))]));
  return matches.length===1&&matches[0].id===patient.id;
}
const within=(date,start,end)=>validIsoDate(date)&&date>=start&&date<=end;
function endDate(admission,discharge){
  if(validIsoDate(discharge)&&discharge>=admission)return discharge;
  return new Date(Date.parse(admission)+90*86400000).toISOString().slice(0,10);
}
export function verifyMedicalDocument({bytes,file,kind,patient,patients,matcher,folder,admission,discharge,historical=false,verifiedOwner=false}){
  const extension=file.name.split('.').at(-1).toLowerCase();
  if(!['docx','xlsx'].includes(extension)||(!historical&&!validIsoDate(admission)))return null;
  let blocks;
  try{blocks=readMedicalDocument(bytes,extension);}catch{return null;}
  if(extension==='xlsx'){
    if(!['plan','final'].includes(kind))return null;
    let summary;try{summary=readPlanClinicalSummary(bytes,{allowReversed:true});}catch{return null;}
    if((!historical||validIsoDate(admission))&&summary.admission!==admission||!owner(summary.patient,patient,patients,matcher,folder))return null;
    return {blocks,date:summary.admission,doctor:treatingDoctor(blocks,kind),extension,dateKind:'admission',...(historical?{ownerName:summary.patient}:{}),totalKopecks:readPlanTotalKopecks(bytes,{preliminary:kind==='plan'})};
  }
  if(['plan','final'].includes(kind))return null;
  const lines=entries(blocks),names=namesFrom(lines);
  if(names.some(name=>!owner(name,patient,patients,matcher,folder)))return null;
  if(kind==='orders'){
    // Unlabelled order sheets are accepted only in the independently and
    // uniquely identified folder. Do not ignore a malformed identity label.
    const folderOwners=patients.filter(p=>matcher.matchesOptions(folder,patientNameOptions(p)));
    if(folderOwners.length!==1||folderOwners[0].id!==patient.id)return null;
    if(historical&&!verifiedOwner&&!names.length)return null;
    if(!names.length&&lines.some(line=>/^(?:ф\s*\.?\s*и\s*\.?\s*о\s*\.?|фамилия,?\s*имя,?\s*отчество|пациент(?:ка)?)(?:\s|[:–—.\-]|$)/iu.test(line.trim())&&!/^(?:ф\s*\.?\s*и\s*\.?\s*о\s*\.?|фио)\s+(?:лечащего\s+врача|врача|родителя|представителя|специалиста)(?=$|[\s:：–—-])/iu.test(line.trim())))return null;
    const period=orderPeriod(blocks);
    if(!period.hasHeader)return null;
    const fileDate=[file.modified,file.created].map(stamp=>String(stamp||'').slice(0,10)).find(validIsoDate)||'';
    return {blocks,date:period.dates[0]||fileDate,doctor:null,extension,dateKind:period.dates.length?'period':'file',...(historical&&names.length?{ownerName:names[0]}:{})};
  }
  if(!names.length)return null;
  const dates=wordDates(blocks);
  if(historical&&!validIsoDate(admission)){
    const date=dates.length===1?dates[0]:null;
    return {blocks,date,doctor:treatingDoctor(blocks,kind),extension,dateKind:'document',...(historical?{ownerName:names[0]}:{})};
  }
  const end=endDate(admission,discharge);
  // Some professor notes contain only the patient's birth date, not the
  // encounter date. Use two agreeing current-course file timestamps only
  // for those notes, clearly label the displayed date as the FILE date.
  if(!dates.length&&['round','intake'].includes(kind)){
    const created=String(file.created||'').slice(0,10),modified=String(file.modified||'').slice(0,10);
    if(within(modified,admission,end)&&(within(created,admission,end)||hospitalizationFolderMonth(file.path)===admission.slice(0,7)))
      return {blocks,date:modified,doctor:treatingDoctor(blocks,kind),extension,dateKind:'file',...(historical?{ownerName:names[0]}:{})};
    return null;
  }
  if(!dates.length||!dates.some(d=>within(d,admission,end)))return null;
  if(dates.some(d=>!within(d,admission,end)))return null;
  return {blocks,date:dates.find(d=>within(d,admission,end)),doctor:treatingDoctor(blocks,kind),extension,dateKind:'document',...(historical?{ownerName:names[0]}:{})};
}
const orderFileTimes=item=>item.versionTimes||item.file;
function orderFreshness(item){
  const file=orderFileTimes(item),modified=Date.parse(file.modified),created=Date.parse(file.created);
  return Number.isFinite(modified)?modified:created;
}
function compareOrderVersions(a,b){
  const first=orderFreshness(a),second=orderFreshness(b);
  if(Number.isFinite(first)&&Number.isFinite(second)&&first!==second)return second-first;
  if(Number.isFinite(first)!==Number.isFinite(second))return Number.isFinite(second)?1:-1;
  const ac=Date.parse(orderFileTimes(a).created),bc=Date.parse(orderFileTimes(b).created);
  if(Number.isFinite(ac)&&Number.isFinite(bc)&&ac!==bc)return bc-ac;
  return String(b.doc.date||'').localeCompare(String(a.doc.date||''));
}
// Sort the source documents newest first without discarding distinct clinical
// records, even with identical dates. For byte-identical copies, retain the
// newest copy only when its timestamps allow a reliable comparison.
function latestOrderVersions(results){
  const groups=new Map(),selected=new Set();
  for(const result of results){
    if(result.metadata.type!=='orders')continue;
    const period=orderPeriod(result.doc.blocks);
    if(!period.hasHeader)continue;
    const key=result.contentHash||(/^[a-f0-9]{64}$/.test(result.version)?result.version:'');
    if(!key){selected.add(result);continue;}
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(result);
  }
  for(let group of groups.values()){
    const stamps=group.map(orderFreshness);
    if(stamps.every(Number.isFinite)){
      const max=Math.max(...stamps);
      group=group.filter((_,i)=>stamps[i]===max);
      const created=group.map(x=>Date.parse(orderFileTimes(x).created));
      if(created.every(Number.isFinite)){
        const latest=Math.max(...created);group=group.filter((_,i)=>created[i]===latest);
      }
    }
    for(const item of group)selected.add(item);
  }
  return [...selected].sort(compareOrderVersions);
}
// Shared selector with financial plan totals: creation date first, then
// modification date, only when every remaining candidate has that timestamp.
function latestVerifiedPlanResults(results,kind,ambiguous){
  if(ambiguous!==false)return null;
  let plans=results.filter(x=>x.metadata.type===kind);
  for(const key of ['created','modified']){
    const stamps=plans.map(x=>Date.parse(x.file[key]));
    if(stamps.length&&stamps.every(Number.isFinite)){const latest=Math.max(...stamps);plans=plans.filter((_,i)=>stamps[i]===latest);}
  }
  return plans;
}
function ambiguousPlanFiles(files,results,kind){
  const verified=results.filter(item=>item.metadata.type===kind);
  return files.some(file=>file.kind===kind&&!verified.some(item=>item.file.path===file.path)&&
    !verified.some(item=>{
      for(const field of ['created','modified']){
        const a=Date.parse(file[field]),b=Date.parse(item.file[field]);
        if(!Number.isFinite(a)||!Number.isFinite(b))return false;
        if(a!==b)return a<b;
      }
      return false;
    }));
}
function visibleResults(saved){
  const ids=new Set(saved.view.types.flatMap(type=>type.documents||[]).map(doc=>doc.id));
  return saved.results.filter(x=>ids.has(x.metadata.id));
}
export function createDoctorsDocuments({env,listPatients,listActivePatients=listPatients,nameVariants,diskRead,getPatientDates,disk,persistence=null,physicianStore=null,now=Date.now}){
  const root=env.DOCTORS_DISK_ROOT,source=validDiskRoot(root)&&(disk||(env.DOCTORS_DISK_TOKEN?createDoctorsDisk(env.DOCTORS_DISK_TOKEN):null));
  // Clinical content stays in a bounded process cache and optional encrypted
  // disposable PostgreSQL snapshots. Only background work reads Disk.
  const cache=new Map(),pending=new Map(),queued=new Set(),retryAt=new Map(),secret=env.NEXT_SESSION_SECRET;
  const interval=Math.min(900000,Math.max(60000,Number(env.DOCTORS_DOCUMENT_INTERVAL_MS)||300000));
  const maxAge=interval*3,maxBytes=48*1024*1024;
  let timer=null,stopped=true,sweep=null,cacheBytes=0;
  let rootListing=null,rootExpires=0,rootPending=null;
  let latestMatcher=createDoctorNameMatcher([]),hydrating=null;
  const enabled=Boolean(source&&secret);
  function id(patient,file,version){return createHmac('sha256',secret).update(JSON.stringify([patient.id,patient.episode,file.path,version])).digest('base64url');}
  const fingerprint=value=>createHmac('sha256',secret).update(JSON.stringify(value)).digest('hex');
  const identity=patient=>fingerprint([patient.id,patient.episode,patient.childName,patient.registryName||'']);
  function matchesPatient(matcher,patient,other){return [patient.childName,patient.registryName].filter(Boolean).some(value=>matcher.matchesOptions(value,patientNameOptions(other)))||[other.childName,other.registryName].filter(Boolean).some(value=>matcher.matchesOptions(value,patientNameOptions(patient)));}
  function forget(key){const old=cache.get(key);if(old){cacheBytes-=old.size;cache.delete(key);}}
  function store(key,entry){
    forget(key);
    // Re-derive names from already verified content, including durable cache
    // snapshots saved by an older parser; no Yandex Disk I/O is needed.
    if(entry.view.status==='ready'){
      for(const result of entry.results)result.doc.doctor=treatingDoctor(result.doc.blocks,result.metadata.type);
      // Re-select weekly versions even for an entry hydrated from the old parser.
      const orders=entry.view.types.find(type=>type.type==='orders');
      if(orders){
        orders.documents=latestOrderVersions(entry.results).map(x=>x.metadata);
        if(orders.documents.length)orders.status='available';
        else if(orders.status==='available')orders.status='unverified';
      }
      // Old cached plan authors must never become the roster physician.
      entry.view.doctor=null;
    }
    entry.size=Buffer.byteLength(JSON.stringify(entry.results));
    if(entry.size>maxBytes)return;
    for(const [k,v] of cache)if(v.expires<=now())forget(k);
    while(cache.size>=100||cacheBytes+entry.size>maxBytes)forget(cache.keys().next().value);
    cache.set(key,entry);cacheBytes+=entry.size;
  }
  async function publish(key,entry){
    store(key,entry);
    if(persistence&&cache.get(key)===entry)try{await persistence.save(key,entry);}catch{console.warn('MEDSI_DOCUMENT_CACHE_SAVE_UNAVAILABLE');}
  }
  async function hydrate(){
    if(!persistence)return;
    if(!hydrating)hydrating=(async()=>{
      try{
        const [entries,variants]=await Promise.all([persistence.load(),nameVariants?.list()||{items:[]}]);
        latestMatcher=createDoctorNameMatcher(variants.items);
        for(const [key,entry] of entries)if(!cache.has(key))store(key,entry);
      }
      catch{console.warn('MEDSI_DOCUMENT_CACHE_RESTORE_UNAVAILABLE');}
    })();
    return hydrating;
  }
  async function base(cacheOnly=false){
    const [patients,variants]=await Promise.all([listPatients({requireHealthy:true,cacheOnly}),nameVariants?.list()||{items:[]}]);
    const aliases=fingerprint(variants.items),matcher=createDoctorNameMatcher(variants.items);
    latestMatcher=matcher;
    const display=await diskRead?.readDisplay?.(patients);
    return {patients,matcher,aliases,display};
  }
  async function context(patientId,shared){
    if(!enabled)return {status:'unavailable'};
    if(typeof patientId!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(patientId))return {status:'missing'};
    const {patients,matcher,aliases,display}=shared||await base(true);
    const patient=patients.find(p=>p.id===patientId&&p.registry);
    if(!patient||!validIsoDate(patient.episode))return {status:'missing'};
    const plan=diskRead?.get?.(patient.id,patient.episode),clinical=await getPatientDates?.(patient,display);
    const admission=validIsoDate(clinical?.admission)?clinical.admission:validIsoDate(plan?.planAdmission)?plan.planAdmission:patient.episode;
    const discharge=clinical?.discharge||plan?.discharge||patient.registryDischarge;
    // Unrelated roster changes and transient plan scanner state must not
    // evict existing documents. Only this person's identity, course, and
    // potentially confusable names participate in the verification key.
    const relevant=patients.filter(p=>p.id===patientId||matchesPatient(matcher,patient,p)).map(identity).sort();
    return {status:'ready',patient,patients,matcher,admission,discharge,plan,identity:identity(patient),signature:fingerprint([aliases,relevant,admission,discharge])};
  }
  async function rootFolders(force=false){
    if(rootPending)return rootPending;
    if(!force&&rootListing&&rootExpires>now())return rootListing;
    rootPending=source.list(root).then(items=>{rootListing=items;rootExpires=now()+60000;return items;}).finally(()=>{rootPending=null;});
    return rootPending;
  }
  function chooseFolder(ctx,all){
    const {patient,patients,matcher,plan}=ctx,options=patientNameOptions(patient);
    const folders=all.filter(f=>f.type==='dir'&&directDiskChild(root,f)&&!excludedPlanSegment(f.name)&&matcher.matchesOptions(f.name,options));
    const uniquelyOwned=folders.filter(f=>patients.filter(p=>matcher.matchesOptions(f.name,patientNameOptions(p))).length===1);
    let folder=uniquelyOwned.length===1?uniquelyOwned[0]:null;
    if(!folder&&plan?.writeReady&&plan.targets?.length){
      const prefix=root==='disk:/'?root:root+'/';
      const roots=new Set(plan.targets.map(t=>t.path.slice(prefix.length).split('/')[0]));
      if(roots.size===1){const chosen=uniquelyOwned.filter(f=>roots.has(f.name));if(chosen.length===1)folder=chosen[0];}
    }
    return folder?{...ctx,folder}:{status:folders.length?'ambiguous':'missing'};
  }
  async function candidates(ctx){
    const files=[],queue=[{path:ctx.folder.path,depth:0}],seen=new Set();
    for(let j=0;j<queue.length;j++){
      const {path,depth}=queue[j];if(seen.has(path))continue;seen.add(path);
      if(queue.length>(ctx.historical?256:36))throw docError();
      for(const f of await source.list(path)){
        if(!directDiskChild(path,f)||(ctx.historical?historicalExcluded(f.name):excludedPlanSegment(f.name))||f.name.startsWith('~$'))continue;
        if(f.type==='dir'&&(ctx.historical||!/архив|старые/iu.test(f.name))){
          if(depth>=(ctx.historical?6:3)){if(ctx.historical)throw docError();continue;}
          const month=hospitalizationFolderMonth(f.path+'/file');
          if(ctx.historical&&!ctx.admission||!month||month===ctx.admission.slice(0,7))queue.push({path:f.path,depth:depth+1});
        }
        else if(f.type==='file'&&kindOf(f.name))files.push({...f,kind:kindOf(f.name)});
      }
      if(files.length>(ctx.historical?1000:MAX_FILES))throw docError();
    }
    return files;
  }
  const sameFile=(a,b)=>a.path===b.path&&a.name===b.name&&diskVersion(a)===diskVersion(b)&&diskVersion(a)&&a.created===b.created&&a.modified===b.modified;
  async function inspect(ctx,file){
    const version=diskVersion(file);if(!version){if(ctx.historical)throw docError();return null;}
    const bytes=await source.download(file.path),current=await source.stat(file.path);
    // Disk listings and individual stat responses may advertise different
    // checksum types. Verify the actual bytes against both, not the strings
    // against each other; a changed file still cannot pass.
    if(current.path!==file.path||current.name!==file.name||!verifyDiskBytes(bytes,version)||!verifyDiskBytes(bytes,diskVersion(current))){if(ctx.historical)throw docError();return null;}
    const verifiedFile={...file,created:current.created||file.created,modified:current.modified||file.modified};
    const doc=verifyMedicalDocument({bytes,file:verifiedFile,kind:file.kind,...ctx,folder:ctx.folder.name});
    if(!doc)return null;
    return {file,version,doc,...(file.kind==='orders'?{ordersFolderVerified:true,contentHash:createHash('sha256').update(bytes).digest('hex'),versionTimes:{created:verifiedFile.created,modified:verifiedFile.modified}}:{}),metadata:{id:id(ctx.patient,file,version),type:file.kind,date:doc.date,extension:doc.extension,dateKind:doc.dateKind}};
  }
  const empty=status=>({status,documents:[],types:DOCUMENT_TYPES,doctor:null});
  async function refresh(ctx,folders){
    const key=ctx.patient.id;
    const inFlight=pending.get(key);
    if(inFlight){
      if(inFlight.signature===ctx.signature)return inFlight.task;
      try{await inFlight.task;}catch{}
      return refresh(ctx,folders);
    }
    const task=(async()=>{
      const resolved=chooseFolder(ctx,folders||await rootFolders());
      if(resolved.status!=='ready'){
        const view=empty(resolved.status);
        await publish(key,{view,results:[],identity:ctx.identity,signature:ctx.signature,folder:null,expires:now()+maxAge,refreshAt:now()+interval,syncedAt:now()});return view;
      }
      const files=await candidates(resolved),previous=cache.get(key);
      const old=previous?.signature===ctx.signature&&previous.folder===resolved.folder.path?previous.results:[];
      const results=[],failed=new Set();
      for(let i=0;i<files.length;i+=3){
        const group=await Promise.all(files.slice(i,i+3).map(async f=>{
          const existing=old.find(x=>x.file.kind===f.kind&&sameFile(x.file,f)&&(f.kind!=='orders'||x.ordersFolderVerified===true)&&(!['plan','final'].includes(f.kind)||Object.hasOwn(x.doc,'totalKopecks')));
          if(existing)return existing;
          try{return await inspect(resolved,f);}catch{failed.add(f.path);return null;}
        }));
        results.push(...group.filter(Boolean));
      }
      results.sort((a,b)=>String(b.doc.date||'').localeCompare(String(a.doc.date||''))||(Date.parse(b.file.modified)||0)-(Date.parse(a.file.modified)||0));
      const types=DOCUMENT_TYPES.map(([type,label])=>{
        const stored=results.filter(x=>x.metadata.type===type);
        const documents=(type==='orders'?latestOrderVersions(stored):stored).map(x=>x.metadata);
        const unverified=files.filter(f=>f.kind===type).length>stored.length;
        return {type,label,documents,status:documents.length?'available':files.some(f=>f.kind===type&&failed.has(f.path))?'unavailable':unverified?'unverified':'missing'};
      });
      const syncedAt=now(),view={status:'ready',types,doctor:null,syncedAt:new Date(syncedAt).toISOString()};
      // Assess both plan kinds independently. A newer or unordered unverified
      // workbook of the same kind may supersede an older verified amount.
      const financialAmbiguous=ambiguousPlanFiles(files,results,'final'),preliminaryAmbiguous=ambiguousPlanFiles(files,results,'plan');
      // Never retain an oversized snapshot in the bounded process cache.
      const ordersInventoryComplete=files.filter(f=>f.kind==='orders').length===results.filter(r=>r.metadata.type==='orders').length;
      await publish(key,{view,results,ordersInventoryComplete,ordersAdmission:ctx.admission,financialAmbiguous,preliminaryAmbiguous,identity:ctx.identity,signature:ctx.signature,folder:resolved.folder.path,expires:syncedAt+maxAge,refreshAt:syncedAt+(failed.size?Math.min(interval,30000):interval),syncedAt});
      return view;
    })().finally(()=>pending.delete(key));
    pending.set(key,{signature:ctx.signature,task});return task;
  }
  // The HTTP entry points read a validated snapshot. Only the lightweight
  // current roster/visibility check runs on navigation; no clinical plan
  // reconciliation, names dictionary lookup, scanner state, or Disk calls.
  function queue(patientId){
    if(queued.has(patientId)||pending.has(patientId)||(retryAt.get(patientId)||0)>now())return;
    queued.add(patientId);
    void (async()=>{
      try{
        const ctx=await context(patientId);
        if(ctx.status==='ready')await refresh(ctx);
      }catch{retryAt.set(patientId,now()+15000);}
      finally{queued.delete(patientId);}
    })();
  }
  async function accessFor(patientId,access){
    if(!enabled||typeof patientId!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(patientId))return null;
    if(access)return access.patient?.id===patientId?access:null;
    const patients=await listPatients({requireHealthy:true,cacheOnly:true});
    const patient=patients.find(p=>p.id===patientId&&p.registry);
    return patient?{patient,patients}:null;
  }
  function readable(saved,access){
    if(!saved||!access||saved.expires<=now()||saved.identity!==identity(access.patient))return false;
    if(!saved.results.length)return true; // status-only snapshots reveal no clinical content
    // A new name collision must not expose an old snapshot to an ambiguous
    // identity. The verified episode-scoped roster ID itself never migrates.
    if(access.patients.some(p=>p.id!==access.patient.id&&matchesPatient(latestMatcher,access.patient,p)))return false;
    if(saved.folder){
      const name=saved.folder.split('/').at(-1);
      const competing=access.patients.some(p=>p.id!==access.patient.id&&latestMatcher.matchesOptions(name,patientNameOptions(p)));
      if(competing)return false;
    }
    return true;
  }
  // The actual result lives in the verified document inventory. Its planned
  // status comes from the independently verified current-plan scanner, whose
  // get() is in-memory, episode-scoped and rejects expired or failed scans.
  function roundView(saved,current){
    const view=saved.view;
    if(view.status!=='ready')return view;
    const plan=diskRead?.get?.(current.patient.id,current.patient.episode);
    const planned=typeof plan?.roundPlanned==='boolean'?plan.roundPlanned:null;
    return {...view,types:view.types.map(type=>type.type!=='round'?type:{...type,planned,
      ...(type.status==='missing'&&saved.refreshAt<=now()?{status:'stale'}:{})})};
  }
  async function list(patientId,access){
    const current=await accessFor(patientId,access);
    if(!current){forget(patientId);return empty('missing');}
    const saved=cache.get(patientId);
    const manual=await physicianStore?.read(current.patient);
    const physician={doctor:displayPhysician(current.patient.registryDoctor),...manual};
    if(readable(saved,current)){
      if(saved.refreshAt<=now())queue(patientId);
      return {...roundView(saved,current),...physician};
    }
    forget(patientId);queue(patientId);
    return {...empty('loading'),...physician};
  }
  // No archive request or snapshot triggers Yandex I/O. Only already
  // validated, current inventory/blocks can be retained for later read-only use.
  // The educator endpoint receives a ward number only, with no medical content
  // or document IDs. An incomplete/stale scan must not reuse an old room.
  function roomNumberFor(patient,patients){
    const saved=cache.get(patient.id);
    if(!readable(saved,{patient,patients})||saved.view.status!=='ready'||saved.refreshAt<=now()||pending.has(patient.id)||saved.ordersInventoryComplete!==true)return null;
    const today=new Date(now()).toLocaleDateString('sv-SE',{timeZone:'Europe/Moscow'});
    return latestOrderRoom(saved.results,saved.ordersAdmission,today);
  }
  async function snapshotPhysician(patient){
    const manual=await physicianStore?.read(patient);
    return manual?.doctor??displayPhysician(patient.registryDoctor);
  }
  async function snapshotVerified(patient,patients,{lastKnown=false}={}){
    const access={patient,patients},saved=cache.get(patient.id);
    if(!readable(saved,access)||saved.view.status!=='ready'||(!lastKnown&&saved.refreshAt<=now()))return null;
    const physician={doctor:displayPhysician(patient.registryDoctor),...await physicianStore?.read(patient)};
    const view={...roundView(saved,access),doctor:physician.doctor??null,doctorEditable:false};
    const documents=visibleResults(saved).map(x=>({...x.metadata,blocks:x.doc.blocks,doctor:x.doc.doctor,syncedAt:view.syncedAt}));
    // Never use one plan kind as a substitute for the other. In each series,
    // take only the latest unambiguous verified version for this stay.
    const latestTotal=(kind,ambiguous)=>{
      const plans=latestVerifiedPlanResults(saved.results,kind,ambiguous);
      if(!plans)return null;
      const totals=plans.map(x=>x.doc.totalKopecks);
      return totals.length&&Number.isSafeInteger(totals[0])&&totals.every(x=>x===totals[0])?totals[0]:null;
    };
    const latestPlanIds=latestVerifiedPlanResults(saved.results,'plan',saved.preliminaryAmbiguous)?.map(x=>x.metadata.id)??null;
    return {view,documents,latestPlanIds,totalKopecks:latestTotal('final',saved.financialAmbiguous),preliminaryTotalKopecks:latestTotal('plan',saved.preliminaryAmbiguous),syncedAt:saved.syncedAt,fresh:saved.refreshAt>now()};
  }

  // One migration pass, exclusively in the background. Clinical bytes never
  // leave the provider; yield only the same verified read-only snapshot shape.
  async function* historicalFolders(){
    if(!enabled)return;
    const {items}=await nameVariants?.list()||{items:[]};
    const matcher=createDoctorNameMatcher(items);
    const folders=(await rootFolders(true)).filter(f=>f.type==='dir'&&directDiskChild(root,f)&&!historicalRootExcluded(f.name)&&doctorNameOptions(f.name).length);
    for(const folder of folders){
      const patient={childName:displayHistoricalName(folder.name),registryName:folder.name,registry:true};
      // HMAC opaque ID uses the same base64url syntax as current roster IDs.
      patient.id=createHmac('sha256',secret).update(JSON.stringify(['historical-folder-v1',folder.path])).digest('base64url');
      if(folders.some(other=>other.path!==folder.path&&matcher.matchesOptions(other.name,patientNameOptions(patient)))){yield {ambiguous:true};continue;}
      yield {patient, matches:other=>matcher.matchesOptions(folder.name,patientNameOptions(other)), async load({admission:expectedAdmission,discharge:expectedDischarge,knownPatient=false}={}){
        const ctx={folder,patient,patients:[patient],matcher,historical:true,verifiedOwner:knownPatient,admission:null,discharge:null};
        const files=await candidates(ctx);
        const versions=[];
        for(const file of files.filter(f=>['plan','final'].includes(f.kind)&&/\.xlsx$/iu.test(f.name))){
          const version=diskVersion(file);if(!version)throw docError();
          const bytes=await source.download(file.path),current=await source.stat(file.path);
          if(current.path!==file.path||current.name!==file.name||!verifyDiskBytes(bytes,version)||!verifyDiskBytes(bytes,diskVersion(current)))throw docError();
          try{
            const plan=readPlanClinicalSummary(bytes,{allowReversed:true});
            if(owner(plan.patient,patient,[patient],matcher,folder.name)&&validIsoDate(plan.admission))versions.push({...plan,kind:file.kind,created:current.created||file.created,modified:current.modified||file.modified});
          }catch{/* malformed workbooks do not establish clinical dates */}
        }
        // A folder may span several admissions. Only the latest verified
        // admission is eligible; don't guess a discharge date from timestamps.
        ctx.admission=validIsoDate(expectedAdmission)?expectedAdmission:versions.map(p=>p.admission).sort().at(-1)||null;
        let plans=versions.filter(p=>p.admission===ctx.admission);
        if(plans.some(p=>p.kind==='final'))plans=plans.filter(p=>p.kind==='final');
        for(const key of ['created','modified']){
          const times=plans.map(p=>Date.parse(p[key]));
          if(times.length&&times.every(Number.isFinite)){const latest=Math.max(...times);plans=plans.filter((_,i)=>times[i]===latest);}
        }
        const discharge=plans[0]?.discharge;
        ctx.discharge=validIsoDate(expectedDischarge)&&expectedDischarge>=ctx.admission?expectedDischarge:validIsoDate(discharge)&&discharge>=ctx.admission&&plans.every(p=>p.discharge===discharge)?discharge:null;
        patient.episode=ctx.admission;
        if(plans.length)ctx.verifiedOwner=true;
        const results=[];
        const stayFiles=files.filter(f=>{const month=hospitalizationFolderMonth(f.path);return !ctx.admission||!month||month===ctx.admission.slice(0,7);});
        const ordered=[...stayFiles.filter(f=>f.kind!=='orders'),...stayFiles.filter(f=>f.kind==='orders')];
        // First pass: verify independent owner evidence. Unlabelled order
        // sheets are only accepted after such evidence or a known roster card.
        for(const f of ordered){
          const item=await inspect(ctx,f);
          if(item){results.push(item);if(item.doc.ownerName)ctx.verifiedOwner=true;}
        }
        // An explicitly named orders sheet may occur after an unlabelled one.
        if(ctx.verifiedOwner)for(const f of stayFiles.filter(f=>f.kind==='orders'&&!results.some(x=>x.file.path===f.path))){
          const item=await inspect(ctx,f);if(item)results.push(item);
        }
        const authoritative=plans.find(p=>displayHistoricalName(p.patient))?.patient||results.find(x=>displayHistoricalName(x.doc.ownerName))?.doc.ownerName;
        if(authoritative)patient.childName=displayHistoricalName(authoritative)||patient.childName;

        if(!results.length&&!files.length)return null;
        const types=DOCUMENT_TYPES.map(([type,label])=>{
          const stored=results.filter(x=>x.metadata.type===type);
          const documents=(type==='orders'?latestOrderVersions(stored):stored).map(x=>x.metadata);
          return {type,label,documents,status:documents.length?'available':files.some(f=>f.kind===type)?'unverified':'missing'};
        });
        const syncedAt=now(),view={status:'ready',types,doctor:null,doctorEditable:false,syncedAt:new Date(syncedAt).toISOString()};
        const documents=visibleResults({view,results}).map(x=>({...x.metadata,blocks:x.doc.blocks,doctor:x.doc.doctor,syncedAt:view.syncedAt}));
        const doctor=results.find(x=>x.doc.doctor)?.doc.doctor??null;
        const latestPlans=latestVerifiedPlanResults(results,'plan',ambiguousPlanFiles(stayFiles,results,'plan'));
        const latestPlanIds=latestPlans?.map(x=>x.metadata.id)??null;
        const totals=latestPlans?.map(x=>x.doc.totalKopecks)||[];
        const preliminaryTotalKopecks=totals.length&&Number.isSafeInteger(totals[0])&&totals.every(x=>x===totals[0])?totals[0]:null;
        return {patient,admission:ctx.admission,discharge:ctx.discharge,docs:{view:{...view,doctor},documents,latestPlanIds,syncedAt},preliminaryTotalKopecks};
      }};
    }
  }
  async function historicalNameMatches(patients){
    const {items}=await nameVariants?.list()||{items:[]};
    const matcher=createDoctorNameMatcher(items);
    return card=>patients.some(p=>[p.childName,p.registryName].some(name=>matcher.matchesOptions(name,patientNameOptions(card)))||matcher.matchesOptions(card.childName,patientNameOptions(p)));
  }
  async function savePhysician(patientId,value,access){
    if(!physicianStore)return {ok:false,status:503,message:'Сохранение врача временно недоступно.'};
    const current=await accessFor(patientId,access);
    if(!current)return {ok:false,status:404,message:'Пациент больше не в списке.'};
    return physicianStore.save(current.patient,value);
  }
  async function read(patientId,documentId,access){
    if(typeof documentId!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(documentId))return null;
    const current=await accessFor(patientId,access),saved=cache.get(patientId);
    if(!readable(saved,current)){
      forget(patientId);if(current)queue(patientId);return null;
    }
    if(saved.refreshAt<=now())queue(patientId);
    const match=visibleResults(saved).find(f=>f.metadata.id===documentId);if(!match)return null;
    return {...match.metadata,blocks:match.doc.blocks,doctor:match.doc.doctor,syncedAt:new Date(saved.syncedAt).toISOString(),
      originalUrl:'https://disk.yandex.ru/client/disk/'+match.file.path.slice(6).split('/').slice(0,-1).map(encodeURIComponent).join('/')+'%7Cselect/disk/'+match.file.path.slice(6).split('/').map(encodeURIComponent).join('/')};
  }
  async function refreshAll(){
    if(!enabled)return;
    if(sweep)return sweep;
    sweep=(async()=>{
      await hydrate();
      const active=await listActivePatients({requireHealthy:true}),activeIds=new Set(active.filter(p=>p.registry&&validIsoDate(p.episode)).map(p=>p.id));
      for(const key of cache.keys())if(!activeIds.has(key))forget(key);
      if(persistence)try{await persistence.prune(activeIds);}catch{console.warn('MEDSI_DOCUMENT_CACHE_PRUNE_UNAVAILABLE');}
      if(!activeIds.size)return;
      const [shared,folders]=await Promise.all([base(),rootFolders(true)]);
      // Two patients concurrently, at most three document transfers each.
      // Keep old verified inventory available throughout the refresh.
      const keys=[...activeIds];
      for(let i=0;i<keys.length;i+=2)await Promise.all(keys.slice(i,i+2).map(async key=>{
        try{
          const ctx=await context(key,shared);
          if(ctx.status!=='ready'){forget(key);return;}
          await refresh(ctx,folders);
        }catch{/* isolate one unavailable folder */}
      }));
    })().finally(()=>{sweep=null;});
    return sweep;
  }
  async function cycle(){
    try{await refreshAll();}catch{console.warn('MEDSI_DOCUMENT_SYNC_UNAVAILABLE');}
    finally{if(!stopped){timer=setTimeout(cycle,interval);timer.unref?.();}}
  }
  function start(){if(!enabled||!stopped)return;stopped=false;void hydrate();timer=setTimeout(cycle,100);timer.unref?.();}
  function stop(){stopped=true;if(timer)clearTimeout(timer);timer=null;}
  return {enabled,physicianEditable:Boolean(physicianStore),savePhysician,list,read,snapshotPhysician,snapshotVerified,roomNumberFor,historicalFolders,historicalNameMatches,refreshAll,start,stop};
}
