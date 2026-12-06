(function(){
  const t=window.MedsiOverlayTransport;
  if(!t||typeof t.upload!=='function'||t.__medsiUploadUxWrapped)return;
  t.__medsiUploadUxWrapped=true;

  const style=document.createElement('style');
  style.textContent=`
    .medsi-upload-status{display:flex;align-items:center;justify-content:center;gap:8px;min-height:24px;margin:7px 0 1px;color:#2aaeb7;font-size:.88rem;font-weight:700;opacity:0;transform:translateY(-3px);transition:opacity .18s ease,transform .18s ease;pointer-events:none}
    .medsi-upload-status.is-visible{opacity:1;transform:none}
    .medsi-upload-spinner{width:15px;height:15px;border:2px solid rgba(42,174,183,.22);border-top-color:#2aaeb7;border-radius:50%;animation:medsiUploadSpin .72s linear infinite;flex:0 0 auto}
    .medsi-upload-status{box-sizing:border-box;justify-content:flex-start;padding:10px 12px;border-radius:14px;background:#effafa;border:1px solid rgba(22,184,192,.18);pointer-events:auto;gap:10px;color:#367f85;min-width:0}
    .medsi-upload-body{flex:1;min-width:0;display:grid;gap:6px}
    .medsi-upload-label{font-size:.84rem;font-weight:650;line-height:1.35}
    .medsi-upload-track{height:4px;background:rgba(22,184,192,.13);border-radius:8px;overflow:hidden}
    .medsi-upload-fill{display:block;width:0;height:100%;background:#21b9b9;border-radius:8px;transition:width .25s ease}
    .medsi-upload-status.is-indeterminate .medsi-upload-fill{width:30%;animation:medsiUploadSweep 1.4s ease-in-out infinite}
    .medsi-upload-status.is-done .medsi-upload-spinner,.medsi-upload-status.is-paused .medsi-upload-spinner{display:none}
    .medsi-upload-status.is-done .medsi-upload-fill{background:#2ebd82}
    .medsi-upload-status.is-paused{background:#f7fbfb}
    .medsi-upload-actions{display:flex;gap:5px;flex-wrap:wrap}
    .medsi-upload-actions:empty{display:none}
    .medsi-upload-actions button{border:1px solid rgba(22,184,192,.25);background:#fff;color:#28737a;border-radius:10px;padding:6px 9px;font:inherit;font-size:.78rem;cursor:pointer}
    @keyframes medsiUploadSpin{to{transform:rotate(360deg)}}
    @keyframes medsiUploadSweep{0%{transform:translateX(-100%)}100%{transform:translateX(340%)}}
    @media(prefers-reduced-motion:reduce){.medsi-upload-spinner,.medsi-upload-status.is-indeterminate .medsi-upload-fill{animation:none}.medsi-upload-fill{transition:none}}
    /* The message must reserve its media slot immediately.  Hiding this frame
       until decoding finishes creates a confusing empty bubble on slow links. */
    .parent-chat-media-frame,.msg-image-wrap{opacity:1;max-height:560px!important;margin-bottom:7px!important;transform:none}
  `;
  document.head.appendChild(style);

  function findAnchor(){
    const parent=document.querySelector('#screenChat:not(.hidden) #parentChatCompose');
    if(parent)return parent;
    const educator=document.querySelector('#screenChatThread:not(.hidden) #chatReplyEditor')||document.querySelector('#screenChatThread:not(.hidden) .chat-compose');
    return educator||null;
  }

  const active=new WeakMap();
  function beginBatch(files,anchor){
    const compose=anchor?.closest?.('.parent-chat-compose,.chat-compose')||anchor||findAnchor();
    if(!compose)return null;
    active.get(compose)?.dismiss();
    const el=document.createElement('div');el.className='medsi-upload-status is-visible';
    el.setAttribute('role','status');
    el.innerHTML='<span class="medsi-upload-spinner" aria-hidden="true"></span><div class="medsi-upload-body"><span class="medsi-upload-label"></span><div class="medsi-upload-track"><span class="medsi-upload-fill"></span></div></div><div class="medsi-upload-actions"></div>';
    const label=el.querySelector('.medsi-upload-label'),fill=el.querySelector('.medsi-upload-fill'),actions=el.querySelector('.medsi-upload-actions');
    const sizes=files.map(f=>Math.max(0,Number(f?.size)||0)),total=sizes.reduce((a,b)=>a+b,0),confirmed=sizes.map(()=>0);
    const title=files.length>1?'Отправляем вложения':/^video\//i.test(files[0]?.type||'')?'Отправляем видео':/^audio\//i.test(files[0]?.type||'')?'Отправляем голосовое сообщение':'Отправляем фото';
    let timer=0,dead=false,lastPercent=0;
    label.textContent=title+'…';el.classList.add('is-indeterminate');
    compose.insertAdjacentElement('afterend',el);
    const dismiss=()=>{if(dead)return;dead=true;clearTimeout(timer);el.remove();if(active.get(compose)===handle)active.delete(compose)};
    const handle={
      dismiss,
      progress(index,bytes){
        if(dead||!Number.isFinite(bytes)||!sizes[index])return;
        confirmed[index]=Math.max(confirmed[index],Math.min(sizes[index],Math.max(0,bytes)));
        const sum=confirmed.reduce((a,b)=>a+b,0);
        if(!sum||!total)return;
        // Reserve the final few percent for S3 and message confirmation.
        lastPercent=Math.max(lastPercent,Math.min(96,Math.floor(sum/total*96)));
        el.classList.remove('is-indeterminate');fill.style.width=lastPercent+'%';
        label.textContent=title+' · '+lastPercent+'%';
      },
      confirm(){if(dead)return;el.classList.remove('is-indeterminate');fill.style.width='96%';label.textContent='Завершаем отправку…'},
      done(){if(dead)return;el.classList.remove('is-indeterminate');el.classList.add('is-done');fill.style.width='100%';label.textContent='Отправлено';timer=setTimeout(dismiss,900)},
      fail(retry,cancel,message){
        if(dead)return;el.classList.remove('is-indeterminate');el.classList.add('is-paused');label.textContent=message||'Отправка приостановлена. Файл сохранён.';
        const again=document.createElement('button');again.type='button';again.textContent='Повторить';again.onclick=()=>{dismiss();retry()};
        const stop=document.createElement('button');stop.type='button';stop.textContent='Отмена';stop.onclick=()=>{dismiss();cancel()};
        actions.replaceChildren(again,stop);
      }
    };
    active.set(compose,handle);return handle;
  }
  window.MedsiUploadUX={beginBatch};

  const originalUpload=t.upload.bind(t);
  t.upload=async function(session,phone,file,onProgress){
    // Full chat sends own the lifecycle, including the final message write.
    if(typeof onProgress==='function')return originalUpload(session,phone,file,onProgress);
    const el=beginBatch([file],findAnchor());
    try{
      const result=await originalUpload(session,phone,file,(bytes)=>el?.progress(0,bytes));
      el?.confirm();el?.done();return result;
    }catch(error){el?.dismiss();throw error}
  };

  function markMedia(media){
    if(!media||media.dataset.medsiMediaUx==='1')return;
    media.dataset.medsiMediaUx='1';
    const wrap=media.closest('.parent-chat-media-frame,.msg-image-wrap');if(!wrap)return;
    const ready=()=>{wrap.classList.add('medsi-media-ready');wrap.classList.remove('medsi-media-error')};
    const fail=()=>{
      const tries=Number(media.dataset.medsiRetry||0);
      if(tries<1&&media.src){
        media.dataset.medsiRetry=String(tries+1);
        const src=media.src;
        setTimeout(()=>{media.src=src+(src.includes('?')?'&':'?')+'retry='+Date.now()},320);
      }else wrap.classList.add('medsi-media-error');
    };
    if(media.tagName==='IMG'){
      if(media.complete&&media.naturalWidth>0)ready();else media.addEventListener('load',ready,{once:true});
      media.addEventListener('error',fail);
    }else{
      if(media.readyState>=1)ready();else media.addEventListener('loadedmetadata',ready,{once:true});
      media.addEventListener('error',fail);
    }
  }

  function scan(root){
    if(root&&root.matches&&root.matches('.parent-chat-media-frame img,.parent-chat-media-frame video,.msg-image-wrap img,.msg-image-wrap video'))markMedia(root);
    (root&&root.querySelectorAll?root:document).querySelectorAll('.parent-chat-media-frame img,.parent-chat-media-frame video,.msg-image-wrap img,.msg-image-wrap video').forEach(markMedia);
  }
  function start(){scan(document);new MutationObserver(list=>list.forEach(m=>m.addedNodes.forEach(n=>{if(n.nodeType===1)scan(n)}))).observe(document.body,{childList:true,subtree:true});}
  if(document.body)start();else document.addEventListener('DOMContentLoaded',start,{once:true});
})();
