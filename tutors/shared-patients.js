(() => {
  'use strict';
  const markup="<section id=\"screenPatients\" class=\"medsi-tutor-reports hidden\" aria-labelledby=\"patientTitle\" tabindex=\"-1\">\n    <div class=\"medsi-reports-shell patient-shell\">\n      <header class=\"medsi-reports-header patient-header\">\n        <button id=\"patientBack\" class=\"medsi-reports-back\" type=\"button\" data-home aria-label=\"В меню\">←</button>\n        <h2 id=\"patientTitle\">Список пациентов</h2>\n        <div class=\"patient-header-actions\">\n          <button id=\"refreshPatients\" class=\"medsi-reports-refresh\" type=\"button\" aria-label=\"Обновить список\">↻</button>\n          <div id=\"patientChartControl\" class=\"patient-chart-control\" hidden>\n            <button id=\"patientChartPalette\" class=\"medsi-reports-refresh patient-chart-palette\" type=\"button\" aria-label=\"Стиль графика\" aria-expanded=\"false\" aria-controls=\"patientChartPicker\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 1.1-3.7 1.5 1.5 0 0 1 .8-2.8H17a4 4 0 0 0 4-4C21 6 17 3 12 3Z\"/><circle cx=\"7.9\" cy=\"10\" r=\".8\"/><circle cx=\"10.8\" cy=\"6.8\" r=\".8\"/><circle cx=\"15\" cy=\"7.2\" r=\".8\"/><circle cx=\"17.7\" cy=\"10.3\" r=\".8\"/></svg></button>\n            <div id=\"patientChartPicker\" class=\"patient-chart-picker\" role=\"group\" aria-label=\"Стиль графика\" hidden>\n              <button id=\"patientChartLine\" type=\"button\" aria-label=\"Точная линия\" aria-pressed=\"true\" title=\"Точная линия\"><svg viewBox=\"0 0 54 36\" aria-hidden=\"true\"><path d=\"M5 28 17 19 29 24 40 11 49 6\" class=\"mini-chart-line\"/><g class=\"mini-chart-dot\"><circle cx=\"5\" cy=\"28\" r=\"2.5\"/><circle cx=\"17\" cy=\"19\" r=\"2.5\"/><circle cx=\"29\" cy=\"24\" r=\"2.5\"/><circle cx=\"40\" cy=\"11\" r=\"2.5\"/><circle cx=\"49\" cy=\"6\" r=\"2.5\"/></g></svg></button>\n              <button id=\"patientChartArea\" type=\"button\" aria-label=\"Мягкая волна\" aria-pressed=\"false\" title=\"Мягкая волна\"><svg viewBox=\"0 0 54 36\" aria-hidden=\"true\"><path d=\"M5 28Q11 28 17 19T29 24Q35 24 40 11T49 6V32H5Z\" class=\"mini-chart-fill\"/><path d=\"M5 28Q11 28 17 19T29 24Q35 24 40 11T49 6\" class=\"mini-chart-line\"/></svg></button>\n              <button id=\"patientChartBars\" type=\"button\" aria-label=\"Столбики\" aria-pressed=\"false\" title=\"Столбики\"><svg viewBox=\"0 0 54 36\" aria-hidden=\"true\"><g class=\"mini-chart-bars\"><rect x=\"5\" y=\"23\" width=\"7\" height=\"9\" rx=\"2\"/><rect x=\"15\" y=\"15\" width=\"7\" height=\"17\" rx=\"2\"/><rect x=\"25\" y=\"19\" width=\"7\" height=\"13\" rx=\"2\"/><rect x=\"35\" y=\"10\" width=\"7\" height=\"22\" rx=\"2\"/><rect x=\"45\" y=\"4\" width=\"7\" height=\"28\" rx=\"2\"/></g></svg></button>\n            </div>\n          </div>\n        </div>\n      </header>\n      <div class=\"patient-list-meta\">\n        <p id=\"patientCount\" role=\"status\"></p>\n        <button id=\"patientHiddenToggle\" class=\"patient-visibility hidden\" type=\"button\"></button>\n      </div>\n      <div class=\"patient-search\">\n        <svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"m16 16 4 4\"/></svg>\n        <input id=\"patientSearch\" type=\"search\" placeholder=\"Поиск пациента\" aria-label=\"Поиск пациентов\">\n      </div>\n      <p id=\"patientError\" class=\"medsi-reports-feedback hidden\" role=\"alert\"></p>\n      <nav id=\"patientQuickTabs\" class=\"patient-quick-tabs hidden\" aria-label=\"Быстрые списки\"></nav>\n      <button id=\"patientQuickBack\" class=\"patient-quick-back hidden\" type=\"button\" aria-label=\"Назад к списку пациентов\" aria-controls=\"patientList\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M19 12H5m7-7-7 7 7 7\"/></svg><span>Назад</span></button>\n      <ul id=\"patientList\" class=\"medsi-reports-content\" aria-label=\"Пациенты\"></ul>\n    </div>\n  </section>";
  function childNameParts(value){
    const full=String(value||'').trim().replace(/\s+/gu,' ');
    const words=full.split(' ');
    const last=words.at(-1)||'';
    const patronymic=words.length>=3&&/(?:ович|евич|ич|овна|евна|ична|инична|оглы|кызы|уулу|кызы)$/iu.test(last)?words.pop():'';
    return {full,short:words.join(' '),patronymic};
  }
  function displayChildName(value,role){
    const parts=childNameParts(value);
    return ['educator','administrator'].includes(role)?parts.short:parts.full;
  }
  function mount({request,canEdit=false,canDiagnose=false,confirmEeg=false,staffRole='doctor',onBack,onSnapshot,onCapabilities}){
    if(!document.getElementById('screenPatients')){
      const fragment=document.createElement('template');fragment.innerHTML=markup;
      document.body.append(fragment.content);
    }
    const id=name=>document.getElementById(name);
    const node=(tag,className,text)=>{const el=document.createElement(tag);if(className)el.className=className;if(text)el.textContent=text;return el;};
    const setStatus=(name,message)=>{id(name).textContent=message;id(name).classList.toggle('hidden',!message);};
  const normalize=value=>String(value||'').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
  const phoneText=phone=>phone.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/,'+7 ($1) $2-$3-$4');
  const phoneLink=phone=>{
    const link=node('a','',phoneText(phone));
    link.href='tel:'+phone;
    return link;
  };
  const dateText=date=>date ? date.split('-').reverse().join('.') : '—';
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const days=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
  const plural=new Intl.PluralRules('ru');
  const countDays=count=>count+' '+({one:'день',few:'дня',many:'дней'}[plural.select(count)]||'дня');

  let patients=[],listing=null,renderedDay='',showHidden=false,loaded=false;
  const openPsychology=new Set();
  let quickTopic=null,historyMode='live',historyState=null,historyPeriod=30;
  const chartOptions={line:'patientChartLine',area:'patientChartArea',bars:'patientChartBars'},chartPreference='medsi.finance.chartStyle.v1';
  let chartStyle='line',financeSeries='final',financeSeriesChosen=false;
  const financeSeriesPreference='medsi.finance.series.v1';
  try{const saved=window.localStorage?.getItem(financeSeriesPreference);if(['plan','final'].includes(saved)){financeSeries=saved;financeSeriesChosen=true;}}catch(_){/* preference only */}
  try{const saved=window.localStorage?.getItem(chartPreference);if(Object.hasOwn(chartOptions,saved))chartStyle=saved;}catch(_){/* preference only */}
  function closeChartPicker(){id('patientChartPicker').hidden=true;id('patientChartPalette').setAttribute('aria-expanded','false');}
  function syncChartPicker(){
    id('patientChartControl').hidden=historyMode!=='finance';
    if(historyMode!=='finance')closeChartPicker();
    for(const [style,name] of Object.entries(chartOptions))id(name).setAttribute('aria-pressed',String(style===chartStyle));
  }
  function chooseChartStyle(style){
    if(!Object.hasOwn(chartOptions,style)||historyMode!=='finance')return;
    chartStyle=style;try{if(!window.MedsiStaffPreview)window.localStorage?.setItem(chartPreference,style);}catch(_){/* preference only */}
    closeChartPicker();syncChartPicker();renderPatients();id('patientChartPalette').focus?.({preventScroll:true});
  }
  const eegPending=new Set();
  const walkPending=new Set();
  let eegRevision=0;
  const parentLabel=parent=>[parent.parentName,parent.relationship].filter(Boolean).join(' · ')||'Родитель';

  function patientDate(label,value){
    const field=node('div','patient-date');
    field.append(node('span','patient-field-label',label));
    const date=node(value?'time':'span','patient-date-value',dateText(value));
    if(value)date.dateTime=value;
    else date.setAttribute('aria-label',label+': дата не указана');
    field.append(date);
    return field;
  }

  function deadlineTone(remaining){
    if(remaining===null)return 'unknown';
    if(remaining<0)return 'past';
    if(remaining===0)return 'today';
    if(remaining<=3)return 'soon';
    if(remaining<=7)return 'week';
    return 'later';
  }

  function remainingDays(patient,day){
    const remaining=patient.discharge?days(patient.discharge,day):NaN;
    return Number.isFinite(remaining)?remaining:null;
  }

  function patientDeadline(patient,day,scale){
    const footer=node('div','patient-deadline');
    const remaining=remainingDays(patient,day);
    const left=Math.max(0,remaining);
    const label=remaining===null?'Дата выписки не указана':remaining===0?'Выписка сегодня':
      (plural.select(left)==='one'?'Остался ':'Осталось ')+countDays(left);
    footer.dataset.tone=deadlineTone(remaining);
    const status=node('span','patient-deadline-label');
    status.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v4m9-4v4M3 10h11m-5 11H6a3 3 0 0 1-3-3V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3"/><circle cx="16.5" cy="16.5" r="4.5"/><path d="M16.5 14v2.5l1.5 1"/></svg>';
    status.append(document.createTextNode(label));
    footer.append(status);
    if(remaining!==null){
      const bar=node('meter');
      bar.max=scale;
      bar.value=left;
      bar.setAttribute('aria-label','Дни до выписки');
      bar.setAttribute('aria-valuetext',countDays(left));
      footer.append(bar);
    }
    return footer;
  }

  const dischargeSources={
    doctor:'Дата установлена врачом',
    disk:'Взято с Яндекс Диска',
    'disk-preliminary':'Взято с Яндекс Диска',
    'disk-candidate':'Дата из плана требует сверки поступления',
    google:'Взято из Google Таблицы'
  };

  const openIssues=new Set();
  const issueMessages={
    noFolder:'Бот не нашёл папку ребёнка на Яндекс Диске. Проверьте её название или создайте папку.',
    noPlan:'В папке ребёнка не найден файл плана лечения. Возможно, врачи ещё не составили план?',
    unsupportedFile:'Найден файл плана в неподдерживаемом формате. Для записи даты нужен план Excel (.xlsx).',
    invalidPlan:'Файл плана найден, но бот не смог прочитать его структуру. Проверьте оформление документа.',
    reversedDischarge:'В плане дата выписки раньше даты поступления. Возможно, при заполнении перепутали месяц.',
    otherEpisode:'Найдены планы другой госпитализации. План текущего поступления пока не найден.',
    admissionMismatch:'Дата поступления в плане отличается от даты в реестре. Проверьте обе даты.',
    currentFolderAdmissionMismatch:'План в папке текущего месяца найден, но дата поступления внутри документа отличается от реестра. Проверьте дату в самом плане.',
    ambiguousPlanSheet:'В Excel найдено несколько подходящих листов. Нельзя однозначно определить, какой из них является планом.',
    ambiguousPlanFields:'В плане несколько подходящих полей даты или ФИО. Бот не может безопасно выбрать нужное.',
    missingPlanFields:'План найден, но в нём не удалось найти подписанное поле даты или ФИО пациента.',
    formulaPlanDate:'Дата в плане рассчитывается формулой Excel. Бот не заменяет формулы.',
    dischargePlaceholder:'В плане пока не указано число выписки. Назначения читаются, дата выписки требует уточнения.',
    unsupportedDateFormat:'Дата в плане записана в формате, который не удалось однозначно прочитать.',
    nativeDateWithTime:'В поле Excel указаны дата и время поступления. Бот не преобразует это поле в диапазон, чтобы не потерять время.',
    ambiguousFolder:'Найдено слишком много похожих папок. Уточните названия папок ребёнка.',
    ambiguousIdentity:'Имя в плане подходит нескольким пациентам. Уточните ФИО в документе.',
    periodRepairPending:'Опечатка в дате подтверждена. Бот проверяет файл перед исправлением.',
    periodNeedsReview:'В плане возможна опечатка в дате. Сверьте период госпитализации перед исправлением.',
    sampleDischargeMissing:'ФИО и дата поступления совпали, но в образце нет даты выписки. Найдите рабочий план с датой выписки.',
    sampleUnreadable:'Не удалось прочитать ФИО и даты в файле с пометкой «образец». Откройте XLSX и проверьте, заполнены ли поля.',
    sampleIdentityUnverified:'В файле с пометкой «образец» ФИО не подтвердилось. Сверьте ФИО внутри XLSX или найдите рабочий план.',
    samplePeriodDiffers:'В файле с пометкой «образец» период отличается от реестра. Проверьте, относится ли файл к текущему поступлению.',
    templatePlan:'Найден файл с пометкой «образец» или «шаблон». Проверьте, где хранится рабочий план.',
    unmatchedCandidate:'У найденных файлов принадлежность ребёнку не подтвердилась. Проверьте папку текущего поступления.',
    givenNameDiffers:'Дата поступления и фамилия совпали, имя отличается. Сверьте полное ФИО в плане и реестре. Возможно, указана краткая форма имени.',
    surnameLooksSimilar:'Имя и дата поступления совпали, в фамилии разница в одну букву. Проверьте написание фамилии в плане и реестре.',
    patronymicDiffers:'Имя, фамилия и дата поступления совпали, отчество отличается. Сверьте отчество, чтобы исключить тёзку.',
    patientMismatch:'Имя в найденном плане не совпадает с ребёнком из реестра.',
    nameUnrecognized:'Бот не смог распознать имя ребёнка из реестра.',
    missingAdmission:'В реестре не указана дата поступления.',
    registryDiffers:'План и реестр содержат разные даты выписки. В карточке показана дата из плана. Сверьте её с последним решением врача.',
    planConflict:'Актуальные планы содержат разные даты выписки. Проверьте, какой план верен.',
    dateChanged:'Дата выписки в плане была изменена после сохранения в боте. Проверьте актуальную дату и при необходимости сохраните её заново.',
    targetSetChanged:'Набор актуальных планов изменился после сохранения даты. Проверьте документы и при необходимости сохраните дату заново.',
    episodeChanged:'Изменилась информация о госпитализации. Проверьте актуальное поступление.',
    identityChanged:'Имя или дата поступления в документе изменились. Бот остановил запись для безопасности.',
    unsafePath:'Файл находится вне разрешённой папки планов.',
    unsupportedLayout:'План найден, но его оформление не позволяет безопасно изменить дату. Проверьте поле даты выписки.',
    diskDenied:'Яндекс Диск не разрешил прочитать документы. Проверьте доступ приложения.',
    uploadDenied:'Яндекс Диск не разрешил записать файл. Проверьте права на изменение документов.',
    diskNetwork:'Не удалось связаться с Яндекс Диском. Возможен временный сбой сети или сервиса.',
    diskRateLimited:'Яндекс Диск временно ограничил число запросов. Бот повторит проверку.',
    diskResourceMissing:'Файл или папка исчезли во время проверки. Возможно, их переместили.',
    fileTooLarge:'Файл плана слишком большой для безопасной обработки.',
    scanLimit:'Слишком много документов для одной проверки. Проверьте структуру папок.',
    nestedFolderLimit:'Не удалось проверить все вложенные папки: структура слишком глубокая или большая.',
    folderLimit:'В папке слишком много файлов плана для безопасной проверки.',
    missingHash:'Яндекс Диск не предоставил данные для проверки целостности файла.',
    fileRead:'Не удалось прочитать файл плана.',folderRead:'Не удалось прочитать папку ребёнка.',
    diskReadFailed:'Не удалось завершить чтение Яндекс Диска. Повторите проверку.',
    fileChanged:'Документ изменился во время проверки. Бот проверит его снова.',
    registryChanged:'Реестр пациентов или варианты имён изменились во время проверки. Бот повторит её.',
    uploadFailed:'Не удалось загрузить изменённый план на Яндекс Диск.',
    verificationMismatch:'Не удалось подтвердить, что дата в сохранённом файле совпадает с датой в боте.',
    backupFailed:'Не удалось подготовить безопасную запись документа. План оставлен без изменений.',
    writeDisabled:'Запись дат на Яндекс Диск отключена в настройках бота.',
    diskTokenMissing:'Не настроен ключ доступа к Яндекс Диску.',diskRootMissing:'Не настроена папка с планами на Яндекс Диске.',registryMissing:'Не настроено подключение к реестру поступлений.',writeNotApproved:'В настройках сервера не подтверждено разрешение на изменение планов.',writeStorageUnavailable:'Недоступно хранилище для безопасного обновления файлов.',writePolicyBlocked:'Настройки безопасной записи не позволяют изменять документы. Проверьте конфигурацию сервера.',
    backfillDisabled:'Автоматический перенос ранее сохранённых дат отключён в настройках.',
    writeScopeChanged:'Настройки подключения к Диску изменились. Для безопасности дату нужно подтвердить заново.',
    conflictUnknown:'Предыдущая запись остановлена из-за конфликта. Повторите проверку, чтобы уточнить причину.',
    scanRunning:'Идёт новая проверка документов. Результат появится после завершения проверки.',
    scanNotStarted:'Сервер ещё не завершил первую проверку планов. Повторите синхронизацию, чтобы запустить проверку.',
    scanRosterChanged:'Список пациентов изменился после проверки Диска. Нужна новая проверка актуального списка.',
    scanPatientMissing:'В последней завершённой проверке нет результата для этого пациента. Запустите повторную проверку.',
    scanExpired:'Последняя проверка устарела. Нужен свежий результат с Диска.',
    writeQueued:'Актуальный план найден. Дата поставлена в очередь записи.',
    writeRebased:'План изменился после предыдущей проверки. Бот обновил сведения о файле и повторит запись.',
    writePending:'Дата сохранена в очереди записи. Бот проверит файл и перенесёт дату.',
    writeNeedsReview:'Задание сохранено, но актуальные файлы ещё не привязаны к нему. Бот повторит проверку.',
    writeBusy:'Дата сейчас обрабатывается другой операцией. Бот повторит запись после её завершения.',
    writePlanNotReady:'Проверка плана завершена, но полный набор файлов для безопасной записи ещё не подтверждён.',
    writeNotQueued:'План найден, но для сохранённой даты ещё не создано задание записи.',
    backfillStatusBlocked:'У ранее сохранённой даты остался старый статус обработки. Нужна проверка очереди.',
    checking:'Нет свежего результата проверки. Запустите повторную синхронизацию.'
  };
  function patientSource(source,issue,patient,panel){
    const info=node('details','patient-source');
    const toggle=node('summary','patient-icon patient-source-toggle');
    toggle.setAttribute('aria-label','Источник данных пациента');
    toggle.title='Источник данных пациента';
    toggle.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v6m0-10h.01"/></svg>';
    if(issue){
      const automatic=patient.dischargeSource==='doctor'&&['writeQueued','writeRebased','writePending','writeBusy','fileChanged','registryChanged','scanRunning'].includes(issue.reason);
      if(!automatic)toggle.classList.add('patient-sync-warning');
      toggle.setAttribute('aria-label','Источник даты и состояние синхронизации');
      toggle.title='Проверить синхронизацию';
      info.open=openIssues.has(patient.id);panel.classList.toggle('hidden',!info.open);
      const status=node('p','patient-sync-reason',(issue.checking?'Бот проверяет документы… ':'')+(issueMessages[issue.reason]||'Причина пока не подтверждена. Повторите проверку.'));
      const title=node('strong','',automatic?'Дата сохранена, идёт обновление Диска':issue.reason==='registryDiffers'?'Даты выписки различаются':'Синхронизация с Яндекс Диском не завершена');
      const copy=node('div','patient-sync-copy');copy.append(title,status);
      if(issue.targetCount>0){const evidence=['Найдено актуальных планов: '+issue.targetCount];if(issue.planAdmission)evidence.push('Поступление в плане: '+dateText(issue.planAdmission));if(issue.planDates?.length)evidence.push('Выписка в плане: '+issue.planDates.map(dateText).join(', '));if(patient.discharge)evidence.push('В боте: '+dateText(patient.discharge));copy.append(node('p','patient-sync-reason',evidence.join('. ')+'.'));}
      if(issue.registryDischarge)copy.append(node('p','patient-sync-reason','В реестре: '+dateText(issue.registryDischarge)+'. В плане: '+dateText(patient.discharge)+'.'));
      if(issue.foundAdmission&&issue.registryAdmission)copy.append(node('p','patient-sync-reason','В реестре: '+dateText(issue.registryAdmission)+'. В плане: '+dateText(issue.foundAdmission)+'.'));
      if(issue.confirmedDate&&issue.originalDate)copy.append(node('p','patient-sync-reason','В плане: '+dateText(issue.originalDate)+'. В боте уже сохранено: '+dateText(issue.confirmedDate)+'. Повторное подтверждение не требуется.'));
      if(issue.suggestion){
        const suggestion=node('div','patient-sync-suggestion');
        suggestion.append(node('span','','В плане: '+dateText(issue.suggestion.original)+'. Возможно, имелось в виду '+dateText(issue.suggestion.date)+'?'));
        const accept=node('button','patient-icon patient-sync-accept');accept.type='button';accept.title='Подтвердить дату '+dateText(issue.suggestion.date);accept.setAttribute('aria-label',accept.title);
        accept.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
        accept.disabled=!issue.canConfirm||issue.checking;
        accept.onclick=async()=>{accept.disabled=true;retry.disabled=true;try{await request('/discharge-suggestion',{body:{patientId:patient.id,date:issue.suggestion.date,revision:patient.revision}});await loadPatients(true);}catch(error){status.textContent=error.message;accept.disabled=false;retry.disabled=!issue.retryable;}};
        suggestion.append(accept);copy.append(suggestion);
      }
      if(issue.checkedAt){const time=new Date(issue.checkedAt);if(Number.isFinite(+time))copy.append(node('small','','Проверено: '+time.toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})));}
      panel.append(copy);
      const retry=node('button','patient-icon patient-sync-retry');retry.type='button';retry.title='Повторить синхронизацию';retry.setAttribute('aria-label',retry.title);
      retry.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>';
      retry.disabled=!issue.retryable||issue.checking;
      retry.onclick=async()=>{retry.disabled=true;status.textContent='Бот проверяет документы…';try{await request('/discharge-retry',{body:{patientId:patient.id}});await loadPatients(true);}catch(error){status.textContent=error.message;retry.disabled=false;}};
      panel.append(retry);
      info.ontoggle=()=>{if(info.open)openIssues.add(patient.id);else openIssues.delete(patient.id);panel.classList.toggle('hidden',!info.open);};
    }
    info.append(toggle,node('p','patient-source-note',source));
    info.onkeydown=event=>{
      if(event.key==='Escape'&&info.open){info.open=false;toggle.focus();}
    };
    return info;
  }

  function psychologyStrip(patient,mode='expanded'){
    const groups=(Array.isArray(patient.psychologySessions)?patient.psychologySessions:[]).filter(g=>g&&typeof g.psychologist==='string'&&g.psychologist.trim()&&Array.isArray(g.items)&&g.items.length);
    if(!groups.length)return null;
    const collapsed=mode==='collapsed';
    const block=node(collapsed?'details':'div','patient-psychology'+(mode==='quick'?' patient-psychology-quick':''));
    const content=node('div','patient-psychology-overview');
    if(collapsed){
      const summary=node('summary','patient-psychology-summary');
      summary.append(node('span','patient-psychology-caption','Занятия и консультации'),node('span','patient-psychology-chevron'));
      block.append(summary);content.className+=' patient-psychology-details';
    }
    function serviceCounts(item){
      const count=value=>Number.isInteger(value)&&value>=0?value:null;
      // A disputed denominator cannot imply a completed plan. Keep the
      // actual known completion, and never manufacture a progress total.
      return {done:count(item.done),planned:item.needsReview?null:count(item.planned)};
    }
    function serviceProgress(item){
      const {done,planned}=serviceCounts(item);
      const valid=done!==null&&planned!==null&&planned>0;
      const state=valid?(done>=planned?'yes':'no'):'unknown';
      const box=node('div','patient-service-meter patient-meter-'+state);
      const head=node('div','patient-meter-head');
      const value=node('span','patient-meter-value patient-service-count');
      const part=n=>node('span',n===null?'patient-meter-unknown-number':'',n===null?'?':String(n));
      if(done!==null&&planned!==null)value.textContent=done+'/'+planned;
      else value.append(part(done),node('span','','/'),part(planned));
      value.ariaLabel='Выполнено: '+(done??'неизвестно')+'; план: '+(planned??'не указан или не подтверждён');
      head.append(node('span','patient-meter-label',item.label),value);
      const track=node('div','patient-meter-track');
      const fill=node('span','patient-meter-fill');
      fill.style.width=(valid?Math.min(100,100*done/planned):0)+'%';
      track.append(fill);box.append(head,track);
      return box;
    }
    for(const group of groups){
      const compact=node('div','patient-psychology-group');
      compact.append(node('span','patient-psychology-provider',group.psychologist));
      const chips=node('div','patient-psychology-chips');
      for(const item of group.items){
        const chip=serviceProgress(item);
        const {done,planned}=serviceCounts(item);
        chip.title=group.psychologist+' · '+item.label+' · Выполнено: '+(done??'неизвестно')+' · План: '+(planned??(item.needsReview?'не подтверждён':'не указан'))+(planned!==null&&done!==null&&item.remaining!=null?' · Осталось: '+item.remaining:'');
        chips.append(chip);
      }
      compact.append(chips);content.append(compact);
    }
    block.append(content);
    if(collapsed){
      block.open=openPsychology.has(patient.id);
      block.ontoggle=()=>{if(block.isConnected===false)return;if(block.open)openPsychology.add(patient.id);else openPsychology.delete(patient.id);};
    }
    return block;
  }
  const neuroServices=[
    {key:'eeg',label:'ЭЭГ',confirm:'ЭЭГ было выполнено'},
    {key:'neuro',label:'Осмотр',confirm:'осмотр невролога был выполнен'}
  ];
  const completionConfirmed=new Set(),neuroPending=new Set();
  function eegCheck(patient,service=neuroServices[0]){
    const {key,label}=service,plannedKey=key+'Planned',completedKey=key+'Completed';
    if(!patient[key+'Editable']||patient[plannedKey]!==true)return null;
    const completed=patient[completedKey],pendingSet=key==='eeg'?eegPending:neuroPending;
    const pending=pendingSet.has(patient.id);
    const check=node('button','patient-eeg-check'+(completed===true?' patient-eeg-checked':'')+(pending?' patient-eeg-saving':''),pending?'':completed===true?'✓':'');
    check.type='button';check.setAttribute('aria-label',(completed===true?'Снять отметку: ':'Отметить выполненным: ')+label);
    check.setAttribute('aria-pressed',String(completed===true));
    check.disabled=pending;check.setAttribute('aria-busy',String(pending));
    check.onclick=async()=>{
      if(pendingSet.has(patient.id))return;
      const next=completed!==true;
      if(next&&confirmEeg&&!completionConfirmed.has(key)){
        if(!window.confirm('Вы точно уверены, что '+service.confirm+'?'))return;
        completionConfirmed.add(key);
      }
      if(!next&&!window.confirm('Снять отметку выполнения: '+label+'?'))return;
      pendingSet.add(patient.id);renderPatients();
      let failure='';
      try{
        const saved=await request('/'+key+'-completion',{body:{patientId:patient.id,completed:next}});
        if(saved?.ok!==true||saved[completedKey]!==next)throw Error('Сервер не подтвердил отметку.');
        eegRevision++;
        patients=patients.map(p=>p.id===patient.id?{...p,[completedKey]:saved[completedKey]}:p);
      }catch(error){failure=error.message||'Не удалось сохранить отметку.';}
      finally{pendingSet.delete(patient.id);renderPatients();setStatus('patientError',failure);}
    };
    check.dataset.eegId=patient.id;check.dataset.neuroService=key;
    return check;
  }
  function neurologyStrip(patient){
    const block=node('div','patient-neurology');
    if(patient.archived){
      const final=patient.archiveFinalServices;
      const positive=neuroServices.some(service=>final?.[service.key]===true);
      if(!final?.available&&!positive){
        block.append(node('p','patient-document-notice',!final||final.present?'—':'Нет итогового плана'));
        return block;
      }
      for(const service of neuroServices){
        const completed=final?.[service.key]===true;
        const planned=final?.source==='plan'?final.plannedServices?.[service.key]:null;
        const known=completed||(final?.source==='plan'?planned!=null:final?.available);
        const row=node('div','patient-eeg patient-neuro-line');
        row.append(node('span','patient-eeg-status patient-meter-'+(completed?'yes':'unknown'),service.label+': '+(completed||planned===true?'есть':known?'нет':'—')));
        if(completed)row.append(node('span','patient-neuro-completion patient-meter-yes','✓ Выполнено'));
        else if(planned===true)row.append(node('span','patient-neuro-completion patient-meter-unknown','Запланирован'));
        block.append(row);
      }
      return block;
    }
    for(const service of neuroServices){
      const planned=patient[service.key+'Planned'],completed=patient[service.key+'Completed'];
      const row=node('div','patient-eeg patient-neuro-line');
      const badge=node('span','patient-eeg-status patient-meter-'+(planned==null?'unknown':planned?'yes':'no'),service.label+': '+(planned==null?'нет данных':planned?'есть':'нет'));
      if(planned==null){
        const explanation='Назначение не подтверждено доступным планом.';
        badge.title=explanation;badge.setAttribute('aria-description',explanation);
      }
      row.append(badge);
      if(planned===true){
        const state=completed===true?'yes':'no';
        const label=completed===true?'Выполнено: да':'Выполнено: нет';
        row.append(node('span','patient-neuro-completion patient-meter-'+state,label));
        const check=eegCheck(patient,service);if(check)row.append(check);
      }else row.append(node('span','patient-neuro-empty','—'));
      block.append(row);
    }
    return block;
  }
  function walkCheck(patient){
    if(!patient.walkEditable)return null;
    const allowed=patient.walkAllowed===true;
    const pending=walkPending.has(patient.id);
    const check=node('button','patient-eeg-check patient-walk-check'+(allowed?' patient-eeg-checked':'')+(pending?' patient-eeg-saving':''),pending?'':allowed?'✓':'');
    check.type='button';check.setAttribute('aria-label',allowed?'Снять разрешение на прогулку':'Разрешить прогулку');
    check.setAttribute('aria-pressed',String(allowed));check.disabled=pending;check.setAttribute('aria-busy',String(pending));
    check.onclick=async()=>{
      if(walkPending.has(patient.id))return;
      const next=!allowed;
      walkPending.add(patient.id);renderPatients();
      let failure='';
      try{
        const saved=await request('/walk-permission',{body:{patientId:patient.id,allowed:next}});
        if(saved?.ok!==true||saved.walkAllowed!==next)throw Error('Сервер не подтвердил разрешение на прогулку.');
        eegRevision++;
        patients=patients.map(p=>p.id===patient.id?{...p,walkAllowed:saved.walkAllowed}:p);
      }catch(error){failure=error.message||'Не удалось сохранить разрешение на прогулку.';}
      finally{walkPending.delete(patient.id);renderPatients();setStatus('patientError',failure);}
    };
    return check;
  }
  // Only authenticated clinical profiles receive the document capability.
  // Patient tabs stay collapsed until requested; clinical text lives in the
  // dialog only, never in the browser's persisted storage or general roster.
  const patientPanels=new Map(),documentLists=new Map();
  const documentIcons={documents:'<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h8"/>',eeg:'<path d="M2 12h4l3-7 4 14 3-7h6"/>',psych:'<path d="M4 19V5a1 1 0 0 1 1-1h5l2 2 2-2h5a1 1 0 0 1 1 1v14h-6l-2 2-2-2zM12 6v15"/>'};
  const dayIcons={
    'У':['Утро','<path d="M3 16h18M4 20h16M8 13a4 4 0 1 1 8 0M12 2v3M4.5 6.5l2 2m13-2-2 2"/>'],
    'Д':['День','<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/>'],
    'В':['Вечер','<path d="M20 15.2A9 9 0 0 1 8.8 4a8.6 8.6 0 1 0 11.2 11.2Z"/>']
  };
  function docIcon(mark){
    const wrapper=node('span','patient-doc-day-icon');wrapper.title=dayIcons[mark][0];wrapper.setAttribute('role','img');wrapper.setAttribute('aria-label',dayIcons[mark][0]);
    wrapper.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+dayIcons[mark][1]+'</svg>';return wrapper;
  }
  // The orders form may put weight/height in the same cell as a label,
  // on the next line, or in the adjacent cell. Only show an actual number;
  // never infer measurements from dates, or hide other preamble fields.
  function orderPreambleMeasurements(row){
    const label=/^(вес|рост|масса\s+тела)(?=$|[\s:.,(–—-])\s*[:.,–—-]?\s*(.*)$/iu;
    const values=row.flatMap((cell,index)=>String(cell.text??'').split('\n').flatMap(line=>label.test(line.trim())?line.split(/\s*[;,]\s*(?=(?:вес|рост|масса\s+тела)(?:\s|:))/iu):[line]).map(line=>({text:line.trim(),index})).filter(line=>line.text));
    const placeholder=/^(?:\(?при\s+поступлении\)?\s*:?|[\s_.–—-]+|\(?(?:кг|см)\.?\)?)$/iu;
    const result=[];
    const append=(index,text)=>{
      const previous=result.at(-1);
      if(previous?.index===index)previous.text+='\n'+text;
      else result.push({index,text});
    };
    const nearby=(a,b)=>a&&b&&(b.index===a.index||b.index===a.index+1);
    for(let i=0;i<values.length;i++){
      const part=values[i],match=label.exec(part.text);
      if(!match){append(part.index,part.text);continue;}
      const weight=/^(?:вес|масса)/iu.test(match[1]),unit=weight?'кг':'см';
      const parse=value=>{
        const cleaned=String(value||'').replace(/\(?при\s+поступлении\)?/giu,'').replace(new RegExp('^\\s*\\(?'+unit+'\\.?\\)?\\s*[:.,–—-]?\\s*','iu'),'').replace(/^\s*[:.,–—-]\s*/u,'').trim();
        const number=new RegExp('^([0-9]+(?:[.,][0-9]+)?)\\s*(?:'+unit+'\\.?)?$','iu').exec(cleaned);
        return number?.[1]||null;
      };
      let number=parse(match[2]);
      if(!number&&(!match[2]||placeholder.test(match[2]))){
        if(nearby(values[i],values[i+1])&&placeholder.test(values[i+1].text))i++;
        const next=nearby(values[i],values[i+1])?parse(values[i+1].text):null;
        if(next){number=next;i++;}
      }
      if(number)append(part.index,(weight?'ВЕС ':'РОСТ ')+number+' '+unit);
    }
    return result.map(item=>item.text);
  }
  function documentTable(block,orders){
    const wrapper=node('div','patient-document-table-wrap');
    wrapper.tabIndex=0;wrapper.setAttribute('aria-label',block.title||'Таблица документа');
    const table=node('table','patient-document-table'+(orders?' patient-document-orders':''));
    if(block.title)table.append(node('caption','',block.title));
    const tbody=node('tbody'),coverage=new Map();
    const headerIndex=orders?block.rows.findIndex(row=>row.some(cell=>/препарат\s*[/\\]?\s*дата/iu.test(cell.text))):-1;
    let rows=block.rows,preamble=[];
    if(headerIndex>0&&rows.slice(0,headerIndex).every((row,i)=>row.every(cell=>i+(Number(cell.rowSpan)||1)<=headerIndex))){
      for(const row of rows.slice(0,headerIndex))for(const cellText of orderPreambleMeasurements(row)){
        const kept=cellText.split('\n').map(line=>{
          const value=line.trim();
          if(/^лист\s+назначений\s*$/iu.test(value))return '';
          if(/^(?:пациент(?:ка)?|ф\s*\.?\s*и\s*\.?\s*о\s*\.?)(?:\s|:)/iu.test(value)){
            // Preserve a date in an identity cell, but do not repeat the name.
            return value.match(/\d{1,2}[./]\d{1,2}[./]\d{4}|\d{4}-\d{2}-\d{2}/gu)?.join(' · ')||'';
          }
          return value;
        }).filter(Boolean).join('\n');
        if(kept)preamble.push(kept);
      }
      rows=rows.slice(headerIndex);
    }
    const headerRows=headerIndex>0&&rows===block.rows?headerIndex+2:headerIndex>=0?2:3;
    for(let i=0;i<rows.length;i++){
      const row=node('tr');let column=0;
      for(let j=0;j<rows[i].length;j++){
        while((coverage.get(column)||0)>i)column++;
        const cell=rows[i][j],text=String(cell.text??'');
        const el=node(orders&&i<headerRows?'th':'td','');
        el.colSpan=Math.min(128,Math.max(1,Number(cell.colSpan)||1));el.rowSpan=Math.min(1500,Math.max(1,Number(cell.rowSpan)||1));
        if(orders&&i<headerRows&&Object.hasOwn(dayIcons,text.trim()))el.append(docIcon(text.trim()));
        else el.textContent=text;
        if(orders&&column===0&&el.colSpan===1)el.classList.add('patient-document-fixed');
        if(el.rowSpan>1)for(let k=column;k<column+el.colSpan;k++)coverage.set(k,i+el.rowSpan);
        column+=el.colSpan;row.append(el);
      }
      tbody.append(row);
    }
    table.append(tbody);wrapper.append(table);
    const outer=node('div','patient-document-table-block');
    if(preamble.length){const top=node('div','patient-document-preamble');for(const text of preamble)top.append(node('span','',text));outer.append(top);}
    outer.append(wrapper);
    if(orders){
      const legend=node('div','patient-document-legend');
      for(const [mark,[label]] of Object.entries(dayIcons)){const item=node('span');item.append(docIcon(mark),node('span','',label));legend.append(item);}outer.append(legend);
    }
    return outer;
  }
  // Plans are read in the original row order, but without horizontal scrolling.
  // Map labels to their physical Excel columns (including merged intervals).
  function documentPlan(block){
    const wrapper=node('section','patient-plan');
    if(block.title)wrapper.append(node('h3','patient-plan-sheet',block.title));
    const coverage=new Map(),rows=[];
    for(const [index,row] of block.rows.entries()){
      let column=0;const cells=[];
      for(const cell of row){
        while((coverage.get(column)||0)>index)column++;
        const span=Math.max(1,Number(cell.colSpan)||1),height=Math.max(1,Number(cell.rowSpan)||1);
        const text=String(cell.text??'');
        if(text.trim())cells.push({column,span,text});
        if(height>1)for(let k=column;k<column+span;k++)coverage.set(k,index+height);
        column+=span;
      }
      if(cells.length)rows.push(cells);
    }
    const headerName=/^(?:программы и услуги|наименование услуг|наименование программы и услуги)$/iu;
    let headers=[],serviceColumn=null;
    for(const cells of rows){
      const service=cells.find(c=>headerName.test(c.text.trim()));
      if(service){
        headers=cells;serviceColumn=service.column;
        wrapper.append(node('h3','patient-plan-section',service.text));
        continue;
      }
      const main=serviceColumn===null?null:cells.find(c=>c.column===serviceColumn);
      if(!main){
        const line=node('div','patient-plan-note');
        if(cells.length===1){line.append(node('h3','patient-plan-section',cells[0].text));}
        else {for(const [i,c] of cells.entries())line.append(node(i===0?'strong':'span','',c.text));}
        wrapper.append(line);continue;
      }
      const prefix=cells.filter(c=>c.column<serviceColumn);
      const fieldAt=c=>headers.find(h=>h.column<=c.column&&c.column<h.column+h.span);
      const isQuantity=h=>/^(?:количество(?:\s+услуг)?|кол-во(?:\s+услуг)?)$/iu.test(h?.text.trim()||'');
      const isTotal=h=>/^итого$/iu.test(h?.text.trim()||'');
      const isPrice=h=>/^(?:цена(?:\s+за\s+единицу)?|стоимость\s+(?:единицы|одной\s+услуги)|тариф)$/iu.test(h?.text.trim()||'');
      const isZero=c=>/^[+-]?0+(?:[.,]0+)?$/u.test(c.text.trim().replace(/\s/gu,''));
      const isNumericPrice=c=>/^[+-]?\d[\d\s]*(?:[.,]\d+)?\s*(?:₽|руб\.?|р\.?)?$/iu.test(c.text.trim());
      let values=cells.filter(c=>c!==main&&!prefix.includes(c));
      // A price alone is not an assigned service. The worksheet's quantity
      // and actual "Итого" are authoritative; never invent or calculate totals.
      const hasQuantity= headers.some(isQuantity),hasTotal=headers.some(isTotal);
      const hasAssignedValue=values.some(c=>(isQuantity(fieldAt(c))||isTotal(fieldAt(c)))&&!isZero(c));
      if(hasQuantity&&hasTotal&&!hasAssignedValue){
        values=values.filter(c=>!(isPrice(fieldAt(c))&&isNumericPrice(c))&&!((isQuantity(fieldAt(c))||isTotal(fieldAt(c)))&&isZero(c)));
      }
      const item=node('article','patient-plan-item');
      const heading=node('h4','patient-plan-service');
      for(const c of prefix)heading.append(node('span','patient-plan-number',c.text));
      heading.append(node('span','',main.text));item.append(heading);
      if(values.length){
        const measures=node('dl','patient-plan-values');
        for(const c of values){
          const field=fieldAt(c);
          // Never invent a column label or treat a blank as zero.
          if(field){const pair=node('div','patient-plan-value');pair.append(node('dt','',field.text),node('dd','',c.text));measures.append(pair);}
          else measures.append(node('div','patient-plan-extra',c.text));
        }
        item.append(measures);
      }
      wrapper.append(item);
    }
    return wrapper;
  }
  // Word exams vary between styled headings, bold inline prefixes and
  // literal uppercase section names. Keep the source text and its order;
  // formatting changes only how the text is grouped on screen.
  function documentIntake(blocks){
    const wrapper=node('div','patient-intake');
    const sectionNames=/^(?:жалобы(?: и анамнез(?: заболевания)?)?|анамнез(?: заболевания| жизни)?|(?:аллергологический|эпидемиологический|семейный) анамнез|наследственность|(?:объективный|психический|психопатологический|соматический|неврологический) статус|состояние при поступлении|(?:предварительный|клинический|основной|сопутствующий) диагноз|диагноз(?: предварительный| клинический)?|обоснование диагноза|дифференциальная диагностика|(?:план|результаты|данные) обследования|план лечения|обследование|лечение|терапия|рекомендации|назначения|заключение|динамика|цель госпитализации)(?:[ \t]*[.:])?(?=$|\s)/iu;
    const fieldName=/^(?:пациент(?:ка)?|ф\s*\.?\s*и\s*\.?\s*о\s*\.?|дата(?: осмотра| рождения| поступления)?|лечащий врач|врач|возраст|отделение|палата)[ \t]*:/iu;
    const titleName=/^(?:первичный\s+осмотр|(?:заключение\s+по\s+(?:клиническому\s+)?обходу|обход|консультация)\s+профессора)(?=$|[\s:.,])/iu;
    const isCaps=text=>text.length<=96&&!text.includes('\n')&&!/\d/u.test(text)&&/[А-ЯЁ]{5}/u.test(text)&&text===text.toLocaleUpperCase('ru')&&/^[А-ЯЁA-Z\s()«»"–—-]+[.:]?$/u.test(text);
    const headingTitle=text=>text.trim().replace(/[.:]+$/u,'').trimEnd().toLocaleUpperCase('ru');
    let card=null,content=null,started=false;
    const makeCard=(heading=null,intro=false)=>{
      card=node('section','patient-intake-card'+(intro?' patient-intake-intro':''));
      if(heading!==null)card.append(node('h3','patient-intake-section-heading',headingTitle(heading)));
      content=node('div','patient-intake-content');
      card.append(content);wrapper.append(card);
      return content;
    };
    const ensure=()=>content||makeCard(null,!started);
    // Keep every character. Break only genuinely long prose at existing
    // sentence boundaries, avoiding initials and common short abbreviations.
    function prose(text){
      if(!text)return;
      let start=0;
      for(const match of text.matchAll(/[.!?](?:[ \t\u00a0]+)(?=[А-ЯЁA-Z])/gu)){
        const end=match.index+match[0].length;
        if(end-start<360)continue;
        if(match[0][0]==='.'&&/(?:^|\s)(?:[А-ЯЁA-Z]|[а-яё]{1,2}|др|рис|табл|см|мин|мг|мл|мм|руб)\.$/iu.test(text.slice(Math.max(start,match.index-18),match.index+1)))continue;
        ensure().append(node('p','patient-intake-paragraph',text.slice(start,end)));
        start=end;
      }
      if(start<text.length)ensure().append(node('p','patient-intake-paragraph',text.slice(start)));
    }
    function field(text,match){
      const p=node('p','patient-intake-field');
      p.append(node('strong','',text.slice(0,match[0].length)),node('span','',text.slice(match[0].length)));
      ensure().append(p);
    }
    for(const block of blocks){
      if(block.kind==='table'&&Array.isArray(block.rows)){ensure().append(documentTable(block,false));continue;}
      if(block.kind==='notice'){ensure().append(node('p','patient-document-notice',block.text));continue;}
      if(block.kind!=='paragraph')continue;
      const text=String(block.text??'');
      if(!text.trim()){if(text)prose(text);continue;}
      // Use explicit source metadata before heuristics. The top-page identity
      // fields are rendered as labelled lines, rather than a dozen headings.
      const identity=fieldName.exec(text);
      if(identity&&!started){field(text,identity);continue;}
      if(!started&&titleName.test(text.trim())){ensure().append(node('h3','patient-intake-title',headingTitle(text)));continue;}
      const known=sectionNames.exec(text);
      let heading=null;
      if(block.headingPrefix&&text.startsWith(block.headingPrefix)&&block.headingPrefix.trim())heading=block.headingPrefix;
      else if(known&&(known[0].trim().length===text.trim().length||/[.:]$/u.test(known[0])))heading=known[0];
      else if((block.heading&&!identity)||isCaps(text.trim())){
        if(!started&&!known&&!isCaps(text.trim())){ensure().append(node('h3','patient-intake-title',headingTitle(text)));continue;}
        heading=text;
      }
      if(heading!==null){
        started=true;makeCard(heading);
        if(heading.length<text.length)prose(text.slice(heading.length));
        continue;
      }
      if(identity){field(text,identity);continue;}
      prose(text);
    }
    return wrapper;
  }
  async function openPatientDocument(patient,meta,label){
    const dialog=node('dialog','patient-document-dialog');
    const header=node('header','patient-document-header');
    const close=node('button','patient-document-close','←');close.type='button';close.setAttribute('aria-label','Назад к карточке');close.onclick=()=>dialog.close();
    const title=node('div');title.append(node('h2','',label),node('p','',displayChildName(patient.childName,staffRole)));header.append(close,title);
    const content=node('article','patient-document-content'),status=node('p','patient-document-notice','Загружаем документ…');content.append(status);
    let reloadList=false;dialog.append(header,content);document.body.append(dialog);dialog.addEventListener('close',()=>{dialog.remove();if(reloadList)renderPatients();},{once:true});dialog.showModal();
    try{
      const data=await request((patient.archived?'/history-document?patientId=':'/patient-document?patientId=')+encodeURIComponent(patient.id)+'&documentId='+encodeURIComponent(meta.id));
      if(!dialog.isConnected)return;
      const doc=data?.document;if(!doc||!Array.isArray(doc.blocks))throw Error('Не удалось прочитать документ.');
      content.replaceChildren();
      const summary=node('div','patient-document-summary');
      summary.append(node('span','',(doc.dateKind==='admission'?'Поступление: ':doc.dateKind==='period'?'Начало периода: ':doc.dateKind==='file'?'Дата файла: ':'Дата: ')+dateText(doc.date)),node('span','patient-document-format',doc.extension==='xlsx'?'Excel':'Word'));
      if(doc.doctor)summary.append(node('strong','',doc.doctor));
      if(doc.syncedAt&&Number.isFinite(Date.parse(doc.syncedAt)))summary.append(node('span','patient-document-synced',(patient.archived?'Снимок: ':'Обновлено: ')+new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(new Date(doc.syncedAt))));
      content.append(summary);
      const clinicalNote=['intake','round'].includes(doc.type);
      const body=node('div','patient-document-body'+(clinicalNote?' patient-document-intake':''));
      if(clinicalNote)body.append(documentIntake(doc.blocks));
      else for(const block of doc.blocks){
        if(block.kind==='paragraph'){
          if(block.headingPrefix&&block.text.startsWith(block.headingPrefix)){body.append(node('h3','',block.headingPrefix.trim()),node('p','',block.text.slice(block.headingPrefix.length).trimStart()));}
          else body.append(node(block.heading?'h3':'p','',block.text));
        }else if(block.kind==='table'&&Array.isArray(block.rows))body.append(['plan','final'].includes(doc.type)?documentPlan(block):documentTable(block,doc.type==='orders'));
        else if(block.kind==='notice')body.append(node('p','patient-document-notice',block.text));
      }
      content.append(body);
      if(typeof doc.originalUrl==='string'&&doc.originalUrl.startsWith('https://disk.yandex.ru/client/disk/')){
        const original=node('a','patient-document-original','Открыть оригинал');original.href=doc.originalUrl;original.target='_blank';original.rel='noopener noreferrer';content.append(original);
      }
    }catch(error){documentLists.delete(patient.id);reloadList=true;if(dialog.isConnected)status.textContent=error.message||'Документ временно недоступен.';}
  }
  function roundPlanLabel(type){
    if(type.planned===true)return 'Запланирован';
    if(type.planned===false)return 'Не запланирован';
    return 'План не подтверждён';
  }
  function documentUnavailableLabel(type,archived=false){
    if(type.type==='round'&&archived){
      if(type.archiveFinal===true)return 'Запланирован · выполнен';
      if(type.archiveFinal===false||type.planned===false)return 'Не запланирован';
      if(type.planned===true)return 'Запланирован';
      return '—';
    }
    if(type.type!=='round')return type.status==='unverified'?'Документ не подтверждён':type.status==='unavailable'?'Временно недоступен':'Нет документа';
    if(type.status==='unverified')return 'Результат не подтверждён';
    if(type.status==='unavailable')return 'Результат временно недоступен';
    if(type.status==='stale')return 'Проверяем наличие результата';
    if(type.planned===true)return roundPlanLabel(type)+' · результата пока нет';
    if(type.planned===false)return 'Не запланирован';
    return 'План не подтверждён · результата пока нет';
  }
  function canEditTreatingDoctor(patient,state){
    return staffRole==='doctor'&&canEdit&&!patient.hidden&&state?.data?.doctorEditable===true;
  }
  function treatingDoctorCard(patient,state){
    const data=state.data;
    const editable=canEditTreatingDoctor(patient,state);
    if(!data.doctor&&!editable)return null;
    const card=node('div','patient-document-doctor');
    const details=node('div','patient-document-doctor-details');
    details.append(node('span','','Лечащий врач'),node('strong','',data.doctor||'Не указан'));
    card.append(details);
    if(editable){
      const edit=node('button','patient-icon patient-document-doctor-edit');
      edit.type='button';edit.title='Изменить лечащего врача';edit.setAttribute('aria-label',edit.title);
      edit.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5.5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/></svg>';
      edit.onclick=()=>openTreatingDoctorEditor(patient,state);card.append(edit);
    }
    return card;
  }
  function openTreatingDoctorEditor(patient,state){
    if(!canEditTreatingDoctor(patient,state))return;
    const dialog=node('dialog','doctor-date-editor patient-treating-doctor-editor');
    dialog.setAttribute('aria-label','Изменить лечащего врача');
    const form=node('form');
    const label=node('label','','Лечащий врач');
    const input=node('input');input.type='text';input.required=true;input.maxLength=200;
    input.autocomplete='off';input.placeholder='Фамилия И. О.';input.value=state.data.doctor||'';
    input.oninput=()=>input.setCustomValidity('');label.append(input);
    const feedback=node('p','patient-name-source');feedback.setAttribute('role','alert');
    const actions=node('div','doctor-tools');
    const cancel=node('button','btn soft-back-btn','Отмена');cancel.type='button';cancel.onclick=()=>dialog.close();
    const save=node('button','btn btn-teal','Сохранить');save.type='submit';
    actions.append(cancel,save);form.append(label,feedback,actions);dialog.append(form);document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    dialog.oncancel=event=>{if(save.disabled)event.preventDefault();};
    form.onsubmit=async event=>{
      event.preventDefault();
      if(save.disabled)return;
      const doctor=input.value.trim().replace(/\s+/gu,' ');
      const doctors=doctor.split(/\s*[/,]\s*/u);
      const valid=doctor.length<=200&&doctors.every(value=>/^\p{L}{1,8}$/u.test(value)||(/^\p{L}[\p{L} .’'\p{Pd}]*$/u.test(value)&&value.includes(' ')));
      input.setCustomValidity(valid?'':'Укажите фамилию и инициалы или сокращение из реестра.');
      if(!input.reportValidity())return;
      save.disabled=true;cancel.disabled=true;input.disabled=true;feedback.textContent='';
      try{
        const result=await request('/patient-treating-doctor',{body:{patientId:patient.id,doctor}});
        if(result?.ok!==true||typeof result.doctor!=='string'||!result.doctor.trim())throw Error('Не удалось сохранить лечащего врача.');
        const current=documentLists.get(patient.id);
        // Keep the accepted, authoritative value if the roster refreshed while
        // the dialog was open. The physician override is local only.
        if(current?.data){
          current.data={...current.data,doctor:result.doctor,doctorWriteStatus:result.doctorWriteStatus};
          current.at=Date.now();
        }else documentLists.delete(patient.id);
        renderPatients();dialog.close();
      }catch(error){feedback.textContent=error.message||'Не удалось сохранить лечащего врача.';}
      finally{save.disabled=false;cancel.disabled=false;input.disabled=false;}
    };
    dialog.showModal();
  }
  function documentInventory(patient,container,state){
    container.replaceChildren();
    if(state?.error){container.append(node('p','patient-document-notice',state.error));const retry=node('button','patient-document-retry','Повторить');retry.type='button';retry.onclick=()=>{documentLists.delete(patient.id);loadPatientDocuments(patient,container);};container.append(retry);return;}
    if(!state?.data){container.append(node('p','patient-document-notice','Загружаем документы…'));return;}
    if(state.data.doctor||state.data.doctorEditable===true){const doctor=treatingDoctorCard(patient,state);if(doctor)container.append(doctor);}
    if(state.data.status==='loading'){container.append(node('p','patient-document-notice','Документы обновляются…'));return;}
    if(state.data.status!=='ready'){container.append(node('p','patient-document-notice',state.data.status==='ambiguous'?'Папка пациента не подтверждена.':state.data.status==='missing'?'Папка не найдена.':'Документы временно недоступны.'));return;}
    for(const type of state.data.types||[]){
      const group=node('div','patient-document-group');
      if(!type.documents?.length){
        const row=node('div','patient-document-row patient-document-unavailable');const symbol=node('span','patient-document-icon');symbol.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+documentIcons.documents+'</svg>';
        const text=node('div','patient-document-label');text.append(node('strong','',type.label),node('small','',documentUnavailableLabel(type,patient.archived)));
        if(!patient.archived&&type.type==='round'&&type.status!=='missing')text.append(node('small','',roundPlanLabel(type)));row.append(symbol,text);group.append(row);
      }else for(let i=0;i<type.documents.length;i++){
        const doc=type.documents[i],row=node('button','patient-document-row');row.type='button';
        const symbol=node('span','patient-document-icon');symbol.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+documentIcons.documents+'</svg>';
        const resultLabel=type.type==='round'?'Заключение профессора':type.label;
        const text=node('span','patient-document-label');text.append(node('strong','',resultLabel),node('small','',(type.type==='round'?'Выполнен · результат доступен · ':'')+(doc.dateKind==='admission'?'Поступление ':doc.dateKind==='period'?'с ':doc.dateKind==='file'?'Файл от ':'')+dateText(doc.date)+(type.documents.length>1?' · '+(i+1)+' из '+type.documents.length:'')));
        row.append(symbol,text,node('span','patient-document-arrow','›'));row.onclick=()=>openPatientDocument(patient,doc,resultLabel);group.append(row);
      }
      container.append(group);
    }
  }
  function loadPatientDocuments(patient,container){
    let state=documentLists.get(patient.id);
    if(state?.data&&Date.now()-state.at>(state.data.status==='loading'?1800:120000)){documentLists.delete(patient.id);state=null;}
    if(!state){
      state={at:Date.now()};
      documentLists.set(patient.id,state);
      state.promise=request((patient.archived?'/history-documents?patientId=':'/patient-documents?patientId=')+encodeURIComponent(patient.id)).then(data=>{state.data=data;state.at=Date.now();},error=>{state.error=error.message||'Не удалось загрузить документы.';});
    }
    state.container=container;
    documentInventory(patient,container,state);
    const retryLoading=()=>{
      const loading=state.data?.status==='loading';
      if(!container.isConnected||!loading||state.retryScheduled)return;
      state.retryScheduled=true;
      setTimeout(()=>{
        state.retryScheduled=false;
        if(!state.container?.isConnected||documentLists.get(patient.id)!==state)return;
        documentLists.delete(patient.id);loadPatientDocuments(patient,state.container);
      },2200);
    };
    if(state.promise&&!state.data&&!state.error)state.promise.then(()=>{if(container.isConnected){documentInventory(patient,container,state);retryLoading();}});
    else retryLoading();
  }
  function patientClinicalTabs(patient){
    const outer=node('div','patient-clinical-tabs'),tabs=node('div','patient-clinical-segments'),content=node('div','patient-clinical-content');
    const options=[['psych','Психолог'],['eeg','Невролог'],...(patient.documentsAvailable?[['documents','Документы']]:[])];
    const active=patientPanels.has(patient.id)?patientPanels.get(patient.id):'psych';
    for(const [key,label] of options){
      const button=node('button','patient-clinical-segment',label);button.type='button';button.setAttribute('aria-expanded',String(active===key));
      button.onclick=()=>{patientPanels.set(patient.id,active===key?null:key);renderPatients();};
      tabs.append(button);
    }
    outer.append(tabs);
    if(active&&options.some(([k])=>k===active)){
      if(active==='eeg')content.append(neurologyStrip(patient));
      else if(active==='psych')content.append(psychologyStrip(patient,'expanded')||node('p','patient-document-notice',patient.psychologyStatus==='ready'?'Занятия не указаны':'Нет данных о занятиях'));
      else if(active==='documents')loadPatientDocuments(patient,content);
      outer.append(content);
    }
    return outer;
  }

  function patientRow(patient,day,scale){
    const row=node('li','medsi-roster-line patient-card');
    const name=displayChildName(patient.childName,staffRole)||'Имя ребёнка не указано';
    const identity=node('div','medsi-roster-line-info patient-info');
    const heading=node('div','patient-card-heading');
    const tools=node('div','patient-card-actions');
    heading.append(node('h3','medsi-roster-line-name',name),tools);
    if(patient.nameEditable&&!patient.hidden){
      const edit=node('button','patient-icon patient-name-edit');
      edit.type='button';edit.title='Редактировать имя пациента';edit.setAttribute('aria-label',edit.title);
      edit.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 20l4-1L20 7l-4-4L4 15z"/></svg>';
      edit.onclick=()=>openNameEditor(patient);tools.append(edit);
    }
    identity.append(heading);
    const source=patient.yearAdjusted?'Год поступления уточнён по занятиям и дате выписки. Исходные данные не изменены.':
      patient.dischargeOnlyInRegistry?'Взято из Google Таблицы. В проверенном файле указана только дата поступления.':
      dischargeSources[patient.dischargeSource]||(patient.hideable?'Карточка из Google Таблицы.'+(!patient.admission?' Дата госпитализации не указана.':''):null);
    const issue=canDiagnose&&!patient.hidden?patient.syncIssue:null;
    const syncPanel=issue?node('div','patient-sync-panel hidden'):null;
    if(source||issue)tools.append(patientSource(source||'Источник даты пока не подтверждён',issue,patient,syncPanel));
    const contacts=node('div','patient-contacts');
    for(const parent of patient.parents){
      const contact=node('div','patient-contact');
      contact.append(node('span','',parentLabel(parent)),phoneLink(parent.phone));
      contacts.append(contact);
    }
    if(patient.parents.length)identity.append(contacts);

    const dates=node('div','patient-dates');
    const discharge=patientDate('Выписка',patient.discharge);
    if(patient.editable&&!patient.hidden){
      const edit=node('button','medsi-roster-status-icon patient-edit');
      edit.type='button';
      edit.setAttribute('aria-label','Изменить дату выписки');
      edit.dataset.tooltip='Изменить дату выписки';
      edit.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5.5 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/></svg>';
      edit.onclick=()=>openDateEditor(patients.find(item=>item.id===patient.id)||patient);
      discharge.append(edit);
    }
    dates.append(patientDate('Госпитализация',patient.admission),discharge);
    row.append(identity,dates);
    if(!patient.archived)row.append(patientDeadline(patient,day,scale));
    if(!patient.hidden&&['doctor','psychologist'].includes(staffRole))row.append(patientClinicalTabs(patient));
    if(syncPanel)row.append(syncPanel);
    if(patient.hideable){
      const visibility=node('button','patient-icon '+(patient.hidden?'patient-restore':'patient-remove'));
      visibility.type='button';
      const actionLabel=patient.hidden?'Вернуть в список':'Убрать из списка';
      visibility.title=actionLabel;
      visibility.setAttribute('aria-label',actionLabel+': '+name);
      visibility.innerHTML=patient.hidden
        ?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7 4 12l5 5m-5-5h11a4 4 0 0 1 4 4v2"/></svg>'
        :'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7m4 4v5m4-5v5"/></svg>';

      visibility.onclick=async()=>{
        if(!patient.hidden&&!window.confirm('Убрать из списка: '+name+'? Карточку можно вернуть из раздела «Убранные».'))return;
        visibility.disabled=true;
        try{
          await request('/patient-visibility',{body:{patientId:patient.id,hidden:!patient.hidden}});
          if(listing)await listing;
          patients=patients.map(item=>item.id===patient.id?{...item,hidden:!patient.hidden}:item);
          renderPatients();
          await loadPatients(true);
        }catch(error){setStatus('patientError',error.message);}
        finally{visibility.disabled=false;}
      };
      tools.append(visibility);
    }
    return row;
  }
  function openNameEditor(patient){
    const dialog=node('dialog','doctor-date-editor patient-name-editor');
    const form=node('form');
    const label=node('label','','Имя в приложении');
    const input=node('input');input.type='text';input.required=true;input.maxLength=160;input.value=displayChildName(patient.childName,staffRole);
    label.append(input);
    const original=displayChildName(patient.registryName||patient.childName,staffRole);
    const source=node('p','patient-name-source','Исходное имя в Google: '+original);
    source.hidden=original===input.value;
    input.oninput=()=>{source.hidden=input.value.trim()===original;};
    const feedback=node('p','patient-name-source');feedback.setAttribute('role','alert');
    const actions=node('div','doctor-tools');
    const cancel=node('button','','Отмена');cancel.type='button';cancel.onclick=()=>dialog.close();
    const save=node('button','','Сохранить');save.type='submit';
    actions.append(cancel,save);form.append(label,source,feedback,actions);dialog.append(form);document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=async event=>{
      event.preventDefault();if(save.disabled||!input.reportValidity())return;
      save.disabled=true;cancel.disabled=true;input.disabled=true;
      try{
        const result=await request('/patient-name',{body:{patientId:patient.id,childName:staffRole==='administrator'?[childNameParts(input.value).short,childNameParts(patient.childName).patronymic].filter(Boolean).join(' '):input.value}});
        if(result?.ok!==true)throw Error('Не удалось сохранить имя.');
        eegRevision++;
        patients=patients.map(p=>p.id===patient.id?{...p,childName:result.childName,registryName:result.registryName}:p);
        renderPatients();dialog.close();
      }catch(error){feedback.textContent=error.message||'Не удалось сохранить имя.';}
      finally{save.disabled=false;cancel.disabled=false;input.disabled=false;}
    };
    dialog.showModal();
  }
  function openDateEditor(patient){
    const dialog=node('dialog','doctor-date-editor');
    const form=node('form');
    const label=node('label','','Дата выписки');
    const date=node('input');
    date.type='date';date.required=true;date.value=patient.discharge||'';
    date.min=patient.admission||'';
    label.append(date);
    const adjustments=node('div','doctor-tools');
    function adjust(offset){
      if(!date.value)return;
      const next=new Date(date.value+'T00:00:00Z');
      next.setUTCDate(next.getUTCDate()+offset);
      if(Number.isFinite(+next))date.value=next.toISOString().slice(0,10);
    }
    for(const offset of [-7,-1,1,7]){
      const button=node('button','btn soft-back-btn',offset>0?'+'+offset:String(offset));
      button.type='button';button.onclick=()=>adjust(offset);
      button.setAttribute('aria-label',(offset>0?'Добавить ':'Отнять ')+countDays(Math.abs(offset)));
      adjustments.append(button);
    }
    const offset=node('input');offset.type='number';offset.step='1';
    offset.placeholder='Количество дней со знаком';
    offset.setAttribute('aria-label','Произвольное количество дней со знаком');
    const apply=node('button','btn soft-back-btn','Применить');
    apply.type='button';apply.onclick=()=>{if(offset.value&&offset.checkValidity())adjust(Number(offset.value));};
    const actions=node('div','doctor-tools');
    const cancel=node('button','btn soft-back-btn','Отмена');
    const save=node('button','btn btn-teal','Сохранить');
    const error=node('p','status error hidden');error.setAttribute('role','alert');
    cancel.type='button';cancel.onclick=()=>dialog.close();
    actions.append(cancel,save);
    form.append(label,adjustments,offset,apply);
    let confirmConflict;
    if(patient.syncConflict){
      const confirmation=node('label');
      confirmConflict=node('input');
      confirmConflict.type='checkbox';confirmConflict.required=true;
      confirmation.append(confirmConflict,document.createTextNode('Проверил актуальный план и подтверждаю выбранную дату.'));
      form.append(confirmation);
    }
    form.append(error,actions);
    dialog.append(form);document.body.append(dialog);
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(save.disabled||!date.reportValidity())return;
      save.disabled=true;cancel.disabled=true;
      try{
        await request('/discharge',{body:{patientId:patient.id,date:date.value,revision:patient.revision,confirmConflict:confirmConflict?.checked===true}});
        dialog.close();await loadPatients();
      }catch(failure){error.textContent=failure.message;error.classList.remove('hidden');}
      finally{save.disabled=false;cancel.disabled=false;}
    };
    dialog.showModal();
  }
  const quickTopics=[['eeg','Невролог','<path d="M2 12h4l3-7 4 14 3-7h6"/>'],['walk','Прогулка','<path d="M12 22v-6m0 0H5l4-6H6l6-8 6 8h-3l4 6h-7"/>'],['psych','Психолог','<path d="M4 19V5a1 1 0 0 1 1-1h5l2 2 2-2h5a1 1 0 0 1 1 1v14h-6l-2 2-2-2zM12 6v15"/>']];
  function quickTabs(){
    const tabs=id('patientQuickTabs');
    const canWalk=['educator','doctor','administrator'].includes(staffRole);
    const enabled=canWalk&&!showHidden&&patients.some(p=>Object.hasOwn(p,'eegPlanned')||Object.hasOwn(p,'neuroPlanned')||(canWalk&&Object.hasOwn(p,'walkAllowed')));
    if(historyMode!=='live'){tabs.classList.add('hidden');tabs.replaceChildren();id('patientQuickBack').classList.add('hidden');return;}
    tabs.classList.toggle('hidden',!enabled);
    if(!enabled){quickTopic=null;tabs.replaceChildren();syncQuickNavigation();return;}
    const topics=quickTopics.filter(([key])=>key==='eeg'||(canWalk&&key==='walk'));
    if(!topics.some(([key])=>key===quickTopic))quickTopic=null;
    syncQuickNavigation();
    tabs.replaceChildren(...topics.map(([key,label,icon])=>{
      const button=node('button','patient-quick-tab patient-quick-'+key);
      button.type='button';button.setAttribute('aria-expanded',String(quickTopic===key));button.setAttribute('aria-controls','patientList');
      button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+icon+'</svg>';
      button.append(node('span','',label));
      button.onclick=()=>{quickTopic=quickTopic===key?null:key;id('screenPatients').scrollTop=0;renderPatients();};
      return button;
    }));
  }
  function syncQuickNavigation(){
    id('patientTitle').textContent=historyMode==='archive'?'Архив пациентов':historyMode==='finance'?'Финансы':quickTopics.find(([key])=>key===quickTopic)?.[1]||'Список пациентов';
    id('patientQuickBack').classList.toggle('hidden',!quickTopic);syncChartPicker();
  }
  function returnToPatientList(){
    if(!quickTopic)return;
    const formerTopic=quickTopic;
    quickTopic=null;
    id('screenPatients').scrollTop=0;
    renderPatients();
    id('patientQuickTabs').querySelector?.('.patient-quick-'+formerTopic)?.focus({preventScroll:true});
  }
  // Each entry into the roster starts at the main list, even when its
  // warmed/cached data haven't changed and the next refresh is silent.
  function beginView(mode='live'){
    const wasHistory=historyMode!=='live';
    historyMode=['archive','finance'].includes(mode)?mode:'live';historyState=null;historyPeriod=30;closeChartPicker();
    quickTopic=null;showHidden=false;
    id('patientSearch').value='';
    id('screenPatients').scrollTop=0;
    patientPanels.clear();openPsychology.clear();openIssues.clear();
    syncQuickNavigation();
    if(historyMode!=='live')loadHistory();else if(loaded||wasHistory)renderPatients();
  }
  function neurologyStatusBadge(state){
    const status={done:['✓','Выполнено'],pending:['','Не выполнено'],absent:['—','Не назначено'],unknown:['?','Нет данных']}[state];
    const badge=node('span','patient-neuro-symbol patient-neuro-'+state,status[0]);
    badge.setAttribute('role','img');
    badge.setAttribute('aria-label',status[1]);
    badge.title=status[1];
    return badge;
  }
  function neurologyTable(rows){
    const section=node('li','patient-neuro-matrix');
    const table=node('table','patient-neuro-table');
    table.setAttribute('aria-label','Назначения невролога');
    const header=node('thead',''),head=node('tr','');
    for(const label of ['Пациент','ЭЭГ','Осмотр']){
      const cell=node('th','',label);cell.setAttribute('scope','col');head.append(cell);
    }
    header.append(head);table.append(header);
    const body=node('tbody','');
    for(const patient of rows){
      const row=node('tr','');
      const name=node('th','patient-neuro-name',displayChildName(patient.childName,staffRole)||'Имя ребёнка не указано');
      name.setAttribute('scope','row');row.append(name);
      for(const service of neuroServices){
        const planned=patient[service.key+'Planned'],completed=patient[service.key+'Completed'];
        const cell=node('td','patient-neuro-cell');
        const state=planned==null?'unknown':planned===false?'absent':completed===true?'done':'pending';
        const check=eegCheck(patient,service);
        if(check){
          const action=completed===true?'Снять отметку':'Отметить выполненным';
          check.setAttribute('aria-label',action+': '+service.label+', '+displayChildName(patient.childName,staffRole));
          cell.append(check);
        }else cell.append(neurologyStatusBadge(state));
        row.append(cell);
      }
      body.append(row);
    }
    table.append(body);section.append(table);
    const legend=node('div','patient-neuro-legend');
    for(const [state,label] of [['done','Выполнено'],['pending','Не выполнено'],['absent','Не назначено'],['unknown','Нет данных']]){
      const item=node('span','patient-neuro-legend-item');
      const mark=neurologyStatusBadge(state);mark.setAttribute('aria-hidden','true');item.append(mark,node('span','',label));legend.append(item);
    }
    section.append(legend);
    return section;
  }
  function quickRows(rows){
    const ordered=rows.slice().sort((a,b)=>String(a.childName||'').localeCompare(String(b.childName||''),'ru'));
    const name=patient=>node('span','patient-quick-name',displayChildName(patient.childName,staffRole)||'Имя ребёнка не указано');
    const group=(label,tone,items,check)=>{
      if(!items.length)return null;
      const section=node('li','patient-quick-section patient-meter-'+tone);
      const heading=node('div','patient-quick-group-label');
      heading.append(node('span','patient-eeg-status patient-meter-'+tone,label),node('span','',String(items.length)));
      section.append(heading);
      for(const p of items){
        const line=node('div','patient-quick-row');line.append(name(p));
        const control=check?.(p);if(control)line.append(control);
        section.append(line);
      }
      return section;
    };
    if(quickTopic==='eeg')return ordered.length?[neurologyTable(ordered)]:[];
    if(quickTopic==='walk')return [
      group('Можно гулять: да','yes',ordered.filter(p=>p.walkAllowed===true),walkCheck),
      group('Можно гулять: нет','no',ordered.filter(p=>p.walkAllowed!==true),walkCheck)
    ].filter(Boolean);
    return ordered.map(p=>{
      const section=node('li','patient-quick-section patient-quick-psychology');
      section.append(name(p));
      const psychology=psychologyStrip(p,'quick');
      section.append(psychology||node('span','patient-quick-empty',p.psychologyStatus==='ready'?'Занятия не указаны':'Нет данных о занятиях'));
      return section;
    });
  }
  function currency(value){
    return Number.isSafeInteger(value)?new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:0,maximumFractionDigits:2}).format(value/100):'—';
  }
  function chartLine(points,field,title,color){
    const figure=node('section','patient-finance-chart');
    figure.dataset.chartStyle=chartStyle;
    figure.append(node('h3','',title));
    const known=points.filter(p=>Number.isSafeInteger(p[field])&&p[field]>=0);
    if(!known.length){figure.append(node('p','patient-document-notice','Пока нет данных.'));return figure;}
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
    const W=340,H=166,left=64,right=16,top=13,bottom=28,base=H-bottom;
    svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('role','img');svg.setAttribute('aria-label',title);
    const mk=(tag,attrs,text,parent=svg)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text)e.textContent=text;parent.append(e);return e;};
    const first=Date.parse(points[0].day+'T00:00:00Z'),last=Date.parse(points.at(-1).day+'T00:00:00Z'),span=Math.max(1,Math.round((last-first)/86400000)+1);
    const rawMax=Math.max(1,...known.map(p=>p[field])),pow=10**Math.floor(Math.log10(rawMax));
    const max=rawMax===1?1:Math.ceil(rawMax/(pow/2))*(pow/2);
    const width=W-left-right,slot=width/span;
    const barWidth=Math.min(24,Math.max(1,slot*.68));
    const x=p=>last===first?(left+W-right)/2:chartStyle==='bars'?left+slot*(.5+(Date.parse(p.day+'T00:00:00Z')-first)/86400000):left+width*(Date.parse(p.day+'T00:00:00Z')-first)/(last-first);
    const y=p=>top+(base-top)*(1-p[field]/max);
    const compact=n=>new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1}).format(n/100);
    for(const share of [0,.5,1]){
      const level=top+(base-top)*(1-share);
      mk('line',{x1:left,y1:level,x2:W-right,y2:level,stroke:'currentColor','stroke-opacity':'.12','stroke-dasharray':chartStyle==='bars'?'none':'3 4'});
      mk('text',{x:left-7,y:level+4,'text-anchor':'end',fill:'currentColor','font-size':10,opacity:'.7'},compact(max*share));
    }
    const latest=known.at(-1),hasLatest=latest===points.at(-1),radius=known.length>30?1.7:known.length>14?2.3:3.2;
    if(chartStyle==='line'&&hasLatest){const band=Math.min(24,Math.max(8,slot*.72));mk('rect',{x:x(latest)-band/2,y:top-5,width:band,height:base-top+5,rx:Math.min(7,band/2),fill:color,'fill-opacity':'.12'});}
    const segments=[];let segment=[];
    for(const point of points){
      if(!Number.isSafeInteger(point[field])||point[field]<0){if(segment.length)segments.push(segment);segment=[];continue;}
      if(segment.length&&days(point.day,segment.at(-1).day)!==1){segments.push(segment);segment=[];}
      segment.push(point);
    }
    if(segment.length)segments.push(segment);
    const addTip=(shape,p)=>mk('title',{},dateText(p.day)+': '+currency(p[field]),shape);
    if(chartStyle==='bars'){
      for(const point of known){const py=y(point),height=Math.max(1,base-py);addTip(mk('rect',{x:x(point)-barWidth/2,y:base-height,width:barWidth,height,rx:Math.min(5,barWidth/3,height/2),fill:color,'fill-opacity':point===latest&&hasLatest?1:.48+.3*(Date.parse(point.day+'T00:00:00Z')-first)/Math.max(1,last-first)}),point);}
    }else{
      const gradientId='patient-chart-gradient-'+field;
      if(chartStyle==='area'){
        const defs=mk('defs',{}),gradient=mk('linearGradient',{id:gradientId,x1:0,y1:0,x2:0,y2:1},null,defs);
        mk('stop',{offset:'0%','stop-color':color,'stop-opacity':'.32'},null,gradient);mk('stop',{offset:'100%','stop-color':color,'stop-opacity':'.025'},null,gradient);
      }
      for(const values of segments){
        let path='M'+x(values[0]).toFixed(2)+' '+y(values[0]).toFixed(2);
        for(let i=1;i<values.length;i++){
          const p=values[i],prev=values[i-1],px=x(p),py=y(p),mid=(x(prev)+px)/2;
          path+=chartStyle==='area'?' C'+mid.toFixed(2)+' '+y(prev).toFixed(2)+' '+mid.toFixed(2)+' '+py.toFixed(2)+' '+px.toFixed(2)+' '+py.toFixed(2):' L'+px.toFixed(2)+' '+py.toFixed(2);
        }
        if(chartStyle==='area'&&values.length>1)mk('path',{d:path+' L'+x(values.at(-1))+' '+base+' L'+x(values[0])+' '+base+' Z',fill:'url(#'+gradientId+')'});
        if(values.length>1)mk('path',{d:path,fill:'none',stroke:color,'stroke-width':chartStyle==='area'?2.8:2.1,'stroke-linecap':'round','stroke-linejoin':'round'});
        for(const p of values){
          const active=hasLatest&&p===latest;
          if(active)mk('circle',{cx:x(p),cy:y(p),r:6.4,fill:color,'fill-opacity':'.22'});
          const dot=mk('circle',{cx:x(p),cy:y(p),r:active?3.7:chartStyle==='area'&&values.length>1?Math.min(radius,1.9):radius,fill:active||chartStyle==='area'?color:'var(--patient-chart-point,#fff)',stroke:active?'var(--patient-chart-point,#fff)':color,'stroke-width':active?1.45:chartStyle==='line'?1.6:.4});
          addTip(dot,p);
        }
      }
    }
    const labels=span<=7?points:Array.from({length:5},(_,i)=>({day:new Date(first+Math.round(i*(span-1)/4)*86400000).toISOString().slice(0,10)}));
    for(const point of labels)mk('text',{x:x(point),y:H-7,'text-anchor':'middle',fill:'currentColor','font-size':labels.length>5?9:10,opacity:'.75'},dateText(point.day).slice(0,5));
    figure.append(svg);return figure;
  }
  function financePanel(all,annual=null){
    const card=node('li','patient-finance-panel');
    const childPlural=new Intl.PluralRules('ru');
    const metricsFor=(planData,finalData,{totalLabel='Сумма планов',averageLabel='Средний чек'}={})=>{
      const metrics=node('div','patient-finance-metrics');
      for(const [field,label,style] of [['totalKopecks',totalLabel,'turnover'],['averageKopecks',averageLabel,'average']]){
        const section=node('section','patient-finance-metric patient-finance-'+style);
        section.append(node('span','patient-finance-heading',label));
        for(const [name,data] of [['План:',planData],['Итого:',finalData]]){
          const line=node('div','patient-finance-split');
          line.append(node('span','',name),node('strong','',currency(data[field])));
          if(Number.isInteger(data.count))line.append(node('small','patient-finance-count',data.count+' '+({one:'ребёнок',few:'ребёнка',many:'детей'}[childPlural.select(data.count)]||'детей')));
          section.append(line);
        }
        metrics.append(section);
      }
      return metrics;
    };
    if(annual){
      const year=node('section','patient-finance-year');
      year.append(node('h3','','2026 · с 1 января'));
      if(annual.status==='loading'||annual.status==='unavailable'){
        year.append(node('p','patient-finance-note',annual.status==='loading'?'Сверяем планы на Диске…':'Годовая сводка недоступна'));
      }else if(annual.plan&&annual.final){
        year.append(node('p','patient-finance-note','Госпитализаций с 1 января: '+annual.episodes+' · План '+annual.plan.count+'/'+annual.episodes+' · Итого '+annual.final.count+'/'+annual.episodes));
        year.append(metricsFor(annual.plan,annual.final,{totalLabel:'Оборот по планам'}));
        if(annual.stale)year.append(node('p','patient-finance-note','Сохранённая сводка · '+dateText(annual.asOf)));
        if(annual.status==='partial'||annual.stale&&(annual.reviewFiles+annual.ambiguous)>0)year.append(node('p','patient-finance-note','Не полностью сверено · '+(annual.reviewFiles+annual.ambiguous)+' на проверке'));
      }
      card.append(year);
    }
    if(!all.length){card.append(node('h3','','Динамика по дням'),node('p','patient-finance-note','Пока нет дневных снимков.'));return card;}
    const latest=all.at(-1),cutoff=new Date(Date.parse(latest.day+'T00:00:00Z')-(historyPeriod-1)*86400000).toISOString().slice(0,10);
    const points=all.filter(p=>p.day>=cutoff);
    if(!financeSeriesChosen)financeSeries=points.some(p=>Number.isSafeInteger(p.totalKopecks))?'final':points.some(p=>Number.isSafeInteger(p.preliminaryTotalKopecks))?'plan':'final';
    const coverage=day=>Number.isInteger(day.preliminaryPlans)?'План '+day.preliminaryPlans+'/'+day.preliminaryPatients+' · Итого '+day.plans+'/'+day.patients:'Итого '+day.plans+'/'+day.patients;
    const timeLabel=at=>at?new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'}).format(new Date(at)):'';
    const current=node('div','patient-finance-day');
    const currentTime=timeLabel(latest.observedAt),preliminaryTime=timeLabel(latest.preliminaryObservedAt);
    current.append(node('h3','','Срез пациентов'),node('strong','',new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(latest.day+'T00:00:00Z')).replace(/\s*г\.$/u,'')),node('span','',coverage(latest)+(currentTime&&(!preliminaryTime||preliminaryTime===currentTime)?' · '+currentTime:'')));
    if(preliminaryTime&&preliminaryTime!==currentTime)current.append(node('span','','План '+preliminaryTime+' · Итого '+currentTime));
    card.append(current,metricsFor({totalKopecks:latest.preliminaryTotalKopecks,averageKopecks:latest.preliminaryAverageKopecks,count:latest.preliminaryPlans},{totalKopecks:latest.totalKopecks,averageKopecks:latest.averageKopecks,count:latest.plans}));
    card.append(node('h3','','Динамика срезов'));
    const series=node('div','patient-finance-periods patient-finance-series');series.setAttribute('aria-label','Данные графиков');
    for(const [key,label] of [['plan','План'],['final','Итого']]){
      const button=node('button','patient-clinical-segment',label);button.type='button';button.setAttribute('aria-pressed',String(key===financeSeries));
      button.onclick=()=>{financeSeries=key;financeSeriesChosen=true;try{window.localStorage?.setItem(financeSeriesPreference,key);}catch(_){}renderPatients();};series.append(button);
    }
    const periods=node('div','patient-finance-periods');periods.setAttribute('aria-label','Период истории');
    for(const n of [7,30,90]){
      const button=node('button','patient-clinical-segment',n+' дней');button.type='button';button.setAttribute('aria-pressed',String(n===historyPeriod));
      button.onclick=()=>{historyPeriod=n;renderPatients();};periods.append(button);
    }
    const totalField=financeSeries==='plan'?'preliminaryTotalKopecks':'totalKopecks',averageField=financeSeries==='plan'?'preliminaryAverageKopecks':'averageKopecks';
    card.append(series,periods,chartLine(points,totalField,'Суммы планов по дням','#20a99c'),chartLine(points,averageField,'Средний чек по срезам','#8370cc'));
    const rows=node('div','patient-finance-days');
    for(const day of points.slice().reverse()){
      const line=node('div','patient-finance-day-row');
      const detail=node('div');detail.append(node('strong','',dateText(day.day)),node('small','',coverage(day)));
      const figures=node('div');figures.append(node('small','','План: '+currency(day.preliminaryTotalKopecks)),node('strong','','Итого: '+currency(day.totalKopecks)),node('small','', (financeSeries==='plan'?'Средний план: ':'Средний итог: ')+currency(day[averageField])));
      line.append(detail,figures);rows.append(line);
    }
    card.append(rows);return card;
  }
  function renderHistory(){
    syncQuickNavigation();
    id('patientQuickTabs').classList.add('hidden');id('patientQuickBack').classList.add('hidden');id('patientHiddenToggle').classList.add('hidden');
    const list=id('patientList');list.classList.remove('patient-list-neurology','hidden');
    if(!historyState||historyState.loading){
      id('patientCount').textContent='';list.replaceChildren(node('li','patient-finance-panel patient-document-notice','Загрузка…'));return;
    }
    if(historyState.error){id('patientCount').textContent='';list.replaceChildren(node('li','patient-finance-panel patient-document-notice',historyState.error));return;}
    if(historyMode==='finance'){
      id('patientCount').textContent='';list.replaceChildren(financePanel(historyState.data,historyState.annual));return;
    }
    const rows=historyState.data.filter(p=>normalize(p.childName).includes(normalize(id('patientSearch').value)));
    id('patientCount').textContent='В архиве: '+rows.length+(historyState.importStatus==='loading'||historyState.importStatus==='partial'?' · Заполняется…':'');
    list.replaceChildren(...(rows.length?rows.map(p=>patientRow(p,today(),14)):[node('li','patient-finance-panel patient-document-notice',historyState.data.length?'Пациенты не найдены':'Выписанные пациенты начнут появляться здесь после сохранения первых снимков.')]));
  }
  async function loadHistory(){
    const mode=historyMode;if(mode==='live')return;
    const state={loading:true};historyState=state;renderPatients();
    try{
      const data=await request(mode==='archive'?'/patient-history':'/plan-history');
      const values=mode==='archive'?data.patients:data.days;
      if(!Array.isArray(values))throw Error('Не удалось загрузить данные.');
      state.annual=data.annual;state.importStatus=data.importStatus;
      state.data=values.slice().sort((a,b)=>mode==='archive'?String(b.discharge||'').localeCompare(String(a.discharge||'')):String(a.day).localeCompare(String(b.day)));
    }catch(error){state.error=error.message||'Данные временно недоступны.';}
    finally{
      state.loading=false;
      if(historyMode===mode&&historyState===state){
        renderPatients();
        if(mode==='finance'&&(state.annual?.status==='loading'||state.annual?.refreshing))pollAnnualFinance(state);
        if(mode==='archive'&&['loading','partial'].includes(state.importStatus))pollArchiveImport(state);
      }
    }
  }
  function pollArchiveImport(state){
    setTimeout(async()=>{
      if(historyMode!=='archive'||historyState!==state)return;
      try{
        const data=await request('/patient-history');
        if(historyState!==state||historyMode!=='archive'||!Array.isArray(data.patients))return;
        if(state.importStatus!==data.importStatus||state.data.length!==data.patients.length){
          state.importStatus=data.importStatus;
          state.data=data.patients.slice().sort((a,b)=>String(b.discharge||'').localeCompare(String(a.discharge||'')));
          renderPatients();
        }
      }catch(_){}
      if(['loading','partial'].includes(state.importStatus))pollArchiveImport(state);
    },30000);
  }
  function pollAnnualFinance(state){
    setTimeout(async()=>{
      if(historyMode!=='finance'||historyState!==state)return;
      try{
        const data=await request('/plan-history');
        if(historyState!==state||historyMode!=='finance')return;
        state.annual=data.annual;
        renderPatients();
        if(state.annual?.status==='loading'||state.annual?.refreshing)pollAnnualFinance(state);
      }catch(_){}
    },10000);
  }
  function renderPatients(){
    const search=id('patientSearch').closest?.('.patient-search');
    if(search)search.classList.toggle('hidden',historyMode==='finance');
    if(historyMode!=='live'){renderHistory();return;}
    const value=normalize(id('patientSearch').value);
    const visible=patients.filter(patient=>Boolean(patient.hidden)===showHidden);
    const hiddenCount=patients.filter(patient=>patient.hidden).length;
    const toggle=id('patientHiddenToggle');
    toggle.textContent=showHidden?'К списку пациентов':'Убранные · '+hiddenCount;
    toggle.classList.toggle('hidden',!showHidden&&!hiddenCount);
    const rows=visible.filter(patient=>[patient.childName,patient.registryName].some(name=>normalize(name).includes(value)));
    const count=rows.length;
    id('patientCount').textContent=value?'Найдено: '+count+' из '+visible.length:
      (showHidden?'Убрано из списка: ':'Пациентов в отделении: ')+count;
    const scroll=id('screenPatients').scrollTop;
    renderedDay=today();
    const scale=patients.reduce((max,patient)=>Math.max(max,remainingDays(patient,renderedDay)??0),14);
    quickTabs();
    id('patientList').classList.toggle('patient-list-neurology',quickTopic==='eeg');
    id('patientList').replaceChildren(...(quickTopic?quickRows(rows):rows.map(patient=>patientRow(patient,renderedDay,scale))));
    id('patientList').classList.toggle('hidden',!count);
    id('screenPatients').scrollTop=scroll;
  }
  async function loadPatients(silent=false,refresh=false){
    if(listing)return listing;
    listing=fetchPatients(silent,refresh);
    try{await listing;}finally{listing=null;}
  }
  function patientPresentation(rows){
    return JSON.stringify(rows.map(({revision,planStatus,unverifiedPlans,...visible})=>visible));
  }
  async function fetchPatients(silent,refresh){
    if(!silent&&!loaded)id('patientCount').textContent='';
    try{
      const revision=eegRevision;
      const response=await request('/patients?includeHidden=1'+(refresh?'&refresh=1':''));
      const next=response.patients;
      try{onCapabilities?.({archive:response.archiveAvailable===true,analytics:response.analyticsAvailable===true})}catch(_){}
      if(revision!==eegRevision)return;
      next.sort((a,b)=>(a.discharge||'9999').localeCompare(b.discharge||'9999') ||
        String(a.childName||'').localeCompare(String(b.childName||''),'ru'));
      const changed=patientPresentation(next)!==patientPresentation(patients);
      patients=next.map(patient=>canEdit?patient:{...patient,editable:false,hideable:false});
      const first=!loaded;loaded=true;
      if(first||!silent||renderedDay!==today()||changed)renderPatients();
      setStatus('patientError','');
      try{onSnapshot?.(patients.slice())}catch(_){/* calendar cannot block patient display */}
    }catch(error){if(!silent||!loaded){if(!loaded)id('patientCount').textContent='';setStatus('patientError',error.message);}}
  }

    id('patientChartPalette').onclick=()=>{
      if(historyMode!=='finance')return;
      const picker=id('patientChartPicker');picker.hidden=!picker.hidden;
      id('patientChartPalette').setAttribute('aria-expanded',String(!picker.hidden));
    };
    for(const [style,name] of Object.entries(chartOptions))id(name).onclick=()=>chooseChartStyle(style);
    document.addEventListener?.('pointerdown',event=>{if(!id('patientChartPicker').hidden&&!id('patientChartControl').contains(event.target))closeChartPicker();});
    document.addEventListener?.('keydown',event=>{if(event.key==='Escape'&&!id('patientChartPicker').hidden){event.preventDefault();closeChartPicker();id('patientChartPalette').focus?.({preventScroll:true});}});
    id('refreshPatients').onclick=()=>historyMode==='live'?loadPatients(false,true):loadHistory();
    id('patientSearch').oninput=renderPatients;
    id('patientHiddenToggle').onclick=()=>{showHidden=!showHidden;renderPatients();};
    id('patientQuickBack').onclick=returnToPatientList;
    if(onBack)id('patientBack').onclick=()=>{closeChartPicker();documentLists.clear();patientPanels.clear();for(const dialog of document.querySelectorAll?.('.patient-document-dialog')||[])dialog.close();onBack();};
    return Object.freeze({beginView,loadPatients,hasData:()=>loaded,snapshot:()=>patients.slice()});
  }
  // A native click remains available for mouse and keyboard. On touch screens
  // activate on a completed stationary tap, even if Safari suppresses its click.
  function bindOpen(button,open){
    let tap=null;
    const moved=t=>Math.hypot(t.clientX-tap.x,t.clientY-tap.y)>10;
    button.addEventListener('click',open);
    button.addEventListener('touchstart',event=>{
      tap=null;
      if(event.touches.length!==1||button.disabled)return;
      const t=event.touches[0];
      tap={id:t.identifier,x:t.clientX,y:t.clientY};
    },{passive:true});
    button.addEventListener('touchmove',event=>{
      if(!tap)return;
      const t=Array.from(event.touches).find(t=>t.identifier===tap.id);
      if(event.touches.length!==1||!t||moved(t))tap=null;
    },{passive:true});
    button.addEventListener('touchcancel',()=>{tap=null},{passive:true});
    button.addEventListener('touchend',event=>{
      if(!tap)return;
      const t=Array.from(event.changedTouches).find(t=>t.identifier===tap.id);
      const activate=t&&!moved(t)&&event.touches.length===0&&event.cancelable&&!button.disabled;
      tap=null;
      if(!activate)return;
      event.preventDefault(); // Suppress the synthesized click after a handled tap.
      open();
    },{passive:false});
  }
  window.MedsiPatients=Object.freeze({mount,bindOpen,displayChildName});
})();
