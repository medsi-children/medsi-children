(()=>{
  'use strict';
  const role=window.MedsiStaffRole||'educator',permissions=window.MedsiStaffPermissions;
  if(!permissions.can(role,'archive')&&!permissions.can(role,'therapyView'))return;
  const make=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!=null)n.textContent=value;return n};
  const action=(label,fn)=>{const b=make('button','staff-report-action',label);b.type='button';b.onclick=fn;return b};
  const dialog=make('dialog','staff-report-dialog'),dayDialog=make('dialog','staff-report-day-dialog');
  const header=make('header'),back=make('button','staff-report-back','←'),title=make('h2','', 'История отчётов'),subtitle=make('p','staff-report-subtitle'),body=make('div','report-history-list');
  back.type='button';back.setAttribute('aria-label','Назад');header.append(back,title);dialog.append(header,subtitle,body);
  const dayHead=make('div','report-history-modal-head'),dayTitle=make('h2'),dayBody=make('div','report-history-day-reports');
  dayHead.append(make('span','report-history-kind','Отчёт за день'),dayTitle);dayDialog.append(dayHead,dayBody,action('Закрыть',()=>dayDialog.close()));
  dialog.setAttribute('aria-label','Отчёты');dayDialog.setAttribute('aria-label','Отчёт за выбранную дату');document.body.append(dialog,dayDialog);
  const $=id=>id==='reportHistoryList'?body:null;
  let reportHistoryByDate={},reportHistoryMonth=0,reportHistoryMinMonth=0,reportHistoryMaxMonth=0,selectedHistoryDate='',run=0,backAction=null;
  const copyText=async(text,button)=>{try{await navigator.clipboard.writeText(text);button.title='Скопировано'}catch(_){button.title='Не удалось скопировать'}};
  const historyCopyIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"></rect><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"></path></svg>';
  const historySunIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5"></circle><path d="M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M19.1 4.9l-1.6 1.6M6.5 17.5l-1.6 1.6"></path></svg>';
  const historyMoonIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 15.1A8.2 8.2 0 0 1 8.9 4.6 8.2 8.2 0 1 0 19.4 15.1Z"></path></svg>';
  const historyTherapyIcon='<img src="/chat-overlay/assets/twemoji/1f9e0.svg" alt="" aria-hidden="true">';
  function historyDateParts(value){const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||''));if(!match)return null;const year=Number(match[1]),month=Number(match[2])-1,day=Number(match[3]);if(month<0||month>11||day<1||day>new Date(year,month+1,0).getDate())return null;return{year,month,day}}
  function historyDateLabel(value){const parts=historyDateParts(value);if(!parts)return String(value||'');return new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'}).format(new Date(parts.year,parts.month,parts.day))}
  function historyMonthLabel(year,month){const label=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'}).format(new Date(year,month,1)).replace(/\s*г\.$/,'');return label.charAt(0).toUpperCase()+label.slice(1)}
  function historyDateKey(year,month,day){return year+'-'+String(month+1).padStart(2,'0')+'-'+String(day).padStart(2,'0')}
  function historyKindMeta(kind){if(kind==='morning')return{label:'Утренний отчёт',icon:historySunIcon,order:0};if(kind==='evening')return{label:'Вечерний отчёт',icon:historyMoonIcon,order:2};return{label:'Психотерапия',icon:historyTherapyIcon,order:1}}
  function makeHistoryReportSection(report){const meta=historyKindMeta(report.kind),section=document.createElement('section');section.className='report-history-day-report';const head=document.createElement('div');head.className='report-history-day-head';const label=document.createElement('div');label.className='report-history-day-kind';label.innerHTML=meta.icon+'<span>'+meta.label+'</span>';const copy=document.createElement('button');copy.type='button';copy.className='report-copy-btn';copy.setAttribute('aria-label','Скопировать отчёт');copy.title='Скопировать отчёт';copy.innerHTML=historyCopyIcon;const text=document.createElement('div');text.className='report-history-day-text';if(report.kind==='psychology'&&window.MedsiPsychologyFormatter&&typeof MedsiPsychologyFormatter.render==='function')MedsiPsychologyFormatter.render(text,String(report.text||''));else text.textContent=String(report.text||'');copy.onclick=()=>copyText(report.text||'',copy);head.append(label,copy);section.append(head);if(report.parentLabel)section.append(make('p','staff-report-date',report.parentLabel));section.append(text);return section}
  function renderReportCalendar(){const list=$('reportHistoryList'),year=Math.floor(reportHistoryMonth/12),month=((reportHistoryMonth%12)+12)%12;list.innerHTML='';const calendar=document.createElement('div');calendar.className='report-calendar';const nav=document.createElement('div');nav.className='report-calendar-nav';const previous=document.createElement('button'),next=document.createElement('button'),title=document.createElement('div');previous.type=next.type='button';previous.className=next.className='report-calendar-arrow';previous.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"></path></svg>';next.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"></path></svg>';previous.setAttribute('aria-label','Предыдущий месяц');next.setAttribute('aria-label','Следующий месяц');previous.disabled=reportHistoryMonth<=reportHistoryMinMonth;next.disabled=reportHistoryMonth>=reportHistoryMaxMonth;previous.onclick=()=>{reportHistoryMonth--;selectedHistoryDate='';renderReportCalendar()};next.onclick=()=>{reportHistoryMonth++;selectedHistoryDate='';renderReportCalendar()};title.className='report-calendar-title';title.textContent=historyMonthLabel(year,month);nav.append(previous,title,next);const weekdays=document.createElement('div');weekdays.className='report-calendar-weekdays';['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].forEach(value=>{const day=document.createElement('span');day.textContent=value;weekdays.appendChild(day)});const grid=document.createElement('div');grid.className='report-calendar-grid';const offset=(new Date(year,month,1).getDay()+6)%7,days=new Date(year,month+1,0).getDate(),total=Math.ceil((offset+days)/7)*7;for(let index=0;index<total;index++){if(index<offset||index>=offset+days){const blank=document.createElement('span');blank.className='report-calendar-blank';grid.appendChild(blank);continue}const number=index-offset+1,key=historyDateKey(year,month,number),reports=reportHistoryByDate[key]||[],hasMorning=reports.some(report=>report.kind==='morning'),hasEvening=reports.some(report=>report.kind==='evening'),hasPsychology=reports.some(report=>report.kind==='psychology'),day=document.createElement('button');day.type='button';day.className='report-calendar-day'+(reports.length?' has-reports':'')+(selectedHistoryDate===key?' is-selected':'');day.disabled=!reports.length;const types=[hasMorning?'утренний':'',hasPsychology?'психотерапия':'',hasEvening?'вечерний':''].filter(Boolean);day.setAttribute('aria-label',historyDateLabel(key)+(types.length?', '+types.join(', '):', отчётов нет'));const numberEl=document.createElement('span');numberEl.className='report-calendar-number';numberEl.textContent=String(number);const marks=document.createElement('span');marks.className='report-calendar-marks';if(hasMorning)marks.insertAdjacentHTML('beforeend',historySunIcon);if(hasPsychology)marks.insertAdjacentHTML('beforeend',historyTherapyIcon);if(hasEvening)marks.insertAdjacentHTML('beforeend',historyMoonIcon);day.append(numberEl,marks);if(reports.length)day.onclick=()=>openHistoryDay(key);grid.appendChild(day)}calendar.append(nav,weekdays,grid);list.appendChild(calendar)}
  function openHistoryDay(date){
    const reports=(reportHistoryByDate[date]||[]).slice().sort((a,b)=>historyKindMeta(a.kind).order-historyKindMeta(b.kind).order);
    if(!reports.length)return;selectedHistoryDate=date;dayTitle.textContent=historyDateLabel(date);dayBody.replaceChildren(...reports.map(makeHistoryReportSection));dayDialog.showModal();renderReportCalendar();
  }
  function renderHistory(reports,kinds){
    reportHistoryByDate={};selectedHistoryDate='';const months=[];
    for(const report of reports||[]){const parts=historyDateParts(report?.reportDate);if(!parts||!kinds.includes(report.kind))continue;const date=historyDateKey(parts.year,parts.month,parts.day);(reportHistoryByDate[date]||=[]).push(report);months.push(parts.year*12+parts.month)}
    if(!months.length){body.replaceChildren(make('div','report-history-empty','Сохранённых отчётов пока нет.'));return}
    reportHistoryMinMonth=Math.min(...months);reportHistoryMaxMonth=Math.max(...months);reportHistoryMonth=reportHistoryMaxMonth;renderReportCalendar();
  }
  // GETs are safe to retry. Never repeat a report edit automatically.
  async function request(path,method='GET',payload){
    const read=method==='GET',attempts=read?3:1;
    const unavailable=()=>Error('Не удалось загрузить отчёты. Проверьте подключение и повторите попытку.');
    for(let i=0;i<attempts;i++){
      let session;
      try{session=await window.MedsiTutorAdmin.session()}catch(_){throw Error('Не удалось подтвердить вход. Обновите страницу и повторите попытку.')}
      let response,data,interrupted=false;
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),12000);
      try{
        response=await fetch(path,{method,signal:controller.signal,headers:{'X-Medsi-Chat-Session':session.token,...(payload?{'content-type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{}),cache:'no-store'});
        try{data=await response.json()}catch(_){interrupted=true}
      }catch(_){interrupted=true}
      finally{clearTimeout(timer)}
      const status=response?.status||0;
      if(status===401)throw Error('Требуется повторный вход в систему.');
      if(status===403)throw Error('Недостаточно прав.');
      if(response?.ok&&data?.ok===true)return data;
      const transient=!response||status===408||status===425||status===429||status>=500||(response.ok&&(interrupted||!data||typeof data.ok!=='boolean'));
      if(read&&transient&&i+1<attempts){await new Promise(resolve=>setTimeout(resolve,350*(i+1)));continue}
      if(!read&&transient)throw Error('Сохранение не подтверждено. Повторите попытку.');
      if(transient||interrupted)throw unavailable();
      throw Error(data?.message||'Не удалось загрузить отчёты.');
    }
    throw unavailable();
  }
  function show(heading,sub,onBack=null){
    if(dayDialog.open)dayDialog.close();
    if(!dialog.open)dialog.showModal();dialog.scrollTop=0;title.textContent=heading;subtitle.textContent=sub||'';subtitle.hidden=!sub;backAction=onBack;
    body.replaceChildren(make('div','report-history-empty','Загружаем отчёты…'));return ++run;
  }
  function fail(error,id,retry){if(id!==run||!dialog.open)return;body.replaceChildren(make('div','report-history-empty',error?.message||'Не удалось загрузить отчёты.'));if(retry)body.append(action('Повторить',()=>{if(id===run&&dialog.open)retry()}))}
  back.onclick=()=>{if(backAction)backAction();else dialog.close()};
  dialog.addEventListener('cancel',e=>{if(backAction){e.preventDefault();backAction()}});
  dialog.addEventListener('close',()=>{run++;backAction=null;reportHistoryByDate={};body.replaceChildren();if(dayDialog.open)dayDialog.close()});
  dayDialog.addEventListener('close',()=>{dayBody.replaceChildren()});
  function mergeChildHistory(snapshots){
    const byPeriod=new Map();
    for(const {parent,reports} of snapshots)for(const report of reports){
      const key=JSON.stringify([report.reportDate,report.kind]);
      if(!byPeriod.has(key))byPeriod.set(key,new Map());
      const versions=byPeriod.get(key),text=String(report.text||'');
      if(!versions.has(text))versions.set(text,{...report,parents:new Set()});
      versions.get(text).parents.add(String(parent.parentName||parent.phone||'Родитель'));
    }
    return [...byPeriod.values()].flatMap(versions=>[...versions.values()].map(({parents,...report})=>({...report,parentLabel:versions.size>1?[...parents].join(' · '):''})));
  }
  async function openChild({childId,phone10,childName,parentName,parents}){
    if(!permissions.can(role,'archive'))return;
    const id=show('История отчётов',[childName,parentName].filter(Boolean).join(' · '));
    try{
      const recipients=Array.isArray(parents)&&parents.length?parents:[{phone10,parentName}];
      const snapshots=await Promise.all(recipients.map(async parent=>({parent,reports:(await request('/lab/staff/child-report-history?'+new URLSearchParams({childId,phone10:parent.phone10}))).reports||[]})));
      if(id===run&&dialog.open)renderHistory(mergeChildHistory(snapshots),['morning','evening']);
    }catch(error){fail(error,id,()=>openChild({childId,phone10,childName,parentName,parents}))}
  }
  async function openTherapy(onSubmit){
    if(!permissions.can(role,'therapyView'))return;
    const id=show('Групповая терапия','');
    try{
      const data=await request('/lab/staff/therapy/current');if(id!==run||!dialog.open)return;
      const report=data.report;body.replaceChildren();
      if(report?.text){
        body.append(make('p','staff-report-date',historyDateLabel(report.reportDate)));
        const content=make('div','staff-therapy-text');body.append(content);
        if(window.MedsiPsychologyFormatter?.render)window.MedsiPsychologyFormatter.render(content,report.text);else content.textContent=report.text;
      }else body.append(make('div','report-history-empty','Отчёта по групповой терапии пока нет.'));
      body.append(action('История отчётов',()=>openTherapyHistory(onSubmit)));
      if(permissions.canSubmitReport(role,'psychology'))body.append(action('Отправить отчёт',()=>{dialog.close();onSubmit?.()}));
      if(report?.publicationId&&permissions.canEditReport(role,'psychology'))body.append(action('Редактировать текущий отчёт',()=>editTherapy(report,onSubmit)));
    }catch(error){fail(error,id,()=>openTherapy(onSubmit))}
  }
  async function openTherapyHistory(onSubmit){
    const id=show('Групповая терапия','История отчётов',()=>openTherapy(onSubmit));
    try{const result=await request('/lab/staff/therapy/history');if(id===run&&dialog.open)renderHistory(result.reports,['psychology'])}catch(error){fail(error,id,()=>openTherapyHistory(onSubmit))}
  }
  function editTherapy(report,onSubmit){
    if(!permissions.canEditReport(role,'psychology'))return;
    const id=show('Редактировать отчёт','Групповая терапия',()=>openTherapy(onSubmit));
    const input=make('textarea','staff-report-edit');input.value=report.rawText||report.text;input.setAttribute('aria-label','Текст отчёта');
    const feedback=make('p','staff-report-date'),submissionId=window.crypto.randomUUID();
    const save=action('Сохранить',async()=>{
      if(!input.value.trim()||save.disabled)return;
      save.disabled=true;feedback.textContent='';
      try{const result=await request('/lab/admin/reports/raw','POST',{kind:'psychology',text:input.value,publicationId:report.publicationId,submissionId,clarification:null});
        if(!['published','duplicate'].includes(result.status))throw Error('Отчёт изменился. Откройте его заново.');
        if(id===run&&dialog.open)await openTherapy(onSubmit);
      }catch(error){if(id===run)feedback.textContent=error.message}finally{save.disabled=false}
    });
    body.replaceChildren(input,save,feedback);
  }
  window.MedsiStaffReportHistory=Object.freeze({openChild,openTherapy});
})();
