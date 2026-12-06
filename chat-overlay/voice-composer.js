(function(){
  'use strict';
  if(window.MedsiVoiceComposer)return;
  const MAX_MS=5*60*1000,MAX_BYTES=20*1024*1024;
  const MIME_OPTIONS=['audio/mp4','audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/webm','audio/ogg'];
  const extensions={'audio/mp4':'m4a','audio/webm':'webm','audio/ogg':'ogg'};
  const microphone='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 10.5v1a6.5 6.5 0 0 0 13 0v-1M12 18v3.5M9 21.5h6"/></svg>';
  const stopIcon='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="3"/></svg>';
  function button(label,cls){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;return b}
  function player(url){
    if(!url)return null;
    const wrap=document.createElement('div');wrap.className='medsi-voice-player';
    const label=document.createElement('span');label.className='medsi-voice-label';label.textContent='Голосовое сообщение';
    const audio=document.createElement('audio');audio.controls=true;audio.preload='metadata';audio.setAttribute('aria-label','Воспроизвести голосовое сообщение');
    const retry=button('Повторить загрузку','medsi-voice-action');retry.hidden=true;
    audio.addEventListener('error',()=>{retry.hidden=false});audio.addEventListener('loadedmetadata',()=>{retry.hidden=true});
    retry.onclick=()=>{retry.hidden=true;audio.load();audio.play().catch(()=>{retry.hidden=false})};
    audio.src=url;wrap.append(label,audio,retry);return wrap;
  }
  function mount({composer,getContext,canStart,send,onError}){
    if(!composer)return null;
    const mic=button('','medsi-voice-mic'),panel=document.createElement('div'),status=document.createElement('span'),preview=document.createElement('div'),actions=document.createElement('div');
    mic.setAttribute('aria-label','Записать голосовое сообщение');mic.innerHTML=microphone;
    panel.className='medsi-voice-draft';panel.hidden=true;status.className='medsi-voice-status';status.setAttribute('role','status');
    preview.className='medsi-voice-preview';actions.className='medsi-voice-actions';
    const cancel=button('Отмена','medsi-voice-action'),stop=button('Завершить','medsi-voice-action'),submit=button('Отправить','medsi-voice-action medsi-voice-submit');
    actions.append(cancel,stop,submit);panel.append(status,preview,actions);composer.append(mic);composer.classList.add('medsi-voice-enabled');composer.insertAdjacentElement('beforebegin',panel);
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
      stop.hidden=mode!=='recording';submit.hidden=!['review','sending'].includes(mode);
      submit.disabled=mode==='sending'||!ready;cancel.disabled=mode==='sending';
    }
    function reset(){
      generation++;clearTimer();const previous=recorder;recorder=null;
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
      context=getContext();const token=++generation;mode='requesting';status.textContent='Разрешите доступ к микрофону…';sync();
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
            clearPreview();url=URL.createObjectURL(file);preview.appendChild(player(url));mode='review';status.textContent='Прослушайте запись перед отправкой';sync();
          }catch(_){fail('Не удалось подготовить запись.')}
        };
        recorder.start(1000);startedAt=Date.now();mode='recording';status.textContent='● 0:00';sync();
        timer=setInterval(()=>{if(!valid()||document.hidden||Date.now()-startedAt>=MAX_MS){finish();return}const sec=Math.floor((Date.now()-startedAt)/1000);status.textContent='● '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')},250);
      }catch(error){if(token!==generation){acquired?.getTracks().forEach(track=>track.stop());return}fail(error?.name==='NotAllowedError'?'Разрешите доступ к микрофону в настройках браузера.':'Микрофон недоступен. Попробуйте ещё раз.')}
    }
    mic.onclick=()=>{if(mode==='recording')finish();else void start()};
    stop.onclick=finish;cancel.onclick=reset;
    submit.onclick=async()=>{
      if(mode!=='review'||!valid()||!canStart()||!file)return;
      const token=generation;mode='sending';status.textContent='Отправляем голосовое сообщение…';sync();
      try{await send(file,id,context);if(token===generation)reset()}
      catch(error){if(token!==generation)return;mode='review';status.textContent='Запись сохранена. Можно повторить отправку.';onError?.(error?.message||'Не удалось отправить голосовое сообщение.');sync()}
    };
    const visibility=()=>{if(document.hidden){if(mode==='recording')finish();else if(mode==='requesting')reset()}};
    const pagehide=()=>reset();
    document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);sync();
    return {sync,reset,hasDraft:()=>mode!=='idle',dispose(){disposed=true;reset();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pagehide);mic.remove();panel.remove();composer.classList.remove('medsi-voice-enabled')}};
  }
  window.MedsiVoiceComposer={mount,player};
})();
