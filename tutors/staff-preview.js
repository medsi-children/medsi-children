(()=>{
  'use strict';
  if(!window.MedsiStaffPreview)return;
  const grant=window.MedsiStaffPreviewGrant;
  const exit=()=>{
    try{sessionStorage.removeItem('medsi_staff_preview_v1')}catch(_){}
    const path=String(grant?.returnPath||'').replace(/\/$/,'').replace(/\.html$/,'');
    location.replace(['/team','/admin','/administrator'].includes(path)?path:'/team');
  };
  window.MedsiStaffPreviewExit=exit;
  // No changes from the preview, including automatic read receipts, push
  // subscriptions and old Apps Script compatibility requests. Explicit
  // server-side read grants are also required; this is only a UI safeguard.
  const nativeFetch=window.fetch.bind(window);
  window.fetch=(input,init)=>{
    const method=String(init?.method||input?.method||'GET').toUpperCase();
    const url=new URL(typeof input==='string'?input:(input instanceof URL?input.href:input.url),location.origin);
    if(url.origin!==location.origin)return Promise.reject(Error('Запрос недоступен в режиме просмотра.'));
    if(method!=='GET'&&method!=='HEAD')return Promise.reject(Error('Режим просмотра: изменения не сохраняются.'));
    if(url.pathname.startsWith('/lab/')||url.pathname.startsWith('/doctors/api/')){
      const headers=new Headers(init?.headers||input?.headers||{});
      headers.set('X-Medsi-Chat-Session',grant?.token||'');headers.delete('X-Medsi-Tutor-Session');
      return nativeFetch(input,{...init,headers,cache:'no-store',credentials:'omit'});
    }
    return nativeFetch(input,init);
  };
  document.addEventListener('click',event=>{if(event.target.closest?.('a[href^="tel:"]')){event.preventDefault();event.stopImmediatePropagation();}},true);
  document.addEventListener('DOMContentLoaded',()=>{
    const names={educator:'Воспитатель',doctor:'Врач',psychologist:'Психолог',director:'Директор'};
    const back=document.createElement('button');back.type='button';back.className='staff-preview-return';back.setAttribute('aria-label','Вернуться в панель администратора');
    const label=document.createElement('span');label.textContent='← Администратор';
    const role=document.createElement('small');role.textContent=(names[grant?.profile]||'Панель')+' · просмотр';back.append(label,role);back.onclick=exit;document.body.append(back);
  });
})();
