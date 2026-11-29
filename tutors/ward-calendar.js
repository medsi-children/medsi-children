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
  const calendarIcon='<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2"/>';
  const svg=paths=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+paths+'</svg>';
  const node=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;};
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const dateLabel=day=>new Intl.DateTimeFormat('ru',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
  const monthLabel=month=>new Intl.DateTimeFormat('ru',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z'));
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
    const emblem=node('span','ward-calendar-emblem');emblem.innerHTML=svg(calendarIcon);
    const label=node('div','ward-calendar-card-title');
    label.append(node('strong','','Календарь'),node('small','ward-calendar-date',''));
    head.append(emblem,label,node('span','ward-calendar-chevron','›'));
    const summary=node('div','ward-calendar-summary');
    card.append(head,summary);host.prepend(card);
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
    const prev=button('ward-calendar-nav-btn','‹',()=>changeMonth(-1)),next=button('ward-calendar-nav-btn','›',()=>changeMonth(1));
    prev.setAttribute('aria-label','Предыдущий месяц');next.setAttribute('aria-label','Следующий месяц');
    const caption=node('strong','','');
    nav.append(prev,caption,next);
    const grid=node('div','ward-calendar-grid');
    calendar.append(nav,grid);
    const dateHeading=node('h3','ward-calendar-day-heading');
    const entries=node('div','ward-calendar-events');
    const feedback=node('p','medsi-reports-feedback');feedback.setAttribute('role','status');
    const addBottom=button('ward-calendar-add','Добавить событие',()=>edit(null));
    shell.append(header,calendar,dateHeading,feedback,entries,addBottom);screen.append(shell);document.body.append(screen);
    function eventsFor(day){
      const manual=(cache.get(day.slice(0,7))||[]).filter(event=>event.occurrenceStart<=day&&event.occurrenceEnd>=day);
      const discharges=patients.filter(p=>!p.hidden&&p.discharge===day).map(p=>({id:p.id,category:'discharge',title:'Выписка: '+calendarChildName(p.childName),occurrenceStart:day,occurrenceEnd:day}));
      return [...discharges,...manual].filter(e=>categories[e.category]);
    }
    function eventLabel(event){
      const [kind]=categories[event.category];
      return event.category==='discharge'?event.title:kind+': '+event.title;
    }
    function eventRow(event,compact=false){
      const [kind,color,paths]=categories[event.category];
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
    function renderCard(){
      const day=today(),items=eventsFor(day);
      label.querySelector('small').textContent='Сегодня, '+dateLabel(day);
      summary.replaceChildren(...items.slice(0,3).map(e=>eventRow(e,true)));
      if(items.length>3)summary.append(node('small','ward-calendar-more','Ещё '+(items.length-3)));
      if(!items.length)summary.append(node('small','ward-calendar-empty',failed.has(day.slice(0,7))?'Не удалось обновить события':cache.has(day.slice(0,7))&&patientsReady()?'Сегодня событий нет':'События сегодняшнего дня'));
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
        cell.append(node('span','',i));
        const dots=node('span','ward-calendar-dots');
        for(const type of [...new Set(eventsFor(day).map(e=>e.category))].slice(0,5)){
          const dot=node('i');dot.style.background=categories[type][1];dots.append(dot);
        }
        cell.append(dots);grid.append(cell);
      }
      dateHeading.textContent=dateLabel(selected);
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
      kind.onchange=sync;start.onchange=sync;sync();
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
            {id,revision:event?.revision||'',title:name.value.trim(),category:kind.value,start:start.value,end:end.value,annual:annual.checked}});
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
    renderCard();
    setInterval(()=>{
      if(!activated||document.hidden)return;
      if(today()!==lastDay){lastDay=today();renderCard();void refresh(lastDay.slice(0,7))}
      if(opened||document.body.dataset.screen==='screenChoose'){
        void refresh(opened?month:today().slice(0,7));void loadPatients();
      }
    },60000);
    return Object.freeze({warm:()=>{activated=true;return refresh(today().slice(0,7))},setPatients:rows=>{patients=Array.isArray(rows)?rows:[];renderCard();render()}});
  }
  window.MedsiWardCalendar=Object.freeze({mount});
})();
