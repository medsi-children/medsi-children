(()=>{
  'use strict';
  const html=document.documentElement,actualRole=window.MedsiStaffRole||html.dataset.staffRole||'educator';
  const themes=Object.freeze({
    color:{label:'Цветной',colors:['#55dcb1','#ffbf3a','#5fa8f0','#e98ba7','#bb8ae4']},
    teal:{label:'Бирюзовый',colors:['#83dbd2','#3cb9c5','#83dbd2','#3cb9c5','#83dbd2']},
    scandi:{label:'Скандинавский',colors:['#5ac7cc','#ddb078','#96b6d9','#d3a0bf','#a1b6c7']},
    night:{label:'Ночной',colors:['#1b1e23','#367d79','#a17b42','#426a9b','#995d82']}
  });
  const available=role=>['educator','administrator'].includes(role)?['color','teal','night']:['doctor','psychologist'].includes(role)?['scandi','teal','color']:[];
  const defaultTheme=role=>role==='doctor'?'scandi':'color';
  const key=role=>'medsi_staff_theme_v1_'+role;
  const viewedRole=()=>actualRole==='administrator'?(html.dataset.staffView||actualRole):actualRole;
  let temporary={};
  function stored(role){
    const list=available(role);if(!list.length)return '';
    let value=temporary[role];if(!value)try{value=localStorage.getItem(key(role))}catch(_){}
    return list.includes(value)?value:defaultTheme(role);
  }
  function sync(){
    const role=viewedRole();
    const value=stored(role);
    if(value)html.dataset.staffTheme=value;else delete html.dataset.staffTheme;
    return value;
  }
  function choose(value){
    const role=viewedRole();
    if(!available(role).includes(value))return false;
    temporary[role]=value;try{if(!window.MedsiStaffPreview)localStorage.setItem(key(role),value)}catch(_){}
    sync();return true;
  }
  sync();
  window.MedsiStaffTheme=Object.freeze({choose,sync});
  if(typeof MutationObserver!=='undefined')new MutationObserver(sync).observe(html,{attributes:true,attributeFilter:['data-staff-view']});
  window.addEventListener('storage',event=>{if(event.key&&event.key.startsWith('medsi_staff_theme_v1_')){temporary={};sync()}});
  document.addEventListener('DOMContentLoaded',()=>{
    const trigger=document.getElementById('staffThemeOpen');
    if(!trigger||!available(actualRole).length)return;
    trigger.hidden=false;
    const dialog=document.createElement('dialog');dialog.className='staff-theme-dialog';dialog.setAttribute('aria-labelledby','staffThemeTitle');
    const heading=document.createElement('div');heading.className='staff-theme-heading';
    const title=document.createElement('h2');title.id='staffThemeTitle';title.textContent='Оформление';
    const close=document.createElement('button');close.type='button';close.className='staff-theme-close';close.setAttribute('aria-label','Закрыть');close.textContent='×';close.onclick=()=>dialog.close();
    heading.append(title,close);dialog.append(heading);
    const choices=new Map();
    function buildChoices(){
      for(const button of choices.values())button.remove();choices.clear();
      for(const value of available(viewedRole())){
      const info=themes[value],button=document.createElement('button');button.type='button';button.className='staff-theme-option';button.dataset.theme=value;
      const label=document.createElement('span');label.className='staff-theme-label';label.textContent=info.label;
      const check=document.createElement('span');check.className='staff-theme-check';check.setAttribute('aria-hidden','true');check.textContent='✓';
      const swatches=document.createElement('span');swatches.className='staff-theme-swatches';swatches.setAttribute('aria-hidden','true');
      for(const color of info.colors){const swatch=document.createElement('i');swatch.style.backgroundColor=color;swatches.append(swatch)}
      button.append(label,check,swatches);
      button.onclick=()=>{if(choose(value))dialog.close()};
      choices.set(value,button);dialog.append(button);
      }
    }
    trigger.onclick=()=>{const current=sync();buildChoices();for(const [value,button] of choices)button.setAttribute('aria-pressed',String(value===current));dialog.showModal()};
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()});
    dialog.addEventListener('close',()=>trigger.focus({preventScroll:true}));
    document.body.append(dialog);
  });
})();
