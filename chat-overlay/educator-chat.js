(function(){
  const staffRole=window.MedsiStaffRole||'educator';
  const manage=['educator','administrator'].includes(staffRole);
  const messageRole=m=>m?.senderRole||m?.side||'educator';
  const authorLabel=m=>messageRole(m)==='doctor'?'Ваш лечащий врач':messageRole(m)==='psychologist'?'Ваш психолог':'Детское Отделение Медси';
  const THREAD_LOAD_TIMEOUT_MS=8000;
  const REACTIONS=['❤️','👍','👌','🙏','🥰','😁','🔥'];
  const QUICK_REPLIES=window.MedsiQuickReplies;
  const threadCache=new Map();
  const phone10=v=>String(v||'').replace(/\D+/g,'').slice(-10);
  const displayPhone=v=>{const p=phone10(v);return p?'+7'+p:''};
  // Full names stay in the chat heading and identity data; detail rows use
  // only the entered first name, including hyphenated and indeclinable names.
  const shortName=v=>String(v||'').trim().split(/\s+/u)[0]||'—';
  const getCached=p=>threadCache.get(phone10(p))||null;
  const setCached=(p,rows)=>threadCache.set(phone10(p),{rows:Array.isArray(rows)?rows:[],at:Date.now()});

  function fmt(v){const d=new Date(Number(v));return Number.isNaN(d.getTime())?'':d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}
  function messageKey(m){const key=String(m&&m.messageKey||'').trim();return key||['fallback',m&&m.side||'',m&&m.timestamp||'',m&&m.type||'',m&&m.fileId||'',m&&m.text||''].join('|')}
  function messageSig(m){return JSON.stringify([messageRole(m),m&&m.side||'',m&&m.type||'',m&&m.text||'',m&&m.fileId||'',m&&m.reaction||'',m&&m.editedAt||'',m&&m.timestamp||'',m&&m.replyToKey||'',m&&m.reply&&m.reply.messageKey||'',m&&m.reply&&m.reply.text||'',m&&m.readByParent,m&&m.readByParentAt,m&&m.parentRead,m&&m.parentReadAt,m&&m.read_by_parent,m&&m.parent_read_at])}
  function isPending(m){return String(m&&m.messageKey||'').startsWith('pending-')}
  function samePendingMessage(pending,confirmed){return isPending(pending)&&!isPending(confirmed)&&messageRole(pending)===messageRole(confirmed)&&String(pending&&pending.side||'')===String(confirmed&&confirmed.side||'')&&String(pending&&pending.type||'')===String(confirmed&&confirmed.type||'')&&String(pending&&pending.text||'')===String(confirmed&&confirmed.text||'')&&String(pending&&pending.fileId||'')===String(confirmed&&confirmed.fileId||'')&&Math.abs(Number(pending&&pending.timestamp||0)-Number(confirmed&&confirmed.timestamp||0))<120000}
  function preview(c){if(!c)return'';if(c.lastType==='image')return c.lastText||'[Фотография]';if(c.lastType==='video')return c.lastText||'[Видео]';if(c.lastType==='audio')return c.lastText||'[Голосовое сообщение]';if(c.lastType==='gallery')return c.lastText||'[Медиагруппа]';return c.lastText||'Нет сообщений'}
  function replyLabel(r){
    if(!r)return'';
    if(r.text){
      const text=String(r.text).replace(/\s+/gu,' ').trim();
      const max=108;
      if(text.length<=max)return text;
      const prefix=text.slice(0,max+1);
      const boundary=prefix.lastIndexOf(' ');
      // Always stop at a word boundary. Unbroken words are allowed to wrap
      // naturally in CSS rather than being cut in the middle.
      return (boundary>0?prefix.slice(0,boundary):text)+'…';
    }
    if(r.type==='image')return'Фотография';
    if(r.type==='video')return'Видео';
    if(r.type==='audio')return'Голосовое сообщение';
    if(r.type==='gallery')return'Медиагруппа';
    return'Сообщение';
  }
  function mediaUrl(m){const id=String(m&&m.fileId||'');if(m?.type==='gallery')return'';const transport=window.MedsiOverlayTransport;return id&&transport&&typeof transport.mediaUrl==='function'?transport.mediaUrl(id,'w1200'):''}

  function getEyeIconSvg(isRead){
    if(isRead){
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.6 12s3.4-6 9.4-6 9.4 6 9.4 6-3.4 6-9.4 6-9.4-6-9.4-6z"></path><circle cx="12" cy="12" r="2.7"></circle></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13.2c1.7 2.1 4.1 3.2 7 3.2s5.3-1.1 7-3.2"></path><path d="M7.2 15.2 5.8 17"></path><path d="M12 16.4v2.2"></path><path d="m16.8 15.2 1.4 1.8"></path></svg>';
  }

  function mount(overlay,state){
    const transport=window.MedsiOverlayTransport;
    const session=state&&state.session;
    if(!overlay||!transport||!session||!session.token){if(overlay)overlay.showError('Не удалось получить сессию воспитательского чата.');return}

    const oldScreen=document.body.dataset.screen||'';
    overlay.root.classList.add('educator-exact-clone');
    overlay.body.replaceChildren();

    const wrap=document.createElement('div');wrap.className='wrap';
    const frame=document.createElement('article');frame.className='frame';frame.id='frame';
    const rim=document.createElement('div');rim.id='rim';rim.className='rim';
    const scene=document.createElement('div');scene.className='scene';
    const title=document.createElement('h1');title.id='title';title.className='title';title.textContent='Чат с родителями';
    const meta=document.createElement('p');meta.id='meta';meta.className='meta';meta.textContent='Выберите чат с нужным родителем.';
    const screenChats=document.createElement('section');screenChats.id='screenChats';
    const chatList=document.createElement('div');chatList.id='chatList';chatList.className='chat-list';
    const chatListError=document.createElement('p');chatListError.id='chatListError';chatListError.className='error hidden';
    const listRow=document.createElement('div');listRow.className='row';listRow.style.marginTop='14px';
    const btnChatsBack=document.createElement('button');btnChatsBack.id='btnChatsBack';btnChatsBack.className='btn';btnChatsBack.textContent='Назад';
    const btnNewChat=document.createElement('button');btnNewChat.id='btnNewChat';btnNewChat.className='btn btn-teal';btnNewChat.textContent='Написать родителю';
    const btnRefreshChats=document.createElement('button');btnRefreshChats.id='btnRefreshChats';btnRefreshChats.className='btn refresh-btn';btnRefreshChats.title='Обновить список';btnRefreshChats.innerHTML='<span class="refresh-label" aria-hidden="true">⟳</span><span class="refresh-spinner" aria-hidden="true"></span>';
    listRow.append(btnChatsBack,btnNewChat,btnRefreshChats);screenChats.append(chatList,chatListError,listRow);

    const screenChatThread=document.createElement('section');screenChatThread.id='screenChatThread';screenChatThread.className='hidden';
    const chatThreadHeader=document.createElement('div');chatThreadHeader.id='chatThreadHeader';chatThreadHeader.className='chat-info';
    const chatThreadBox=document.createElement('div');chatThreadBox.id='chatThreadBox';chatThreadBox.className='chat-box';
    const chatThreadError=document.createElement('p');chatThreadError.id='chatThreadError';chatThreadError.className='error hidden';
    const chatReplyPreview=document.createElement('div');chatReplyPreview.id='chatReplyPreview';chatReplyPreview.className='chat-reply-preview hidden';chatReplyPreview.innerHTML='<div id="chatReplyPreviewTitle" class="chat-reply-preview-title"></div><div id="chatReplyPreviewText" class="chat-reply-preview-text"></div><button id="chatReplyCancel" type="button" class="chat-reply-cancel" aria-label="Отменить ответ">×</button>';
    const chatCompose=document.createElement('div');chatCompose.className='chat-compose';
    const fileInput=document.createElement('input');fileInput.id='chatImageInput';fileInput.type='file';fileInput.accept='image/*,video/*';fileInput.multiple=true;fileInput.className='hidden';
    const attach=document.createElement('button');attach.id='chatAttachBtn';attach.type='button';attach.className='btn chat-attach-btn';attach.textContent='📎';
    const editorWrap=document.createElement('div');editorWrap.id='chatReplyEditor';editorWrap.className='chat-reply-editor';
    const editor=document.createElement('div');editor.id='chatReplyInput';editor.contentEditable='true';editor.setAttribute('role','textbox');editor.setAttribute('aria-multiline','true');editor.dataset.placeholder='Введите сообщение…';editorWrap.appendChild(editor);
    const send=document.createElement('button');send.id='chatReplySendBtn';send.type='button';send.className='btn btn-mint chat-send-btn';send.textContent='Отправить';
    chatCompose.append(fileInput,attach,editorWrap,send);
    const imagePreview=document.createElement('div');imagePreview.id='chatImagePreview';imagePreview.className='chat-image-preview hidden';imagePreview.innerHTML='<div class="preview-item"><img id="chatImagePreviewImg" src="" alt="Превью фото"><button id="chatImageRemoveBtn" class="preview-remove-btn" type="button" title="Удалить фото">✕</button></div>';
    const threadRow=document.createElement('div');threadRow.className='row';threadRow.style.marginTop='14px';
    const btnThreadBack=document.createElement('button');btnThreadBack.id='btnThreadBack';btnThreadBack.className='btn chat-nav-btn';btnThreadBack.textContent='Назад';
    const btnQuickReplies=document.createElement('button');btnQuickReplies.id='btnQuickReplies';btnQuickReplies.className='btn quick-toggle';btnQuickReplies.textContent='Быстрые ответы';
    const btnVideo=document.createElement('button');btnVideo.id='btnVideo';btnVideo.className='btn btn-sky chat-nav-btn';btnVideo.type='button';btnVideo.textContent='Видео';
    threadRow.append(btnThreadBack,btnQuickReplies,btnVideo);
    const quickPanel=document.createElement('div');quickPanel.id='quickRepliesPanel';quickPanel.className='quick-panel hidden';
    const quickGrid=document.createElement('div');quickGrid.className='quick-grid';
    const quickDefs=[['meetings','Встречи с детьми','quick-red'],['meetTime','Время встреч','quick-orange'],['calls','Звонки детям','quick-yellow'],['therapy','Терапия и препараты','quick-green'],['delivery','Доставка еды и вещей','quick-cyan'],['reportDelay','Задержка отчёта','quick-indigo'],['groupTherapyParticipants','Участники групповой терапии','quick-indigo'],['routine','Режим дня','quick-blue'],['writeTopic','Пишите по делу','quick-purple'],['doctors','Контакты врачей','quick-doctors']];
    quickDefs.forEach(([key,label,cls])=>{const b=document.createElement('button');b.type='button';b.className='quick-btn '+cls;b.textContent=label;b.onclick=()=>{editor.textContent=QUICK_REPLIES[key];quickPanel.classList.add('hidden');focusEditor()};quickGrid.appendChild(b)});
    quickPanel.appendChild(quickGrid);
    screenChatThread.append(chatThreadHeader,chatThreadBox,chatThreadError,chatReplyPreview,chatCompose,imagePreview,threadRow,quickPanel);

    scene.append(title,meta,screenChats,screenChatThread);frame.append(rim,scene);wrap.appendChild(frame);overlay.body.appendChild(wrap);
    if(window.MedsiChatListUI)window.MedsiChatListUI.install();


    let bucket='unread';
    let currentChats=[];
    let activeChat=null;
    let activeRows=[];
    let replyTo=null;
    let editing=null;
    let pendingFiles=[];
    let pendingUrls=[];
    let pendingMessageId='';
    let sending=false;
    let disposed=false;
    let threadRequestId=0;
    let chatsRequestId=0;
    let initialMessagesRendered=false;
    let voiceComposer=null,mediaStatus=null;
    function showListScreen(){
      document.body.dataset.screen='screenChats';
      title.textContent='Чат с родителями';
      meta.textContent=bucket==='read'?'Прочитанные чаты':'Выберите чат с нужным родителем.';
      screenChats.classList.remove('hidden');
      // Navigation must remain usable while the list request is pending.
      screenChats.classList.add('overlay-screen-ready');
      screenChatThread.classList.add('hidden');
    }
    function showThreadScreen(){document.body.dataset.screen='screenChatThread';screenChats.classList.add('hidden');screenChatThread.classList.remove('hidden')}
    function setRefresh(v){btnRefreshChats.classList.toggle('loading',!!v);btnRefreshChats.disabled=!!v}

    function makeReadToggle(chat,isRead){
      const toggle=document.createElement('span');toggle.className='chat-read-toggle';toggle.setAttribute('role','button');toggle.setAttribute('tabindex','0');
      const setState=value=>{toggle.classList.toggle('is-read',!!value);toggle.classList.toggle('is-unread',!value);toggle.innerHTML=getEyeIconSvg(!!value);toggle.title=value?'Пометить непрочитанным':'Пометить прочитанным'};
      setState(isRead);
      const activate=async event=>{
        event.preventDefault();event.stopPropagation();
        if(toggle.classList.contains('is-busy'))return;
        toggle.classList.add('is-busy');
        try{
          if(isRead){await transport.markUnread(session,chat.phone)}
          else{await transport.markRead(session,'educator',chat.phone)}
          await loadChats(false);
        }catch(err){overlay.showError(err.message)}finally{toggle.classList.remove('is-busy')}
      };
      toggle.onclick=activate;toggle.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')activate(e)};
      return toggle;
    }
    function makeControls(chat,isRead){
      const controls=document.createElement('div');controls.className='chat-controls';
      controls.append(makeReadToggle(chat,isRead));
      return controls;
    }
    function makeCard(chat){
      const card=document.createElement('button');card.className='chat-card'+(chat.hasUnread?' unread':'');card.type='button';card.dataset.phone=chat.phone||'';
      const cardTitle=document.createElement('div');cardTitle.className='chat-card-title';cardTitle.textContent=((typeof window!=='undefined'&&window.MedsiPatients?.displayChildName?.(chat.childName,window.MedsiStaffRole||'educator'))||chat.childName)||'Без имени ребёнка';
      if(['educator','administrator'].includes(staffRole)&&typeof chat.online==='boolean'){
        const dot=document.createElement('span');dot.className='medsi-chat-presence'+(chat.online?' is-online':'');dot.dataset.presenceCheckedAt=String(Date.now());dot.setAttribute('role','img');dot.setAttribute('aria-label',chat.online?'Онлайн':'Не в сети');cardTitle.appendChild(dot);
      }
      const cardMeta=document.createElement('div');cardMeta.className='chat-card-meta';cardMeta.textContent=(chat.relationship||'Родитель')+' '+shortName(chat.parentName)+'\nТелефон: '+(chat.phone?displayPhone(chat.phone):'—');
      const last=document.createElement('div');last.className='chat-card-last '+(chat.lastSide==='educator'?'educator':'parent');last.textContent=preview(chat);
      card.append(makeControls(chat,!chat.hasUnread),cardTitle,cardMeta,last);
      card.onclick=e=>{if(e.target.closest('.chat-read-toggle'))return;activeChat=chat;openThread(chat)};
      return card;
    }
    function renderList(){
      chatList.replaceChildren();
      if(bucket==='read'){
        const w=document.createElement('div');w.style.cssText='text-align:center; margin-bottom:12px; padding:12px;';
        const b=document.createElement('button');b.className='btn';b.style.cssText='width:100%; max-width:100%;';b.textContent='← Вернуться к непрочитанным';b.onclick=()=>{bucket='unread';loadChats(false)};w.appendChild(b);chatList.appendChild(w);
      }
      if(!currentChats.length){const e=document.createElement('div');e.className='chat-empty';e.textContent=bucket==='read'?'Прочитанных чатов нет.':'Новых сообщений нет.';chatList.appendChild(e)}
      currentChats.forEach(c=>chatList.appendChild(makeCard(c)));
      if(bucket==='unread'){
        const w=document.createElement('div');w.style.cssText='text-align:center; margin-top:20px; padding:16px; border-top:1px solid rgba(36,211,218,0.18);';
        const b=document.createElement('button');b.className='btn';b.style.cssText='width:100%; max-width:100%;';b.textContent='Открыть прочитанные чаты';b.onclick=()=>{bucket='read';loadChats(false)};w.appendChild(b);chatList.appendChild(w);
      }
    }
    async function loadChats(spinner){
      const requestId=++chatsRequestId;
      showListScreen();if(spinner)setRefresh(true);
      if(!chatList.childElementCount)chatList.innerHTML='<div class="chat-empty">Загрузка...</div>';
      try{
        const res=await transport.chats(session,bucket,{fresh:true});
        if(disposed||requestId!==chatsRequestId)return;
        currentChats=(res&&res.chats||[]).slice().sort((a,b)=>Number(b.lastTimestamp||0)-Number(a.lastTimestamp||0));
        renderList();
        overlay.clearError();
      }catch(err){
        if(!disposed&&requestId===chatsRequestId){
          if(!currentChats.length){
            const state=document.createElement('div');state.className='chat-empty';
            const label=document.createElement('p');label.textContent='Не удалось получить список чатов.';
            const retry=document.createElement('button');retry.type='button';retry.className='btn';retry.textContent='Повторить';retry.onclick=()=>loadChats(true);
            state.append(label,retry);chatList.replaceChildren(state);
          }
          overlay.showError(err.message||'Не удалось получить список чатов.');
        }
      }finally{if(requestId===chatsRequestId)setRefresh(false)}
    }
    const refreshChats=()=>loadChats(true);
    document.addEventListener('medsi:refresh-educator-chats',refreshChats);

    function renderThreadHeader(chat){
      chatThreadHeader.replaceChildren();
      const details=document.createElement('div');details.className='chat-identity-details';
      const heading=document.createElement('div');heading.className='chat-identity-title';heading.textContent=((typeof window!=='undefined'&&window.MedsiPatients?.displayChildName?.(chat.childName,window.MedsiStaffRole||'educator'))||chat.childName)||'Без имени ребёнка';
      const parent=document.createElement('div');parent.className='chat-identity-parent';parent.textContent=(chat.relationship||'Родитель')+' '+shortName(chat.parentName);
      const phone=document.createElement('div');phone.className='chat-identity-phone';phone.textContent='Телефон: '+(displayPhone(chat.phone)||'—');
      details.append(heading,parent,phone);
      chatThreadHeader.append(details);
    }
    function threadWithTimeout(phone){
      return new Promise((resolve,reject)=>{
        let settled=false;
        const timer=setTimeout(()=>{if(settled)return;settled=true;const error=new Error('Сервер чата отвечает слишком долго.');error.code='THREAD-TIMEOUT';reject(error)},THREAD_LOAD_TIMEOUT_MS);
        Promise.resolve(transport.thread(session,phone,'',100)).then(
          value=>{if(settled)return;settled=true;clearTimeout(timer);resolve(value)},
          error=>{if(settled)return;settled=true;clearTimeout(timer);reject(error)}
        );
      });
    }
    function showThreadLoadFailure(){
      if(activeRows.length)return;
      const state=document.createElement('div');state.className='chat-empty';state.dataset.state='error';
      const message=document.createElement('div');message.textContent='Не удалось получить сообщения.';
      const retry=document.createElement('button');retry.type='button';retry.className='btn';retry.textContent='Повторить';retry.style.cssText='display:block;width:auto;min-width:140px;margin:12px auto 0;padding:10px 18px;';
      retry.onclick=()=>{retry.disabled=true;message.textContent='Повторяем запрос…';refreshThread(false)};
      state.append(message,retry);chatThreadBox.replaceChildren(state);
    }
    function messageNode(m,quiet){
      const el=document.createElement('div');el.className='msg '+(m.side==='educator'?'educator':'parent');el.dataset.medsiMessageKey=messageKey(m);el.dataset.medsiMessageSignature=messageSig(m);if(m.side==='educator')el.dataset.senderRole=messageRole(m);if(quiet)el.dataset.medsiAnimated='1';
      const author=document.createElement('div');author.className='msg-author';
      author.textContent=m.side==='parent'
        ?(activeChat?.relationship||'Родитель')+' '+shortName(activeChat?.parentName)
        :authorLabel(m);
      el.appendChild(author);
      if(m.reply){const q=document.createElement('div');q.className='msg-reply-quote';q.textContent=replyLabel(m.reply);el.appendChild(q)}
      if(m.type==='gallery'&&window.MedsiChatGallery){
        const gallery=window.MedsiChatGallery.render(m.fileId,window.MedsiOverlayTransport);
        if(gallery)el.appendChild(gallery);
      }
      if(m.type==='audio'&&window.MedsiVoiceComposer){const player=window.MedsiVoiceComposer.player(mediaUrl(m));if(player)el.appendChild(player);}
      const url=m.type==='audio'?'':mediaUrl(m),previewUrl=m.type==='image'&&window.MedsiOverlayTransport&&typeof window.MedsiOverlayTransport.mediaPreviewUrl==='function'?window.MedsiOverlayTransport.mediaPreviewUrl(m.fileId,'w960'):url;if(url){const wrap=document.createElement('div');wrap.className='msg-image-wrap';const media=document.createElement(m.type==='video'?'video':'img');if(m.type==='image'){media.loading='lazy';media.decoding='async';}const markReady=()=>{wrap.classList.add('loaded','medsi-media-ready');};media.addEventListener('load',markReady,{once:true});media.addEventListener('loadedmetadata',markReady,{once:true});let retries=0;media.addEventListener('error',()=>{if(m.type==='image'&&retries++<1){setTimeout(()=>{media.src=previewUrl;},800);}else wrap.classList.add('medsi-media-error');});if(m.type==='video'){media.controls=true;media.preload='metadata';media.playsInline=true}wrap.appendChild(media);el.appendChild(wrap);media.src=previewUrl;if((media.tagName==='IMG'&&media.complete&&media.naturalWidth>0)||(media.tagName==='VIDEO'&&media.readyState>=1))markReady()}
      if(m.text){const body=document.createElement('div');body.className='msg-body';body.textContent=String(m.text);el.appendChild(body)}
      if(m.reaction){const r=document.createElement('span');r.className='msg-reaction';r.textContent=m.reaction;el.appendChild(r)}
      const time=document.createElement('span');time.className='msg-time';time.textContent=[fmt(m.timestamp),m.editedAt?'изм.':''].filter(Boolean).join(' · ');el.appendChild(time);
      const openContext=e=>openMessageMenu(m,el,e);el.onclick=openContext;el.oncontextmenu=openContext;el.addEventListener('medsi:message-longpress',openContext);return el;
    }
    function renderRows(nextRows,stick=true,opts){
      const previousRows=activeRows,updatedRows=Array.isArray(nextRows)?nextRows:[],oldTop=chatThreadBox.scrollTop;
      const animateInitial=!!(opts&&opts.animateInitial)&&!initialMessagesRendered;
      if(!updatedRows.length){
        activeRows=[];
        initialMessagesRendered=true;
        const existingEmpty=chatThreadBox.querySelector(':scope > .chat-empty');
        if(existingEmpty&&existingEmpty.dataset.state==='empty')return;
        const empty=document.createElement('div');empty.className='chat-empty';empty.dataset.state='empty';empty.textContent='Сообщений пока нет.';chatThreadBox.replaceChildren(empty);return
      }
      const existing=new Map([...chatThreadBox.children].filter(el=>el.matches&&el.matches('.msg')&&el.dataset.medsiMessageKey).map(el=>[el.dataset.medsiMessageKey,el]));
      const hadMessages=existing.size>0,hasStableOverlap=updatedRows.some(m=>existing.has(messageKey(m))),quietAllNew=hadMessages&&!hasStableOverlap;
      const existingOrder=[...chatThreadBox.children].filter(el=>el.matches&&el.matches('.msg')).map(el=>el.dataset.medsiMessageKey||'');
      const sameOrder=existingOrder.length===updatedRows.length&&updatedRows.every((m,index)=>existingOrder[index]===messageKey(m));
      if(sameOrder){
        updatedRows.forEach(m=>{const old=existing.get(messageKey(m));if(old&&old.dataset.medsiMessageSignature!==messageSig(m))old.replaceWith(messageNode(m,true))});
        activeRows=updatedRows;
        return;
      }
      const pendingRows=previousRows.filter(isPending),usedPending=new Set();
      const nodes=updatedRows.map((m,index)=>{const key=messageKey(m),sig=messageSig(m),old=existing.get(key);if(old&&old.dataset.medsiMessageSignature===sig)return old;if(old)return messageNode(m,true);const pending=pendingRows.find(row=>!usedPending.has(messageKey(row))&&samePendingMessage(row,m));if(pending)usedPending.add(messageKey(pending));const newest=previousRows.length?Number(previousRows[previousRows.length-1]?.timestamp||0):0;const append=initialMessagesRendered&&stick&&!quietAllNew&&(!previousRows.length||Number(m.timestamp||0)>=newest)&&index>=updatedRows.length-6;const quiet=!!pending||quietAllNew||(!append&&(!animateInitial||(!hadMessages&&index<updatedRows.length-14)));const node=messageNode(m,quiet);if(append&&!quiet)node.classList.add('medsi-message-new');return node});
      activeRows=updatedRows;
      initialMessagesRendered=true;
      const fragment=document.createDocumentFragment();nodes.forEach(node=>fragment.appendChild(node));chatThreadBox.replaceChildren(fragment)
      requestAnimationFrame(()=>{if(stick)chatThreadBox.scrollTo({top:chatThreadBox.scrollHeight,behavior:'auto'});else if(opts&&opts.preserveExact)chatThreadBox.scrollTop=Math.max(0,oldTop)})
    }
    async function refreshThread(preserve,silent=false){
      if(!activeChat)return;
      const targetPhone=phone10(activeChat.phone);
      const requestId=++threadRequestId;
      const gap=chatThreadBox.scrollHeight-chatThreadBox.scrollTop-chatThreadBox.clientHeight;
      try{
        const res=await threadWithTimeout(targetPhone);
        if(disposed)return;
        if(requestId!==threadRequestId||!activeChat||phone10(activeChat.phone)!==targetPhone)return;
      const receivedRows=Array.isArray(res&&res.messages)?res.messages:[];
      const pendingRows=activeRows.filter(isPending).filter(pending=>!receivedRows.some(row=>samePendingMessage(pending,row)));
      const nextRows=receivedRows.concat(pendingRows);
        setCached(targetPhone,nextRows);
        renderRows(nextRows,!preserve||gap<80,{preserveExact:preserve&&gap>80,animateInitial:!initialMessagesRendered});
      }catch(err){
        if(requestId===threadRequestId&&activeChat&&phone10(activeChat.phone)===targetPhone){if(!silent){showThreadLoadFailure();overlay.showError(err.message||'Не удалось загрузить чат.')}}
      }
    }
    async function openThread(chat){
      threadRequestId++;
      voiceComposer?.reset();setReply(null);editing=null;clearFile();editor.textContent='';
      activeRows=[];
      initialMessagesRendered=false;
      activeChat=chat;voiceComposer?.sync();
      if(window.MedsiMediaPreload)window.MedsiMediaPreload.reset();
      showThreadScreen();renderThreadHeader(chat);
      const cached=getCached(chat.phone);
      if(cached){chatThreadBox.replaceChildren();renderRows(cached.rows,true,{animateInitial:true});}
      else{
        const connecting=document.createElement('div');connecting.className='chat-empty';connecting.dataset.state='connecting';connecting.textContent='Подключаемся к чату…';chatThreadBox.replaceChildren(connecting);
      }
      await refreshThread(false);
      if(!activeChat||phone10(activeChat.phone)!==phone10(chat.phone))return;
      transport.markRead(session,'educator',chat.phone).catch(()=>{});chat.hasUnread=false
    }
    function applyLiveRows(phone,nextRows){
      if(disposed||!activeChat||phone10(activeChat.phone)!==phone10(phone))return false;
      const stick=chatThreadBox.scrollHeight-chatThreadBox.scrollTop-chatThreadBox.clientHeight<90;
      setCached(phone,nextRows);renderRows(nextRows,stick,{preserveExact:!stick});
      transport.markRead(session,'educator',phone).catch(()=>{});activeChat.hasUnread=false;return true
    }
    window.__medsiEducatorApplyThreadRefresh=applyLiveRows;

    const contextMenu=document.createElement('div');contextMenu.id='chatContextMenu';contextMenu.className='chat-context-menu hidden';contextMenu.innerHTML='<div class="chat-context-reactions"></div><div class="chat-context-actions"></div>';document.body.appendChild(contextMenu);
    function closeMessageMenu(){contextMenu.classList.add('hidden');contextMenu.querySelector('.chat-context-reactions').replaceChildren();contextMenu.querySelector('.chat-context-actions').replaceChildren()}
    function contextAction(icon,label,fn,danger){const b=document.createElement('button');b.type='button';b.className='chat-context-action'+(danger?' danger':'');b.innerHTML='<span class="chat-context-action-icon">'+icon+'</span><span></span>';b.lastChild.textContent=label;b.onclick=()=>{closeMessageMenu();fn()};return b}
    function editorText(){return String(editor.innerText||editor.textContent||'').replace(/\r\n?/g,'\n').trim()}
    function focusEditor(){
      if(disposed||!activeChat||sending||document.body.dataset.screen!=='screenChatThread'||screenChatThread.classList.contains('hidden')||!editor.isConnected)return;
      requestAnimationFrame(()=>{
        if(disposed||!activeChat||sending||document.body.dataset.screen!=='screenChatThread'||screenChatThread.classList.contains('hidden')||!editor.isConnected)return;
        try{editor.focus({preventScroll:true})}catch(_){editor.focus()}
      });
    }
    function setReply(m){replyTo=m||null;chatReplyPreview.classList.toggle('hidden',!replyTo);chatReplyPreview.querySelector('#chatReplyPreviewTitle').textContent=replyTo?'Ответ на сообщение':'';chatReplyPreview.querySelector('#chatReplyPreviewText').textContent=replyTo?replyLabel(replyTo):'';if(replyTo){editing=null;focusEditor()}}
    function setEdit(m){editing=m||null;if(editing){replyTo=null;chatReplyPreview.classList.add('hidden');editor.textContent=String(editing.text||'');voiceComposer?.sync();focusEditor()}}
    function openMessageMenu(m,el,e){
      if(!m||!m.messageKey||String(m.messageKey).startsWith('pending-')||e.type==='click'&&e.target?.closest?.('audio,video,button,.medsi-voice-player'))return;e.preventDefault();e.stopPropagation();closeMessageMenu();
      const rs=contextMenu.querySelector('.chat-context-reactions');REACTIONS.forEach(r=>{const b=document.createElement('button');b.className='msg-reaction-btn';b.type='button';b.textContent=r;b.onclick=async()=>{closeMessageMenu();try{await transport.react(session,m.messageKey,r);refreshThread(true)}catch(err){overlay.showError(err.message)}};rs.appendChild(b)});
      const acts=contextMenu.querySelector('.chat-context-actions');acts.appendChild(contextAction('↩','Ответить',()=>setReply(m)));const own=m.side==='educator'&&(staffRole==='administrator'||messageRole(m)===staffRole);if(own&&['text','image','video'].includes(m.type))acts.appendChild(contextAction('✎','Редактировать',()=>setEdit(m)));if(own||(manage&&m.side==='parent'))acts.appendChild(contextAction('⌫','Удалить',async()=>{if(!confirm('Удалить это сообщение?'))return;try{await transport.remove(session,'educator',m.messageKey);refreshThread(false)}catch(err){overlay.showError(err.message)}},true));
      contextMenu.classList.remove('hidden');const r=el.getBoundingClientRect(),w=310;contextMenu.style.left=Math.min(innerWidth-w-12,Math.max(12,r.left+(r.width-w)/2))+'px';let top=r.bottom+8;if(top+220>innerHeight)top=Math.max(12,r.top-220);contextMenu.style.top=top+'px';
    }

    function clearFile(){
      mediaStatus?.dismiss();mediaStatus=null;pendingFiles=[];pendingMessageId='';
      pendingUrls.forEach(url=>URL.revokeObjectURL(url));pendingUrls=[];
      imagePreview.replaceChildren();imagePreview.classList.add('hidden');voiceComposer?.sync();
    }
    function drawFilePreview(){
      imagePreview.replaceChildren();
      pendingFiles.forEach((file,index)=>{
        const tile=document.createElement('div');tile.className='preview-item';
        const media=document.createElement(file.type.startsWith('video/')?'video':'img');
        media.src=pendingUrls[index];
        if(media.tagName==='VIDEO'){media.muted=true;media.preload='metadata';media.playsInline=true}
        else media.alt='Вложение '+(index+1);
        const remove=document.createElement('button');remove.type='button';remove.className='preview-remove-btn';
        remove.textContent='×';remove.setAttribute('aria-label','Убрать вложение '+(index+1));
        remove.onclick=()=>{
          if(sending)return;
          mediaStatus?.dismiss();mediaStatus=null;
          URL.revokeObjectURL(pendingUrls[index]);
          pendingUrls.splice(index,1);pendingFiles.splice(index,1);
          if(!pendingFiles.length){clearFile();return}
          pendingMessageId='';drawFilePreview();
        };
        tile.append(media,remove);imagePreview.append(tile);
      });
      imagePreview.classList.toggle('hidden',!pendingFiles.length);voiceComposer?.sync();
    }
    function setSending(v){sending=!!v;send.disabled=sending;attach.disabled=sending;editor.contentEditable=sending?'false':'true';voiceComposer?.sync()}
    async function submit(){
      if(!activeChat||sending||voiceComposer?.hasDraft())return;const value=transport.normalizeEducatorText(editorText());if(!value&&!pendingFiles.length)return;setSending(true);
      const targetChat=activeChat;
      const targetPhone=phone10(targetChat.phone);
      const targetFiles=pendingFiles.slice();
      const targetMessageId=pendingMessageId;
      const targetReply=replyTo;
      const targetEditing=editing;
      let status=null;
      try{
        if(targetEditing){
          await transport.edit(session,'educator',targetEditing.messageKey,value);
          if(activeChat===targetChat){editing=null;editor.textContent='';await refreshThread(false)}
        }
        else if(targetFiles.length){
          overlay.clearError();status=window.MedsiUploadUX?.beginBatch(targetFiles,chatCompose);mediaStatus=status;
          const uploaded=[];
          for(const [index,file] of targetFiles.entries()){
            if(disposed||activeChat!==targetChat)throw Error('Чат закрыт.');
            const up=await transport.upload(session,targetPhone,file,bytes=>status?.progress(index,bytes));status?.progress(index,file.size);
            uploaded.push({fileId:up.fileId,type:up.type||(file.type.startsWith('video/')?'video':'image')});
          }
          const group=uploaded.length>1;
          const media=group
            ?{type:'gallery',fileId:window.MedsiChatGallery.pack(uploaded)}
            :uploaded[0];
          if(disposed||activeChat!==targetChat)throw Error('Чат закрыт.');
          status?.confirm();const sent=await transport.sendMessage(session,'educator',targetPhone,{
            ...media,text:value,clientMessageId:targetMessageId||undefined,
            replyToKey:targetReply&&targetReply.messageKey||''
          });
          if(!disposed&&activeChat===targetChat){
            status?.done();if(mediaStatus===status)mediaStatus=null;editor.textContent='';setReply(null);clearFile();
            const confirmed=sent?.message;if(confirmed?.messageKey&&!activeRows.some(m=>messageKey(m)===confirmed.messageKey))renderRows(activeRows.concat(confirmed));
            refreshThread(false,true).catch(()=>{});
          }
        }
        else{
          const optimistic={side:'educator',senderRole:staffRole,type:'text',text:value,timestamp:Date.now(),messageKey:'pending-'+Date.now().toString(36)};
          renderRows(activeRows.concat(optimistic));editor.textContent='';
          await transport.sendMessage(session,'educator',targetPhone,{type:'text',text:value,replyToKey:targetReply&&targetReply.messageKey||''});
          if(activeChat===targetChat){setReply(null);setSending(false);refreshThread(false)}
          return
        }
      }catch(err){
        if(!disposed&&activeChat===targetChat){
          if(status){const message=Number(err?.status)===413?'Файл слишком большой.':Number(err?.status)===415?'Формат файла не поддерживается.':undefined;status.fail(()=>submit(),clearFile,message)}
          else overlay.showError(err.message||'Не удалось отправить сообщение.');
        }else status?.dismiss();
      }finally{if(!disposed){setSending(false);if(!targetFiles.length)focusEditor()}}
    }

    btnChatsBack.onclick=()=>overlay.close();
    btnNewChat.onclick=()=>overlay.showError('Экран выбора нового родителя перенесём следующим блоком из оригинала.');
    btnRefreshChats.onclick=()=>loadChats(true);
    btnThreadBack.onclick=()=>{threadRequestId++;voiceComposer?.reset();activeChat=null;voiceComposer?.sync();setReply(null);editing=null;clearFile();editor.textContent='';bucket='unread';loadChats(false)};
    btnQuickReplies.onclick=()=>quickPanel.classList.toggle('hidden');
    btnVideo.onclick=()=>fileInput.click();
    attach.onclick=()=>{if(!voiceComposer?.hasDraft())fileInput.click();else overlay.showError('Сначала отправьте или отмените голосовое сообщение.');};
    send.onclick=submit;
    fileInput.onchange=()=>{
      const files=Array.from(fileInput.files||[]);fileInput.value='';
      if(!files.length)return;
      if(files.length>10){overlay.showError('Можно прикрепить не более 10 файлов.');return}
      const maxBytes=Number(transport.maxUploadBytes||100*1024*1024);
      const maxVideo=Number(transport.maxVideoUploadBytes||maxBytes);
      const hasVideo=files.some(f=>f.type.startsWith('video/'));
      const totalLimit=hasVideo?Math.max(150*1024*1024,maxVideo):150*1024*1024;
      if(files.some(f=>(!f.type.startsWith('image/')&&!f.type.startsWith('video/'))||
          f.size>(f.type.startsWith('video/')?maxVideo:maxBytes))||
         files.filter(f=>f.type.startsWith('image/')).reduce((sum,f)=>sum+f.size,0)>150*1024*1024||
         files.reduce((sum,f)=>sum+f.size,0)>totalLimit){
        overlay.showError('Фото до 100 МБ каждое и 150 МБ вместе. Видео до '+(maxVideo/1024/1024)+' МБ; вся отправка до '+(totalLimit/1024/1024)+' МБ.');return
      }
      clearFile();pendingFiles=files;pendingUrls=files.map(file=>URL.createObjectURL(file));
      pendingMessageId=(crypto.randomUUID?crypto.randomUUID():'gallery_'+Date.now().toString(36));
      drawFilePreview();
    };
    chatReplyPreview.querySelector('#chatReplyCancel').onclick=()=>setReply(null);
    document.addEventListener('click',closeMessageMenu);

    const voiceReplies=new WeakMap();
    voiceComposer=window.MedsiVoiceComposer?.mount({composer:chatCompose,input:editor,hasContent:()=>!!editorText()||!!pendingFiles.length||!!editing,getContext:()=>!disposed&&activeChat?activeChat:null,canStart:()=>!sending&&!editing&&!pendingFiles.length,onError:message=>overlay.showError(message),send:async(file,id,target)=>{
      if(disposed||activeChat!==target||sending||editing||pendingFiles.length)throw Error('Завершите текущую отправку и повторите.');
      if(!voiceReplies.has(file))voiceReplies.set(file,replyTo?.messageKey||'');
      setSending(true);
      try{
        const phone=phone10(target.phone),up=await transport.upload(session,phone,file,()=>{});
        if(disposed||activeChat!==target)throw Error('Чат закрыт.');
        if(up.type!=='audio')throw Error('Сервер не подтвердил голосовое сообщение.');
        const sent=await transport.sendMessage(session,'educator',phone,{type:'audio',fileId:up.fileId,text:'',clientMessageId:id,replyToKey:voiceReplies.get(file)});
        if(!disposed&&activeChat===target){if(replyTo?.messageKey===voiceReplies.get(file))setReply(null);const confirmed=sent?.message;if(confirmed?.messageKey&&!activeRows.some(m=>messageKey(m)===confirmed.messageKey))renderRows(activeRows.concat(confirmed));refreshThread(false,true).catch(()=>{});}
      }finally{if(!disposed)setSending(false);}
    }});
    loadChats(false);
    return()=>{
      disposed=true;
      document.removeEventListener('medsi:refresh-educator-chats',refreshChats);
      if(window.__medsiEducatorApplyThreadRefresh===applyLiveRows)delete window.__medsiEducatorApplyThreadRefresh;
      voiceComposer?.dispose();clearFile();document.removeEventListener('click',closeMessageMenu);
      contextMenu.remove();
      overlay.root.classList.remove('educator-exact-clone');
      if(oldScreen)document.body.dataset.screen=oldScreen;else delete document.body.dataset.screen;
    };
  }

  window.MedsiEducatorOverlayChat={mount};
})();
