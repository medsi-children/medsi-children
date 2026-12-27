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
  function calendarChildName(value,role='educator'){
    const name=String(value||'').trim().replace(/\s+/gu,' ')
      .replace(/(?:\s*[,;]\s*|\s+|\s*\(\s*)\d{1,2}\s*(?:год(?:а)?|лет|л\.?)?\s*\)?$/u,'')
      .replace(/(?:\s*[,;]\s*|\s+|\s*\(\s*)\d{1,2}[./-]\d{1,2}[./-]\d{4}\s*\)?$/u,'').trim();
    const words=name.split(' ');
    // Preserve surname and given name; remove a recognisable final patronymic only.
    if(['educator','administrator'].includes(role)&&words.length>=3&&/(?:ович|евич|ич|овна|евна|ична|инична)$/iu.test(words.at(-1)))words.pop();
    return words.join(' ');
  }
  const button=(cls,label,click)=>{const el=node('button',cls,label);el.type='button';el.onclick=click;return el;};
  function mount({request,loadPatients,patientsReady}){
    const host=document.querySelector('#screenChoose .educator-actions');
    if(!host)return null;
    const actualRole=window.MedsiStaffRole||'educator';
    const viewRole=()=>actualRole==='administrator'?(document.documentElement.dataset.staffView||actualRole):actualRole;
    const previewing=()=>actualRole==='administrator'&&viewRole()!==actualRole;
    const chatCard=host.querySelector('#btnParentChats'),patientsCard=host.querySelector('#tutorPatientsOpen'),historyMenu=host.querySelector('#patientHistoryMenu');
    const reportsGrid=host.querySelector('.educator-report-grid'),secondaryGrid=host.querySelector('.educator-secondary-grid'),extraGrid=host.querySelector('.specialist-extra-grid');
    const therapyCard=host.querySelector('#btnPsychology'),phonesCard=host.querySelector('#btnParentPhones');
    const reportsCard=host.querySelector('#doctorReportsOpen'),directoryCard=host.querySelector('#doctorDirectoryOpen');
    function applyStaffLayout(role){
      const permissions=window.MedsiStaffPermissions,doctor=role==='doctor';
      const specialist=!permissions.can(role,'chats');
      if(!chatCard||!patientsCard||!reportsGrid||!secondaryGrid||!extraGrid)return;
      chatCard.hidden=!permissions.can(role,'chats');reportsGrid.hidden=!permissions.can(role,'dailyReports');extraGrid.hidden=!doctor&&!(specialist&&(permissions.can(role,'archive')||permissions.can(role,'directory')));
      reportsCard.hidden=!permissions.can(role,'archive');directoryCard.hidden=!permissions.can(role,'directory');therapyCard.hidden=!permissions.can(role,'therapy');
      const therapyDescription=therapyCard?.querySelector('.menu-card-text');
      if(therapyDescription)therapyDescription.textContent=permissions.canSubmitReport(role,'psychology')?'Отправить отчёт по групповой терапии.':'Просмотр отчётов по групповой терапии.';
      const phoneDescription=phonesCard?.querySelector('.menu-card-text');
      if(phoneDescription)phoneDescription.textContent=['doctor','director','psychologist'].includes(role)?'Контакты родителей текущих детей в стационаре.':'Дать ребёнку позвонить родителю.';
      if(specialist)host.insertBefore(patientsCard,chatCard);else host.append(patientsCard);
      // History shortcuts follow the patient list when role-specific layout moves it.
      if(historyMenu)patientsCard.after(historyMenu);
      if(doctor){
        extraGrid.append(reportsCard,directoryCard,therapyCard,phonesCard);
        secondaryGrid.hidden=true;
      }else{
        secondaryGrid.append(therapyCard,phonesCard);secondaryGrid.hidden=false;
        extraGrid.append(reportsCard,directoryCard);
      }
    }
    applyStaffLayout(viewRole());
    async function openSecondary(getModule){
      try{
        if(!getModule()?.open&&window.MedsiTutorBoot?.waitFor)
          await window.MedsiTutorBoot.waitFor('secondary',()=>typeof getModule()?.open==='function');
        if((window.MedsiTutorBoot&&document.body.dataset.screen!=='screenChoose')||previewing())return;
        if(!getModule()?.open)throw Error('Раздел ещё загружается. Повторите попытку.');
        getModule().open();
      }catch(error){alert(error.message)}
    }
    reportsCard?.addEventListener('click',()=>openSecondary(()=>window.MedsiReportLibrary));
    directoryCard?.addEventListener('click',()=>openSecondary(()=>window.MedsiParentDirectory));
    // Preview is visual only: keep the authenticated admin session unchanged and never
    // dispatch a clinical, chat or report action as the viewed role.
    host.addEventListener('click',event=>{
      if(previewing()&&event.target.closest('.menu-card')){
        event.preventDefault();event.stopImmediatePropagation();
      }
    },true);
    let selected=today(),month=selected.slice(0,7),patients=[],opened=false,activated=false,manualBusy=false,form=null;
    const cache=new Map(),vacationCache=new Map(),pending=new Map(),failed=new Set();
    let lastDay=today(),summaryPreference=null;
    // Only animate actual visual changes, and never animate an unchanged polling response.
    const motions=new WeakMap(),renderKeys=new WeakMap();
    function smoothHeight(element,update){
      const from=element.getBoundingClientRect().height;
      motions.get(element)?.cancel();
      update();
      const to=element.getBoundingClientRect().height;
      if(from>0&&to>0&&Math.abs(to-from)>1&&element.animate&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
        const animation=element.animate([{height:from+'px',overflow:'hidden'},{height:to+'px',overflow:'hidden'}],{duration:230,easing:'cubic-bezier(.2,.75,.25,1)'});
        motions.set(element,animation);
        animation.onfinish=()=>{if(motions.get(element)===animation)motions.delete(element)};
      }
    }
    function fadeContent(element){
      if(element.animate&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        element.animate([{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],{duration:190,easing:'ease-out'});
    }
    function changed(element,key){if(renderKeys.get(element)===key)return false;renderKeys.set(element,key);return true}
    const card=node('div','ward-calendar-card');
    const head=node('div','ward-calendar-card-head');
    const calendarToggle=button('ward-calendar-disclosure','',()=>{
      summaryPreference=summary.hidden;renderCard();
    });
    calendarToggle.setAttribute('aria-controls','wardCalendarSummary');
    calendarToggle.setAttribute('aria-expanded','false');
    const openCalendar=button('ward-calendar-open','',open);
    openCalendar.setAttribute('aria-label','Открыть календарь');openCalendar.title='Открыть календарь';
    openCalendar.innerHTML=svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>');
    const emblem=node('span','ward-calendar-emblem');
    const dateNumber=node('strong','ward-calendar-date-number',''),dateMonth=node('small','ward-calendar-date-month','');
    emblem.append(dateNumber,dateMonth);emblem.setAttribute('aria-hidden','true');
    const label=node('div','ward-calendar-card-title');
    const weekday=node('strong','',''),status=node('small','ward-calendar-date','');
    label.append(weekday,status);
    calendarToggle.append(emblem,label,node('span','ward-calendar-chevron','›'));
    head.append(calendarToggle,openCalendar);
    const summary=node('div','ward-calendar-summary');summary.id='wardCalendarSummary';summary.hidden=true;
    const home=node('div','ward-calendar-home');
    const roles=[['doctor','Врачи'],['educator','Воспитатели'],['psychologist','Психологи'],['night','Ночь'],['nurse','Медсестра']];
    const showNurseShift=false; // Enable once the nursing roster source is configured.
    const visibleRoles=roles.filter(([role])=>role!=='nurse'||showNurseShift);
    let shiftDialog=null;
    const homeShift=createShiftView('Сегодня на смене',today,'wardShiftPanel');
    installStaffPreview();
    card.append(head,summary);home.append(card,homeShift.root);host.prepend(home);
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
    const dayShift=createShiftView('На смене',()=>selected,'wardDayShiftPanel');
    const vacationSection=node('section','ward-vacation-section');
    const vacationEntries=node('div','ward-calendar-events');
    vacationSection.append(node('h3','','В отпуске'),vacationEntries);vacationSection.hidden=true;
    shell.append(header,calendar,dayHeader,feedback,entries,dayShift.root,vacationSection,addBottom);screen.append(shell);document.body.append(screen);
    function installStaffPreview(){
      if(actualRole!=='administrator')return;
      const eye=document.getElementById('staffViewOpen'),settings=document.getElementById('tutorSettingsOpen');
      if(!eye||!settings)return;
      eye.hidden=false;
      const dialog=node('dialog','ward-calendar-editor staff-view-picker');
      const choices=node('div','staff-view-choices');
      const defs=[['psychologist','Психолог','#E47BA8',categories.therapy[2]],['educator','Воспитатель','#E5B34B','<path d="M7 22V12l4-7 4 1 3 3v3l-5 1-1 9M10 5 9 2m6 4 2-4M6 13l-3 2 1 3 3-1"/><circle cx="15" cy="9" r=".5"/><path d="m9 14 2 1m-2 4 2 1"/>'],['doctor','Врач','#69A9DF','<path d="M6 3v6a5 5 0 0 0 10 0V3M4 3h4m6 0h4M11 14v2a4 4 0 0 0 8 0v-2"/><circle cx="19" cy="12" r="2"/>'],['director','Директор','#555b63','<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18m-12 0v2m6-2v2"/>']];
      let opening=false;
      const feedback=node('p','staff-view-feedback','');
      for(const [role,label,color,paths] of defs){
        const choice=button('staff-view-choice','',async()=>{
          if(opening)return;opening=true;feedback.textContent='Открываем панель…';
          try{
            const session=await window.MedsiTutorAdmin.session();
            const response=await fetch('/lab/staff-preview',{method:'POST',headers:{'content-type':'application/json','X-Medsi-Chat-Session':session.token},body:JSON.stringify({profile:role}),cache:'no-store'});
            const result=await response.json();if(!response.ok||!result.ok||!result.token)throw Error(result.message||'Не удалось открыть просмотр.');
            sessionStorage.setItem('medsi_staff_preview_v1',JSON.stringify({...result,returnPath:location.pathname}));
            dialog.close();location.assign(location.pathname+'?staffPreview=1');
          }catch(error){feedback.textContent=error.message||'Не удалось открыть просмотр.';}
          finally{opening=false;}
        });
        choice.style.setProperty('--staff-view-color',color);choice.innerHTML=svg(paths);choice.setAttribute('aria-label',label);choice.title=label;choices.append(choice);
      }
      dialog.append(choices,feedback);dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});document.body.append(dialog);
      eye.onclick=()=>{feedback.textContent='';dialog.showModal();};
    }
    function vacationsFor(day){return (vacationCache.get(day.slice(0,7))||[]).filter(e=>e.occurrenceStart<=day&&e.occurrenceEnd>=day)}
    function eventsFor(day){
      const manual=(cache.get(day.slice(0,7))||[]).filter(event=>event.category!=='vacation'&&event.occurrenceStart<=day&&event.occurrenceEnd>=day);
      const discharges=patients.filter(p=>!p.hidden&&p.discharge===day).map(p=>({id:p.id,category:'discharge',title:'Выписка: '+calendarChildName(p.childName,viewRole()),occurrenceStart:day,occurrenceEnd:day}));
      return [...discharges,...manual].filter(e=>categories[e.category]);
    }
    function eventLabel(event){
      return event.category==='vacation'?(event.staffName||event.title):event.title;
    }
    function eventRow(event,compact=false){
      const [kind,color,paths]=eventIcon(event);
      const row=node('div',compact?'ward-calendar-mini-event':'ward-calendar-event');
      row.style.setProperty('--event-color',color);
      const icon=node('span','ward-calendar-event-icon');icon.innerHTML=svg(paths);
      if(compact){row.append(icon,node('span','',eventLabel(event)));return row}
      const info=node('div','ward-calendar-event-info');
      info.append(node('strong','',eventLabel(event)));
      if(event.category==='vacation'&&event.staffRole)info.append(node('small','',roles.find(([role])=>role===event.staffRole)?.[1]||''));
      if(event.category!=='discharge'){
        if(event.annual)info.append(node('small','','Каждый год'));
        else if(event.occurrenceStart!==event.occurrenceEnd)info.append(node('small','',dateLabel(event.occurrenceStart)+' — '+dateLabel(event.occurrenceEnd)));
      }
      if(event.description)info.append(node('p','ward-calendar-event-description',event.description));
      row.append(icon,info);
      if(event.category!=='discharge'&&event.source!=='group-therapy-disk'&&!previewing()){
        const editButton=button('ward-calendar-edit','',()=>edit(event));editButton.innerHTML=svg('<path d="m14 5 5 5M4 20l4-1 12-12-4-4L4 16Z"/>');editButton.setAttribute('aria-label','Изменить событие');
        row.append(editButton);
      }
      return row;
    }
    function createShiftView(label,getDay,id){
      const root=node('div','ward-shift-section'),panel=node('div','ward-shift-panel'),rows=node('div','ward-shift-rows');
      panel.id=id;panel.hidden=true;panel.append(rows);
      let data=null,editing=false,chosen=null,job=null,target='',busy=false,error='',loadedAt=0;
      const toggle=button('ward-shift-toggle','',()=>{
        const open=panel.hidden;
        smoothHeight(root,()=>{panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));editing=false;chosen=null;render(false)});
        if(open)void refresh(true);
      });
      toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls',id);
      const icon=node('span','ward-shift-icon');icon.innerHTML=svg(icons.people[2]);
      const dots=node('span','ward-shift-dots');dots.setAttribute('aria-hidden','true');
      for(const [role] of visibleRoles)dots.append(node('i','ward-shift-dot ward-shift-'+role));
      toggle.append(icon,node('span','',label),dots,node('span','ward-shift-chevron','›'));root.append(toggle,panel);
      const shiftKinds={
        morning:['08:00','<path d="M3 17h18M5 21h14M7 14a5 5 0 0 1 10 0M12 3v3M4.5 7.5l2 2m11 0 2-2M2 14h3m14 0h3"/>'],
        midday:['11:00','<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/>'],
        evening:['14:00','<path d="M20.5 15.5A9 9 0 0 1 8.5 3.5a9 9 0 1 0 12 12Z"/>'],
        double:['08:00–22:00','']
      };
      const shiftGlyphs=kind=>kind==='double'?svg(shiftKinds.morning[1])+svg(shiftKinds.evening[1]):shiftKinds[kind]?svg(shiftKinds[kind][1]):'';
      const actionIcons={
        add:'<path d="M12 5v14M5 12h14"/>',
        edit:'<path d="m14 5 5 5M4 20l4-1 12-12-4-4L4 16Z"/>',
        remove:'<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6"/>',
        cancel:'<path d="m6 6 12 12M18 6 6 18"/>',
        save:'<path d="m5 12 4 4L19 6"/>'
      };
      function action(kind,title,click){
        const el=button('ward-shift-action ward-shift-action-'+kind,'',e=>{e.stopPropagation();click()});
        el.innerHTML=svg(actionIcons[kind]);el.setAttribute('aria-label',title);el.title=title;el.disabled=busy;return el;
      }
      function render(animate=true){
        const current=data?.day===getDay()?data:null;
        const signature=JSON.stringify([getDay(),current,editing,chosen,busy,error,Boolean(job&&!current)]);
        if(!changed(rows,signature))return;
        const paint=()=>{
        rows.replaceChildren();
        if(!current){if(error)rows.append(node('p','ward-shift-empty',error));else if(job)rows.append(node('p','ward-shift-empty','Загрузка…'));return}
        for(const [role,title] of visibleRoles){
          const row=node('div','ward-shift-row ward-shift-'+role),tags=node('div','ward-shift-tags');
          row.append(node('span','ward-shift-role',title+':'),tags);
          for(const name of current.names[role]||[]){
            const group=node('span','ward-shift-tag-group'),active=chosen?.role===role&&chosen?.name===name;
            const tag=button('ward-shift-tag',name,e=>{e.stopPropagation();if(previewing())return;editing=true;chosen=active?null:{role,name};render()});
            tag.setAttribute('aria-pressed',String(active));tag.disabled=busy;
            const kind=role==='educator'?(current.educatorShifts||[]).find(e=>e.name===name)?.shift:'';
            if(kind&&shiftKinds[kind]){
              const mark=node('span','ward-shift-mark');mark.innerHTML=shiftGlyphs(kind);
              tag.classList.add('ward-shift-tag-timed','ward-shift-kind-'+kind);tag.append(mark);
              tag.title=shiftKinds[kind][0];tag.setAttribute('aria-label',name+', '+shiftKinds[kind][0]);
            }
            group.append(tag);
            if(active){
              group.append(action('edit','Редактировать '+name,()=>editName(role,name)),action('remove','Удалить '+name,()=>void mutate(current,role,name,null)));
            }
            tags.append(group);
          }
          if(!(current.names[role]||[]).length)tags.append(node('span','ward-shift-empty','—'));
          if(editing)row.append(action('add','Добавить: '+title,()=>editName(role,null)));
          rows.append(row);
        }
        if(error)rows.append(node('p','ward-shift-empty',error));
        };
        if(animate){smoothHeight(root,paint);if(!editing&&!busy&&current&&!panel.hidden)fadeContent(rows)}else paint();
      }
      panel.addEventListener('click',e=>{if(previewing()||e.target.closest('button')||busy||!data||data.day!==getDay())return;editing=true;chosen=null;render()});
      document.addEventListener('click',e=>{if(!root.contains(e.target)&&!shiftDialog&&(editing||chosen)){editing=false;chosen=null;render()}});
      async function refresh(useFresh=false){
        const day=getDay();
        if(useFresh&&data?.day===day&&!error&&Date.now()-loadedAt<15000)return;
        if(busy||shiftDialog)return;
        if(job&&target===day)return job;
        target=day;error='';
        if(data?.day!==day){data=null;chosen=null;editing=false}
        const task=Promise.resolve().then(()=>request('/calendar/shift?day='+encodeURIComponent(day))).then(result=>{
          if(target!==day||getDay()!==day)return;
          if(!result.names||result.day!==day)throw Error('Shift unavailable');
          data=result;loadedAt=Date.now();
          if(chosen&&!(data.names[chosen.role]||[]).includes(chosen.name))chosen=null;
        }).catch(()=>{if(target===day&&getDay()===day){error='Не удалось загрузить смену.'}}).finally(()=>{if(job===task)job=null;if(target===day)render()});
        job=task;render();return task;
      }
      async function mutate(snapshot,role,oldName,newName,newShift){
        if(previewing()||busy||!snapshot||snapshot.day!==getDay())return false;
        busy=true;error='';render();
        try{
          if(job)await job;
          if(data?.revision!==snapshot.revision||data?.day!==snapshot.day)throw Error('Список изменился. Повторите действие.');
          const names=Object.fromEntries(roles.map(([key])=>[key,[...((snapshot.plannedNames||snapshot.names)[key]||[])]]));
          if(oldName===null){if(!names[role].includes(newName))names[role].push(newName)}
          else {const index=names[role].indexOf(oldName);if(index<0)throw Error('Сотрудник уже удалён.');if(newName===null)names[role].splice(index,1);else names[role][index]=newName}
          const prior=new Map((snapshot.plannedEducatorShifts||snapshot.educatorShifts||[]).map(e=>[e.name,e.shift]));
          const educatorShifts=names.educator.map(name=>({name,shift:role==='educator'&&name===newName?(newShift??prior.get(oldName)??''):prior.get(name)||''}));
          const saved=await request('/calendar/shift',{body:{day:snapshot.day,revision:snapshot.revision,names,educatorShifts,planned:true}});
          if(saved.day!==snapshot.day||!saved.names)throw Error('Не удалось сохранить.');
          if(getDay()===saved.day){data=saved;chosen=null}
          return true;
        }catch(e){error=e.message||'Не удалось сохранить.';return false}
        finally{busy=false;render()}
      }
      function editName(role,oldName){
        if(previewing()||shiftDialog||form||manualBusy||busy||!data)return;
        const snapshot=data,dialog=node('dialog','ward-calendar-editor ward-shift-name-editor ward-shift-'+role);shiftDialog=dialog;
        const editor=node('form','ward-shift-name-form'),input=node('input');input.type='text';input.required=true;input.maxLength=100;input.value=oldName||'';input.placeholder='Имя сотрудника';input.setAttribute('aria-label','Имя сотрудника');input.autocomplete='off';
        const message=node('p','ward-shift-empty');message.hidden=true;message.setAttribute('role','alert');
        const cancel=action('cancel','Отмена',()=>dialog.close()),save=action('save','Сохранить',()=>{});
        save.type='submit';save.onclick=null;
        const controls=node('div','ward-shift-name-controls');controls.append(input,cancel,save);
        editor.append(controls);
        let selectedShift=role==='educator'?(snapshot.educatorShifts||[]).find(e=>e.name===oldName)?.shift||'':'';
        if(role==='educator'){
          const picker=node('div','ward-shift-kind-picker');picker.setAttribute('role','group');picker.setAttribute('aria-label','Смена');
          const choices=[];
          for(const [kind,[time]] of Object.entries(shiftKinds)){
            const choice=button('ward-shift-kind ward-shift-kind-'+kind,'',()=>{selectedShift=kind;syncKinds()});
            const glyph=node('span','ward-shift-kind-icon');glyph.innerHTML=shiftGlyphs(kind);
            choice.append(glyph,node('small','',time));choice.setAttribute('aria-label',time);choices.push([kind,choice]);picker.append(choice);
          }
          function syncKinds(){for(const [kind,choice] of choices)choice.setAttribute('aria-pressed',String(selectedShift===kind));save.disabled=!selectedShift}
          syncKinds();editor.append(picker);
        }
        editor.append(message);dialog.append(editor);document.body.append(dialog);
        dialog.onclose=()=>{dialog.remove();shiftDialog=null;void refresh()};
        dialog.oncancel=e=>{if(busy)e.preventDefault()};
        editor.onsubmit=async e=>{
          e.preventDefault();const value=input.value.trim();if(!value||busy||(role==='educator'&&!selectedShift))return;
          input.disabled=true;cancel.disabled=true;save.disabled=true;
          if(await mutate(snapshot,role,oldName,value,selectedShift)){dialog.close();return}
          input.disabled=false;cancel.disabled=false;save.disabled=false;message.hidden=false;message.textContent=error;
        };
        dialog.showModal();input.focus();
      }
      return {root,refresh,setOpen:open=>{panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));editing=false;chosen=null;render();if(open)void refresh(true)},show:()=>{panel.hidden=false;toggle.setAttribute('aria-expanded','true');void refresh(true)},
        reset:()=>{data=null;loadedAt=0;editing=false;chosen=null;target='';render();if(!panel.hidden)void refresh()},
        invalidate:async()=>{if(job)await job;editing=false;chosen=null;target='';loadedAt=0;await refresh()},
        refreshIfOpen:()=>{if(!panel.hidden&&!editing)void refresh()},syncDay:()=>{if(!panel.hidden&&data?.day!==getDay()&&target!==getDay())void refresh()}};
    }
    function renderCard(){
      const day=today(),items=eventsFor(day);
      const date=new Date(day+'T00:00:00Z');
      dateNumber.textContent=String(date.getUTCDate());
      dateMonth.textContent=['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'][date.getUTCMonth()];
      weekday.textContent=weekdayLabel(day);
      const error=failed.has(day.slice(0,7)),ready=cache.has(day.slice(0,7))&&patientsReady();
      status.textContent=error?'Не удалось обновить события':items.length?'Сегодня есть события':ready?'Сегодня нет событий':'Загружаем события…';
      calendarToggle.setAttribute('aria-label','События, '+dateLabel(day)+', '+status.textContent);
      const expand=summaryPreference??items.length>0;
      const key=JSON.stringify([day,items,expand,ready,error]);
      if(changed(summary,key)){
        smoothHeight(card,()=>{
          summary.replaceChildren(...items.slice(0,3).map(e=>eventRow(e,true)));
          if(items.length>3)summary.append(node('small','ward-calendar-more','Ещё '+(items.length-3)));
          if(!items.length)summary.append(node('small','ward-calendar-empty',status.textContent));
          summary.hidden=!expand;calendarToggle.setAttribute('aria-expanded',String(expand));
        });
        if(expand)fadeContent(summary);
      }
    }
    function render(){
      if(!opened)return;
      dayShift.syncDay();
      caption.textContent=monthLabel(month);
      if(changed(grid,JSON.stringify([month,selected,today(),cache.get(month),patients]))){
      grid.replaceChildren();
      for(const day of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'])grid.append(node('span','ward-calendar-weekday',day));
      const offset=(new Date(month+'-01T00:00:00Z').getUTCDay()+6)%7;
      for(let i=0;i<offset;i++)grid.append(node('span','ward-calendar-blank'));
      for(let i=1;i<=dayCount(month);i++){
        const day=month+'-'+String(i).padStart(2,'0');
        const cell=button('ward-calendar-cell','',()=>{selected=day;dayShift.show();render()});
        cell.setAttribute('aria-label',dateLabel(day));cell.setAttribute('aria-pressed',String(day===selected));
        if(day===today())cell.dataset.today='1';
        cell.append(node('span','ward-calendar-day-number',i));
        const dots=node('span','ward-calendar-dots');
        for(const color of [...new Set(eventsFor(day).map(e=>eventIcon(e)[1]))].slice(0,5)){
          const dot=node('i');dot.style.background=color;dots.append(dot);
        }
        cell.append(dots);grid.append(cell);
      }
      }
      dateHeading.textContent=dateLabel(selected);
      daySubtitle.textContent=weekdayLabel(selected);
      const events=eventsFor(selected);
      if(changed(entries,JSON.stringify([selected,events,cache.has(month),patientsReady(),previewing()]))){
        smoothHeight(entries,()=>{entries.replaceChildren(...events.map(e=>eventRow(e)));
          if(!events.length)entries.append(node('p','medsi-reports-empty',cache.has(month)&&patientsReady()?'На этот день событий нет':'Загрузка…'));});
        fadeContent(entries);
      }
      const vacations=vacationsFor(selected);
      if(changed(vacationEntries,JSON.stringify([selected,vacations,previewing()]))){
        vacationSection.hidden=!vacations.length;vacationEntries.replaceChildren(...vacations.map(e=>eventRow(e)));
        if(vacations.length)fadeContent(vacationEntries);
      }
      feedback.textContent=failed.has(month)?'Не удалось обновить события. Повторите открытие месяца.':'';
    }
    async function refresh(target){
      if(pending.has(target))return pending.get(target);
      const job=(async()=>{
        try{
          const data=await request('/calendar?month='+encodeURIComponent(target));
          if(!Array.isArray(data.events))throw Error('Calendar unavailable');
          cache.set(target,data.events);vacationCache.set(target,Array.isArray(data.vacations)?data.vacations:[]);failed.delete(target);
          while(cache.size>24){const key=cache.keys().next().value;cache.delete(key);vacationCache.delete(key)}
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
      dayShift.show();render();void refresh(month);
    }
    function open(){
      if(opened)return;activated=true;opened=true;selected=today();month=selected.slice(0,7);
      add.hidden=previewing();addBottom.hidden=previewing();screen.scrollTop=0;
      document.getElementById('frame').inert=true;document.body.dataset.screen='screenCalendar';
      screen.classList.remove('hidden');screen.focus({preventScroll:true});dayShift.show();render();
      void refresh(month);void loadPatients();
    }
    function close(){
      if(shiftDialog)return;
      if(manualBusy)return;
      if(form){form.close();return}
      opened=false;screen.classList.add('hidden');document.getElementById('frame').inert=false;
      document.body.dataset.screen='screenChoose';openCalendar.focus({preventScroll:true});renderCard();void homeShift.invalidate();
    }
    function edit(event){
      if(event?.source==='group-therapy-disk'||previewing()||form||manualBusy)return;
      const dialog=node('dialog','ward-calendar-editor');form=dialog;
      const editor=node('form');editor.append(node('h3','',event?'Изменить событие':'Новое событие'));
      const field=(name,input)=>{const label=node('label','',name);label.append(input);editor.append(label);return input};
      const kind=field('Тип события',node('select'));
      for(const [key,def] of Object.entries(categories))if(key!=='discharge'){
        const option=node('option','',def[0]);option.value=key;kind.append(option);
      }
      kind.value=event?.category||'therapy';
      const name=field('Название',node('input'));name.required=true;name.maxLength=160;name.value=event?.title||'';
      const vacationFields=node('div','ward-vacation-fields');
      const roleSelect=node('select'),staffSelect=node('select');
      const roleLabel=node('label','','Специалист'),staffLabel=node('label','','Сотрудник');
      roleLabel.append(roleSelect);staffLabel.append(staffSelect);vacationFields.append(roleLabel,staffLabel);editor.append(vacationFields);
      const roleNames={nurse:'Медсестра',psychologist:'Психолог',educator:'Воспитатель',night:'Ночной воспитатель',doctor:'Врач'};
      const option=(label,value)=>{const el=node('option','',label);el.value=value;return el};
      roleSelect.append(option('Выбрать специальность',''));
      for(const [role] of visibleRoles)roleSelect.append(option(roleNames[role],role));
      if(event?.staffRole&&!visibleRoles.some(([role])=>role===event.staffRole))roleSelect.append(option(roleNames[event.staffRole],event.staffRole));
      roleSelect.value=event?.staffRole||'';
      let directory=null,directoryJob=null;
      function fillStaff(preferred=''){
        staffSelect.replaceChildren(option(directory?'Выбрать сотрудника':'Загрузка…',''));
        for(const person of directory?.[roleSelect.value]||[])staffSelect.append(option(person,person));
        if(preferred&&![...staffSelect.options].some(o=>o.value===preferred)&&roleSelect.value===event?.staffRole&&preferred===event?.staffName)staffSelect.append(option(preferred,preferred));
        staffSelect.value=preferred;staffSelect.disabled=kind.value!=='vacation'||!directory||!roleSelect.value;
      }
      function loadDirectory(){
        if(directory||directoryJob)return;
        directoryJob=request('/calendar/staff').then(result=>{if(!result.staff)throw Error('Не удалось загрузить сотрудников.');directory=result.staff;fillStaff(event?.staffName||'')})
          .catch(()=>{staffSelect.replaceChildren(option('Не удалось загрузить список',''));staffSelect.disabled=false})
          .finally(()=>{directoryJob=null});
      }
      roleSelect.onchange=()=>fillStaff();
      const description=field('Описание (необязательно)',node('textarea'));
      description.rows=3;description.maxLength=2000;description.value=event?.description||'';description.placeholder='Добавьте детали события';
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
      const dateFields=node('div','ward-calendar-date-fields');
      const startLabel=node('label'),startText=node('span','','Дата'),start=node('input');
      start.type='date';start.required=true;start.value=event?.start||selected;startLabel.append(startText,start);
      const endLabel=node('label'),endText=node('span','','По'),end=node('input');
      end.type='date';end.required=true;end.value=event?.end||selected;endLabel.append(endText,end);
      dateFields.append(startLabel,endLabel);editor.append(dateFields);
      const range=node('input');range.type='checkbox';range.checked=event?.start!==event?.end&&Boolean(event);
      const rangeLabel=node('label','ward-calendar-annual ward-calendar-range');rangeLabel.append(range,document.createTextNode('Несколько дней'));editor.append(rangeLabel);
      const annual=node('input');annual.type='checkbox';annual.checked=Boolean(event?.annual);
      const annualLabel=node('label','ward-calendar-annual');annualLabel.append(annual,document.createTextNode('Повторять ежегодно'));editor.append(annualLabel);
      function sync(){
        const birthday=kind.value==='birthday',vacation=kind.value==='vacation',other=kind.value==='other';
        const multi=vacation||(other&&range.checked);
        annualLabel.hidden=!birthday;rangeLabel.hidden=!other;
        name.parentNode.hidden=vacation;name.disabled=vacation;name.required=!vacation;iconField.hidden=vacation;
        vacationFields.hidden=!vacation;roleSelect.disabled=!vacation;roleSelect.required=vacation;staffSelect.required=vacation;
        staffSelect.disabled=!vacation||!directory||!roleSelect.value;if(vacation)loadDirectory();
        if(!birthday)annual.checked=false;
        startText.textContent=multi?'С':'Дата';endLabel.hidden=!multi;end.disabled=!multi;end.required=multi;end.min=start.value;
        dateFields.classList.toggle('is-range',multi);
        if(!multi||end.value<start.value)end.value=start.value;
      }
      kind.onchange=()=>{sync();updateIcons()};start.onchange=sync;range.onchange=sync;sync();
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
            {id,revision:event?.revision||'',title:kind.value==='vacation'?staffSelect.value:name.value.trim(),description:description.value.trim(),category:kind.value,icon:kind.value==='vacation'?'':chosenIcon,start:start.value,end:end.value,annual:annual.checked,...(kind.value==='vacation'?{staffRole:roleSelect.value,staffName:staffSelect.value}:{})}});
          await Promise.allSettled([...pending.values()]);
          cache.clear();vacationCache.clear();manualBusy=false;dialog.close();
          await Promise.all([...new Set([month,today().slice(0,7)])].map(refresh));
          await Promise.all([homeShift.invalidate(),dayShift.invalidate()]);
        }catch(e){error.textContent=e.message||'Не удалось сохранить событие.'}
        finally{manualBusy=false;save.disabled=false;cancel.disabled=false;if(remove)remove.disabled=false}
      }
      editor.onsubmit=e=>{e.preventDefault();if(kind.value==='vacation'&&(!roleSelect.value||!staffSelect.value)){error.textContent='Выберите сотрудника.';return}if(editor.reportValidity())void send(false)};
      dialog.oncancel=e=>{if(manualBusy)e.preventDefault()};
      dialog.onclose=()=>{dialog.remove();form=null};
      dialog.showModal();
    }
    renderCard();
    setInterval(()=>{
      if(!activated||document.hidden)return;
      if(today()!==lastDay){lastDay=today();summaryPreference=null;homeShift.reset();renderCard();void refresh(lastDay.slice(0,7))}
      if(opened||document.body.dataset.screen==='screenChoose'){
        void refresh(opened?month:today().slice(0,7));void loadPatients();if(opened)dayShift.refreshIfOpen();else homeShift.refreshIfOpen();
      }
    },60000);
    return Object.freeze({warm:()=>{if(!activated&&window.MedsiStaffRole==='doctor')homeShift.show();activated=true;void homeShift.refresh(true);return refresh(today().slice(0,7))},setPatients:rows=>{patients=Array.isArray(rows)?rows:[];renderCard();render()}});
  }
  window.MedsiWardCalendar=Object.freeze({mount});
})();
