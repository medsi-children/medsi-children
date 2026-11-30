import {displayCurrentStaffSource} from './current-educator-source-display.mjs';
import {effectiveParentRelationship} from './current-parent-relationship.mjs';
import {formatCurrentParentChildReport,normalizeCurrentReportPunctuation} from './current-report-punctuation.mjs';
import {stripCurrentRoomNumberLines} from './current-child-identity.mjs';
const PHONE=/^\d{10}$/;
const KINDS=['morning','evening','psychology'];
export function assembleCurrentEducatorDashboard({profiles=[],children=[],current=[],
  heads=[],rawByPublication=new Map(),ownerByPublication=new Map(),
  nameVariants=[]}={}){
  const childById=new Map(children.map(c=>[String(c.child_id),c]));
  const headByKind=new Map(heads.map(h=>[h.kind,h.publication_id]));
  const cards=new Map();
  for(const p of profiles){
    if(!PHONE.test(String(p.phone10||'')))continue;
    const childId=String(p.child_id||''),child=childById.get(childId);
    if(!child)continue;
    if(!cards.has(childId))cards.set(childId,{
      childId,
      childName:String(child.registered_first_name||''),
      surname:String(child.surname||''),parents:[],parentViews:[]
    });
    const card=cards.get(childId);
    const parent={parentName:String(p.parent_name||''),
      relationship:effectiveParentRelationship(p.relationship,p.parent_name),phone:'8'+p.phone10};
    card.parents.push(parent);
    const reports={morning:'',evening:'',psychology:''};
    for(const r of current)if(r.phone10===p.phone10&&r.child_id===childId&&
      ['morning','evening'].includes(r.kind)&&r.publication_id===headByKind.get(r.kind))
      reports[r.kind]=stripCurrentRoomNumberLines(normalizeCurrentReportPunctuation(r.text||''));
    const therapy=headByKind.get('psychology')&&rawByPublication.get(headByKind.get('psychology'));
    if(therapy)reports.psychology=normalizeCurrentReportPunctuation(therapy.normalized_text||'');
    card.parentViews.push({phone:parent.phone,phone10:p.phone10,
      childId,parentName:parent.parentName,reports});
  }
  const raw={};
  for(const kind of KINDS){
    const publicationId=headByKind.get(kind);
    const source=publicationId&&rawByPublication.get(publicationId);
    raw[kind]=source?{
      reportDate:String(source.report_date||''),
      normalizedText:kind==='psychology'?normalizeCurrentReportPunctuation(source.normalized_text||''):
        stripCurrentRoomNumberLines(normalizeCurrentReportPunctuation(source.normalized_text||'')),
      rawText:String(source.raw_text||''),
      displayText:kind==='psychology'?normalizeCurrentReportPunctuation(source.raw_text||''):
        normalizeCurrentReportPunctuation(displayCurrentStaffSource({rawText:String(source.normalized_text||''),
          children,profiles,ownerRecords:ownerByPublication.get(publicationId)||[],
          nameVariants})),
      publicationId
    }:{reportDate:'',normalizedText:'',rawText:'',displayText:''};
  }
  const result=[...cards.values()].map(c=>({
    ...c,parents:c.parents.sort((a,b)=>a.phone.localeCompare(b.phone)),
    parentViews:c.parentViews.sort((a,b)=>a.phone.localeCompare(b.phone))
  })).sort((a,b)=>(a.surname+a.childName).localeCompare(b.surname+b.childName,'ru'));
  return {ok:true,raw,children:result};
}
export function createCurrentEducatorDashboardStore(sql){
  if(!sql?.begin)throw Error('PostgreSQL required.');
  async function readForEducator(){
    return sql.begin({isolation:'snapshotReadOnly',idempotent:true},async tx=>{
      const [[profiles],[children],[current],[heads],[variants]]=await Promise.all([
        tx`SELECT phone10,parent_name,relationship,child_id FROM parent_profiles`,
        tx`SELECT child_id,registered_first_name,surname FROM children`,
        tx`SELECT phone10,child_id,kind,text,publication_id FROM parent_current_reports`,
        tx`SELECT kind,publication_id FROM report_publication_head`,
        tx`SELECT base_key,preferred_name,variants_json FROM name_variants`
      ]);
      const rawByPublication=new Map(),ownerByPublication=new Map();
      for(const head of heads){
        if(!KINDS.includes(head.kind)||!head.publication_id)continue;
        const [[source]]=await tx`SELECT publication_id,kind,report_date,raw_text,normalized_text
          FROM raw_reports WHERE publication_id=${head.publication_id}`;
        if(source)rawByPublication.set(head.publication_id,source);
        if(['morning','evening'].includes(head.kind)){
          const [owners]=await tx`SELECT owner_key,record_json FROM report_ownership
            WHERE owner_key LIKE ${'CURRENT_BLOCK_'+head.publication_id+'_%'}`;
          ownerByPublication.set(head.publication_id,owners);
        }
      }
      return assembleCurrentEducatorDashboard({
        profiles,children,current,heads,rawByPublication,ownerByPublication,nameVariants:variants
      });
    });
  }
  const read=fn=>sql.begin({isolation:'snapshotReadOnly',idempotent:true},fn);
  async function childHistory(childIdRaw,phoneRaw){
    const childId=String(childIdRaw||''),phone10=String(phoneRaw||'');
    if(!childId||childId.length>200||!PHONE.test(phone10))throw Error('Invalid child history request.');
    return read(async tx=>{
      const [[profile]]=await tx`SELECT p.child_id FROM parent_profiles p JOIN children c ON c.child_id=p.child_id
        WHERE p.phone10=${phone10} AND p.child_id=${childId}`;
      if(!profile)return {ok:false,code:'NOT_FOUND'};
      const [rows]=await tx`SELECT kind,report_date,text,captured_at FROM parent_report_history
        WHERE phone10=${phone10} AND child_id=${childId} AND kind IN ('morning','evening')
        ORDER BY report_date DESC,kind`;
      return {ok:true,reports:rows.map(r=>({kind:r.kind,reportDate:String(r.report_date),text:formatCurrentParentChildReport(normalizeCurrentReportPunctuation(r.text||'')),capturedAt:Number(r.captured_at||0)}))};
    });
  }
  async function therapyCurrent(){
    return read(async tx=>{
      const [[row]]=await tx`SELECT r.publication_id,r.report_date,r.normalized_text,r.raw_text,r.submitted_at
        FROM report_publication_head h JOIN raw_reports r ON r.publication_id=h.publication_id
        WHERE h.kind='psychology' AND r.kind='psychology'`;
      return {ok:true,report:row?{kind:'psychology',publicationId:row.publication_id,reportDate:String(row.report_date||''),text:normalizeCurrentReportPunctuation(row.normalized_text||''),rawText:String(row.raw_text||''),capturedAt:Number(row.submitted_at||0)}:null};
    });
  }
  async function therapyHistory(){
    return read(async tx=>{
      // Source publications are independent of registered parents. Use the
      // last published revision per day, and legacy shared snapshots only for
      // days with no retained source. Never combine individual child reports.
      const [rows]=await tx`SELECT DISTINCT ON (report_date) report_date,normalized_text AS text,submitted_at AS captured_at
        FROM raw_reports WHERE kind='psychology' AND report_date IS NOT NULL AND report_date<>''
        ORDER BY report_date,revision DESC NULLS LAST,submitted_at DESC NULLS LAST,publication_id DESC`;
      const [legacy]=await tx`SELECT DISTINCT ON (report_date) report_date,text,captured_at FROM parent_report_history h
        WHERE kind='psychology' AND NOT EXISTS (SELECT 1 FROM raw_reports r WHERE r.kind='psychology' AND r.report_date=h.report_date)
        ORDER BY report_date,revision DESC NULLS LAST,captured_at DESC NULLS LAST,phone10`;
      return {ok:true,reports:[...rows,...legacy].sort((a,b)=>String(b.report_date).localeCompare(String(a.report_date))).map(r=>({kind:'psychology',reportDate:String(r.report_date),text:normalizeCurrentReportPunctuation(r.text||''),capturedAt:Number(r.captured_at||0)}))};
    });
  }
  return {readForEducator,childHistory,therapyCurrent,therapyHistory};
}
