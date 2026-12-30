import test from 'node:test';
import assert from 'node:assert/strict';
import {installSchema} from '../src/schema-cli.mjs';
import {connectPostgresNext} from '../src/connection.mjs';
import {probePostgresNext} from '../src/probe-cli.mjs';
import {createCurrentParentRegistrationService} from '../app/current-parent-registration.mjs';
import {createCurrentReportPublisher} from '../app/current-report-publications.mjs';
import {createCurrentParentReportReader} from '../app/current-parent-report-reader.mjs';
import {createCurrentEducatorDashboardStore} from '../app/current-educator-dashboard.mjs';
import {createCurrentEducatorRosterStore} from '../app/current-educator-roster.mjs';
import {createParentDirectory} from '../app/parent-directory.mjs';
import {createCurrentReportBackfill} from '../app/current-report-backfill.mjs';
import {currentStaffPublications} from '../app/current-child-identity.mjs';
import {planCurrentReport} from '../app/current-report-plan.mjs';
import {purgeCurrentRegisteredChild} from '../app/current-child-deletion.mjs';
import {checkCurrentChildSchema} from '../app/stand-server.mjs';
import {ensureCurrentChildColumns,ensureParentDirectoryArchive,retireHospitalAdmissions,prepareCurrentChildSchema} from '../app/current-child-schema.mjs';

const enabled=process.env.CI==='true'&&process.env.MEDSI_CURRENT_IDENTITY_TEST==='1';
const raw=label=>'Степан '+label+' — Синтетическое наблюдение.';
test('admission-free end-to-end: parent timing, two parents, namesakes, therapy and deletion', {
  skip:enabled?false:'Dedicated disposable PostgreSQL 18 CI database only.'
},async()=>{
  const env={...process.env,PG_SCHEMA_CONFIRM:'CREATE_SCHEMA_IN_EMPTY_DATABASE'};
  await installSchema(env);
  const conn=await connectPostgresNext(env);
  const {sql}=conn;
  // The opt-in runtime can prepare old installations in-place without an
  // external SQL console. Repeating it must be safe and never drop tables.
  await ensureCurrentChildColumns(sql);
  await ensureCurrentChildColumns(sql);
  // Legacy parent rows may have NULL names and timestamps.
  await sql`INSERT INTO parent_profiles (phone10) VALUES (${'9990000099'})`;
  await ensureParentDirectoryArchive(sql);
  await ensureParentDirectoryArchive(sql);
  const [[legacyContact]]=await sql`SELECT parent_name,child_name,created_at
    FROM parent_directory_archive WHERE phone10=${'9990000099'}`;
  assert.equal(legacyContact.parent_name,'');
  assert.equal(legacyContact.child_name,'');
  assert.ok(Number(legacyContact.created_at)>0);
  await sql`DELETE FROM parent_profiles WHERE phone10=${'9990000099'}`;
  const [[legacyTable]]=await sql`SELECT to_regclass(${'public.admissions'}) IS NOT NULL AS retained`;
  assert.equal(legacyTable.retained,true);
  let clock=Date.now()-20000;
  const now=()=>clock;
  const publisher=createCurrentReportPublisher(sql);
  const registration=createCurrentParentRegistrationService({sql,now,
    sessions:{issueParent:async()=>({token:'synthetic_signed_session',expiresAt:clock+30000})}});
  const reader=createCurrentParentReportReader(sql,{now});
  const publish=async(kind,text,id)=>publisher.publish({
    kind,rawText:text,submissionId:id,authorId:'educator_ci_v2_0001',submittedAt:clock
  });
  const signup=async(phone,child,attempt)=>registration.register({
    phone,parentName:'Синтетический родитель',childName:child,attemptId:attempt
  });
  const phoneA='9991000011',phoneB='9991000022',phoneC='9991000033';
  try{
    assert.deepEqual(await checkCurrentChildSchema(sql),{ok:true});
    // A historical source exists two days BEFORE parent registration.
    // Qualified initials allow safe recovery; a second, unrelated surname
    // must never be assigned to the registered child.
    const todayClock=clock;
    clock-=3*86400000;
    const bare=await publish('morning',
      'Степан — Прежнее наблюдение без фамильного подтверждения.',
      'ci_current_historical_bare0001');
    assert.equal(bare.status,'published');
    clock=todayClock-2*86400000;
    const oldDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',
      year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(clock));
    const past=await publish('evening',
      'Степан Си. — Старый синтетический отчёт Сидорова.\n'+
      'Степан Ив. — Чужое наблюдение за Ивановым.',
      'ci_current_historical_0001');
    assert.equal(past.status,'published');
    clock=todayClock;
    // The source is publishable even before ANY parent registered.
    const source='Степан — Синтетический текст утра.';
    const p0=await publish('morning',source,'ci_current_source0001');
    assert.equal(p0.status,'published');
    assert.equal(p0.recipients,0);
    const [noChildren]=await sql`SELECT child_id FROM children`;
    assert.equal(noChildren.length,0);
    const first=await signup('8'+phoneA,'Степан Сидоров','reg_current_first_0001');
    assert.equal(first.ok,true);
    const [[firstProfile]]=await sql`SELECT child_id FROM parent_profiles WHERE phone10=${phoneA}`;
    assert.ok(firstProfile.child_id);
    const [[morningHead]]=await sql`SELECT publication_id FROM report_publication_head
      WHERE kind=${'morning'}`;
    assert.equal(morningHead.publication_id,p0.publicationId,'latest morning source must be current');
    const [[people],[kids],[nameAliases],[liveSources]]=await Promise.all([
      sql`SELECT phone10,child_id FROM parent_profiles`,
      sql`SELECT child_id,registered_first_name,surname FROM children`,
      sql`SELECT base_key,preferred_name,variants_json FROM name_variants`,
      sql`SELECT r.publication_id,r.kind,r.report_date,r.normalized_text,r.submitted_at
        FROM report_publication_head h JOIN raw_reports r ON h.publication_id=r.publication_id`
    ]);
    const sourceDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',
      year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(clock));
    const recent=currentStaffPublications(liveSources,sourceDate);
    assert.equal(recent.some(r=>r.publication_id===p0.publicationId),true,
      'currentStaffPublications must retain latest report date');
    assert.equal(planCurrentReport({kind:'morning',rawText:source,
      profiles:people,children:kids,nameVariants:nameAliases}).recipients.length,1,
      'current source must match single registered child');
    const [[p0Owner]]=await sql`SELECT record_json FROM report_ownership
      WHERE owner_key=${'CURRENT_BLOCK_'+p0.publicationId+'_0'}`;
    assert.equal(JSON.parse(p0Owner.record_json).childId,firstProfile.child_id);
    await createCurrentReportBackfill(sql,{now}).recover({phone10:phoneA});
    const [[preReadCurrent]]=await sql`SELECT publication_id,child_id
      FROM parent_current_reports WHERE phone10=${phoneA} AND kind=${'morning'}`;
    assert.equal(preReadCurrent?.publication_id,p0.publicationId,'backfill must create the current morning row');
    assert.equal(preReadCurrent?.child_id,firstProfile.child_id);
    const firstReport=await reader.current(phoneA);
    assert.equal(firstReport.reports.find(r=>r.kind==='morning').text,
      'Степан: Синтетический текст утра.');
    const firstHistory=await reader.history(phoneA);
    assert.equal(firstHistory.reports.length,2);
    assert.equal(firstHistory.reports.find(r=>r.reportDate===oldDate&&r.kind==='evening')
      ?.text,'Степан: Старый синтетический отчёт Сидорова.');
    assert.equal(firstHistory.reports.some(r=>r.text.includes('Ивановым')),false);
    const [[claimedHistoryOwner]]=await sql`SELECT record_json FROM report_ownership
      WHERE owner_key=${'CURRENT_BLOCK_'+past.publicationId+'_0'}`;
    assert.deepEqual(JSON.parse(claimedHistoryOwner.record_json),
      {childId:firstProfile.child_id,pending:false,blocked:false});
    // Recovering history must not move the current report backward to day -2.
    assert.equal((await reader.current(phoneA)).reports.find(r=>r.kind==='morning').text,
      'Степан: Синтетический текст утра.');
    assert.equal((await reader.history(phoneA)).reports.length,2);

    // Second guardian joins the same current registered child, no new child.
    const second=await signup('8'+phoneB,'Степан Сидоров','reg_current_second_0001');
    assert.equal(second.ok,true);
    const [[secondProfile]]=await sql`SELECT child_id FROM parent_profiles WHERE phone10=${phoneB}`;
    assert.equal(secondProfile.child_id,firstProfile.child_id);
    assert.equal((await reader.current(phoneB)).reports.find(r=>r.kind==='morning').text,
      'Степан: Синтетический текст утра.');
    assert.equal((await reader.history(phoneB)).reports.find(r=>
      r.reportDate===oldDate&&r.kind==='evening')?.text,
      'Степан: Старый синтетический отчёт Сидорова.');
    const [onlyOne]=await sql`SELECT child_id FROM children`;
    assert.equal(onlyOne.length,1);

    // New namesake cannot inherit the first Stepan's bare authored heading.
    const namesake=await signup('8'+phoneC,'Степан Мерцалов','reg_current_namesake_0001');
    assert.equal(namesake.ok,true);
    const [[pending]]=await sql`SELECT child_id FROM parent_profiles WHERE phone10=${phoneC}`;
    assert.equal(pending.child_id,'');
    assert.deepEqual((await reader.current(phoneC)).reports.filter(r=>r.kind==='morning'),[]);

    // Educator explicitly distinguishes both surname prefixes.
    clock+=2000;
    const text='Степан Си. — Синтетический текст Сидорова ,продолжил занятия .\n'+
      'Степан Ме. — Синтетический текст Мерцалова.';
    const p1=await publish('evening',text,'ci_current_source0002');
    assert.equal(p1.status,'published');
    assert.equal(p1.recipients,2); // first child's two guardians
    const firstEvening=(await reader.current(phoneA)).reports.find(r=>r.kind==='evening');
    const thirdEvening=(await reader.current(phoneC)).reports.find(r=>r.kind==='evening');
    assert.match(firstEvening.text,/Сидорова/);
    assert.match(firstEvening.text,/Сидорова, продолжил занятия\./);
    const [[sourceAfterPublication]]=await sql`SELECT raw_text,normalized_text
      FROM raw_reports WHERE publication_id=${p1.publicationId}`;
    assert.equal(sourceAfterPublication.raw_text,text);
    assert.match(sourceAfterPublication.normalized_text,/Сидорова, продолжил занятия\./);
    assert.equal((await reader.history(phoneA)).reports.find(r=>r.kind==='evening')
      ?.text,firstEvening.text);
    assert.doesNotMatch(firstEvening.text,/Мерцалова/);
    assert.match(thirdEvening.text,/Мерцалова/);
    assert.doesNotMatch(thirdEvening.text,/Сидорова/);
    assert.equal((await reader.history(phoneC)).reports.some(r=>r.reportDate===oldDate),false);
    // A formerly unregistered bare heading from three days ago is still
    // unclaimed: a matching first name today cannot prove historical owner.
    assert.equal(firstHistory.reports.some(r=>r.text.includes('без фамильного')),false);
    const [[thirdProfile]]=await sql`SELECT child_id FROM parent_profiles WHERE phone10=${phoneC}`;
    assert.ok(thirdProfile.child_id&&thirdProfile.child_id!==firstProfile.child_id);

    // An educator clarifies one bare namesake before publication. Revisions
    // must never silently send it to the other registered child.
    clock+=2000;
    const unclear='Степан — Наблюдение при совпадении имён.';
    const review=await publisher.preview({kind:'evening',rawText:unclear});
    assert.equal(review.conflicts.length,1);
    assert.equal(review.conflicts[0].candidates.length,2);
    await assert.rejects(()=>publisher.publish({
      kind:'evening',rawText:unclear,submissionId:'ci_current_invalid_choice_001',
      authorId:'educator_ci_v2_0001',submittedAt:clock,
      clarification:{token:review.token,choices:[
        {index:0,choice:'child',childId:'child_fake_user'}
      ]}
    }),/Invalid child/);
    const chosen=await publisher.publish({
      kind:'evening',rawText:unclear,submissionId:'ci_current_clarified_0001',
      authorId:'educator_ci_v2_0001',submittedAt:clock,
      clarification:{token:review.token,choices:[
        {index:0,choice:'child',childId:firstProfile.child_id}
      ]}
    });
    assert.equal(chosen.recipients,2);
    assert.match((await reader.current(phoneA)).reports.find(x=>x.kind==='evening').text,
      /Наблюдение при совпадении/);
    assert.equal((await reader.current(phoneC)).reports.some(x=>x.kind==='evening'&&
      x.text.includes('Наблюдение при совпадении')),false);
    // The educator can change the heading and/or remove an existing block.
    // The previously distributed current/history rows are withdrawn as part
    // of the same revision transaction; the authored original survives.
    clock+=2000;
    const [[latestEveningHead]]=await sql`SELECT publication_id FROM report_publication_head WHERE kind=${'evening'}`;
    assert.equal(latestEveningHead?.publication_id,chosen.publicationId,
      'the correction must target the unchanged latest report publication');
    const corrected='Степан Ме. — Синтетический текст Мерцалова после уточнения.';
    const edit=await publisher.publish({
      kind:'evening',rawText:corrected,submissionId:'ci_current_source_edit_0001',
      authorId:'educator_ci_v2_0001',submittedAt:clock,correctionOf:chosen.publicationId
    });
    assert.equal(edit.status,'published');
    assert.equal(edit.recipients,1);
    assert.equal((await reader.current(phoneA)).reports.some(x=>x.kind==='evening'),false);
    assert.equal((await reader.history(phoneA)).reports.some(x=>x.kind==='evening'&&
      x.text.includes('совпадении')),false);
    assert.match((await reader.current(phoneC)).reports.find(x=>x.kind==='evening').text,
      /Мерцалова после уточнения/);
    const [[keptOriginal]]=await sql`SELECT raw_text FROM raw_reports
      WHERE publication_id=${chosen.publicationId}`;
    assert.equal(keptOriginal.raw_text,unclear);
    clock+=2000;
    await assert.rejects(()=>publisher.publish({
      kind:'evening',rawText:corrected,submissionId:'ci_current_stale_edit_0001',
      authorId:'educator_ci_v2_0001',submittedAt:clock,correctionOf:chosen.publicationId
    }),/Report source changed/);

    // Synthetic legacy fixture: the old parser delivered an emoji-prefixed
    // unregistered child's block inside the preceding child's report.
    // A normal source correction must replace current/history atomically,
    // preserve the authored old revision and never enqueue correction pushes.
    const legacyAlert='Степан Ме. — ❗️ Первый синтетический блок!\n❗ Арсен: Второй синтетический блок.';
    await sql`UPDATE raw_reports SET raw_text=${legacyAlert},normalized_text=${legacyAlert}
      WHERE publication_id=${edit.publicationId}`;
    const legacyDelivery='Степан: ❗️ Первый синтетический блок!\n❗ Арсен: Второй синтетический блок.';
    await sql`UPDATE parent_current_reports SET text=${legacyDelivery}
      WHERE publication_id=${edit.publicationId}`;
    await sql`UPDATE parent_report_history SET text=${legacyDelivery}
      WHERE publication_id=${edit.publicationId}`;
    const [[pushBeforeAlert]]=await sql`SELECT count(*)::int AS n FROM push_outbox`;
    clock+=2000;
    const alertEdit=await publisher.publish({kind:'evening',rawText:legacyAlert,
      submissionId:'ci_alert_header_correction_0001',authorId:'educator_ci_v2_0001',
      submittedAt:clock,correctionOf:edit.publicationId});
    assert.equal(alertEdit.notificationsQueued,0);
    assert.equal((await reader.current(phoneC)).reports.find(r=>r.kind==='evening').text,
      'Степан: Первый синтетический блок!');
    assert.equal((await reader.history(phoneC)).reports.find(r=>r.kind==='evening').text,
      'Степан: Первый синтетический блок!');
    const [[pushAfterAlert]]=await sql`SELECT count(*)::int AS n FROM push_outbox`;
    assert.equal(pushAfterAlert.n,pushBeforeAlert.n);
    const [[oldAlertSource]]=await sql`SELECT raw_text FROM raw_reports WHERE publication_id=${edit.publicationId}`;
    assert.equal(oldAlertSource.raw_text,legacyAlert);
    const [alertOwners]=await sql`SELECT owner_key,record_json FROM report_ownership
      WHERE owner_key LIKE ${'CURRENT_BLOCK_'+alertEdit.publicationId+'_%'}`;
    assert.equal(alertOwners.length,2);
    assert.equal(JSON.parse(alertOwners.find(r=>r.owner_key.endsWith('_1')).record_json).pending,true);

    // Latest shared group therapy remains available independently of child link.
    clock+=2000;
    const therapy='Групповая терапия: синтетическое занятие.\n\nВыводы.';
    await publish('psychology',therapy,'ci_current_therapy0001');
    assert.equal((await reader.current(phoneC)).reports.find(r=>r.kind==='psychology').text,therapy);

    // Existing staff corrections are backfilled once; later changes are atomic
    // with roster edits and survive ordinary discharge.
    await sql`UPDATE parent_profiles SET relationship=${'Бабушка'} WHERE phone10=${phoneA}`;
    await sql`DELETE FROM migration_state WHERE stream_id=${'parent_directory_relationship_seed_v1'}`;
    await ensureParentDirectoryArchive(sql);
    const directory=createParentDirectory({sql,now});
    const lookup=async phone=>(await directory.list()).rows.find(row=>row.phone==='7'+phone);
    assert.equal((await lookup(phoneA)).relationship,'Бабушка');
    const beforeEdit=await lookup(phoneA);
    const edited=await directory.editContact(beforeEdit.entryId,{...beforeEdit,expected:beforeEdit,parentName:'Синтетический взрослый',phone:'89991000044',relationship:'Дедушка'});
    assert.equal(edited.updated,true);assert.equal(edited.row.phone,'79991000044');
    const [[activeBefore]]=await sql`SELECT phone10,relationship,parent_name FROM parent_profiles WHERE phone10=${phoneA}`;
    assert.equal(activeBefore.relationship,'Дедушка');assert.equal(activeBefore.phone10,phoneA);
    assert.equal(activeBefore.parent_name,'Синтетический родитель');
    assert.equal((await directory.editContact(beforeEdit.entryId,{...beforeEdit,expected:beforeEdit,relationship:'Мама'})).updated,false);
    const collision=await directory.editContact(edited.row.entryId,{...edited.row,expected:edited.row,phone:'7'+phoneB});
    assert.equal(collision.duplicate,true);
    await createCurrentEducatorRosterStore(sql,{now}).update({kind:'parent',phone10:phoneA,childId:firstProfile.child_id,
      parentName:'Синтетический родитель',relationship:'Опекун',expectedParentName:'Синтетический родитель',expectedRelationship:'Дедушка'});
    assert.equal((await lookup('9991000044')).relationship,'Опекун');
    await ensureParentDirectoryArchive(sql);
    assert.equal((await lookup('9991000044')).relationship,'Опекун');
    // A room is owned only by the active child row, not any clinical document.
    const roomStore=createCurrentEducatorRosterStore(sql,{now});
    const room=async()=>((await roomStore.list({includeWard:true})).children.find(c=>c.childId===firstProfile.child_id))?.roomNumber;
    assert.equal(await room(),null);
    await roomStore.update({kind:'room',childId:firstProfile.child_id,roomNumber:'501',expectedRoomNumber:null});
    assert.equal(await room(),'501');
    assert.equal(Object.hasOwn((await roomStore.list()).children.find(c=>c.childId===firstProfile.child_id),'roomNumber'),false);
    await assert.rejects(()=>roomStore.update({kind:'room',childId:firstProfile.child_id,roomNumber:'510',expectedRoomNumber:null}),/Roster changed/);
    await roomStore.update({kind:'room',childId:firstProfile.child_id,roomNumber:'510',expectedRoomNumber:'501'});
    assert.equal(await room(),'510');
    // Deletion is triggered by removing registered parent profiles only.
    await sql`DELETE FROM parent_profiles WHERE phone10=${phoneA}`;
    assert.equal(await sql.begin({isolation:'serializableReadWrite'},tx=>
      purgeCurrentRegisteredChild(tx,firstProfile.child_id,clock)),false);
    await sql`DELETE FROM parent_profiles WHERE phone10=${phoneB}`;
    assert.equal((await lookup('9991000044')).relationship,'Опекун');
    const [archiveA]=await sql`SELECT entry_id FROM parent_directory_archive
      WHERE phone10=${'9991000044'} AND source=${'registration'}`;
    assert.equal(archiveA.length,1,
      'a removed active profile must leave its historical registration intact');
    assert.equal(await sql.begin({isolation:'serializableReadWrite'},tx=>
      purgeCurrentRegisteredChild(tx,firstProfile.child_id,clock)),true);
    const [survivors]=await sql`SELECT child_id FROM children`;
    assert.deepEqual(survivors.map(x=>x.child_id),[thirdProfile.child_id]);
    const [[unaltered]]=await sql`SELECT raw_text FROM raw_reports
      WHERE publication_id=${p1.publicationId}`;
    assert.equal(unaltered.raw_text,text);

    // Rehearse migrating a legacy-linked report: its original owner must
    // survive both the identity backfill and physical schema contraction.
    const legacyStay='synthetic_legacy_stay_C';
    await sql.upsert`INSERT INTO admissions
      (admission_id,child_id,status,admitted_at)
      VALUES (${legacyStay},${thirdProfile.child_id},${'active'},${BigInt(clock)})`;
    await sql`UPDATE parent_profiles SET admission_id=${legacyStay}
      WHERE phone10=${phoneC}`;
    await sql`UPDATE parent_current_reports
      SET child_id=${''},admission_id=${legacyStay}
      WHERE phone10=${phoneC} AND kind=${'evening'}`;
    await sql`UPDATE parent_report_history
      SET child_id=${''},admission_id=${legacyStay}
      WHERE phone10=${phoneC} AND kind=${'evening'}`;
    assert.equal((await prepareCurrentChildSchema(sql)).retired,true);
    assert.equal((await retireHospitalAdmissions(sql)).retired,false);
    assert.equal((await prepareCurrentChildSchema(sql)).deferred,undefined);
    const [[dropped]]=await sql`SELECT to_regclass(${'public.admissions'}) IS NULL AS removed`;
    assert.equal(dropped.removed,true);
    assert.equal((await reader.current(phoneC)).reports.find(r=>r.kind==='psychology').text,therapy);
    assert.equal((await reader.current(phoneC)).reports.find(r=>r.kind==='evening').text,
      'Степан: Первый синтетический блок!');
    assert.equal((await reader.history(phoneC)).reports.some(r=>r.kind==='evening'),true);
    const [[staffSource]]=await sql`SELECT raw_text FROM raw_reports WHERE publication_id=${p1.publicationId}`;
    assert.equal(staffSource.raw_text,text);
    const [[parentStillRegistered]]=await sql`SELECT child_id FROM parent_profiles WHERE phone10=${phoneC}`;
    assert.equal(parentStillRegistered.child_id,thirdProfile.child_id);
    // Old active parents are seeded exactly once, preserving later independent
    // removal from the archive even while the parent remains registered.
    const [[uniqueIndex]]=await sql`SELECT indexdef FROM pg_indexes
      WHERE indexname=${'parent_directory_phone_idx'}`;
    assert.match(uniqueIndex.indexdef,/CREATE UNIQUE INDEX/i);
    await sql`DELETE FROM parent_directory_archive WHERE phone10=${phoneC}`;
    await sql`DELETE FROM migration_state
      WHERE stream_id=${'parent_directory_active_seed_v1'}`;
    await ensureParentDirectoryArchive(sql);
    const [seedMarkers]=await sql`SELECT stream_id FROM migration_state
      WHERE stream_id=${'parent_directory_active_seed_v1'}`;
    assert.equal(seedMarkers.length,1,'one-time backfill marker must be durable');
    const [backfilled]=await sql`SELECT phone10,source,child_name,child_surname
      FROM parent_directory_archive WHERE phone10=${phoneC}`;
    assert.equal(backfilled.length,1);
    assert.equal(backfilled[0].source,'current_profile');
    await ensureParentDirectoryArchive(sql);
    const [afterSecondSeed]=await sql`SELECT entry_id FROM parent_directory_archive
      WHERE phone10=${phoneC}`;
    assert.equal(afterSecondSeed.length,1);
    await sql`DELETE FROM parent_directory_archive WHERE phone10=${phoneC}`;
    const [afterArchiveDelete]=await sql`SELECT entry_id FROM parent_directory_archive
      WHERE phone10=${phoneC}`;
    assert.equal(afterArchiveDelete.length,0,'manual archive deletion must take effect');
    await ensureParentDirectoryArchive(sql);
    const [afterAppRestart]=await sql`SELECT entry_id FROM parent_directory_archive
      WHERE phone10=${phoneC}`;
    assert.equal(afterAppRestart.length,0,
      'explicit archive deletion must not be undone by app restart');

    // Rehearse migration from the previous non-unique phone index with
    // duplicate archive rows. Prefer richer legacy data, then lock uniqueness.
    await sql`DROP INDEX parent_directory_phone_idx`;
    await sql`CREATE INDEX parent_directory_phone_idx
      ON parent_directory_archive (phone10)`;
    const legacyPhone='9999991111';
    await sql`INSERT INTO parent_directory_archive
      (entry_id,phone10,parent_name,child_name,child_surname,source,registered_at,created_at)
      VALUES (${'ci_dup_registration'},${legacyPhone},${'Синтетический взрослый'},
        ${'Маша'},${''},${'registration'},${1n},${1n})`;
    await sql`INSERT INTO parent_directory_archive
      (entry_id,phone10,parent_name,child_name,child_surname,source,registered_at,created_at)
      VALUES (${'ci_dup_legacy'},${legacyPhone},${'Синтетический взрослый'},
        ${'Маша'},${'Синтетическая'},${'legacy_import'},${2n},${2n})`;
    await ensureParentDirectoryArchive(sql);
    const [deduped]=await sql`SELECT entry_id,child_surname FROM parent_directory_archive
      WHERE phone10=${legacyPhone}`;
    assert.deepEqual(deduped.map(x=>x.entry_id),['ci_dup_legacy']);
    assert.equal(deduped[0].child_surname,'Синтетическая');
    const [[restoredIndex]]=await sql`SELECT indexdef FROM pg_indexes
      WHERE indexname=${'parent_directory_phone_idx'}`;
    assert.match(restoredIndex.indexdef,/CREATE UNIQUE INDEX/i);
    // A parent can register the NEXT Moscow day, when the last published
    // morning and evening heads are yesterday. A source-only child stays
    // unclaimed until the qualified first name/surname-prefix registration.
    // All identities and reports here are synthetic disposable CI data.
    clock+=2000;
    const overnightMorning=await publish('morning',
      'Степан Ме. — Синтетический блок существующего ребёнка.\n'+
      'Мирон Фо. — Синтетический утренний отчёт нового ребёнка.',
      'ci_overnight_morning_0001');
    assert.equal(overnightMorning.status,'published');
    clock+=2000;
    const overnightEvening=await publish('evening',
      'Степан Ме. — Синтетическое вечернее наблюдение.\n'+
      'Мирон Фо. — Синтетический вечерний отчёт нового ребёнка.',
      'ci_overnight_evening_0001');
    assert.equal(overnightEvening.status,'published');
    const [[unclaimedMorning]]=await sql`SELECT record_json FROM report_ownership
      WHERE owner_key=${'CURRENT_BLOCK_'+overnightMorning.publicationId+'_1'}`;
    assert.equal(JSON.parse(unclaimedMorning.record_json).pending,true);
    // Pending historical blocks can be recovered from the earliest
    // preserved publication by walking a uniquely surname-qualified chain.
    // No old recipient is guessed from a bare first name.
    const veryEarlySources=[];
    for(const daysAgo of [53,40,27,14]){
      const at=clock-daysAgo*86400000;
      const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',
        year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
      const sourceId='ci_miron_historical_'+daysAgo;
      const original='Мирон Фо. — Синтетический отчёт за '+daysAgo+' дней до регистрации.';
      await sql.upsert`INSERT INTO raw_reports
        (publication_id,kind,report_date,raw_text,normalized_text,author_id,submitted_at,revision)
        VALUES (${sourceId},${'morning'},${date},${original},${original},
          ${'educator_ci_v2_0001'},${BigInt(at)},${1n})`;
      await sql.upsert`INSERT INTO report_ownership
        (owner_key,record_json,updated_at)
        VALUES (${'CURRENT_BLOCK_'+sourceId+'_0'},
          ${JSON.stringify({childId:'',pending:true,blocked:false})},${BigInt(at)})`;
      veryEarlySources.push({date,daysAgo,sourceId});
    }
    const [[pushBeforeLateRegistration]]=await sql`SELECT count(*)::int AS n FROM push_outbox`;
    // The registration happens 24 hours later. It must not require the
    // educator to republish yesterday's reports.
    clock+=86400000;
    const latePhone='9991000044';
    const late=await signup('8'+latePhone,'Мирон Фомин','reg_current_overnight_0001');
    assert.equal(late.ok,true);
    const [[lateProfile]]=await sql`SELECT child_id FROM parent_profiles WHERE phone10=${latePhone}`;
    assert.ok(lateProfile?.child_id);
    const lateCurrent=await reader.current(latePhone);
    assert.equal(lateCurrent.unlinked,false);
    assert.deepEqual(lateCurrent.reports.filter(r=>['morning','evening'].includes(r.kind))
      .map(r=>r.kind).sort(),['evening','morning']);
    assert.match(lateCurrent.reports.find(r=>r.kind==='morning').text,
      /Синтетический утренний отчёт нового ребёнка/);
    assert.match(lateCurrent.reports.find(r=>r.kind==='evening').text,
      /Синтетический вечерний отчёт нового ребёнка/);
    const educatorDashboard=await createCurrentEducatorDashboardStore(sql).readForEducator();
    const lateCard=educatorDashboard.children.find(c=>c.childId===lateProfile.child_id);
    assert.ok(lateCard);
    assert.match(lateCard.parentViews[0].reports.morning,/Синтетический утренний отчёт/);
    assert.match(lateCard.parentViews[0].reports.evening,/Синтетический вечерний отчёт/);
    const recoveredHistory=await reader.history(latePhone);
    for(const {date,daysAgo} of veryEarlySources){
      const found=recoveredHistory.reports.find(r=>r.reportDate===date&&r.kind==='morning');
      assert.ok(found,'Report must be safely restored even '+daysAgo+' days before signup');
      assert.match(found.text,new RegExp('за '+daysAgo+' дней до регистрации'));
    }
    assert.equal(recoveredHistory.reports.some(r=>r.text.includes('Чужое наблюдение')),false);
    // Re-running the repair is idempotent and does not republish content.
    assert.equal((await createCurrentReportBackfill(sql,{now}).recoverHistory({phone10:latePhone})).backfilled,0);
    const [[pushAfterLateRegistration]]=await sql`SELECT count(*)::int AS n FROM push_outbox`;
    assert.equal(pushAfterLateRegistration.n,pushBeforeLateRegistration.n,
      'backfill never queues historic report push notifications');
    assert.equal((await probePostgresNext(env)).schemaReady,true);
    assert.deepEqual(await checkCurrentChildSchema(sql),{ok:true});
  }finally{await conn.driver.close()}
});
