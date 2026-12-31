(function () {
  'use strict';

  // Production educator settings. Existing full-web.js handles shared actions.
  const staffRole=window.MedsiStaffRole||'educator',educator=staffRole==='educator'||staffRole==='administrator';
  const permissions=window.MedsiStaffPermissions;
  const canEditReport=kind=>permissions.canEditReport(staffRole,kind);
  const dialog = document.getElementById('tutorSettingsDialog');
  const settingsBody = dialog && dialog.querySelector('.tutor-settings-body');
  if (!dialog || !settingsBody || document.getElementById('medsiSettingsNext')) return;

  const icon = (paths) => '<svg viewBox="0 0 24 24" width="27" height="27" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
  const bookIcon = icon('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>');
  const bellIcon = icon('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>');
  const personIcon = icon('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-4 3-7 7-7s7 3 7 7"/>');
  const deleteIcon = icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>');

  const archiveIcon = icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 13h8M8 17h5"/>');
  const broadcastIcon = icon('<path d="M4 11v3a2 2 0 0 0 2 2h2l2 4h3l-2-5 8 3V7l-8 3H6a2 2 0 0 0-2 1Z"/><path d="M21 9c1.2 1.7 1.2 4.3 0 6"/>');

  const root = document.createElement('div');
  root.id = 'medsiSettingsNext';
  root.className = 'medsi-settings-next';
  root.innerHTML = `
    <div class="medsi-setting-grid" role="group" aria-label="Настройки воспитателей">
      <button type="button" id="medsiOpenReportLibrary" class="medsi-setting-tile medsi-tile-reports">
        <span class="medsi-tile-icon">${bookIcon}</span>
        <span class="medsi-tile-heading">Отчёты и имена</span>
        <span class="medsi-tile-sub">Общие тексты и отчёты по детям</span>
      </button>
      <button type="button" id="medsiPushCard" class="medsi-setting-tile medsi-tile-push" aria-pressed="false" disabled>
        <span class="medsi-tile-icon">${bellIcon}</span>
        <span id="medsiPushCardLabel" class="medsi-tile-heading">Проверяем уведомления…</span>
        <span class="medsi-tile-sub">На этом устройстве</span>
      </button>
      <button type="button" id="medsiParentPreviewCard" class="medsi-setting-tile medsi-tile-parent">
        <span class="medsi-tile-icon">${personIcon}</span>
        <span class="medsi-tile-heading">Родительская панель</span>
        <span class="medsi-tile-sub">Открыть глазами родителя</span>
      </button>
      <button type="button" id="medsiBroadcastCard" class="medsi-setting-tile medsi-tile-broadcast">
        <span class="medsi-tile-icon">${broadcastIcon}</span>
        <span class="medsi-tile-heading">Отправить рассылку</span>
        <span class="medsi-tile-sub">Сообщение всем действующим родителям</span>
      </button>
      <button type="button" id="medsiParentDirectoryCard" class="medsi-setting-tile medsi-tile-directory">
        <span class="medsi-tile-icon">${archiveIcon}</span>
        <span class="medsi-tile-heading">Справочник контактов</span>
        <span class="medsi-tile-sub">Контакты родителей всех детей</span>
      </button>
      <button type="button" id="medsiLogoutCard" class="medsi-setting-tile medsi-tile-delete">
        <span class="medsi-tile-icon">${icon('<path d="M10 17l5-5-5-5m5 5H3m10-8h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/>')}</span>
        <span class="medsi-tile-heading">Выйти из панели</span>
        <span class="medsi-tile-sub">Сменить аккаунт</span>
      </button>
    </div>
    <p id="medsiSettingFeedback" class="medsi-setting-feedback" role="status"></p>
    <section id="medsiSettingPicker" class="medsi-setting-picker hidden" aria-label="Выбор профиля">
      <header class="medsi-setting-picker-head">
        <h3 id="medsiSettingPickerTitle">Выберите профиль</h3>
      </header>
      <div id="medsiSettingPickerList" class="medsi-setting-picker-list" role="list"></div>
    </section>`;
  settingsBody.prepend(root);
  dialog.classList.add('medsi-settings-next-enabled');

  const byId = id => document.getElementById(id);
  const pushLegacy = byId('tutorPushToggle');
  const pushCard = byId('medsiPushCard');
  const label = byId('medsiPushCardLabel');
  const feedback = byId('medsiSettingFeedback');
  const picker = byId('medsiSettingPicker');
  const pickerList = byId('medsiSettingPickerList');
  let pickerSource = null;
  let pickerAction = null;
  let pickerTitle = '';
  const chooseCard = root.querySelector('.medsi-setting-grid');

  function updatePushCard() {
    const status = byId('tutorPushStatus');
    const known = pushLegacy && ['0','1'].includes(pushLegacy.dataset.enabled);
    const enabled = known && pushLegacy.dataset.enabled === '1';
    pushCard.disabled = !known || !!pushLegacy.disabled;
    pushCard.dataset.enabled = enabled ? '1' : '0';
    pushCard.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    label.textContent = !known ? 'Проверяем уведомления…'
      : enabled ? 'Уведомления включены' : 'Уведомления отключены';
    feedback.textContent = status && status.textContent || '';
  }

  if (pushLegacy) {
    new MutationObserver(updatePushCard).observe(pushLegacy, { attributes: true, attributeFilter: ['data-enabled', 'disabled'], childList: true });
    const status = byId('tutorPushStatus');
    if (status) new MutationObserver(updatePushCard).observe(status, { childList: true, characterData: true, subtree: true });
    pushCard.addEventListener('click', () => { if (!pushCard.disabled) pushLegacy.click(); });
    updatePushCard();
  }

  function closePicker() {
    picker.classList.add('hidden');
    chooseCard.classList.remove('hidden');
    pickerSource = null;
    pickerAction = null;
  }

  function renderPicker() {
    if (!pickerSource || !pickerAction) return;
    pickerList.replaceChildren();
    const options = Array.from(pickerSource.options).filter(option => option.value !== '' && !option.disabled);
    if (!options.length) {
      const empty = document.createElement('p');
      empty.className = 'medsi-picker-empty';
      empty.textContent = 'Профили загружаются или пока отсутствуют.';
      pickerList.append(empty);
      return;
    }
    for (const option of options) {
      const index = option.value;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'medsi-picker-option';
      button.textContent = option.textContent.trim();
      button.addEventListener('click', () => {
        if (!pickerSource || !pickerAction) return;
        pickerSource.value = index;
        const action = pickerAction;
        closePicker();
        action.click(); // Existing full-web.js action: preview or confirm+deletion queue.
      });
      pickerList.appendChild(button);
    }
  }

  function openPicker(title, sourceId, actionId) {
    const source = byId(sourceId), action = byId(actionId);
    if (!source || !action) return;
    pickerSource = source;
    pickerAction = action;
    pickerTitle = title;
    byId('medsiSettingPickerTitle').textContent = pickerTitle;
    feedback.textContent = '';
    chooseCard.classList.add('hidden');
    picker.classList.remove('hidden');
    renderPicker();
    // Full-web.js refreshes the hidden legacy selects asynchronously.
  }
  byId('medsiParentPreviewCard').addEventListener('click', () =>
    openPicker('Родительская панель', 'previewChildSelect', 'previewParentButton'));
  byId('medsiLogoutCard').addEventListener('click',()=>{if(confirm('Выйти из панели на этом устройстве?'))void window.medsiLogoutTutor?.()});
  for (const id of ['previewChildSelect', 'deleteChildSelect']) {
    const select = byId(id);
    if (select) new MutationObserver(() => { if (pickerSource === select) renderPicker(); })
      .observe(select, { childList: true, subtree: true });
  }
  const oldOpen = byId('tutorSettingsOpen');
  if (oldOpen) oldOpen.addEventListener('click', () => { closePicker(); updatePushCard(); });
  const oldClose = byId('tutorSettingsClose');
  if (oldClose) oldClose.addEventListener('click', closePicker);

  const library = document.createElement('section');
  library.id = 'medsiTutorReportLibrary';
  library.className = 'medsi-tutor-reports hidden';
  library.setAttribute('role', 'dialog');
  library.setAttribute('aria-modal', 'true');
  library.setAttribute('aria-labelledby', 'medsiReportsTitle');
  library.innerHTML = `
    <div class="medsi-reports-shell">
      <header class="medsi-reports-header">
        <button type="button" id="medsiReportsBack" class="medsi-reports-back">← <span>Назад</span></button>
        <h2 id="medsiReportsTitle">Отчёты и имена</h2>
        <button type="button" id="medsiReportsRefresh" class="medsi-reports-refresh" aria-label="Обновить отчёты">↻</button>
      </header>
      <div class="medsi-reports-switch" role="tablist" aria-label="Тип отчётов">
        <button type="button" id="medsiTabRaw" role="tab" aria-selected="true" aria-controls="medsiRawPane"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg><span>Исходные отчёты</span></button>
        <button type="button" id="medsiTabChildren" role="tab" aria-selected="false" aria-controls="medsiChildrenPane"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M2.5 20v-2a6.5 6.5 0 0 1 13 0v2"/><circle cx="17" cy="9" r="2.5"/><path d="M18 14a5 5 0 0 1 3.5 4.8V20"/></svg><span>Отчёты по детям</span></button>
        <button type="button" id="medsiTabNames" role="tab" aria-selected="false" aria-controls="medsiNamesPane"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11V5a2 2 0 0 1 2-2h6l10 10-8 8L3 11Z"/><circle cx="8" cy="8" r="1"/></svg><span>Варианты имён</span></button>
        <button type="button" id="medsiTabRoster" role="tab" aria-selected="false" aria-controls="medsiRosterPane"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M5.5 17c0-2 1.5-3.2 3.5-3.2s3.5 1.2 3.5 3.2M15 9h3M15 13h3"/></svg><span>Дети и родители</span></button>
      </div>

      <div id="medsiRawPane" role="tabpanel" aria-labelledby="medsiTabRaw" class="medsi-reports-content"></div>
      <div id="medsiChildrenPane" role="tabpanel" aria-labelledby="medsiTabChildren" class="medsi-reports-content hidden"></div>
      <div id="medsiNamesPane" role="tabpanel" aria-labelledby="medsiTabNames" class="medsi-reports-content hidden"></div>
        <div id="medsiRosterPane" role="tabpanel" aria-labelledby="medsiTabRoster" class="medsi-reports-content hidden"></div>
    </div>`;
  document.body.append(library);
  if(!educator){
    byId('medsiTabNames').classList.add('hidden');
    for(const id of ['medsiOpenReportLibrary','medsiParentPreviewCard','medsiBroadcastCard','medsiParentDirectoryCard'])byId(id).classList.add('hidden');
  }

  if(staffRole==='doctor')byId('medsiTabRoster').classList.add('hidden');

  let opened = false,returnToSettings=false;
  let activeTab = 'raw';
  let reportData = null;
  let refreshController = null;

  function formatDisplayDate(value) {
    const match=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(!match)return String(value||'');
    const date=new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3])));
    return Number.isNaN(date.getTime())?String(value||''):
      date.toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  }
  function reportTypeLabel(type) { return type==='morning'?'Утренний отчёт':type==='evening'?'Вечерний отчёт':'Психотерапия'; }
  function textNode(tag,className,value){const el=document.createElement(tag);el.className=className||'';el.textContent=String(value??'');return el;}
  const reportText=value=>String(value||'').trim()||'Отчёта пока нет.';
  const operationOverlay=document.createElement('div');
  operationOverlay.className='medsi-operation-overlay hidden';
  operationOverlay.setAttribute('role','status');
  operationOverlay.setAttribute('aria-label','Загрузка');
  operationOverlay.innerHTML='<div class="medsi-operation-card"><div class="boot-spinner" aria-hidden="true"></div></div>';
  const operationNotice=document.createElement('div');
  operationNotice.className='medsi-operation-notice hidden';
  operationNotice.setAttribute('role','status');
  operationNotice.setAttribute('aria-live','polite');
  document.body.append(operationOverlay,operationNotice);
  let pendingOperations=0,noticeTimer=null;
  function beginOperation(){
    pendingOperations++;
    operationOverlay.classList.remove('hidden');
    library.setAttribute('aria-busy','true');
  }
  function endOperation(){
    pendingOperations=Math.max(0,pendingOperations-1);
    if(pendingOperations)return;
    operationOverlay.classList.add('hidden');
    library.removeAttribute('aria-busy');
  }
  function notifyOperation(message){
    const text=String(message||'').trim();
    if(!text)return;
    clearTimeout(noticeTimer);
    operationNotice.textContent=text;
    operationNotice.classList.remove('hidden');
    noticeTimer=setTimeout(()=>operationNotice.classList.add('hidden'),3500);
  }
  async function request(path,method='GET',body,{silent=false}={}){
    if(!silent)beginOperation();
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),20000);
    try{
    const session=await MedsiEducatorSession.get();
    const send=auth=>fetch(path,{method,headers:{'Content-Type':'application/json','X-Medsi-Chat-Session':auth.token},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:controller.signal});
    let response=await send(session);
    // A background read must recover from an expired or revoked session just
    // like the shared transport. Never replay a mutation automatically here.
    if(method==='GET'&&response.status===401&&typeof MedsiEducatorSession.renew==='function'){
      response=await send(await MedsiEducatorSession.renew(session.token));
    }
    // A gateway may return an empty or non-JSON body after a failed request.
    // Do not expose the browser's JSON.parse exception or assume a write failed.
    const responseText=await response.text();
    let data=null;
    if(responseText.trim()){
      try{data=JSON.parse(responseText);}catch(_){/* Upstream returned non-JSON. */}
    }
    if(!data||typeof data!=='object'){
      const status=response.status?(' (HTTP '+response.status+')'):'';
      throw new Error('Сервер не прислал корректное подтверждение'+status+'. Проверьте, сохранились ли изменения, прежде чем повторять действие.');
    }
    if(!response.ok||!data.ok)throw new Error(data.message||'Не удалось сохранить изменения.');
    return data;
    }finally{clearTimeout(timeout);if(!silent)endOperation();}
  }
  // A raw morning/evening publication stays a single editable text value.
  // These visual cards are computed from its lines without changing the
  // source, its newlines, clipboard contents or PostgreSQL report ownership.
  function splitSourceChildBlocks(value){
    const lines=String(value||'').replace(/\r\n?|[\u0085\u2028\u2029]/g,'\n')
    .replace(/[\u00A0\u202F\u2000-\u200A]/g,' ')
    .replace(/[\u200B\uFEFF]/g,'')
    .replace(/([\p{L}\p{N}»”")\]][.!?…]+)[ \t]+(?=[А-ЯЁ][А-ЯЁа-яё-]{1,69}(?:[ \t]+[А-ЯЁ][а-яё-]{0,69}\.?)?[ \t]*(?::|：|[—–]|-(?=[ \t]))[ \t]+\S)/gu,'$1\n').split('\n'),parts=[];
    const header=/^([А-ЯЁ][А-ЯЁа-яё-]{1,48}(?:\s+[А-ЯЁ][а-яё-]{0,38}\.?)?)\s*[—–:：-]\s*(.*)$/u;
    for(const line of lines){
      const candidate=line.replace(/^[^\p{L}\p{N}]+/u,'');
      const decorated=/^([А-ЯЁа-яё-]{2,70})[ \t!！﹗‼⁈⁉❗❕❢❣\uFE0E\uFE0F]*(?:([А-ЯЁа-яё-]{1,100}\.?)[ \t!！﹗‼⁈⁉❗❕❢❣\uFE0E\uFE0F]*)?([:：—–-])([ \t]*)(.*)$/u.exec(candidate);
      const heading=decorated?decorated[1]+(decorated[2]?' '+decorated[2]:'')+decorated[3]+decorated[4]+decorated[5]:line;
      const match=heading.match(header);
      const ambiguous=match&&/^(?:Общий|Общие|Комментарий|Для|Сегодня|Занятие)$/iu.test(match[1].split(/\s+/)[0]);
      if(match&&!ambiguous&&!MedsiReportValidation.isReportProseLead(match[1])){
        parts.push({type:'child',name:match[1],content:match[2]});
      }else if(parts.length&&parts[parts.length-1].type==='child'){
        parts[parts.length-1].content+='\n'+line;
      }else if(parts.length&&parts[parts.length-1].type==='plain'){
        parts[parts.length-1].content+='\n'+line;
      }else{
        parts.push({type:'plain',content:line});
      }
    }
    return parts;
  }
  function renderSourceChildPreview(target,value){
    const parts=splitSourceChildBlocks(value);
    if(!parts.some(part=>part.type==='child'))return;
    target.classList.add('medsi-source-children');
    target.replaceChildren();
    for(const part of parts){
      if(part.type==='plain'){
        if(part.content.trim())target.append(textNode('div','medsi-source-plain',part.content));
        continue;
      }
      const block=textNode('div','medsi-source-child-block','');
      const title=textNode('span','medsi-source-child-name',part.name);
      const divider=textNode('span','medsi-source-child-divider',' — ');
      const content=textNode('span','medsi-source-child-text',part.content);
      block.append(title,divider,content);
      target.append(block);
    }
  }
  function inlineReport(value,label,save,sourceKind='',originalSource=value){
    const wrap=textNode('div','medsi-inline-report','');
    function display(){
      const body=textNode('div','medsi-report-body medsi-report-clickable',reportText(value));
      if(sourceKind==='morning'||sourceKind==='evening')renderSourceChildPreview(body,value);
      if(typeof save!=='function'){body.classList.remove('medsi-report-clickable');wrap.replaceChildren(body);return;}
      body.tabIndex=0;body.setAttribute('role','button');body.setAttribute('aria-label','Редактировать: '+label);
      const open=()=>{
        const form=document.createElement('form');form.className='medsi-inline-form';
        const area=document.createElement('textarea');area.value=originalSource||'';area.maxLength=240000;area.setAttribute('aria-label',label);
        const actions=textNode('div','medsi-inline-actions','');
        const submit=textNode('button','medsi-inline-save','✓ Сохранить');submit.type='submit';
        const cancel=textNode('button','medsi-inline-cancel','Отмена');cancel.type='button';cancel.onclick=display;
        actions.append(submit,cancel);form.append(area,actions);wrap.replaceChildren(form);area.style.height=Math.min(600,Math.max(140,area.scrollHeight+4))+'px';area.focus({preventScroll:true});
        form.onsubmit=async event=>{event.preventDefault();if(area.value===String(originalSource||'')){display();return;}submit.disabled=true;cancel.disabled=true;
          try{
            await save(area.value);value=area.value;originalSource=area.value;
            display();await refreshLibrary();
          }catch(error){
            notifyOperation(error.message||'Не удалось сохранить. Повторите попытку.');
            submit.disabled=false;cancel.disabled=false;
          }
        };
      };
      body.onclick=open;body.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}};wrap.replaceChildren(body);
    }
    display();return wrap;
  }
  let namesDraft=[],namesOriginal='',namesRevision='',namesLoaded=false,pendingNameEdit=null,namesSaving=false;
  const namesSignature=()=>JSON.stringify(namesDraft.map(r=>[r.baseKey,r.preferredName,r.variants]));
  const namesDirty=()=>namesLoaded&&(namesSignature()!==namesOriginal||!!(pendingNameEdit&&pendingNameEdit.input.value.trim()!==pendingNameEdit.original));
  const key=value=>String(value||'').trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
  function validWord(value){const word=String(value||'').trim().normalize('NFC');if(!/^[А-ЯЁа-яё]+(?:-[А-ЯЁа-яё]+)*$/u.test(word)||word.length>80)throw new Error('Введите одно русское имя.');return word;}
  function updateSaveState(){const save=byId('medsiNamesSave');if(save)save.disabled=namesSaving||!namesDirty();}
  async function leaveNames(){
    if(!namesDirty())return true;
    return new Promise(resolve=>{
      const prompt=document.createElement('dialog');prompt.className='medsi-name-dialog medsi-leave-dialog';
      prompt.append(textNode('h3','','Сохранить изменения?'),textNode('p','','В списке имён есть несохранённые изменения.'));
      const actions=textNode('div','medsi-dialog-actions','');
      for(const [label,action] of [['Сохранить','save'],['Не сохранять','discard'],['Остаться','cancel']]){
        const button=textNode('button',action==='save'?'medsi-inline-save':'medsi-inline-cancel',label);button.type='button';
        button.onclick=async()=>{if(action==='save'){button.disabled=true;if(!await saveNames()){button.disabled=false;return;}}if(action==='discard'){namesLoaded=false;pendingNameEdit=null;}prompt.close();prompt.remove();resolve(action!=='cancel');};actions.append(button);
      }
      prompt.append(actions);prompt.addEventListener('cancel',e=>{e.preventDefault();prompt.remove();resolve(false);});document.body.append(prompt);prompt.showModal();
    });
  }
  async function showTab(kind){
    if((!educator&&kind==='names')||(staffRole==='doctor'&&kind==='roster'))kind='raw';
    if(activeTab==='names'&&kind!=='names'&&!await leaveNames())return;
    if(kind!=='roster')byId('medsiRosterPane')._cancelRoomDrag?.();
    activeTab=kind;
    for(const [name,id,pane] of [['raw','medsiTabRaw','medsiRawPane'],['children','medsiTabChildren','medsiChildrenPane'],['names','medsiTabNames','medsiNamesPane'],['roster','medsiTabRoster','medsiRosterPane']]){
      byId(id).setAttribute('aria-selected',String(kind===name));byId(pane).classList.toggle('hidden',kind!==name);
    }
    if(kind==='names')await refreshNames();
    if(kind==='roster'){
      const pane=byId('medsiRosterPane');
      if(rosterData){
        if(rosterRenderedSignature!==JSON.stringify(rosterData) && !pane.querySelector('.medsi-roster-form'))renderRoster(rosterData);
      }else if(!pane.hasChildNodes()){
        pane.append(textNode('p','medsi-reports-empty','Загружаем список детей и родителей…'));
      }
      void refreshRoster({silent:true});
    }
  }
  byId('medsiTabRaw').addEventListener('click',()=>showTab('raw'));
  byId('medsiTabChildren').addEventListener('click',()=>showTab('children'));
  byId('medsiTabNames').addEventListener('click',()=>showTab('names'));
  byId('medsiTabRoster').addEventListener('click',()=>showTab('roster'));
  function renderRaw(data){
    const root=byId('medsiRawPane');root.replaceChildren();
    const kinds=permissions.can(staffRole,'therapyView')&&!permissions.canSubmitReport(staffRole,'psychology')?['morning','evening']:['morning','evening','psychology'];
    for(const kind of kinds){
      const entry=data.raw?.[kind]||{},card=textNode('article','medsi-raw-report medsi-raw-'+kind,'');
      const header=textNode('header','medsi-raw-header',''),heading=textNode('div','medsi-raw-heading','');
      const sym=textNode('span','medsi-raw-symbol','');
      sym.innerHTML=kind==='morning'?icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'):
        kind==='evening'?icon('<path d="M20.5 15.5A9 9 0 0 1 8.5 3.5a9 9 0 1 0 12 12Z"/><path d="M17 3v4M15 5h4"/>'):
        icon('<path d="M12 5a4 4 0 0 0-7 3 4 4 0 0 0 0 8 4 4 0 0 0 7 3"/><path d="M12 5a4 4 0 0 1 7 3 4 4 0 0 1 0 8 4 4 0 0 1-7 3M12 5v14"/>');
      heading.append(textNode('h3','',reportTypeLabel(kind)),textNode('p','medsi-report-date',entry.reportDate?formatDisplayDate(entry.reportDate):'Публикации пока нет'));
      header.append(sym,heading);
      if(entry.publicationId){
        const copy=textNode('button','medsi-report-copy','');
        copy.type='button';copy.setAttribute('aria-label','Скопировать '+reportTypeLabel(kind).toLowerCase());copy.title='Скопировать отчёт';
        copy.innerHTML=icon('<rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>');
        copy.onclick=async()=>{try{await navigator.clipboard.writeText(String(kind==='psychology'?entry.rawText:(entry.displayText||entry.normalizedText||entry.rawText||'')));notifyOperation('Отчёт скопирован.');}catch(_){notifyOperation('Не удалось скопировать. Проверьте разрешение браузера.');}};
        header.append(copy);
      }
      card.append(header);
      const wave=document.createElementNS('http://www.w3.org/2000/svg','svg');
      wave.setAttribute('viewBox','0 0 300 96');wave.setAttribute('preserveAspectRatio','none');wave.setAttribute('aria-hidden','true');wave.setAttribute('class','medsi-raw-wave');
      wave.innerHTML='<path d="M55 0h245v70C204 25 146 105 55 0Z"/><path d="M130 0h170v48C250 0 218 68 130 0Z"/>';
      card.append(wave);
      if(entry.publicationId){
        card.classList.add('medsi-raw-collapsed');
        card.append(inlineReport(
          kind==='psychology'?entry.rawText:(entry.displayText||entry.normalizedText||entry.rawText||''),
          reportTypeLabel(kind),canEditReport(kind)?async text=>{
            const clarifier=window.MedsiReportClarifier;
            if(!clarifier?.prepare)throw new Error('Не загрузилось уточнение имён. Обновите страницу.');
            const decision=await clarifier.prepare({kind,text,publicationId:entry.publicationId});
            const result=await request('/lab/admin/reports/raw','POST',{kind,text,
              publicationId:entry.publicationId,
              submissionId:entry.pendingSubmissionId||(entry.pendingSubmissionId=crypto.randomUUID()),
              clarification:decision.clarification});
            if(result.status!=='published'&&result.status!=='duplicate')
              throw new Error('Исходный отчёт изменился. Обновите его перед повторной правкой.');
            return result;
          }:null,kind,entry.rawText||entry.normalizedText||''));
        const toggle=textNode('button','medsi-raw-expand','');
        toggle.type='button';toggle.setAttribute('aria-label','Развернуть отчёт');toggle.setAttribute('aria-expanded','false');
        toggle.onclick=()=>{const open=card.classList.toggle('medsi-raw-expanded');toggle.setAttribute('aria-label',open?'Свернуть отчёт':'Развернуть отчёт');toggle.setAttribute('aria-expanded',String(open));};
        card.append(toggle);
      }else card.append(textNode('div','medsi-report-body','Отчёта пока нет.'));
      root.append(card);
    }
  }
  // Compare exact displayed text independently for each report kind, never across children.
  function groupChildReports(views,kind){
    const groups=new Map();
    for(const view of views){const current=view.reports?.[kind]||'';if(!groups.has(current))groups.set(current,[]);groups.get(current).push(view);}
    return [...groups].map(([current,members])=>({current,members}));
  }
  let childPageIndex=0;
  function renderChildren(data){
    const pane=byId('medsiChildrenPane');pane.replaceChildren();
    const children=Array.isArray(data.children)?data.children:[];
    if(!children.length){pane.append(textNode('p','medsi-reports-empty','В базе пока нет активных детей.'));return;}
    childPageIndex=Math.max(0,Math.min(childPageIndex,children.length-1));
    const child=children[childPageIndex];
    const navigation=textNode('section','medsi-child-deck-nav','');
    const previous=textNode('button','medsi-child-nav-arrow',''),next=textNode('button','medsi-child-nav-arrow','');
    for(const button of [previous,next]){button.type='button';button.innerHTML=icon('<path d="M19 12H5M12 19l-7-7 7-7"/>');}
    next.classList.add('medsi-child-nav-next');
    previous.setAttribute('aria-label','Предыдущий ребёнок');next.setAttribute('aria-label','Следующий ребёнок');
    previous.disabled=childPageIndex===0;next.disabled=childPageIndex===children.length-1;
    previous.onclick=()=>{childPageIndex=Math.max(0,childPageIndex-1);renderChildren(data);};
    next.onclick=()=>{childPageIndex=Math.min(children.length-1,childPageIndex+1);renderChildren(data);};
    const identity=textNode('div','medsi-child-deck-identity','');
    const names=textNode('div','medsi-child-deck-name','');
    names.append(textNode('h3','',child.childName||'Без имени'),textNode('p','',child.surname||''));
    identity.append(names);
    const details=textNode('div','medsi-child-deck-details','');
    const detailIcon={
      parent:icon('<circle cx="12" cy="7" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>'),
      phone:icon('<path d="M7 3 4 5c-1 2 2 8 6 12s10 7 12 6l2-3-6-4-3 3c-4-2-7-5-9-9l3-3-2-4Z"/>')
    };
    const detailRow=(symbol,label,value)=>{
      const line=textNode('div','medsi-child-deck-detail-row',''),mark=textNode('span','medsi-child-deck-detail-icon','');
      mark.innerHTML=detailIcon[symbol];
      const copy=textNode('span','medsi-child-deck-detail-copy','');
      if(label)copy.append(textNode('span','',label+' '));
      copy.append(textNode('strong','',value||'—'));
      line.append(mark,copy);return line;
    };
    const linkedParents=Array.isArray(child.parents)?child.parents:[];
    for(const parent of linkedParents){
      const group=textNode('div','medsi-child-deck-parent','');
      group.append(detailRow('parent',parent.relationship||'Родитель',String(parent.parentName||'').trim().split(/\s+/u)[0]||'—'));
      if(parent.phone)group.append(detailRow('phone','',parent.phone));
      details.append(group);
    }
    if(!linkedParents.length)details.append(detailRow('parent','','Родитель не привязан'));
    identity.append(details);
    navigation.append(previous,identity,next);
    pane.append(navigation);
    pane.append(textNode('p','medsi-child-deck-progress',(childPageIndex+1)+' / '+children.length));
    const views=Array.isArray(child.parentViews)?child.parentViews:[];
    if(views.length){
      const block=textNode('article','medsi-child-deck-reports','');
      for(const kind of ['morning','evening']){
        const groups=groupChildReports(views,kind);
        const section=textNode('section','medsi-child-report-section medsi-child-report-section-'+kind,'');
        const heading=textNode('h5','medsi-child-report-pill',''),symbol=textNode('span','medsi-child-report-pill-icon','');
        symbol.innerHTML=kind==='morning'
          ?icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>')
          :icon('<path d="M20.5 15.5A9 9 0 0 1 8.5 3.5a9 9 0 1 0 12 12Z"/>');
        heading.append(symbol,document.createTextNode(reportTypeLabel(kind)));
        section.append(heading);
        for(const {current,members} of groups){
          if(groups.length>1)section.append(textNode('h4','medsi-view-parent',members.map(view=>String(view.parentName||'').trim()||view.phone||'Родитель').join(' · ')));
          section.append(inlineReport(current,reportTypeLabel(kind),canEditReport(kind)?text=>request('/lab/admin/reports/edit','POST',{
            phone10:members[0].phone10,phone10s:members.map(view=>view.phone10),childId:child.childId,kind,text,expectedText:current
          }):null));
        }
        block.append(section);
      }
      const history=textNode('button','staff-report-history-open','История отчётов');history.type='button';
      history.onclick=()=>window.MedsiStaffReportHistory?.openChild({childId:child.childId,parents:views,childName:[child.childName,child.surname].filter(Boolean).join(' ')});
      block.append(history);
      pane.append(block);
    }
    if(!views.length)pane.append(textNode('p','medsi-reports-empty','Для ребёнка пока нет распределённых отчётов.'));
  }
  // Keep the last confirmed roster snapshot while the educator switches tabs.
  let rosterData=null,rosterRenderedSignature='',rosterRefreshPromise=null,rosterPollTimer=null;
  const ROSTER_REFRESH_MS=15000;
  function rosterEdit(fields,onSave){
    const form=textNode('form','medsi-roster-form','');
    const inputs={};
    for(const field of fields){
      const label=textNode('label','',field.label),input=document.createElement('input');
      input.type='text';input.value=field.value;input.maxLength=130;input.required=true;label.append(input);form.append(label);inputs[field.id]=input;
    }
    const buttons=textNode('div','medsi-roster-actions',''),save=textNode('button','medsi-inline-save','Сохранить'),
      cancel=textNode('button','medsi-inline-cancel','Отмена');
    save.type='submit';cancel.type='button';
    cancel.onclick=()=>renderRoster(rosterData);
    buttons.append(cancel,save);form.append(buttons);
    form.onsubmit=async event=>{
      event.preventDefault();save.disabled=true;cancel.disabled=true;
      try{
        await onSave(Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value.trim()])));
        await refreshRoster({force:true,renderEvenIfEditing:true});refreshLibrary();
        notifyOperation('Данные сохранены.');
      }catch(error){
        notifyOperation(error.message||'Не удалось сохранить.');
        save.disabled=false;cancel.disabled=false;
      }
    };
    return form;
  }
  function renderRoster(data){
    const editable=typeof window==='undefined'||['educator','administrator'].includes(window.MedsiStaffRole||'educator');
    const pane=byId('medsiRosterPane');pane._cancelRoomDrag?.();pane.replaceChildren();
    rosterRenderedSignature=JSON.stringify(data);
    // Collect cards before appending, so registration chronology is shared
    // by linked, pending and review profiles. Preserve their identity/status.
    const deletionPrompt=(childName,parentCount=1)=>
      'Удалить ребёнка '+(String(childName||'').trim()||'без имени')+' из бота?\n'+
      (parentCount>1
        ?'Чаты с родителями исчезнут, доступ к боту закроется.'
        :'Чат с родителем исчезнет, доступ к боту закроется.');
    const children=Array.isArray(data?.children)?data.children.filter(child=>Array.isArray(child.parents)&&child.parents.length>0):[];
    // Unlinked parents keep their own authenticated profile and chat;
    // visual ordering never grants report access.
    const unlinked=Array.isArray(data?.unlinked)?data.unlinked.filter(parent=>parent&&parent.phone10):[];
    const needsReview=Array.isArray(data?.review)?data.review:[];
    if(!children.length&&!unlinked.length&&!needsReview.length){pane.append(textNode('p','medsi-reports-empty','В справочнике пока нет родительских профилей.'));appendRosterCopy(pane,children,unlinked,needsReview,data?.reportNames);return;}
    const entries=[],pendingForCopy=[];
    const queueCard=(card,registrationAt,roomNumber)=>entries.push({card,registrationAt,roomNumber});
    for(const child of children){
      const parents=Array.isArray(child.parents)?child.parents:[];
      const card=textNode('article','medsi-roster-line',''),info=textNode('div','medsi-roster-line-info','');
      const name=textNode(editable?'button':'div','medsi-roster-line-name',[child.firstName,child.surname].filter(Boolean).join(' ')||'Без имени');
      if(editable){name.type='button';name.title='Изменить имя ребёнка';name.onclick=()=>info.replaceChildren(rosterEdit([
        {id:'firstName',label:'Имя ребёнка',value:child.firstName},
        {id:'surname',label:'Фамилия ребёнка',value:child.surname}
      ],values=>request('/lab/admin/roster/edit','POST',{
        kind:'child',childId:child.childId,
        ...values,expectedFirstName:child.firstName,expectedSurname:child.surname
      })));}
      info.append(name);
      const parentText=textNode('div','medsi-roster-line-parent','');
      for(const parent of parents){
        const parentButton=textNode(editable?'button':'div','',[(parent.relationship||'Родитель'),String(parent.parentName||'').trim().split(/\s+/u)[0]||'—'].join(' '));
        if(editable){parentButton.type='button';parentButton.title='Изменить данные родителя';
        parentButton.onclick=()=>info.replaceChildren(rosterEdit([
          {id:'parentName',label:'Имя родителя',value:parent.parentName},
          {id:'relationship',label:'Кем приходится ребёнку',value:parent.relationship||'Родитель'}
        ],values=>request('/lab/admin/roster/edit','POST',{
          kind:'parent',phone10:parent.phone10,childId:child.childId,
          ...values,expectedParentName:parent.parentName,expectedRelationship:parent.relationship
        })));}
        parentText.append(parentButton);
      }
      if(!parents.length)parentText.textContent='Родитель не привязан';
      info.append(parentText);
      const actions=textNode('div','medsi-roster-line-actions','');
      for(const [kind,label,present] of [['morning','Утренний',child.morning],['evening','Вечерний',child.evening]]){
        const button=textNode('button','medsi-roster-status-icon medsi-roster-status-'+kind,'');
        button.type='button';button.dataset.present=present?'1':'0';
        const tooltip=kind==='morning'
          ?(present?'Утренний отчёт есть':'Утреннего отчёта нет')
          :(present?'Вечерний отчёт есть':'Вечернего отчёта нет');
        button.setAttribute('aria-label',tooltip);
        button.dataset.tooltip=tooltip;
        button.innerHTML=kind==='morning'?icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'):
          icon('<path d="M20.5 15.5A9 9 0 0 1 8.5 3.5a9 9 0 1 0 12 12Z"/>');
        button.onclick=()=>{
          const opening=!button.classList.contains('medsi-roster-tooltip-open');
          pane.querySelectorAll('.medsi-roster-tooltip-open').forEach(node=>node.classList.remove('medsi-roster-tooltip-open'));
          if(!opening)return;
          button.classList.add('medsi-roster-tooltip-open');
          setTimeout(()=>button.classList.remove('medsi-roster-tooltip-open'),3200);
        };
        actions.append(button);
      }
      const del=textNode('button','medsi-roster-line-delete','');
      del.type='button';del.setAttribute('aria-label','Удалить ребёнка из справочника');del.title='Удалить ребёнка из справочника';
      del.innerHTML=deleteIcon;
      del.onclick=async()=>{
        if(!parents.length)return;
        const childLabel=[child.firstName,child.surname].filter(Boolean).join(' ');
        if(!window.confirm(deletionPrompt(childLabel,parents.length)))return;
        del.disabled=true;
        let accepted=0;
        try{
          // The existing server API deletes one parent profile per request.
          // Enqueue every linked profile before showing the row as removed.
          for(const parent of parents){
            const uuid=window.crypto&&typeof window.crypto.randomUUID==='function'
              ?window.crypto.randomUUID().replace(/-/g,'')
              :Date.now().toString(36)+Math.random().toString(36).slice(2);
            const answer=await request('/lab/parent-delete','POST',{
              phone:parent.phone,operationId:'del_'+uuid
            });
            if(answer?.accepted!==true)throw new Error(answer?.message||'Сервер не принял удаление профиля.');
            accepted++;
          }
          const refreshed=await refreshRoster({force:true,renderEvenIfEditing:true});
          if(!refreshed)throw new Error('Справочник не удалось обновить после удаления.');
          await refreshLibrary();
          notifyOperation('Профиль удалён.');
        }catch(error){
          del.disabled=false;
          await refreshRoster({force:true,renderEvenIfEditing:true});
          const reason=String(error?.message||'Ошибка удаления');
          notifyOperation(accepted===parents.length
            ?'Удаление профилей принято, но список пока не обновился. '+reason+' Попробуйте обновить раздел.'
            :'Удаление завершено частично ('+accepted+' из '+parents.length+'). '+reason+
              ' Проверьте оставшиеся профили перед повторной попыткой.');
        }
      };
      if(editable)actions.append(del);
      card.append(info);
      if(editable){
        card.classList.add('medsi-roster-line-with-room');
        const assigned=rosterRoom(child.roomNumber);
        const badge=textNode('button','medsi-roster-room-badge','');
        badge.type='button';badge.dataset.assigned=assigned===null?'0':'1';
        badge.setAttribute('aria-label',assigned===null?'Назначить палату':'Палата '+assigned+', изменить');
        badge.append(textNode('span','medsi-roster-room-caption','Палата'),textNode('strong','',assigned===null?'???':String(assigned)));
        badge.onclick=()=>openRoomPicker(child,badge,pane);
        if(Object.hasOwn(child,'roomNumber')&&child.childId)bindRoomDrag(card,badge,child,pane);
        card.append(badge);
      }
      card.append(actions);queueCard(card,child.registrationAt,editable?child.roomNumber:null);
    }
    // Include unlinked parents in the same chronological list.
    // Report status stays unknown until the child's identity is verified.
    if(unlinked.length){
      const statusButton=(kind,present,svg,tooltip)=>{
        const button=textNode('button','medsi-roster-status-icon medsi-roster-status-'+kind,'');
        button.type='button';
        button.dataset.present=present;
        button.dataset.tooltip=tooltip;
        button.setAttribute('aria-label',tooltip);
        button.innerHTML=icon(svg);
        button.onclick=()=>{
          const opening=!button.classList.contains('medsi-roster-tooltip-open');
          pane.querySelectorAll('.medsi-roster-tooltip-open').forEach(node=>
            node.classList.remove('medsi-roster-tooltip-open'));
          if(!opening)return;
          button.classList.add('medsi-roster-tooltip-open');
          setTimeout(()=>button.classList.remove('medsi-roster-tooltip-open'),3200);
        };
        return button;
      };
      const pendingGroups=new Map();
      for(const parent of unlinked){
        const label=String(parent.childName||'').normalize('NFC').trim().replace(/\s+/gu,' ');
        const complete=/^[А-ЯЁа-яё]{2,}(?:-[А-ЯЁа-яё]{2,})?(?: [А-ЯЁа-яё]{2,}(?:-[А-ЯЁа-яё]{2,})?){1,2}$/u.test(label)&&!/^(?:без имени|реб[её]нок не указан|не указан|неизвестно)$/iu.test(label);
        const key=complete?'name:'+label.toLocaleLowerCase('ru-RU'):'phone:'+parent.phone10;
        if(!pendingGroups.has(key))pendingGroups.set(key,[]);
        pendingGroups.get(key).push(parent);
      }
      for(const group of pendingGroups.values()){
        const parent=group[0],multiple=group.length>1;
        const registrationAt=group.reduce((earliest,p)=>{const n=Number(p.registrationAt);return Number.isSafeInteger(n)&&n>0?(earliest==null?n:Math.min(earliest,n)):earliest},null);
        pendingForCopy.push({...parent,registrationAt});
        const card=textNode('article','medsi-roster-line medsi-roster-line-unlinked','');
        const info=textNode('div','medsi-roster-line-info','');
        info.append(textNode('div','medsi-roster-line-name',
          String(parent.childName||'').trim()||'Ребёнок не указан'));
        const appendParent=(profile,host)=>{
          host.append(textNode('div','medsi-roster-line-parent',
            [(profile.relationship||'Родитель'),String(profile.parentName||'').trim().split(/\s+/u)[0]||'—'].join(' ')));
        };
        const actions=textNode('div','medsi-roster-line-actions','');
        actions.append(
          statusButton('morning','?',
            '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
            'Утреннего отчёта нет'),
          statusButton('evening','?',
            '<path d="M20.5 15.5A9 9 0 0 1 8.5 3.5a9 9 0 1 0 12 12Z"/>',
            'Вечернего отчёта нет')
        );
        function profileDelete(parent){
          const del=textNode('button','medsi-roster-line-delete','');
          del.type='button';del.innerHTML=deleteIcon;del.setAttribute('aria-label','Удалить профиль родителя');
          del.onclick=async()=>{
          if(!window.confirm(multiple?'Удалить только профиль родителя '+String(parent.parentName||'').trim()+'?\nДоступ этого родителя к боту закроется.':deletionPrompt(parent.childName)))return;
          del.disabled=true;
          try{
            const uuid=window.crypto&&typeof window.crypto.randomUUID==='function'
              ?window.crypto.randomUUID().replace(/-/g,''):Date.now().toString(36)+Math.random().toString(36).slice(2);
            const answer=await request('/lab/parent-delete','POST',{phone:parent.phone,operationId:'del_'+uuid});
            if(answer?.accepted!==true)throw new Error(answer?.message||'Сервер не принял удаление профиля.');
            await refreshRoster({force:true,renderEvenIfEditing:true});await refreshLibrary();
            notifyOperation('Профиль удалён.');
          }catch(error){del.disabled=false;notifyOperation(error.message||'Не удалось удалить профиль.');}
          };
          return del;
        }
        if(multiple){
          for(const profile of group){
            const row=textNode('div','medsi-roster-pending-parent','');
            const details=textNode('div','medsi-roster-pending-details','');
            appendParent(profile,details);row.append(details);
            if(editable)row.append(profileDelete(profile));
            info.append(row);
          }
        }else{
          appendParent(parent,info);
          if(editable)actions.append(profileDelete(parent));
        }
        card.append(info,actions);
        queueCard(card,registrationAt);
      }
    }
    if(needsReview.length){
      for(const parent of needsReview){
        const card=textNode('article','medsi-roster-line medsi-roster-line-unlinked','');
        const info=textNode('div','medsi-roster-line-info','');
        info.append(textNode('div','medsi-roster-line-name',String(parent.childName||'').trim()||'Ребёнок не указан'));
        info.append(textNode('div','medsi-roster-line-parent',[(parent.relationship||'Родитель'),String(parent.parentName||'').trim().split(/\s+/u)[0]||'—'].join(' ')));
        info.append(textNode('div','medsi-roster-review-note','Нужна проверка привязки'));
        card.title='Требуется проверка профиля перед предоставлением доступа к индивидуальным отчётам';
        card.append(info);queueCard(card,parent.registrationAt);
      }
    }
    entries.sort(rosterRoomFirst);
    const grouped=editable&&children.some(child=>Object.hasOwn(child,'roomNumber'));
    let previousRoom;
    for(const {card,roomNumber} of entries){
      const room=rosterGroupRoom(roomNumber);
      if(grouped&&room!==previousRoom){
        const heading=textNode('h3','medsi-roster-room',room===null?'Палата не указана':'Палата '+room);
        heading.dataset.roomDrop=room===null?'none':String(room);pane.append(heading);
        previousRoom=room;
      }
      if(grouped)card.dataset.roomDrop=room===null?'none':String(room);
      pane.append(card);
    }
    appendRosterCopy(pane,children,pendingForCopy,needsReview,data?.reportNames);
  }
  // The badge is a touch-safe grip as well as a normal room-picker button.
  // Mouse users can also pick up the card itself, including its name.
  // Only an intentional drag crosses the threshold; a tap and ordinary
  // scrolling keep their existing behavior.
  function bindRoomDrag(card,badge,child,pane){
    card.classList.add('medsi-roster-room-draggable');
    badge.title='Нажать или перетащить карточку';
    card.onpointerdown=event=>{
      if(!event.isPrimary||event.button!==0||pane._roomSaving||pane._cancelRoomDrag||
        pane.querySelector('.medsi-roster-form, .medsi-roster-room-picker[open], .medsi-roster-line-delete:disabled'))return;
      const grip=badge.contains(event.target);
      const touch=event.pointerType!=='mouse';
      if(touch&&!grip)return; // Keep finger scrolling everywhere else.
      if(!grip&&event.target.closest('button:not(.medsi-roster-line-name), a, input, textarea, select'))return;
      if(event.target.closest('.medsi-roster-line-parent'))return;
      const id=event.pointerId,startX=event.clientX,startY=event.clientY;
      const expected=rosterRoom(child.roomNumber)===null?null:String(child.roomNumber);
      let active=false,ghost=null,target=null,raf=0,x=startX,y=startY;
      const temporary=[];
      card.classList.add('medsi-roster-drag-pending');
      const scroller=pane.closest('.medsi-tutor-reports');
      function highlight(){
        const hit=document.elementFromPoint(x,y)?.closest('[data-room-drop]');
        const dest=hit&&pane.contains(hit)?hit.dataset.roomDrop:null;
        target=dest&&dest!==(expected??'none')?dest:null;
        const nodes=pane.querySelectorAll('[data-room-drop]');
        for(const node of nodes)node.classList.toggle('medsi-room-drop-active',target!==null&&node.dataset.roomDrop===target);
        if(ghost){
          const above=y-54;
          ghost.style.transform='translate3d('+Math.max(8,Math.min(x-ghost.offsetWidth/2,window.innerWidth-ghost.offsetWidth-8))+'px,'+Math.max(8,above)+'px,0)';
        }
      }
      function scrollFrame(){
        if(!active)return;
        if(!card.isConnected||pane.classList.contains('hidden')){cleanup();return;}
        if(scroller){
          const rect=scroller.getBoundingClientRect(),lower=Math.min(rect.bottom,window.innerHeight);
          const speed=y<rect.top+55?-Math.min(17,(rect.top+55-y)/3):y>lower-48&&y<=lower+8?Math.min(17,(y-(lower-48))/3):0;
          if(speed)scroller.scrollTop+=speed;
        }
        highlight();
        raf=requestAnimationFrame(scrollFrame);
      }
      function begin(){
        active=true;card.classList.add('medsi-roster-drag-source');
        // Reveal only currently empty active sections, in their true list
        // position. Occupied headings and cards remain the same drop targets.
        pane.querySelectorAll('.medsi-roster-room-empty').forEach(node=>node.remove());
        const order=[...activeRosterRooms(),'none'];
        for(const value of order){
          const headings=[...pane.querySelectorAll('h3[data-room-drop]')];
          if(headings.some(node=>node.dataset.roomDrop===value))continue;
          const heading=textNode('h3','medsi-roster-room medsi-roster-room-empty',value==='none'?'Палата не указана':'Палата '+value);
          heading.dataset.roomDrop=value;heading.setAttribute('aria-hidden','true');
          const next=headings.find(node=>order.indexOf(node.dataset.roomDrop)>order.indexOf(value));
          pane.insertBefore(heading,next||pane.querySelector('.medsi-roster-copy'));
          temporary.push(heading);
        }
        // Force initial collapsed layout, then let CSS expand in place.
        void pane.offsetHeight;
        for(const heading of temporary)heading.classList.add('medsi-room-empty-visible');
        pane.classList.add('medsi-room-dragging');
        ghost=textNode('div','medsi-room-drag-ghost',[child.firstName,child.surname].filter(Boolean).join(' '));
        ghost.setAttribute('aria-hidden','true');document.body.append(ghost);
        try{card.setPointerCapture(id)}catch(_){}
        raf=requestAnimationFrame(scrollFrame);
      }
      function move(e){
        if(e.pointerId!==id)return;
        x=e.clientX;y=e.clientY;
        if(!active&&Math.hypot(x-startX,y-startY)<(touch?10:6))return;
        if(!active)begin();
        e.preventDefault();highlight();
      }
      function suppressReleaseClick(){
        // Cancelled drags can still synthesize a click when the original
        // finger/button is released. Suppress only that gesture; the next
        // intentional pointerdown removes the guard, keyboard clicks remain.
        const suppress=click=>{if(click.detail===0)return;click.preventDefault();click.stopImmediatePropagation();clear()};
        const clear=()=>{document.removeEventListener('click',suppress,true);document.removeEventListener('pointerdown',clear,true)};
        document.addEventListener('click',suppress,true);document.addEventListener('pointerdown',clear,true);
      }
      function cleanup(){
        if(active){active=false;suppressReleaseClick();}
        if(pane._cancelRoomDrag===cleanup)pane._cancelRoomDrag=null;
        document.removeEventListener('pointermove',move,true);
        document.removeEventListener('pointerup',up,true);
        document.removeEventListener('pointercancel',cancel,true);
        document.removeEventListener('keydown',escape,true);
        window.removeEventListener('blur',cleanup);
        cancelAnimationFrame(raf);
        card.classList.remove('medsi-roster-drag-pending','medsi-roster-drag-source');
        pane.querySelectorAll('.medsi-room-drop-active').forEach(node=>node.classList.remove('medsi-room-drop-active'));
        pane.classList.remove('medsi-room-dragging');
        for(const heading of temporary){heading.classList.remove('medsi-room-empty-visible');setTimeout(()=>heading.remove(),180);}
        ghost?.remove();
        try{if(card.hasPointerCapture(id))card.releasePointerCapture(id)}catch(_){}
      }
      function cancel(e){if(e.pointerId===id)cleanup();}
      function escape(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cleanup();}}
      function up(e){
        if(e.pointerId!==id)return;
        if(!active){cleanup();return;}
        x=e.clientX;y=e.clientY;highlight();
        const dest=target;
        // A release after dragging must not open the picker or edit a name.
        e.preventDefault();e.stopPropagation();
        cleanup();
        if(dest!==null)void moveRoomByDrag(child,dest==='none'?null:dest,expected,card,pane);
      }
      pane._cancelRoomDrag=cleanup;
      document.addEventListener('pointermove',move,{capture:true,passive:false});
      document.addEventListener('pointerup',up,true);
      document.addEventListener('pointercancel',cancel,true);
      document.addEventListener('keydown',escape,true);
      window.addEventListener('blur',cleanup);
    };
  }
  async function moveRoomByDrag(child,value,expected,card,pane){
    if(pane._roomSaving||value===expected||value!==null&&!activeRosterRooms().includes(value))return;
    pane._roomSaving=true;card.classList.add('medsi-roster-room-saving');
    try{
      const result=await request('/lab/admin/roster/edit','POST',{kind:'room',childId:child.childId,roomNumber:value,expectedRoomNumber:expected},{silent:true});
      if(result.childId!==child.childId||result.roomNumber!==value)throw Error('Не удалось подтвердить номер палаты. Обновите список.');
      if(rosterRefreshPromise)await rosterRefreshPromise;
      if(rosterData?.children){
        rosterData={...rosterData,children:rosterData.children.map(row=>row.childId===child.childId?{...row,roomNumber:value}:row)};
        if(opened&&activeTab==='roster')renderRoster(rosterData);
      }
      await refreshRoster({force:true,renderEvenIfEditing:true});
      notifyOperation(value===null?'Палата сброшена.':'Перемещено в палату '+value+'.');
    }catch(error){
      notifyOperation(error.message||'Не удалось переместить карточку.');
      await refreshRoster({force:true,renderEvenIfEditing:true});
    }finally{
      pane._roomSaving=false;card.classList.remove('medsi-roster-room-saving');
    }
  }
  function openRoomPicker(child,trigger,pane){
    if(pane._roomSaving)return;
    const expected=rosterRoom(child.roomNumber)===null?null:String(child.roomNumber);
    const values=[null,...activeRosterRooms()];
    // Keep an existing legacy assignment selected until explicitly changed.
    if(expected!==null&&!values.includes(expected))values.splice(values.findIndex(value=>value!==null&&Number(value)>Number(expected)),0,expected);
    let selected=Math.max(0,values.indexOf(expected)),saving=false;
    const modal=document.createElement('dialog');
    modal.className='medsi-name-dialog medsi-roster-room-picker';
    modal.setAttribute('aria-labelledby','medsiRoomPickerTitle');
    const title=textNode('h3','','Палата');title.id='medsiRoomPickerTitle';
    const label=textNode('div','medsi-room-picker-child',[child.firstName,child.surname].filter(Boolean).join(' '));
    const frame=textNode('div','medsi-room-wheel-frame','');
    const wheel=textNode('div','medsi-room-wheel','');wheel.tabIndex=0;wheel.setAttribute('role','listbox');wheel.setAttribute('aria-label','Номер палаты');
    const options=values.map((value,i)=>{
      const option=textNode('button','medsi-room-wheel-option',value===null?'???':value);
      option.type='button';option.tabIndex=-1;option.id='medsi-room-entry-'+i;
      option.setAttribute('role','option');option.setAttribute('aria-label',value===null?'Не указана':value);
      option.onclick=()=>select(i);wheel.append(option);return option;
    });
    const error=textNode('div','medsi-room-picker-error','');error.setAttribute('role','status');
    const actions=textNode('div','medsi-roster-actions medsi-room-picker-actions','');
    const cancel=textNode('button','medsi-inline-cancel','Отмена'),save=textNode('button','medsi-inline-save','Готово');
    cancel.type=save.type='button';actions.append(cancel,save);
    frame.append(wheel);modal.append(title,label,frame,error,actions);pane.append(modal);
    const rowHeight=44;
    function updateSelection(index){
      selected=Math.max(0,Math.min(values.length-1,index));
      options.forEach((option,i)=>{option.dataset.selected=i===selected?'1':'0';option.setAttribute('aria-selected',i===selected?'true':'false');});
      wheel.setAttribute('aria-activedescendant',options[selected].id);
    }
    function select(index,smooth=false){updateSelection(index);wheel.scrollTo({top:selected*rowHeight,behavior:smooth?'smooth':'auto'});}
    wheel.addEventListener('scroll',()=>updateSelection(Math.round(wheel.scrollTop/rowHeight)),{passive:true});
    wheel.addEventListener('keydown',event=>{
      if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
      event.preventDefault();select(event.key==='Home'?0:event.key==='End'?values.length-1:selected+(event.key==='ArrowDown'?1:-1));
    });
    function close(){if(saving)return;modal.close();modal.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});}
    modal.addEventListener('cancel',event=>{event.preventDefault();close();});
    modal.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();event.preventDefault();close();}});
    modal.addEventListener('click',event=>{if(event.target===modal){const r=modal.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)close();}});
    cancel.onclick=close;
    save.onclick=async()=>{
      if(saving)return;
      const value=values[selected];
      if(value===expected){close();return;}
      saving=true;save.disabled=true;cancel.disabled=true;wheel.inert=true;error.textContent='';
      try{
        const result=await request('/lab/admin/roster/edit','POST',{kind:'room',childId:child.childId,roomNumber:value,expectedRoomNumber:expected},{silent:true});
        if(result.childId!==child.childId||result.roomNumber!==value)throw Error('Не удалось подтвердить номер палаты. Обновите список.');
        // Let any older polling response finish while this modal is still
        // open, so it cannot flash the previous room after a successful save.
        if(rosterRefreshPromise)await rosterRefreshPromise;
        // Reorder only after the backend confirms the write. No copied or
        // clinical fields are changed; a later refresh reconciles other edits.
        saving=false;close();
        if(rosterData?.children){
          rosterData={...rosterData,children:rosterData.children.map(row=>row.childId===child.childId?{...row,roomNumber:value}:row)};
          renderRoster(rosterData);
        }
        await refreshRoster({force:true,renderEvenIfEditing:true});
      }catch(err){
        saving=false;save.disabled=false;cancel.disabled=false;wheel.inert=false;
        error.textContent=err.message||'Не удалось сохранить палату.';
      }
    };
    modal.showModal();select(selected);wheel.focus({preventScroll:true});
  }
  function rosterReportTemplate(children,unlinked,needsReview,reportNames={}){
    const clean=value=>String(value||'').normalize('NFC').trim().replace(/\s+/gu,' ');
    const key=value=>clean(value).toLocaleLowerCase('ru').replace(/ё/g,'е');
    const rows=[],seen=new Set();
    function add(firstName,surname,registrationAt,roomNumber){
      const first=clean(firstName);
      if(!first||/^(?:без имени|реб[её]нок не указан|не указан|неизвестно|[-—])$/iu.test(first))return;
      const family=clean(surname).replace(/^[^\p{L}]+/u,'').replace(/\.$/u,'');
      const preferred=Object.prototype.hasOwnProperty.call(reportNames,key(first))?clean(reportNames[key(first)]):'';
      rows.push({first:preferred||first,surname:family,registrationAt,roomNumber});
    }
    for(const child of children){
      if(child.childId&&seen.has(child.childId))continue;
      if(child.childId)seen.add(child.childId);
      add(child.firstName,child.surname,child.registrationAt,child.roomNumber);
    }
    // Unverified rows have only the registered child label, conventionally
    // first name followed by surname/initial. Never inspect parent names.
    for(const profile of [...unlinked,...needsReview]){
      const label=clean(profile?.childName);
      if(!label||/^(?:без имени|реб[её]нок не указан|не указан|неизвестно|[-—])$/iu.test(label))continue;
      const [first,surname]=label.split(' ');
      add(first,surname,profile.registrationAt);
    }
    // Keep template order identical to the visible cards before numbering namesakes.
    rows.sort(rosterRoomFirst);
    const groups=new Map(),indices=new Map();
    for(const row of rows){
      const k=key(row.first);
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(row);
    }
    const upper=value=>value.replace(/^\p{L}/u,c=>c.toLocaleUpperCase('ru'));
    return rows.map(row=>{
      const k=key(row.first),group=groups.get(k);
      let label=upper(row.first);
      if(group.length>1){
        // Same shortest-distinctive-prefix rule as shortestCurrentSurnamePrefixes
        // in the report engine. Include visible unlinked rows in collisions.
        const own=key(row.surname),others=group.filter(other=>other!==row).map(other=>key(other.surname));
        let prefix='';
        for(let n=1;n<=own.length;n++)if(others.every(other=>!other.startsWith(own.slice(0,n)))){
          prefix=upper(row.surname.slice(0,n).toLocaleLowerCase('ru'))+(n===1?'.':'');
          break;
        }
        if(prefix)label+=' '+prefix;
        else{
          // Missing or genuinely indistinguishable surnames cannot be
          // resolved by guessing; retain a numbered fallback only here.
          const fallback=upper(row.surname.slice(0,1).toLocaleLowerCase('ru'));
          if(fallback)label+=' '+fallback+'.';
          const ik=k+'|'+key(fallback),index=(indices.get(ik)||0)+1;
          indices.set(ik,index);label+=' ('+index+')';
        }
      }
      return label+' -';
    }).join('\n\n');
  }
  function rosterRoom(value){
    return typeof value==='string'&&/^(?:50[1-9]|510)$/.test(value)?Number(value):null;
  }
  function activeRosterRooms(){return ['501','502','503','504','505','508','509','510'];}
  function rosterGroupRoom(value){
    const room=rosterRoom(value);return room===506||room===507?null:room;
  }
  function rosterRoomFirst(a,b){
    const time=value=>{const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:0};
    return (rosterGroupRoom(a.roomNumber)??Infinity)-(rosterGroupRoom(b.roomNumber)??Infinity)||time(b.registrationAt)-time(a.registrationAt);
  }
  function appendRosterCopy(pane,children,unlinked,needsReview,reportNames){
    const template=rosterReportTemplate(children,unlinked,needsReview,reportNames);
    const copy=textNode('button','medsi-roster-copy','');
    copy.type='button';copy.disabled=!template;
    copy.innerHTML=icon('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>');
    copy.append(textNode('span','','Скопировать для отчёта'));
    copy.onclick=async()=>{
      try{
        if(!template)return;
        await navigator.clipboard.writeText(template);
        notifyOperation('Список для отчёта скопирован.');
      }catch(_){notifyOperation('Не удалось скопировать. Проверьте разрешение браузера.');}
    };
    pane.append(copy);
  }
  async function refreshRoster({silent=true,force=false,renderEvenIfEditing=false}={}){
    // One in-flight read at a time. After a write, force a fresh read so an
    // older background response cannot restore a deleted or edited profile.
    if(rosterRefreshPromise){
      if(!force)return rosterRefreshPromise;
      await rosterRefreshPromise;
    }
    const run=(async()=>{
      try{
        const data=await request('/lab/admin/roster','GET',undefined,{silent});
        if(!opened)return false;
        rosterData=data;
        const pane=byId('medsiRosterPane');
        const editing=!!pane.querySelector('.medsi-roster-form, .medsi-roster-line-delete:disabled, .medsi-roster-room-picker[open], .medsi-roster-drag-pending, .medsi-roster-room-saving');
        if(activeTab==='roster' && (renderEvenIfEditing||!editing) &&
          (renderEvenIfEditing || rosterRenderedSignature!==JSON.stringify(data)))renderRoster(data);
        return true;
      }catch(error){
        // Background failures must leave the last good list on screen.
        if(opened&&!rosterData&&activeTab==='roster'){
          const pane=byId('medsiRosterPane');
          pane.replaceChildren(textNode('p','medsi-reports-empty','Не удалось загрузить список. Повторяем попытку в фоне.'));
        }
        if(opened&&!silent)notifyOperation(error.message||'Не удалось загрузить список детей и родителей.');
        return false;
      }
    })();
    rosterRefreshPromise=run;
    try{return await run;}
    finally{if(rosterRefreshPromise===run)rosterRefreshPromise=null;}
  }
  function startRosterPolling(){
    stopRosterPolling();
    if(staffRole==='doctor')return;
    void refreshRoster({silent:true});
    rosterPollTimer=setInterval(()=>{
      if(opened&&!document.hidden)void refreshRoster({silent:true});
    },ROSTER_REFRESH_MS);
  }
  function stopRosterPolling(){
    if(rosterPollTimer){clearInterval(rosterPollTimer);rosterPollTimer=null;}
  }
  function resumeRosterPolling(){
    if(staffRole!=='doctor'&&opened&&!document.hidden)void refreshRoster({silent:true});
  }
  document.addEventListener('visibilitychange',resumeRosterPolling);
  window.addEventListener('focus',resumeRosterPolling);
  window.addEventListener('pageshow',resumeRosterPolling);
  window.addEventListener('online',resumeRosterPolling);
  function nameToken(row,name,canonical){
    const token=textNode('span','medsi-name-token'+(canonical?' medsi-name-canonical':''),'');token.dataset.tone=String(Math.max(0,row.variants.indexOf(name)-1)%4);
    const button=textNode('button','medsi-name-word',name);button.type='button';
    button.onclick=()=>{
      if(pendingNameEdit&&!pendingNameEdit.commit(false))return;
      const input=document.createElement('input');input.value=name;input.maxLength=80;input.setAttribute('aria-label',canonical?'Каноничное имя':'Вариант имени');
      const tools=textNode('span','medsi-token-actions','');
      const accept=textNode('button','medsi-token-accept','✓');accept.type='button';accept.setAttribute('aria-label','Подтвердить имя');
      const remove=textNode('button','medsi-token-remove','');remove.type='button';remove.innerHTML=deleteIcon;remove.setAttribute('aria-label',canonical?'Удалить группу '+name:'Удалить вариант '+name);
      const commit=(repaint=true)=>{try{const value=validWord(input.value);if(canonical){row.variants=row.variants.filter(v=>key(v)!==key(row.preferredName));row.preferredName=value;}else row.variants=row.variants.map(v=>key(v)===key(name)?value:v);row.variants=[...new Set([row.preferredName,...row.variants])];pendingNameEdit=null;if(repaint)renderNames();else{name=value;button.textContent=value;token.replaceChildren(button);updateSaveState();}return true;}catch(error){notifyOperation(error.message);input.focus();return false;}};
      accept.onclick=commit;remove.onclick=()=>{if(canonical)namesDraft=namesDraft.filter(r=>r!==row);else row.variants=row.variants.filter(v=>key(v)!==key(name));pendingNameEdit=null;renderNames();};
      input.oninput=updateSaveState;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();commit();}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();pendingNameEdit=null;renderNames();}};
      tools.append(remove,accept);token.replaceChildren(input,tools);pendingNameEdit={input,original:name,commit};input.focus();input.select();
    };token.append(button);return token;
  }
  function addNamesDialog(existing){
    if(pendingNameEdit&&!pendingNameEdit.commit(false))return;
    const modal=document.createElement('dialog');modal.className='medsi-name-dialog';
    const form=document.createElement('form');modal.append(textNode('h3','',existing?'Добавить варианты':'Добавить имя'));
    const fields=textNode('div','medsi-name-dialog-fields',''),left=textNode('label','','Каноничное имя'),right=textNode('label','','Варианты');
    const canonical=document.createElement('input');canonical.required=true;canonical.placeholder='Например, Михаил';canonical.value=existing?.preferredName||'';canonical.readOnly=!!existing;
    const variants=document.createElement('textarea');variants.placeholder='Миша, Мишенька';variants.rows=3;left.append(canonical);right.append(variants);fields.append(left,right);
    const actions=textNode('div','medsi-dialog-actions',''),cancel=textNode('button','medsi-inline-cancel','Отмена'),save=textNode('button','medsi-inline-save','Добавить');cancel.type='button';cancel.onclick=()=>{modal.close();modal.remove();};save.type='submit';actions.append(cancel,save);
    const error=textNode('p','medsi-reports-feedback','');form.append(fields,error,actions);modal.append(form);document.body.append(modal);modal.showModal();(existing?variants:canonical).focus();
    modal.addEventListener('close',()=>modal.remove(),{once:true});
    form.onsubmit=e=>{e.preventDefault();try{
      const preferred=validWord(canonical.value),values=variants.value.split(/[,;\n]/).map(v=>v.trim()).filter(Boolean).map(validWord);
      const row=existing||namesDraft.find(r=>key(r.preferredName)===key(preferred));
      if(row)row.variants=[...new Set([row.preferredName,...row.variants,...values])];else namesDraft.push({baseKey:'',preferredName:preferred,variants:[preferred,...values]});
      modal.close();renderNames();
    }catch(e){error.textContent=e.message;}};
  }
  function renderNames(){
    const pane=byId('medsiNamesPane');pane.replaceChildren();
    const toolbar=textNode('div','medsi-names-toolbar',''),labels=textNode('div','medsi-name-columns','');labels.append(textNode('span','','Каноничное имя'),textNode('span','','Варианты'));
    const add=textNode('button','medsi-name-plus medsi-name-plus-main','+');add.type='button';add.setAttribute('aria-label','Добавить имя');add.onclick=()=>addNamesDialog();toolbar.append(labels,add);pane.append(toolbar);
    for(const row of [...namesDraft].sort((a,b)=>a.preferredName.localeCompare(b.preferredName,'ru'))){
      const line=textNode('div','medsi-name-row',''),canonical=textNode('div','medsi-name-left',''),variants=textNode('div','medsi-name-right','');canonical.append(nameToken(row,row.preferredName,true));
      for(const word of row.variants.filter(v=>key(v)!==key(row.preferredName)))variants.append(nameToken(row,word,false));
      const plus=textNode('button','medsi-name-plus','+');plus.type='button';plus.setAttribute('aria-label','Добавить варианты к имени '+row.preferredName);plus.onclick=()=>addNamesDialog(row);variants.append(plus);line.append(canonical,variants);pane.append(line);
    }
    const footer=textNode('div','medsi-names-footer',''),save=textNode('button','medsi-inline-save','Сохранить');save.id='medsiNamesSave';save.type='button';save.onclick=saveNames;footer.append(save);pane.append(footer);updateSaveState();
  }
  async function refreshNames(){
    if(namesLoaded){renderNames();return;}
    try{const data=await request('/lab/admin/name-variants');namesDraft=data.items.map(r=>({baseKey:r.baseKey,preferredName:r.preferredName,variants:[...r.variants]}));namesRevision=data.revision;namesLoaded=true;namesOriginal=namesSignature();renderNames();}
    catch(_){notifyOperation('Не удалось загрузить варианты имён. Повторите обновление.');}
  }
  async function saveNames(){
    if(pendingNameEdit&&!pendingNameEdit.commit())return false;
    if(!namesDirty())return true;
    namesSaving=true;updateSaveState();
    try{await request('/lab/admin/name-variants','PUT',{revision:namesRevision,items:namesDraft.map(r=>({previousBaseKey:r.baseKey,preferredName:r.preferredName,variants:r.variants}))});namesLoaded=false;await refreshNames();notifyOperation('Изменения сохранены.');return true;}
    catch(error){notifyOperation(error.message||'Не удалось сохранить. Изменения остаются на экране.');return false;}
    finally{namesSaving=false;updateSaveState();}
  }
  window.addEventListener('beforeunload',event=>{if(namesDirty()){event.preventDefault();event.returnValue='';}});

  async function refreshLibrary({silent=Boolean(reportData || (activeTab==='roster' && rosterData))}={}) {
    if (!opened) return;
    if (refreshController) refreshController.abort();
    const controller = new AbortController();
    refreshController = controller;
    const timeout=setTimeout(()=>controller.abort(),20000);
    if(!silent)beginOperation();
    try {
      if (!window.MedsiEducatorSession) throw new Error('Сессия воспитателя недоступна.');
      const session = await MedsiEducatorSession.get();
      if (!session || !session.token) throw new Error('Требуется вход воспитателя.');
      const response = await fetch('/lab/admin/reports/dashboard', {
        headers: { 'X-Medsi-Chat-Session': session.token },
        cache: 'no-store', signal: controller.signal
      });
      const raw = await response.text();
      let data = null;
      if (raw.trim()) {
        try { data = JSON.parse(raw); } catch (_) { /* Unexpected response format. */ }
      }
      if (!response.ok || !data || data.ok !== true) {
        const detail = data && typeof data.message === 'string' ? data.message : '';
        const status = 'HTTP ' + response.status;
        const cause = !raw.trim() ? 'Пустой ответ сервера' :
          !data ? 'Ответ сервера не в формате JSON' :
          'Сервер отклонил запрос';
        throw new Error(detail || (cause + ' (' + status + ').'));
      }
      if (!opened || refreshController !== controller) return;
      reportData = data;
      renderRaw(data);
      renderChildren(data);
    } catch (error) {
      if (controller.signal.aborted && (!opened || refreshController !== controller)) return;
      if (!opened) return;
      console.warn('MEDSI_REPORT_DASHBOARD_LOAD_FAILED', {message:String(error?.message||'Unknown'),endpoint:'/lab/admin/reports/dashboard'});
      notifyOperation('Не удалось загрузить отчёты. Попробуйте обновить раздел.');
    } finally {
      clearTimeout(timeout);
      if(!silent)endOperation();
      if (refreshController === controller) refreshController = null;
    }
  }

  function openLibrary(kind) {
    if(!permissions.can(staffRole,'archive'))return;
    returnToSettings=!dialog.classList.contains('hidden');
    byId('tutorSettingsClose').click();
    opened = true;
    document.body.classList.add('medsi-report-library-open');
    library.classList.remove('hidden');
    startRosterPolling();
    if(['morning','evening','psychology'].includes(kind))activeTab='raw';
    showTab(activeTab);
    refreshLibrary().then(()=>{
      if(['morning','evening','psychology'].includes(kind))library.querySelector('.medsi-raw-'+kind)?.scrollIntoView({block:'start'});
    });
  }
  async function closeLibrary() {
    if(!await leaveNames())return;
    byId('medsiRosterPane')._cancelRoomDrag?.();
    opened = false;
    document.body.classList.remove('medsi-report-library-open');
    library.classList.add('hidden');
    if (refreshController) { refreshController.abort(); refreshController = null; }
    stopRosterPolling();
    if(returnToSettings){byId('tutorSettingsOpen').click();byId('medsiOpenReportLibrary').focus({preventScroll:true});}
    else byId('tutorSettingsOpen').focus({preventScroll:true});
  }
  window.MedsiReportLibrary=Object.freeze({open:openLibrary});
  byId('medsiOpenReportLibrary').addEventListener('click', openLibrary);
  byId('medsiReportsBack').addEventListener('click', closeLibrary);
  byId('medsiReportsRefresh').addEventListener('click', async()=>{if(!await leaveNames())return;namesLoaded=false;if(activeTab==='names')await refreshNames();if(activeTab==='roster')await refreshRoster({force:true,renderEvenIfEditing:true,silent:false});await refreshLibrary({silent:false});});
  library.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeLibrary(); }
  });
})();
