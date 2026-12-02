(function(){
  'use strict';
  if(document.getElementById('medsiParentDirectoryDialog'))return;
  const doctor=Boolean(window.MedsiDoctors)||!['educator','administrator'].includes(window.MedsiStaffRole||'educator');
  const canEdit=!doctor&&!window.MedsiStaffPreview;
  const canImport=!window.MedsiStaffPreview&&window.MedsiStaffRole==='administrator'&&!doctor;
  const overlay=document.createElement('div');
  overlay.id='medsiParentDirectoryDialog';
  overlay.className='medsi-directory-overlay hidden';
  overlay.setAttribute('role','dialog');
  overlay.setAttribute('aria-modal','true');
  overlay.setAttribute('aria-labelledby','medsiDirectoryTitle');
  overlay.innerHTML=`
    <section class="medsi-directory-panel">
      <header class="medsi-directory-header">
        <div>
          <h2 id="medsiDirectoryTitle">Справочник контактов</h2>
          <p>Контакты родителей детей, лежавших в клинике</p>
        </div>
        <button id="medsiDirectoryClose" type="button" aria-label="Закрыть">×</button>
      </header>
      <div class="medsi-directory-controls">
        <input type="search" id="medsiDirectorySearch" placeholder="Поиск по ребёнку, родителю или телефону" aria-label="Поиск по справочнику контактов">
        <div class="medsi-directory-tools">
          <span id="medsiDirectoryCount" role="status">Загрузка записей…</span>
          ${canImport?`<button type="button" id="medsiDirectoryImport" class="medsi-directory-import">Импорт CSV</button>
          <input type="file" id="medsiDirectoryFile" accept=".csv,text/csv" class="hidden">`: ''}
        </div>
        <p id="medsiDirectoryFeedback" role="status" class="medsi-directory-feedback"></p>
      </div>
      <div id="medsiDirectoryList" class="medsi-directory-list"></div>
      <form class="medsi-directory-editor hidden" aria-label="Редактирование контакта">
        <h3>Редактирование контакта</h3>
        <label>Имя и фамилия родителя<input name="parentName" maxlength="160" autocomplete="off"></label>
        <label>Родство<select name="relationship"></select></label>
        <label>Телефон<input name="phone" type="tel" required autocomplete="off"></label>
        <label>Имя ребёнка<input name="childName" maxlength="160" autocomplete="off"></label>
        <label>Фамилия ребёнка<input name="childSurname" maxlength="160" autocomplete="off"></label>
        <p class="medsi-directory-edit-status" role="status"></p>
        <div class="medsi-directory-editor-buttons"><button type="button" class="medsi-directory-cancel">Отмена</button><button type="submit" class="medsi-directory-save">Сохранить</button></div>
      </form>
    </section>`;
  document.body.appendChild(overlay);
  const id=name=>document.getElementById(name);
  const search=id('medsiDirectorySearch'),list=id('medsiDirectoryList');
  const count=id('medsiDirectoryCount'),feedback=id('medsiDirectoryFeedback');
  const close=id('medsiDirectoryClose'),importButton=id('medsiDirectoryImport');
  const fileInput=id('medsiDirectoryFile');
  const editor=overlay.querySelector('.medsi-directory-editor'),controls=overlay.querySelector('.medsi-directory-controls'),editStatus=editor.querySelector('.medsi-directory-edit-status');
  let records=[],busy=false,editing=null;
  const norm=v=>String(v??'').toLocaleLowerCase('ru-RU').replace(/ё/g,'е').trim();
  function setBusy(v){busy=v;if(importButton)importButton.disabled=v;close.disabled=v&&!doctor;for(const el of editor.elements)el.disabled=v}
  async function request(path,{method='GET',body}={}){
    const session=await window.MedsiEducatorSession.get();
    if(!session?.token)throw new Error('Сначала войдите в панель воспитателя.');
    const response=await fetch(path,{
      method,cache:'no-store',
      headers:{'X-Medsi-Chat-Session':session.token,...(body?{'content-type':'application/json'}:{})},
      ...(body?{body:JSON.stringify(body)}:{})
    });
    const result=await response.json().catch(()=>null);
    if(!response.ok||!result?.ok)throw new Error(result?.message||'Не удалось загрузить справочник.');
    return result;
  }
  const words=value=>String(value||'').trim().split(/\s+/u).filter(Boolean);
  const fullWord=value=>/^[\p{L}][\p{L}-]+$/u.test(value||'');
  function childIdentity(row){
    const parts=words(row.childName),surname=String(row.childSurname||'').trim();
    if(!surname)return {title:parts.join(' ')||'Имя ребёнка не указано',firstName:parts.join(' '),surname:'',key:''};
    const last=parts[parts.length-1]||'';
    if(norm(last)===norm(surname))parts.pop();
    else if(parts.length>1&&norm(parts[0])===norm(surname))parts.shift();
    else if(last.replace(/\.$/,'').length===1&&norm(last.replace(/\.$/,''))===norm(surname)[0])parts.pop();
    const first=parts.join(' ');
    const title=[first,surname].filter(Boolean).join(' ');
    // Historical records have no persistent child ID. Only exact complete
    // names can be grouped; first names and initials alone are insufficient.
    const key=parts.length===1&&fullWord(first)&&fullWord(surname)?norm(first)+'\u0000'+norm(surname):'';
    return {title,firstName:first,surname,key};
  }
  function groupContacts(rows){
    const groups=new Map();
    for(const row of rows){
      const child=childIdentity(row),key=child.key?'name:'+child.key:'entry:'+row.entryId;
      if(!groups.has(key))groups.set(key,{title:child.title,surname:child.surname,rows:[]});
      groups.get(key).rows.push(row);
    }
    return [...groups.values()];
  }
  function parentLabel(row,surname){
    const name=String(row.parentName||'').trim()||'Имя не указано';
    const role=String(row.relationship||'').trim();
    return [role&&norm(role)!=='родитель'?role:'',name,words(row.parentName).length===1?surname:''].filter(Boolean).join(' ');
  }
  function closeEditor(){
    editing=null;editor.classList.add('hidden');controls.classList.remove('hidden');list.classList.remove('hidden');editStatus.textContent='';render();
  }
  function openEditor(row,focusField='parentName'){
    if(!canEdit||busy)return;
    const expected=Object.fromEntries(['parentName','childName','childSurname','phone','relationship'].map(key=>[key,String(row[key]||'')]));
    editing={entryId:row.entryId,expected};
    const fields=editor.elements;
    fields.parentName.value=expected.parentName;
    fields.phone.value='+'+expected.phone;
    fields.childName.value=childIdentity(row).firstName;
    fields.childSurname.value=expected.childSurname;
    const roles=['Родитель','Мама','Папа','Бабушка','Дедушка','Тётя','Дядя','Сестра','Брат','Опекун','Законный представитель','Другой родственник'];
    if(expected.relationship&&!roles.includes(expected.relationship))roles.push(expected.relationship);
    fields.relationship.replaceChildren(...roles.map(role=>{const option=document.createElement('option');option.value=role;option.textContent=role==='Родитель'?'Автоматически':role;return option}));
    fields.relationship.value=expected.relationship||'Родитель';
    editStatus.textContent='';controls.classList.add('hidden');list.classList.add('hidden');editor.classList.remove('hidden');
    fields[focusField]?.focus({preventScroll:true});
  }
  editor.querySelector('.medsi-directory-cancel').onclick=()=>{if(!busy)closeEditor()};
  editor.onsubmit=async event=>{
    event.preventDefault();if(!canEdit||busy||!editing)return;
    const {entryId,expected}=editing,body={expected};
    for(const key of ['parentName','childName','childSurname','phone','relationship'])body[key]=editor.elements[key].value.trim();
    setBusy(true);editStatus.textContent='';
    try{
      const data=await request('/lab/admin/parent-directory/'+encodeURIComponent(entryId)+'/edit',{method:'POST',body});
      records=records.map(row=>row.entryId===entryId?data.row:row);closeEditor();
    }catch(error){editStatus.textContent=error.message}
    finally{setBusy(false)}
  };
  function render(){
    const value=norm(search.value),digits=value.replace(/\D/g,'');
    const phoneQuery=/^[+\d\s()\-]+$/.test(value)&&digits.length>0;
    const groups=groupContacts(records);
    const matched=groups.filter(group=>!value||group.rows.some(row=>
      norm([group.title,row.childName,row.childSurname,parentLabel(row,group.surname),row.phone].join(' ')).includes(value)||
      phoneQuery&&[row.phone,'8'+String(row.phone||'').slice(-10)].some(phone=>String(phone||'').replace(/\D/g,'').includes(digits))));
    count.textContent='Детей: '+groups.length+' · контактов: '+records.length+(value?' · найдено: '+matched.length:'');
    list.replaceChildren();
    if(!matched.length){const empty=document.createElement('p');empty.className='medsi-directory-empty';empty.textContent='Совпадений нет.';list.appendChild(empty);return}
    matched.forEach(group=>{
      const card=document.createElement('article');card.className='medsi-directory-entry';
      const title=document.createElement('strong');title.className='medsi-directory-child';title.textContent=group.title;
      card.append(title);
      group.rows.forEach(row=>{
        const contact=document.createElement('div');contact.className='medsi-directory-contact';
        const info=document.createElement('div');info.className='medsi-directory-info';
        const parent=document.createElement(canEdit?'button':'span');parent.className='medsi-directory-parent';parent.textContent=parentLabel(row,group.surname);
        if(canEdit){parent.type='button';parent.classList.add('medsi-directory-field-button');parent.setAttribute('aria-label','Изменить родство: '+parent.textContent);parent.onclick=()=>openEditor(row,'relationship')}
        const phone=document.createElement(canEdit?'button':'span');phone.className='medsi-directory-phone';phone.textContent='Телефон: +'+row.phone;
        if(canEdit){phone.type='button';phone.classList.add('medsi-directory-field-button');phone.onclick=()=>openEditor(row,'phone')}
        info.append(parent,phone);
        contact.append(info);card.append(contact);
        if(!canEdit)return;
        const actions=document.createElement('div');actions.className='medsi-directory-actions';
        const edit=document.createElement('button');edit.type='button';edit.className='medsi-directory-remove medsi-directory-edit';edit.setAttribute('aria-label','Редактировать контакт');edit.title='Редактировать контакт';
        edit.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15z"/></svg>';
        edit.onclick=()=>openEditor(row);actions.append(edit);
        const remove=document.createElement('button');remove.type='button';remove.className='medsi-directory-remove';
        remove.setAttribute('aria-label','Удалить запись из справочника контактов');
        remove.title='Удалить запись';
        remove.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
        remove.onclick=async()=>{
          if(busy||!window.confirm('Удалить эту запись только из «Справочника контактов»? Активный профиль ребёнка и переписка не изменятся.'))return;
          setBusy(true);feedback.textContent='Удаляем запись…';
          try{
            await request('/lab/admin/parent-directory/'+encodeURIComponent(row.entryId),{method:'DELETE'});
            records=records.filter(x=>x.entryId!==row.entryId);
            feedback.textContent='Запись удалена из справочника контактов.';render();
          }catch(error){feedback.textContent=error.message}
          finally{setBusy(false)}
        };
        actions.append(remove);contact.append(actions);
      });
      list.appendChild(card);
    });
  }
  async function load(){
    feedback.textContent='';count.textContent='Загружаем справочник контактов…';setBusy(true);
    try{
      const data=window.MedsiDoctors?await MedsiDoctors.request('/parent-directory'):await request('/lab/admin/parent-directory');
      records=Array.isArray(data.rows)?data.rows:[];
      render();
    }catch(error){feedback.textContent=error.message;count.textContent='Справочник недоступен'}
    finally{setBusy(false)}
  }
  function parseCsv(text){
    const raw=String(text||'').replace(/^\uFEFF/,'');
    const firstLine=raw.split(/\r?\n/,1)[0]||'';
    const sep=(firstLine.match(/;/g)||[]).length>(firstLine.match(/,/g)||[]).length?';':',';
    const rows=[];let row=[],field='',quoted=false;
    for(let i=0;i<raw.length;i++){
      const ch=raw[i];
      if(ch==='"'){
        if(quoted&&raw[i+1]==='"'){field+='"';i++}
        else quoted=!quoted;
      }else if(ch===sep&&!quoted){row.push(field);field=''}
      else if((ch==='\n'||ch==='\r')&&!quoted){
        if(ch==='\r'&&raw[i+1]==='\n')i++;
        row.push(field);field='';
        if(row.some(v=>v.trim()))rows.push(row);
        row=[];
      }else field+=ch;
    }
    row.push(field);
    if(row.some(v=>v.trim()))rows.push(row);
    const headers=rows.shift()?.map(v=>v.trim().toLocaleUpperCase('ru-RU').replace(/Ё/g,'Е'))||[];
    const expected=['НОМЕР ТЕЛЕФОНА','ИМЯ РОДИТЕЛЯ','ИМЯ РЕБЕНКА','ФАМИЛИЯ РЕБЕНКА'];
    if(!expected.every((value,i)=>headers[i]===value)||headers.length>5||headers.length===5&&headers[4]!=='ФАМИЛИЯ РОДИТЕЛЯ')
      throw new Error('Проверьте названия колонок в файле контактов.');
    if(!rows.length||rows.length>500)throw new Error('Файл должен содержать от 1 до 500 записей.');
    return rows.map((cols,i)=>({
      phone:String(cols[0]||'').trim(),parentName:String(cols[1]||'').trim(),
      childName:String(cols[2]||'').trim(),childSurname:String(cols[3]||'').trim(),
      parentSurname:String(cols[4]||'').trim(),sourceRow:i+2
    }));
  }
  let returnToSettings=false;
  const shut=()=>{if(busy&&!doctor)return;if(editing){closeEditor();return;}if(doctor&&overlay.contains(document.activeElement))document.activeElement.blur();overlay.classList.add('hidden');if(returnToSettings){id('tutorSettingsOpen')?.click();id('medsiParentDirectoryCard')?.focus({preventScroll:true})}else if(doctor)id('medsiParentDirectoryCard')?.focus({preventScroll:true})};
  close.onclick=shut;
  overlay.addEventListener('click',event=>{if(event.target===overlay)shut()});
  overlay.addEventListener('keydown',event=>{if(event.key==='Escape')shut()});
  search.addEventListener('input',render);
  if(importButton)importButton.onclick=()=>fileInput.click();
  if(canImport&&fileInput)fileInput.onchange=async()=>{
    const file=fileInput.files?.[0];fileInput.value='';if(!file)return;
    try{
      if(file.size>500*1024)throw new Error('CSV слишком большой. Максимум 500 КБ.');
      const rows=parseCsv(await file.text());
      if(!window.confirm('Импортировать '+rows.length+' исторических записей в «Справочник контактов»?'))return;
      setBusy(true);feedback.textContent='Импортируем архив…';
      const result=await request('/lab/admin/parent-directory/import',{method:'POST',body:{rows}});
      feedback.textContent='Импортировано: '+result.inserted+'. Уже были в справочнике: '+result.skipped+'.';
      await load();
      feedback.textContent='Импортировано: '+result.inserted+'. Уже были в справочнике: '+result.skipped+'.';
    }catch(error){feedback.textContent=error.message}
    finally{setBusy(false)}
  };
  function openDirectory(){
    if(!window.MedsiDoctors&&!window.MedsiStaffPermissions?.can(window.MedsiStaffRole||'educator','directory'))return;
    returnToSettings=Boolean(id('tutorSettingsDialog')&&!id('tutorSettingsDialog').classList.contains('hidden'));
    id('tutorSettingsClose')?.click();
    overlay.classList.remove('hidden');
    search.value='';records=[];list.replaceChildren();load();if(!doctor)search.focus();else close.focus({preventScroll:true});
  }
  window.MedsiParentDirectory=Object.freeze({open:openDirectory});
  // The settings tile may be created after this script has loaded.
  document.addEventListener('click',event=>{if(event.target.closest('#medsiParentDirectoryCard'))openDirectory()});
})();
