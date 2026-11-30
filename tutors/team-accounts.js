(()=>{
  'use strict';
  if(!window.MedsiStaffPermissions.can(window.MedsiStaffRole,'accounts'))return;
  const trigger=document.getElementById('staffAccountsOpen');if(!trigger)return;
  trigger.hidden=false;
  const names={educator:'Воспитатели',doctor:'Врачи',psychologist:'Психологи',director:'Директор',administrator:'Администратор'};
  const dialog=document.createElement('dialog');dialog.className='staff-accounts-dialog';dialog.setAttribute('aria-labelledby','staffAccountsTitle');
  dialog.innerHTML='<header><h2 id="staffAccountsTitle">Сотрудники</h2><button type="button" class="staff-accounts-close" aria-label="Закрыть">×</button></header><p class="staff-accounts-sub">Профили для входа через /team</p><div class="staff-accounts-list"></div><p class="staff-accounts-status" role="status"></p><section class="staff-accounts-legacy"><strong>Старая система входа</strong><p></p><button type="button" class="staff-accounts-revoke">Отозвать старые сессии</button></section>';
  document.body.append(dialog);
  const list=dialog.querySelector('.staff-accounts-list'),status=dialog.querySelector('.staff-accounts-status'),legacy=dialog.querySelector('.staff-accounts-legacy'),revoke=dialog.querySelector('.staff-accounts-revoke');
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n};
  async function call(method,args=[]){
    const session=await window.MedsiTutorAdmin.session();
    const response=await fetch('/__session/api',{method:'POST',headers:{'content-type':'text/plain;charset=UTF-8'},body:JSON.stringify({action:'api',method,args:[session.token,...args]}),cache:'no-store'});
    const data=await response.json();if(!response.ok||!data.ok||!data.result?.ok)throw Error(data.message||'Не удалось выполнить операцию.');return data.result;
  }
  function render(data){
    list.replaceChildren();
    for(const item of data.profiles){
      const form=el('form','staff-account-form'),heading=el('strong','',names[item.profile]||item.profile);
      const login=el('input');login.type='text';login.value=item.login;login.placeholder='Логин';login.autocomplete='off';login.required=true;login.maxLength=100;login.setAttribute('aria-label','Логин: '+heading.textContent);
      const password=el('input');password.type='password';password.placeholder=item.login?'Новый пароль (необязательно)':'Пароль от 12 символов';password.autocomplete='new-password';password.required=!item.login;password.minLength=12;password.maxLength=256;password.setAttribute('aria-label','Пароль: '+heading.textContent);
      const enable=el('label','staff-account-enabled'),check=el('input');check.type='checkbox';check.checked=item.login?item.enabled:true;enable.append(check,document.createTextNode('Доступ разрешён'));
      const save=el('button','staff-account-save','Сохранить');save.type='submit';
      form.append(heading,login,password,enable,save);
      form.onsubmit=async e=>{e.preventDefault();if(item.login&&!confirm('Сохранить профиль? Его активные сессии будут завершены.'))return;save.disabled=true;status.textContent='';try{await call('teamProfileSave',[{profile:item.profile,login:login.value,password:password.value,enabled:check.checked}]);password.value='';await load();status.textContent='Профиль сохранён.'}catch(err){status.textContent=err.message}finally{save.disabled=false}};
      list.append(form);
    }
    legacy.querySelector('p').textContent=data.legacyEnabled?(data.legacyCaptured?'Старые сессии сохранены.':'Переходный снимок отсутствует. Не удаляйте старые переменные.'):'Старые сессии отозваны.';
    revoke.disabled=!data.legacyEnabled||!data.reserveConfigured;
    if(!data.reserveConfigured)legacy.querySelector('p').textContent+=' Настройте резервный вход администратора в Timeweb.';
  }
  async function load(){try{render(await call('teamProfiles'))}catch(err){status.textContent=err.message}}
  trigger.onclick=()=>{if(document.documentElement.dataset.staffView)return;list.replaceChildren();status.textContent='Загрузка…';dialog.showModal();void load().then(()=>{if(status.textContent==='Загрузка…')status.textContent=''})};
  dialog.querySelector('.staff-accounts-close').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
  revoke.onclick=async()=>{if(!confirm('Отозвать все старые сессии сотрудников? Родители и новые профили не затрагиваются. Вернуть старые сессии нельзя.'))return;revoke.disabled=true;try{await call('teamLegacyRevoke');alert('Старые сессии отозваны.');location.replace('/team')}catch(err){status.textContent=err.message;revoke.disabled=false}};
  dialog.addEventListener('close',()=>{list.replaceChildren();status.textContent='';trigger.focus({preventScroll:true})});
})();
