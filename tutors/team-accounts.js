(()=>{
  'use strict';
  if(!window.MedsiStaffPermissions.can(window.MedsiStaffRole,'accounts'))return;
  const trigger=document.getElementById('staffAccountsOpen');if(!trigger)return;
  trigger.hidden=false;
  const names={educator:'Воспитатели',doctor:'Врачи',psychologist:'Психологи',director:'Директор',administrator:'Администратор'};
  const dialog=document.createElement('dialog');dialog.className='staff-accounts-dialog';dialog.setAttribute('aria-labelledby','staffAccountsTitle');
  dialog.innerHTML=`
    <header class="staff-accounts-header"><h2 id="staffAccountsTitle">Сотрудники</h2><button type="button" class="staff-accounts-close" aria-label="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
    <div class="staff-role-picker" hidden><label for="staffRoleSelect" class="staff-field-label">Профиль</label><div class="staff-role-select-wrap"><select id="staffRoleSelect" class="staff-role-select"></select><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></div></div>
    <div class="staff-accounts-list"></div>
    <p class="staff-accounts-status" role="status" aria-live="polite"></p>
    <details class="staff-accounts-legacy" hidden><summary>Дополнительные настройки<span class="staff-accounts-chevron" aria-hidden="true">⌄</span></summary><div class="staff-legacy-content"><strong>Ранее выданные доступы</strong><p></p><button type="button" class="staff-accounts-revoke">Отозвать старые сессии</button></div></details>`;
  document.body.append(dialog);
  const picker=dialog.querySelector('.staff-role-picker'),select=dialog.querySelector('.staff-role-select'),list=dialog.querySelector('.staff-accounts-list'),status=dialog.querySelector('.staff-accounts-status'),legacy=dialog.querySelector('.staff-accounts-legacy'),revoke=dialog.querySelector('.staff-accounts-revoke');
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n};
  let profiles=[],selected='',dirty=()=>false,busy=false,generation=0;
  async function call(method,args=[]){
    const session=await window.MedsiTutorAdmin.session();
    const response=await fetch('/__session/api',{method:'POST',headers:{'content-type':'text/plain;charset=UTF-8'},body:JSON.stringify({action:'api',method,args:[session.token,...args]}),cache:'no-store'});
    const data=await response.json();if(!response.ok||!data.ok||!data.result?.ok)throw Error(data.message||'Не удалось выполнить операцию.');return data.result;
  }
  function field(title,input,hint){
    const label=el('label','staff-account-field');
    label.append(el('span','staff-field-label',title),input);
    if(hint)label.append(el('small','staff-field-hint',hint));
    return label;
  }
  function renderProfile(){
    list.replaceChildren();dirty=()=>false;
    const item=profiles.find(p=>p.profile===selected);if(!item)return;
    const form=el('form','staff-account-form'),heading=el('strong','staff-account-name',names[item.profile]||item.profile);
    const indicator=el('span','staff-account-state'),top=el('div','staff-account-top');
    top.append(heading,indicator);
    const login=el('input');login.type='text';login.value=item.login;login.placeholder='Введите логин';login.autocomplete='off';login.required=true;login.maxLength=100;login.setAttribute('aria-label','Логин: '+heading.textContent);
    login.spellcheck=false;login.setAttribute('autocapitalize','none');
    const password=el('input');password.type='password';password.placeholder=item.login?'Оставить без изменений':'Введите пароль';password.autocomplete='new-password';password.required=!item.login;password.minLength=12;password.maxLength=256;password.setAttribute('aria-label','Пароль: '+heading.textContent);
    const enable=el('label','staff-account-enabled'),enableText=el('span','staff-account-access-copy'),check=el('input','staff-access-input');
    check.type='checkbox';check.setAttribute('role','switch');check.setAttribute('aria-label','Разрешить доступ');check.checked=item.login?item.enabled:true;
    const track=el('span','staff-access-track');track.setAttribute('aria-hidden','true');
    const accessHint=el('small','staff-field-hint');
    enableText.append(el('strong','','Доступ'),accessHint);enable.append(enableText,check,track);
    function state(){
      indicator.classList.toggle('is-enabled',Boolean(item.login&&item.enabled));
      indicator.textContent=!item.login?'Не настроен':item.enabled?'Активен':'Отключён';
      accessHint.textContent=check.checked?'Вход разрешён':'Вход отключён';
    }
    state();check.addEventListener('change',state);
    const save=el('button','staff-account-save','Сохранить');save.type='submit';
    form.append(top,field('Логин',login),field('Новый пароль',password,'Не менее 12 символов'),enable,save);
    const initialEnabled=check.checked;
    dirty=()=>login.value!==item.login||Boolean(password.value)||check.checked!==initialEnabled;
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      if(item.login&&!confirm('Сохранить профиль? Его активные сессии будут завершены.'))return;
      const requestGeneration=generation;
      busy=true;select.disabled=true;login.disabled=true;password.disabled=true;check.disabled=true;save.disabled=true;revoke.disabled=true;
      status.textContent='Сохранение…';
      try{
        await call('teamProfileSave',[{profile:item.profile,login:login.value,password:password.value,enabled:check.checked}]);
        password.value='';
        if(requestGeneration!==generation||!dialog.open)return;
        // Never keep a submitted password in the profile model.
        item.login=login.value.trim();item.enabled=check.checked;
        status.textContent='Изменения сохранены.';
        try{const data=await call('teamProfiles');if(requestGeneration===generation&&dialog.open)render(data,item.profile)}
        catch{if(requestGeneration===generation&&dialog.open){renderProfile();status.textContent='Изменения сохранены. Обновите список при следующем открытии.';}}
      }catch(err){if(requestGeneration===generation&&dialog.open)status.textContent=err.message}
      finally{if(requestGeneration===generation){busy=false;select.disabled=false;login.disabled=false;password.disabled=false;check.disabled=false;save.disabled=false;revoke.disabled=legacy.dataset.canRevoke!=='1';}}
    };
    list.append(form);
  }
  function render(data,preferred=selected){
    profiles=data.profiles.map(({profile,login,enabled})=>({profile,login,enabled}));
    selected=profiles.some(p=>p.profile===preferred)?preferred:profiles[0]?.profile||'';
    select.replaceChildren();
    for(const item of profiles){const option=el('option','',names[item.profile]||item.profile);option.value=item.profile;select.append(option)}
    select.value=selected;picker.hidden=!profiles.length;renderProfile();
    legacy.hidden=false;
    legacy.querySelector('p').textContent=data.legacyEnabled?(data.legacyCaptured?'Ранее выданные доступы остаются действительными.':'Ранее выданные доступы ещё действуют.'):'Старые сессии отозваны.';
    const canRevoke=Boolean(data.legacyEnabled&&data.reserveConfigured);
    legacy.dataset.canRevoke=canRevoke?'1':'0';revoke.disabled=busy||!canRevoke;
    if(data.legacyEnabled&&!data.reserveConfigured)legacy.querySelector('p').textContent+=' Для отзыва необходим резервный доступ администратора.';
  }
  async function load(requestGeneration){
    try{const data=await call('teamProfiles');if(requestGeneration===generation&&dialog.open){render(data);status.textContent=''}}
    catch(err){if(requestGeneration===generation&&dialog.open)status.textContent=err.message}
  }
  select.onchange=()=>{
    if(busy){select.value=selected;return}
    if(dirty()&&!confirm('Переключить профиль без сохранения изменений?')){select.value=selected;return}
    selected=select.value;status.textContent='';renderProfile();
  };
  function close(){if(busy)return;if(dirty()&&!confirm('Закрыть без сохранения изменений?'))return;dialog.close()}
  trigger.onclick=()=>{
    if(document.documentElement.dataset.staffView||dialog.open)return;
    generation++;profiles=[];selected='';dirty=()=>false;busy=false;
    list.replaceChildren();picker.hidden=true;legacy.hidden=true;legacy.open=false;select.disabled=false;status.textContent='Загрузка…';
    dialog.showModal();void load(generation);
  };
  dialog.querySelector('.staff-accounts-close').onclick=close;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.addEventListener('click',e=>{if(e.target===dialog)close()});
  revoke.onclick=async()=>{
    if(busy||!confirm('Отозвать все старые сессии сотрудников? Родители и новые профили не затрагиваются. Вернуть старые сессии нельзя.'))return;
    if(dirty()&&!confirm('Несохранённые изменения профиля будут потеряны. Продолжить?'))return;
    busy=true;revoke.disabled=true;select.disabled=true;
    try{await call('teamLegacyRevoke');alert('Старые сессии отозваны.');location.replace('/team')}
    catch(err){status.textContent=err.message;busy=false;revoke.disabled=legacy.dataset.canRevoke!=='1';select.disabled=false}
  };
  dialog.addEventListener('close',()=>{generation++;profiles=[];selected='';dirty=()=>false;busy=false;list.replaceChildren();select.replaceChildren();status.textContent='';trigger.focus({preventScroll:true})});
})();
