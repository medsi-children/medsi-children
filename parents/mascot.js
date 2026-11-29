(() => {
  'use strict';
  const launcher=document.querySelector('#medsiAssistantLogo .medsi-bot-launcher');
  const character=launcher?.querySelector('.medsi-character');
  if(!character)return;
  let touchUntil=0,mouse=null,frame=0;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function setGaze(x,y){
    character.style.setProperty('--gaze-x',Math.max(-13,Math.min(13,x))+'px');
    character.style.setProperty('--gaze-y',Math.max(-15,Math.min(13,y))+'px');
  }
  function lookAt(x,y){
    const b=launcher.getBoundingClientRect();if(!b.width||!b.height)return;
    const dx=x-b.left-b.width/2,dy=y-b.top-b.height/2;
    const distance=Math.hypot(dx,dy),factor=13/Math.max(distance,b.width*.45);
    setGaze(dx*factor,dy*factor);
  }
  function onHome(){return !document.hidden&&document.body.dataset.screen==='screenChoose'}
  document.addEventListener('pointerdown',event=>{
    if(event.pointerType==='mouse'||!onHome())return;
    mouse=null;touchUntil=Date.now()+4000;lookAt(event.clientX,event.clientY);
  },{capture:true,passive:true});
  document.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse')return;
    mouse={x:event.clientX,y:event.clientY};
    if(frame)return;
    frame=requestAnimationFrame(()=>{frame=0;if(mouse&&onHome()&&Date.now()>=touchUntil)lookAt(mouse.x,mouse.y)});
  },{passive:true});
  document.addEventListener('pointerleave',()=>{mouse=null},{passive:true});
  window.addEventListener('blur',()=>{mouse=null});
  if(!reduced.matches)setInterval(()=>{
    if(!onHome()||Date.now()<touchUntil)return;
    if(mouse)lookAt(mouse.x,mouse.y);
    else setGaze((Math.random()-.5)*22,(Math.random()-.5)*20);
  },1000);
  setGaze(8,-5);
})();
