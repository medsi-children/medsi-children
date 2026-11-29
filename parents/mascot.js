(() => {
  'use strict';
  const launcher=document.querySelector('#medsiAssistantLogo .medsi-bot-launcher');
  const character=launcher?.querySelector('.medsi-character');
  if(!character)return;
  let pointerActiveUntil=0;
  function setGaze(x,y){
    const size=238;
    character.style.setProperty('--gaze-x',Math.max(-size*.055,Math.min(size*.055,x-size*.055))+'px');
    character.style.setProperty('--gaze-y',Math.max(-size*.065,Math.min(size*.055,y+size*.025))+'px');
  }
  launcher.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse')return;
    const b=launcher.getBoundingClientRect();
    if(!b.width||!b.height)return;
    setGaze(Math.max(-23.8,Math.min(23.8,(event.clientX-b.left-b.width/2)/b.width*59.5)),
      Math.max(-19.04,Math.min(19.04,(event.clientY-b.top-b.height/2)/b.height*59.5)));
    pointerActiveUntil=Date.now()+1600;
  },{passive:true});
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)setInterval(()=>{
    if(!document.hidden&&document.body.dataset.screen==='screenChoose'&&Date.now()>=pointerActiveUntil)
      setGaze(238*(.025+(Math.random()-.5)*.09),238*(-.04+(Math.random()-.5)*.07));
  },2200);
  setGaze(238*.10,238*-.08);
})();
