(function(){
  if(window.MedsiStaffPreview)return;
  const transport=window.MedsiOverlayTransport;
  if(!transport||transport.__medsiPrewarmWrapped)return;
  transport.__medsiPrewarmWrapped=true;

  const role=window.MedsiStaffRole||'educator';
  if(!window.MedsiStaffPermissions.can(role,'chats'))return;
  const SESSION_KEY='medsi_d1_educator_session_v1'+(role==='educator'?'':'_'+role);
  const listCache=new Map(),threadCache=new Map(),listInFlight=new Map(),threadInFlight=new Map();
  let sessionRequest=null,startedForToken='',backgroundRun=0;
  const original={chats:transport.chats.bind(transport),thread:transport.thread.bind(transport),sendMessage:transport.sendMessage.bind(transport),markRead:transport.markRead.bind(transport),markUnread:transport.markUnread.bind(transport),remove:transport.remove.bind(transport),pin:transport.pin.bind(transport)};
  const phone10=v=>String(v||'').replace(/\D+/g,'').slice(-10),now=()=>Date.now();
  const sameSession=(a,b)=>!!(a&&b&&a.token&&b.token&&a.token===b.token);
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  function savedSession(){try{const s=JSON.parse(localStorage.getItem(SESSION_KEY)||'null');if(!s||!s.token)return null;if(Number(s.expiresAt||0)&&Number(s.expiresAt)<=Date.now()+3000)return null;return s}catch(_){return null}}
  function listKey(session,bucket){return String(session&&session.token||'').slice(-18)+'|'+String(bucket||'all')}
  function threadKey(session,phone,before,limit){return String(session&&session.token||'').slice(-18)+'|'+phone10(phone)+'|'+String(before||'')+'|'+String(limit||50)}
  async function fetchList(session,bucket,forceFresh){const key=listKey(session,bucket);if(!forceFresh&&listInFlight.has(key))return listInFlight.get(key);const p=original.chats(session,bucket).then(res=>{listCache.set(key,{value:res,at:now()});return res}).finally(()=>{if(listInFlight.get(key)===p)listInFlight.delete(key)});if(!forceFresh)listInFlight.set(key,p);return p}
  async function fetchThread(session,phone,before,limit){const key=threadKey(session,phone,before,limit);if(threadInFlight.has(key))return threadInFlight.get(key);const p=original.thread(session,phone,before,limit).then(res=>{threadCache.set(key,{value:res,at:now()});return res}).finally(()=>threadInFlight.delete(key));threadInFlight.set(key,p);return p}
  async function warmThread(session,phone){const key=threadKey(session,phone,'',100);const cached=threadCache.get(key);if(cached&&now()-cached.at<45000)return cached.value;try{const res=await original.thread(session,phone,'',100);threadCache.set(key,{value:res,at:now()});return res}catch(_){return null}}
  transport.chats=function(session,bucket,options){
    if(options&&options.fresh)return fetchList(session,bucket,true);
    const key=listKey(session,bucket),cached=listCache.get(key);
    if(cached&&now()-cached.at<=3500)return Promise.resolve(cached.value)
    return fetchList(session,bucket)
  };
  transport.thread=function(session,phone,before,limit,options){
    if(options&&options.fresh)return fetchThread(session,phone,before,limit);
    const key=threadKey(session,phone,before,limit),cached=threadCache.get(key);
    if(cached&&now()-cached.at<=5000)return Promise.resolve(cached.value)
    return fetchThread(session,phone,before,limit)
  };
  function clearLists(session){const prefix=String(session&&session.token||'').slice(-18)+'|';[...listCache.keys()].forEach(k=>{if(k.startsWith(prefix))listCache.delete(k)})}
  function clearPhoneThreads(session,phone){const prefix=String(session&&session.token||'').slice(-18)+'|'+phone10(phone)+'|';[...threadCache.keys()].forEach(k=>{if(k.startsWith(prefix))threadCache.delete(k)})}
  transport.sendMessage=async function(session,role,phone,message){const res=await original.sendMessage(session,role,phone,message);clearPhoneThreads(session,phone);clearLists(session);return res};
  transport.markRead=async function(session,role,phone){const res=await original.markRead(session,role,phone);clearLists(session);return res};
  transport.markUnread=async function(session,phone){const res=await original.markUnread(session,phone);clearLists(session);return res};
  transport.remove=async function(session,role,key){const res=await original.remove(session,role,key);clearLists(session);threadCache.clear();return res};
  transport.pin=async function(session,phone,bucket){const res=await original.pin(session,phone,bucket);clearLists(session);return res};

  function networkAllowsThreadWarm(){const c=navigator.connection||navigator.mozConnection||navigator.webkitConnection;if(c&&c.saveData)return false;const type=String(c&&c.effectiveType||'').toLowerCase();return type!=='slow-2g'&&type!=='2g'}
  function uniquePhones(chats){const seen=new Set(),out=[];(chats||[]).forEach(chat=>{const p=phone10(chat&&chat.phone);if(p&&!seen.has(p)){seen.add(p);out.push(p)}});return out}
  async function warmPriority(session,chats,runId){
    if(!networkAllowsThreadWarm())return;
    const phones=uniquePhones(chats).slice(0,2);
    if(!phones.length)return;
    await sleep(700);
    for(const phone of phones){
      if(runId!==backgroundRun||document.hidden||!sameSession(savedSession(),session))return;
      await warmThread(session,phone);
      await sleep(220);
    }
  }
  async function start(session){
    if(!session||!session.token||startedForToken===session.token)return;
    startedForToken=session.token;
    const runId=++backgroundRun;
    try{
      const [u,r]=await Promise.all([fetchList(session,'unread').catch(()=>({chats:[]})),fetchList(session,'read').catch(()=>({chats:[]}))]);
      if(runId!==backgroundRun||!sameSession(savedSession(),session))return;
      const unread=Array.isArray(u&&u.chats)?u.chats:[];
      // Warm the lists immediately, but do not crawl every thread in the background.
      // On constrained workplace Wi-Fi that extra traffic can starve the foreground chat request.
      warmPriority(session,unread,runId).catch(()=>{});
      return r;
    }catch(_){}
  }
  async function ensureSession(){
    const provider=window.MedsiEducatorSession;
    if(!provider){const existing=savedSession();if(existing)start(existing);return existing}
    if(sessionRequest)return sessionRequest;
    sessionRequest=provider.get().then(s=>{if(s)start(s);return s}).catch(()=>null).finally(()=>{sessionRequest=null});
    return sessionRequest;
  }
  function kick(){ensureSession().catch(()=>{})}
  kick();
  const timer=setInterval(()=>{const s=savedSession();if(s&&s.token!==startedForToken)start(s);else if(!s)ensureSession().catch(()=>{});if(startedForToken&&s&&s.token===startedForToken)clearInterval(timer)},500);
  setTimeout(()=>clearInterval(timer),20000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){const s=savedSession();if(s)start(s)}});
  window.MedsiEducatorPrewarm={kick,clear(){backgroundRun++;listCache.clear();threadCache.clear();startedForToken=''}};
})();
