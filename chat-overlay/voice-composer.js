(function(){
  'use strict';
  if(window.MedsiVoiceComposer)return;
  const MAX_MS=5*60*1000,MAX_BYTES=20*1024*1024;
  const MIME_OPTIONS=['audio/mp4','audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/webm','audio/ogg'];
  const extensions={'audio/mp4':'m4a','audio/webm':'webm','audio/ogg':'ogg'};
  const microphone='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 10.5v1a6.5 6.5 0 0 0 13 0v-1M12 18v3.5M9 21.5h6"/></svg>';
  const stopIcon='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="3"/></svg>';
  function button(label,cls){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;return b}
  const playIcon='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.3a1 1 0 0 0-1.5.86v11.68a1 1 0 0 0 1.5.86l10-5.84a1 1 0 0 0 0-1.72Z"/></svg>';
  const pauseIcon='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  const sendIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6.5 10.5 12 5l5.5 5.5"/></svg>';
  const closeIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  const retryIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>';
  function iconButton(label,cls,icon){const b=button('',cls);b.innerHTML=icon;b.setAttribute('aria-label',label);return b}
  function formatTime(seconds){const s=Math.max(0,Math.floor(Number(seconds)||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
  let activeAudio=null;
  function pauseAll(){if(activeAudio){activeAudio.pause();activeAudio=null}}
  // The bars are a decorative timeline, not an analysis of the recording.
  // Playback position, duration and seeking are driven by the actual audio element.
  const bars=[9,14,20,12,24,17,29,21,13,26,34,19,12,24,31,16,27,34,22,12,28,18,24,11,19,27,15,9];
  function player(url,knownDuration=0){
    if(!url)return null;
    const wrap=document.createElement('div');wrap.className='medsi-voice-player';
    const audio=document.createElement('audio');audio.className='medsi-voice-audio';audio.preload='metadata';audio.hidden=true;
    const toggle=iconButton('Воспроизвести','medsi-voice-play',playIcon);
    const body=document.createElement('div');body.className='medsi-voice-track';
    const timeline=document.createElement('div');timeline.className='medsi-voice-timeline';
    const wave=document.createElement('div');wave.className='medsi-voice-wave';wave.setAttribute('aria-hidden','true');
    const segments=bars.map(h=>{const b=document.createElement('i');b.style.height=h+'px';wave.appendChild(b);return b});
    const seek=document.createElement('input');seek.type='range';seek.min='0';seek.max='1000';seek.step='1';seek.value='0';seek.disabled=true;seek.className='medsi-voice-seek';seek.setAttribute('aria-label','Позиция воспроизведения');
    const time=document.createElement('span');time.className='medsi-voice-time';time.textContent=knownDuration?formatTime(knownDuration):'0:00';
    timeline.append(wave,seek);body.append(timeline,time);wrap.append(toggle,body,audio);
    let failed=false,hasPlayed=false;
    const duration=()=>{
      if(Number.isFinite(audio.duration)&&audio.duration>0)return audio.duration;
      try{if(audio.seekable?.length){const end=audio.seekable.end(audio.seekable.length-1);if(Number.isFinite(end)&&end>0)return end}}catch(_){}
      return knownDuration||0;
    };
    const update=()=>{
      const d=duration(),elapsed=Number(audio.currentTime)||0,ratio=d?Math.min(1,Math.max(0,elapsed/d)):0;
      const playing=audio.paused===false&&!audio.ended&&!failed;
      toggle.innerHTML=failed?retryIcon:playing?pauseIcon:playIcon;
      toggle.setAttribute('aria-label',failed?'Повторить воспроизведение':playing?'Пауза':'Воспроизвести');
      seek.disabled=!d||failed;seek.value=String(Math.round(ratio*1000));seek.setAttribute('aria-valuetext',formatTime(elapsed)+' / '+formatTime(d));
      segments.forEach((b,i)=>b.classList.toggle('is-played',(i+.5)/segments.length<=ratio));
      time.textContent=failed?'Повторить':formatTime(hasPlayed?elapsed:d);
      wrap.classList.toggle('is-playing',playing);wrap.classList.toggle('is-error',failed);
    };
    const failure=()=>{failed=true;if(activeAudio===audio)activeAudio=null;update()};
    audio.addEventListener('loadedmetadata',()=>{failed=false;update()});
    ['durationchange','timeupdate','pause','seeking','seeked'].forEach(event=>audio.addEventListener(event,update));
    audio.addEventListener('play',()=>{if(activeAudio&&activeAudio!==audio)activeAudio.pause();activeAudio=audio;hasPlayed=true;failed=false;update()});
    audio.addEventListener('ended',()=>{if(activeAudio===audio)activeAudio=null;hasPlayed=false;try{audio.currentTime=0}catch(_){}update()});
    audio.addEventListener('error',failure);
    toggle.onclick=()=>{
      if(audio.paused===false&&!audio.ended&&!failed){audio.pause();return}
      if(activeAudio&&activeAudio!==audio)activeAudio.pause();
      if(failed||audio.error){failed=false;audio.load();update()}
      try{const p=audio.play();if(p?.catch)p.catch(failure)}catch(_){failure()}
    };
    seek.addEventListener('input',()=>{const d=duration();if(!d)return;try{audio.currentTime=d*Number(seek.value)/1000;hasPlayed=true;update()}catch(_){}});
    audio.src=url;update();return wrap;
  }
  let microphoneUsed=false;
  function mount({composer,getContext,canStart,send,onError,hasContent=()=>false,input=null}){
    if(!composer)return null;
    const mic=button('','medsi-voice-mic'),panel=document.createElement('div'),status=document.createElement('span'),preview=document.createElement('div'),actions=document.createElement('div');
    mic.setAttribute('aria-label','Записать голосовое сообщение');mic.title='Нажмите или удерживайте для записи';mic.innerHTML=microphone;
    panel.className='medsi-voice-draft';panel.hidden=true;status.className='medsi-voice-status';status.setAttribute('role','status');
    preview.className='medsi-voice-preview';actions.className='medsi-voice-actions';
    const cancel=iconButton('Отменить запись','medsi-voice-action medsi-voice-cancel',closeIcon),stop=iconButton('Завершить запись','medsi-voice-action medsi-voice-stop',stopIcon),submit=iconButton('Отправить голосовое сообщение','medsi-voice-action medsi-voice-submit',sendIcon);
    const ordinary=Array.from(composer.children).filter(el=>el.type!=='file');
    actions.append(cancel,stop,submit);panel.append(status,preview,actions);composer.append(mic);composer.classList.add('medsi-voice-enabled');composer.append(panel);
    for(const el of ordinary)el.classList.add('medsi-voice-ordinary');
    let mode='idle',generation=0,context=null,stream=null,recorder=null,file=null,id='',url='',timer=0,startedAt=0,disposed=false,gesture=null,sendOnStop=false,lastVisual='idle',permissionHandoff=false,requestWasFirst=false;
    const release=()=>{if(stream){stream.getTracks().forEach(track=>track.stop());stream=null}};
    const clearTimer=()=>{if(timer)clearInterval(timer);timer=0};
    const clearPreview=()=>{preview.replaceChildren();if(url){URL.revokeObjectURL(url);url=''}};
    const valid=()=>!disposed&&!!context&&getContext()===context;
    function clearGesture(){const g=gesture;gesture=null;if(g){document.documentElement?.classList.remove('medsi-voice-gesture');try{if(composer.hasPointerCapture?.(g.id))composer.releasePointerCapture(g.id)}catch(_){}}return g}
    const stamp=e=>Number.isFinite(e.timeStamp)?e.timeStamp:Date.now();
    function sync(){
      const available=!disposed&&!!getContext(),ready=available&&canStart();
      const showSend=!available||!!hasContent();
      composer.classList.toggle('is-send-mode',showSend);
      const requesting=mode==='requesting';
      const holding=!!gesture&&mode==='recording';
      composer.classList.toggle('is-voice-holding',holding);
      mic.classList.toggle('is-voice-recording',holding&&mode==='recording');
      mic.classList.toggle('is-voice-connecting',requesting);
      mic.setAttribute('aria-label',requesting?'Ожидаем доступ к микрофону. Нажмите для отмены.':'Записать голосовое сообщение');
      mic.title=requesting?'Ожидаем доступ к микрофону. Нажмите для отмены.':'Нажмите или удерживайте для записи';
      mic.hidden=!available;mic.disabled=!ready||showSend||(mode!=='idle'&&!(requesting&&!gesture));
      mic.tabIndex=showSend||mic.disabled?-1:0;
      const quietSend=mode==='sending'||(mode==='processing'&&sendOnStop);
      panel.hidden=mode==='idle'||requesting||!available||quietSend;
      composer.classList.toggle('is-voice-active',!panel.hidden);
      composer.classList.toggle('is-voice-pending',quietSend);
      const visual=panel.hidden?'idle':holding?'holding':mode==='review'?'review':'recording';
      // Keep the last recording layout during its fade-out. Both layers
      // occupy row one; only opacity, transform and inset are transitioned.
      if(visual!=='idle')panel.dataset.layout=holding?'holding':'full';
      panel.inert=panel.hidden;
      for(const el of ordinary)el.inert=!panel.hidden||requesting;
      if(visual!==lastVisual){
        if(visual!=='idle'&&lastVisual==='idle')input?.blur?.();
        lastVisual=visual;
      }
      panel.dataset.mode=mode;preview.hidden=!['review','sending'].includes(mode);
      status.hidden=mode==='review'&&!status.textContent;
      stop.hidden=mode!=='recording'||holding;submit.hidden=!['review','sending'].includes(mode);
      submit.disabled=mode==='sending'||!ready;cancel.disabled=mode==='sending';
    }
    function reset(){
      generation++;sendOnStop=false;permissionHandoff=false;requestWasFirst=false;clearGesture();pauseAll();clearTimer();const previous=recorder;recorder=null;
      if(previous&&previous.state!=='inactive'){try{previous.stop()}catch(_){}}
      release();clearPreview();file=null;id='';context=null;mode='idle';status.textContent='';sync();
    }
    function fail(message){reset();onError?.(message)}
    function finish(autoSend=false){
      if(mode!=='recording'||!recorder)return;
      sendOnStop=autoSend===true;clearGesture();clearTimer();mode='processing';if(!sendOnStop)status.textContent='…';sync();
      try{if(recorder.state!=='inactive')recorder.stop()}catch(_){fail('Не удалось завершить запись.')}
      release();
    }
    async function start(){
      if(mode!=='idle'||!canStart()||!getContext()||hasContent())return;
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder!=='function'){onError?.('В этом браузере запись голосовых сообщений недоступна.');return}
      pauseAll();context=getContext();const token=++generation;requestWasFirst=!microphoneUsed;permissionHandoff=false;mode='requesting';status.textContent='';sync();
      let acquired;
      try{
        acquired=await navigator.mediaDevices.getUserMedia({audio:true});
        if(token!==generation||!valid()||document.hidden||!canStart()||hasContent()){acquired.getTracks().forEach(track=>track.stop());if(token===generation)reset();return}
        microphoneUsed=true;
        // A system permission dialog may consume pointerup/pointercancel.
        // Continue in explicit manual-stop mode, never auto-send such a take.
        if(permissionHandoff)clearGesture();
        permissionHandoff=false;requestWasFirst=false;
        stream=acquired;
        const mime=MIME_OPTIONS.find(value=>MediaRecorder.isTypeSupported?.(value));
        recorder=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream);
        const chunks=[];let bytes=0;
        recorder.ondataavailable=event=>{
          if(token!==generation||!event.data?.size)return;
          chunks.push(event.data);bytes+=event.data.size;if(bytes>MAX_BYTES&&mode==='recording')finish();
        };
        recorder.onerror=()=>{if(token===generation)fail('Не удалось записать голосовое сообщение.')};
        recorder.onstop=()=>{
          if(token!==generation)return;
          clearTimer();release();const type=String(recorder?.mimeType||chunks[0]?.type||mime||'').toLowerCase().split(';')[0];
          recorder=null;
          if(!valid()){reset();return}
          if(!bytes||bytes>MAX_BYTES||!extensions[type]){fail(bytes>MAX_BYTES?'Запись превышает 20 МБ.':'Не удалось получить аудиозапись в поддерживаемом формате.');return}
          try{
            file=new File(chunks,'voice.'+extensions[type],{type});id=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():'voice-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
            const autoSend=sendOnStop;sendOnStop=false;
            clearPreview();url=URL.createObjectURL(file);preview.appendChild(player(url,Math.max(0,(Date.now()-startedAt)/1000)));mode='review';status.textContent='';
            if(autoSend&&!document.hidden&&canStart())void submitDraft();else sync();
          }catch(_){fail('Не удалось подготовить запись.')}
        };
        recorder.start(1000);startedAt=Date.now();mode='recording';status.textContent='0:00';sync();
        timer=setInterval(()=>{if(!valid()||document.hidden||Date.now()-startedAt>=MAX_MS){finish();return}const sec=Math.floor((Date.now()-startedAt)/1000);status.textContent=formatTime(sec)},250);
      }catch(error){if(token!==generation){acquired?.getTracks().forEach(track=>track.stop());return}fail(error?.name==='NotAllowedError'?'Разрешите доступ к микрофону в настройках браузера.':'Микрофон недоступен. Попробуйте ещё раз.')}
    }
    // Capture on the composer, which stays visible when its microphone
    // button is replaced by the recording strip. No second tap is required
    // for a long press; a short tap keeps the familiar manual-stop mode.
    function pointerDown(event){
      if(event.isPrimary===false||event.button!==0)return;
      if(mode==='requesting'&&!gesture){event.preventDefault();reset();return}
      if(mic.disabled||gesture||mode!=='idle')return;
      event.preventDefault();
      gesture={id:event.pointerId,at:stamp(event),x:event.clientX};
      document.documentElement?.classList.add('medsi-voice-gesture');
      window.getSelection?.()?.removeAllRanges();
      try{composer.setPointerCapture?.(event.pointerId)}catch(_){}
      void start();
    }
    function pointerUp(event){
      if(!gesture||gesture.id!==event.pointerId)return;
      event.preventDefault?.();
      const held=stamp(event)-gesture.at>=280;
      const cancelled=Number.isFinite(gesture.x)&&Number.isFinite(event.clientX)&&gesture.x-event.clientX>75;
      clearGesture();
      if(cancelled){reset();return}
      if(mode==='requesting'){
        if(held&&!requestWasFirst){reset();return}
        // The first permission prompt often ends the original touch. Retain
        // that explicit record intent, but only in the same foreground chat.
        permissionHandoff=true;sync();return;
      }
      if(held&&mode==='recording')finish(true);else sync();
    }
    function pointerCancel(event){
      if(!gesture||gesture.id!==event.pointerId)return;
      clearGesture();
      if(mode==='recording'){finish();return}
      if(mode==='requesting'&&requestWasFirst&&!document.hidden){permissionHandoff=true;sync();return}
      if(mode==='requesting')reset();
    }
    function preventGestureDefault(event){if(gesture&&event.cancelable!==false)event.preventDefault()}
    function clearGestureSelection(){if(gesture)window.getSelection?.()?.removeAllRanges()}
    document.addEventListener('selectstart',preventGestureDefault,true);
    document.addEventListener('contextmenu',preventGestureDefault,true);
    document.addEventListener('touchmove',preventGestureDefault,{capture:true,passive:false});
    document.addEventListener('selectionchange',clearGestureSelection);
    mic.addEventListener('pointerdown',pointerDown);
    mic.addEventListener('contextmenu',event=>event.preventDefault());
    window.addEventListener('pointerup',pointerUp,true);
    window.addEventListener('pointercancel',pointerCancel,true);
    composer.addEventListener('lostpointercapture',pointerCancel);
    mic.onclick=event=>{if(event?.detail>0&&typeof window.PointerEvent==='function')return;if(mode==='recording')finish();else if(mode==='requesting'&&!gesture)reset();else if(!mic.disabled)void start()};
    stop.onclick=()=>finish();cancel.onclick=reset;
    async function submitDraft(){
      if(mode!=='review'||!valid()||!canStart()||!file)return;
      const token=generation;pauseAll();mode='sending';status.textContent='';sync();
      try{await send(file,id,context);if(token===generation)reset()}
      catch(error){if(token!==generation)return;mode='review';status.textContent='Не отправлено';status.title=error?.message||'Повторите отправку';sync()}
    }
    submit.onclick=submitDraft;
    const visibility=()=>{if(document.hidden){clearGesture();pauseAll();if(mode==='recording')finish();else if(mode==='requesting')reset()}};
    const pagehide=()=>reset();
    const inputObserver=input&&typeof MutationObserver==='function'?new MutationObserver(sync):null;
    inputObserver?.observe(input,{childList:true,subtree:true,characterData:true});
    input?.addEventListener('input',sync);
    document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);sync();
    return {sync,reset,hasDraft:()=>mode!=='idle',dispose(){disposed=true;reset();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pointerup',pointerUp,true);window.removeEventListener('pointercancel',pointerCancel,true);composer.removeEventListener?.('lostpointercapture',pointerCancel);input?.removeEventListener('input',sync);inputObserver?.disconnect();for(const el of ordinary){el.classList.remove('medsi-voice-ordinary');el.inert=false}document.removeEventListener('selectstart',preventGestureDefault,true);document.removeEventListener('contextmenu',preventGestureDefault,true);document.removeEventListener('touchmove',preventGestureDefault,true);document.removeEventListener('selectionchange',clearGestureSelection);mic.remove();panel.remove();composer.classList.remove('medsi-voice-enabled','is-voice-active','is-send-mode','is-voice-holding','is-voice-pending')}};
  }
  window.MedsiVoiceComposer={mount,player,pauseAll};
  if(typeof MutationObserver==='function'&&document.documentElement)new MutationObserver(()=>{if(activeAudio&&!activeAudio.isConnected)pauseAll()}).observe(document.documentElement,{childList:true,subtree:true});
})();
