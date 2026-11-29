const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('roster is available and phone/new-message screens cannot delete a profile',()=>{
  const html=read('tutors/next-settings.js'),phones=read('tutors/full-web.js'),newChat=read('chat-overlay/educator-new-chat.js');
  assert.match(html,/id="medsiTabRoster"/);
  assert.match(html,/id="medsiRosterPane"/);
  assert.match(html,/\/lab\/admin\/roster\/edit/);
  assert.doesNotMatch(phones,/card\.append\(title,del,meta,actions\)/);
  assert.doesNotMatch(newChat,/card\.append\(name,del,info\)/);
});


test('approved minimalist educator settings preserve reports, compact roster and child carousel',()=>{
  const js=read('tutors/next-settings.js'),css=read('tutors/next-settings.css'),html=read('tutors.html');
  assert.match(js,/Дети и родители/);
  assert.match(js,/medsi-child-deck-nav/);
  assert.match(js,/childPageIndex/);
  assert.match(js,/medsi-roster-line-actions/);
  assert.match(js,/medsi-raw-wave/);
  assert.match(js,/formatDisplayDate/);
  assert.match(js,/medsi-report-copy/);
  assert.doesNotMatch(js,/Групп имён:/);
  assert.match(css,/medsi-setting-tile/);
  assert.match(css,/One authoritative stylesheet/);
  assert.match(css,/\.medsi-tutor-reports \.medsi-child-report-pill/);
  assert.doesNotMatch(css,/dark layered Settings tiles/);
  assert.match(css,/medsi-tile-push\[data-enabled="1"\]/);
  assert.match(css,/medsi-roster-status-icon/);
  assert.match(html,/next-settings\.css\?v=20261129-copy-roster-template-1/);
  assert.match(html,/next-settings\.js\?v=20261129-copy-roster-template-1/);
  assert.doesNotMatch(js,/Выбрать ребёнка по сырому отчёту|Очистить удалённых детей/);
  assert.doesNotMatch(js,/Старая привязка — нужна проверка/);
  assert.match(js,/Нужна проверка привязки/);
  assert.doesNotMatch(js,/Родитель есть в боте/);
});

test('deleting the final linked parent removes the child directory row',()=>{
  const js=read('tutors/next-settings.js');
  assert.match(js,/child\.parents\.length>0/);
  assert.match(js,/for\(const parent of parents\)/);
  assert.match(js,/parent-delete/);
  assert.match(js,/accepted!==true/);
  assert.doesNotMatch(js,/let parent=parents\[0\]/);
});
test('red settings tile retains the original child deletion picker',()=>{
  const js=read('tutors/next-settings.js');
  assert.match(js,/<span class="medsi-tile-heading">Удалить ребёнка<\/span>/);
  assert.match(js,/openPicker\('Удалить ребёнка', 'deleteChildSelect', 'settingsDeleteChild'\)/);
});

test('roster status is shown above the corresponding icon instead of a global banner',()=>{
  const js=read('tutors/next-settings.js'),css=read('tutors/next-settings.css');
  assert.match(js,/button\.dataset\.tooltip=tooltip/);
  assert.match(js,/Утреннего отчёта нет/);
  assert.match(js,/Вечернего отчёта нет/);
  assert.match(js,/medsi-roster-tooltip-open/);
  assert.doesNotMatch(js,/medsiReportsFeedback'\)\.textContent=button\.getAttribute\('aria-label'\)/);
  assert.match(css,/\.medsi-roster-status-icon::after/);
  assert.match(css,/content:attr\(data-tooltip\)/);
  assert.match(css,/bottom:calc\(100% \+ 12px\)/);
});

test('mobile names stay readable and compact',()=>{
  const css=read('tutors/next-settings.css');
  assert.match(css,/#medsiNamesPane \{row-gap:9px\}/);
  assert.match(css,/\.medsi-name-word\{padding:7px 9px;font-size:14px\}/);
});

test('mobile child profile matches the landscape reference with side arrows and tinted data rows',()=>{
  const css=read('tutors/next-settings.css'),js=read('tutors/next-settings.js');
  assert.match(css,/@media\(max-width:650px\)/);
  const mobile=css.slice(css.indexOf('@media(max-width:650px)'));
  assert.match(mobile,/\.medsi-child-deck-nav\{\s*display:grid;grid-template-columns:34px minmax\(0,1fr\) 34px/);
  assert.match(mobile,/justify-self:stretch;width:100%;aspect-ratio:auto/);
  assert.match(mobile,/\.medsi-child-nav-arrow\{position:relative;inset:auto;width:34px;height:34px/);
  assert.match(mobile,/\.medsi-child-deck-identity\{\s*display:grid;grid-template-columns:minmax\(0,.95fr\) minmax\(0,1.5fr\)/);
  assert.match(mobile,/\.medsi-child-deck-name\{\s*width:auto;min-width:0;border:0;padding:0;text-align:left/);
  assert.match(mobile,/\.medsi-child-deck-name h3\{font-size:clamp\(15px,4vw,18px\)/);
  assert.match(mobile,/\.medsi-child-deck-identity\{gap:5px;grid-template-columns:minmax\(0,.9fr\) minmax\(0,1.5fr\)\}/);
  assert.match(mobile,/\.medsi-child-deck-detail-row\{\s*display:grid;grid-template-columns:25px minmax\(0,1fr\)/);
  assert.match(mobile,/border-radius:999px;background:#eef8fa/);
  assert.match(mobile,/@media\(max-width:355px\)/);
  assert.doesNotMatch(mobile,/width:min\(100%,224px\)/);
  // DOM structure and pagination are unchanged; reports and all parent rows still render.
  assert.match(js,/navigation\.append\(previous,identity,next\)/);
  assert.match(js,/for\(const parent of linkedParents\)/);
  assert.match(js,/detailRow\('phone','',parent\.phone\)/);
  assert.match(js,/pane\.append\(textNode\('p','medsi-child-deck-progress'/);
  // Desktop stays on its own horizontal grid, without mobile pill styling.
  assert.match(css,/\.medsi-child-deck-nav \{\s*display:grid;grid-template-columns:48px/);
});


test('raw morning and evening reports visually separate child blocks but keep one original editor',()=>{
  const js=read('tutors/next-settings.js');
  const css=read('tutors/next-settings.css');
  const start=js.indexOf('  function splitSourceChildBlocks(value){');
  const end=js.indexOf('  function renderSourceChildPreview(target,value){',start);
  assert.ok(start>=0&&end>start,'The raw source preview must use a pure text segmenter');
  const segment=new Function(js.slice(start,end)+';return splitSourceChildBlocks;')();
  const text=[
    'Арина Ал — Поделилась переживаниями.',
    'Михаил К. — Участвовал в занятии.',
    'Продолжение наблюдения.',
    'Общий комментарий: Пункты для врачей.'
  ].join('\n');
  const parts=segment(text);
  for(const heading of ['❗ Борис:', '‼️Борис —', 'Борис ❕:', 'Борис !!! -']){
    const decorated=segment('Арсен: Первый.\n'+heading+' Второй! ❗');
    assert.equal(decorated.length,2,heading);
    assert.equal(decorated[0].content,'Первый.');
    assert.equal(decorated[1].name,'Борис');
    assert.equal(decorated[1].content,'Второй! ❗');
  }
  assert.equal(parts.length,2);
  assert.equal(parts[0].name,'Арина Ал');
  assert.equal(parts[0].content,'Поделилась переживаниями.');
  assert.equal(parts[1].name,'Михаил К.');
  assert.match(parts[1].content,/Продолжение наблюдения/);
  assert.match(parts[1].content,/Общий комментарий/);
  assert.deepEqual(segment('Только текст, без детских блоков.'),
    [{type:'plain',content:'Только текст, без детских блоков.'}]);
  assert.match(js,/sourceKind==='morning'\|\|sourceKind==='evening'/);
  assert.match(js,/area\.value=originalSource\|\|''/);
  assert.match(js,/clarifier\.prepare\(\{kind,text,publicationId:/);
  assert.match(js,/entry\.rawText\|\|entry\.normalizedText/);
  assert.match(css,/\.medsi-source-child-block\{/);
  assert.match(css,/\.medsi-source-child-name\{font-weight:800/);
  assert.match(css,/\.medsi-raw-morning \.medsi-source-child-block/);
  assert.match(css,/\.medsi-raw-evening \.medsi-source-child-block/);
});


test('unlinked parent can be deleted without manual child assignment',async()=>{
  const source=read('tutors/next-settings.js');
  const begin=source.indexOf('function renderRoster(data){');
  const end=source.indexOf('  async function refreshRoster(',begin);
  assert.ok(begin>=0&&end>begin,'Directory renderer must remain extractable');
  const pane={tag:'div',className:'',children:[],replaceChildren(...items){this.children=[...items]},append(...items){this.children.push(...items)}};
  const node=(tag,className='',value='')=>({
    tag,className,textContent:String(value??''),children:[],dataset:{},
    append(...items){this.children.push(...items)},
    replaceChildren(...items){this.children=[...items]},
    setAttribute(){},
    classList:{add(){},remove(){},contains(){return false}}
  });
  const requests=[],confirms=[],feedback={textContent:''};
  const render=new Function('byId','textNode','icon','deleteIcon','rosterEdit','request','refreshRoster',
    'refreshLibrary','window','setTimeout','document',
    'const notifyOperation=message=>{byId("medsiReportsFeedback").textContent=message;};'+source.slice(begin,end)+'\nreturn renderRoster;')(
      id=>id==='medsiReportsFeedback'?feedback:pane,node,()=>'<svg/>','',()=>{},
      (...args)=>{requests.push(args);return Promise.resolve({ok:true,accepted:true})},
      ()=>true,()=>{}, {confirm:message=>{confirms.push(message);return true}},()=>{},{createElement:tag=>({...node(tag),focus(){}})}
    );
  const unlinked={phone10:'9000000091',phone:'89000000091',parentName:'Тестовый родитель',
    childName:'Новый ребёнок',relationship:'Мама',linked:false,registered:true,assignable:[{childId:'child_synthetic',label:'Новый ребёнок'}]};
  render({children:[],unlinked:[unlinked]});
  assert.equal(pane.children.length,2);
  assert.equal(pane.children.at(-1).className,'medsi-roster-copy');
  const card=pane.children[0];
  assert.equal(card.tag,'article');
  assert.match(card.className,/medsi-roster-line-unlinked/);
  const allText=JSON.stringify(card);
  assert.match(allText,/Новый ребёнок/);
  assert.match(allText,/Мама Тестовый/);
  assert.doesNotMatch(allText,/Тестовый родитель/);
  assert.match(allText,/89000000091/);
  const actions=card.children.find(item=>item.className==='medsi-roster-line-actions');
  assert.ok(actions);
  assert.equal(actions.children.length,3);
  const [morning,evening,del]=actions.children;
  assert.equal(morning.dataset.present,'?');
  assert.equal(evening.dataset.present,'?');
  assert.equal(morning.dataset.tooltip,'Утреннего отчёта нет');
  assert.equal(evening.dataset.tooltip,'Вечернего отчёта нет');
  assert.match(del.className,/medsi-roster-line-delete/);
  await del.onclick();
  assert.equal(confirms[0],
    'Удалить ребёнка Новый ребёнок из бота?\nЧат с родителем исчезнет, доступ к боту закроется.');
  assert.equal(requests.length,1);assert.equal(requests[0][0],'/lab/parent-delete');
  assert.equal(requests[0][2].phone,unlinked.phone);
  assert.match(requests[0][2].operationId,/^del_/);
  assert.doesNotMatch(allText,/medsi-roster-assignment|Назначить ребёнка/);
  const css=read('tutors/next-settings.css');
  assert.match(css,/\.medsi-roster-line-unlinked\{/);

});

test('linked child remains in the shared directory and unlinked parents are appended last',()=>{
  const js=read('tutors/next-settings.js');
  assert.match(js,/const unlinked=Array\.isArray\(data\?\.unlinked\)/);
  assert.match(js,/if\(!children\.length&&!unlinked\.length&&!needsReview\.length\)/);
  assert.match(js,/for\(const child of children\)/);
  assert.match(js,/for\(const parent of unlinked\)/);
  assert.doesNotMatch(js,/section\.append\(textNode\('h3','medsi-roster-unlinked-heading'/);
  assert.match(js,/pane\.append\(card\)/);
  assert.match(js,/\/lab\/admin\/roster/);
});


test('unlinked directory omits redundant bot-presence status',()=>{
  const js=read('tutors/next-settings.js');
  assert.doesNotMatch(js,/parent\.assignable|kind:'assign'|Назначить ребёнка|Очистить удалённых детей/);
  assert.doesNotMatch(js,/Родителя нет в боте|Регистрация родителя не подтверждена/);
  assert.match(js,/Утреннего отчёта нет/);
  assert.match(js,/Вечернего отчёта нет/);

  assert.doesNotMatch(js,/В боте:|Чат:|Утренний: не определён|Вечерний: не определён|Привязка: нет/);
  assert.doesNotMatch(js,/Нет привязки к госпитализации'\)\)/);
});

test('linked children first, muted unlinked and review profiles last; multi-parent deletion remains per profile',async()=>{
  const source=read('tutors/next-settings.js');
  const begin=source.indexOf('function renderRoster(data){');
  const end=source.indexOf('  async function refreshRoster(',begin);
  assert.ok(begin>=0&&end>begin);
  const pane={children:[],replaceChildren(...items){this.children=[...items]},append(...items){this.children.push(...items)}};
  const node=(tag,className='',value='')=>({
    tag,className,textContent:String(value??''),children:[],dataset:{},
    append(...items){this.children.push(...items)},
    replaceChildren(...items){this.children=[...items]},
    setAttribute(){},
    classList:{add(){},remove(){},contains(){return false}}
  });
  const requests=[],confirms=[],feedback={textContent:''};
  const render=new Function('byId','textNode','icon','deleteIcon','rosterEdit','request','refreshRoster',
    'refreshLibrary','window','setTimeout','document',
    'const notifyOperation=message=>{byId("medsiReportsFeedback").textContent=message;};'+source.slice(begin,end)+'\nreturn renderRoster;')(
    id=>id==='medsiReportsFeedback'?feedback:pane,node,()=>'<svg/>','',()=>{},
    (...args)=>{requests.push(args);return Promise.resolve({ok:true,accepted:true})},
    ()=>true,()=>{}, {confirm:message=>{confirms.push(message);return true}},()=>{},
    {createElement:tag=>({...node(tag),focus(){}})}
  );
  render({
    children:[{
      childId:'child_arina',
      firstName:'Арина',surname:'Халитова',morning:true,evening:false,
      parents:[
        {phone10:'9000000001',phone:'89000000001',parentName:'Мама',relationship:'Мама'},
        {phone10:'9000000002',phone:'89000000002',parentName:'Папа',relationship:'Папа'}
      ]
    }],
    unlinked:[{
      phone10:'9000000003',phone:'89000000003',childName:'Артём Тестов',
      parentName:'Другой родитель',relationship:'Мама'
    }],
    review:[{
      phone10:'9000000004',phone:'89000000004',childName:'Тестовый профиль',
      parentName:'Родитель для проверки',relationship:'Папа'
    }]
  });
  assert.equal(pane.children.length,4,'all profiles should be peer rows followed by the copy action');
  assert.equal(pane.children.at(-1).className,'medsi-roster-copy');
  assert.match(pane.children[0].className,/medsi-roster-line/);
  assert.doesNotMatch(pane.children[0].className,/medsi-roster-line-unlinked/);
  assert.match(pane.children[1].className,/medsi-roster-line-unlinked/);
  assert.match(pane.children[2].className,/medsi-roster-line-unlinked/);
  assert.match(JSON.stringify(pane.children[0]),/Арина/);
  assert.match(JSON.stringify(pane.children[1]),/Артём Тестов/);
  assert.match(JSON.stringify(pane.children[2]),/Тестовый профиль/);
  // Muted cards must use the same "Мама Имя" format as linked profiles.
  // Review cards and unlinked cards come from different rendering branches.
  const parentLabel=card=>card.children
    .find(child=>child.className==='medsi-roster-line-info').children
    .find(child=>child.className==='medsi-roster-line-parent').textContent;
  assert.equal(parentLabel(pane.children[1]),'Мама Другой');
  assert.equal(parentLabel(pane.children[2]),'Папа Родитель');
  assert.doesNotMatch(parentLabel(pane.children[1]),/Мама:/);
  assert.doesNotMatch(parentLabel(pane.children[2]),/Папа:/);
  const actions=pane.children[0].children.find(x=>x.className==='medsi-roster-line-actions');
  const del=actions.children.find(x=>x.className==='medsi-roster-line-delete');
  await del.onclick();
  assert.equal(confirms[0],
    'Удалить ребёнка Арина Халитова из бота?\nЧаты с родителями исчезнут, доступ к боту закроется.');
  assert.deepEqual(requests.map(x=>x[2].phone),['89000000001','89000000002']);
  assert.ok(requests.every(x=>x[0]==='/lab/parent-delete'));
  const css=read('tutors/next-settings.css');
  assert.match(css,/\.medsi-roster-line-unlinked\{[^}]*background:#f7f9fa/);
  assert.doesNotMatch(css,/\.medsi-roster-unlinked-heading/);
});

test('educator settings deletion uses the same short parent-access warning',()=>{
  const js=read('tutors/full-web.js');
  assert.match(js,/Чат с родителем исчезнет, доступ к боту закроется/);
  assert.doesNotMatch(js,/Вся история сообщений будет удалена/);
});

test('roster polling reuses the last good snapshot, coalesces requests and preserves edits',async()=>{
  const source=read('tutors/next-settings.js');
  const start=source.indexOf('  async function refreshRoster(');
  const end=source.indexOf('  function startRosterPolling()',start);
  assert.ok(start>=0&&end>start,'Roster refresh remains independently testable');
  const calls=[],notices=[],rendered=[],pending=[];
  let editing=false;
  const pane={querySelector:()=>editing?{}:null,replaceChildren(){}};
  const request=(path,method,body,options)=>{
    calls.push({path,method,body,options});
    return new Promise((resolve,reject)=>pending.push({resolve,reject}));
  };
  const factory=new Function('request','byId','notifyOperation','textNode','rendered',
    `let opened=true,activeTab='raw',rosterData=null,rosterRenderedSignature='',rosterRefreshPromise=null;
    function renderRoster(data){rosterRenderedSignature=JSON.stringify(data);rendered.push(data);}
    `+source.slice(start,end)+`
    return {refreshRoster,setTab:value=>{activeTab=value;},snapshot:()=>rosterData};`);
  const controller=factory(request,()=>pane,value=>notices.push(value),
    (_tag,_className,value)=>value,rendered);
  const original={ok:true,children:[{childId:'synthetic-a',morning:false,evening:false}]};
  const first=controller.refreshRoster({silent:true});
  const overlap=controller.refreshRoster({silent:true});
  assert.equal(calls.length,1,'background ticks never overlap queries');
  assert.deepEqual(calls[0],{path:'/lab/admin/roster',method:'GET',body:undefined,options:{silent:true}});
  pending.shift().resolve(original);
  await Promise.all([first,overlap]);
  assert.deepEqual(controller.snapshot(),original);
  assert.equal(rendered.length,0,'another tab should keep the roster cached without rendering');
  controller.setTab('roster');
  const second=controller.refreshRoster({silent:true});
  pending.shift().resolve(original);
  await second;
  assert.equal(rendered.length,1);
  const third=controller.refreshRoster({silent:true});
  pending.shift().resolve(original);
  await third;
  assert.equal(rendered.length,1,'identical background data should not reset the cards');
  editing=true;
  const changed={ok:true,children:[{childId:'synthetic-a',morning:true,evening:false}]};
  const fourth=controller.refreshRoster({silent:true});
  pending.shift().resolve(changed);
  await fourth;
  assert.deepEqual(controller.snapshot(),changed);
  assert.equal(rendered.length,1,'a background response must not close an editor');
  const forced=controller.refreshRoster({silent:true,force:true,renderEvenIfEditing:true});
  pending.shift().resolve(changed);
  await forced;
  assert.equal(rendered.length,2,'a completed edit should repaint even when server data is unchanged');
  const failed=controller.refreshRoster({silent:true});
  pending.shift().reject(new Error('Synthetic connection failure'));
  assert.equal(await failed,false);
  assert.deepEqual(controller.snapshot(),changed,'network errors retain last confirmed roster data');
  assert.equal(notices.length,0,'background polling should not spam failure popups');
});

test('roster refresh runs only in the open reports-and-names panel',()=>{
  const js=read('tutors/next-settings.js'),html=read('tutors.html');
  assert.match(js,/const ROSTER_REFRESH_MS=15000/);
  assert.match(js,/function startRosterPolling\(\)/);
  assert.match(js,/if\(opened&&!document.hidden\)void refreshRoster\(\{silent:true\}\)/);
  assert.match(js,/function stopRosterPolling\(\)/);
  assert.match(js,/library.classList.remove\('hidden'\);\s*startRosterPolling\(\)/);
  assert.match(js,/stopRosterPolling\(\);\s*\/\/ Return to the settings cards/);
  assert.match(js,/if\(!silent\)beginOperation\(\)/);
  assert.match(html,/next-settings\.js\?v=20261129-copy-roster-template-1/);
});

test('educator report tabs use four columns only on wide desktop layouts',()=>{
  const css=read('tutors/next-settings.css'),html=read('tutors.html');
  assert.match(html,/<html[^>]*data-assistant-role="educator"/);
  assert.match(css,/\.medsi-reports-switch\s*\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css,/@media \(min-width:850px\) and \(hover:hover\) and \(pointer:fine\)\s*\{\s*html\[data-assistant-role="educator"\] \.medsi-reports-switch\s*\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}\s*\}/);
  assert.match(css,/@media\(max-width:650px\)\s*\{[\s\S]*?\.medsi-reports-switch button\{min-height:48px/);
  const doctor=read('doctors.html');
  assert.doesNotMatch(doctor,/<html[^>]*data-assistant-role="educator"/);
});

test('educator patient shortcut opens the doctors list after the existing session check and returns to educators',async()=>{
  const html=read('tutors.html'),css=read('tutors/full-web-fixes.css'),doctorHtml=read('doctors.html'),panel=read('doctors/panel.js');
  assert.match(html,/<button id="tutorSettingsOpen"[^>]*>[^\n]*<\/button>\s*<a id="tutorPatientsOpen" class="tutor-settings-open tutor-patients-open" href="\/doctors\?view=patients&amp;from=tutors"[^>]*><svg[^>]*stroke="#67a6ae" stroke-width="1\.7"[^>]*>/);
  assert.match(css,/\.tutor-settings-open\.tutor-patients-open\{left:64px;/);
  assert.match(css,/@media\(max-width:560px\)\{\.tutor-settings-open\.tutor-patients-open\{left:57px\}\}/);
  assert.match(css,/body:not\(\[data-screen="screenChoose"\]\) \.tutor-settings-open\{display:none\}/);
  assert.match(doctorHtml,/id="patientBack"[^>]*data-home/);
  assert.match(panel,/await request\('\/session'\);await enter\(\)/);
  assert.match(panel,/await request\('\/login',\{body:\{login,password\}\}\);id\('tutorPassword'\)\.value='';enter\(\)/);
  const entry=panel.match(/  const entry=new URLSearchParams\(location\.search\);\n  const fromTutors=[^\n]+;/)?.[0];
  const enter=panel.slice(panel.indexOf('  async function enter(){'),panel.indexOf('  async function restore(){'));
  const requestSource=panel.slice(panel.indexOf('  let renewedSession='),panel.indexOf('  window.MedsiDoctors='));
  assert.match(requestSource,/medsi_d1_educator_session_v1/);
  assert.match(requestSource,/X-Medsi-Chat-Session/);
  assert.match(requestSource,/fromTutors\?educatorPath\(path\):path/);
  assert.doesNotMatch(requestSource,/location\.replace/);
  assert.match(panel,/if\(fromTutors\)\{\s*hidden\('authForm',true\);/);
  assert.match(panel,/if\(fromTutors\)return;\s*const button=id\('tutorLoginBtn'\)/);
  assert.match(doctorHtml,/id="patientEntryBack"/);
  const back=panel.slice(panel.indexOf("  document.querySelectorAll('[data-home]')"),panel.indexOf('  let attempt;'));
  assert.ok(entry&&enter&&back);
  for(const [search,direct] of [['?view=patients&from=tutors',true],['',false],['?view=patients&from=other',false]]){
    const calls=[],patient={id:'patientBack',setAttribute:(key,value)=>calls.push([key,value])},other={id:'other'};
    const loc={search,replace:url=>calls.push(url)};
    let resolveRead;
    const readGate=new Promise(resolve=>{resolveRead=resolve});
    const opening=new Function('location','URLSearchParams','hidden','id','show','loadPatients','document','patientEntryReady','leavePatientEntry',entry+'\n'+enter+'\n'+back+'\nreturn enter();')(
      loc,URLSearchParams,()=>{},()=>patient,name=>calls.push(name),()=>{calls.push('loadPatients');return readGate},
      {querySelectorAll:()=>[patient,other]},()=>calls.push('ready'),()=>loc.replace('/tutors'));
    if(direct){
      assert.deepEqual(calls,[['aria-label','В панель воспитателей'],'loadPatients']);
      resolveRead();
    }
    await opening;
    if(direct)assert.deepEqual(calls.slice(-2),['screenPatients','ready']);
    assert.equal(calls.includes('screenPatients'),direct);
    assert.equal(calls.includes('loadPatients'),direct);
    assert.equal(calls.includes('screenChoose'),!direct);
    patient.onclick();
    assert.equal(calls.at(-1),direct?'/tutors':'screenChoose');
    other.onclick();
    assert.equal(calls.at(-1),'screenChoose');
  }
});


test('patient shortcut uses chat session, renews once on rejection and never redirects or calls doctor writes',async()=>{
  const panel=read('doctors/panel.js');
  const source=panel.slice(panel.indexOf('  let renewedSession='),panel.indexOf('  window.MedsiDoctors='));
  function harness(initial,renewOK=true,rejectAll=false){
    const calls=[],storage=new Map([['medsi_tutor_session_v1','saved-login']]);
    if(initial)storage.set('medsi_d1_educator_session_v1',JSON.stringify(initial));
    const request=new Function('fromTutors','localStorage','location','AbortController','fetch','setTimeout','clearTimeout',source+';return request')(
      true,{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
      {replace:()=>assert.fail('unexpected redirect'),reload:()=>assert.fail('unexpected reload')},
      AbortController,async(url,opts)=>{
        calls.push({url,opts});
        if(url==='/__session/api'){
          assert.deepEqual(JSON.parse(opts.body),{action:'api',method:'verifyTutorSession',args:['saved-login']});
          return {status:200,ok:true,json:async()=>({ok:true,result:renewOK?
            {ok:true,d1Session:{token:'renewed',expiresAt:Date.now()+86400000}}:{ok:false}})};
        }
        const token=opts.headers['X-Medsi-Chat-Session'];
        const ok=!rejectAll&&['valid','renewed'].includes(token);
        return {status:ok?200:401,ok,json:async()=>({ok})};
      },setTimeout,clearTimeout);
    return {request,calls};
  }
  const expiry=Date.now()+86400000;
  const healthy=harness({token:'valid',expiresAt:expiry});
  await healthy.request('/session');await healthy.request('/patients?includeHidden=1&refresh=1');
  assert.deepEqual(healthy.calls.map(x=>x.url),['/doctors/api/educator-session','/doctors/api/educator-patients?includeHidden=1&refresh=1']);
  for(const path of ['/login','/discharge','/patient-visibility','/reports','/diagnostics','/phones','/psychology'])
    await assert.rejects(healthy.request(path,{body:{}}),/Действие недоступно/);
  assert.equal(healthy.calls.length,2);
  const stale=harness({token:'rejected',expiresAt:expiry});
  await stale.request('/session');await stale.request('/patients');
  assert.deepEqual(stale.calls.map(x=>x.url),['/doctors/api/educator-session','/__session/api','/doctors/api/educator-session','/doctors/api/educator-patients']);
  assert.equal(stale.calls.at(-1).opts.headers['X-Medsi-Chat-Session'],'renewed');
  for(const initial of [null,{token:'expired',expiresAt:1}]){
    const absent=harness(initial);await absent.request('/session');
    assert.deepEqual(absent.calls.map(x=>x.url),['/__session/api','/doctors/api/educator-session']);
  }
  const denied=harness({token:'rejected',expiresAt:expiry},false);
  await assert.rejects(denied.request('/session'),/Сохранённый вход/);
  const rejected=harness({token:'rejected',expiresAt:expiry},true,true);
  await assert.rejects(rejected.request('/session'));
  assert.equal(rejected.calls.length,3);
});

test('patient shortcut keeps menu visible until an authenticated same-origin frame announces readiness',()=>{
  const html=read('tutors.html'),doctorHtml=read('doctors.html'),panel=read('doctors/panel.js');
  const script=html.match(/<script>\s*(\(function\(\)\{\s*\/\/ Keep the working menu visible[\s\S]*?\}\)\(\);)\s*<\/script>/)?.[1];
  assert.ok(script);
  assert.match(doctorHtml,/html\[data-patient-entry="pending"\] #tutorAuthGate\{visibility:hidden\}/);
  assert.match(panel,/await loadPatients\(\);\s*hidden\('tutorAuthGate',true\);[\s\S]*?show\('screenPatients'\);\s*patientEntryReady\(\)/);
  assert.match(panel,/if\(embedded\)window.parent.postMessage\('medsi-patients-close',location.origin\)/);
  const events={},docEvents={},linkEvents={},frames=[],dialogs=[],timers=new Map(),navigations=[];
  let busy=false,next=0;
  const link={href:'https://example.test/doctors?view=patients&from=tutors',addEventListener:(k,fn)=>linkEvents[k]=fn,
    getClientRects:()=>[{}],contains:target=>target===link,setAttribute:()=>busy=true,removeAttribute:()=>busy=false};
  class Dialog{
    constructor(){this.style={};this.open=false;this.events={};dialogs.push(this)}
    setAttribute(){} appendChild(frame){this.frame=frame} addEventListener(k,fn){this.events[k]=fn}
    showModal(){this.open=true} close(){this.open=false;this.events.close?.()} remove(){this.removed=true}
  }
  const document={body:{dataset:{screen:'screenChoose'},appendChild(){}},getElementById:()=>link,
    addEventListener:(k,fn)=>docEvents[k]=fn,createElement:tag=>{
      if(tag==='dialog')return new Dialog();
      const frame={style:{},contentWindow:{}};frames.push(frame);return frame;
    }};
  const window={addEventListener:(k,fn)=>events[k]=fn};
  const location={origin:'https://example.test',assign:url=>navigations.push(url)};
  new Function('document','window','location','HTMLDialogElement','setTimeout','clearTimeout',script)(
    document,window,location,Dialog,(fn,ms)=>{timers.set(++next,{fn,ms});return next},id=>timers.delete(id));
  const click=()=>linkEvents.click({button:0,preventDefault(){}});
  const signal=(data,origin=location.origin,source=frames.at(-1).contentWindow)=>events.message({data,origin,source});
  click();click();
  assert.equal(dialogs.length,1);assert.equal(dialogs[0].open,false);assert.equal(busy,true);
  assert.match(frames[0].src,/embedded=1$/);
  signal('medsi-patients-ready','https://other.test');signal('medsi-patients-ready',location.origin,{});
  assert.equal(dialogs[0].open,false);
  signal('medsi-patients-ready');assert.equal(dialogs[0].open,true);assert.equal(busy,false);
  signal('medsi-patients-close');assert.equal(dialogs[0].removed,true);
  click();docEvents.click({target:{}});assert.equal(dialogs[1].removed,true);
  signal('medsi-patients-ready');assert.equal(dialogs[1].open,false);
  click();document.body.dataset.screen='screenPhones';signal('medsi-patients-ready');
  assert.equal(dialogs[2].removed,true);assert.equal(dialogs[2].open,false);
  document.body.dataset.screen='screenChoose';click();
  [...timers.values()][0].fn();assert.deepEqual(navigations,[link.href]);assert.equal(dialogs[3].removed,true);
});

test('report template copies all visible child names in display order, with initials only for namesakes',async()=>{
  const source=read('tutors/next-settings.js');
  const begin=source.indexOf('  function rosterReportTemplate('),end=source.indexOf('  async function refreshRoster(',begin);
  assert.ok(begin>=0&&end>begin);
  const calls=[],messages=[],pane={children:[],append(node){this.children.push(node)}};
  const textNode=(tag,className,text)=>({tag,className,textContent:text,children:[],append(item){this.children.push(item)}});
  const make=new Function('textNode','icon','navigator','notifyOperation',source.slice(begin,end)+';return {rosterReportTemplate,appendRosterCopy};');
  const controller=make(textNode,()=>'<svg/>',{clipboard:{writeText:async value=>calls.push(value)}},value=>messages.push(value));
  const children=[
    {childId:'1',firstName:'Маша',surname:'Иванова',morning:false,evening:false,parents:[{parentName:'Родитель Секретов'}]},
    {childId:'2',firstName:'Саша',surname:'Петров',morning:true,evening:false},
    {childId:'3',firstName:'Миша',surname:'Сидоров',morning:false,evening:false},
    {childId:'4',firstName:'саша',surname:'Андреев',morning:false,evening:true},
    {childId:'2',firstName:'Саша',surname:'Петров'},
    {childId:'5',firstName:'Лена',surname:'Кузнецова'}
  ];
  const unlinked=[{childName:'Лена Орлова',parentName:'Не копировать'},{childName:'Дима',parentName:'Родитель'}];
  const review=[{childName:'Ребёнок не указан'},{childName:'Коля Смирнов',parentName:'Не копировать'}];
  const expected='Маша -\n\nСаша П. -\n\nМиша -\n\nсаша А. -\n\nЛена К. -\n\nЛена О. -\n\nДима -\n\nКоля -';
  assert.equal(controller.rosterReportTemplate(children,unlinked,review),expected);
  controller.appendRosterCopy(pane,children,unlinked,review);
  const button=pane.children[0];
  assert.equal(button.type,'button');assert.equal(button.disabled,false);
  assert.equal(button.children[0].textContent,'Скопировать для отчёта');
  assert.equal(calls.length,0);
  await button.onclick();
  assert.deepEqual(calls,[expected]);assert.deepEqual(messages,['Список для отчёта скопирован.']);
  assert.equal(controller.rosterReportTemplate([{firstName:'Саша',surname:'Петров'},{firstName:'Саша',surname:'Павлов'},{firstName:'Саша',surname:'Андреев'}],[],[]),'Саша П. (1) -\n\nСаша П. (2) -\n\nСаша А. -');
  assert.equal(controller.rosterReportTemplate([{firstName:'Ёлка',surname:'Борисова'},{firstName:'Елка',surname:'Волкова'}],[],[]),'Ёлка Б. -\n\nЕлка В. -');
  controller.appendRosterCopy(pane,[],[],[]);assert.equal(pane.children[1].disabled,true);
  await pane.children[1].onclick();assert.equal(calls.length,1);
  const failure=make(textNode,()=>'<svg/>',{clipboard:{writeText:async()=>{throw Error('Denied')}}},value=>messages.push(value));
  failure.appendRosterCopy(pane,children,[],[]);await pane.children[2].onclick();
  assert.match(messages.at(-1),/Не удалось скопировать/);
  assert.match(read('tutors/next-settings.css'),/\.medsi-roster-copy\{/);
});
