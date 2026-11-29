(() => {
  'use strict';
  const categories={
    discharge:['Выписка','#62b88b','<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2M9 13l2 2 4-4"/>'],
    therapy:['Групповая терапия','#df82af','<path d="M12 5a3 3 0 0 0-5.5-1.5A4 4 0 0 0 4 10a4 4 0 0 0 2 7 3.5 3.5 0 0 0 6 2.5m0-14.5a3 3 0 0 1 5.5-1.5A4 4 0 0 1 20 10a4 4 0 0 1-2 7 3.5 3.5 0 0 1-6 2.5M12 5v14.5M7 8c2 0 3 1 3 3m7-3c-2 0-3 1-3 3"/>'],
    birthday:['День рождения','#dda642','<path d="M4 13h16v8H4zM4 16c2 2 4-2 6 0s4 2 6 0 3 0 4 0M8 13V8m4 5V8m4 5V8M8 4h.01M12 4h.01M16 4h.01"/>'],
    vacation:['Отпуск','#74a9df','<path d="M12 20c3-5 4-9 2-15M14 5C9 1 4 5 3 9c4-2 7-2 11-4m0 0c5-2 9 1 8 6-3-3-5-4-8-6m0 0c-3 1-5 4-5 8M3 21h18"/>'],
    party:['Корпоратив','#b291d9','<path d="m4 20 4-12 8 8-12 4ZM13 4l2 3m5 3-3 1m1-7 2-1M4 5h.01M20 16h.01"/>'],
    other:['Другое событие','#8da8b4','<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M12 13v5m-2.5-2.5h5"/>']
  };
  // Preset icon IDs only; no user-provided SVG or arbitrary CSS.
  const icons={...Object.fromEntries(Object.entries(categories).filter(([id])=>id!=='discharge')),...{"heart":["Сердце","#df82af","<path d=\"M20.8 5.8a5 5 0 0 0-7.1 0L12 7.5l-1.7-1.7a5 5 0 0 0-7.1 7.1L12 21l8.8-8.1a5 5 0 0 0 0-7.1Z\"/>"],"people":["Встреча","#75a4d8","<circle cx=\"9\" cy=\"7\" r=\"3\"/><path d=\"M3 20v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2\"/>"],"gift":["Подарок","#db9c56","<rect x=\"3\" y=\"8\" width=\"18\" height=\"4\" rx=\"1\"/><path d=\"M5 12v9h14v-9M12 8v13M12 8C4 8 5 1 9 4l3 4Zm0 0c8 0 7-7 3-4l-3 4Z\"/>"],"star":["Звезда","#d8ab48","<path d=\"m12 3 2.8 5.7 6.3.9-4.5 4.4 1.1 6.2L12 17.3l-5.7 2.9 1.1-6.2L3 9.6l6.2-.9Z\"/>"],"coffee":["Кофе","#bd9880","<path d=\"M3 8h14v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6ZM17 10h2a3 3 0 0 1 0 6h-2M6 3v2m5-2v2m5-2v2M2 22h19\"/>"],"music":["Музыка","#a38bd8","<path d=\"M9 18V5l12-2v13M9 9l12-2\"/><ellipse cx=\"6\" cy=\"18\" rx=\"3\" ry=\"3\"/><ellipse cx=\"18\" cy=\"16\" rx=\"3\" ry=\"3\"/>"],"book":["Книга","#82abc2","<path d=\"M12 6C9 3 5 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-7-1-10 2Zm0 0v15\"/>"],"clock":["Время","#8ba9b4","<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 6v6l4 2\"/>"],"sun":["Солнце","#e5af4e","<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2\"/>"],"leaf":["Лист","#6bb99a","<path d=\"M20 3C9 3 3 8 5 16c3 6 14 4 15-13ZM3 21 15 9\"/>"],"briefcase":["Работа","#8e9fbc","<rect x=\"3\" y=\"7\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"M8 7V3h8v4M3 12h18m-11 0v3h4v-3\"/>"],"palette":["Творчество","#d88caa","<path d=\"M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 1-4c-1-1 0-2 2-2h2c3 0 3-12-7-12Z\"/><path d=\"M7 10h.01M10 6h.01M15 7h.01M18 10h.01\"/>"]}};
  const eventIcon=event=>event.category==='discharge'?categories.discharge:(Object.hasOwn(icons,event.icon)?icons[event.icon]:categories[event.category]||categories.other);
  const calendarIcon='<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2"/>';
  const svg=paths=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>';
  const node=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;};
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const dateLabel=day=>new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
  const capitalize=value=>value.charAt(0).toUpperCase()+value.slice(1);
  const weekdayLabel=day=>capitalize(new Intl.DateTimeFormat('ru',{weekday:'long',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z')));
  const monthLabel=month=>capitalize(new Intl.DateTimeFormat('ru',{month:'long',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z')))+' '+month.slice(0,4);
  const shiftMonth=(month,delta)=>{const date=new Date(month+'-01T00:00:00Z');date.setUTCMonth(date.getUTCMonth()+delta);return date.toISOString().slice(0,7)};
  const dayCount=month=>new Date(shiftMonth(month,1)+'-01T00:00:00Z').getTime()/86400000-new Date(month+'-01T00:00:00Z').getTime()/86400000;
  function calendarChildName(value){
    const name=String(value||'').trim().replace(/\s+/gu,' ')
      .replace(/(?:\s*[,;]\s*|\s+|\s*\(\s*)\d{1,2}\s*(?:год(?:а)?|лет|л\.?)?\s*\)?$/u,'')
      .replace(/(?:\s*[,;]\s*|\s+|\s*\(\s*)\d{1,2}[./-]\d{1,2}[./-]\d{4}\s*\)?$/u,'').trim();
    const words=name.split(' ');
    // Preserve surname and given name; remove a recognisable final patronymic only.
    if(words.length>=3&&/(?:ович|евич|ич|овна|евна|ична|инична)$/iu.test(words.at(-1)))words.pop();
    return words.join(' ');
  }
  const button=(cls,label,click)=>{const el=node('button',cls,label);el.type='button';el.onclick=click;return el;};
  function mount({request,loadPatients,patientsReady}){
    const host=document.querySelector('#screenChoose .educator-actions');
    if(!host)return null;
    let selected=today(),month=selected.slice(0,7),patients=[],opened=false,activated=false,manualBusy=false,form=null;
    const cache=new Map(),pending=new Map(),failed=new Set();
    let lastDay=today();
    const card=button('ward-calendar-card','',open);
    card.setAttribute('aria-label','Календарь отделения');
    const head=node('div','ward-calendar-card-head');
    const emblem=node('span','ward-calendar-emblem');
    const dateNumber=node('strong','ward-calendar-date-number',''),dateMonth=node('small','ward-calendar-date-month','');
    emblem.append(dateNumber,dateMonth);emblem.setAttribute('aria-hidden','true');
    const label=node('div','ward-calendar-card-title');
    const weekday=node('strong','',''),status=node('small','ward-calendar-date','');
    label.append(weekday,status);
    head.append(emblem,label,node('span','ward-calendar-chevron','›'));
    const summary=node('div','ward-calendar-summary');
    const home=node('div','ward-calendar-home');
    const roles=[['nurse','Медсестра'],['psychologist','Психологи'],['educator','Воспитатели'],['doctor','Врачи']];
    const shiftToggle=button('ward-shift-toggle','',()=>{shiftPanel.hidden=!shiftPanel.hidden;shiftToggle.setAttribute('aria-expanded',String(!shiftPanel.hidden));if(!shiftPanel.hidden)void refreshShift()});
    shiftToggle.setAttribute('aria-expanded','false');shiftToggle.setAttribute('aria-controls','wardShiftPanel');
    const shiftIcon=node('span','ward-shift-icon');shiftIcon.innerHTML=svg(icons.people[2]);
    const shiftDots=node('span','ward-shift-dots');shiftDots.setAttribute('aria-hidden','true');
    for(const [role] of roles)shiftDots.append(node('i','ward-shift-dot ward-shift-'+role));
    shiftToggle.append(shiftIcon,node('span','','Сегодня на смене'),shiftDots,node('span','ward-shift-chevron','›'));
    const shiftPanel=node('div','ward-shift-panel');shiftPanel.id='wardShiftPanel';shiftPanel.hidden=true;
    const shiftRows=node('div','ward-shift-rows');
    const shiftEdit=button('ward-shift-edit','Заполнить список',()=>void editShift(today()));
    shiftPanel.append(shiftRows,shiftEdit);
    let shiftData=null,shiftFailed=false,shiftJob=null,shiftTarget='',shiftDialog=null;
    card.append(head,summary);home.append(card,shiftToggle,shiftPanel);host.prepend(home);
    const screen=node('section','medsi-tutor-reports ward-calendar-screen hidden');screen.id='screenCalendar';screen.tabIndex=-1;
    screen.setAttribute('aria-labelledby','wardCalendarTitle');
    const shell=node('div','medsi-reports-shell ward-calendar-shell');
    const header=node('header','medsi-reports-header');
    const back=button('medsi-reports-back','←',close);back.id='wardCalendarBack';back.setAttribute('aria-label','В меню');
    const title=node('h2','','Календарь');title.id='wardCalendarTitle';
    const add=button('medsi-reports-refresh','+',()=>edit(null));add.setAttribute('aria-label','Добавить событие');
    header.append(back,title,add);
    const calendar=node('div','ward-calendar-month');
    const nav=node('div','ward-calendar-nav');
    const prev=button('ward-calendar-nav-btn','',()=>changeMonth(-1)),next=button('ward-calendar-nav-btn','',()=>changeMonth(1));
    prev.innerHTML=svg('<path d="m15 6-6 6 6 6"/>');next.innerHTML=svg('<path d="m9 6 6 6-6 6"/>');
    prev.setAttribute('aria-label','Предыдущий месяц');next.setAttribute('aria-label','Следующий месяц');
    const caption=node('strong','','');
    nav.append(prev,caption,next);
    const grid=node('div','ward-calendar-grid');
    calendar.append(nav,grid);
    const dayHeader=node('div','ward-calendar-day-header');
    const dateHeading=node('h3','ward-calendar-day-heading'),daySubtitle=node('p','ward-calendar-day-subtitle');
    dayHeader.append(dateHeading,daySubtitle);
    const entries=node('div','ward-calendar-events');
    const feedback=node('p','medsi-reports-feedback');feedback.setAttribute('role','status');
    const addBottom=button('ward-calendar-add','Добавить событие',()=>edit(null));
    const dayShiftEdit=button('ward-calendar-add ward-shift-day-edit','Состав смены на эту дату',()=>void editShift(selected));
    shell.append(header,calendar,dayHeader,feedback,entries,addBottom,dayShiftEdit);screen.append(shell);document.body.append(screen);
    function eventsFor(day){
      const manual=(cache.get(day.slice(0,7))||[]).filter(event=>event.occurrenceStart<=day&&event.occurrenceEnd>=day);
      const discharges=patients.filter(p=>!p.hidden&&p.discharge===day).map(p=>({id:p.id,category:'discharge',title:'Выписка: '+calendarChildName(p.childName),occurrenceStart:day,occurrenceEnd:day}));
      return [...discharges,...manual].filter(e=>categories[e.category]);
    }
    function eventLabel(event){
      return event.title;
    }
    function eventRow(event,compact=false){
      const [kind,color,paths]=eventIcon(event);
      const row=node('div',compact?'ward-calendar-mini-event':'ward-calendar-event');
      row.style.setProperty('--event-color',color);
      const icon=node('span','ward-calendar-event-icon');icon.innerHTML=svg(paths);
      if(compact){row.append(icon,node('span','',eventLabel(event)));return row}
      const info=node('div','ward-calendar-event-info');
      info.append(node('strong','',eventLabel(event)));
      if(event.category!=='discharge')info.append(node('small','',
        event.annual?'Каждый год':event.occurrenceStart!==event.occurrenceEnd?dateLabel(event.occurrenceStart)+' — '+dateLabel(event.occurrenceEnd):'Весь день'));
      row.append(icon,info);
      if(event.category!=='discharge'){
        const editButton=button('ward-calendar-edit','',()=>edit(event));editButton.innerHTML=svg('<path d="m14 5 5 5M4 20l4-1 12-12-4-4L4 16Z"/>');editButton.setAttribute('aria-label','Изменить событие');
        row.append(editButton);
      }
      return row;
    }
    function renderShift(){
      const data=shiftData?.day===today()?shiftData:null;
      shiftRows.replaceChildren();
      shiftEdit.disabled=!data;
      shiftEdit.textContent=data?.revision?'Изменить список':'Заполнить список';
      if(!data){shiftRows.append(node('p','ward-shift-empty',shiftFailed?'Не удалось загрузить смену. Сверните и откройте снова.':'Загружаем список смены…'));return}
      if(!data.revision)shiftRows.append(node('p','ward-shift-empty','Список на сегодня ещё не заполнен.'));
      for(const [role,label] of roles){
        const row=node('div','ward-shift-row ward-shift-'+role),tags=node('div','ward-shift-tags');
        row.append(node('span','ward-shift-role',label+':'),tags);
        const names=data.names[role]||[];
        for(const name of names)tags.append(node('span','ward-shift-tag',name));
        if(!names.length)tags.append(node('span','ward-shift-empty','Не указано'));
        shiftRows.append(row);
      }
    }
    async function refreshShift(){
      const day=today();
      if(shiftJob&&shiftTarget===day)return shiftJob;
      shiftTarget=day;shiftFailed=false;renderShift();
      const job=(async()=>{
        try{
          const data=await request('/calendar/shift?day='+encodeURIComponent(day));
          if(!data.names||data.day!==day)throw Error('Shift unavailable');
          if(today()===day){shiftData=data;shiftFailed=false}
        }catch{if(today()===day){shiftFailed=true;shiftData=null}}
        finally{if(shiftJob===job)shiftJob=null;renderShift()}
      })();
      shiftJob=job;return job;
    }
    async function editShift(day){
      if(shiftDialog||form||manualBusy)return;
      const dialog=node('dialog','ward-calendar-editor ward-shift-editor');shiftDialog=dialog;
      const editor=node('form'),heading=node('h3','','Смена • '+dateLabel(day));
      const error=node('p','medsi-reports-feedback','Загружаем список…');error.setAttribute('role','status');
      const cancel=button('btn soft-back-btn','Отмена',()=>dialog.close());
      const save=node('button','btn btn-teal','Сохранить');save.type='submit';save.disabled=true;
      const fields=node('div','ward-shift-fields'),inputs={};
      for(const [role,label] of roles){
        const field=node('label','ward-shift-'+role,label),input=node('textarea');input.rows=2;input.maxLength=2100;input.placeholder='Имена через запятую или с новой строки';input.disabled=true;
        field.append(input);fields.append(field);inputs[role]=input;
      }
      const actions=node('div','ward-calendar-editor-actions');actions.append(cancel,save);
      editor.append(heading,fields,error,actions);dialog.append(editor);document.body.append(dialog);
      let data=null,busy=false;
      dialog.onclose=()=>{dialog.remove();shiftDialog=null};
      dialog.oncancel=e=>{if(busy)e.preventDefault()};
      dialog.showModal();
      try{
        data=await request('/calendar/shift?day='+encodeURIComponent(day));
        if(!data.names||data.day!==day)throw Error('Не удалось загрузить смену.');
        for(const [role] of roles){inputs[role].value=(data.names[role]||[]).join(', ');inputs[role].disabled=false}
        error.textContent='';save.disabled=false;
      }catch(e){error.textContent=e.message||'Не удалось загрузить смену.'}
      editor.onsubmit=async e=>{
        e.preventDefault();if(busy||!data)return;
        busy=true;save.disabled=true;cancel.disabled=true;error.textContent='';
        const names=Object.fromEntries(roles.map(([role])=>[role,inputs[role].value.split(/[,;\n]+/u).map(v=>v.trim()).filter(Boolean)]));
        try{
          if(shiftJob)await shiftJob;
          const saved=await request('/calendar/shift',{body:{day,revision:data.revision,names}});
          if(saved.day===today()){shiftData=saved;shiftFailed=false;renderShift()}
          busy=false;dialog.close();
        }catch(e){error.textContent=e.message||'Не удалось сохранить смену.'}
        finally{busy=false;save.disabled=false;cancel.disabled=false}
      };
    }
    function renderCard(){
      const day=today(),items=eventsFor(day);
      const date=new Date(day+'T00:00:00Z');
      dateNumber.textContent=String(date.getUTCDate());
      dateMonth.textContent=['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'][date.getUTCMonth()];
      weekday.textContent=weekdayLabel(day);
      const error=failed.has(day.slice(0,7)),ready=cache.has(day.slice(0,7))&&patientsReady();
      status.textContent=error?'Не удалось обновить события':items.length?'Сегодня есть события':ready?'Сегодня нет событий':'Загружаем события…';
      card.setAttribute('aria-label','Календарь отделения, '+dateLabel(day)+', '+status.textContent);
      summary.replaceChildren(...items.slice(0,3).map(e=>eventRow(e,true)));
      if(items.length>3)summary.append(node('small','ward-calendar-more','Ещё '+(items.length-3)));
      summary.hidden=!items.length;
    }
    function render(){
      if(!opened)return;
      caption.textContent=monthLabel(month);
      grid.replaceChildren();
      for(const day of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'])grid.append(node('span','ward-calendar-weekday',day));
      const offset=(new Date(month+'-01T00:00:00Z').getUTCDay()+6)%7;
      for(let i=0;i<offset;i++)grid.append(node('span','ward-calendar-blank'));
      for(let i=1;i<=dayCount(month);i++){
        const day=month+'-'+String(i).padStart(2,'0');
        const cell=button('ward-calendar-cell','',()=>{selected=day;render()});
        cell.setAttribute('aria-label',dateLabel(day));cell.setAttribute('aria-pressed',String(day===selected));
        if(day===today())cell.dataset.today='1';
        cell.append(node('span','ward-calendar-day-number',i));
        const dots=node('span','ward-calendar-dots');
        for(const color of [...new Set(eventsFor(day).map(e=>eventIcon(e)[1]))].slice(0,5)){
          const dot=node('i');dot.style.background=color;dots.append(dot);
        }
        cell.append(dots);grid.append(cell);
      }
      dateHeading.textContent=dateLabel(selected);
      daySubtitle.textContent=weekdayLabel(selected);
      const events=eventsFor(selected);
      entries.replaceChildren(...events.map(e=>eventRow(e)));
      if(!events.length)entries.append(node('p','medsi-reports-empty',cache.has(month)&&patientsReady()?'На этот день событий нет':''));
      feedback.textContent=failed.has(month)?'Не удалось обновить события. Повторите открытие месяца.':'';
    }
    async function refresh(target){
      if(pending.has(target))return pending.get(target);
      const job=(async()=>{
        try{
          const data=await request('/calendar?month='+encodeURIComponent(target));
          if(!Array.isArray(data.events))throw Error('Calendar unavailable');
          cache.set(target,data.events);failed.delete(target);
          while(cache.size>24)cache.delete(cache.keys().next().value);
        }catch{failed.add(target)}
        finally{renderCard();render()}
      })().finally(()=>pending.delete(target));
      pending.set(target,job);return job;
    }
    function changeMonth(delta){
      const target=shiftMonth(month,delta);
      if(target<'2000-01'||target>'2100-12')return;
      month=target;
      selected=month===today().slice(0,7)?today():month+'-01';
      render();void refresh(month);
    }
    function open(){
      if(opened)return;activated=true;opened=true;selected=today();month=selected.slice(0,7);
      document.getElementById('frame').inert=true;document.body.dataset.screen='screenCalendar';
      screen.classList.remove('hidden');screen.focus({preventScroll:true});render();
      void refresh(month);void loadPatients();
    }
    function close(){
      if(manualBusy)return;
      if(form){form.close();return}
      opened=false;screen.classList.add('hidden');document.getElementById('frame').inert=false;
      document.body.dataset.screen='screenChoose';card.focus({preventScroll:true});renderCard();
    }
    function edit(event){
      if(form||manualBusy)return;
      const dialog=node('dialog','ward-calendar-editor');form=dialog;
      const editor=node('form');editor.append(node('h3','',event?'Изменить событие':'Новое событие'));
      const field=(name,input)=>{const label=node('label','',name);label.append(input);editor.append(label);return input};
      const name=field('Название',node('input'));name.required=true;name.maxLength=160;name.value=event?.title||'';
      const kind=field('Тип события',node('select'));
      for(const [key,def] of Object.entries(categories))if(key!=='discharge'){
        const option=node('option','',def[0]);option.value=key;kind.append(option);
      }
      kind.value=event?.category||'therapy';
      let chosenIcon=Object.hasOwn(icons,event?.icon)?event.icon:'';
      const iconField=node('fieldset','ward-calendar-icon-field');
      iconField.append(node('legend','','Иконка события'));
      const iconGrid=node('div','ward-calendar-icon-grid');
      const iconChoices=[];
      const auto=button('ward-calendar-icon-choice ward-calendar-icon-auto','',()=>{chosenIcon='';updateIcons()});
      iconGrid.append(auto);
      for(const [key,def] of Object.entries(icons)){
        const choice=button('ward-calendar-icon-choice','',()=>{chosenIcon=key;updateIcons()});
        choice.setAttribute('aria-label',def[0]);choice.title=def[0];
        choice.style.setProperty('--event-color',def[1]);choice.innerHTML=svg(def[2]);
        iconChoices.push([key,choice]);iconGrid.append(choice);
      }
      function updateIcons(){
        const def=categories[kind.value]||categories.other;
        auto.style.setProperty('--event-color',def[1]);
        auto.innerHTML=svg(def[2]);auto.append(node('span','','Авто'));
        auto.setAttribute('aria-label','Автоматическая иконка: '+def[0]);auto.setAttribute('aria-pressed',String(!chosenIcon));
        for(const [key,choice] of iconChoices)choice.setAttribute('aria-pressed',String(key===chosenIcon));
      }
      iconField.append(iconGrid);editor.append(iconField);updateIcons();
      const start=field('Дата начала',node('input'));start.type='date';start.required=true;start.value=event?.start||selected;
      const end=field('Дата окончания',node('input'));end.type='date';end.required=true;end.value=event?.end||selected;
      const annual=node('input');annual.type='checkbox';annual.checked=Boolean(event?.annual);
      const annualLabel=node('label','ward-calendar-annual');annualLabel.append(annual,document.createTextNode('Повторять ежегодно'));editor.append(annualLabel);
      function sync(){
        const birthday=kind.value==='birthday';annualLabel.hidden=!birthday;
        if(birthday)end.value=start.value;
        else annual.checked=false;
        end.disabled=birthday;end.min=start.value;
        if(end.value<start.value)end.value=start.value;
      }
      kind.onchange=()=>{sync();updateIcons()};start.onchange=sync;sync();
      const error=node('p','medsi-reports-feedback');error.setAttribute('role','alert');editor.append(error);
      const actions=node('div','ward-calendar-editor-actions');
      const cancel=button('btn soft-back-btn','Отмена',()=>dialog.close());
      const save=node('button','btn btn-teal','Сохранить');save.type='submit';
      const remove=event?button('ward-calendar-remove','Удалить',()=>{if(window.confirm('Удалить это событие?'))void send(true)}):null;
      if(remove)actions.append(remove);
      actions.append(cancel,save);editor.append(actions);dialog.append(editor);document.body.append(dialog);
      const id=event?.id||crypto.randomUUID();
      async function send(deleting){
        if(manualBusy)return;manualBusy=true;save.disabled=true;cancel.disabled=true;if(remove)remove.disabled=true;
        error.textContent='';
        try{
          await request(deleting?'/calendar/delete':'/calendar',{body:deleting?{id,revision:event.revision}:
            {id,revision:event?.revision||'',title:name.value.trim(),category:kind.value,icon:chosenIcon,start:start.value,end:end.value,annual:annual.checked}});
          await Promise.allSettled([...pending.values()]);
          cache.clear();manualBusy=false;dialog.close();
          await Promise.all([...new Set([month,today().slice(0,7)])].map(refresh));
        }catch(e){error.textContent=e.message||'Не удалось сохранить событие.'}
        finally{manualBusy=false;save.disabled=false;cancel.disabled=false;if(remove)remove.disabled=false}
      }
      editor.onsubmit=e=>{e.preventDefault();if(editor.reportValidity())void send(false)};
      dialog.oncancel=e=>{if(manualBusy)e.preventDefault()};
      dialog.onclose=()=>{dialog.remove();form=null};
      dialog.showModal();
    }
    renderCard();renderShift();
    setInterval(()=>{
      if(!activated||document.hidden)return;
      if(today()!==lastDay){lastDay=today();shiftData=null;renderShift();renderCard();void refresh(lastDay.slice(0,7))}
      if(opened||document.body.dataset.screen==='screenChoose'){
        void refresh(opened?month:today().slice(0,7));void loadPatients();if(!shiftPanel.hidden&&!shiftDialog)void refreshShift();
      }
    },60000);
    return Object.freeze({warm:()=>{activated=true;return refresh(today().slice(0,7))},setPatients:rows=>{patients=Array.isArray(rows)?rows:[];renderCard();render()}});
  }
  window.MedsiWardCalendar=Object.freeze({mount});
})();
