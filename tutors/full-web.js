(function(){
  const APP_BASE_URL='/__session/api';
  const staffRole=window.MedsiStaffRole||'educator',educator=staffRole==='educator',administrator=staffRole==='administrator',manage=educator||administrator;
  const roleSuffix=educator?'':'_'+staffRole,staffPreview=window.MedsiStaffPreview===true;
  const TUTOR_KEY='medsi_tutor_session_v1'+(administrator?'_administrator':'');
  const DIRECTOR_KEY='medsi_doctor_only_session_v1';
  const TEAM_KEY='medsi_team_session_v1',PROFILE_KEY='medsi_team_profile_session_v1'+roleSuffix,unified=window.MedsiTeamRoute===true;
  const D1_KEY='medsi_d1_educator_session_v1'+roleSuffix;
  const DELETION_KEY='medsi_parent_deletions_v1'+roleSuffix;
  const $=id=>document.getElementById(id);
  let tutorToken='',authStorageKey=TUTOR_KEY,teamSelection='';
  let d1Session=null;
  let d1RefreshPromise=null;
  let d1WarmTimer=null;
  const SESSION_RENEW_WINDOW_MS=30*86400000;
  let overlay=null,chatOpening=false;
  let overlayCleanup=null;
  let parentsCache=[];
  let parentsSignature='';
  let parentsRequest=null;
  let phonesRenderedSignature=null;
  let phonesPollTimer=null;
  const PHONES_REFRESH_MS=15000;
  let authBusy=false,authReady=false;
  let authVerifyInFlight=false;
  let authRetryTimer=null;
  let reportAttempt=null;
  let deletionStatusTimer=null;

  function safeGet(key){if(staffPreview)return '';try{return localStorage.getItem(key)||''}catch(_){return''}}
  function safeSet(key,val){if(staffPreview)return;try{localStorage.setItem(key,val)}catch(_){}}
  function safeRemove(key){if(staffPreview)return;try{localStorage.removeItem(key)}catch(_){}}
  function savedDeletionIds(){try{const value=JSON.parse(safeGet(DELETION_KEY)||'[]');return Array.isArray(value)?value:[]}catch(_){return[]}}
  function saveDeletionIds(ids){safeSet(DELETION_KEY,JSON.stringify((ids||[]).slice(-20)))}
  function loadD1(){try{const s=JSON.parse(safeGet(D1_KEY)||'null');return s&&s.token&&sessionMatches(s)&&Number(s.expiresAt||0)>Date.now()+30000?s:null}catch(_){return null}}
  const validStaffRole=role=>['educator','doctor','psychologist','administrator'].includes(role);
  function sessionMatches(session){return session?.staffRole===staffRole||(!unified&&educator&&session?.staffRole==null);}
  function teamSelectionCurrent(){return !unified||safeGet(TEAM_KEY)===teamSelection;}
  function reloadChangedTeam(){authReady=false;tutorToken='';d1Session=null;showGate(true);setCheckingText('Проверяем выбранный профиль…');location.reload();}
  function requireCurrentTeam(){if(!teamSelectionCurrent()){reloadChangedTeam();throw Error('AUTH_CHANGED');}}
  function checkTeamRole(session){
    if(sessionMatches(session))return true;
    if(unified&&tutorToken&&validStaffRole(session?.staffRole)&&teamSelectionCurrent()){
      // Repair a stale role hint using the server-verified token, never a guess.
      safeSet(TEAM_KEY,JSON.stringify({role:session.staffRole,token:tutorToken}));
      reloadChangedTeam();return false;
    }
    clearAuth();if(unified)location.reload();else showGate(false);return false;
  }
  function extractD1(res){if(!res)return null;if(res.d1Session&&res.d1Session.token)return res.d1Session;if(res.session&&res.session.token)return res.session;if(res.token)return res;return null}
  function saveAuth(token,session){
    const previous=String(token||'');
    // Managed profiles and signed specialist logins use the renewed token
    // as their primary login too. Legacy tutor1 credentials stay separate.
    const next=session?.token&&(session.teamProfile||(!previous.startsWith('tutor1.')&&sessionMatches(session)))
      ?String(session.token):previous;
    if(unified){
      authStorageKey=TEAM_KEY;
      // Only a server-verified renewal of THIS selection may rotate storage.
      // A late response cannot resurrect a logout or overwrite another role.
      requireCurrentTeam();
      if(next!==previous){
        const selection=JSON.stringify({role:session.staffRole,token:next});
        safeSet(TEAM_KEY,selection);
        if(safeGet(TEAM_KEY)!==selection)throw Error('Не удалось сохранить вход.');
        teamSelection=selection;
      }
    }
    tutorToken=next;
    if(tutorToken&&!unified){
      if(session?.teamProfile){authStorageKey=PROFILE_KEY;safeSet(PROFILE_KEY,tutorToken);}
      else{
        authStorageKey=staffRole==='doctor'&&!tutorToken.startsWith('tutor1.')?DIRECTOR_KEY:TUTOR_KEY;
        safeSet(authStorageKey,tutorToken);
        if(staffRole==='doctor'&&authStorageKey===TUTOR_KEY)safeRemove(DIRECTOR_KEY);
      }
    }
    if(session&&session.token){
      if(d1Session)Object.assign(d1Session,session);else d1Session={...session};
      safeSet(D1_KEY,JSON.stringify(d1Session));
    }
  }
  function clearAuth(){authReady=false;tutorToken='';d1Session=null;d1RefreshPromise=null;if(d1WarmTimer){clearTimeout(d1WarmTimer);d1WarmTimer=null}if(authRetryTimer){clearTimeout(authRetryTimer);authRetryTimer=null}if(authStorageKey!==TEAM_KEY||teamSelectionCurrent())safeRemove(authStorageKey);safeRemove(D1_KEY);window.MedsiEducatorPrewarm?.clear();window.MedsiOverlayFastCache?.clear();authStorageKey=TUTOR_KEY}
  function phone10(v){return String(v||'').replace(/\D+/g,'').slice(-10)}
  function displayPhone(v){const p=phone10(v);return p?'8'+p:''}
  function parentSig(rows){return (rows||[]).map(r=>[phone10(r.phone),r.parentName||'',r.childName||'',r.relationship||''].join('|')).sort().join('~')}

  function timeoutPromise(ms){return new Promise((_,reject)=>setTimeout(()=>reject(new Error('TIMEOUT')),ms))}
  function reportSubmissionId(){
    if(window.crypto&&typeof window.crypto.randomUUID==='function')return 'report_'+window.crypto.randomUUID().replace(/-/g,'');
    return 'report_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,12);
  }
  function parentDeletionId(){
    if(window.crypto&&typeof window.crypto.randomUUID==='function')return 'del_'+window.crypto.randomUUID().replace(/-/g,'');
    return 'del_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,12);
  }
  async function callApi(method,args,timeoutMs){
    const readOnly=/^(get|list|verify|check)/i.test(String(method||''));
    const attempts=method==='verifyTutorSession'?1:(readOnly?2:1);
    const sessionMethod=['verifyTutorAccess','verifyTutorSession','getD1ChatSession'].includes(method);
    let lastError;
    for(let attempt=0;attempt<attempts;attempt++){
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),sessionMethod?Math.max(timeoutMs||0,method==='verifyTutorAccess'?30000:22000):(timeoutMs||15000));
      try{
        const wireMethod=unified&&method==='verifyTutorAccess'?'verifyTeamAccess':unified&&method==='verifyTutorSession'?'verifyTeamSession':!educator&&method==='verifyTutorAccess'?'verifyStaffAccess':!educator&&method==='verifyTutorSession'?'verifyStaffSession':method;
        const wireArgs=['verifyStaffAccess','verifyStaffSession'].includes(wireMethod)?[staffRole,...(args||[])]:(args||[]);
        const body=JSON.stringify({action:'api',method:wireMethod,args:wireArgs});
        const r=await fetch(APP_BASE_URL,{method:'POST',headers:{'content-type':'text/plain;charset=UTF-8'},body,cache:'no-store',signal:controller.signal});
        const raw=await r.text();let p;try{p=JSON.parse(raw)}catch(_){throw new Error('Сервер вернул некорректный ответ.')}
        if(!r.ok||!p||p.ok!==true)throw new Error((p&&p.message)||('HTTP '+r.status));
        clearTimeout(timer);return p.result;
      }catch(e){clearTimeout(timer);lastError=controller.signal.aborted?new Error('TIMEOUT'):e;if(attempt+1<attempts)await new Promise(resolve=>setTimeout(resolve,350))}
    }
    throw lastError||new Error('TIMEOUT');
  }

  function setAuthError(text){const el=$('tutorAuthError');el.textContent=String(text||'');el.classList.toggle('hidden',!text)}
  function showGate(checking){
    const gate=$('tutorAuthGate');gate.classList.remove('hidden');gate.classList.toggle('checking',!!checking);
    $('authChecking').classList.toggle('hidden',!checking);$('authForm').classList.toggle('hidden',!!checking);
    if(!checking)setTimeout(()=>{const active=document.activeElement;if(!$('tutorAuthGate').classList.contains('hidden')&&!$('authForm').contains(active))$('tutorLogin').focus();},30);
  }
  function hideGate(){$('tutorAuthGate').classList.add('hidden');$('tutorAuthGate').classList.remove('checking')}
  function setCheckingText(text){$('authCheckingText').textContent=text}
  function enterApp(){
    try{startApp();hideGate();return true}
    catch(error){
      showGate(true);
      setCheckingText('Не удалось полностью загрузить панель. Проверьте соединение и обновите страницу.');
      $('authRetry').classList.remove('hidden');
      console.error('TUTOR_UI_START_FAILED',error);
      return false;
    }
  }

  function requestFreshD1(){
    if(staffPreview)return Promise.reject(Error('Время просмотра истекло. Вернитесь в панель администратора.'));
    if(!authReady||!tutorToken)return Promise.reject(new Error('AUTH_REQUIRED'));
    requireCurrentTeam();
    if(d1RefreshPromise)return d1RefreshPromise;
    const requestedToken=tutorToken;
    d1RefreshPromise=(async()=>{
      const result=await callApi('verifyTutorSession',[requestedToken],17000);
      if(!authReady||tutorToken!==requestedToken)throw new Error('AUTH_CHANGED');
      requireCurrentTeam();
      if(result&&result.ok===false){clearAuth();if(unified)location.reload();else showGate(false);throw new Error('Сохранённый вход завершился. Введите логин и пароль.');}
      const session=extractD1(result);
      if(!session||!session.token)throw new Error('Не удалось обновить сессию чата.');
      if(!checkTeamRole(session))throw Error('AUTH_CHANGED');
      saveAuth(tutorToken,session);return session;
    })().finally(()=>{d1RefreshPromise=null});
    return d1RefreshPromise;
  }
  function scheduleD1Warm(){
    if(!tutorToken)return;
    if(d1WarmTimer)clearTimeout(d1WarmTimer);
    d1WarmTimer=setTimeout(()=>{
      d1WarmTimer=null;
      const expiry=Number(d1Session&&d1Session.expiresAt||0);
      if(d1Session&&expiry>Date.now()+SESSION_RENEW_WINDOW_MS)return;
      requestFreshD1().then(session=>{if(session){prewarmParents();refreshUnreadBadge()}}).catch(()=>{});
    },80);
  }
  async function refreshSavedSessionInBackground(){
    try{
      const session=await requestFreshD1();
      if(session){saveAuth(tutorToken,session);prewarmParents();refreshUnreadBadge()}
    }catch(_){
      // Keep the already restored menu visible; the next foreground action
      // or scheduled refresh can try again without losing the token.
    }
  }
  async function verifySaved(){
    if(staffPreview){
      if(authReady||authVerifyInFlight)return;
      authVerifyInFlight=true;showGate(true);setCheckingText('Открываем панель для просмотра…');
      try{const grant=window.MedsiStaffPreviewGrant;if(!grant?.token)throw Error('Нет доступа к просмотру.');
        const response=await fetch('/lab/staff-preview/session',{headers:{'X-Medsi-Chat-Session':grant.token},cache:'no-store'}),result=await response.json();
        if(!response.ok||!result.ok||result.role!==staffRole||result.profile!==grant.profile)throw Error('Сессия просмотра завершилась.');
        tutorToken=grant.token;d1Session={token:grant.token,expiresAt:result.expiresAt};authReady=true;if(!enterApp())authReady=false;
      }catch(error){setCheckingText('Не удалось открыть просмотр. Вернитесь в панель администратора.');}
      finally{authVerifyInFlight=false;}return;
    }
    if(authVerifyInFlight||authBusy||authReady)return;
    if(authRetryTimer){clearTimeout(authRetryTimer);authRetryTimer=null}
    authStorageKey=staffRole==='doctor'&&safeGet(DIRECTOR_KEY)?DIRECTOR_KEY:TUTOR_KEY;
    if(safeGet(PROFILE_KEY))authStorageKey=PROFILE_KEY;
    if(unified){authStorageKey=TEAM_KEY;teamSelection=safeGet(TEAM_KEY);try{const saved=JSON.parse(teamSelection||'null');if(saved?.token&&validStaffRole(saved.role)&&saved.role!==staffRole){reloadChangedTeam();return;}tutorToken=saved?.role===staffRole?String(saved.token||''):''}catch(_){tutorToken=''}d1Session=null;}
    else {tutorToken=String(safeGet(authStorageKey)||'');d1Session=authStorageKey===PROFILE_KEY?null:loadD1();}
    if(!tutorToken){showGate(false);return}
    if(educator&&!unified&&authStorageKey!==PROFILE_KEY&&d1Session&&d1Session.token){
      authReady=true;
      if(enterApp()&&Number(d1Session.expiresAt||0)<=Date.now()+10*60*1000){
        refreshSavedSessionInBackground();
      }
      return;
    }
    // A saved tutor token is enough to restore the lightweight menu shell.
    // Do not keep the whole panel behind a blank checking screen while the
    // D1 session is refreshed through a slower mobile connection.
    if(educator&&!unified&&authStorageKey!==PROFILE_KEY){
      authReady=true;
      if(enterApp()){refreshSavedSessionInBackground();return;}
      authReady=false;
    }
    $('authRetry').classList.add('hidden');
    showGate(true);setCheckingText('Проверяем сохранённый вход…');authVerifyInFlight=true;
    try{
      const res=await callApi('verifyTutorSession',[tutorToken],17000);
      requireCurrentTeam();
      if(res&&res.ok===false){clearAuth();if(unified){location.reload();return}showGate(false);setAuthError('Сохранённый вход завершился. Введите логин и пароль.');return}
      if(!res||res.ok!==true)throw new Error('Не удалось проверить сохранённый вход.');
      const session=extractD1(res);
      if(!session||!session.token)throw new Error('Не удалось восстановить сессию.');
      if(!checkTeamRole(session))return;
      saveAuth(tutorToken,session);authReady=true;
      if(enterApp())scheduleD1Warm();
    }catch(error){
      if(error?.message==='AUTH_CHANGED')return;
      setCheckingText('Связь временно прервалась. Повторяем проверку автоматически — сохранённый вход не потерян.');
      authRetryTimer=setTimeout(verifySaved,5000);
    }finally{authVerifyInFlight=false}
  }

  async function submitLogin(){
    if(staffPreview)return;
    if(authBusy||authVerifyInFlight||authReady)return;const login=$('tutorLogin').value.trim(),password=$('tutorPassword').value;
    if(!login||!password){setAuthError('Введите логин и пароль.');return}
    authBusy=true;$('tutorLoginBtn').disabled=true;$('tutorLoginBtn').textContent='Проверяем…';setAuthError('');
    try{
      const res=await callApi('verifyTutorAccess',[login,password],30000);
      if(!res||!res.ok||!res.token)throw new Error((res&&res.message)||'Не удалось войти.');
      const session=extractD1(res);if(!session||!session.token)throw new Error('Не удалось создать сессию.');
      if(unified){if(!validStaffRole(session.staffRole))throw Error('Не удалось определить профиль сотрудника.');const selection=JSON.stringify({role:session.staffRole,token:String(res.token)});safeSet(TEAM_KEY,selection);if(safeGet(TEAM_KEY)!==selection)throw Error('Не удалось сохранить вход. Проверьте настройки браузера.');location.reload();return;}
      if(!sessionMatches(session))throw Error('Этот профиль не соответствует выбранной панели.');
      saveAuth(String(res.token),session);authReady=true;$('tutorPassword').value='';
      if(enterApp())scheduleD1Warm();
    }catch(e){setAuthError(String(e&&e.message||e)==='TIMEOUT'?'Сервер долго не отвечает. Попробуйте ещё раз.':String(e&&e.message||e))}
    finally{authBusy=false;$('tutorLoginBtn').disabled=false;$('tutorLoginBtn').textContent='Войти в систему'}
  }

  function animateScreen(el){if(!el)return;el.classList.remove('web-screen-enter');void el.offsetWidth;el.classList.add('web-screen-enter');setTimeout(()=>el.classList.remove('web-screen-enter'),340)}
  function setScreen(name,title,meta){
    if(name!=='screenPhones')stopPhonesPolling();
    ['screenChoose','screenForm','screenDone','screenPhones'].forEach(id=>$(id).classList.toggle('hidden',id!==name));
    document.body.dataset.screen=name==='screenForm'?'report-'+($('btnSend').dataset.type||''):name;
    $('title').textContent=title||'Медси Бот';$('meta').textContent=meta||'Что хотите сделать?';animateScreen($(name));window.scrollTo(0,0)
  }
  function showMenu(){if(deletionStatusTimer){clearTimeout(deletionStatusTimer);deletionStatusTimer=null}setScreen('screenChoose','Медси Бот','Что хотите сделать?');scheduleD1Warm();warmMenuData()}
  function feature(name,available){
    if(available())return Promise.resolve();
    if(window.MedsiTutorBoot?.waitFor)return window.MedsiTutorBoot.waitFor(name,available);
    return Promise.reject(Error('Раздел ещё загружается. Повторите попытку.'));
  }
  let menuWarmPending=false;
  function warmMenuData(){
    if(menuWarmPending||!authReady||!tutorToken)return;
    menuWarmPending=true;
    feature('transport',()=>Boolean(window.MedsiOverlayTransport?.parents)).then(()=>{
      if(!authReady)return;
      void prewarmParents();void refreshUnreadBadge();window.MedsiEducatorPrewarm?.kick();
    }).catch(()=>{});
    // Mount the calendar and shift summary with the authenticated menu,
    // not after the settings scripts. Their reads wait on transport only.
    try{warmPatientPanel()}catch(_){}
    feature('transport',()=>Boolean(window.MedsiOverlayTransport?.parentDeletePending))
      .then(()=>{if(authReady)void refreshDeletionJobs()}).catch(()=>{});
    const secondary=window.MedsiTutorBoot?.loadPhase('secondary')||Promise.resolve();
    secondary.catch(()=>{}).finally(()=>{menuWarmPending=false});
  }
  const canWriteReport=kind=>window.MedsiStaffPermissions.canSubmitReport(staffRole,kind);
  async function openTherapy(){if(canWriteReport('psychology')){openReport('psychology');return}if(window.MedsiStaffPermissions.can(staffRole,'therapyView')&&authReady&&tutorToken){try{await feature('secondary',()=>typeof window.MedsiStaffReportHistory?.openTherapy==='function');if(authReady&&document.body.dataset.screen==='screenChoose')window.MedsiStaffReportHistory.openTherapy()}catch(e){alert(e.message)}}}
  function openReport(type){if(!canWriteReport(type))return;scheduleD1Warm();$('btnSend').dataset.type=type;$('reportError').classList.add('hidden');$('reportError').classList.remove('report-validation-warning');$('text').value='';const spec=type==='morning'?['Утренний отчёт','Вставьте текст утреннего отчёта.']:type==='evening'?['Вечерний отчёт','Вставьте текст вечернего отчёта.']:['Психотерапия','Вставьте отчёт по групповой терапии.'];setScreen('screenForm',spec[0],spec[1])}
  async function submitReportPayload(type,text,submissionId) {
    if (!tutorToken || !canWriteReport(type) || !['morning','evening','psychology'].includes(type) || !String(text).trim()) throw new Error('Некорректный отчёт.');
    const validator=window.MedsiReportValidation;
    if(!validator)throw new Error('Не загрузилась проверка отчёта. Обновите страницу и попробуйте ещё раз.');
    const validation=validator.validate(type,text);
    if(!validation.ok)throw Object.assign(new Error(validation.message),{code:validation.code});
    if(!window.MedsiOverlayTransport?.reportSubmit)await feature('transport',()=>typeof window.MedsiOverlayTransport?.reportSubmit==='function');
    if(!window.MedsiOverlayTransport?.reportSubmit)throw new Error('Не удалось подключить отправку отчёта. Повторите попытку.');
    const session=await ensureD1Fresh();
    const clarifier=window.MedsiReportClarifier;
    if(!clarifier?.prepare)throw new Error('Не загрузилось уточнение имён. Обновите страницу.');
    const decision=await clarifier.prepare({kind:type,text});
    // PostgreSQL validates selected child IDs against the current roster
    // again, in the same transaction as publishing this source.
    const saved=async()=>{
      if(typeof MedsiOverlayTransport.reportStatus!=='function')return false;
      try{
        // A single read-only receipt check after an uncertain response.
        // Never repeat the POST automatically or add UI steps for educators.
        const receipt=await Promise.race([
          MedsiOverlayTransport.reportStatus(session,submissionId),
          new Promise(resolve=>setTimeout(()=>resolve(null),6500))
        ]);
        return receipt?.ok===true&&receipt.submissionId===submissionId&&
          receipt.status==='completed';
      }catch(_){return false}
    };
    let queued;
    try{
      queued=await MedsiOverlayTransport.reportSubmit(session,{
        reportType:type,text,submissionId,clarification:decision.clarification
      },{retryTransientWrite:false});
    }catch(error){
      const status=Number(error?.status||0);
      if(['NETWORK','TIMEOUT','BAD_RESPONSE'].includes(String(error?.code||''))||
        [408,425,429,500,502,503,504].includes(status)){
        if(await saved())return {accepted:true,submissionId};
      }
      throw error;
    }
    if(!queued||queued.ok!==true||queued.accepted!==true||queued.submissionId!==submissionId){
      if(await saved())return {accepted:true,submissionId};
      throw new Error('Не удалось подтвердить сохранение отчёта. Попробуйте отправить ещё раз.');
    }
    return {accepted:true,submissionId};
  }
  async function sendReport(){
    const type=$('btnSend').dataset.type,text=$('text').value,btn=$('btnSend');
    if(btn.disabled)return;
    $('reportError').classList.add('hidden');$('reportError').classList.remove('report-validation-warning');if(!text.trim()){showReportError('Добавьте текст отчёта.');return}
    // An uncertain network result must reuse the same ID on another attempt.
    if(!reportAttempt||reportAttempt.type!==type||reportAttempt.text!==text)reportAttempt={type,text,id:reportSubmissionId()};
    btn.disabled=true;btn.textContent='Отправляем…';
    try {
      await submitReportPayload(type,text,reportAttempt.id);
      reportAttempt=null;showReportSent();
    }
    catch(e){const message=String(e&&e.message||e);showReportError(['TIMEOUT','NETWORK','BAD_RESPONSE'].includes(e&&e.code)?'Связь прервалась. Нажмите «Отправить» ещё раз — тот же отчёт не продублируется.':message,e&&e.code==='REPORT_FORMAT_ERROR')}
    finally{btn.disabled=false;btn.textContent='Отправить'}
  }
  function showReportSent(){
    $('doneText').textContent='Готово.';
    setScreen('screenDone','Готово','Отчёт сохранён. Можно закрыть приложение.');
  }
  function showReportError(text,isFormatError=false){const el=$('reportError');el.textContent=text;el.classList.toggle('report-validation-warning',!!isFormatError);el.classList.remove('hidden')}

  async function prewarmParents(){
    try{await refreshPhones()}catch(_){}
  }
  function refreshPhones(){
    if(parentsRequest)return parentsRequest;
    parentsRequest=(async()=>{
      await feature('transport',()=>typeof window.MedsiOverlayTransport?.parents==='function');
      const session=await ensureD1Fresh();
      const res=await MedsiOverlayTransport.parents(session);
      if(!Array.isArray(res&&res.parents))throw new Error('Сервер не вернул список детей. Повторите попытку.');
      parentsCache=res.parents.map(r=>({phone:r.phone||'',parentName:r.parentName||'',childName:r.childName||'',relationship:r.relationship||'Родитель'}));
      parentsSignature=parentSig(parentsCache);return parentsCache;
    })().finally(()=>{parentsRequest=null});
    return parentsRequest;
  }
  async function copyPhone(phone,btn){
    const value=String(phone||'').trim();if(!value)return;
    try{await navigator.clipboard.writeText(value);const old=btn.textContent;btn.textContent='Скопировано';setTimeout(()=>btn.textContent=old,1000)}
    catch(_){const ta=document.createElement('textarea');ta.value=value;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();const old=btn.textContent;btn.textContent='Скопировано';setTimeout(()=>btn.textContent=old,1000)}
  }
  function renderPhones(rows){
    const box=$('phonesList');if(!box)return;phonesRenderedSignature=parentSig(rows);box.replaceChildren();
    if(!rows||!rows.length){const empty=document.createElement('div');empty.className='chat-empty';empty.textContent='Нет родителей.';box.appendChild(empty);return}
    rows.forEach((r,index)=>{
      const card=document.createElement('div');card.className='phone-card card-enter';card.style.animationDelay=Math.min(index*24,160)+'ms';
      const title=document.createElement('div');title.className='phone-card-title';title.textContent=((typeof window!=='undefined'&&window.MedsiPatients?.displayChildName?.(r.childName,window.MedsiStaffRole||'educator'))||r.childName)||'Без имени ребёнка';
      const meta=document.createElement('div');meta.className='phone-card-meta';
      const parentLine=document.createElement('div');parentLine.textContent=(r.relationship||'Родитель')+' '+(String(r.parentName||'').trim().split(/\s+/u)[0]||'—');
      const phoneLine=document.createElement('div');phoneLine.append('Телефон: ');const strong=document.createElement('span');strong.className='phone-number-strong';strong.textContent=displayPhone(r.phone)||'—';phoneLine.appendChild(strong);meta.append(parentLine,phoneLine);
      const actions=document.createElement('div');actions.className='phone-card-actions';
      const copy=document.createElement('button');copy.type='button';copy.className='btn btn-teal phone-action-btn';copy.textContent='Скопировать';copy.onclick=()=>copyPhone(displayPhone(r.phone),copy);
      const call=document.createElement('a');call.className='btn btn-mint phone-action-btn';call.href='tel:'+String(r.phone||'').replace(/\D+/g,'');call.textContent='Позвонить';
      // Deletion belongs in chats, Settings and the roster.
      actions.append(copy,call);card.append(title,meta,actions);box.appendChild(card);
    });
  }
  function renderDeletionJobs(rows){
    const box=$('parentDeletionJobs');if(!box||typeof box.replaceChildren!=='function')return;box.replaceChildren();
    const jobs=Array.isArray(rows)?rows.filter(job=>job.status==='failed'):[];box.classList.toggle('hidden',!jobs.length);
    jobs.forEach(job=>{
      const item=document.createElement('div');item.className='parent-deletion-job status error';
      const label=document.createElement('span');label.textContent='Не удалось завершить удаление: '+(job.childName||displayPhone(job.phone)||'ребёнок');item.appendChild(label);
      const reason=String(job.message||'').trim();if(reason){const detail=document.createElement('span');detail.className='parent-deletion-error-detail';detail.textContent=reason;item.appendChild(detail)}
      const retry=document.createElement('button');retry.type='button';retry.className='btn btn-teal phone-action-btn';retry.textContent='Повторить';
      retry.onclick=async()=>{retry.disabled=true;try{const session=await ensureD1Fresh();await MedsiOverlayTransport.retryParentDelete(session,job.operationId);await refreshDeletionJobs()}catch(e){retry.disabled=false;alert(String(e&&e.message||e))}};
      item.appendChild(retry);
      box.appendChild(item);
    });
  }
  async function refreshDeletionJobs(){
    if(!manage||staffPreview)return;
    if(deletionStatusTimer){clearTimeout(deletionStatusTimer);deletionStatusTimer=null}
    try{
      await feature('transport',()=>typeof window.MedsiOverlayTransport?.parentDeletePending==='function');
      const session=await ensureD1Fresh();const result=await MedsiOverlayTransport.parentDeletePending(session);const jobs=result&&result.operations||[];
      const activeIds=new Set(jobs.map(job=>String(job.operationId||'')));
      saveDeletionIds(savedDeletionIds().filter(id=>activeIds.has(id)));
      renderDeletionJobs(jobs);
      const settingsOpen=!$('tutorSettingsDialog').classList.contains('hidden');
      if((document.body.dataset.screen==='screenPhones'||settingsOpen)&&jobs.some(job=>job.status==='pending'||job.status==='retry'||job.status==='processing')){
        deletionStatusTimer=setTimeout(refreshDeletionJobs,5000);
      }
    }catch(_){renderDeletionJobs([])}
  }
  function removePhoneCardOptimistically(row,card){
    const snapshot=parentsCache.slice();
    parentsCache=parentsCache.filter(x=>phone10(x.phone)!==phone10(row.phone));
    parentsSignature=parentSig(parentsCache);
    if(card){card.classList.add('phone-card-deleting');requestAnimationFrame(()=>card.classList.add('phone-card-deleting-go'));setTimeout(()=>{if(card.isConnected)card.remove()},230)}
    return snapshot;
  }
  function restorePhoneAfterFailedDelete(snapshot,message){
    parentsCache=snapshot;parentsSignature=parentSig(parentsCache);
    if(document.body.dataset.screen==='screenPhones')renderPhones(parentsCache);
    alert(String(message||'Не удалось удалить ребёнка.'));
  }
  async function deleteParent(row,card){
    if(!manage)throw Error('Недостаточно прав.');
    const child=String(row.childName||'ребёнка').trim();
    if(!confirm('Удалить ребёнка '+child+' из бота?\nЧат с родителем исчезнет, доступ к боту закроется.'))return;
    const snapshot=removePhoneCardOptimistically(row,card);
    let operationId='';
    try{
      if(!window.MedsiOverlayTransport||!MedsiOverlayTransport.parentDelete)throw new Error('Не загрузилось быстрое удаление. Обновите страницу и попробуйте ещё раз.');
      const session=await ensureD1Fresh();
      operationId=parentDeletionId();
      saveDeletionIds(savedDeletionIds().concat(operationId));
      const res=await MedsiOverlayTransport.parentDelete(session,{phone:row.phone,operationId});
      if(!res||res.ok!==true||res.accepted!==true)throw new Error((res&&res.message)||'Не удалось подтвердить удаление.');
      window.MedsiEducatorPrewarm?.clear();
      refreshUnreadBadge();
      refreshDeletionJobs();
    }catch(e){
      if(operationId){try{const session=await ensureD1Fresh();const state=await MedsiOverlayTransport.parentDeleteStatus(session,operationId);if(state&&['pending','retry','processing','failed','completed'].includes(state.status)){refreshDeletionJobs();return}}catch(_){}}
      restorePhoneAfterFailedDelete(snapshot,e&&e.message||e)
    }
  }
  function stopPhonesPolling(){
    if(phonesPollTimer!==null){clearInterval(phonesPollTimer);phonesPollTimer=null;}
  }
  async function refreshVisiblePhones(){
    if(!authReady||document.hidden||document.body.dataset.screen!=='screenPhones')return;
    try{
      const rows=await refreshPhones();
      if(!authReady||document.hidden||document.body.dataset.screen!=='screenPhones')return;
      if(phonesRenderedSignature!==parentSig(rows))renderPhones(rows);
      $('phonesError').classList.add('hidden');
    }catch(_){/* Preserve the last confirmed list; the next tick retries. */}
  }
  function startPhonesPolling(){
    stopPhonesPolling();
    if(!staffPreview)phonesPollTimer=setInterval(refreshVisiblePhones,PHONES_REFRESH_MS);
  }
  if(!staffPreview){
    document.addEventListener?.('visibilitychange',refreshVisiblePhones);
    window.addEventListener?.('focus',refreshVisiblePhones);
    window.addEventListener?.('pageshow',refreshVisiblePhones);
    window.addEventListener?.('online',refreshVisiblePhones);
  }
  async function openPhones(){
    setScreen('screenPhones','Телефоны родителей','Здесь можно быстро скопировать номер или позвонить.');
    startPhonesPolling();
    refreshDeletionJobs();
    const box=$('phonesList');const err=$('phonesError');err.classList.add('hidden');
    if(parentsCache.length){
      renderPhones(parentsCache);
      void refreshVisiblePhones();
      return;
    }
    box.innerHTML='<div class="phone-mini-loader" aria-label="Загрузка"></div>';
    try{const rows=await refreshPhones();if(document.body.dataset.screen==='screenPhones')renderPhones(rows)}catch(e){if(document.body.dataset.screen==='screenPhones'){box.replaceChildren();err.textContent=String(e&&e.message||e);err.classList.remove('hidden')}}
  }

  async function ensureD1Fresh(){if(!authReady||!tutorToken)throw new Error('AUTH_REQUIRED');if(!staffPreview)requireCurrentTeam();if(d1Session&&Number(d1Session.expiresAt||0)>Date.now()+60000)return d1Session;return requestFreshD1()}
  window.MedsiEducatorSession=Object.freeze({
    get:ensureD1Fresh,
    renew(rejectedToken){
      if(d1Session&&d1Session.token!==rejectedToken)return ensureD1Fresh();
      return requestFreshD1();
    }
  });
  // One in-page patient view, using the existing educator session.
  let patientPanel=null,patientWarmTimer=null,wardCalendar=null,patientEntryMode="live";
  function getPatientPanel(){
    if(!patientPanel&&window.MedsiPatients){
      patientPanel=window.MedsiPatients.mount({
        staffRole,
        canEdit:!staffPreview&&window.MedsiStaffPermissions.can(staffRole,'discharge'),
        canDiagnose:administrator&&!staffPreview,
        confirmEeg:educator,
        onSnapshot:rows=>wardCalendar?.setPatients(rows),
        onCapabilities:({archive,analytics})=>{
          // Only the matching specialist role and verified server response unlock the menu entries.
          const archiveButton=$('patientArchiveOpen'),financeButton=$('patientFinanceOpen'),menu=$('patientHistoryMenu');
          if(!archiveButton||!financeButton||!menu)return;
          archiveButton.hidden=!archive||!['doctor','psychologist'].includes(staffRole);
          financeButton.hidden=!analytics||staffRole!=='doctor';
          menu.hidden=archiveButton.hidden&&financeButton.hidden;
        },
        request:async(path,{body}={})=>{
          if(!window.MedsiOverlayTransport?.request)await feature('transport',()=>typeof window.MedsiOverlayTransport?.request==='function');
          if(!educator)return MedsiOverlayTransport.request(await ensureD1Fresh(),'/doctors/api'+path,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:undefined,false);
          if(path==='/eeg-completion'&&body&&!staffPreview)return MedsiOverlayTransport.request(await ensureD1Fresh(),'/doctors/api/educator-eeg-completion',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},false);
          if(path==='/neuro-completion'&&body&&!staffPreview)return MedsiOverlayTransport.request(await ensureD1Fresh(),'/doctors/api/educator-neuro-completion',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},false);
          if(path==='/walk-permission'&&body&&!staffPreview)return MedsiOverlayTransport.request(await ensureD1Fresh(),'/doctors/api/educator-walk-permission',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)},false);
          if(body||!path.startsWith('/patients?'))throw Error('Действие недоступно.');
          return MedsiOverlayTransport.request(await ensureD1Fresh(),'/doctors/api/educator-patients'+path.slice('/patients'.length));
        },
        onBack:()=>{
          $('screenPatients').classList.add('hidden');$('frame').inert=false;
          if(patientPoll){clearInterval(patientPoll);patientPoll=null;}
          showMenu();$(patientEntryMode==='archive'?'patientArchiveOpen':patientEntryMode==='finance'?'patientFinanceOpen':'tutorPatientsOpen').focus({preventScroll:true});
        }
      });
    }
    return patientPanel;
  }
  function getWardCalendar(){
    if(!wardCalendar&&window.MedsiWardCalendar){
      wardCalendar=window.MedsiWardCalendar.mount({
        request:async(path,{body}={})=>{
          if(!window.MedsiOverlayTransport?.request)await feature('transport',()=>typeof window.MedsiOverlayTransport?.request==='function');
          return MedsiOverlayTransport.request(await ensureD1Fresh(),'/doctors/api'+(educator?'/educator'+path.replace('/calendar','-calendar'):path),body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:undefined,true);
        },
        loadPatients:()=>getPatientPanel()?.loadPatients(true),
        patientsReady:()=>Boolean(getPatientPanel()?.hasData())
      });
      if(patientPanel?.hasData())wardCalendar?.setPatients(patientPanel.snapshot());
    }
    return wardCalendar;
  }
  function warmPatientPanel(){
    if(!tutorToken)return;
    const calendar=getWardCalendar();
    calendar?.warm();
    getPatientPanel()?.loadPatients(true);
  }
  let patientPoll=null;
  function openPatientPanel(mode="live"){
    if(!authReady||document.body.dataset.screen!=='screenChoose'||(administrator&&document.documentElement.dataset.staffView))return;
    const panel=getPatientPanel();if(!panel){alert('Не удалось загрузить список пациентов. Обновите страницу.');return;}
    if(patientWarmTimer){clearTimeout(patientWarmTimer);patientWarmTimer=null;}
    const patientScreen=$('screenPatients');
    patientEntryMode=['archive','finance'].includes(mode)?mode:'live';
    panel.beginView(patientEntryMode);
    patientScreen.classList.remove('hidden');
    document.body.dataset.screen='screenPatients';
    $('frame').inert=true;
    patientScreen.scrollTop=0;
    $('screenPatients').focus({preventScroll:true});
    panel.loadPatients(panel.hasData());
    if(!patientPoll)patientPoll=setInterval(()=>{if(document.body.dataset.screen==='screenPatients'&&!document.hidden)panel.loadPatients(true)},30000);
  }
  const patientShortcut=$('tutorPatientsOpen');
  if(window.MedsiPatients?.bindOpen)window.MedsiPatients.bindOpen(patientShortcut,openPatientPanel);
  else patientShortcut.addEventListener('click',openPatientPanel);
  for(const [name,mode] of [['patientArchiveOpen','archive'],['patientFinanceOpen','finance']]){
    const button=$(name);if(!button)continue;
    const open=()=>{if(!button.hidden)openPatientPanel(mode);};
    if(window.MedsiPatients?.bindOpen)window.MedsiPatients.bindOpen(button,open);
    else button.addEventListener('click',open);
  }
  async function openChat(){
    if(!window.MedsiStaffPermissions.can(staffRole,'chats')||chatOpening)return;
    chatOpening=true;
    const button=$('btnParentChats');button.setAttribute('aria-busy','true');
    try{
      const [session]=await Promise.all([ensureD1Fresh(),feature('chat',chatAvailable)]);
      if(authReady&&document.body.dataset.screen==='screenChoose'){
        if(!overlay)createChatOverlay();
        overlay.open({type:'medsi:chat-overlay',action:'open',role:'educator',session});
      }
    }catch(e){alert(String(e&&e.message||e))}
    finally{chatOpening=false;button.removeAttribute('aria-busy')}
  }
  function chatAvailable(){
    const t=window.MedsiOverlayTransport;
    return !!(t?.chats&&t?.thread&&t?.sendMessage&&window.MedsiChatOverlay?.create&&
      window.MedsiEducatorOverlayChat?.mount&&window.MedsiEducatorOverlayChat.__medsiNewChatWrapped&&
      window.MedsiChatGallery?.render&&window.MedsiChatListUI?.install&&window.MedsiComposerUI?.install&&window.MedsiQuickReplies);
  }
  async function refreshUnreadBadge(){const badge=$('newParentMsgBanner');if(!window.MedsiStaffPermissions.can(staffRole,'chats')||!d1Session||!window.MedsiOverlayTransport){badge.classList.add('hidden');return}try{const res=await MedsiOverlayTransport.chats(d1Session,'unread');const chats=Array.isArray(res&&res.chats)?res.chats:[];badge.classList.toggle('hidden',!chats.some(x=>!!x.hasUnread))}catch(_){badge.classList.add('hidden')}}

  function createChatOverlay(){
    if(overlay)return;
    if(!chatAvailable())throw Error('Чат ещё загружается. Повторите попытку.');
    overlay=window.MedsiChatOverlay.create({frameId:'__no_iframe__',onOpen:(state,api)=>{if(overlayCleanup){try{overlayCleanup()}catch(_){}overlayCleanup=null}if(window.MedsiEducatorOverlayChat)overlayCleanup=MedsiEducatorOverlayChat.mount(api,state)||null},onClose:()=>{if(overlayCleanup){try{overlayCleanup()}catch(_){}overlayCleanup=null}showMenu()}});
  }
  function startApp(){
    if(document.body.dataset.started==='1'){showMenu();return}
    window.MEDSI_APP_BASE_URL=APP_BASE_URL;
    showMenu();
    document.body.dataset.started='1';
  }

  const settingsDialog=$('tutorSettingsDialog');
  function fillSettingsSelect(select,rows,placeholder){select.replaceChildren();const first=document.createElement('option');first.value='';first.textContent=placeholder;select.appendChild(first);rows.forEach((row,index)=>{const option=document.createElement('option');option.value=String(index);option.textContent=[((typeof window!=='undefined'&&window.MedsiPatients?.displayChildName?.(row.childName,window.MedsiStaffRole||'educator'))||row.childName)||'Без имени',row.parentName?'— '+row.parentName:'',row.relationship&&row.relationship!=='Родитель'?'('+row.relationship+')':''].filter(Boolean).join(' ');select.appendChild(option)})}
  async function refreshSettings(){const status=$('previewParentStatus');status.textContent='';$('previewChildSelect').innerHTML='<option value="">Загружаем список…</option>';$('deleteChildSelect').innerHTML='<option value="">Загружаем список…</option>';try{const rows=await refreshPhones();fillSettingsSelect($('previewChildSelect'),rows,'Выберите ребёнка');fillSettingsSelect($('deleteChildSelect'),rows,'Выберите ребёнка')}catch(error){fillSettingsSelect($('previewChildSelect'),[],'Не удалось загрузить список');fillSettingsSelect($('deleteChildSelect'),[],'Не удалось загрузить список');status.textContent=String(error&&error.message||error)}}
  async function updatePushControl(){const button=$('tutorPushToggle'),status=$('tutorPushStatus');if(staffPreview){button.textContent='Уведомления';button.disabled=true;status.textContent='В режиме просмотра настройки не изменяются.';return;}button.disabled=false;button.dataset.enabled='';try{if(!window.MedsiPush)throw new Error('Управление уведомлениями ещё загружается.');const enabled=await MedsiPush.getEnabled();button.textContent=enabled?'Отключить уведомления':'Включить уведомления';button.dataset.enabled=enabled?'1':'0';status.textContent=Notification.permission==='denied'&&!enabled?'Разрешите уведомления в настройках браузера.':''}catch(error){button.textContent='Уведомления недоступны';button.disabled=true;status.textContent=String(error&&error.message||'Не удалось проверить уведомления.')}}
  $('tutorSettingsOpen').addEventListener('click',()=>{settingsDialog.classList.remove('hidden');if(manage){refreshSettings();refreshDeletionJobs()}updatePushControl()});
  const closeSettings=()=>{settingsDialog.classList.add('hidden');if(deletionStatusTimer){clearTimeout(deletionStatusTimer);deletionStatusTimer=null}};
  $('tutorSettingsClose').addEventListener('click',closeSettings);
  settingsDialog.addEventListener('click',event=>{if(event.target===settingsDialog)closeSettings()});
  $('tutorPushToggle').addEventListener('click',async()=>{const button=$('tutorPushToggle');button.disabled=true;$('tutorPushStatus').textContent='';try{await MedsiPush.toggle();await updatePushControl()}catch(error){$('tutorPushStatus').textContent=String(error&&error.message||'Не удалось изменить уведомления.')}finally{button.disabled=false}});
  $('settingsDeleteChild').addEventListener('click',async()=>{const select=$('deleteChildSelect'),row=parentsCache[Number(select.value)];if(select.value===''||!row){alert('Сначала выберите ребёнка.');return}await deleteParent(row,null);refreshSettings()});
  // Keep the installed staff app and its exact authenticated screen alive.
  // The actual parent application runs inside a same-origin, disposable frame.
  function openEmbeddedParentPreview(grant){
    const storageKey='medsi_staff_parent_preview_v1';
    const dialog=document.createElement('dialog'),bar=document.createElement('header'),close=document.createElement('button'),frame=document.createElement('iframe');
    dialog.className='medsi-embedded-parent-preview';
    dialog.setAttribute('aria-label','Предварительный просмотр родительской панели');
    Object.assign(dialog.style,{position:'fixed',inset:'0',width:'100%',height:'100%',maxWidth:'none',maxHeight:'none',margin:'0',padding:'0',border:'0',boxSizing:'border-box',overflow:'hidden',background:'#f5fbfc'});
    Object.assign(bar.style,{display:'flex',alignItems:'center',padding:'calc(8px + env(safe-area-inset-top)) 12px 8px',background:'#f5fbfc',borderBottom:'1px solid #dcebed'});
    close.type='button';close.className='btn soft-back-btn';close.textContent='← Вернуться в свою панель';close.setAttribute('aria-label','Закрыть предварительный просмотр');
    bar.append(close);
    frame.title='Родительская панель (только просмотр)';
    Object.assign(frame.style,{display:'block',width:'100%',height:'100%',minHeight:'0',border:'0',flex:'1'});
    const shell=document.createElement('div');Object.assign(shell.style,{display:'flex',flexDirection:'column',height:'100%',minHeight:'0'});shell.append(bar,frame);dialog.append(shell);
    const onMessage=event=>{if(event.origin===location.origin&&event.source===frame.contentWindow&&event.data==='medsi-parent-preview-close')dialog.close()};
    const cleanup=()=>{window.removeEventListener('message',onMessage);try{sessionStorage.removeItem(storageKey)}catch(_){}dialog.remove()};
    close.onclick=()=>dialog.close();dialog.addEventListener('close',cleanup,{once:true});
    try{
      sessionStorage.setItem(storageKey,JSON.stringify(grant));
      frame.src='/?staffParentPreview=1';
      document.body.append(dialog);window.addEventListener('message',onMessage);
      dialog.showModal();
    }catch(error){cleanup();throw error}
  }
  $('previewParentButton').addEventListener('click',async()=>{const row=parentsCache[Number($('previewChildSelect').value)],button=$('previewParentButton'),status=$('previewParentStatus');if($('previewChildSelect').value===''||!row){status.textContent='Сначала выберите ребёнка.';return}button.disabled=true;status.textContent='Открываем панель…';try{const session=await ensureD1Fresh(),response=await fetch('/lab/parent-preview',{method:'POST',headers:{'content-type':'application/json','X-Medsi-Chat-Session':session.token},body:JSON.stringify({phone:row.phone}),cache:'no-store'}),result=await response.json();if(!response.ok||!result||!result.ok)throw new Error(result&&result.message||'Не удалось открыть профиль.');openEmbeddedParentPreview(result);status.textContent='';button.disabled=false}catch(error){status.textContent=String(error&&error.message||error);button.disabled=false}});

  $('btnParentChats').addEventListener('click',openChat);$('btnMorning').addEventListener('click',()=>openReport('morning'));$('btnEvening').addEventListener('click',()=>openReport('evening'));$('btnPsychology').addEventListener('click',openTherapy);$('btnParentPhones').addEventListener('click',openPhones);$('btnBack').addEventListener('click',showMenu);$('btnPhonesBack').addEventListener('click',showMenu);$('btnAgain').addEventListener('click',showMenu);$('btnSend').addEventListener('click',sendReport);$('tutorLoginBtn').addEventListener('click',submitLogin);$('tutorPassword').addEventListener('keydown',e=>{if(e.key==='Enter')submitLogin()});
  // The assistant uses the same authenticated operations as the existing panel.
  window.MedsiTutorAdmin = Object.freeze({
    session: ensureD1Fresh,
    async parents() { if (!tutorToken) throw new Error('AUTH_REQUIRED'); await ensureD1Fresh(); return refreshPhones(); },
    async unread() { if(!window.MedsiStaffPermissions.can(staffRole,'chats'))return [];const session = await ensureD1Fresh(); const result = await MedsiOverlayTransport.chats(session, 'unread', {fresh:true}); return (result.chats || []).filter(row => row.hasUnread); },
    newSubmissionId: reportSubmissionId,
    submitReport: submitReportPayload,
    async sendParentMessage(target, text) {
      if(!window.MedsiStaffPermissions.can(staffRole,'chats'))throw Error('Недостаточно прав.');
      if (!tutorToken) throw new Error('AUTH_REQUIRED');
      const session = await ensureD1Fresh();
      return MedsiOverlayTransport.sendMessage(session, 'educator', target.phone, {
        type: 'text',
        text: String(text || '').trim()
      });
    },
    async deleteRecord(target) {
      if (!manage)throw new Error('Недостаточно прав.');
      if (!tutorToken) throw new Error('AUTH_REQUIRED');
      const rows = await refreshPhones();
      const current = rows.find(row => phone10(row.phone) === phone10(target.phone) && row.childName === target.childName && row.parentName === target.parentName);
      if (!current) throw new Error('RECORD_CHANGED');
      if(!window.MedsiOverlayTransport||!MedsiOverlayTransport.parentDelete)throw new Error('DELETE_UNAVAILABLE');
      const session=await ensureD1Fresh();
      const result=await MedsiOverlayTransport.parentDelete(session,{phone:current.phone,operationId:parentDeletionId()});
      if(!result||result.ok!==true||result.accepted!==true)throw new Error('DELETE_FAILED');
      parentsCache=parentsCache.filter(row=>phone10(row.phone)!==phone10(current.phone));
      parentsSignature=parentSig(parentsCache);
      window.MedsiEducatorPrewarm?.clear();
      refreshUnreadBadge();
      return result;
    },
    navigate(kind) {
      const actions = { chats: openChat, phones: openPhones, morning: () => openReport('morning'), evening: () => openReport('evening'), psychology: openTherapy };
      if (!tutorToken || !actions[kind]) return;
      actions[kind]();
    }
  });
  window.medsiForgetCachedChatToken=()=>{safeRemove(D1_KEY);d1Session=null;return true};window.medsiLogoutTutor=async()=>{if(staffPreview){window.MedsiStaffPreviewExit?.();return;}try{await Promise.race([(async()=>{if(window.MedsiPush&&await MedsiPush.getEnabled())await MedsiPush.toggle()})(),new Promise(resolve=>setTimeout(resolve,1500))])}catch(_){}clearAuth();location.replace('/team')};if(unified&&!staffPreview){
    window.addEventListener?.('storage',event=>{if((event.key===TEAM_KEY||event.key===null)&&!teamSelectionCurrent())reloadChangedTeam()});
    window.addEventListener?.('pageshow',event=>{if(event.persisted&&!teamSelectionCurrent())reloadChangedTeam()});
  }
  function resumeSavedSession(){
    if(staffPreview||document.hidden)return;
    if(unified&&!teamSelectionCurrent()){reloadChangedTeam();return;}
    if(authReady){scheduleD1Warm();return;}
    if(!authBusy&&!authVerifyInFlight)void verifySaved();
  }
  if(!staffPreview){
    document.addEventListener?.('visibilitychange',resumeSavedSession);
    window.addEventListener?.('focus',resumeSavedSession);
    window.addEventListener?.('pageshow',resumeSavedSession);
    window.addEventListener?.('online',resumeSavedSession);
  }
  const launch=()=>{window.medsiTutorBootReady=true;verifySaved().catch(()=>{showGate(true);setCheckingText('Не удалось открыть панель. Повторите загрузку.');$('authRetry').classList.remove('hidden')})};if(window.MedsiTutorBoot)window.MedsiTutorBoot.start(launch);else launch();
})();
