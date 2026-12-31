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
  assert.match(html,/next-settings\.css\?v=20261231-roster-room-number-1/);
  assert.match(html,/next-settings\.js\?v=20261231-roster-room-empty-1/);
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
test('red settings tile signs out; child deletion remains in the roster',()=>{
  const js=read('tutors/next-settings.js');
  assert.match(js,/<span class="medsi-tile-heading">Выйти из панели<\/span>/);
  assert.doesNotMatch(js,/medsiDeleteParentCard/);
  assert.match(js,/window\.medsiLogoutTutor/);
  assert.match(js,/Удалить ребёнка из справочника/);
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
  const validation=require('../tutors/report-validation.js');
  const segment=new Function('MedsiReportValidation',js.slice(start,end)+';return splitSourceChildBlocks;')(validation);
  const text=[
    'Арина Ал — Поделилась переживаниями.',
    'Михаил К. — Участвовал в занятии.',
    'Продолжение наблюдения.',
    'Общий комментарий: Пункты для врачей.'
  ].join('\n');
  const parts=segment(text);
  for(const separator of ['\u2028\u00a0\u2028','\u2029',' ']){
    const result=segment('Алёна — Первый текст.'+separator+'Павел: Второй текст.');
    assert.equal(result.length,2);
    assert.equal(result[0].content.trim(),'Первый текст.');
    assert.equal(result[1].name,'Павел');
    assert.equal(result[1].content,'Второй текст.');
  }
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
  assert.doesNotMatch(allText,/89000000091/);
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
  requests.length=0;confirms.length=0;
  render({children:[],unlinked:[unlinked,{...unlinked,phone10:'9000000092',phone:'89000000092',childName:'НОВЫЙ  ребёнок',parentName:'Второй родитель',relationship:'Папа'},
    {...unlinked,phone10:'9000000093',phone:'89000000093',childName:'Новый'},
    {...unlinked,phone10:'9000000094',phone:'89000000094',childName:'Новый'}]});
  assert.equal(pane.children.length,4,'same full label groups; bare names remain separate');
  const grouped=pane.children[0],groupInfo=grouped.children[0];
  const rows=groupInfo.children.filter(x=>x.className==='medsi-roster-pending-parent');
  assert.equal(rows.length,2);
  assert.match(JSON.stringify(rows[0]),/Мама Тестовый/);
  assert.doesNotMatch(JSON.stringify(rows[0]),/89000000091/);
  assert.match(JSON.stringify(rows[1]),/Папа Второй/);
  assert.doesNotMatch(JSON.stringify(rows[1]),/89000000092/);
  await rows[1].children[1].onclick();
  assert.match(confirms[0],/только профиль родителя/);
  assert.equal(requests.length,1);assert.equal(requests[0][2].phone,'89000000092');
  const css=read('tutors/next-settings.css');
  assert.match(css,/\.medsi-roster-line-unlinked\{/);

});

test('linked and unlinked children share the chronological directory',()=>{
  const js=read('tutors/next-settings.js');
  assert.match(js,/const unlinked=Array\.isArray\(data\?\.unlinked\)/);
  assert.match(js,/if\(!children\.length&&!unlinked\.length&&!needsReview\.length\)/);
  assert.match(js,/for\(const child of children\)/);
  assert.match(js,/for\(const parent of unlinked\)/);
  assert.doesNotMatch(js,/section\.append\(textNode\('h3','medsi-roster-unlinked-heading'/);
  assert.match(js,/entries\.sort\(rosterRoomFirst\)/);
  assert.match(js,/for\(const \{card,roomNumber\} of entries\)/);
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

test('linked and muted profiles preserve actions and fall back to stable order without dates',async()=>{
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
  assert.doesNotMatch(JSON.stringify(pane.children.slice(0,3)),/8900000000[1-4]/);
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
  assert.match(js,/stopRosterPolling\(\);\s*if\(returnToSettings\)/);
  assert.match(js,/if\(!silent\)beginOperation\(\)/);
  assert.match(html,/next-settings\.js\?v=20261231-roster-room-empty-1/);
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

test('educator patient shortcut is a native shared screen with one existing session',()=>{
  const html=read('tutors.html'),doctorHtml=read('doctors.html'),panel=read('doctors/panel.js'),main=read('tutors/full-web.js'),shared=read('tutors/shared-patients.js');
  assert.match(html,/id="tutorPatientsOpen" class="btn menu-card menu-card-patients/);
  assert.ok(html.indexOf('id="btnParentChats"')<html.indexOf('id="tutorPatientsOpen"'));
  for(const page of [html,doctorHtml])assert.match(page,/tutors\/shared-patients\.js/);
  assert.doesNotMatch(html,/medsi-patients-ready|embedded=1/);
  assert.match(main,/MedsiPatients\.mount\(\{/);
  assert.match(main,/canEdit:!staffPreview&&window\.MedsiStaffPermissions\.can\(staffRole,'discharge'\)/);
  assert.match(main,/if\(body\|\|!path\.startsWith\('\/patients\?'\)\)throw/);
  assert.match(main,/MedsiOverlayTransport\.request\(await ensureD1Fresh\(\),'\/doctors\/api\/educator-patients'/);
  assert.match(main,/panel\.loadPatients\(panel\.hasData\(\)\)/);
  assert.match(panel,/MedsiPatients\.mount\(\{request,canEdit:!fromTutors,/);
  assert.match(shared,/editable:false,hideable:false/);
  assert.doesNotMatch(shared,/Загружаем список/);
  assert.match(read('chat-overlay/gesture-navigation.js'),/if\(screen==='screenPatients'\)return\(\)=>click\(document.getElementById\('patientBack'\)\)/);
});
 
test('patient shortcut uses chat session, renews on rejection and permits only educator status writes',async()=>{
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
  await healthy.request('/walk-permission',{body:{patientId:'synthetic',allowed:true}});
  await healthy.request('/eeg-completion',{body:{patientId:'synthetic',completed:true}});
  assert.deepEqual(healthy.calls.slice(2).map(x=>x.url),['/doctors/api/educator-walk-permission','/doctors/api/educator-eeg-completion']);
  assert.ok(healthy.calls.slice(2).every(x=>x.opts.method==='POST'&&x.opts.headers['content-type']==='application/json'));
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

test('native patient prewarm coalesces reads and keeps last confirmed rows after a failure',async()=>{
  const source=read('tutors/shared-patients.js');
  const elements=new Map(),node=()=>({textContent:'',children:[],dataset:{},classList:{toggle(){}},
    replaceChildren(...items){this.children=items},append(...items){this.children.push(...items)},setAttribute(){}});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,{...node(),value:'',scrollTop:0});return elements.get(id)},createElement:node,createTextNode:value=>value};
  const window={};new Function('window','document',source)(window,document);
  const calls=[],pending=[];
  const panel=window.MedsiPatients.mount({canEdit:false,request:path=>{calls.push(path);return new Promise((resolve,reject)=>pending.push({resolve,reject}));}});
  const one=panel.loadPatients(true),two=panel.loadPatients(true);
  assert.equal(calls.length,1);
  pending.shift().resolve({patients:[{id:'synthetic',childName:'Тест',parents:[],admission:'2026-11-01',discharge:'2026-12-01',editable:true,hideable:true}]});
  await Promise.all([one,two]);assert.equal(panel.hasData(),true);
  assert.equal(panel.snapshot()[0].editable,false);assert.equal(panel.snapshot()[0].hideable,false);
  assert.equal(elements.get('patientCount').textContent,'Пациентов в отделении: 1');
  const refresh=panel.loadPatients(true);pending.shift().reject(Error('synthetic outage'));await refresh;
  assert.equal(panel.snapshot().length,1);assert.equal(elements.get('patientCount').textContent,'Пациентов в отделении: 1');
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
  const expected='Маша -\n\nСаша П. -\n\nМиша -\n\nСаша А. -\n\nЛена К. -\n\nЛена О. -\n\nДима -\n\nКоля -';
  assert.equal(controller.rosterReportTemplate(children,unlinked,review),expected);
  controller.appendRosterCopy(pane,children,unlinked,review);
  const button=pane.children[0];
  assert.equal(button.type,'button');assert.equal(button.disabled,false);
  assert.equal(button.children[0].textContent,'Скопировать для отчёта');
  assert.equal(calls.length,0);
  await button.onclick();
  assert.deepEqual(calls,[expected]);assert.deepEqual(messages,['Список для отчёта скопирован.']);
  assert.equal(controller.rosterReportTemplate([{firstName:'Саша',surname:'Петров'},{firstName:'Саша',surname:'Павлов'},{firstName:'Саша',surname:'Андреев'}],[],[]),'Саша Пе -\n\nСаша Па -\n\nСаша А. -');
  assert.equal(controller.rosterReportTemplate([{firstName:'Саша',surname:'Митин'},{firstName:'Саша',surname:'Малинов'}],[],[]),'Саша Ми -\n\nСаша Ма -');
  assert.equal(controller.rosterReportTemplate([{firstName:'Саша',surname:'Миронов'},{firstName:'Саша',surname:'Милов'}],[],[]),'Саша Мир -\n\nСаша Мил -');
  assert.equal(controller.rosterReportTemplate([{firstName:'Саша',surname:'Митин'}],[{childName:'Саша Малинов'}],[]),'Саша Ми -\n\nСаша Ма -');
  assert.equal(controller.rosterReportTemplate([{firstName:'Саша',surname:'Митин'},{firstName:'Саша',surname:'Митин'}],[],[]),'Саша М. (1) -\n\nСаша М. (2) -');
  assert.equal(controller.rosterReportTemplate([{firstName:'Ёлка',surname:'Борисова'},{firstName:'Елка',surname:'Волкова'}],[],[]),'Ёлка Б. -\n\nЕлка В. -');
  controller.appendRosterCopy(pane,[],[],[]);assert.equal(pane.children[1].disabled,true);
  await pane.children[1].onclick();assert.equal(calls.length,1);
  const failure=make(textNode,()=>'<svg/>',{clipboard:{writeText:async()=>{throw Error('Denied')}}},value=>messages.push(value));
  failure.appendRosterCopy(pane,children,[],[]);await pane.children[2].onclick();
  assert.match(messages.at(-1),/Не удалось скопировать/);
  assert.match(read('tutors/next-settings.css'),/\.medsi-roster-copy\{/);
});


test('staff home uses one wave geometry and equal-height cards with single-line labels',()=>{
  const css=read('tutors/home-card-concept-v4.css'),html=read('tutors.html'),scroll=read('tutors/page-scroll.js'),main=read('tutors/full-web.js');
  const polish=css.slice(css.indexOf('/* Final shared staff dashboard geometry'));
  assert.match(polish,/height:108px!important/);
  assert.match(polish,/\.menu-card::after\{[\s\S]*?background:var\(--medsi-home-wave\)/);
  assert.match(polish,/white-space:nowrap!important/);
  assert.match(polish,/\.frame\.choose-mode \.scene\{[^}]*overflow:visible!important/);
  assert.match(read('tutors/next-settings.js'),/Контакты родителей всех детей/);
  assert.doesNotMatch(scroll,/setTimeout\(|addEventListener\('load'|addEventListener\('pageshow'/);
  const warm=main.slice(main.indexOf('  function warmPatientPanel(){'),main.indexOf('  let patientPoll'));
  assert.match(warm,/const calendar=getWardCalendar\(\);[\s\S]*calendar\?\.warm\(\);[\s\S]*getPatientPanel\(\)\?\.loadPatients\(true\)/);
  assert.doesNotMatch(warm,/setTimeout/);
});
test('calendar labels omit patronymics and redundant discharge metadata without changing patient identity',()=>{
  const source=read('tutors/ward-calendar.js');
  const helper=source.slice(source.indexOf('  function calendarChildName('),source.indexOf('  const button='));
  const label=new Function(helper+';return calendarChildName')();
  assert.equal(label('Тестов Иван Иванович 15 лет'),'Тестов Иван');
  assert.equal(label('Тестова Анна Сергеевна'),'Тестова Анна');
  assert.equal(label('Анна Тестова'),'Анна Тестова');
  assert.equal(label('Анна'),'Анна');
  for(const role of ['doctor','psychologist','director'])assert.equal(label('Тестов Иван Иванович 15 лет',role),'Тестов Иван Иванович');
  assert.equal(label('Тестов Иван Иванович','administrator'),'Тестов Иван');
  assert.doesNotMatch(source,/Из списка пациентов/);
});
test('mascot follows page-wide mouse and touch without consuming scroll gestures',()=>{
  const events={},windowEvents={},styles={},timers=[];
  let time=1000,raf=null;
  const character={style:{setProperty:(key,value)=>styles[key]=Number.parseFloat(value)}};
  const launcher={querySelector:()=>character,getBoundingClientRect:()=>({left:100,top:100,width:100,height:100})};
  const doc={hidden:false,body:{dataset:{screen:'screenChoose'}},querySelector:()=>launcher,addEventListener:(k,fn,opts)=>{assert.equal(opts.passive,true);events[k]=fn}};
  const win={addEventListener:(k,fn)=>windowEvents[k]=fn};
  new Function('document','window','Date','matchMedia','requestAnimationFrame','setInterval',read('parents/mascot.js'))(
    doc,win,{now:()=>time},()=>({matches:false}),fn=>{raf=fn;return 1},fn=>timers.push(fn));
  events.pointerdown({pointerType:'touch',clientX:0,clientY:0});
  const gaze=[styles['--gaze-x'],styles['--gaze-y']];
  assert.ok(gaze.every(v=>v<0));
  time+=3999;timers[0]();assert.deepEqual([styles['--gaze-x'],styles['--gaze-y']],gaze);
  time+=1;events.pointermove({pointerType:'mouse',clientX:500,clientY:500});raf();
  assert.ok(styles['--gaze-x']>0&&styles['--gaze-y']>0);
});

test('staff cards use balanced responsive typography with a modest full-width hierarchy',()=>{
  const css=read('tutors/home-card-concept-v4.css');
  const wide=css.slice(css.indexOf('/* Full-width cards keep'),css.indexOf('/* Longer contact labels'));
  assert.match(wide,/\.educator-actions > :is\(\.menu-card-chat,\.menu-card-patients\) \.menu-card-title\{\s*font-size:clamp\(16px,4\.5vw,19px\)!important/);
  assert.match(wide,/\.menu-card-text\{\s*font-size:clamp\(13px,3\.5vw,16px\)!important/);
  assert.match(wide,/height:auto!important/);
  assert.doesNotMatch(wide,/\.grid2/);
  assert.match(css,/\.grid2 \.menu-card-title\{\s*font-size:clamp\(12px,3\.55vw,17px\)!important/);
  assert.match(css,/\.menu-card-text\{font-size:clamp\(12\.5px,3\.4vw,15\.5px\)!important/);
  assert.match(read('tutors.html'),/home-card-concept-v4\.css\?v=20261202-contact-labels-1/);
  assert.match(read('doctors.html'),/home-card-concept-v4\.css\?v=20261202-contact-labels-1/);
});

test('classic card waves have distinct tints and near discharge uses coral',()=>{
 const css=read('tutors/home-card-concept-v4.css');
 const polish=css.slice(css.indexOf('/* Final shared staff dashboard geometry'),css.indexOf('/* Full-width cards keep'));
 assert.doesNotMatch(polish,/--medsi-home-wave:url/);
 for(const [name,color] of [['morning','ffef9e'],['evening','c7e5ff'],['therapy','ffe0ee'],['phones','f3c8fc'],['reports','ffe0d3'],['directory','d8f3ff'],['patients','ffdfce'],['chat','ccfff0']]){
   assert.match(css,new RegExp('\\.menu-card-'+name+'\\{[^}]*--medsi-home-wave:url\\("[^"]*%23'+color));
 }
 assert.match(css,/\.menu-card-chat::after\{height:61%;opacity:\.9\}/);
 assert.match(read('tutors/shared-patients.css'),/data-tone="soon"\]\s*\{[^}]*#f8b0a5[^}]*#e58178/);
});

test('staff home places primary role action first and secondary action below report grid',()=>{
 const html=read('tutors.html'),main=read('tutors/full-web.js'),settings=read('tutors/next-settings.js');
 assert.ok(html.indexOf('id="btnParentChats"')<html.indexOf('id="btnMorning"'));
 assert.ok(html.indexOf('id="btnParentPhones"')<html.indexOf('id="tutorPatientsOpen"'));
 assert.ok(html.indexOf('id="tutorPatientsOpen"')<html.indexOf('id="tutorQrCard"'));
 assert.doesNotMatch(main,/host\.insertBefore\(patients,chat\)|host\.append\(chat\)/);
 assert.doesNotMatch(html,/id="medsi(?:OpenReportLibrary|ParentDirectoryCard)"/);
 assert.match(settings,/id="medsiOpenReportLibrary" class="medsi-setting-tile/);
 assert.match(settings,/id="medsiParentDirectoryCard" class="medsi-setting-tile/);
 assert.match(read('tutors/ward-calendar.css'),/\.ward-calendar-annual input\[type="checkbox"\]\{[^}]*flex:0 0 19px/);
 assert.match(html,/route==='\/admin'\|\|route==='\/administrator'/);
});

test('staff card content starts at a common top inset and patient card has a coral gradient',()=>{
 const css=read('tutors/home-card-concept-v4.css');
 const polish=css.slice(css.indexOf('/* Final shared staff dashboard geometry'),css.indexOf('/* Full-width cards keep'));
 assert.match(polish,/justify-content:flex-start!important;align-items:flex-start!important;text-align:left;gap:8px!important;padding:18px 12px 12px!important/);
 assert.doesNotMatch(polish,/justify-content:center!important/);
 assert.match(css,/\.menu-card-patients\{background-image:linear-gradient\(128deg,#ffb99d,#ef8b78\)/);
 assert.match(css,/padding:18px 15px 15px!important;\s*height:auto!important/);
});

test('settings restore the historic six-tile order',()=>{
 const html=read('tutors/next-settings.js');
 const grid=html.slice(html.indexOf('root.innerHTML'),html.indexOf('settingsBody.prepend'));
 const order=[...grid.matchAll(/<button type="button" id="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(order,['medsiOpenReportLibrary','medsiPushCard','medsiParentPreviewCard','medsiBroadcastCard','medsiParentDirectoryCard','medsiLogoutCard']);
});
test('calendar manual event titles and custom icon precedence',()=>{
 const source=read('tutors/ward-calendar.js');
 const helper=source.slice(source.indexOf('  const categories='),source.indexOf('  const calendarIcon='));
 const resolve=new Function(helper+';return eventIcon')();
 assert.equal(resolve({category:'therapy'})[0],'Групповая терапия');
 assert.equal(resolve({category:'therapy',icon:'gift'})[0],'Подарок');
 assert.equal(resolve({category:'vacation',icon:'gift'})[0],'Подарок');
 assert.equal(resolve({category:'vacation',icon:''})[0],'Отпуск');
 assert.equal(resolve({category:'discharge',icon:'gift'})[0],'Выписка');
 assert.equal(resolve({category:'therapy',icon:'constructor'})[0],'Групповая терапия');
 const label=new Function(source.slice(source.indexOf('    function eventLabel('),source.indexOf('    function eventRow('))+';return eventLabel')();
 assert.equal(label({category:'therapy',title:'Тест'}),'Тест');
 assert.equal(label({category:'vacation',title:'Отпуск',staffName:'Сотрудник'}),'Сотрудник');
 assert.match(source,/icon:kind.value==='vacation'\?'':chosenIcon/);
 assert.match(source,/kind.onchange=\(\)=>\{sync\(\);updateIcons\(\)\}/);
 assert.match(read('tutors/ward-calendar.css'),/input\[type="date"\].*min-width:0/);
});

test('staff home uses the approved calendar summary and universal subtitle for each role',()=>{
 const html=read('tutors.html'),main=read('tutors/full-web.js'),calendar=read('tutors/ward-calendar.js'),css=read('tutors/ward-calendar.css');
 const script=html.match(/<script>\s*\(function\(\)\{\s*var route=[\s\S]*?<\/script>/)[0].replace(/^<script>|<\/script>$/g,'');
 for(const [pathname,role] of [['/tutors','educator'],['/doctors','doctor'],['/psychology','psychologist'],['/admin','administrator'],['/administrator','administrator'],['/admin/','administrator']]){
   const window={},document={documentElement:{dataset:{}}};new Function('window','document','location',script)(window,document,{pathname});assert.equal(window.MedsiStaffRole,role);
 }
 for(const file of ['tutors.html','doctors.html'])assert.ok(read(file).includes('Панель воспитателей, психологов и врачей для связи с родителями, отчётов и списка пациентов'));
 assert.doesNotMatch(main,/subtitle\.textContent=/);
 assert.match(calendar,/Сегодня есть события/);assert.match(calendar,/Сегодня нет событий/);assert.match(calendar,/summary\.hidden=!expand/);
 assert.match(css,/\.ward-calendar-summary\[hidden\]\{display:none!important/);
});

test('all staff settings preserve the push tile and add a logout tile',async()=>{
 const settings=read('tutors/next-settings.js'),main=read('tutors/full-web.js'),panel=read('tutors/tutor-push-panel.js'),auth=read('tutors/push-auth.js');
 assert.match(settings,/Выйти из панели/);assert.doesNotMatch(settings,/medsiPushCard'\)\.classList\.add\('hidden'\)|\['medsiPushCard',/);
 assert.match(main,/if\(manage\)\{refreshSettings\(\);refreshDeletionJobs\(\)\}updatePushControl\(\)/);
 assert.doesNotMatch(panel,/MedsiStaffRole.*return/);
 for(const role of ['educator','doctor','psychologist','administrator']){
  const requests=[],window={MedsiStaffRole:role,location:{origin:'https://example.test'},fetch:async(input,init)=>{requests.push({input,body:JSON.parse(init.body)});return {ok:true}}};
  const key='medsi_tutor_session_v1'+(role==='administrator'?'_administrator':'');
  new Function('window','localStorage','URL',auth)(window,{getItem:k=>k===key?'synthetic-role-token':null},URL);
  await window.fetch('/push/subscribe',{body:JSON.stringify({role:'educator'})});
  await window.fetch('/push/unsubscribe',{body:JSON.stringify({role:'educator'})});
  await window.fetch('https://other.test/push/subscribe',{body:JSON.stringify({role:'educator'})});
  assert.equal(requests[0].body[role==='administrator'?'staffSession':'tutorToken'],'synthetic-role-token');
  assert.deepEqual(requests[0].body,requests[1].body);assert.deepEqual(requests[2].body,{role:'educator'});
 }
});

test('shared staff login storage is separate from admin and background calls cannot clear a fresh login',async()=>{
 const source=read('tutors/full-web.js');
 assert.match(source,/const TUTOR_KEY='medsi_tutor_session_v1'\+\(administrator\?'_administrator':''\)/);
 assert.match(source,/const D1_KEY='medsi_d1_educator_session_v1'\+roleSuffix/);
 const fragment=source.slice(source.indexOf('  function requestFreshD1(){'),source.indexOf('  function scheduleD1Warm(){'));
 let calls=0,cleared=0,saved=0,resolve;
 const harness=new Function('callApi','clearAuth','showGate','extractD1','saveAuth',`const requireCurrentTeam=()=>{},checkTeamRole=()=>true;const staffPreview=false;let authReady=false,tutorToken='',d1RefreshPromise=null; ${fragment};return {requestFreshD1,login(t){authReady=true;tutorToken=t},logout(){authReady=false;tutorToken=''}}`)(()=>{calls++;return new Promise(r=>resolve=r)},()=>cleared++,()=>{},r=>r.d1Session,()=>saved++);
 await assert.rejects(harness.requestFreshD1(),/AUTH_REQUIRED/);assert.equal(calls,0);
 harness.login('old');const pending=harness.requestFreshD1();harness.login('new');resolve({ok:false});await assert.rejects(pending,/AUTH_CHANGED/);assert.equal(cleared,0);assert.equal(saved,0);
 const good=harness.requestFreshD1();resolve({ok:true,d1Session:{token:'role-token'}});assert.equal((await good).token,'role-token');assert.equal(saved,1);
});

test('calendar month layout is compact with centered SVG navigation and date cells',()=>{
 const js=read('tutors/ward-calendar.js'),css=read('tutors/ward-calendar.css');
 assert.match(js,/prev\.innerHTML=svg\('<path d="m15 6-6 6 6 6"/);
 assert.match(js,/next\.innerHTML=svg\('<path d="m9 6 6 6-6 6"/);
 assert.match(js,/daySubtitle\.textContent=weekdayLabel\(selected\)/);
 assert.match(js,/dayHeader\.append\(dateHeading,daySubtitle\)/);
 assert.match(js,/cell\.append\(node\('span','ward-calendar-day-number',i\)\)/);
 assert.match(css,/\.ward-calendar-screen \.ward-calendar-shell\{[^}]*width:min\(100%,420px\);min-height:0/);
 assert.match(css,/\.ward-calendar-month\{[^}]*width:min\(100%,372px\)/);
 assert.match(css,/\.ward-calendar-cell \.ward-calendar-dots\{position:absolute;left:50%;bottom:4px;transform:translateX\(-50%\)/);
 for(const file of ['tutors.html','doctors.html'])assert.match(read(file),/<p class="educator-start-subtitle">Панель воспитателей, психологов и врачей для связи с родителями, отчётов и списка пациентов<\/p>/);
});


test('staff report cards open only the existing submission forms authorized for the role',()=>{
 const source=read('tutors/full-web.js');
 const fragment=source.slice(source.indexOf('  const canWriteReport='),source.indexOf('  async function submitReportPayload('));
 for(const staffRole of ['educator','doctor','psychologist','administrator']){
  const nodes=new Map(),screens=[];
  const get=id=>{if(!nodes.has(id))nodes.set(id,{dataset:{},classList:{add(){},remove(){}},value:''});return nodes.get(id)};
  const permissions=require('../tutors/staff-permissions.js');
  const open=new Function('window','staffRole','$','scheduleD1Warm','setScreen',fragment+';return openReport')({MedsiStaffPermissions:permissions},staffRole,get,()=>{},(...args)=>screens.push(args));
  for(const kind of ['morning','evening','psychology']){const before=screens.length;open(kind);const allowed=permissions.canSubmitReport(staffRole,kind);assert.equal(screens.length,before+Number(allowed));if(allowed){assert.equal(get('btnSend').dataset.type,kind);assert.equal(screens.at(-1)[0],'screenForm');}}
  assert.equal(screens.length,['educator','administrator'].includes(staffRole)?3:staffRole==='psychologist'?1:0);
 }
 assert.doesNotMatch(source,/Посмотреть отчёт\./);
});


test('specialist dashboards keep patient-first order and a role-scoped turquoise palette',()=>{
 const css=read('tutors/home-card-concept-v4.css'),html=read('tutors.html'),main=read('tutors/full-web.js');
 assert.ok(html.indexOf('id="btnParentChats"')<html.indexOf('id="btnMorning"'));
 assert.ok(html.indexOf('id="btnParentPhones"')<html.indexOf('id="tutorPatientsOpen"'));
 assert.doesNotMatch(main,/configureStaffHome|host\.insertBefore\(patients,chat\)/);
 assert.ok(css.includes("html:is([data-staff-theme=\"scandi\"],[data-staff-role=\"doctor\"]:not([data-staff-theme]),[data-staff-view=\"doctor\"]:not([data-staff-theme])) body[data-screen=\"screenChoose\"] #screenChoose .educator-actions .menu-card{background-image:linear-gradient(128deg,#83dbd2,#3cb9c5)"));
 const calendar=read('tutors/ward-calendar.js');
 assert.match(calendar,/const specialist=!permissions\.can\(role,'chats'\)/);
 assert.match(calendar,/extraGrid\.append\(reportsCard,directoryCard,therapyCard,phonesCard\)/);
 assert.match(calendar,/secondaryGrid\.append\(therapyCard,phonesCard\)/);
 assert.match(calendar,/host\.insertBefore\(patientsCard,chatCard\)/);
 assert.match(calendar,/window\.MedsiStaffRole==='doctor'\)homeShift\.show\(\)/);
 assert.match(css,/\.menu-card-chat\{background-image:linear-gradient\(128deg,#55dcb1,#19bfb3\)/);
 assert.match(css,/\.menu-card-patients\{background-image:linear-gradient\(128deg,#ffb99d,#ef8b78\)/);
});

test('calendar shift editing and vacations are available on selected dates',()=>{
 const source=read('tutors/ward-calendar.js');
 assert.match(source,/selected=day;dayShift\.show\(\);render\(\)/);
 assert.match(source,/request\('\/calendar\/staff'\)/);
 assert.match(source,/snapshot\.plannedNames\|\|snapshot\.names/);
 assert.match(source,/event\.category!=='vacation'/);
 assert.match(source,/vacationSection\.hidden=!vacations\.length/);
});

test('calendar scroll and admin visual preview remain role scoped',()=>{
 const css=read('tutors/ward-calendar.css'),calendar=read('tutors/ward-calendar.js'),html=read('tutors.html');
 assert.match(css,/#screenCalendar\.ward-calendar-screen:not\(\.hidden\)[^}]*overflow-y:auto!important/);
 assert.match(html,/id="staffViewOpen"/);
 assert.match(calendar,/if\(actualRole!=='administrator'\)return/);
 assert.match(calendar,/if\(previewing\(\)&&event\.target\.closest\('\.menu-card'\)\)/);
 assert.match(calendar,/if\(previewing\(\)\|\|busy\|\|!snapshot/);
});

test('doctor cards recolor original waves without overriding their geometry',()=>{
 const css=read('tutors/home-card-concept-v4.css');
 const marker='/* Doctor-only muted color palette';
 const split=css.indexOf(marker),original=css.slice(0,split),doctor=css.slice(split,css.indexOf('/* Teal design uses'));
 assert.ok(split>0);
 assert.doesNotMatch(doctor,/\.menu-card::after\s*\{/);
 for(const name of ['patients','reports','directory','therapy','phones']){
   const re=new RegExp('\\.menu-card-'+name+'\\{[^}]*?--medsi-home-wave:(url\\("[^"]+"\\))','g');
   const source=[...original.matchAll(re)].at(-1)[1];
   const scoped=[...doctor.matchAll(re)].at(-1)[1];
   const tints={patients:'d6f6f1',reports:'f8e2bf',phones:'dbeafb',therapy:'f4d9e7',directory:'e2eaf0'};
   assert.equal(scoped,source.replace(/%23[0-9a-f]{6}/i,'%23'+tints[name]));
 }
});
test('shift role order and doctor pastel tags are scoped to the requested panels',()=>{
 const js=read('tutors/ward-calendar.js'),css=read('tutors/ward-calendar.css');
 assert.match(js,/const roles=\[\['doctor','Врачи'\],\['educator','Воспитатели'\],\['psychologist','Психологи'\],\['night','Ночь'\],\['nurse','Медсестра'\]\]/);
 assert.match(css,/html:is\(\[data-staff-role="doctor"\],\[data-staff-view="doctor"\]\)[^\n]*\.ward-shift-tag[^\n]*background:var\(--shift-tag-pastel\);color:var\(--shift-tag-ink\)/);
 assert.match(read('tutors.html'),/Контакты родителей детей, лежавших в клинике\.<\/span>/);
});

test('lighter solid staff tags exclude doctor and doctor preview',()=>{
 const css=read('tutors/ward-calendar.css');
 const block=css.slice(css.indexOf('/* Lighter solid tags inspired'));
 assert.ok(block.startsWith('/* Lighter solid tags inspired'));
 const expected=[["nurse","#efbd4b"],["psychologist","#e88fb7"],["educator","#59c59f"],["doctor","#6a9ed9"],["night","#9b75d4"],["kind-morning","#efb347"],["kind-midday","#59c59f"],["kind-evening","#86bef0"],["kind-double","#bba0ea"]];
 for(const [role,color] of expected)assert.ok(block.includes("html:not(:is([data-staff-role=\"doctor\"],[data-staff-view=\"doctor\"]))"+' .ward-shift-'+role+'{--shift-tag-fill:'+color+'}'));
 assert.match(read('tutors.html'),/ward-calendar\.css\?v=20261130-event-description-1/);
});

test('doctor report library has two equal tabs without hidden grid gaps',()=>{
 const js=read('tutors/next-settings.js'),css=read('tutors/next-settings.css');
 assert.match(js,/if\(!educator\)\{\s*byId\('medsiTabNames'\)\.classList\.add\('hidden'\)/);
 assert.match(js,/if\(staffRole==='doctor'\)byId\('medsiTabRoster'\)\.classList\.add\('hidden'\)/);
 assert.match(js,/staffRole==='doctor'&&kind==='roster'\)\)kind='raw'/);
 assert.match(css,/html\[data-staff-role="doctor"\] \.medsi-reports-switch\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.medsi-reports-switch button\.hidden\{display:none!important\}/);
});
test('doctor phone description is role-specific and card descriptions end in periods',()=>{
 const html=read('tutors.html'),js=read('tutors/ward-calendar.js');
 assert.match(js,/phoneDescription\.textContent=\['doctor','director','psychologist'\]\.includes\(role\)\?'Контакты родителей текущих детей в стационаре\.':'Дать ребёнку позвонить родителю\.'/);
 const descriptions=[...html.matchAll(/<span class="menu-card-text">([^<]+)<\/span>/g)].map(m=>m[1]);
 assert.ok(descriptions.length>=8);
 assert.ok(descriptions.every(text=>text.endsWith('.')));
});

test('patient shortcut activates on the first stationary touch but never on a scroll or cancellation',()=>{
 const source=read('tutors/shared-patients.js'),window={};
 new Function('window','document',source)(window,{});
 for(const role of ['educator','doctor','psychologist','administrator','legacy doctor']){
   const handlers={},button={disabled:false,addEventListener:(name,fn,options)=>{handlers[name]={fn,options}}};
   let opened=0;window.MedsiPatients.bindOpen(button,()=>opened++);
   const touch=(x=50,y=50,id=1)=>({identifier:id,clientX:x,clientY:y});
   let prevented=0;
   const fire=(name,touches,changedTouches=[],cancelable=true)=>handlers[name].fn({touches,changedTouches,cancelable,preventDefault(){prevented++}});
   fire('touchstart',[touch()]);fire('touchend',[],[touch()]);
   assert.equal(opened,1,role);assert.equal(prevented,1);
   assert.equal(handlers.touchend.options.passive,false);
   fire('touchstart',[touch()]);fire('touchmove',[touch(50,80)]);fire('touchend',[],[touch(50,80)]);
   assert.equal(opened,1);
   fire('touchstart',[touch()]);fire('touchcancel',[]);fire('touchend',[],[touch()]);
   assert.equal(opened,1);
   fire('touchstart',[touch()]);fire('touchend',[],[touch()],false);assert.equal(opened,1);
   fire('touchstart',[touch()]);fire('touchend',[],[touch(80,50)]);assert.equal(opened,1);
   handlers.click.fn();assert.equal(opened,2);
 }
 const main=read('tutors/full-web.js'),legacy=read('doctors/panel.js');
 assert.match(main,/MedsiPatients\.bindOpen\(patientShortcut,openPatientPanel\)/);
 assert.match(main,/administrator&&document\.documentElement\.dataset\.staffView/);
 assert.match(legacy,/MedsiPatients\.bindOpen\(id\('doctorPatients'\),openPatients\)/);
});

test('doctor dashboard uses approved muted gradients and white text with soft shadows',()=>{
 const css=read('tutors/home-card-concept-v4.css');
 const scope="html:is([data-staff-theme=\"scandi\"],[data-staff-role=\"doctor\"]:not([data-staff-theme]),[data-staff-view=\"doctor\"]:not([data-staff-theme])) body[data-screen=\"screenChoose\"] #screenChoose .educator-actions ";
 const palette={"reports":["#e9bd82","#d4a364","#f8e2bf"],"phones":["#abc6e5","#87acd3","#dbeafb"],"therapy":["#dea7c6","#c68eaf","#f4d9e7"],"directory":["#b1c2d0","#93a9bd","#e2eaf0"]};
 for(const [card,[start,end]] of Object.entries(palette))assert.ok(css.includes(scope+'.menu-card-'+card+'{background-image:linear-gradient(128deg,'+start+','+end+')!important;'));
 assert.ok(css.includes(scope+'.menu-card .menu-card-title{color:#fff!important;text-shadow:0 1.2px 1.5px rgba(37,44,51,.44)!important;'));
 assert.ok(css.includes(scope+'.menu-card .menu-card-text{color:#fff!important;text-shadow:0 1px 1.4px rgba(37,44,51,.36)!important;'));
});

test('staff themes persist independently per role and reject unsupported themes',()=>{
 const src=read('tutors/staff-theme.js'),storage=new Map();
 const make=role=>{
  const html={dataset:{staffRole:role}},document={documentElement:html,addEventListener(){}};
  const window={MedsiStaffRole:role,addEventListener(){}};
  new Function('window','document','localStorage','MutationObserver',src)(window,document,{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},class{observe(){}});
  return {html,api:window.MedsiStaffTheme};
 };
 const d=make('doctor');assert.equal(d.html.dataset.staffTheme,'scandi');
 assert.equal(d.api.choose('teal'),true);assert.equal(make('doctor').html.dataset.staffTheme,'teal');
 assert.equal(d.api.choose('night'),false);
 const p=make('psychologist');assert.equal(p.html.dataset.staffTheme,'color');
 assert.equal(p.api.choose('scandi'),true);assert.equal(make('psychologist').html.dataset.staffTheme,'scandi');
 const e=make('educator');assert.equal(e.html.dataset.staffTheme,'color');
 assert.equal(e.api.choose('scandi'),false);assert.equal(e.api.choose('night'),true);assert.equal(make('educator').html.dataset.staffTheme,'night');
 const a=make('administrator');assert.equal(a.html.dataset.staffTheme,'color');assert.equal(a.api.choose('night'),true);
 a.html.dataset.staffView='doctor';a.api.sync();assert.equal(a.html.dataset.staffTheme,'teal');
 assert.equal(a.api.choose('night'),false);assert.equal(a.api.choose('color'),true);assert.equal(make('doctor').html.dataset.staffTheme,'color');
 a.html.dataset.staffView='psychologist';a.api.sync();assert.equal(a.html.dataset.staffTheme,'scandi');assert.equal(a.api.choose('teal'),true);assert.equal(make('psychologist').html.dataset.staffTheme,'teal');
 delete a.html.dataset.staffView;a.api.sync();assert.equal(a.html.dataset.staffTheme,'night');assert.equal(make('administrator').html.dataset.staffTheme,'night');
 const css=read('tutors/staff-theme.css');assert.match(css,/html\[data-staff-theme="night"\][^\n]*#chatThreadBox/);
});

test('calendar disclosure is independent from month entry and unchanged reads avoid repaint',()=>{
 const js=read('tutors/ward-calendar.js');
 assert.match(js,/calendarToggle=button\('ward-calendar-disclosure'/);
 assert.match(js,/openCalendar=button\('ward-calendar-open','',open\)/);
 assert.match(js,/const expand=summaryPreference\?\?items.length>0/);
 assert.match(js,/if\(changed\(summary,key\)\)/);
 assert.match(js,/if\(!changed\(rows,signature\)\)return/);
 assert.match(js,/prefers-reduced-motion: reduce/);
});
test('doctor colored theme uses educator green, gold and blue',()=>{
 const css=read('tutors/home-card-concept-v4.css');
 const scope="html[data-staff-theme=\"color\"]:is([data-staff-role=\"doctor\"],[data-staff-view=\"doctor\"]) body[data-screen=\"screenChoose\"] #screenChoose .educator-actions ";
 for(const [card,colors] of Object.entries({patients:'#55dcb1,#19bfb3',reports:'#ffe071,#ffb82f',directory:'#96ccff,#4097ef'}))
   assert.ok(css.includes(scope+'.menu-card-'+card+'{background-image:linear-gradient(128deg,'+colors+')!important;'));
});

test('doctor-only login is stored separately and push never attaches a shared token for that account',async()=>{
 const source=read('tutors/full-web.js');
 assert.match(source,/const DIRECTOR_KEY='medsi_doctor_only_session_v1'/);
 assert.match(source,/authStorageKey=staffRole==='doctor'&&!tutorToken.startsWith\('tutor1\.'\)\?DIRECTOR_KEY:TUTOR_KEY/);
 assert.match(source,/authStorageKey=staffRole==='doctor'&&safeGet\(DIRECTOR_KEY\)\?DIRECTOR_KEY:TUTOR_KEY/);
 assert.match(source,/safeRemove\(authStorageKey\);safeRemove\(D1_KEY\)/);
 const auth=read('tutors/push-auth.js'),calls=[];
 const window={MedsiStaffRole:'doctor',location:{origin:'https://example.test'},fetch:async(input,init)=>{calls.push(JSON.parse(init.body));return {ok:true}}};
 new Function('window','localStorage','URL',auth)(window,{getItem:k=>k==='medsi_doctor_only_session_v1'?'doctor-only-token':k==='medsi_tutor_session_v1'?'shared-token':null},URL);
 await window.fetch('/push/subscribe',{body:JSON.stringify({role:'educator'})});
 assert.deepEqual(calls[0],{role:'educator',staffSession:'doctor-only-token'});
});

test('team entry chooses the authenticated role after reload and preserves old routes',()=>{
 const html=read('tutors.html'),script=html.match(/<script>\s*\(function\(\)\{\s*var route=[\s\S]*?<\/script>/)[0].replace(/^<script>|<\/script>$/g,'');
 for(const role of ['educator','doctor','psychologist','administrator']){
  const window={},document={documentElement:{dataset:{}}};
  new Function('window','document','location','localStorage',script)(window,document,{pathname:'/team'},{getItem:()=>JSON.stringify({role,token:'synthetic'})});
  assert.equal(window.MedsiTeamRoute,true);assert.equal(window.MedsiStaffRole,role);
 }
 assert.match(html,/id="staffAccountsOpen"/);
 const js=read('tutors/full-web.js');
 assert.match(js,/verifyTeamAccess/);assert.match(js,/verifyTeamSession/);
 assert.match(js,/location.replace\('\/team'\)/);
 const accounts=read('tutors/team-accounts.js');
 assert.match(accounts,/staffRole|MedsiStaffRole/);assert.match(accounts,/teamLegacyRevoke/);
});
test('chat eye directly toggles read state without exposing pin or child deletion actions',()=>{
 const js=read('chat-overlay/educator-chat.js');
 const controls=js.slice(js.indexOf('    function makeControls('),js.indexOf('    function makeCard('));
 assert.match(controls,/controls.append\(makeReadToggle\(chat,isRead\)\)/);
 assert.doesNotMatch(controls,/Pin|Delete|Menu/);
 assert.match(js,/transport.markUnread\(session,chat.phone\)/);
 assert.match(js,/transport.markRead\(session,'educator',chat.phone\)/);
 assert.doesNotMatch(js,/childDeleteModal/);
});

test('administrator toolbar balances two controls on each side at both viewport sizes',()=>{
 const home=read('tutors/home-card-concept-v4.css'),accounts=read('tutors/team-accounts.css'),theme=read('tutors/staff-theme.css');
 assert.ok(home.includes('.staff-view-open{left:auto;right:64px;'));
 assert.ok(home.includes('@media(max-width:560px){.staff-view-open{right:57px}}'));
 assert.ok(home.includes('.staff-view-open.is-preview{color:#319da7}'));
 assert.ok(accounts.includes('.staff-accounts-open{left:64px;'));
 assert.ok(accounts.includes('.staff-accounts-open{left:57px}'));
 assert.ok(theme.includes('.staff-theme-open{left:auto!important;right:8px;'));
});

test('shared role matrix is identical for browser and server and defaults to no access',()=>{
 const permissions=require('../tutors/staff-permissions.js'),window={};
 new Function('window','module',read('tutors/staff-permissions.js'))(window,undefined);
 for(const role of ['educator','doctor','psychologist','director','administrator','parent','unknown'])for(const feature of ['calendar','patients','discharge','phones','chats','dailyReports','therapy','archive','directory','manage','accounts','unknown'])assert.equal(window.MedsiStaffPermissions.can(role,feature),permissions.can(role,feature));
 assert.equal(permissions.can('director','chats'),false);assert.equal(permissions.can('director','accounts'),false);assert.equal(permissions.can('director','archive'),true);assert.equal(permissions.can('psychologist','archive'),false);assert.equal(permissions.can('parent','calendar'),false);assert.equal(permissions.can('constructor','chats'),false);
});

test('staff therapy reader and child history use parent formatting and role capabilities',()=>{
 const p=require('../tutors/staff-permissions.js'),html=read('tutors.html'),main=read('tutors/full-web.js'),library=read('tutors/next-settings.js'),history=read('tutors/staff-report-history.js');
 for(const role of ['doctor','director']){assert.equal(p.can(role,'therapyView'),true);assert.equal(p.canSubmitReport(role,'psychology'),false);}
 assert.equal(p.can('administrator','therapyView'),true);assert.equal(p.canSubmitReport('administrator','psychology'),true);assert.equal(p.canSubmitReport('psychologist','psychology'),true);assert.equal(p.can('psychologist','therapyView'),false);
 assert.match(html,/parents\/psychology-format\.js/);assert.match(main,/btnPsychology'\)\.addEventListener\('click',openTherapy\)/);assert.match(library,/История отчётов/);assert.match(library,/therapyView'\)\&\&!permissions\.canSubmitReport\(staffRole,'psychology'\)\?\['morning','evening'\]/);
 assert.match(history,/MedsiPsychologyFormatter\.render/);assert.match(history,/child-report-history/);assert.match(history,/staff\/therapy\/history/);assert.match(history,/report-calendar-day/);
});

test('administrator eye offers three preview buttons without replacing team authentication',()=>{
 const html=read('tutors.html'),calendar=read('tutors/ward-calendar.js'),main=read('tutors/full-web.js'),preview=read('tutors/staff-preview.js');
 const script=html.match(/<script>\s*\(function\(\)\{\s*var route=[\s\S]*?<\/script>/)[0].replace(/^<script>|<\/script>$/g,'');
 const saved={role:'administrator',token:'admin-token'};
 for(const path of ['/team','/admin','/administrator'])for(const profile of ['educator','doctor','psychologist','director']){
  const window={},document={documentElement:{dataset:{}}},storage={getItem:()=>JSON.stringify({profile,token:'preview-token'})};
  new Function('window','document','location','localStorage','sessionStorage',script)(window,document,{pathname:path,search:'?staffPreview=1'},{getItem:()=>JSON.stringify(saved)},storage);
  assert.equal(window.MedsiStaffPreview,true);assert.equal(window.MedsiStaffRole,profile==='director'?'doctor':profile);assert.equal(window.MedsiStaffPreviewGrant.token,'preview-token');
 }
 const window={},document={documentElement:{dataset:{}}};
 new Function('window','document','location','localStorage','sessionStorage',script)(window,document,{pathname:'/doctors',search:'?staffPreview=1'},{getItem:()=>JSON.stringify(saved)},{getItem:()=>JSON.stringify({profile:'director',token:'preview-token'})});
 assert.equal(window.MedsiStaffPreview,false);
 assert.match(calendar,/\['director','Директор','#555b63'/);
 const definitions=calendar.slice(calendar.indexOf('const defs=[',calendar.indexOf('function installStaffPreview')),calendar.indexOf('let opening=false;',calendar.indexOf('function installStaffPreview')));
 assert.deepEqual([...definitions.matchAll(/\['(psychologist|educator|doctor|director)',/g)].map(m=>m[1]),['psychologist','doctor','director']);

 assert.match(calendar,/if\(actualRole!=='administrator'\)return/);
 assert.match(calendar,/fetch\('\/lab\/staff-preview'/);
 assert.match(main,/fetch\('\/lab\/staff-preview\/session'/);
 assert.match(main,/function safeSet\(key,val\)\{if\(staffPreview\)return/);
 assert.match(preview,/method!=='GET'&&method!=='HEAD'/);
 assert.match(preview,/headers.set\('X-Medsi-Chat-Session',grant\?\.token/);
 assert.match(read('tutors/tutor-push-panel.js'),/if\(window.MedsiStaffPreview\)return/);
});

test('shared calendar exposes optional multiline event descriptions safely',()=>{
 const js=read('tutors/ward-calendar.js'),css=read('tutors/ward-calendar.css');
 assert.ok(js.includes("field('Описание (необязательно)',node('textarea'))"));
 assert.ok(js.includes("description.value=event?.description||''"));
 assert.ok(js.includes("description:description.value.trim()"));
 assert.ok(js.includes("node('p','ward-calendar-event-description',event.description)"));
 assert.match(css,/\.ward-calendar-event-description\{[^}]*white-space:pre-wrap/);
 for(const html of ['tutors.html','doctors.html']){
   assert.match(read(html),/ward-calendar\.css\?v=20261130-event-description-1/);
   assert.match(read(html),/ward-calendar\.js\?v=20261231-preview-three-1/);
 }
});

test('child report cards group identical texts per kind, retain differences and separate parent details',()=>{
 for(const source of ['tutors/next-settings.js','doctors/reports.js']){
  const js=read(source),start=js.indexOf('  function groupChildReports('),end=js.indexOf('  let childPageIndex',start);
  const group=new Function(js.slice(start,end)+';return groupChildReports;')();
  const views=[{phone10:'9000000001',reports:{morning:'Same',evening:'First'}},{phone10:'9000000002',reports:{morning:'Same',evening:'Second'}}];
  assert.deepEqual(group(views,'morning'),[{current:'Same',members:views}]);
  assert.equal(group(views,'evening').length,2);
  assert.equal(group([...views,{reports:{morning:''}}],'morning').length,2);
  assert.doesNotMatch(js,/detailRow\('child','Ребёнок:'/);
  assert.match(js,/medsi-child-deck-parent/);
 }
 assert.match(read('tutors/next-settings.js'),/phone10s:members\.map/);
});

test('therapy home button prioritizes sending for staff writers and viewing for doctors and directors',async()=>{
 const p=require('../tutors/staff-permissions.js'),main=read('tutors/full-web.js'),start=main.indexOf('  async function openTherapy(){'),end=main.indexOf('  function openReport(',start);
 for(const [role,expected] of [['educator','send'],['administrator','send'],['psychologist','send'],['doctor','view'],['director','view'],['unknown','']]){
  const calls=[],window={MedsiStaffPermissions:p,MedsiStaffReportHistory:{openTherapy(){calls.push('view')}}};
  const run=new Function('window','staffRole','canWriteReport','openReport','authReady','tutorToken','feature','document',main.slice(start,end)+';return openTherapy;')(window,role,kind=>p.canSubmitReport(role,kind),kind=>{assert.equal(kind,'psychology');calls.push('send')},true,'synthetic',async(name,available)=>{assert.equal(name,'secondary');assert.ok(available())},{body:{dataset:{screen:'screenChoose'}}});
  await run();assert.deepEqual(calls,expected?[expected]:[]);
 }
 assert.match(read('tutors/ward-calendar.js'),/therapyDescription\.textContent=permissions\.canSubmitReport\(role,'psychology'\)/);
});

test('only administrator patient cards expose sync errors and a retry action',()=>{
 const js=read('tutors/shared-patients.js'),main=read('tutors/full-web.js'),css=read('tutors/shared-patients.css');
 assert.doesNotMatch(js,/Дата сохранена только в боте/);
 assert.match(main,/canDiagnose:administrator&&!staffPreview/);
 assert.match(js,/canDiagnose&&!patient.hidden\?patient.syncIssue:null/);
 assert.match(js,/request\('\/discharge-retry'/);
 assert.match(css,/\.patient-source-toggle\.patient-sync-warning/);
});

test('staff accounts use one role selector and one editor with accessible switch and hidden legacy settings',()=>{
 const js=read('tutors/team-accounts.js'),css=read('tutors/team-accounts.css'),html=read('tutors.html');
 assert.match(js,/<select id="staffRoleSelect"/);
 assert.match(js,/function renderProfile\(\)/);
 assert.match(js,/profiles.find\(p=>p.profile===selected\)/);
 assert.match(js,/check.setAttribute\('role','switch'\)/);
 assert.match(js,/<details class="staff-accounts-legacy" hidden>/);
 assert.doesNotMatch(js,/Профили для входа через \/team|переменные|Timeweb/);
 assert.match(js,/teamProfileSave',\[\{profile:item.profile,login:login.value,password:password.value,enabled:check.checked\}\]/);
 assert.match(js,/Переключить профиль без сохранения изменений/);
 assert.match(js,/password.value='';/);
 assert.match(js,/активные сессии будут завершены/);
 assert.match(css,/staff-access-input:checked\+\.staff-access-track/);
 assert.match(css,/data-staff-theme="night"/);
 assert.match(html,/team-accounts\.js\?v=20261201-role-editor-1/);
 assert.match(html,/team-accounts\.css\?v=20261201-role-editor-1/);
});

test('parent QR close icon is symmetrically centered without font metrics',()=>{
 const html=read('tutors.html'),css=read('tutors/qr-code.css');
 assert.match(html,/id="tutorQrClose"[^>]*aria-label="Закрыть QR-код"><svg viewBox="0 0 24 24"[^>]*aria-hidden="true"[^>]*><path d="M6 6l12 12M18 6L6 18"/);
 const rule=css.match(/\.tutor-qr-close\{([^}]+)\}/)[1];
 assert.match(rule,/display:grid;place-items:center/);assert.match(rule,/width:46px;height:46px;padding:0/);
 assert.match(css,/\.tutor-qr-close svg\{display:block;width:26px;height:26px/);
 assert.match(html,/qr-code\.css\?v=20261201-centered-close-1/);
});

test('contact directory labels are consistent while existing navigation is preserved',()=>{
 const html=read('tutors.html'),legacy=read('doctors.html'),settings=read('tutors/next-settings.js'),directory=read('tutors/parent-directory.js'),calendar=read('tutors/ward-calendar.js'),css=read('tutors/home-card-concept-v4.css');
 for(const page of [html,legacy]){assert.match(page,/>Справочник контактов<\/span>/);assert.match(page,/>Контакты родителей детей, лежавших в клинике\.<\/span>/);assert.match(page,/>Телефоны<\/span>/);assert.match(page,/parent-directory\.js\?v=20261202-directory-edit-1/);assert.match(page,/home-card-concept-v4\.css\?v=20261202-contact-labels-1/);}
 assert.match(legacy,/>Контакты родителей текущих детей в стационаре\.<\/span>/);
 assert.match(settings,/>Справочник контактов<\/span>\s*<span class="medsi-tile-sub">Контакты родителей всех детей<\/span>/);
 assert.match(directory,/<h2 id="medsiDirectoryTitle">Справочник контактов<\/h2>/);assert.match(directory,/Контакты родителей детей, лежавших в клинике/);
 assert.match(directory,/MedsiDoctors.request\('\/parent-directory'\)/);assert.match(directory,/request\('\/lab\/admin\/parent-directory'\)/);
 assert.match(calendar,/directoryCard\?\.addEventListener\('click',\(\)=>openSecondary\(\(\)=>window\.MedsiParentDirectory\)\)/);
 assert.match(calendar,/MedsiTutorBoot\.waitFor\('secondary',\(\)=>typeof getModule\(\)\?\.open==='function'\)/);
 assert.match(calendar,/getModule\(\)\.open\(\)/);
 assert.match(css,/\.menu-card-directory \.menu-card-title\{white-space:normal!important/);
});

test('unified session owns the role even on old educator launch URLs',()=>{
 const html=read('tutors.html');
 const script=html.match(/<script>\s*\(function\(\)\{\s*var route=[\s\S]*?<\/script>/)[0].replace(/^<script>|<\/script>$/g,'');
 for(const path of ['/team','/tutors','/tutors.html'])for(const role of ['educator','administrator','doctor','psychologist']){
  const window={},document={documentElement:{dataset:{}}};
  new Function('window','document','location','localStorage','sessionStorage',script)(window,document,{pathname:path,search:''},{getItem:()=>JSON.stringify({role,token:'synthetic'})},{getItem:()=>null});
  assert.equal(window.MedsiTeamRoute,true);assert.equal(window.MedsiStaffRole,role);
 }
});
test('stale tab cannot overwrite or remove a newer unified login; mismatch uses verified server role',()=>{
 const js=read('tutors/full-web.js');
 const helper=js.slice(js.indexOf('  const validStaffRole='),js.indexOf('  function extractD1'));
 let stored='old',reloads=0,cleared=0;
 const make=()=>new Function('safeGet','safeSet','reload','clear','helper',`let authReady=true,tutorToken='token',d1Session={},teamSelection='old';const unified=true,staffRole='educator',educator=true,TEAM_KEY='key',location={reload},showGate=()=>{},setCheckingText=()=>{},clearAuth=clear;${helper};return {requireCurrentTeam,checkTeamRole,sessionMatches}`)(()=>stored,(_,value)=>stored=value,()=>reloads++,()=>cleared++,helper);
 const api=make();
 assert.equal(api.sessionMatches({staffRole:'doctor'}),false);assert.equal(api.sessionMatches({}),false);
 stored='new';assert.throws(()=>api.requireCurrentTeam(),/AUTH_CHANGED/);assert.equal(stored,'new');assert.equal(reloads,1);
 stored='old';assert.equal(make().checkTeamRole({staffRole:'administrator'}),false);assert.deepEqual(JSON.parse(stored),{role:'administrator',token:'token'});assert.equal(cleared,0);
 assert.match(js,/if\(authStorageKey!==TEAM_KEY\|\|teamSelectionCurrent\(\)\)safeRemove\(authStorageKey\)/);
 assert.match(js,/Only a server-verified renewal of THIS selection/);
});

test('calendar omits all-day captions while retaining annual and multi-day context',()=>{
 const js=read('tutors/ward-calendar.js');
 assert.doesNotMatch(js,/Весь день/);
 assert.match(js,/if\(event\.annual\)info\.append\(node\('small','','Каждый год'\)\)/);
 assert.match(js,/else if\(event\.occurrenceStart!==event\.occurrenceEnd\)info\.append/);
});

test('shared patient screen keeps its header clear of the mobile safe area in both staff entry pages',()=>{
 const css=read('tutors/shared-patients.css');
 assert.match(css,/#screenPatients\s*\{padding-top:max\(14px,calc\(env\(safe-area-inset-top,0px\) \+ 10px\)\)\}/);
 for(const path of ['tutors.html','doctors.html']){
  const html=read(path);assert.match(html,/viewport-fit=cover/);
  assert.match(html,/shared-patients\.css\?v=patient-neuro-payment-2026-1/);
  assert.ok(html.indexOf('/tutors/shared-patients.css')>html.indexOf('/tutors/next-settings.css'));
 }
 assert.match(read('tutors/full-web.js'),/patientScreen\.scrollTop=0/);
 assert.match(read('doctors/panel.js'),/id\('screenPatients'\)\.scrollTop=0/);
});

test('verified renewal persists the new unified login and late responses cannot resurrect a logout or another role',()=>{
 const source=read('tutors/full-web.js');
 const helpers=source.slice(source.indexOf('  const validStaffRole='),source.indexOf('  function clearAuth()'));
 const initial=JSON.stringify({role:'administrator',token:'old-synthetic-token'});
 function setup(){
  const storage=new Map([['team',initial]]);let reloads=0;
  const api=new Function('safeGet','safeSet','location',`
    let tutorToken='old-synthetic-token',teamSelection=${JSON.stringify(initial)},authStorageKey='team',d1Session=null,authReady=true;
    const unified=true,staffRole='administrator',educator=false,TEAM_KEY='team',PROFILE_KEY='profile',TUTOR_KEY='tutor',DIRECTOR_KEY='director',D1_KEY='d1';
    const showGate=()=>{},setCheckingText=()=>{},clearAuth=()=>{};
    ${helpers}
    return {saveAuth,teamSelectionCurrent,state:()=>({tutorToken,teamSelection,d1Session})};
  `)(k=>storage.get(k)||'',(k,v)=>storage.set(k,v),{reload:()=>reloads++});
  return {api,storage,reloads:()=>reloads};
 }
 const session={token:'renewed-synthetic-token',staffRole:'administrator',teamProfile:'administrator',expiresAt:Date.now()+365*86400000};
 const current=setup();current.api.saveAuth('old-synthetic-token',session);
 assert.deepEqual(JSON.parse(current.storage.get('team')),{role:'administrator',token:session.token});
 assert.equal(JSON.parse(current.storage.get('d1')).token,session.token);
 assert.equal(current.api.state().tutorToken,session.token);assert.equal(current.api.teamSelectionCurrent(),true);
 for(const replacement of [null,JSON.stringify({role:'doctor',token:'other-synthetic-token'})]){
  const stale=setup();if(replacement===null)stale.storage.delete('team');else stale.storage.set('team',replacement);
  assert.throws(()=>stale.api.saveAuth('old-synthetic-token',session),/AUTH_CHANGED/);
  assert.equal(stale.storage.get('team'),replacement??undefined);
  assert.equal(stale.storage.has('d1'),false);assert.equal(stale.reloads(),1);
 }
});

test('Mac foreground recovery renews soon-expiring sessions and retains login on a temporary network failure',async()=>{
 const source=read('tutors/full-web.js');
 const resume=source.slice(source.indexOf('  function resumeSavedSession(){'),source.indexOf('  const launch=()=>'));
 const listeners={},doc={hidden:false,addEventListener:(name,fn)=>listeners[name]=fn};let warms=0,checks=0,reloads=0;
 const api=new Function('window','document','scheduleD1Warm','verifySaved','reloadChangedTeam',`
   const staffPreview=false,unified=true;let authReady=true,authBusy=false,authVerifyInFlight=false,current=true;
   const teamSelectionCurrent=()=>current;
   ${resume}
   return {ready:v=>authReady=v,current:v=>current=v};
 `)({addEventListener:(name,fn)=>listeners[name]=fn},doc,()=>warms++,()=>checks++,()=>reloads++);
 for(const event of ['focus','pageshow','online','visibilitychange'])listeners[event]();
 assert.equal(warms,4);doc.hidden=true;listeners.visibilitychange();assert.equal(warms,4);
 doc.hidden=false;api.ready(false);listeners.online();assert.equal(checks,1);
 api.current(false);listeners.focus();assert.equal(reloads,1);
 const refresh=source.slice(source.indexOf('  function requestFreshD1(){'),source.indexOf('  function scheduleD1Warm(){'));
 let clears=0,saves=0;
 const request=new Function('callApi','clearAuth','saveAuth',`
   const staffPreview=false,requireCurrentTeam=()=>{},checkTeamRole=()=>true;
   let authReady=true,tutorToken='saved-synthetic',d1RefreshPromise=null;
   ${refresh};return requestFreshD1;
 `)(async()=>{throw Error('temporary-network-failure')},()=>clears++,()=>saves++);
 await assert.rejects(request(),/temporary-network-failure/);
 assert.equal(clears,0);assert.equal(saves,0);
});


test('copy uses server-resolved preferred names before counting namesakes',async()=>{
  const source=read('tutors/next-settings.js');
  const begin=source.indexOf('  function rosterReportTemplate('),end=source.indexOf('  async function refreshRoster(',begin);
  const copies=[],pane={children:[],append(node){this.children.push(node)}};
  const textNode=(tag,className,text)=>({tag,className,textContent:text,children:[],append(item){this.children.push(item)}});
  const controller=new Function('textNode','icon','navigator','notifyOperation',source.slice(begin,end)+';return {rosterReportTemplate,appendRosterCopy};')(
    textNode,()=>'<svg/>',{clipboard:{writeText:async value=>copies.push(value)}},()=>{});
  const children=[
    {childId:'synthetic_a',firstName:'Аня',surname:'Тестова'},
    {childId:'synthetic_b',firstName:'АННА',surname:'Примерова'},
    {childId:'synthetic_b',firstName:'АННА',surname:'Примерова'},
    {childId:'synthetic_c',firstName:'Екатерина',surname:'Образцова'},
    {childId:'synthetic_d',firstName:'Игорь',surname:'Тестов'}
  ];
  const unlinked=[{childName:'Аннушка Синтетическая',parentName:'Не копировать'}];
  const review=[{childName:'Катя Условная'}];
  const reportNames={аня:'аня',анна:'аня',аннушка:'аня',екатерина:'катя',катя:'катя'};
  const expected='Аня Т. -\n\nАня П. -\n\nКатя О. -\n\nИгорь -\n\nАня С. -\n\nКатя У. -';
  assert.equal(controller.rosterReportTemplate(children,unlinked,review,reportNames),expected);
  controller.appendRosterCopy(pane,children,unlinked,review,reportNames);
  await pane.children[0].onclick();
  assert.deepEqual(copies,[expected]);
  assert.equal(children[1].firstName,'АННА');
  assert.equal(controller.rosterReportTemplate([{firstName:'Анна',surname:'Тестова'}],[],[],reportNames),'Аня -');
  assert.equal(controller.rosterReportTemplate([{firstName:'ёжик'}],[{childName:'лёша тестов'}],[{childName:'маша'}]),'Ёжик -\n\nЛёша -\n\nМаша -'.replace(/\\n/g,'\n'));
  assert.equal(reportNames.аня,'аня');
});


test('daily history snapshots scroll full report cards without clipping text or moving the close action',()=>{
  for(const name of ['parents/full-web.css','tutors/staff-report-history.css']){
    const css=read(name);
    const scroll=css.match(/\.report-history-day-reports\{([^}]+)\}/)[1];
    assert.match(scroll,/flex:0 1 auto/);
    assert.match(scroll,/min-height:0/);
    assert.match(scroll,/overflow-y:auto/);
    assert.match(scroll,/display:flex;flex-direction:column/);
    assert.match(scroll,/touch-action:pan-y/);
    assert.match(css,/\.report-history-day-reports>\.report-history-day-report\{flex:0 0 auto;min-width:0\}/);
    assert.match(css,/\.report-history-modal-card>\.report-history-modal-head,\.report-history-modal-card>\.btn\{flex:0 0 auto\}/);
    assert.doesNotMatch(css,/\.report-history-day-reports\{[^}]*overflow:visible/);
  }
  const staff=read('tutors/staff-report-history.css');
  assert.match(staff,/\.staff-report-day-dialog\[open\]\{display:flex;flex-direction:column;overflow:hidden\}/);
  assert.match(staff,/\.staff-report-day-dialog>\.staff-report-action\{flex:0 0 auto\}/);
  assert.match(read('index.html'),/parents\/full-web\.css\?v=20261207-history-scroll-1/);
  assert.match(read('tutors.html'),/tutors\/staff-report-history\.css\?v=20261207-history-scroll-1/);
});


test('staff report reader retries truncated JSON and temporary GET failures without retrying writes',async()=>{
 const source=read('tutors/staff-report-history.js');
 const start=source.indexOf('  async function request('),end=source.indexOf('  function show(',start);
 assert.ok(start>=0&&end>start);
 let calls=[],queue=[];
 const success={ok:true,status:200,json:async()=>({ok:true,report:{text:'Синтетический текст.'}})};
 const broken={ok:true,status:200,json:async()=>{throw SyntaxError('Unexpected end of JSON input')}};
 const unavailable={ok:false,status:503,json:async()=>({ok:false})};
 const window={MedsiTutorAdmin:{session:async()=>({token:'synthetic'})}};
 const request=new Function('window','fetch','AbortController','setTimeout','clearTimeout',source.slice(start,end)+';return request;')(
  window,async(path,options)=>{calls.push(options.method);const next=queue.shift();if(next instanceof Error)throw next;return next},
  class {constructor(){this.signal={}}abort(){}},
  (fn,ms)=>{if(ms<12000)fn();return 1},()=>{});
 queue=[broken,unavailable,success];
 assert.equal((await request('/lab/staff/therapy/current')).ok,true);assert.deepEqual(calls,['GET','GET','GET']);
 calls=[];queue=[new TypeError('network'),success];assert.equal((await request('/lab/staff/therapy/history')).ok,true);assert.equal(calls.length,2);
 calls=[];queue=[broken,broken,broken];await assert.rejects(request('/lab/staff/therapy/current'),/Не удалось загрузить отчёты/);assert.equal(calls.length,3);
 calls=[];queue=[{ok:false,status:403,json:async()=>({ok:false})},success];await assert.rejects(request('/lab/staff/therapy/current'),/Недостаточно прав/);assert.equal(calls.length,1);
 calls=[];queue=[broken,success];await assert.rejects(request('/lab/admin/reports/raw','POST',{text:'Синтетический текст.'}),/Сохранение не подтверждено/);assert.deepEqual(calls,['POST']);
 assert.match(source,/action\('Повторить'/);
 assert.match(read('tutors.html'),/staff-report-history\.js\?v=20261208-read-retry-1/);
});


test('calendar and current shift are priority menu features independent of settings',()=>{
 const html=read('tutors.html'),main=read('tutors/full-web.js'),calendar=read('tutors/ward-calendar.js');
 assert.match(html,/<script defer src="\/tutors\/ward-calendar\.js\?v=[^"]+"><\/script>/);
 assert.ok(html.indexOf('/tutors/ward-calendar.js?v=')<html.indexOf('/tutors/full-web.js?v='));
 assert.match(main,/try\{warmPatientPanel\(\)\}catch\(_\)\{\}[\s\S]*?loadPhase\('secondary'\)/);
 assert.match(calendar,/void homeShift\.refresh\(true\);return refresh/);
 assert.match(calendar,/useFresh&&data\?\.day===day&&!error&&Date\.now\(\)-loadedAt<15000/);
 assert.match(main,/if\(!window\.MedsiOverlayTransport\?\.reportSubmit\)await feature\('transport'/);
});


test('newest registration first across linked, grouped pending and review cards; copy matches the cards',async()=>{
 const source=read('tutors/next-settings.js');
 const start=source.indexOf('function renderRoster(data){'),end=source.indexOf('  async function refreshRoster(',start);
 const node=(tag,className='',value='')=>({tag,className,textContent:String(value??''),children:[],dataset:{},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},setAttribute(){},classList:{add(){},remove(){},contains(){return false}}});
 const pane=node('div'),copied=[];
 const render=new Function('byId','textNode','icon','deleteIcon','window','navigator','notifyOperation',source.slice(start,end)+';return renderRoster;')(
  ()=>pane,node,()=>'', '',{}, {clipboard:{writeText:async text=>copied.push(text)}},()=>{});
 const children=[
  {childId:'synthetic_a',firstName:'Алёна',surname:'Тестовая',registrationAt:100,parents:[{parentName:'Мама'}]},
  {childId:'synthetic_b',firstName:'Павел',surname:'Примеров',registrationAt:500,parents:[{parentName:'Папа'}]},
  {childId:'synthetic_c',firstName:'Коля',surname:'Условный',parents:[{parentName:'Папа'}]}
 ];
 const unlinked=[
  {phone10:'9000000001',childName:'Ольга Условная',registrationAt:300},
  {phone10:'9000000002',childName:'Ольга Условная',registrationAt:900},
  {phone10:'9000000003',childName:'Илья Тестов',registrationAt:700}
 ];
 const review=[{phone10:'9000000004',childName:'Лиза Образцова',registrationAt:600}];
 render({children,unlinked,review});
 assert.deepEqual(pane.children.slice(0,-1).map(card=>card.children[0].children[0].textContent),
  ['Илья Тестов','Лиза Образцова','Павел Примеров','Ольга Условная','Алёна Тестовая','Коля Условный']);
 await pane.children.at(-1).onclick();
 assert.equal(copied[0],'Илья -\n\nЛиза -\n\nПавел -\n\nОльга -\n\nАлёна -\n\nКоля -');
 children[0].roomNumber='501';children[1].roomNumber='508';children[2].roomNumber='501';
 render({children,unlinked,review});
 assert.deepEqual(pane.children.slice(0,-1).map(card=>card.tag==='h3'?card.textContent:card.children[0].children[0].textContent),
  ['Палата 501','Алёна Тестовая','Коля Условный','Палата 508','Павел Примеров','Палата не указана','Илья Тестов','Лиза Образцова','Ольга Условная']);
 await pane.children.at(-1).onclick();
 assert.equal(copied[1],'Алёна -\n\nКоля -\n\nПавел -\n\nИлья -\n\nЛиза -\n\nОльга -');
});


test('roster reads renew a rejected session once without replaying writes',async()=>{
 const source=read('tutors/next-settings.js');
 const start=source.indexOf('  async function request('),end=source.indexOf('  // A raw morning',start);
 const calls=[],renewed=[];let rejectNext=true;
 const request=new Function('MedsiEducatorSession','fetch','beginOperation','endOperation',source.slice(start,end)+';return request;')(
  {get:async()=>({token:'synthetic-old'}),renew:async token=>{renewed.push(token);return {token:'synthetic-new'};}},
  async (_path,options)=>{calls.push(options);const status=rejectNext?401:200;rejectNext=false;return {status,ok:status===200,text:async()=>JSON.stringify({ok:status===200})};},()=>{},()=>{});
 assert.deepEqual(await request('/lab/admin/roster','GET',undefined,{silent:true}),{ok:true});
 assert.deepEqual(renewed,['synthetic-old']);assert.equal(calls.length,2);
 assert.equal(calls[1].headers['X-Medsi-Chat-Session'],'synthetic-new');assert.equal(calls[1].cache,'no-store');
 rejectNext=true;await assert.rejects(request('/lab/parent-delete','POST',{phone:'synthetic'}));
 assert.equal(renewed.length,1);assert.equal(calls.length,3,'a rejected write is not replayed');
});

test('open parent phones reconcile remote deletions and keep the last snapshot on failure',async()=>{
 const source=read('tutors/full-web.js');
 const start=source.indexOf('  function stopPhonesPolling(){'),end=source.indexOf('  async function openPhones(){',start);
 const rendered=[],listeners={};let calls=0,rows=[{phone:'synthetic-a'}],fail=false;
 const doc={hidden:false,body:{dataset:{screen:'screenPhones'}},addEventListener:(n,fn)=>listeners[n]=fn};
 const api=new Function('document','window','refreshPhones','$','rendered',
  'let authReady=true,staffPreview=false,phonesPollTimer=null,phonesRenderedSignature=JSON.stringify([{phone:"synthetic-a"}]);const PHONES_REFRESH_MS=15000,parentSig=JSON.stringify;function renderPhones(rows){phonesRenderedSignature=parentSig(rows);rendered.push(rows);}\n'+source.slice(start,end)+';return {refreshVisiblePhones};')(
  doc,{addEventListener:(n,fn)=>listeners[n]=fn},async()=>{calls++;if(fail)throw Error('synthetic offline');return rows;},()=>({classList:{add(){}}}),rendered);
 await api.refreshVisiblePhones();assert.equal(rendered.length,0);
 rows=[];await listeners.focus();assert.deepEqual(rendered,[[]]);
 fail=true;await listeners.online();assert.equal(rendered.length,1);
 doc.hidden=true;await listeners.visibilitychange();assert.equal(calls,3);
 doc.hidden=false;doc.body.dataset.screen='screenChoose';await listeners.pageshow();assert.equal(calls,3);
});


test('consultations show every provider and item; only the administrator card collapses them',()=>{
 const js=read('tutors/shared-patients.js'),start=js.indexOf('  function psychologyStrip('),end=js.indexOf('  function eegCheck(',start);
 const node=(tag,className,value)=>({tag,className,textContent:value||'',children:[],style:{},append(...items){this.children.push(...items)}});
 const openPsychology=new Set(),render=new Function('node','openPsychology',js.slice(start,end)+';return psychologyStrip;')(node,openPsychology);
 const flatten=n=>[n.textContent,...n.children.flatMap(flatten)].join(n.className.includes('patient-service-count')?'':' ');
 const person={id:'synthetic',psychologyStatus:'ready'};
 assert.equal(render({...person,psychologists:['Тестовый Психолог']}),null);
 assert.equal(render({...person,psychologySessions:[]}),null);
 const data={...person,psychologySessions:[
  {psychologist:'Первый специалист',items:[{label:'ИК',planned:8,done:3,remaining:5},{label:'КПТ',planned:null,done:2,remaining:null},{label:'ОСР',planned:1,done:0,remaining:1},{label:'ПХИ',planned:1,done:null,remaining:null}]},
  {psychologist:'Второй специалист',items:[{label:'ИК',planned:4,done:1,remaining:3}]},
  {psychologist:'Без занятий',items:[]}
 ]};
 for(const mode of ['expanded','quick']){
  const element=render(data,mode);assert.equal(element.tag,'div');
  const content=flatten(element).replace(/\s+/gu,' ').trim();
  assert.match(content,/Первый специалист ИК 3\/8 КПТ 2\/\? ОСР 0\/1 ПХИ \?\/1/);
  assert.match(content,/Второй специалист ИК 1\/4/);assert.doesNotMatch(content,/Без занятий|Психолог:|Психологи:|Всего/);
 }
 const collapsed=render(data,'collapsed');assert.equal(collapsed.tag,'details');assert.equal(collapsed.open,false);
 assert.equal(flatten(collapsed.children[0]).trim(),'Занятия и консультации');
 assert.match(flatten(collapsed.children[1]).replace(/\s+/gu,' '),/ИК 3\/8/);
 collapsed.open=true;collapsed.ontoggle();assert.ok(openPsychology.has(person.id));assert.equal(render(data,'collapsed').open,true);
 const only=render({...person,psychologySessions:[{psychologist:'Тестовый специалист',items:[{label:'ИК',done:0,planned:null,remaining:null}]}]});assert.match(flatten(only).replace(/\s+/gu,' '),/ИК 0\/\?/);
 const labeled={...person,psychologySessions:[{psychologist:'Тестовый специалист',items:[{label:'ИК',done:4,planned:6,remaining:2},{label:'Семейная консультация',done:1,planned:5,remaining:4}]}]};
 for(const mode of ['expanded','quick','collapsed']){
  const content=flatten(render(labeled,mode)).replace(/\s+/gu,' ').trim();
  assert.match(content,/ИК 4\/6 Семейная консультация 1\/5/);
 }

 const uncertain={...person,psychologySessions:[{psychologist:'Тестовый специалист',items:[
  {label:'КПТ-СС',done:7,planned:6,remaining:null,needsReview:true},
  {label:'ИК',done:3,planned:null,remaining:null},
  {label:'ОСР',done:null,planned:1,remaining:null},
  {label:'ПХИ',done:null,planned:null,remaining:null,needsReview:true}
 ]}]};
 const allNodes=n=>[n,...n.children.flatMap(allNodes)];
 for(const mode of ['expanded','quick','collapsed']){
  const tree=render(uncertain,mode),content=flatten(tree).replace(/\s+/gu,' ').trim();
  assert.match(content,/КПТ-СС 7\/\? ИК 3\/\? ОСР \?\/1 ПХИ \?\/\?/);
  assert.doesNotMatch(content,/сверка|План 1/iu);
  const nodes=allNodes(tree);
  assert.equal(nodes.filter(n=>n.className==='patient-meter-unknown-number').length,5);
  assert.ok(nodes.filter(n=>n.className.includes('patient-service-meter')).every(n=>n.className.includes('patient-meter-unknown')&&!n.title.includes('сверка')));
  assert.ok(nodes.filter(n=>n.className==='patient-meter-fill').every(n=>n.style.width==='0%'));
 }
 assert.match(read('tutors/shared-patients.css'),/\.patient-meter-unknown-number\s*\{opacity:\.60\}/);
 assert.equal(render({psychologyStatus:'unavailable'}),null);
 assert.equal(render({}),null);
});

test('corner controls honor hidden and account position before deferred styles load',()=>{
 const html=read('tutors.html'),critical=html.match(/<style>\s*#tutorAuthGate[\s\S]*?<\/style>/)?.[0];
 assert.ok(critical,'critical inline style must exist before body');
 assert.ok(html.indexOf(critical)<html.indexOf('<body'));
 assert.match(critical,/\.tutor-settings-open\[hidden\]\{display:none!important\}/);
 assert.match(critical,/#staffAccountsOpen\{left:64px;color:#8ebbc0\}/);
 assert.match(critical,/#staffAccountsOpen svg\{width:28px;height:28px\}/);
 assert.match(critical,/@media\(max-width:560px\)\{#staffAccountsOpen\{left:57px\}\}/);
 assert.match(html,/<button id="staffAccountsOpen"[^>]*\shidden>/);
 assert.match(html,/<button id="staffViewOpen"[^>]*\shidden>/);
 assert.match(html,/<button id="staffThemeOpen"[^>]*\shidden>/);
 assert.match(html,/<link[^>]*team-accounts\.css[^>]*media="print"/);
});

test('neurologist plan and completion distinguish unknown from no; ordinary doctor cards stay uncluttered',()=>{
  const js=read('tutors/shared-patients.js');
  assert.match(js,/label:'ЭЭГ'/);assert.match(js,/label:'Осмотр'/);
  assert.match(js,/done:'Сделано',pending:'Оплачено, не сделано',absent:'Не оплачено',unknown:'Нет данных'/);
  assert.match(js,/paid===false\?'absent':paid!==true\?'unknown':patient\[service.key\+'Completed'\]===true\?'done':'pending'/);
  assert.match(js,/if\(active==='eeg'\)content.append\(neurologyStrip\(patient\)\)/);
  assert.doesNotMatch(js,/checks\.append\(walk\)/);
});
test('neurologist acknowledgement updates locally and protects against stale list responses',()=>{
 const js=read('tutors/shared-patients.js'),css=read('tutors/shared-patients.css');
 assert.match(js,/patient-eeg-saving/);
 assert.match(js,/saved\[completedKey\]!==next/);
 assert.match(js,/if\(revision!==eegRevision\)return/);
 assert.match(css,/patient-eeg-saving::after/);
});
test('walk check preserves the last acknowledged state, blocks duplicate writes and updates after acknowledgement',async()=>{
  const source=read('tutors/shared-patients.js');
  const elements=new Map(),node=()=>({textContent:'',children:[],dataset:{},style:{},classList:{toggle(){}},attrs:{},
    replaceChildren(...items){this.children=items},append(...items){this.children.push(...items)},setAttribute(k,v){this.attrs[k]=v}});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,{...node(),value:'',scrollTop:0});return elements.get(id)},createElement:node,createTextNode:value=>value};
  const window={};new Function('window','document',source)(window,document);
  const pending=[],calls=[];
  const patient={id:'synthetic',childName:'Тест',parents:[],admission:null,discharge:null,eegPlanned:false,walkAllowed:false,walkEditable:true};
  const panel=window.MedsiPatients.mount({staffRole:'educator',request:(path,options)=>{if(path.startsWith('/patients?'))return Promise.resolve({patients:[patient]});calls.push([path,options]);return new Promise((resolve,reject)=>pending.push({resolve,reject}));}});
  const find=(item,predicate)=>predicate(item)?item:item.children?.map(child=>find(child,predicate)).find(Boolean);
  const check=()=>find(elements.get('patientList'),item=>item.className?.split(' ').includes('patient-walk-check'));
  await panel.loadPatients();
  assert.equal(check(),undefined);
  elements.get('patientQuickTabs').children[1].onclick();
  assert.equal(check().attrs['aria-pressed'],'false');
  const button=check(),one=button.onclick();await button.onclick();
  assert.equal(calls.length,1);assert.deepEqual(calls[0],['/walk-permission',{body:{patientId:'synthetic',allowed:true}}]);
  assert.equal(check().disabled,true);assert.equal(panel.snapshot()[0].walkAllowed,false);
  pending.shift().resolve({ok:true,walkAllowed:true});await one;
  assert.equal(panel.snapshot()[0].walkAllowed,true);assert.equal(check().attrs['aria-pressed'],'true');
  const reject=check().onclick();pending.shift().reject(Error('synthetic outage'));await reject;
  assert.equal(panel.snapshot()[0].walkAllowed,true);assert.equal(check().attrs['aria-pressed'],'true');assert.equal(elements.get('patientError').textContent,'synthetic outage');
  const off=check().onclick();pending.shift().resolve({ok:true,walkAllowed:false});await off;
  assert.equal(panel.snapshot()[0].walkAllowed,false);
});

test('doctors have global neurology and walking lists plus individual clinical sections',async()=>{
 const source=read('tutors/shared-patients.js');
 const rows=[
  {id:'a',childName:'А Тест',eegPlanned:false,walkAllowed:false},
  {id:'b',childName:'Б Тест',eegPlanned:null,walkAllowed:false},
  {id:'c',childName:'В Тест',eegPlanned:true,eegCompleted:false,neuroPlanned:true,neuroCompleted:false,walkAllowed:false},
  {id:'d',childName:'Г Тест',eegPlanned:true,eegCompleted:true,neuroPlanned:true,neuroCompleted:true,walkAllowed:true}
 ].map(p=>({...p,parents:[],admission:null,discharge:null,psychologyStatus:'ready',psychologySessions:[{psychologist:'Тестовый специалист',items:[{label:'ИК',planned:4,done:2}]}]}));
 for(const [role,preview] of [['educator',false],['doctor',false],['doctor',true],['psychologist',false],['administrator',false],['director',false]]){
  const elements=new Map(),node=tag=>({tag,textContent:'',children:[],dataset:{},style:{},classList:{toggle(){}},attrs:{},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},setAttribute(k,v){this.attrs[k]=v}});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,{...node(),value:'',scrollTop:0});return elements.get(id)},createElement:node,createTextNode:value=>value};
  const window={confirm:()=>true};new Function('window','document',source)(window,document);
  const calls=[],editable=!preview&&!['psychologist','director'].includes(role);
  const panel=window.MedsiPatients.mount({staffRole:role,request:async(path,options)=>{
   if(path.startsWith('/patients?'))return {patients:rows.map(p=>({...p,eegEditable:editable,neuroEditable:editable,walkEditable:editable}))};
   calls.push([path,options.body]);
   return path==='/walk-permission'?{ok:true,walkAllowed:options.body.allowed}:path==='/neuro-completion'?{ok:true,neuroCompleted:options.body.completed}:{ok:true,eegCompleted:options.body.completed};
  }});
  const list=()=>elements.get('patientList'),tabs=()=>elements.get('patientQuickTabs').children;
  const find=(item,predicate)=>predicate(item)?item:item.children?.map(child=>find(child,predicate)).find(Boolean);
  const flatten=n=>[n.textContent,...(n.children||[]).flatMap(flatten)].join(' ');
  const psych=()=>find(list(),n=>n.className?.split(' ').includes('patient-psychology'));
  await panel.loadPatients();
  const clinical=['doctor','psychologist'].includes(role);
  if(clinical)assert.equal(psych().tag,'div');else assert.equal(psych(),undefined);
  assert.equal(Boolean(find(list(),n=>n.className?.split(' ').includes('patient-eeg'))),false);
  assert.equal(find(list(),n=>n.className?.split(' ').includes('patient-walk-check')),undefined);
  assert.match(flatten(list()),/Выписка/);
  if(clinical){
    assert.equal(tabs().length,role==='doctor'?2:0);
    const card=list().children[2];
    const section=find(card,n=>n.className==='patient-clinical-segments');
    assert.deepEqual(section.children.map(c=>c.textContent),['Психолог','Невролог']);
    section.children[1].onclick();
    assert.ok(find(list().children[2],n=>n.className?.split(' ').includes('patient-eeg')));
    assert.equal(find(list().children[2],n=>n.className==='patient-neuro-text patient-neuro-text-pending').textContent,'Оплачено, не сделано');
    assert.equal(find(list().children[2],n=>n.dataset?.neuroService),undefined,'individual card is read-only');
    const refreshed=find(list().children[2],n=>n.className==='patient-clinical-segments');
    refreshed.children[0].onclick();
    assert.match(flatten(list().children[2]).replace(/\s+/gu,' '),/Тестовый специалист ИК 2\/4/);
    find(list().children[2],n=>n.className==='patient-clinical-segments').children[0].onclick();
    assert.equal(find(list().children[2],n=>n.className?.split(' ').includes('patient-psychology')),undefined);
    if(role!=='doctor')continue;
  }
  if(role==='director'){assert.equal(tabs().length,0);continue;}
  assert.equal(tabs().length,2);tabs()[0].onclick();
  const labels=()=>list().children.map(group=>group.children[0].children[0].textContent);
  assert.match(flatten(tabs()[0]),/Невролог/);assert.match(flatten(tabs()[1]),/Прогулка/);
  const table=()=>list().children[0].children[0];
  const matrix=()=>table().children[1].children;
  const status=(row,col)=>matrix()[row].children[col].children[0];
  assert.equal(table().tag,'table');
  assert.deepEqual(table().children[0].children[0].children.map(c=>c.textContent),['Пациент','ЭЭГ','Осмотр']);
  assert.equal(matrix().length,4);
  assert.deepEqual(matrix().map(r=>r.children[0].textContent),['А Тест','Б Тест','В Тест','Г Тест']);
  assert.equal(status(0,1).attrs['aria-label'],'Не оплачено');
  assert.equal(status(0,2).attrs['aria-label'],'Нет данных');
  assert.equal(status(1,1).attrs['aria-label'],'Нет данных');
  assert.equal(status(1,1).tag,'span');assert.equal(status(0,1).tag,'span');
  const eeg=find(matrix()[2],n=>n.dataset?.neuroService==='eeg');
  const neuro=find(matrix()[2],n=>n.dataset?.neuroService==='neuro');
  if(editable){
    assert.equal(eeg.textContent,'');assert.equal(eeg.attrs['aria-pressed'],'false');
    assert.equal(neuro.textContent,'');assert.equal(neuro.attrs['aria-pressed'],'false');
  }else{
    assert.equal(status(2,1).attrs['aria-label'],'Оплачено, не сделано');
    assert.equal(status(3,2).attrs['aria-label'],'Сделано');
  }
  if(editable){
    await eeg.onclick();
    assert.equal(panel.snapshot().find(p=>p.id==='c').eegCompleted,true);
    assert.equal(status(2,1).attrs['aria-pressed'],'true');assert.equal(status(2,2).attrs['aria-pressed'],'false');
    assert.equal(panel.snapshot().find(p=>p.id==='c').neuroCompleted,false);
    await neuro.onclick();
    assert.equal(panel.snapshot().find(p=>p.id==='c').neuroCompleted,true);
    assert.equal(calls.at(-1)[0],'/neuro-completion');
  }else{assert.equal(eeg,undefined);assert.equal(neuro,undefined);}
  if(role==='doctor'){
    tabs()[0].onclick();
    const card=list().children[2];
    const section=find(card,n=>n.className==='patient-clinical-segments');
    section.children[1].onclick();
    const updated=list().children[2];
    assert.equal(find(updated,n=>n.dataset?.neuroService),undefined);
    const badges=find(updated,n=>n.className==='patient-neurology').children.map(row=>row.children[1].textContent);
    assert.deepEqual(badges,editable?['Сделано','Сделано']:['Оплачено, не сделано','Оплачено, не сделано']);
    if(!editable)assert.equal(calls.length,0);
    find(updated,n=>n.className==='patient-clinical-segments').children[1].onclick();
  }
  tabs()[1].onclick();assert.deepEqual(labels(),['Можно гулять: да','Можно гулять: нет']);
  const walk=find(list().children[1],n=>n.className?.split(' ').includes('patient-walk-check'));
  if(editable){await walk.onclick();assert.match(flatten(list().children[0]),/А Тест/);assert.equal(calls.at(-1)[0],'/walk-permission');}else assert.equal(walk,undefined);
  tabs()[1].onclick();if(role==='doctor')assert.ok(psych());else assert.equal(psych(),undefined);
  assert.equal(Boolean(find(list(),n=>n.className?.split(' ').includes('patient-eeg'))),false);
 }
});

test('educator and doctor source cards preserve prose and unknown named headings',()=>{
  const validation=require('../tutors/report-validation.js');
  const raw='Павел — Первая синтетическая запись.\nПоговорили — продолжили.\n'+
    'После занятия: отдохнул.\nЭлоиза Ж. — Второй синтетический блок.';
  for(const file of ['tutors/next-settings.js','doctors/reports.js']){
    const js=read(file);
    const a=js.indexOf('  function splitSourceChildBlocks(value){');
    const b=js.indexOf('  function renderSourceChildPreview(target,value){',a);
    const segment=new Function('MedsiReportValidation',js.slice(a,b)+';return splitSourceChildBlocks;')(validation);
    const parts=segment(raw);
    assert.deepEqual(parts.map(p=>p.name),['Павел','Элоиза Ж.'],file);
    assert.match(parts[0].content,/\nПоговорили — продолжили\.\nПосле занятия: отдохнул\./,file);
    assert.doesNotMatch(parts[0].content,/Второй синтетический/,file);
  }
  assert.equal(validation.validate('evening',raw).checkedBlocks,2);
});

test('patient display hides patronymics only for educator and administrator',()=>{
  const js=read('tutors/shared-patients.js');
  const helper=js.slice(js.indexOf('  function childNameParts('),js.indexOf('  function mount('));
  const display=new Function(helper+';return displayChildName')();
  for(const role of ['educator','administrator']){
    assert.equal(display('Тестов Иван Иванович',role),'Тестов Иван');
    assert.equal(display('Тестова Анна Сергеевна',role),'Тестова Анна');
    assert.equal(display('Анна Тестова',role),'Анна Тестова');
    assert.equal(display('Тестова (Условная) Анна Сергеевна',role),'Тестова (Условная) Анна');
  }
  for(const role of ['doctor','psychologist','director'])assert.equal(display('Тестов Иван Иванович',role),'Тестов Иван Иванович');
  assert.match(js,/childNameParts\(patient\.childName\)\.patronymic/);
});

test('patient document tab is lazy, role-specific and requests only the opened patient',async()=>{
 const source=read('tutors/shared-patients.js');
 for(const role of ['doctor','psychologist','administrator','educator']){
  const elements=new Map(),node=tag=>({tag,isConnected:true,textContent:'',children:[],dataset:{},style:{},classList:{toggle(){}},attrs:{},append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},setAttribute(k,v){this.attrs[k]=v}});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,{...node(),value:'',scrollTop:0});return elements.get(id)},createElement:node,createTextNode:value=>value};
  const window={};new Function('window','document',source)(window,document);
  const calls=[],rows=['a','b'].map(id=>({id,childName:'Пациент '+id,parents:[],admission:null,discharge:null,documentsAvailable:true,eegPlanned:false,walkAllowed:false}));
  const panel=window.MedsiPatients.mount({staffRole:role,request:async path=>{calls.push(path);return path.startsWith('/patients?')?{patients:rows}:{status:'ready',types:[{label:'Лист назначений',status:'available',documents:[{id:'synthetic',date:'2035-02-14',type:'orders'}]}]};}});
  const find=(item,predicate)=>predicate(item)?item:item.children?.map(child=>find(child,predicate)).find(Boolean);
  await panel.loadPatients();assert.equal(calls.length,1);
  const tab=find(elements.get('patientList'),n=>n.className==='patient-clinical-segment'&&n.textContent==='Документы');
  if(['doctor','psychologist'].includes(role)){assert.ok(tab);tab.onclick();await Promise.resolve();await Promise.resolve();assert.equal(calls[1],'/patient-documents?patientId=a');assert.equal(calls.length,2);}
  else assert.equal(tab,undefined);
 }
});

test('examination plans render vertical service headings and correctly labelled merged-column values',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function documentPlan('),end=source.indexOf('  async function openPatientDocument(',start);
 const node=(tag,className,text='')=>({tag,className,textContent:text,children:[],append(...items){this.children.push(...items)}});
 const render=new Function('node',source.slice(start,end)+';return documentPlan')(node);
 const cell=(text,colSpan=1,rowSpan=1)=>({text,colSpan,rowSpan});
 const rows=[
  [cell('План тестовый',6)],
  [cell('Дата'),cell('14.02.2035',5)],
  [cell('П/п'),cell('Программы и услуги'),cell('Цена'),cell('Количество услуг',2),cell('Итого')],
  [cell('Раздел А',6)],
  [cell('1'),cell('Тестовое обследование'),cell('800'),cell('2',2),cell('1600')],
  [cell('2'),cell('Тестовая услуга'),cell('100'),cell('',2),cell('0')],
  [cell(''),cell('Дополнительное примечание',5)]
 ];
 const result=render({title:'Лист',rows});
 const all=n=>[n,...n.children.flatMap(all)],text=n=>[n.textContent,...n.children.map(text)].join(' ');
 const nodes=all(result),services=nodes.filter(n=>n.className==='patient-plan-service');
 assert.match(text(result),/14.02.2035/);assert.match(text(result),/Раздел А/);assert.match(text(result),/Дополнительное примечание/);
 assert.equal(services.length,3);assert.match(text(services[0]),/1 Тестовое обследование/);
 assert.deepEqual(nodes.filter(n=>n.tag==='dt').map(n=>n.textContent),['Цена','Количество услуг','Итого']);
 assert.deepEqual(nodes.filter(n=>n.tag==='dd').map(n=>n.textContent),['800','2','1600']);
 assert.equal(nodes.some(n=>n.tag==='table'),false);
 assert.match(source,/\['plan','final'\]\.includes\(doc\.type\)\?documentPlan\(block\):documentTable/);
});

test('primary exam groups exact Word paragraphs into section cards without rewriting medical text',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function documentIntake('),end=source.indexOf('  async function openPatientDocument(',start);
 const node=(tag,className,text='')=>({tag,className,textContent:text,children:[],append(...items){this.children.push(...items)}});
 const render=new Function('node','documentTable',source.slice(start,end)+';return documentIntake')(node,b=>node('table','fixture-table',b.rows.flat().map(c=>c.text).join('')));
 const long=Array.from({length:18},()=> 'Синтетическое примечание сохраняет исходные символы. ').join('');
 const blocks=[
  {kind:'paragraph',text:'ПЕРВИЧНЫЙ ОСМОТР',heading:true},
  {kind:'paragraph',text:'Пациент: Тестовый Пациент\nДата рождения: 01.01.2035',heading:true},
  {kind:'paragraph',text:'Дата осмотра: 14.02.2035'},
  {kind:'paragraph',text:'ЖАЛОБЫ'},
  {kind:'paragraph',text:long},
  {kind:'paragraph',text:'Анамнез.  Синтетическая запись.',headingPrefix:'Анамнез.  '},
  {kind:'paragraph',text:'СОМАТИЧЕСКИЙ СТАТУС'},
  {kind:'paragraph',text:'Исходный абзац без подмены.'},
  {kind:'paragraph',text:'Лечение:  Оригинальная запись.'},
  {kind:'table',rows:[[{text:'Тестовая таблица'}]]},
  {kind:'notice',text:'Примечание источника'}
 ];
 const result=render(blocks),all=n=>[n,...n.children.flatMap(all)],text=n=>n.textContent+n.children.map(text).join('');
 const nodes=all(result);
 assert.deepEqual(nodes.filter(n=>n.className==='patient-intake-section-heading').map(n=>n.textContent),['ЖАЛОБЫ','АНАМНЕЗ','СОМАТИЧЕСКИЙ СТАТУС','ЛЕЧЕНИЕ']);
 assert.equal(nodes.filter(n=>n.className.includes('patient-intake-intro')).length,1);
 assert.ok(nodes.filter(n=>n.className==='patient-intake-paragraph').length>5,'long prose should have reading breaks');
 assert.equal(text(result),blocks.map(b=>b.kind==='table'?b.rows.flat().map(c=>c.text).join(''):b.text).join('').replace('Анамнез.  ','АНАМНЕЗ').replace('Лечение:','ЛЕЧЕНИЕ'),'only the heading typography may change; body wording and ordering are preserved');
 assert.equal(nodes.filter(n=>n.tag==='table').length,1);
 assert.match(source,/const clinicalNote=\['intake','round'\]\.includes\(doc\.type\)/);assert.match(source,/if\(clinicalNote\)body\.append\(documentIntake\(doc\.blocks\)\)/);
});

test('plan rows with only a listed price stay empty; real quantity and actual total remain authoritative',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function documentPlan('),end=source.indexOf('  async function openPatientDocument(',start);
 const node=(tag,className,text='')=>({tag,className,textContent:text,children:[],append(...items){this.children.push(...items)}});
 const render=new Function('node',source.slice(start,end)+';return documentPlan')(node);
 const cell=(text,colSpan=1,rowSpan=1)=>({text,colSpan,rowSpan}),row=(n,label,price,qty,total)=>[cell(n),cell(label),cell(price),cell(qty,2),cell(total)];
 const result=render({rows:[
 [cell('П/п'),cell('Программы и услуги'),cell('Цена'),cell('Количество услуг',2),cell('Итого')],
 row('1','Пустая цена','2 500','',''),
 row('2','Нулевые поля','1000','0','0,00'),
 row('3','Количество','800','2','0'),
 row('4','Фактический итог','1000','0','1700'),
 row('5','Примечание цены','по согласованию','',''),
 row('6','Выражение итога','900','','=D5*E5')
 ]});
 const all=n=>[n,...n.children.flatMap(all)],items=all(result).filter(n=>n.className==='patient-plan-item');
 const values=items.map(item=>all(item).filter(n=>n.tag==='dd').map(n=>n.textContent));
 assert.deepEqual(values,[[],[],['800','2','0'],['1000','0','1700'],['по согласованию'],['900','=D5*E5']]);
});

test('clinical document dialog explicitly uses the staff sans-serif font in standalone and embedded views',()=>{
  const css=read('tutors/shared-patients.css');
  assert.match(css,/\.patient-document-dialog\s*\{font-family:system-ui,[^;]*sans-serif;/);
});

test('professor rounds use the same section typography and preserve unfamiliar source headings and prose',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function documentIntake('),end=source.indexOf('  async function openPatientDocument(',start);
 const node=(tag,className,text='')=>({tag,className,textContent:text,children:[],append(...items){this.children.push(...items)}});
 const render=new Function('node','documentTable',source.slice(start,end)+';return documentIntake')(node,b=>node('table','fixture-table',b.rows.flat().map(c=>c.text).join('')));
 const blocks=[
  {kind:'paragraph',text:'Заключение по клиническому обходу профессора',heading:true},
  {kind:'paragraph',text:'Пациент: Тестовый Пациент'},
  {kind:'paragraph',text:'ОСОБЕННОСТИ ДИНАМИКИ.'},
  {kind:'paragraph',text:'Синтетический текст без изменений.'},
  {kind:'paragraph',text:'Заключение: Следующая исходная строка.',headingPrefix:'Заключение:'}
 ];
 const result=render(blocks),all=n=>[n,...n.children.flatMap(all)],nodes=all(result);
 assert.equal(nodes.find(n=>n.className==='patient-intake-title').textContent,'ЗАКЛЮЧЕНИЕ ПО КЛИНИЧЕСКОМУ ОБХОДУ ПРОФЕССОРА');
 assert.deepEqual(nodes.filter(n=>n.className==='patient-intake-section-heading').map(n=>n.textContent),['ОСОБЕННОСТИ ДИНАМИКИ','ЗАКЛЮЧЕНИЕ']);
 assert.deepEqual(nodes.filter(n=>n.className==='patient-intake-paragraph').map(n=>n.textContent),['Синтетический текст без изменений.',' Следующая исходная строка.']);
 for(const path of ['tutors.html','doctors.html'])assert.match(read(path),/shared-patients\.js\?v=patient-neuro-payment-2026-1/);
});

test('orders preamble shows weight and height only as numeric values, without placeholders',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function orderPreambleMeasurements('),end=source.indexOf('  function documentTable(',start);
 const normalize=new Function(source.slice(start,end)+';return orderPreambleMeasurements')();
 const row=(...values)=>values.map(text=>({text}));
 assert.deepEqual(normalize(row('Вес: при поступлении','Рост: при поступлении')),[]);
 assert.deepEqual(normalize(row('Вес','при поступлении','Рост','см')),[]);
 assert.deepEqual(normalize(row('Вес при поступлении 82 кг','Рост: 170')),['ВЕС 82 кг','РОСТ 170 см']);
 assert.deepEqual(normalize(row('Вес (при поступлении): 82 кг; Рост 170 см')),['ВЕС 82 кг\nРОСТ 170 см']);
 assert.deepEqual(normalize(row('Вес (при поступлении)','82','Рост (при поступлении)')),['ВЕС 82 кг']);
 assert.deepEqual(normalize(row('Вес','82,5','Рост (см)','169,5')),['ВЕС 82,5 кг','РОСТ 169,5 см']);
 assert.deepEqual(normalize(row('Вес\nпри поступлении\n82','Рост\n170 см')),['ВЕС 82 кг','РОСТ 170 см']);
 assert.deepEqual(normalize(row('Палата 501\nДата: 14.02.2035','Вес при поступлении','Рост')),['Палата 501\nДата: 14.02.2035']);
 assert.deepEqual(normalize(row('Вес','','501','Рост','170 см')),['501','РОСТ 170 см'],'do not jump over empty cells to an unrelated number');
 assert.match(source,/rows\.slice\(0,headerIndex\)\)for\(const cellText of orderPreambleMeasurements\(row\)\)/);
});

test('professor round tile explains absence precisely and never infers performance from the plan',()=>{
 const js=read('tutors/shared-patients.js'),start=js.indexOf('  function roundPlanLabel('),end=js.indexOf('  function documentInventory(',start);
 const label=new Function(js.slice(start,end)+';return documentUnavailableLabel;')();
 const round=(status,planned,amount)=>label({type:'round',status,planned,amount});
 assert.equal(round('missing',true),'Запланирован · результата пока нет');
 assert.equal(round('missing',true,7250.5),'Запланирован · результата пока нет');
 assert.equal(round('missing',false),'Не запланирован');
 assert.match(round('missing',null),/План не подтверждён/);
 assert.equal(round('unverified',false),'Результат не подтверждён');
 assert.equal(round('unavailable',false),'Результат временно недоступен');
 assert.equal(round('stale',false),'Проверяем наличие результата');
 assert.match(js,/Выполнен · результат доступен · /);assert.doesNotMatch(js,/₽ по плану/);assert.match(js,/Заключение профессора/);
 assert.equal(label({type:'intake',status:'missing'}),'Нет документа');
});

test('verified professor conclusion renders completed state and stays clickable even with no plan or legacy amount',()=>{
 const js=read('tutors/shared-patients.js'),start=js.indexOf('  function roundPlanLabel('),end=js.indexOf('  function loadPatientDocuments(',start);
 const node=(tag,className,textContent='')=>({tag,className,textContent,children:[],append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children}});
 const calls=[],render=new Function('node','documentIcons','dateText','openPatientDocument',js.slice(start,end)+';return documentInventory;')(node,{documents:''},()=> '22.02.2035',(...args)=>calls.push(args));
 const patient={id:'synthetic'},container=node('div',''),doc={id:'synthetic-document',date:'2035-02-22',dateKind:'document'};
 const all=n=>[n,...n.children.flatMap(all)],texts=n=>all(n).map(x=>x.textContent).filter(Boolean).join(' ');
 for(const planned of [true,false,null]){
  render(patient,container,{data:{status:'ready',types:[{type:'round',label:'Обход профессора',status:'available',planned,amount:7250.5,documents:[doc]}]}});
  assert.match(texts(container),/Заключение профессора Выполнен · результат доступен · 22.02.2035/);
  assert.doesNotMatch(texts(container),/Не запланирован|₽|7250|Запланирован/);
  all(container).find(n=>n.tag==='button').onclick();assert.deepEqual(calls.at(-1),[patient,doc,'Заключение профессора']);
 }
 render(patient,container,{data:{status:'ready',types:[{type:'round',label:'Обход профессора',status:'missing',planned:true,amount:7250.5,documents:[]}]}});
 assert.equal(texts(container),'Обход профессора Запланирован · результата пока нет');
});


test('explicit quick-list back returns to cards, cached re-entry always opens the main roster',async()=>{
 const source=read('tutors/shared-patients.js');
 const rows=[{id:'sample',childName:'Синтетический Пациент',eegPlanned:true,eegCompleted:false,neuroPlanned:true,walkAllowed:true,parents:[],admission:null,discharge:null}];
 for(const role of ['doctor','educator','administrator','psychologist']){
  const elements=new Map(),node=tag=>({tag,textContent:'',children:[],dataset:{},style:{},hiddenClasses:new Set(),attrs:{},
    append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},setAttribute(k,v){this.attrs[k]=v},
    get classList(){return {toggle:(name,on)=>on?this.hiddenClasses.add(name):this.hiddenClasses.delete(name)}}});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,{...node(),value:'',scrollTop:0});return elements.get(id)},createElement:node,createTextNode:value=>value};
  const window={};new Function('window','document',source)(window,document);
  let requests=0;
  const panel=window.MedsiPatients.mount({staffRole:role,request:async()=>{requests++;return {patients:rows.map(p=>({...p}))}}});
  const id=name=>elements.get(name),tabs=()=>id('patientQuickTabs').children;
  await panel.loadPatients();
  assert.equal(id('patientTitle').textContent,'Список пациентов');
  assert.ok(id('patientQuickBack').hiddenClasses.has('hidden'));
  if(role==='psychologist'){assert.equal(tabs().length,0);continue;}
  assert.equal(tabs().length,2);
  for(const [index,title] of [[0,'Невролог'],[1,'Прогулка']]){
   tabs()[index].onclick();
   assert.equal(id('patientTitle').textContent,title);
   assert.ok(!id('patientQuickBack').hiddenClasses.has('hidden'));
   assert.ok(!id('patientList').children[0].className.includes('patient-card'));
   id('patientQuickBack').onclick();
   assert.equal(id('patientTitle').textContent,'Список пациентов');
   assert.ok(id('patientQuickBack').hiddenClasses.has('hidden'));
   assert.ok(id('patientList').children[0].className.includes('patient-card'));
   tabs()[index].onclick();id('patientSearch').value='не найдено';
   panel.beginView(); // actual entrypoints invoke before the cached/silent load
   assert.equal(id('patientTitle').textContent,'Список пациентов');
   assert.equal(id('patientSearch').value,'');
   assert.ok(id('patientList').children[0].className.includes('patient-card'));
   assert.ok(id('patientQuickBack').hiddenClasses.has('hidden'));
  }
  assert.equal(requests,1,'return and re-entry use the cached roster');
  await panel.loadPatients(true);
  assert.equal(id('patientTitle').textContent,'Список пациентов');
 }
 const doctors=read('doctors/panel.js'),educators=read('tutors/full-web.js');
 assert.match(doctors,/if\(name==='screenPatients'\)\{\s*patientPanel\.beginView\(\)/);
 assert.match(educators,/const patientScreen=\$\('screenPatients'\);\s*patientEntryMode=[^;]+;\s*panel\.beginView\(patientEntryMode\)/);
 assert.match(source,/patientQuickBack[\s\S]*Назад к списку пациентов/);
 assert.match(read('doctors.html'),/id="patientQuickBack"[^>]*aria-label="Назад к списку пациентов"/);
});

test('treating physician editor is server-authorized, validates input and saves only locally',async()=>{
 const source=read('tutors/shared-patients.js');
 const rows=[{id:'sample',childName:'Синтетический Пациент',eegPlanned:false,walkAllowed:true,parents:[],admission:null,discharge:null,documentsAvailable:true}];
 for(const [role,canEdit,serverEditable] of [['doctor',true,true],['doctor',false,true],['doctor',true,false],['psychologist',true,true],['educator',true,true],['administrator',true,true]]){
  const elements=new Map(),dialogs=[];
  const node=tag=>({tag,textContent:'',children:[],dataset:{},style:{},attrs:{},isConnected:true,validity:'',
    append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},setAttribute(k,v){this.attrs[k]=v},
    classList:{toggle(){}},setCustomValidity(message){this.validity=message},reportValidity(){return !this.validity},
    showModal(){this.open=true},close(){this.open=false;this.onclose?.()},remove(){this.isConnected=false}});
  const document={getElementById:id=>{if(!elements.has(id))elements.set(id,{...node(),value:'',scrollTop:0});return elements.get(id)},createElement:node,createTextNode:value=>value,body:{append:dialog=>dialogs.push(dialog)}};
  const window={};const timers=[];
  new Function('window','document','setTimeout',source)(window,document,(fn,ms)=>timers.push({fn,ms}));
  const calls=[],writes=[];let doctor='',status='synced';
  const panel=window.MedsiPatients.mount({staffRole:role,canEdit,request:async(path,options)=>{
   if(path.startsWith('/patients?'))return {patients:rows.map(p=>({...p}))};
   if(path.startsWith('/patient-documents?')){calls.push(path);return {status:'ready',doctor,doctorEditable:serverEditable,doctorWriteStatus:status,types:[]};}
   writes.push([path,options.body]);doctor=options.body.doctor;status='local';
   return {ok:true,doctor,doctorWriteStatus:status};
  }});
  const all=item=>[item,...(item.children||[]).flatMap(all)],find=(item,predicate)=>all(item).find(predicate),list=()=>elements.get('patientList');
  await panel.loadPatients();
  if(!['doctor','psychologist'].includes(role)){assert.equal(find(list(),n=>n.className==='patient-clinical-segments'),undefined);continue;}
  find(list(),n=>n.tag==='button'&&n.textContent==='Документы').onclick();
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  const edit=()=>find(list(),n=>n.className?.includes('patient-document-doctor-edit'));
  if(!(role==='doctor'&&canEdit&&serverEditable)){assert.equal(edit(),undefined);assert.equal(writes.length,0);continue;}
  assert.ok(edit(),'missing physician can be set without an invented placeholder value');
  edit().onclick();const dialog=dialogs.at(-1),form=dialog.children[0],input=find(form,n=>n.tag==='input');
  assert.equal(input.value,'');assert.equal(dialog.open,true);
  input.value='123';await form.onsubmit({preventDefault(){}});assert.equal(writes.length,0);
  input.value='  Примеров   А. Б.  ';input.oninput();await form.onsubmit({preventDefault(){}});
  assert.deepEqual(writes,[['/patient-treating-doctor',{patientId:'sample',doctor:'Примеров А. Б.'}]]);
  assert.equal(dialog.open,false);
  assert.equal(find(list(),n=>n.tag==='strong'&&n.textContent==='Примеров А. Б.').textContent,'Примеров А. Б.');
  assert.equal(find(list(),n=>n.className==='patient-document-doctor-status'),undefined);
  assert.equal(timers.some(t=>t.ms===10000),false,'local physician edits must not schedule Disk synchronization polling');
  assert.equal(writes.length,1);assert.equal(calls.length,1);
 }
});

test('patient history shortcuts stay directly below the patient list after staff menu layout',()=>{
 const source=read('tutors/ward-calendar.js');
 const body=source.slice(source.indexOf('    const chatCard=host.querySelector'),source.indexOf('    applyStaffLayout(viewRole());'));
 const permissions=require('../tutors/staff-permissions.js');
 const make=name=>({name,hidden:false,children:[],querySelector:()=>null,
  append(...items){for(const item of items){if(item.parent)item.parent.children.splice(item.parent.children.indexOf(item),1);this.children.push(item);item.parent=this;}},
  insertBefore(item,ref){if(item.parent)item.parent.children.splice(item.parent.children.indexOf(item),1);this.children.splice(this.children.indexOf(ref),0,item);item.parent=this;},
  after(item){if(item.parent)item.parent.children.splice(item.parent.children.indexOf(item),1);this.parent.children.splice(this.parent.children.indexOf(this)+1,0,item);item.parent=this.parent;}});
 const ids=['#btnParentChats','.educator-report-grid','.educator-secondary-grid','.specialist-extra-grid','#tutorPatientsOpen','#patientHistoryMenu','#btnPsychology','#btnParentPhones','#doctorReportsOpen','#doctorDirectoryOpen'];
 const nodes=Object.fromEntries(ids.map(id=>[id,make(id)])),host=make('host');host.querySelector=id=>nodes[id];host.append(...ids.slice(0,6).map(id=>nodes[id]));nodes[ids[2]].append(nodes[ids[6]],nodes[ids[7]]);nodes[ids[3]].append(nodes[ids[8]],nodes[ids[9]]);
 const layout=new Function('host','window',body+';return applyStaffLayout;')(host,{MedsiStaffPermissions:permissions});
 for(const role of ['doctor','psychologist','educator','administrator','doctor']){
  layout(role);const buttons=host.children.map(node=>node.name);const pos=buttons.indexOf('#tutorPatientsOpen');assert.equal(buttons[pos+1],'#patientHistoryMenu');
  if(role==='doctor'||role==='psychologist')assert.equal(pos,0);else assert.equal(pos,buttons.length-2);
 }
 assert.match(read('tutors.html'),/ward-calendar\.js\?v=20261231-preview-three-1/);
});

test('finance graph palette offers three icon-only styles and charts never connect missing days',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function chartLine('),end=source.indexOf('  function financePanel(',start);
 const node=(tag,className='',textContent='')=>({tag,className,textContent,dataset:{},attrs:{},children:[],append(...items){this.children.push(...items)},setAttribute(k,v){this.attrs[k]=String(v)}});
 const document={createElementNS:(_,tag)=>node(tag)};
 const render=style=>new Function('node','document','chartStyle','days','dateText','currency',source.slice(start,end)+';return chartLine')(node,document,style,(a,b)=>(Date.parse(a)-Date.parse(b))/86400000,x=>x.split('-').reverse().join('.'),x=>String(x));
 const points=[{day:'2032-01-01',value:0},{day:'2032-01-02',value:10},{day:'2032-01-03',value:null},{day:'2032-01-04',value:5},{day:'2032-01-06',value:7}];
 const flatten=n=>[n,...n.children.flatMap(flatten)];
 for(const style of ['line','area','bars']){
  const chart=render(style)(points,'value','Оборот','#20a99c'),all=flatten(chart);
  assert.equal(chart.dataset.chartStyle,style);
  assert.equal(all.filter(n=>n.tag==='title').length,4,'missing points do not produce markers, zero does');
  if(style==='line')assert.equal(all.filter(n=>n.tag==='path').length,1,'only adjacent known days connect');
  if(style==='area'){assert.equal(all.filter(n=>n.tag==='linearGradient').length,1);assert.equal(all.filter(n=>n.tag==='path').length,2,'one continuous area and its line');}
  if(style==='bars')assert.equal(all.filter(n=>n.tag==='rect').length,4);
 }
 assert.equal(flatten(render('line')([{day:'2032-01-01',value:null}],'value','Оборот','#20a99c')).some(n=>n.tag==='svg'),false);
 for(const markup of [source,read('doctors.html')])for(const id of ['patientChartPalette','patientChartLine','patientChartArea','patientChartBars'])assert.ok(markup.includes(id));
 assert.match(source,/let chartStyle='line'/);assert.match(source,/localStorage\?\.getItem\(chartPreference\)/);assert.match(source,/if\(!window\.MedsiStaffPreview\)window\.localStorage\?\.setItem\(chartPreference,style\)/);
});


test('patient-history shortcuts require a matching specialist role and server capabilities',()=>{
 const source=read('tutors/full-web.js'),start=source.indexOf('onCapabilities:({archive,analytics})=>{'),end=source.indexOf('request:async(path,{body}={})=>{',start);
 const fragment=source.slice(start,end).trim().replace(/,$/,'');
 for(const staffPreview of [true,false])for(const staffRole of ['educator','administrator','doctor','psychologist'])for(const [archive,analytics] of [[false,false],[true,false],[false,true],[true,true]]){
  const ids=['patientArchiveOpen','patientFinanceOpen','patientHistoryMenu'];
  const elements=Object.fromEntries(ids.map(id=>[id,{hidden:true}]));
  const callback=new Function('$','staffPreview','staffRole','return ({'+fragment+'}).onCapabilities')(id=>elements[id],staffPreview,staffRole);
  callback({archive,analytics});
  const archiveVisible=archive&&['doctor','psychologist'].includes(staffRole),financeVisible=analytics&&staffRole==='doctor';
  assert.equal(elements.patientArchiveOpen.hidden,!archiveVisible);
  assert.equal(elements.patientFinanceOpen.hidden,!financeVisible);
  assert.equal(elements.patientHistoryMenu.hidden,!archiveVisible&&!financeVisible);
 }
 assert.match(source,/canEdit:!staffPreview&&window\.MedsiStaffPermissions\.can\(staffRole,'discharge'\)/);
 assert.match(read('tutors.html'),/full-web\.js\?v=patient-history-3-specialist-only/);
});

test('finance summary compares plan and final, and the series switch updates both graphs without mixing them',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function financePanel('),end=source.indexOf('  function renderHistory(',start);
 const node=(tag,className='',textContent='')=>({tag,className,textContent,children:[],attrs:{},append(...children){this.children.push(...children)},setAttribute(key,value){this.attrs[key]=value}});
 const calls=[],preferences={},render=new Function('node','currency','dateText','chartLine','window','renderPatients','financeSeriesPreference','historyPeriod',"let financeSeries='final',financeSeriesChosen=false;"+source.slice(start,end)+';return financePanel;')(
   node,n=>Number.isSafeInteger(n)?String(n):'—',x=>x,(data,field,title)=>{calls.push(field);return node('svg','',title)},
   {localStorage:{setItem:(k,v)=>preferences[k]=v}},()=>{},'test',30);
 const day={day:'2032-01-15',patients:5,plans:0,totalKopecks:null,averageKopecks:null,preliminaryPatients:5,preliminaryPlans:5,preliminaryTotalKopecks:125000,preliminaryAverageKopecks:25000};
 const all=n=>[n,...n.children.flatMap(all)];
 let view=render([day]);assert.deepEqual(calls,['preliminaryTotalKopecks','preliminaryAverageKopecks'],'fresh view shows the available plan rather than an empty final chart');
 calls.length=0;all(view).find(n=>n.tag==='button'&&n.textContent==='Итого').onclick();view=render([day]);assert.deepEqual(calls,['totalKopecks','averageKopecks'],'explicit final selection stays even when missing');
 const texts=all(view).map(n=>n.textContent).filter(Boolean);
 assert.ok(texts.includes('125000')&&texts.includes('25000')&&texts.includes('—'));assert.ok(texts.includes('План:')&&texts.includes('Итого:'));
 all(view).find(n=>n.tag==='button'&&n.textContent==='План').onclick();assert.equal(preferences.test,'plan');
 calls.length=0;view=render([day]);assert.deepEqual(calls,['preliminaryTotalKopecks','preliminaryAverageKopecks']);
 assert.equal(all(view).find(n=>n.tag==='button'&&n.textContent==='План').attrs['aria-pressed'],'true');
 all(view).find(n=>n.tag==='button'&&n.textContent==='Итого').onclick();calls.length=0;render([day]);assert.deepEqual(calls,['totalKopecks','averageKopecks']);
 const annual={year:2026,status:'partial',episodes:100,reviewFiles:2,ambiguous:1,plan:{count:80,totalKopecks:8000000,averageKopecks:100000},final:{count:50,totalKopecks:6000000,averageKopecks:120000}};
 calls.length=0;view=render([day],annual);
 const annualTexts=all(view).map(n=>n.textContent).filter(Boolean);
 assert.ok(annualTexts.includes('2026 · с 1 января'));
 assert.ok(annualTexts.includes('Оборот по планам')&&annualTexts.includes('Срез пациентов'));
 assert.ok(annualTexts.includes('8000000')&&annualTexts.includes('6000000')&&annualTexts.includes('125000'));
 assert.ok(!annualTexts.some(text=>text.startsWith('По суммам:')||text.startsWith('Детей:')));
 assert.equal(annualTexts.filter(t=>t==='80 детей').length,2);
 assert.equal(annualTexts.filter(t=>t==='50 детей').length,2);
 assert.equal(annualTexts.filter(t=>t==='5 детей').length,2);
 assert.equal(annualTexts.filter(t=>t==='0 детей').length,2,'daily count follows each series, including zero even when the average is unknown');
 assert.ok(annualTexts.some(text=>text.includes('План 80/100 · Итого 50/100')));
 assert.ok(annualTexts.includes('100000')&&annualTexts.includes('120000'),'average checks remain intact');
 for(const [count,label] of [[0,'0 детей'],[1,'1 ребёнок'],[2,'2 ребёнка'],[5,'5 детей'],[11,'11 детей'],[12,'12 детей'],[14,'14 детей'],[21,'21 ребёнок'],[22,'22 ребёнка'],[24,'24 ребёнка']]){
  const summary={...annual,plan:{...annual.plan,count},final:{...annual.final,count}};
  const labels=all(render([],{...summary})).map(n=>n.textContent);
  assert.equal(labels.filter(t=>t===label).length,4,label);
 }
 calls.length=0;render([day],annual);

 assert.ok(annualTexts.includes('Не полностью сверено · 3 на проверке'));
 assert.deepEqual(calls,['totalKopecks','averageKopecks'],'annual cohort is not added to daily chart');
 assert.ok(all(render([],annual)).some(n=>n.textContent==='8000000'),'year does not depend on daily history');
 assert.ok(all(render([],{year:2026,status:'loading'})).some(n=>n.textContent==='Сверяем планы на Диске…'));

});

test('archive import status remains concise, verifies role-authenticated endpoint and puts unknown discharge dates last',()=>{
 const source=read('tutors/shared-patients.js');
 assert.match(source,/В архиве: /);
 assert.match(source,/Заполняется…/);
 assert.match(source,/request\('\/patient-history'\)/);
 assert.match(source,/String\(b\.discharge\|\|''\)\.localeCompare\(String\(a\.discharge\|\|''\)\)/);
});

test('archive keeps binary final statuses while current cards use payment and completion',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function neurologyStrip('),end=source.indexOf('  function walkCheck(',start);
 const node=(tag,className,text='')=>({tag,className,textContent:text,children:[],append(...items){this.children.push(...items)},setAttribute(){}});
 const neuroServices=[{key:'eeg',label:'ЭЭГ'},{key:'neuro',label:'Осмотр'}];
 const stateStart=source.indexOf('  const neurologyLabels='),stateEnd=source.indexOf('  function neurologyStatusBadge(',stateStart);
 const render=new Function('node','neuroServices',source.slice(stateStart,stateEnd)+source.slice(start,end)+';return neurologyStrip')(node,neuroServices);
 const result=render({archived:true,archiveFinalServices:{available:true,present:true,eeg:true,neuro:false}});
 assert.equal(result.children[0].children[1].textContent,'✓ Выполнено');
 assert.match(result.children[0].children[1].className,/patient-meter-yes/);
 assert.equal(result.children[1].children[0].textContent,'Осмотр: нет');
 assert.equal(result.children[1].children.length,1);assert.match(result.children[1].children[0].className,/patient-meter-unknown/);
 const absent=render({archived:true,archiveFinalServices:{available:false,present:false,eeg:null,neuro:null}});
 assert.equal(absent.children.length,1);assert.equal(absent.children[0].textContent,'Нет итогового плана');
 assert.equal(render({archived:true}).children[0].textContent,'—','migration pending is not falsely a missing finalized document');
 const fallback=render({archived:true,archiveFinalServices:{available:true,present:true,source:'plan',plannedServices:{eeg:true,neuro:false},eeg:null,neuro:null}});
 assert.equal(fallback.children[0].children[0].textContent,'ЭЭГ: есть');
 assert.equal(fallback.children[0].children[1].textContent,'Запланирован');
 assert.match(fallback.children[0].children[1].className,/patient-meter-unknown/);
 assert.equal(fallback.children[1].children[0].textContent,'Осмотр: нет');
 assert.equal(fallback.children[1].children.length,1);
 const live=render({archived:false,eegPlanned:true,eegCompleted:null,neuroPlanned:null});
 assert.equal(live.children[0].children[1].textContent,'Оплачено, не сделано');
 assert.equal(live.children[1].children[1].textContent,'Нет данных');
 const unpaid=render({eegPlanned:false,eegCompleted:true,neuroPlanned:true,neuroCompleted:true});
 assert.equal(unpaid.children[0].children[1].textContent,'Не оплачено','verified unpaid overrides stale completion');
 assert.equal(unpaid.children[1].children[1].textContent,'Сделано');
 assert.equal(unpaid.children[0].children.length,2,'no edit control or confusing dash in the card');
});

test('archive professor result labels share the existing document vocabulary and preserve original result buttons',()=>{
 const source=read('tutors/shared-patients.js'),start=source.indexOf('  function roundPlanLabel('),end=source.indexOf('  function canEditTreatingDoctor(',start);
 const label=new Function(source.slice(start,end)+';return documentUnavailableLabel')();
 assert.equal(label({type:'round',archiveFinal:true,status:'missing'},true),'Запланирован · выполнен');
 assert.equal(label({type:'round',archiveFinal:false,status:'missing'},true),'Не запланирован');
 assert.equal(label({type:'round',archiveFinal:null,status:'missing'},true),'—');
 assert.equal(label({type:'round',archiveFinal:null,planned:true,status:'missing'},true),'Запланирован');
 assert.equal(label({type:'round',planned:true,status:'missing'},false),'Запланирован · результата пока нет');
 assert.equal(label({type:'intake',status:'missing'},true),'Нет документа');
 assert.match(source,/row.onclick=\(\)=>openPatientDocument\(patient,doc,resultLabel\)/);
});

test('archive cards retain discharge and admission dates but omit obsolete archive snapshot stamp',()=>{
 const source=read('tutors/shared-patients.js');
 assert.doesNotMatch(source,/patient-archive-stamp/);
 assert.match(source,/dates.append\(patientDate\('Госпитализация',patient.admission\),discharge\)/);
 assert.match(source,/if\(!patient.archived\)row.append\(patientDeadline\(patient,day,scale\)\)/);
});

test('manual wards sort from 501 to 510, newest registrations first, copy names only',()=>{
 const source=read('tutors/next-settings.js');
 const begin=source.indexOf('  function rosterReportTemplate('),end=source.indexOf('  async function refreshRoster(',begin);
 const copy=new Function(source.slice(begin,end)+';return rosterReportTemplate;')();
 const rows=[
  {firstName:'Вера',surname:'Тестовая',roomNumber:'510',registrationAt:200},
  {firstName:'Алёна',surname:'Тестовая',roomNumber:'503',registrationAt:100},
  {firstName:'Игорь',surname:'Тестовый',roomNumber:null,registrationAt:500},
  {firstName:'Егор',surname:'Тестовый',roomNumber:'503',registrationAt:300},
  {firstName:'Павел',surname:'Тестовый',roomNumber:'501',registrationAt:90},
  {firstName:'Лена',surname:'Тестовая',roomNumber:'511',registrationAt:400}
 ];
 assert.equal(copy(rows,[],[]),'Павел -\n\nЕгор -\n\nАлёна -\n\nВера -\n\nИгорь -\n\nЛена -');
 assert.doesNotMatch(copy(rows,[],[]),/Палата|50[1-9]|510/);
 assert.match(source,/kind:'room',childId:child\.childId,roomNumber:value,expectedRoomNumber:expected/);
 assert.match(source,/medsi-roster-room-picker\[open\]/);
 assert.match(read('tutors/next-settings.css'),/scroll-snap-type:y mandatory/);
});

test('drag ward move confirms the server before reorder, preserves exact child identity and refuses overlapping writes',async()=>{
 const source=read('tutors/next-settings.js');
 const start=source.indexOf('  async function moveRoomByDrag('),end=source.indexOf('  function openRoomPicker(',start);
 const helperStart=source.indexOf('  function activeRosterRooms('),helperEnd=source.indexOf('  function rosterGroupRoom(',helperStart);
 const writes=[],draws=[],refreshes=[],notices=[],pending=[];
 const original={children:[{childId:'synthetic-drag-a',roomNumber:'501',firstName:'Алина',registrationAt:200},{childId:'synthetic-drag-b',roomNumber:'510',firstName:'Алина',registrationAt:100}]};
 const harness=new Function('request','renderRoster','refreshRoster','notifyOperation','initial',
  "let opened=true,activeTab='roster',rosterRefreshPromise=null,rosterData=initial;"+source.slice(helperStart,helperEnd)+source.slice(start,end)+";return {moveRoomByDrag,data:()=>rosterData};")(
  (...args)=>{writes.push(args);return new Promise((resolve,reject)=>pending.push({resolve,reject}))},
  data=>draws.push(data),async opts=>refreshes.push(opts),msg=>notices.push(msg),original);
 const card={classList:{add(){},remove(){}}},pane={};
 const child=original.children[0];
 await harness.moveRoomByDrag(child,'501','501',card,pane);
 await harness.moveRoomByDrag(child,'506','501',card,pane);await harness.moveRoomByDrag(child,'507','501',card,pane);assert.equal(writes.length,0);
 const move=harness.moveRoomByDrag(child,'508','501',card,pane);
 assert.deepEqual(writes[0],['/lab/admin/roster/edit','POST',{kind:'room',childId:child.childId,roomNumber:'508',expectedRoomNumber:'501'},{silent:true}]);
 assert.equal(draws.length,0);assert.equal(harness.data().children[0].roomNumber,'501');
 await harness.moveRoomByDrag(original.children[1],null,'510',card,pane);assert.equal(writes.length,1);
 pending.shift().resolve({childId:child.childId,roomNumber:'508'});await move;
 assert.equal(harness.data().children[0].roomNumber,'508');assert.deepEqual(harness.data().children[1],original.children[1]);assert.equal(draws.length,1);
 assert.equal(refreshes.length,1);assert.equal(pane._roomSaving,false);
 const failed=harness.moveRoomByDrag(harness.data().children[0],null,'508',card,pane);
 pending.shift().reject(Error('Палата уже изменена'));await failed;
 assert.equal(harness.data().children[0].roomNumber,'508');assert.equal(draws.length,1);
 assert.match(notices.at(-1),/Палата уже изменена/);assert.equal(pane._roomSaving,false);
 assert.match(source,/if\(Object\.hasOwn\(child,'roomNumber'\)&&child\.childId\)bindRoomDrag/);
 assert.match(source,/medsi-roster-drag-pending, \.medsi-roster-room-saving/);
 assert.match(read('tutors/next-settings.css'),/medsi-roster-room-draggable \.medsi-roster-room-badge\{touch-action:none/);
});

test('inactive wards are not sections or drag destinations and existing assignments remain visible',()=>{
 const source=read('tutors/next-settings.js'),begin=source.indexOf('  function rosterRoom(value)'),end=source.indexOf('  function appendRosterCopy(',begin);
 const helpers=new Function(source.slice(begin,end)+';return {activeRosterRooms,rosterGroupRoom,rosterRoom,rosterRoomFirst};')();
 assert.deepEqual(helpers.activeRosterRooms(),['501','502','503','504','505','508','509','510']);
 assert.equal(helpers.rosterGroupRoom('506'),null);assert.equal(helpers.rosterGroupRoom('507'),null);
 assert.equal(helpers.rosterRoom('506'),506,'raw assigned room preserved for existing badge/concurrency');
 assert.equal(helpers.rosterRoom('507'),507);
 assert.doesNotMatch(source,/medsi-room-drop-rail|medsi-room-drop-slot/);
 assert.match(source,/pane.insertBefore\(heading,next\|\|pane.querySelector\('\.medsi-roster-copy'\)\)/);
 assert.match(source,/medsi-room-empty-visible/);
 assert.doesNotMatch(read('tutors/next-settings.css'),/medsi-roster-room-caption|medsi-room-drop-rail/);
 assert.doesNotMatch(source,/medsi-roster-room-caption/);
 assert.match(source,/if\(assigned!==null\)badge\.append\(textNode\('strong','',String\(assigned\)\)\)/);
 assert.match(source,/badge\.setAttribute\('aria-label',assigned===null\?'Назначить палату'/);
 assert.match(source,/room===null\?'Палата не указана':'Палата '\+room/);
});

test('pointer gesture reveals inline active rooms, drops into the actual list and collapses after release or cancel',()=>{
 const source=read('tutors/next-settings.js');
 const start=source.indexOf('  function bindRoomDrag('),end=source.indexOf('  async function moveRoomByDrag(',start);
 const helperStart=source.indexOf('  function rosterRoom(value)'),helperEnd=source.indexOf('  function rosterGroupRoom(',helperStart);
 const timers=[],writes=[],listeners=new Map();let hit=null;
 function node(tag,cls='',label=''){
  const classes=new Set(cls.split(' ').filter(Boolean));
  const n={tag,children:[],dataset:{},style:{},textContent:label,isConnected:true,offsetWidth:120,
   classList:{add(...items){items.forEach(x=>classes.add(x))},remove(...items){items.forEach(x=>classes.delete(x))},contains(x){return classes.has(x)},toggle(x,on){on?classes.add(x):classes.delete(x)}},
   append(...items){items.forEach(item=>{item.parent=this;this.children.push(item)})},
   insertBefore(item,before){item.parent=this;const at=this.children.indexOf(before);this.children.splice(at<0?this.children.length:at,0,item)},
   contains(item){return item===this||this.children.some(c=>c.contains(item))},
   remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);this.isConnected=false},
   closest(sel){if(sel==='[data-room-drop]')return this.dataset.roomDrop?this:this.parent?.closest(sel);return null},
   setAttribute(){},setPointerCapture(){},hasPointerCapture(){return false},releasePointerCapture(){},
   querySelectorAll(sel){const matches=c=>sel==='h3[data-room-drop]'?c.tag==='h3'&&c.dataset.roomDrop:sel==='[data-room-drop]'?c.dataset.roomDrop:sel.startsWith('.')&&c.classList.contains(sel.slice(1));return this.children.flatMap(c=>[...(matches(c)?[c]:[]),...c.querySelectorAll(sel)])},
   querySelector(sel){return this.querySelectorAll(sel)[0]??null}};
  return n;
 }
 const pane=node('div'),card=node('div'),badge=node('button','medsi-roster-room-badge'),body=node('body');
 card.dataset.roomDrop='501';card.append(badge);
 const h501=node('h3','medsi-roster-room','Палата 501'),h508=node('h3','medsi-roster-room','Палата 508'),copy=node('button','medsi-roster-copy');
 h501.dataset.roomDrop='501';h508.dataset.roomDrop='508';pane.append(h501,card,h508,copy);
 const document={body,elementFromPoint:()=>hit,addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:(type,fn)=>{if(listeners.get(type)===fn)listeners.delete(type)}};
 const window={innerWidth:390,innerHeight:800,addEventListener(){},removeEventListener(){}};
 const run=new Function('document','window','textNode','requestAnimationFrame','cancelAnimationFrame','setTimeout','moveRoomByDrag',source.slice(helperStart,helperEnd)+source.slice(start,end)+';return bindRoomDrag;')(document,window,node,()=>1,()=>{},fn=>timers.push(fn),(...args)=>writes.push(args));
 const child={childId:'drag-fixture',roomNumber:'501',firstName:'Тест'};run(card,badge,child,pane);
 const event=(x,y,target=badge)=>({isPrimary:true,button:0,pointerId:1,pointerType:'touch',clientX:x,clientY:y,target,preventDefault(){},stopPropagation(){}});
 card.onpointerdown(event(100,100));listeners.get('pointermove')(event(103,103));assert.equal(pane.querySelectorAll('.medsi-roster-room-empty').length,0);
 listeners.get('pointermove')(event(100,140));
 assert.deepEqual(pane.querySelectorAll('h3[data-room-drop]').map(x=>x.dataset.roomDrop),['501','502','503','504','505','508','509','510','none']);
 assert.equal(body.children.length,1);assert.equal(body.children[0].classList.contains('medsi-room-drag-ghost'),true);
 hit=pane.querySelectorAll('h3[data-room-drop]').find(x=>x.dataset.roomDrop==='504');listeners.get('pointermove')(event(100,300));assert.equal(hit.classList.contains('medsi-room-drop-active'),true);
 listeners.get('pointerup')(event(100,300));assert.deepEqual(writes.map(x=>[x[0].childId,x[1],x[2]]),[['drag-fixture','504','501']]);
 assert.equal(body.children.length,0);assert.equal(pane.querySelectorAll('.medsi-room-empty-visible').length,0);timers.splice(0).forEach(fn=>fn());assert.deepEqual(pane.querySelectorAll('h3[data-room-drop]').map(x=>x.dataset.roomDrop),['501','508']);
 card.onpointerdown(event(100,100));listeners.get('pointermove')(event(100,150));listeners.get('pointercancel')(event(100,150));timers.splice(0).forEach(fn=>fn());assert.equal(writes.length,1);assert.equal(pane.querySelectorAll('.medsi-roster-room-empty').length,0);
});
