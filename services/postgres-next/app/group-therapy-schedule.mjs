// Read-only synchronization of the annual group therapy workbook.
import AdmZip from 'adm-zip';
import {DOMParser} from '@xmldom/xmldom';
import {posix} from 'node:path';
import {createDoctorsDisk,validDiskRoot,directDiskChild,diskVersion,verifyDiskBytes} from './doctors-disk.mjs';
const S='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const P='http://schemas.openxmlformats.org/package/2006/relationships';
const A='http://schemas.openxmlformats.org/drawingml/2006/main';
const MONTHS=['ДЕКАБРЬ','ЯНВАРЬ','ФЕВРАЛЬ','МАРТ','АПРЕЛЬ','МАЙ','ИЮНЬ','ИЮЛЬ','АВГУСТ','СЕНТЯБРЬ','ОКТЯБРЬ','НОЯБРЬ'];
const DAYS=['ВС','ПН','ВТ','СР','ЧТ','ПТ','СБ'];
const normalize=s=>String(s||'').normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleUpperCase('ru');
const list=(node,name,ns=S)=>Array.from(node?.getElementsByTagNameNS(ns,name)||[]);
const fail=code=>{throw Error(code)};
const LIMIT=16*1024*1024,INTERVAL=15*60*1000,RETRY=2*60*1000;
const col=n=>{let s='';for(;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s};
const dayString=(y,m,d)=>[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
function xml(zip,path,optional=false){
  const entry=zip.getEntry(path);
  if(!entry&&optional)return null;
  if(!entry||entry.header.size>8*1024*1024)fail('scheduleXmlMissing');
  const raw=entry.getData().toString('utf8');
  if(/<!DOCTYPE|<!ENTITY/i.test(raw))fail('scheduleXmlInvalid');
  let invalid=false;
  const doc=new DOMParser({onError:()=>{invalid=true}}).parseFromString(raw,'application/xml');
  if(invalid||!doc.documentElement)fail('scheduleXmlInvalid');
  return doc;
}
// Solid yellow and nearby shades; exclude green headings, white, grey and orange.
export function isTherapyYellow(rgb){
  if(!/^[a-f0-9]{6}$/i.test(rgb||''))return false;
  const [r,g,b]=rgb.match(/../g).map(x=>parseInt(x,16)/255);
  const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
  if(!delta||max<.55||delta/max<.14)return false;
  const hue=60*(max===r?((g-b)/delta+6)%6:max===g?(b-r)/delta+2:(r-g)/delta+4);
  return hue>=43&&hue<=72;
}
const INDEXED=['000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF','000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF','800000','008000','000080','808000','800080','008080','C0C0C0','808080','9999FF','993366','FFFFCC','CCFFFF','660066','FF8080','0066CC','CCCCFF','000080','FF00FF','FFFF00','00FFFF','800080','800000','008080','0000FF','00CCFF','CCFFFF','CCFFCC','FFFF99','99CCFF','FF99CC','CC99FF','FFCC99','3366FF','33CCCC','99CC00','FFCC00','FF9900','FF6600','666699','969696','003366','339966','003300','333300','993300','993366','333399','333333'];
function colorReader(zip,styles){
  const theme=xml(zip,'xl/theme/theme1.xml',true);
  const scheme=list(theme,'clrScheme',A)[0];
  const colors=['lt1','dk1','lt2','dk2','accent1','accent2','accent3','accent4','accent5','accent6','hlink','folHlink'].map(key=>{
    const node=list(scheme,key,A)[0],rgb=list(node,'srgbClr',A)[0],sys=list(node,'sysClr',A)[0];
    return rgb?.getAttribute('val')||sys?.getAttribute('lastClr')||'';
  });
  const custom=list(list(styles,'indexedColors')[0],'rgbColor').map(n=>(n.getAttribute('rgb')||'').slice(-6));
  return fg=>{
    if(!fg)return '';
    let rgb=(fg.getAttribute('rgb')||'').slice(-6);
    if(fg.hasAttribute('theme'))rgb=colors[Number(fg.getAttribute('theme'))]||'';
    if(fg.hasAttribute('indexed')){const i=Number(fg.getAttribute('indexed'));rgb=custom[i]||INDEXED[i]||'';}
    if(!/^[a-f0-9]{6}$/i.test(rgb))return '';
    const tint=Number(fg.getAttribute('tint')||0);
    if(!Number.isFinite(tint)||Math.abs(tint)>1)fail('scheduleColorInvalid');
    return rgb.match(/../g).map(x=>{const v=parseInt(x,16);return Math.round(tint<0?v*(1+tint):v+(255-v)*tint).toString(16).padStart(2,'0')}).join('');
  };
}
export function readGroupTherapySchedule(bytes,{startYear=2026}={}){
  if(!Buffer.isBuffer(bytes)||bytes.length>LIMIT||!Number.isInteger(startYear)||startYear<2000||startYear>=2100)fail('scheduleInvalid');
  const zip=new AdmZip(bytes),workbook=xml(zip,'xl/workbook.xml'),rels=xml(zip,'xl/_rels/workbook.xml.rels');
  const sheets=list(workbook,'sheet');
  if(sheets.length!==1)fail('scheduleSheetAmbiguous');
  const rel=list(rels,'Relationship',P).filter(n=>n.getAttribute('Id')===sheets[0].getAttributeNS(R,'id')&&n.getAttribute('Type')===R+'/worksheet'&&n.getAttribute('TargetMode')!=='External');
  if(rel.length!==1)fail('scheduleSheetMissing');
  const target=rel[0].getAttribute('Target');
  const path=target.startsWith('/')?posix.normalize(target.slice(1)):posix.normalize('xl/'+target);
  if(!/^xl\/worksheets\/[^/]+\.xml$/.test(path))fail('scheduleSheetInvalid');
  const sheet=xml(zip,path),styles=xml(zip,'xl/styles.xml');
  const shared=list(xml(zip,'xl/sharedStrings.xml',true),'si').map(n=>list(n,'t').map(t=>t.textContent).join(''));
  const cells=new Map();
  for(const node of list(sheet,'c')){
    const ref=node.getAttribute('r');if(cells.has(ref))fail('scheduleDuplicateCell');
    cells.set(ref,node);
  }
  const value=ref=>{
    const cell=cells.get(ref);if(!cell)return '';
    if(list(cell,'f').length)fail('scheduleUnexpectedFormula');
    const raw=list(cell,'v')[0]?.textContent||'';
    if(cell.getAttribute('t')==='s'){
      if(!/^\d+$/.test(raw)||shared[Number(raw)]===undefined)fail('scheduleStringInvalid');
      return shared[Number(raw)];
    }
    return cell.getAttribute('t')==='inlineStr'?list(cell,'t').map(t=>t.textContent).join(''):raw;
  };
  if(normalize(value('A2'))!=='ГРАФИК ГРУПП')fail('scheduleTitleInvalid');
  const fills=list(list(styles,'fills')[0],'fill'),xfs=list(list(styles,'cellXfs')[0],'xf'),readColor=colorReader(zip,styles);
  if(!fills.length||!xfs.length)fail('scheduleStylesMissing');
  const yellowStyles=xfs.map(xf=>{
    const fillId=Number(xf.getAttribute('fillId')||0);
    if(!Number.isInteger(fillId)||!fills[fillId])fail('scheduleStyleInvalid');
    const fill=list(fills[fillId],'patternFill')[0];
    return fill?.getAttribute('patternType')==='solid'&&isTherapyYellow(readColor(list(fill,'fgColor')[0]));
  });
  const yellow=ref=>{
    const cell=cells.get(ref);if(!cell)return false;
    const style=Number(cell.getAttribute('s')||0);
    if(!Number.isInteger(style)||yellowStyles[style]===undefined)fail('scheduleStyleInvalid');
    return yellowStyles[style];
  };
  const events=[];let names;
  for(let i=0;i<12;i++){
    const row=3+7*i,y=startYear+(i?1:0),m=i||12,count=new Date(Date.UTC(y,m,0)).getUTCDate();
    if(normalize(value('A'+row))!==MONTHS[i])fail('scheduleMonthInvalid');
    const people=Array.from({length:4},(_,j)=>value('A'+(row+3+j)).normalize('NFC').trim());
    if(people.some(n=>!/^[\p{L}][\p{L} .-]{0,79}$/u.test(n))||new Set(people.map(normalize)).size!==4)fail('scheduleStaffInvalid');
    if(names&&people.some((name,j)=>normalize(name)!==normalize(names[j])))fail('scheduleStaffChanged');
    names=people;
    for(let d=1;d<=31;d++){
      const column=col(d+2),label=value(column+(row+2)),weekday=normalize(value(column+(row+1)));
      if(d>count){if(label||weekday)fail('scheduleDayInvalid');continue;}
      if(label!==String(d)||weekday!==DAYS[new Date(Date.UTC(y,m-1,d)).getUTCDay()])fail('scheduleDayInvalid');
      const day=dayString(y,m,d);
      for(let j=0;j<4;j++)if(yellow(column+(row+3+j))){
        const name=people[j];
        events.push({id:'group-therapy-disk:'+day+':'+j,title:'Групповая терапия: '+name,description:'Сегодня '+name+' ведёт групповую терапию',category:'therapy',start:day,end:day,annual:false,icon:'',source:'group-therapy-disk',revision:''});
      }
    }
  }
  return events;
}
export function createGroupTherapySchedule({sql,env={},disk,now=Date.now,interval=INTERVAL,retryInterval=RETRY,logger=console,scheduleTimer=setTimeout,cancelTimer=clearTimeout}={}){
  const folder=env.GROUP_THERAPY_DISK_FOLDER||'disk:/делопроизводство';
  const file=normalize(env.GROUP_THERAPY_DISK_FILE||'график групповых терапий.xlsx');
  const startYear=Number(env.GROUP_THERAPY_START_YEAR||2026);
  const source=disk||(env.DOCTORS_DISK_TOKEN?createDoctorsDisk(env.DOCTORS_DISK_TOKEN):null);
  const enabled=env.GROUP_THERAPY_SYNC_ENABLED!=='0'&&Boolean(source)&&validDiskRoot(folder);
  let schema,timer,running,stopped=true,verifiedVersion='',verifiedAt=null;
  let lastAttemptAt=null,lastError=null,nextAttemptAt=null;
  const normalDelay=Math.max(60000,Math.min(INTERVAL,interval));
  const retryDelay=Math.max(1000,Math.min(RETRY,retryInterval,normalDelay));
  const prepare=()=>schema||=(sql`CREATE TABLE IF NOT EXISTS ward_group_therapy_snapshot (
    source_id text PRIMARY KEY, checked_at bigint NOT NULL, events_json text NOT NULL)`.catch(error=>{schema=null;throw error}));
  async function list(month){
    await prepare();
    const [[row]]=await sql`SELECT events_json FROM ward_group_therapy_snapshot WHERE source_id='group-therapy-disk'`;
    return (row?JSON.parse(row.events_json):[]).filter(e=>e.start.slice(0,7)===month);
  }
  function clearScheduled(){
    if(timer!=null)cancelTimer(timer);
    timer=null;nextAttemptAt=null;
  }
  function queueNext(success){
    if(stopped||!enabled)return;
    clearScheduled();
    const delay=success?normalDelay:retryDelay;
    nextAttemptAt=now()+delay;
    timer=scheduleTimer(()=>{timer=null;nextAttemptAt=null;void sync()},delay);
    timer?.unref?.();
  }
  async function diagnostics(){
    await prepare();
    const [[row]]=await sql`SELECT checked_at FROM ward_group_therapy_snapshot WHERE source_id='group-therapy-disk'`;
    const iso=value=>value==null?null:new Date(Number(value)).toISOString();
    return {enabled,status:!enabled?'disabled':running?'syncing':lastError?'retrying':row?'ready':'pending',
      lastSuccessfulSyncAt:iso(row?.checked_at),lastAttemptAt:iso(lastAttemptAt),
      nextAttemptAt:iso(nextAttemptAt),lastError,intervalSeconds:normalDelay/1000,retrySeconds:retryDelay/1000};
  }
  function sync(){
    if(!enabled||stopped)return Promise.resolve(false);
    if(running)return running;
    clearScheduled();
    running=(async()=>{
      const checkedAt=BigInt(now());
      lastAttemptAt=Number(checkedAt);
      try{
        const matches=(await source.list(folder)).filter(item=>item.type==='file'&&directDiskChild(folder,item)&&normalize(item.name)===file);
        if(matches.length!==1)fail(matches.length?'scheduleFileAmbiguous':'scheduleFileMissing');
        const path=matches[0].path,version=diskVersion(await source.stat(path));
        if(!version)fail('scheduleVersionMissing');
        // Cache only versions that were successfully parsed AND persisted.
        // On restart verify the workbook once; no schema migration is needed.
        // The timestamp condition avoids overwriting a newer concurrent snapshot.
        if(stopped)return false;
        await prepare();
        if(version===verifiedVersion&&verifiedAt!==null){
          const [rows]=await sql`UPDATE ward_group_therapy_snapshot SET checked_at=${checkedAt}
            WHERE source_id='group-therapy-disk' AND checked_at=${verifiedAt}
            AND checked_at<=${checkedAt} RETURNING checked_at`;
          if(rows.length){
            verifiedAt=checkedAt;
            return true;
          }
        }
        const bytes=await source.download(path);
        if(!verifyDiskBytes(bytes,version)||diskVersion(await source.stat(path))!==version)fail('scheduleFileChanged');
        const events=readGroupTherapySchedule(bytes,{startYear});
        if(stopped)return false;
        await prepare();
        const [saved]=await sql`INSERT INTO ward_group_therapy_snapshot(source_id,checked_at,events_json)
          VALUES('group-therapy-disk',${checkedAt},${JSON.stringify(events)})
          ON CONFLICT(source_id) DO UPDATE SET checked_at=EXCLUDED.checked_at,events_json=EXCLUDED.events_json
          WHERE ward_group_therapy_snapshot.checked_at<=EXCLUDED.checked_at RETURNING checked_at`;
        if(saved.length){verifiedVersion=version;verifiedAt=checkedAt;}
        else{verifiedVersion='';verifiedAt=null;}
        return true;
      }catch(error){
        const reason=/^schedule[A-Za-z]+$/.test(error?.message||'')?error.message:/^[a-zA-Z_0-9]+$/.test(error?.doctorDiskCode||'')?error.doctorDiskCode:'readOrStorageError';
        lastError=reason;
        logger.warn('MEDSI_GROUP_THERAPY_SYNC_FAILED',reason);return false;
      }
    })().then(success=>{
      if(success){lastError=null;logger.info?.('MEDSI_GROUP_THERAPY_SYNC_OK',new Date(lastAttemptAt).toISOString());}
      return success;
    }).finally(()=>{running=null;queueNext(lastError===null)});
    return running;
  }
  function start(){
    stopped=false;
    if(!enabled)return Promise.resolve(false);
    return sync();
  }
  function stop(){stopped=true;clearScheduled();}
  return {start,stop,sync,list,diagnostics};
}
