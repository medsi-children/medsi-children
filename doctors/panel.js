(() => {
  'use strict';
  const id=name=>document.getElementById(name);
  const hidden=(name,value)=>id(name).classList.toggle('hidden',value);
  const node=(tag,className,text)=>{
    const element=document.createElement(tag);
    if(className)element.className=className;
    if(text)element.textContent=text;
    return element;
  };
  const entry=new URLSearchParams(location.search);
  const fromTutors=entry.get('view')==='patients'&&entry.get('from')==='tutors';
  const embedded=fromTutors&&entry.get('embedded')==='1'&&window.parent!==window;
  function patientEntryReady(){
    document.documentElement.removeAttribute('data-patient-entry');
    if(embedded)window.parent.postMessage('medsi-patients-ready',location.origin);
  }
  function leavePatientEntry(){
    if(embedded)window.parent.postMessage('medsi-patients-close',location.origin);
    else location.replace('/tutors');
  }
  let screen='screenChoose';
  const titles={screenChoose:'Медси Бот',screenPhones:'Телефоны родителей',screenPatients:'Список пациентов',screenTherapy:'Психотерапия'};
  function setStatus(name,message){
    id(name).textContent=message;
    hidden(name,!message);
  }
  function show(name){
    const returningFromPatients=screen==='screenPatients' && name==='screenChoose';
    if(document.activeElement?.matches('input,textarea'))document.activeElement.blur();
    screen=name;
    Object.keys(titles).forEach(key=>hidden(key,key!==name));
    document.body.dataset.screen=name;
    id('frame').classList.toggle('choose-mode',name==='screenChoose');
    id('title').textContent=titles[name];
    id('meta').textContent=name==='screenPhones'?'Здесь можно быстро скопировать номер или позвонить.':name==='screenTherapy'?'Вставьте отчёт по групповой терапии.':'';
    hidden('meta',!id('meta').textContent);
    id('doctorWorkspace').inert=name==='screenPatients';
    if(name==='screenPatients'){
      id('screenPatients').scrollTop=0;
      id('screenPatients').focus({preventScroll:true});
    }else if(returningFromPatients){
      id('doctorPatients').focus({preventScroll:true});
    }
    window.scrollTo(0,0);
  }
  // Use the same signed educator worker session as the chat and reports.
  // The saved login token is only needed to renew an absent/rejected session.
  let renewedSession=null,renewingSession=null;
  function stored(key){try{return localStorage.getItem(key)||''}catch{return ''}}
  function educatorToken(){
    try{
      const session=renewedSession||JSON.parse(stored('medsi_d1_educator_session_v1')||'null');
      return session?.token&&Number(session.expiresAt)>Date.now()+30000?session.token:'';
    }catch{return ''}
  }
  function requestTimeout(ms){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),ms);
    return {signal:controller.signal,clear:()=>clearTimeout(timer)};
  }
  async function renewEducator(){
    if(renewingSession)return renewingSession;
    renewingSession=(async()=>{
      const saved=stored('medsi_tutor_session_v1');
      if(!saved)throw Object.assign(new Error('Сохранённый вход недоступен. Вернитесь в панель воспитателей.'),{status:401});
      const deadline=requestTimeout(22000);
      try{
        const response=await fetch('/__session/api',{method:'POST',cache:'no-store',signal:deadline.signal,
          headers:{'content-type':'text/plain;charset=UTF-8'},
          body:JSON.stringify({action:'api',method:'verifyTutorSession',args:[saved]})});
        const envelope=await response.json().catch(()=>null);
        if(!response.ok||!envelope?.ok)throw Object.assign(new Error('Не удалось проверить сохранённый вход.'),{status:response.status});
        const result=envelope.result;
        const session=result?.d1Session||result?.session||(result?.token?result:null);
        if(result?.ok===false||!session?.token||Number(session.expiresAt)<=Date.now())
          throw Object.assign(new Error('Сохранённый вход недоступен. Вернитесь в панель воспитателей.'),{status:401});
        renewedSession=session;
        // Do not recreate a logged-out session if storage changed during renewal.
        if(stored('medsi_tutor_session_v1')===saved){
          try{localStorage.setItem('medsi_d1_educator_session_v1',JSON.stringify(session))}catch{}
        }else throw Object.assign(new Error('Сохранённый вход завершился.'),{status:401});
        return session.token;
      }finally{deadline.clear()}
    })().finally(()=>{renewingSession=null});
    return renewingSession;
  }
  function educatorPath(path){
    if(path==='/session')return '/educator-session';
    if(path==='/patients'||path.startsWith('/patients?'))
      return '/educator-patients'+path.slice('/patients'.length);
    return null;
  }
  async function request(path,{body,signal}={}){
    const endpoint=fromTutors?educatorPath(path):path;
    if(fromTutors&&(!endpoint||body))throw new Error('Действие недоступно.');
    let token=fromTutors?(educatorToken()||await renewEducator()):'';
    for(let attempt=0;attempt<(fromTutors?2:1);attempt++){
      const headers=fromTutors?{'X-Medsi-Chat-Session':token}:
        body?{'content-type':'application/json'}:{};
      const deadline=signal?null:requestTimeout(18000);
      let response,data;
      try{
        response=await fetch('/doctors/api'+endpoint,{
          method:body?'POST':'GET',cache:'no-store',
          signal:signal||deadline.signal,headers,
          ...(body?{body:JSON.stringify(body)}:{})
        });
        data=await response.json().catch(()=>null);
      }finally{deadline?.clear()}
      if(fromTutors&&response.status===401&&attempt===0){token=await renewEducator();continue}
      if(!fromTutors&&response.status===401&&!['/session','/login'].includes(path))location.reload();
      if(!response.ok||!data?.ok)
        throw Object.assign(new Error(data?.message||'Сервис временно недоступен.'),{status:response.status});
      return data;
    }
  }
  window.MedsiDoctors={request};
  async function enter(){
    if(fromTutors){
      id('patientBack').setAttribute('aria-label','В панель воспитателей');
      // The list and its error/empty state are prepared before any reveal.
      await loadPatients();
      hidden('tutorAuthGate',true);
      hidden('doctorWorkspace',false);
      show('screenPatients');
      patientEntryReady();
    }else{
      hidden('tutorAuthGate',true);
      hidden('doctorWorkspace',false);
      show('screenChoose');
      setTimeout(()=>loadPatients(true),400);
    }
  }
  async function restore(){
    try{await request('/session');await enter();}
    catch(error){
      if(fromTutors){
        hidden('authForm',true);
        id('authCheckingText').textContent=error.status===401?
          'Не удалось подтвердить сохранённый вход. Вернитесь в панель воспитателей.':
          'Список пациентов временно недоступен.';
        hidden('authRetry',false);
        hidden('patientEntryBack',false);
        id('authChecking').querySelector('.boot-spinner').classList.add('hidden');
        patientEntryReady();
        return;
      }
      if(error.status===401){hidden('authChecking',true);hidden('authForm',false);return;}
      id('authCheckingText').textContent='Панель временно недоступна.';
      hidden('authRetry',false);
      id('authChecking').querySelector('.boot-spinner').classList.add('hidden');
    }
  }
  id('authForm').onsubmit=async event=>{
    event.preventDefault();
    if(fromTutors)return;
    const button=id('tutorLoginBtn');
    if(button.disabled)return;
    const login=id('tutorLogin').value.trim(),password=id('tutorPassword').value;
    if(!login||!password){setStatus('tutorAuthError','Введите логин и пароль.');return;}
    button.disabled=true;button.textContent='Проверяем…';
    setStatus('tutorAuthError','');
    try{await request('/login',{body:{login,password}});id('tutorPassword').value='';enter();}
    catch(error){setStatus('tutorAuthError',error.message);}
    finally{button.disabled=false;button.textContent='Войти в систему';}
  };

  const launcher=document.querySelector('#medsiAssistantLogo .medsi-bot-launcher');
  const character=launcher.querySelector('.medsi-character');
  let pointerActiveUntil=0;
  function setGaze(x,y){
    const size=238;
    character.style.setProperty('--gaze-x',Math.max(-size*.055,Math.min(size*.055,x-size*.055))+'px');
    character.style.setProperty('--gaze-y',Math.max(-size*.065,Math.min(size*.055,y+size*.025))+'px');
  }
  launcher.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse')return;
    const b=launcher.getBoundingClientRect();
    setGaze(Math.max(-23.8,Math.min(23.8,(event.clientX-b.left-b.width/2)/b.width*59.5)),
      Math.max(-19.04,Math.min(19.04,(event.clientY-b.top-b.height/2)/b.height*59.5)));
    pointerActiveUntil=Date.now()+1600;
  },{passive:true});
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)setInterval(()=>{
    if(screen==='screenChoose' && Date.now()>=pointerActiveUntil)
      setGaze(238*(.025+(Math.random()-.5)*.09),238*(-.04+(Math.random()-.5)*.07));
  },2200);
  setGaze(238*.10,238*-.08);

  const normalize=value=>String(value||'').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
  const phoneText=phone=>phone.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/,'+7 ($1) $2-$3-$4');
  const phoneLink=phone=>{
    const link=node('a','',phoneText(phone));
    link.href='tel:'+phone;
    return link;
  };
  let phones=[];
  const patientPanel=window.MedsiPatients.mount({request,canEdit:!fromTutors});
  const loadPatients=patientPanel.loadPatients;
  function renderPhones(){
    const value=normalize(id('phoneSearch').value);
    const rows=phones.flatMap(patient=>patient.parents.map(parent=>({...parent,childName:patient.childName})));
    const cards=rows.filter(row=>normalize([row.childName,row.parentName,row.phone].join(' ')).includes(value)).map((row,index)=>{
      const card=node('div','phone-card card-enter');
      card.style.animationDelay=Math.min(index*24,160)+'ms';
      const meta=node('div','phone-card-meta');
      meta.append(node('div','',[row.relationship||'Родитель',row.parentName].filter(Boolean).join(' ')),
        node('div','phone-number-strong','Телефон: '+phoneText(row.phone)));
      const actions=node('div','phone-card-actions');
      actions.append(phoneLink(row.phone));
      card.append(node('div','phone-card-title',row.childName||'Без имени ребёнка'),meta,actions);
      return card;
    });
    id('phonesList').replaceChildren(...(cards.length?cards:[node('p','','Контактов нет.')]));
  }
  id('doctorPatients').onclick=()=>{show('screenPatients');loadPatients(patientPanel.hasData());};
  setInterval(()=>{
    if(screen==='screenPatients')loadPatients(true);
  },30000);
  id('btnParentPhones').onclick=async()=>{
    show('screenPhones');
    const spinner=node('div','phone-mini-loader');spinner.setAttribute('aria-label','Загрузка');
    id('phonesList').replaceChildren(spinner);
    setStatus('phonesError','');
    try{phones=(await request('/phones')).patients;renderPhones();}
    catch(error){id('phonesList').textContent='';setStatus('phonesError',error.message);}
  };
  id('phoneSearch').oninput=renderPhones;
  id('btnPsychology').onclick=()=>{
    if(!id('therapyDone').classList.contains('hidden')){
      id('therapyText').value='';hidden('therapyDone',true);hidden('therapyForm',false);
    }
    show('screenTherapy');
  };
  document.querySelectorAll('[data-home]').forEach(button=>{
    button.onclick=()=>{
      if(fromTutors&&button.id==='patientBack'){leavePatientEntry();return}
      show('screenChoose');
    };
  });
  let attempt;
  id('therapyForm').onsubmit=async event=>{
    event.preventDefault();
    const text=id('therapyText').value;
    const button=id('therapySend');
    if(!text.trim() || button.disabled)return;
    if(attempt?.text!==text)attempt={text,submissionId:'report_'+crypto.randomUUID().replace(/-/g,'')};
    button.disabled=true;button.textContent='Отправляем…';
    setStatus('therapyError','');
    try{
      const receipt=await request('/psychology',{body:attempt});
      if(!receipt.accepted || receipt.submissionId!==attempt.submissionId)throw new Error('No receipt');
      attempt=null;
      hidden('therapyForm',true);hidden('therapyDone',false);
      if(screen==='screenTherapy'){
        id('title').textContent='Готово';id('meta').textContent='Отчёт сохранён. Можно закрыть приложение.';
      }
    }catch{
      setStatus('therapyError','Сохранение не подтверждено. При повторной отправке этого текста используется тот же номер операции.');
    }finally{button.disabled=false;button.textContent='Отправить';}
  };
  id('therapyAgain').onclick=()=>{
    attempt=null;id('therapyText').value='';
    hidden('therapyDone',true);hidden('therapyForm',false);show('screenChoose');
  };
  if(fromTutors){
    id('patientEntryBack').onclick=leavePatientEntry;
    hidden('authForm',true);
    hidden('patientEntryBack',false);
    id('tutorAuthGate').querySelector('.auth-subtitle').textContent='Список пациентов';
  }
  restore();
})();
