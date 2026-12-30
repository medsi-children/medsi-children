import express from 'express';
import {createHash} from 'node:crypto';
import {isStaff,isSpecialist,canManage} from './session-auth.mjs';
import permissions from '../../../tutors/staff-permissions.js';
import {allowStaffPreviewLab} from './staff-preview-policy.mjs';

// Mount ONLY inside the independent test application until approved cutover.
// app.use('/lab', createNextLabRouter(services)) is intentionally absent from
// production server.js, so no live users can accidentally reach this code.
export function createNextLabRouter({sessions,chatStore,chatOperations,reportReader,reports,dashboard,roster,reportEdits,reportHistoryReview,nameVariants,passkeys,parentRegistration,parentAccess,parentDeletion,parentDirectory,push}) {
  const services=[sessions,chatStore,chatOperations,reportReader,reports,dashboard,reportHistoryReview,nameVariants,passkeys,parentRegistration,parentAccess,parentDeletion,push];
  if(services.some(x=>!x))throw new Error('NEXT requires all protected services before mounting.');
  const router=express.Router();
  router.use(express.json({limit:'1mb'}));
  router.use((req,res,next)=>{res.setHeader('cache-control','no-store');next()});

  const run=handler=>async (req,res)=>{
    try {
      const result=await handler(req,res);
      if(!res.headersSent&&result!==undefined)return res.json(result);
    }catch(error) {
      const safe=String(error?.message||'');
      if(safe==='Parent deletion temporarily disabled until migration audit.'){
        if(!res.headersSent)return res.status(423).json({
          ok:false,code:'PARENT_DELETION_DISABLED',
          message:'Удаление временно отключено до завершения проверки переноса данных.'
        });
        return;
      }
      // Expose only deliberately authored, non-clinical clarification errors.
      const stale=/^(Report (source changed|roster changed|source or roster changed|clarification)|Parent profile changed|Report ownership changed|Roster changed; reload\.)/.test(safe);
      const known=/^(Invalid |Unsupported |Bad |Forbidden|Unauthorized|Only own |Reply target|Chat is closed|Message not found|Subscription belongs|Report blocked|Parent roster changed|Report ownership changed|Report source or roster changed|Report clarification|Invalid child selected|A different report already exists)/.test(safe);
      if(!res.headersSent)return res.status(stale?409:known?400:503).json({
        ok:false,code:stale?'REPORT_RELOAD_REQUIRED':undefined,
        message:stale?'Отчёт или список детей изменился. Обновите страницу и повторите выбор.':
          known?safe:'Операция временно недоступна. Повторите позже.'
      });
    }
  };
  const authenticate=async(req,res,role)=>{
    const token=String(req.get('X-Medsi-Chat-Session')||'');
    // Preview credentials are accepted only on explicitly listed read endpoints.
    const auth=await sessions.verifyWorker(token)||(allowStaffPreviewLab(req.method,req.path)?await sessions.verifyStaffPreview?.(token):null);
    if(!auth||(role&&auth.role!==role)) {
      res.status(401).json({ok:false,message:'Требуется вход в систему.'});
      return null;
    }
    return auth;
  };
  const readParent=async(req,res)=>{
    const auth=await authenticate(req,res,'parent');
    return auth;
  };
  const educator=async(req,res)=>{
    const auth=await authenticate(req,res);
    if(!auth)return null;
    if(!canManage(auth.role)||auth.preview){res.status(401).json({ok:false,message:'Недостаточно прав.'});return null;}
    return auth;
  };
  const staff=async(req,res)=>{
    const auth=await authenticate(req,res);
    if(!auth)return null;
    if(!isStaff(auth.role)||auth.preview){res.status(401).json({ok:false,message:'Недостаточно прав.'});return null}
    return auth;
  };
  const allowed=async(req,res,feature)=>{
    const auth=await staff(req,res);if(!auth)return null;
    if(permissions.can(auth.role,feature))return auth;
    res.status(403).json({ok:false,message:'Недостаточно прав.'});return null;
  };
  const reportWriter=async(req,res,kind)=>{
    const auth=await staff(req,res);
    if(!auth)return null;
    if(permissions.canEditReport(auth.role,kind))return auth;
    res.status(403).json({ok:false,message:'Недостаточно прав для редактирования отчёта.'});return null;
  };
  const owner=async(req,res,rawPhone)=>{
    const auth=await authenticate(req,res);
    if(!auth)return null;
    if(isStaff(auth.role)&&(!permissions.can(auth.role,'chats')||auth.preview)){res.status(403).json({ok:false,message:'Недостаточно прав.'});return null;}
    const phone=String(rawPhone||'').replace(/\D/g,'').slice(-10);
    if(!/^\d{10}$/.test(phone)||(auth.role==='parent'&&phone!==auth.phone10)) {
      res.status(403).json({ok:false,message:'Недостаточно прав.'});return null;
    }
    return {auth,phone};
  };
  const rejectPreview=(auth,res)=>{
    if(auth?.preview){res.status(403).json({ok:false,message:'Предварительный просмотр только для чтения.'});return true}
    return false;
  };
  // Preserve the current parent-facing registration and login contract.
  // There are no new educator approval screens or manual admission selectors.
  const publicRequests=new Map();
  const publicLimit=(req,res,next)=>{
    const now=Date.now(),key=String(req.ip||req.socket?.remoteAddress||'unknown');
    if(publicRequests.size>5000){
      for(const [k,v] of publicRequests)if(v.expires<=now)publicRequests.delete(k);
      if(publicRequests.size>5000)publicRequests.clear();
    }
    const prior=publicRequests.get(key);
    const item=prior&&prior.expires>now?prior:{count:0,expires:now+60000};
    item.count++;publicRequests.set(key,item);
    if(item.count>45)return res.status(429).json({ok:false,message:'Слишком много запросов. Повторите позже.'});
    next();
  };
  router.use(['/parent-registration','/parent-auth/request',
    '/parent-auth/status','/parent-passkeys/authentication/options',
    '/parent-passkeys/authentication/verify'],publicLimit);

  router.post('/parent-registration',run(req=>parentRegistration.register(req.body||{})));
  router.get('/parent-registration/status',run(req=>parentRegistration.status(req.query||{})));
  router.post('/parent-auth/request',run(req=>parentAccess.request(req.body||{})));
  router.post('/parent-auth/status',run(req=>parentAccess.status(req.body||{})));
  router.post('/parent-delete',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return parentDeletion.enqueue(req.body||{});
  }));
  router.get('/parent-delete/status',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return parentDeletion.status(req.query.operationId);
  }));
  router.get('/parent-delete/pending',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return parentDeletion.pending();
  }));
  router.post('/parent-delete/retry',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return parentDeletion.retry(req.body?.operationId);
  }));
  router.post('/parent-passkeys/authentication/options',run(async()=>{
    return passkeys.authenticationOptions();
  }));
  router.post('/parent-passkeys/authentication/verify',run(async(req)=>{
    return passkeys.authenticationVerify(req.body||{});
  }));
  router.post('/parent-passkeys/status',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    return passkeys.hasPasskey(auth.phone10);
  }));
  router.post('/parent-passkeys/registration/options',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    return passkeys.registrationOptions(auth.phone10);
  }));
  router.post('/parent-passkeys/registration/verify',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    return passkeys.registrationVerify(auth.phone10,req.body||{});
  }));
  router.post('/parent-session/renew',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    const session=await sessions.issueParent(auth.phone10);
    return {ok:true,parentSession:session.token,expiresAt:session.expiresAt};
  }));
  router.post('/staff-preview',run(async(req,res)=>{
    const token=String(req.get('X-Medsi-Chat-Session')||'');
    const auth=await sessions.verifyWorker(token);
    if(auth?.role!=='administrator'||auth.preview||req.get('sec-fetch-site')==='cross-site')return res.status(403).json({ok:false,message:'Недостаточно прав.'});
    const result=await sessions.issueStaffPreview?.(token,req.body?.profile);
    return result?.ok?result:res.status(403).json({ok:false,message:'Не удалось открыть просмотр.'});
  }));
  router.get('/staff-preview/session',run(async(req,res)=>{
    const result=await sessions.verifyStaffPreview?.(String(req.get('X-Medsi-Chat-Session')||''));
    return result?{ok:true,...result}:res.status(401).json({ok:false,message:'Просмотр завершён.'});
  }));
  router.get('/admin/reports/dashboard',run(async(req,res)=>{
    if(!await allowed(req,res,'archive'))return;
    return dashboard.readForEducator();
  }));
  router.get('/staff/child-report-history',run(async(req,res)=>{
    if(!await allowed(req,res,'archive'))return;
    const result=await dashboard.childHistory(req.query.childId,req.query.phone10);
    return result.ok?result:res.status(404).json({ok:false,message:'Ребёнок или профиль не найден.'});
  }));
  router.get('/staff/therapy/current',run(async(req,res)=>{
    const auth=await allowed(req,res,'therapyView');if(!auth)return;
    const result=await dashboard.therapyCurrent();
    if(result.report&&!permissions.canEditReport(auth.role,'psychology')){const {rawText,...report}=result.report;return {...result,report};}
    return result;
  }));
  router.get('/staff/therapy/history',run(async(req,res)=>{
    if(!await allowed(req,res,'therapyView'))return;
    return dashboard.therapyHistory();
  }));
  router.get('/admin/reports/history-review',run(async(req,res)=>{
    if(!await educator(req,res))return;
    if(typeof reportHistoryReview?.list!=='function')throw new Error('History review unavailable.');
    return reportHistoryReview.list();
  }));
  router.post('/admin/reports/history-review/assign',run(async(req,res)=>{
    if(!await educator(req,res))return;
    if(typeof reportHistoryReview?.assign!=='function')throw new Error('History review unavailable.');
    return reportHistoryReview.assign(req.body||{});
  }));
  router.get('/admin/roster',run(async(req,res)=>{
    const auth=await allowed(req,res,'manage');if(!auth)return;
    if(typeof roster?.list!=='function')throw new Error('Roster unavailable.');
    return roster.list({includeWard:['administrator','educator'].includes(auth.role)});
  }));
  router.post('/admin/roster/edit',run(async(req,res)=>{
    if(!await educator(req,res))return;
    if(typeof roster?.update!=='function')throw new Error('Roster unavailable.');
    return roster.update(req.body||{});
  }));
  router.post('/report-clarify',run(async(req,res)=>{
    const kind=req.body?.reportType||req.body?.kind;
    const auth=req.body?.publicationId?await reportWriter(req,res,kind):await staff(req,res);
    if(!auth)return;
    if(!req.body?.publicationId&&!permissions.canSubmitReport(auth.role,kind))return res.status(403).json({ok:false,message:'Недостаточно прав для отправки отчёта.'});
    return reports.preview({kind:req.body?.reportType||req.body?.kind,
      rawText:req.body?.text,correctionOf:req.body?.publicationId||''});
  }));
  router.post('/admin/reports/raw',run(async(req,res)=>{
    const auth=await reportWriter(req,res,req.body?.kind);if(!auth)return;
    return reports.submit({...req.body,rawText:req.body.text,authorId:auth.role+'_edit',
      correctionOf:req.body.publicationId,clarification:req.body.clarification});
  }));
  router.post('/admin/reports/edit',run(async(req,res)=>{
    if(!await educator(req,res))return;
    if(!reportEdits?.update)throw new Error('Report edit service unavailable.');
    return reportEdits.update(req.body||{});
  }));
  router.get('/admin/name-variants',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return nameVariants.list();
  }));
  router.put('/admin/name-variants',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return nameVariants.replaceAll(req.body);
  }));
  router.post('/admin/name-variants',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return nameVariants.save(req.body);
  }));
  router.delete('/admin/name-variants/:baseKey',run(async(req,res)=>{
    if(!await educator(req,res))return;
    return nameVariants.remove(req.params.baseKey);
  }));
  router.get('/parents',run(async(req,res)=>{
    if(!await staff(req,res))return;
    return chatOperations.listParents();
  }));
  const broadcastSnapshot=async()=>{
    const recipients=await chatOperations.broadcastRecipients();
    if(recipients.length>200)throw new Error('Too many announcement recipients.');
    const signature=createHash('sha256').update(
      recipients.map(row=>row.phone+'|'+row.childId).join('\\n')
    ).digest('hex');
    return {recipients,signature};
  };
  router.get('/broadcast/preview',run(async(req,res)=>{
    const auth=await educator(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    const snapshot=await broadcastSnapshot();
    return {ok:true,count:snapshot.recipients.length,signature:snapshot.signature};
  }));
  router.post('/broadcast/send',run(async(req,res)=>{
    const auth=await educator(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    const text=String(req.body?.text||'').trim();
    const operationId=String(req.body?.operationId||'');
    const signature=String(req.body?.signature||'');
    if(!text||text.length>4000||!/^[a-zA-Z0-9_-]{8,100}$/.test(operationId))
      return res.status(400).json({ok:false,message:'Проверьте текст рассылки.'});
    const snapshot=await broadcastSnapshot();
    if(signature!==snapshot.signature)
      return res.status(409).json({ok:false,code:'RECIPIENTS_CHANGED',message:'Список родителей изменился. Проверьте получателей заново.'});
    if(!snapshot.recipients.length)
      return res.status(409).json({ok:false,message:'Нет доступных родителей для рассылки.'});
    let delivered=0,duplicates=0,failed=0;
    for(const recipient of snapshot.recipients){
      const clientMessageId='broadcast_'+createHash('sha256').update(
        operationId+'\\0'+recipient.phone
      ).digest('hex').slice(0,40);
      try{
        const result=await chatStore.send({phone10:recipient.phone,side:'educator',senderRole:auth.role,
          type:'text',text,clientMessageId});
        if(result.status==='duplicate')duplicates++;
        else delivered++;
      }catch(_){
        // Do not expose recipient identifiers or message contents in diagnostics.
        failed++;
      }
    }
    return {ok:true,complete:failed===0,count:snapshot.recipients.length,
      delivered,duplicates,failed};
  }));
  router.get('/admin/parent-directory',run(async(req,res)=>{
    const auth=await allowed(req,res,'directory');if(!auth)return;
    if(rejectPreview(auth,res))return;
    return parentDirectory.list();
  }));
  router.post('/admin/parent-directory/import',run(async(req,res)=>{
    const auth=await staff(req,res);if(!auth)return;
    if(auth.role!=='administrator')return res.status(403).json({ok:false,message:'Импорт доступен только администратору.'});
    if(rejectPreview(auth,res))return;
    return parentDirectory.importRows(req.body?.rows);
  }));
  router.post('/admin/parent-directory/:entryId/name',run(async(req,res)=>{
    const auth=await staff(req,res);if(!auth)return;
    if(auth.role!=='administrator')return res.status(403).json({ok:false,message:'Недостаточно прав.'});
    const result=await parentDirectory.renameParent(req.params.entryId,req.body);
    if(!result.updated)return res.status(409).json({ok:false,message:'Контакт изменился. Откройте справочник заново.'});
    return result;
  }));
  router.post('/admin/parent-directory/:entryId/edit',run(async(req,res)=>{
    const auth=await educator(req,res);if(!auth)return;
    const result=await parentDirectory.editContact(req.params.entryId,req.body);
    if(!result.updated)return res.status(409).json({ok:false,message:result.duplicate?'Этот номер уже есть в справочнике.':'Контакт изменился. Откройте справочник заново.'});
    return result;
  }));
  router.delete('/admin/parent-directory/:entryId',run(async(req,res)=>{
    const auth=await educator(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    return parentDirectory.remove(req.params.entryId);
  }));
  router.post('/parent-presence',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth||rejectPreview(auth,res))return;
    const generation=auth.authGeneration||(await sessions.loadParent?.(auth.phone10))?.generation_id;
    if(generation)chatOperations.notePresence?.(auth.phone10,generation);
    return {ok:true};
  }));
  router.get('/chats',run(async(req,res)=>{
    const auth=await allowed(req,res,'chats');if(!auth)return;
    return chatOperations.listChats(String(req.query.bucket||'all'),{includePresence:['educator','administrator'].includes(auth.role)});
  }));
  router.get('/threads/:phone',run(async(req,res)=>{
    if(!await owner(req,res,req.params.phone))return;
    return chatOperations.thread(req.params.phone,req.query.before,req.query.limit);
  }));
  router.post('/messages',run(async(req,res)=>{
    const authorized=await owner(req,res,req.body?.phone);
    if(!authorized)return;
    if(rejectPreview(authorized.auth,res))return;
    const role=authorized.auth.role,side=isStaff(role)?'educator':role;
    if(req.body?.side && req.body.side!==side)return res.status(403).json({ok:false,message:'Недостаточно прав.'});
    // The admin sender switch is disabled. Always use the authenticated role.
    if(req.body?.sendAs!==undefined)return res.status(403).json({ok:false,message:'Недостаточно прав.'});
    const senderRole=role;
    const message={...req.body,phone10:authorized.phone,side,senderRole,actorRole:role};
    const result=await chatStore.send(message);
    return {ok:true,duplicate:result.status==='duplicate',
      message:{messageKey:result.messageKey,phone:authorized.phone,side,...(isSpecialist(senderRole)?{senderRole}:{}),
        type:message.type||'text',text:message.text||'',fileId:message.fileId||'',
        reply:message.replyToKey?{messageKey:message.replyToKey}:null,
        timestamp:result.timestamp||Date.now()}};
  }));
  router.post('/read/:phone',run(async(req,res)=>{
    if(!await allowed(req,res,'chats'))return;
    return chatOperations.markRead('educator',req.params.phone,false);
  }));
  router.post('/unread/:phone',run(async(req,res)=>{
    if(!await allowed(req,res,'chats'))return;
    return chatOperations.markRead('educator',req.params.phone,true);
  }));
  router.post('/read-parent/:phone',run(async(req,res)=>{
    // Only the actual parent can acknowledge their own incoming messages.
    // Educator preview is read-only and staff cannot modify a parent's read state.
    const auth=await readParent(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    const phone=String(req.params.phone||'').replace(/\D/g,'').slice(-10);
    if(!/^\d{10}$/.test(phone)||auth.phone10!==phone){
      return res.status(403).json({ok:false,message:'Недостаточно прав.'});
    }
    return chatOperations.markRead('parent',phone);
  }));
  router.post('/pin/:phone',run(async(req,res)=>{
    if(!await allowed(req,res,'chats'))return;
    return chatOperations.pin(req.params.phone,String(req.body?.bucket||''));
  }));
  for(const kind of ['reaction','edit','delete']) {
    router.post('/'+kind+'/:messageKey',run(async(req,res)=>{
      const auth=await authenticate(req,res);if(!auth)return;
      if(rejectPreview(auth,res))return;
      if(isStaff(auth.role)&&!permissions.can(auth.role,'chats'))return res.status(403).json({ok:false,message:'Недостаточно прав.'});
      return chatOperations.mutate(kind,req.params.messageKey,auth,req.body||{});
    }));
  }
  router.get('/profile',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    return reportReader.profile(auth.phone10);
  }));
  router.get('/report-current',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    return reportReader.current(auth.phone10);
  }));
  router.get('/report-history',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    return reportReader.history(auth.phone10);
  }));
  router.get('/parent-unread',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    const [chat,report]=await Promise.all([
      chatOperations.parentUnread(auth.phone10),reportReader.unread(auth.phone10)
    ]);
    return {ok:true,hasUnread:Boolean(chat.hasUnread),reportUnread:report.reportUnread||{}};
  }));
  router.post('/report-read',run(async(req,res)=>{
    const auth=await readParent(req,res);if(!auth)return;
    if(rejectPreview(auth,res))return;
    return reportReader.markRead(auth.phone10,String(req.body?.kind||''),String(req.body?.version||''));
  }));
  router.post('/parent-preview',run(async(req,res)=>{
    if(!await educator(req,res))return;
    const phone=String(req.body?.phone||'').replace(/\D/g,'').slice(-10);
    if(!/^\d{10}$/.test(phone))throw new Error('Invalid parent phone.');
    const profile=await reportReader.profile(phone);
    if(!profile.ok)return res.status(404).json(profile);
    const expiresAt=Date.now()+15*60*1000;
    const session=await sessions.issueParent(phone,expiresAt,{preview:true});
    return {ok:true,phone,parentName:profile.parentName,childName:profile.childName,
      parentSession:session.token,expiresAt};
  }));
  router.post('/report-submit',run(async(req,res)=>{
    const auth=await staff(req,res);if(!auth)return;
    const token=String(req.get('X-Medsi-Chat-Session')||'');
    const authorId=auth.role+'_'+createHash('sha256').update(token).digest('hex').slice(0,20);
    const {text,reportType,submissionId,clarification}=req.body||{};
    if(!permissions.canSubmitReport(auth.role,reportType))return res.status(403).json({ok:false,message:'Недостаточно прав для отправки отчёта.'});
    const result=await reports.submit({kind:reportType,rawText:text,submissionId,authorId,clarification});
    return {ok:true,accepted:true,submissionId,status:'completed',result};
  }));
  router.get('/report-submit/status',run(async(req,res)=>{
    const auth=await staff(req,res);if(!auth)return;
    const submissionId=String(req.query.submissionId||'');
    const result=await reports.status(submissionId,{allowedKinds:permissions.reportKinds(auth.role)});
    return {ok:true,submissionId,...result};
  }));

  // Unimplemented operations MUST fail closed, never use foreign backends.
  router.use((_req,res)=>res.status(404).json({ok:false,message:'Маршрут новой системы пока не подключён.'}));
  return router;
}
