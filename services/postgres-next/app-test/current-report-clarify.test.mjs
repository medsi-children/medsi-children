import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCurrentReport,remapCurrentBlockOwners,checkedCurrentResolutions}
  from '../app/current-report-clarify.mjs';
import {planCurrentReport} from '../app/current-report-plan.mjs';
import {createCurrentReportSubmissionService} from '../app/current-report-submission-service.mjs';

const children=[
  {child_id:'child_amina',registered_first_name:'Арина',surname:'Амелина'},
  {child_id:'child_khalit',registered_first_name:'Арина',surname:'Халитова'}
];
const profiles=[
  {phone10:'9000000001',child_id:'child_amina'},
  {phone10:'9000000002',child_id:'child_khalit'},
  {phone10:'9000000003',child_id:'child_khalit'}
];
const args={kind:'evening',profiles,children,nameVariants:[]};
test('ambiguous bare Арина previews exactly the two registered identities',()=>{
  const v=reviewCurrentReport({...args,rawText:'Арина — Играла в настольные игры.'});
  assert.deepEqual(v.conflicts.map(x=>x.candidates.map(c=>c.name)),
    [['Арина Амелина','Арина Халитова']]);
  assert.deepEqual(v.conflicts[0].candidates[1].phones,['9000000002','9000000003']);
  const validated=checkedCurrentResolutions({preview:v,token:v.token,
    resolutions:[{index:0,choice:'child',childId:'child_khalit'}]});
  const planned=planCurrentReport({...args,rawText:'Арина — Играла в настольные игры.',
    manualResolutions:validated});
  assert.deepEqual(planned.recipients.map(x=>x.phone10),
    ['9000000002','9000000003']);
  assert.equal(planned.owners[0].childId,'child_khalit');
  assert.equal(planned.unresolved.length,0);
});
test('ambiguous bare name without clarification never sends to either parent',()=>{
  const p=planCurrentReport({...args,rawText:'Арина — Просто отдыхала.'});
  assert.deepEqual(p.recipients,[]);
  assert.equal(p.owners[0].blocked,true);
});
test('other-new leaves a safely pending source, other-later leaves it quarantined',()=>{
  const rawText='Арина — Играла.';
  const v=reviewCurrentReport({...args,rawText});
  for(const [choice,pending] of [['other-new',true],['other-later',false]]){
    const validated=checkedCurrentResolutions({preview:v,token:v.token,
      resolutions:[{index:0,choice}]});
    const plan=planCurrentReport({...args,rawText,manualResolutions:validated});
    assert.deepEqual(plan.recipients,[]);
    assert.equal(plan.owners[0].pending,pending);
    assert.equal(plan.owners[0].blocked,!pending);
  }
});
test('rejects invented child ID, stale roster token and incomplete choices',()=>{
  const rawText='Арина — Читала.';
  const v=reviewCurrentReport({...args,rawText});
  assert.throws(()=>checkedCurrentResolutions({preview:v,token:v.token,
    resolutions:[{index:0,choice:'child',childId:'child_ghost'}]}),/Invalid child/);
  assert.throws(()=>checkedCurrentResolutions({preview:v,token:'wrong',
    resolutions:[{index:0,choice:'child',childId:'child_khalit'}]}),/roster changed/i);
  assert.throws(()=>checkedCurrentResolutions({preview:v,token:v.token,
    resolutions:[]}),/incomplete/i);
  const stale=reviewCurrentReport({...args,
    profiles:profiles.slice(0,1),rawText});
  assert.notEqual(stale.token,v.token);
});
test('editing source deletes first namesake and keeps second owner by identity',()=>{
  const before='Арина А. — Текст Амелиной.\nАрина Х. — Текст Халитовой.';
  const after='Арина Х. — Новый текст Халитовой.';
  const oldOwners=[{childId:'child_amina'},{childId:'child_khalit'}];
  const remapped=remapCurrentBlockOwners({
    beforeText:before,afterText:after,priorOwners:oldOwners,children
  });
  assert.deepEqual(remapped,[{childId:'child_khalit'}]);
  const plan=planCurrentReport({...args,rawText:after,priorBlockOwners:remapped});
  assert.deepEqual(plan.recipients.map(x=>x.phone10),['9000000002','9000000003']);
  assert.equal(plan.owners[0].childId,'child_khalit');
});
test('editing both namesakes to a bare name requires clarification and cannot steal old owner',()=>{
  const priorOwners=[{childId:'child_amina'},{childId:'child_khalit'}];
  const previous='Арина А. — Разговор.\nАрина Х. — Рисовала.';
  const next='Арина — Рисовала.';
  const remapped=remapCurrentBlockOwners({beforeText:previous,afterText:next,
    priorOwners,children});
  assert.deepEqual(remapped,[undefined]);
  assert.deepEqual(planCurrentReport({...args,rawText:next,
    priorBlockOwners:remapped}).recipients,[]);
  const v=reviewCurrentReport({...args,rawText:next,correctionOf:'pub_old',
    headId:'pub_old'});
  assert.equal(v.conflicts.length,1);
  assert.notEqual(v.token,reviewCurrentReport({...args,rawText:next,
    correctionOf:'pub_old',headId:'pub_new'}).token);
});
test('editing the text of a uniquely verified block keeps the verified child',()=>{
  const before='Арина Х. — Утром играла.';
  const after='Арина Х. — Вечером рисовала.';
  const linked=remapCurrentBlockOwners({beforeText:before,afterText:after,
    priorOwners:[{childId:'child_khalit'}],children});
  assert.deepEqual(linked,[{childId:'child_khalit'}]);
});
test('one block cannot be assigned to two guardians of different children',()=>{
  const plan=planCurrentReport({...args,
    rawText:'Арина — Первый блок.\nАрина — Второй блок.',
    manualResolutions:[
      {index:0,choice:'child',childId:'child_khalit'},
      {index:1,choice:'child',childId:'child_khalit'}
    ]
  });
  assert.deepEqual(plan.recipients,[]);
  assert.equal(plan.owners.every(x=>x.blocked),true);
});


test('correcting a legacy decorated source does not shift numeric ownership onto a new block',()=>{
  const localChildren=[
    {child_id:'child_alert_a',registered_first_name:'Арсен',surname:'Тестов'},
    {child_id:'child_alert_b',registered_first_name:'Борис',surname:'Примеров'},
    {child_id:'child_alert_c',registered_first_name:'Вера',surname:'Образцова'}
  ];
  const raw='Арсен: Первый.\n❗ Борис: Второй.\nВера: Третий.';
  const remapped=remapCurrentBlockOwners({beforeText:raw,afterText:raw,
    children:localChildren,priorOwners:[{childId:'child_alert_a'},{childId:'child_alert_c'}]});
  assert.deepEqual(remapped,[{childId:'child_alert_a'},undefined,{childId:'child_alert_c'}]);
  const result=planCurrentReport({kind:'evening',rawText:raw,children:localChildren,
    profiles:localChildren.map((c,i)=>({phone10:'900000008'+i,child_id:c.child_id})),priorBlockOwners:remapped});
  assert.deepEqual(result.recipients.map(r=>r.text),['Арсен: Первый.','Борис: Второй.','Вера: Третий.']);
});


test('a superseded report submission never produces a success receipt',async()=>{
  const now=Date.now();
  const queries=[],writes=[];
  const sql={async begin(options,cb){
    const tx=async(strings,...values)=>{
      const q=strings.join('?').replace(/\s+/g,' ').trim();
      queries.push(q);
      if(q.includes('FROM background_jobs'))return [[]];
      if(q.includes('FROM report_submissions'))return [[]];
      if(q.includes('FROM parent_profiles'))return [[]];
      if(q.includes('FROM children'))return [[]];
      if(q.includes('FROM name_variants'))return [[]];
      if(q.includes('FROM report_publication_head'))return [[{
        publication_id:'synthetic_latest',revision:2,submitted_at:now
      }]];
      writes.push(q);throw new Error('Unexpected write: '+q);
    };
    return cb(tx);
  }};
  const reports=createCurrentReportSubmissionService(sql,{queuePush:false});
  await assert.rejects(reports.submit({
    kind:'morning',rawText:'Степан: Синтетический текст.',
    submissionId:'report_synthetic_superseded_001',
    authorId:'educator_synthetic',submittedAt:now-120000
  }),/Report source changed/);
  assert.deepEqual(writes,[],'A superseded source never writes into PostgreSQL');
  assert.ok(queries.some(q=>q.includes('FROM report_publication_head')));
});


test('clarification and explicit source correction share recovered clipboard boundaries',()=>{
  for(const separator of ['\u2028\u00a0\u2028',' ']){
    const rawText='Арина А. — Первый текст.'+separator+'Арина Х. — Второй текст.';
    const result=planCurrentReport({...args,rawText});
    assert.equal(result.recipients.length,3);
    const preview=reviewCurrentReport({...args,rawText:'Арина — Первая запись.'+separator+'Арина — Вторая запись.'});
    assert.deepEqual(preview.conflicts.map(x=>x.index),[0,1]);
    const old='Арина А. — Первый текст. Арина Х. — Второй текст.';
    const remapped=remapCurrentBlockOwners({beforeText:old,afterText:rawText,children,priorOwners:[{childId:'child_amina'}]});
    assert.deepEqual(remapped,[{childId:'child_amina'},undefined],
      'Historical numeric owner positions must not be reinterpreted');
  }
});
