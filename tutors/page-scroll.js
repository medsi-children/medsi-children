(function(){
  try{if('scrollRestoration' in history)history.scrollRestoration='manual'}catch(_){}
  function reset(){
    if(document.body.classList.contains('medsi-chat-overlay-open'))return;
    const screen=String(document.body.dataset.screen||'');
    if(screen&&screen!=='screenChoose')return;
    const root=document.scrollingElement||document.documentElement;
    root.scrollTop=0;
  }
  // No late load/pageshow timer that can fight a user's swipe.
  window.MedsiTutorScroll={reset};
})();
