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
  function mount({composer,getContext,canStart,send,onError}){
    if(!composer)return null;
    const mic=button('','medsi-voice-mic'),panel=document.createElement('div'),status=document.createElement('span'),preview=document.createElement('div'),actions=document.createElement('div');
    mic.setAttribute('aria-label','Записать голосовое сообщение');mic.innerHTML=microphone;
    panel.className='medsi-voice-draft';panel.hidden=true;status.className='medsi-voice-status';status.setAttribute('role','status');
    preview.className='medsi-voice-preview';actions.className='medsi-voice-actions';
    const cancel=iconButton('Отменить запись','medsi-voice-action medsi-voice-cancel',closeIcon),stop=iconButton('Завершить запись','medsi-voice-action medsi-voice-stop',stopIcon),submit=iconButton('Отправить голосовое сообщение','medsi-voice-action medsi-voice-submit',sendIcon);
    actions.append(cancel,stop,submit);panel.append(status,preview,actions);composer.append(mic);composer.classList.add('medsi-voice-enabled');composer.append(panel);
    let mode='idle',generation=0,context=null,stream=null,recorder=null,file=null,id='',url='',timer=0,startedAt=0,disposed=false;
    const release=()=>{if(stream){stream.getTracks().forEach(track=>track.stop());stream=null}};
    const clearTimer=()=>{if(timer)clearInterval(timer);timer=0};
    const clearPreview=()=>{preview.replaceChildren();if(url){URL.revokeObjectURL(url);url=''}};
    const valid=()=>!disposed&&!!context&&getContext()===context;
    function sync(){
      const available=!disposed&&!!getContext(),ready=available&&canStart();
      mic.hidden=!available;mic.disabled=!available||mode==='idle'&&!ready||['requesting','processing','sending','review'].includes(mode);
      mic.classList.toggle('is-recording',mode==='recording');mic.innerHTML=mode==='recording'?stopIcon:microphone;
      mic.setAttribute('aria-label',mode==='recording'?'Завершить запись':'Записать голосовое сообщение');
      panel.hidden=mode==='idle'||!available;
      composer.classList.toggle('is-voice-active',!panel.hidden);
      panel.dataset.mode=mode;preview.hidden=!['review','sending'].includes(mode);
      status.hidden=mode==='review'&&!status.textContent;
      stop.hidden=mode!=='recording';submit.hidden=!['review','sending'].includes(mode);
      submit.disabled=mode==='sending'||!ready;cancel.disabled=mode==='sending';
    }
    function reset(){
      generation++;pauseAll();clearTimer();const previous=recorder;recorder=null;
      if(previous&&previous.state!=='inactive'){try{previous.stop()}catch(_){}}
      release();clearPreview();file=null;id='';context=null;mode='idle';status.textContent='';sync();
    }
    function fail(message){reset();onError?.(message)}
    function finish(){
      if(mode!=='recording'||!recorder)return;
      clearTimer();mode='processing';status.textContent='Подготавливаем запись…';sync();
      try{if(recorder.state!=='inactive')recorder.stop()}catch(_){fail('Не удалось завершить запись.')}
      release();
    }
    async function start(){
      if(mode!=='idle'||!canStart()||!getContext())return;
      if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder!=='function'){onError?.('В этом браузере запись голосовых сообщений недоступна.');return}
      pauseAll();context=getContext();const token=++generation;mode='requesting';status.textContent='Разрешите доступ к микрофону…';sync();
      let acquired;
      try{
        acquired=await navigator.mediaDevices.getUserMedia({audio:true});
        if(token!==generation||!valid()||document.hidden){acquired.getTracks().forEach(track=>track.stop());if(token===generation)reset();return}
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
            clearPreview();url=URL.createObjectURL(file);preview.appendChild(player(url,Math.max(0,(Date.now()-startedAt)/1000)));mode='review';status.textContent='';sync();
          }catch(_){fail('Не удалось подготовить запись.')}
        };
        recorder.start(1000);startedAt=Date.now();mode='recording';status.textContent='0:00';sync();
        timer=setInterval(()=>{if(!valid()||document.hidden||Date.now()-startedAt>=MAX_MS){finish();return}const sec=Math.floor((Date.now()-startedAt)/1000);status.textContent=formatTime(sec)},250);
      }catch(error){if(token!==generation){acquired?.getTracks().forEach(track=>track.stop());return}fail(error?.name==='NotAllowedError'?'Разрешите доступ к микрофону в настройках браузера.':'Микрофон недоступен. Попробуйте ещё раз.')}
    }
    mic.onclick=()=>{if(mode==='recording')finish();else void start()};
    stop.onclick=finish;cancel.onclick=reset;
    submit.onclick=async()=>{
      if(mode!=='review'||!valid()||!canStart()||!file)return;
      const token=generation;pauseAll();mode='sending';status.textContent='Отправляем…';sync();
      try{await send(file,id,context);if(token===generation)reset()}
      catch(error){if(token!==generation)return;mode='review';status.textContent='Не отправлено';status.title=error?.message||'Повторите отправку';sync()}
    };
    const visibility=()=>{if(document.hidden){pauseAll();if(mode==='recording')finish();else if(mode==='requesting')reset()}};
    const pagehide=()=>reset();
    document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);sync();
    return {sync,reset,hasDraft:()=>mode!=='idle',dispose(){disposed=true;reset();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pagehide);mic.remove();panel.remove();composer.classList.remove('medsi-voice-enabled','is-voice-active')}};
  }
  window.MedsiVoiceComposer={mount,player,pauseAll};
  if(typeof MutationObserver==='function'&&document.documentElement)new MutationObserver(()=>{if(activeAudio&&!activeAudio.isConnected)pauseAll()}).observe(document.documentElement,{childList:true,subtree:true});
})();
