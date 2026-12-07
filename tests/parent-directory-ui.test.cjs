const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=filepath=>fs.readFileSync(path.join(__dirname,'..',filepath),'utf8');

test('educator home tile opens private archive with search and independent deletion',()=>{
  const html=read('tutors.html');
  const settings=read('tutors/next-settings.js');
  const screen=read('tutors/parent-directory.js');
  const styles=read('tutors/parent-directory.css');
  assert.match(html,/\/tutors\/parent-directory\.js\?v=20261202-directory-edit-1/);
  assert.match(html,/\/tutors\/parent-directory\.css\?v=20261202-directory-edit-1/);
  assert.match(html,/next-settings\.js\?v=20261207-report-clipboard-boundaries-1/);
  assert.equal((settings.match(/class="medsi-setting-tile/g)||[]).length,6);
  assert.match(settings,/id="medsiParentDirectoryCard" class="medsi-setting-tile/);
  assert.doesNotMatch(html,/id="medsiParentDirectoryCard"/);
  assert.match(settings,/Справочник контактов/);
  assert.doesNotMatch(settings,/id="medsiQrCard"|id="medsiPushTestCard"/);
  assert.match(screen,/medsiDirectorySearch/);
  assert.match(screen,/parent-directory\/\+'\+encodeURIComponent\(row\.entryId\)/);
  assert.match(screen,/method:'DELETE'/);
  assert.match(screen,/if\(!window\.confirm\('Удалить эту запись только/);
  assert.match(screen,/id="medsiDirectoryImport"/);
  assert.match(screen,/Требуется вход|Сначала войдите/);
  assert.match(screen,/sourceRow:i\+2/);
  assert.doesNotMatch(screen,/localStorage|sessionStorage/);
  assert.match(styles,/\.medsi-directory-overlay/);
  assert.match(styles,/@media\(max-width:560px\)/);
});

test('directory contact cards contain no dates, sources, or delete text buttons',()=>{
  const screen=read('tutors/parent-directory.js');
  const css=read('tutors/parent-directory.css');
  const backend=read('services/postgres-next/app/parent-directory.mjs');
  const registration=read('services/postgres-next/app/current-parent-registration.mjs');
  const schema=read('services/postgres-next/app/current-child-schema.mjs');
  assert.match(screen,/info\.append\(parent,phone\)/);assert.match(screen,/card\.append\(title\)/);
  assert.doesNotMatch(screen,/registeredAt|toLocaleDateString|medsi-directory-source|origin\.textContent/);
  assert.doesNotMatch(screen,/remove\.textContent='Удалить'/);
  assert.match(screen,/remove\.innerHTML='<svg/);
  assert.match(screen,/remove\.setAttribute\('aria-label','Удалить запись из справочника контактов'\)/);
  assert.match(screen,/window\.confirm\('Удалить эту запись только/);
  assert.match(css,/\.medsi-directory-remove\{[^}]*width:36px/);
  assert.doesNotMatch(css,/\.medsi-directory-source\{/);
  assert.doesNotMatch(backend,/registeredAt:row\.registered_at|source:row\.source/);
  assert.match(registration,/\$\{''\},\$\{'registration'\},\$\{null\},\$\{at\}/);
  assert.match(schema,/\$\{'current_profile'\}, \$\{null\},/);
});

test('CSV controls are restricted to actual administrator, not educator or preview',()=>{
 const js=read('tutors/parent-directory.js');assert.match(js,/const canImport=!window\.MedsiStaffPreview&&window\.MedsiStaffRole==='administrator'&&!doctor/);assert.match(js,/\$\{canImport\?`<button type="button" id="medsiDirectoryImport"/);assert.match(js,/if\(canImport&&fileInput\)/);
});

test('contact directory does not display persistent technical help',()=>{
 const js=read('tutors/parent-directory.js');assert.doesNotMatch(js,/medsi-directory-help|В справочнике сохраняются новые регистрации|Совпадающие номера автоматически объединяются/);assert.match(js,/Контакты родителей детей, лежавших в клинике/);assert.match(js,/canImport\?/);
});

test('directory groups complete child names, preserves every contact and avoids guessing missing surnames',()=>{
 const js=read('tutors/parent-directory.js');const start=js.indexOf('  const words='),end=js.indexOf('  function closeEditor(){');
 const api=new Function('norm',js.slice(start,end)+';return {childIdentity,groupContacts,parentLabel};')(v=>String(v||'').toLowerCase().replace(/ё/g,'е').trim());
 const records=[{entryId:'a',childName:'Лиза',childSurname:'Примерова',parentName:'Анна',relationship:'Мама',phone:'79000000001'},{entryId:'b',childName:'Лиза Примерова',childSurname:'Примерова',parentName:'Павел Образцов',relationship:'Дедушка',phone:'79000000002'},{entryId:'c',childName:'Лиза',childSurname:'',parentName:'Анна'},{entryId:'d',childName:'Лиза',childSurname:'',parentName:'Павел'},{entryId:'e',childName:'Лиза П.',childSurname:'Примерова',parentName:'Ирина'},{entryId:'f',childName:'Лиза',childSurname:'Другая',parentName:'Анна'}];
 const groups=api.groupContacts(records);assert.deepEqual(groups.map(g=>g.rows.map(r=>r.entryId)),[['a','b','e'],['c'],['d'],['f']]);assert.equal(groups[0].title,'Лиза Примерова');assert.equal(api.childIdentity(records[1]).firstName,'Лиза');assert.equal(api.parentLabel(records[0],groups[0].surname),'Мама Анна Примерова');assert.equal(api.parentLabel(records[1],groups[0].surname),'Дедушка Павел Образцов');
 assert.doesNotMatch(js,/medsi-directory-family-hint|Фамилия ребёнка: /);assert.match(js,/const canEdit=!doctor&&!window\.MedsiStaffPreview/);assert.match(read('parents/full-web.js'),/if\(!pLast\)\{err.textContent='Введите фамилию родителя.'/);
});

test('contact name and phone open an editor; deletion is preserved and preview cannot edit',()=>{
 const js=read('tutors/parent-directory.js');assert.match(js,/parent.onclick=\(\)=>openEditor\(row,'relationship'\)/);assert.match(js,/phone.onclick=\(\)=>openEditor\(row,'phone'\)/);assert.match(js,/name="relationship"/);assert.match(js,/name="childSurname"/);assert.match(js,/encodeURIComponent\(entryId\)\+'\/edit'/);assert.match(js,/remove.onclick=async/);
});
