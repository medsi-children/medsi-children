import {effectiveParentRelationship} from './current-parent-relationship.mjs';
import {chatSenderRole,chatActorRole} from './chat-store.mjs';
import {isStaff,isSpecialist} from './session-auth.mjs';

const PHONE = /^\d{10}$/;
const REACTIONS = new Set(['❤️','👍','👌','🙏','🥰','😁','🔥']);
function checkedPhone(v) {
  const phone = String(v || '').replace(/\D/g,'').slice(-10);
  if (!PHONE.test(phone)) throw new Error('Invalid parent phone.');
  return phone;
}
function messageFromRow(row) {
  const fileId=String(row.file_id || '');
  return {
    messageKey: String(row.message_key), phone:row.phone10, side:row.side,
    ...(isSpecialist(chatSenderRole(row.side,row.message_key))?{senderRole:chatSenderRole(row.side,row.message_key)}:{}),
    type:row.type || 'text', text:row.text || '', timestamp:Number(row.created_at || 0),
    readByParent:Boolean(row.read_by_parent), readByEducator:Boolean(row.read_by_educator),
    fileId, mediaUrl:fileId.startsWith('s3:')?'/media/s3/'+encodeURIComponent(fileId.slice(3)):
      fileId.startsWith('kv:')?'/media/'+encodeURIComponent(fileId.slice(3)):'',
    reaction:row.reaction || '', reply:row.reply_to_key?{messageKey:row.reply_to_key}:null,
    status:row.status || 'active'
  };
}
export { messageFromRow };

// Volatile foreground presence only; no activity history, no tokens or timestamps sent to clients.
export function createParentPresence(now=Date.now,ttl=45000){
  const active=new Map();
  const prune=()=>{const at=now();for(const [phone,value] of active)if(value.until<=at)active.delete(phone);};
  return {
    mark(phone,generation){prune();if(PHONE.test(phone)&&typeof generation==='string'&&generation)active.set(phone,{generation,until:now()+ttl});},
    online(phone,generation){prune();const value=active.get(phone);return Boolean(value&&value.generation===generation);}
  };
}

export function createChatOperations(sql,{now=Date.now}={}) {
  if (!sql || typeof sql.begin !== 'function') throw new Error('PostgreSQL query client required.');
  const read = fn => sql.begin({isolation:'snapshotReadOnly',idempotent:true},fn);
  const write = fn => sql.begin({isolation:'serializableReadWrite',idempotent:true},fn);

  async function listParents() {
    return read(async tx => {
      const [[profiles],[children]] = await Promise.all([
        tx`SELECT phone10, parent_name, child_id, child_name, relationship FROM parent_profiles`,
        tx`SELECT child_id, registered_first_name, surname FROM children`
      ]);
      const childrenMap=new Map(children.map(c=>[c.child_id,c]));
      return {ok:true,parents:profiles.map(p=>{
        const child=childrenMap.get(p.child_id)||{};
        return {
          phone:p.phone10,
          parentName:p.parent_name || '',
          childName:[child.registered_first_name || '',child.surname || ''].filter(Boolean).join(' ')||p.child_name||'',
          relationship:effectiveParentRelationship(p.relationship,p.parent_name)
        };
      }).sort((a,b)=>a.childName.localeCompare(b.childName,'ru'))};
    });
  }
  // Only currently linked profiles can receive a department-wide announcement.
  // Detached/legacy-only profiles are deliberately excluded.
  async function broadcastRecipients() {
    return read(async tx => {
      const [[rows]] = await Promise.all([
        tx`SELECT p.phone10, p.child_id FROM parent_profiles p
          INNER JOIN children c ON c.child_id = p.child_id`
      ]);
      const unique=new Map(),conflicted=new Set();
      for (const row of rows) {
        const phone=String(row.phone10||'');
        const childId=String(row.child_id||'');
        if (!PHONE.test(phone)||!childId) continue;
        if (unique.has(phone) && unique.get(phone)!==childId) conflicted.add(phone);
        else unique.set(phone,childId);
      }
      return [...unique].filter(([phone])=>!conflicted.has(phone))
        .map(([phone,childId])=>({phone,childId}))
        .sort((a,b)=>a.phone.localeCompare(b.phone));
    });
  }

  const presence=createParentPresence(now);
  async function listChats(bucket='all',{includePresence=false}={}) {
    if (!['all','unread','read'].includes(bucket)) throw new Error('Unsupported chat filter.');
    return read(async tx => {
      const [states,pins,profiles,children] = (await Promise.all([
        tx`SELECT s.phone10, s.last_side, s.last_type,
            COALESCE(m.text, '') AS last_text,
            s.last_at, s.educator_has_unread
          FROM chat_thread_state AS s
          LEFT JOIN chat_messages AS m ON m.phone10=s.phone10
            AND m.message_key=s.last_message_key AND m.status=${'active'}`,
        tx`SELECT phone10, bucket FROM chat_pins`,
        tx`SELECT phone10, parent_name, child_id, child_name, relationship FROM parent_profiles`,
        tx`SELECT child_id, registered_first_name, surname FROM children`
      ])).map(set=>set[0]||[]);
      const [generations]=includePresence?await tx`SELECT phone10,generation_id FROM parent_auth_profiles`:[[]];
      const generationMap=new Map(generations.map(row=>[row.phone10,row.generation_id]));
      const pinMap=new Map(pins.map(row=>[row.phone10,row.bucket]));
      const profileMap=new Map(profiles.map(row=>[row.phone10,row]));
      const childMap=new Map(children.map(row=>[row.child_id,row]));
      const chats=states.map(state=>{
        const profile=profileMap.get(state.phone10);
        if(!profile)return null;
        const child=childMap.get(profile.child_id)||{};
        const pinnedBucket=pinMap.get(state.phone10)||'';
        const hasUnread=Boolean(state.educator_has_unread);
        return {
          phone:state.phone10,parentName:profile.parent_name || '',
          childName:[child.registered_first_name,child.surname].filter(Boolean).join(' ')||profile.child_name||'',
          relationship:effectiveParentRelationship(profile.relationship,profile.parent_name),lastSide:state.last_side,
          lastType:state.last_type || 'text', lastText:state.last_text || '',
          hasUnread,pinnedBucket,...(includePresence?{online:presence.online(state.phone10,generationMap.get(state.phone10))}:{}),_lastAt:Number(state.last_at || 0)
        };
      }).filter(Boolean).filter(row=>bucket==='all'||
          (bucket==='unread'?(row.hasUnread||row.pinnedBucket==='unread'):
            (!row.hasUnread||row.pinnedBucket==='read')));
      chats.sort((a,b)=>Number(b.pinnedBucket===(bucket==='read'?'read':'unread'))-
        Number(a.pinnedBucket===(bucket==='read'?'read':'unread')) || b._lastAt-a._lastAt);
      return {ok:true,chats:chats.map(({_lastAt,...row})=>row)};
    });
  }
  async function thread(phoneRaw,beforeRaw='',limitRaw=50) {
    const phone10=checkedPhone(phoneRaw);
    const beforeKey=String(beforeRaw||'');
    const limit=Math.max(1,Math.min(150,Number(limitRaw)||50));
    return read(async tx => {
      const [[profile]] = await tx`SELECT phone10,parent_name,child_id,child_name,relationship
        FROM parent_profiles WHERE phone10=${phone10}`;
      if (!profile) throw new Error('Контакт уже удалён.');
      const [[child]] = await tx`SELECT registered_first_name,surname FROM children WHERE child_id=${profile.child_id}`;
      let boundary=null;
      if (beforeKey) {
        const [[marker]]=await tx`SELECT message_key,created_at FROM chat_messages
          WHERE phone10=${phone10} AND message_key=${beforeKey}`;
        // An unknown or foreign cursor must not silently restart pagination
        // from the newest messages and create duplicate bubbles in the UI.
        if(!marker)throw new Error('Invalid or expired chat cursor.');
        boundary=marker;
      }
      let rows;
      if (boundary) {
        const [result]=await tx`SELECT phone10,message_key,side,type,text,file_id,reply_to_key,
            reaction,status,created_at,read_by_parent,read_by_educator
          FROM chat_messages
          WHERE phone10=${phone10} AND status=${'active'} AND
          (created_at < ${BigInt(boundary.created_at)} OR
           (created_at = ${BigInt(boundary.created_at)} AND message_key < ${boundary.message_key}))
          ORDER BY created_at DESC,message_key DESC LIMIT ${limit+1}`;
        rows=result;
      } else {
        const [result]=await tx`SELECT phone10,message_key,side,type,text,file_id,reply_to_key,
            reaction,status,created_at,read_by_parent,read_by_educator
          FROM chat_messages WHERE phone10=${phone10} AND status=${'active'}
          ORDER BY created_at DESC,message_key DESC LIMIT ${limit+1}`;
        rows=result;
      }
      const hasMore=rows.length>limit;
      const messages=rows.slice(0,limit).reverse().map(messageFromRow);
      const byKey=new Map(messages.map(m=>[m.messageKey,m]));
      const missing=[...new Set(messages.map(m=>m.reply?.messageKey).filter(k=>k&&!byKey.has(k)))];
      for (const key of missing) {
        const [[referenced]]=await tx`SELECT phone10,message_key,side,type,text,file_id,reply_to_key,reaction,
          status,created_at,read_by_parent,read_by_educator FROM chat_messages
          WHERE phone10=${phone10} AND message_key=${key} AND status=${'active'}`;
        if (referenced) {
          const m=messageFromRow(referenced);
          byKey.set(m.messageKey,m);
        }
      }
      messages.forEach(m=>{
        if(!m.reply?.messageKey)return;
        const target=byKey.get(m.reply.messageKey);
        if (target)m.reply={messageKey:target.messageKey,side:target.side,type:target.type,text:target.text,fileId:target.fileId,...(target.senderRole?{senderRole:target.senderRole}:{})};
      });
      return {ok:true,phone:phone10,parentName:profile.parent_name||'',
        childName:[child?.registered_first_name,child?.surname].filter(Boolean).join(' ')||profile.child_name||'',
        relationship:effectiveParentRelationship(profile.relationship,profile.parent_name),messages,hasMore};
    });
  }
  async function markRead(role,phoneRaw,markAsUnread=false) {
    const phone10=checkedPhone(phoneRaw);
    if(!['parent','educator'].includes(role))throw new Error('Unknown role.');
    if(role==='parent'&&markAsUnread)throw new Error('Parent cannot mark educator unread.');
    return write(async tx=>{
      if(role==='educator') {
        const value=!markAsUnread;
        await tx`UPDATE chat_messages SET read_by_educator=${value}
          WHERE phone10=${phone10} AND side=${'parent'} AND status=${'active'}`;
        await tx`UPDATE chat_thread_state SET educator_has_unread=${!value} WHERE phone10=${phone10}`;
      } else {
        await tx`UPDATE chat_messages SET read_by_parent=${true}
          WHERE phone10=${phone10} AND side=${'educator'} AND status=${'active'}`;
        await tx`UPDATE chat_thread_state SET parent_has_unread=${false} WHERE phone10=${phone10}`;
      }
      return {ok:true};
    });
  }
  async function parentUnread(phoneRaw) {
    const phone10=checkedPhone(phoneRaw);
    return read(async tx=>{
      const [[row]]=await tx`SELECT parent_has_unread FROM chat_thread_state WHERE phone10=${phone10}`;
      return {ok:true,hasUnread:Boolean(row?.parent_has_unread)};
    });
  }
  async function pin(phoneRaw,bucket) {
    const phone10=checkedPhone(phoneRaw);
    if(!['','read','unread'].includes(bucket))throw new Error('Invalid pin bucket.');
    return write(async tx=>{
      await tx.upsert`INSERT INTO chat_pins (phone10,bucket,updated_at)
        VALUES (${phone10},${bucket},${BigInt(Date.now())})`;
      return {ok:true,pinned:!!bucket,bucket};
    });
  }
  async function mutate(kind,messageKey,auth,payload={}) {
    if(!['reaction','edit','delete'].includes(kind))throw new Error('Invalid message action.');
    if(!auth||(auth.role!=='parent'&&!isStaff(auth.role)))throw new Error('Unauthorized.');
    const key=String(messageKey||'');
    if(!key||key.length>200)throw new Error('Invalid message key.');
    return write(async tx=>{
      const [[row]]=await tx`SELECT phone10,message_key,side,type,text,reaction,status
        FROM chat_messages WHERE message_key=${key}`;
      if(!row||row.status!=='active')throw new Error('Message not found.');
      if(auth.role==='parent'&&auth.phone10!==row.phone10)throw new Error('Forbidden.');
      if(kind==='reaction') {
        const reaction=String(payload.reaction||'');
        if(reaction&&!REACTIONS.has(reaction))throw new Error('Bad reaction.');
        const next=row.reaction===reaction?'':reaction;
        await tx`UPDATE chat_messages SET reaction=${next}
          WHERE phone10=${row.phone10} AND message_key=${key}`;
        return {ok:true,reaction:next};
      }
      if(auth.role!=='administrator'&&auth.role!==chatActorRole(row.side,row.message_key) && !(auth.role==='educator'&&kind==='delete'&&row.side==='parent')) {
        throw new Error('Only own messages can be changed.');
      }
      if(kind==='edit') {
        if(auth.role==='administrator'&&row.side==='parent')throw new Error('Only own messages can be changed.');
        const text=String(payload.text||'').trim().slice(0,4000);
        if(!text)throw new Error('Text is required.');
        await tx`UPDATE chat_messages SET text=${text},edited_at=${BigInt(Date.now())}
          WHERE phone10=${row.phone10} AND message_key=${key}`;
        // Only the latest message drives the chat-list preview. Keep its
        // denormalized state in sync, without changing unread flags or ordering.
        await tx`UPDATE chat_thread_state SET last_text=${text}
          WHERE phone10=${row.phone10} AND last_message_key=${key}`;
        return {ok:true,text};
      }
      await tx`UPDATE chat_messages SET status=${'deleted'}
        WHERE phone10=${row.phone10} AND message_key=${key}`;
      // Replace the last-message snapshot when its message was removed.
      // Never leak the deleted message back through chat_thread_state.
      const [[last]]=await tx`SELECT message_key,side,type,text,created_at
        FROM chat_messages WHERE phone10=${row.phone10} AND status=${'active'}
        ORDER BY created_at DESC,message_key DESC LIMIT 1`;
      await tx`UPDATE chat_thread_state SET last_message_key=${last?.message_key||''},
        last_side=${last?.side||''},last_type=${last?.type||''},
        last_text=${last?.text||''},last_at=${last?.created_at||0n}
        WHERE phone10=${row.phone10} AND last_message_key=${key}`;
      return {ok:true};
    });
  }
  return {listParents,listChats,broadcastRecipients,thread,markRead,parentUnread,pin,mutate,notePresence:presence.mark};
}
