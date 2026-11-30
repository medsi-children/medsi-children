# Unified staff panels

The educator entry point remains /tutors. With explicitly configured role credentials, /doctors and /psychology serve the same staff shell. The server verifies the role on every protected request. Browser storage is separate per role.

## Timeweb environment

Keep existing educator credentials and all database, S3 and Disk settings unchanged. Set:

- DOCTORS_LOGIN and DOCTORS_PASSWORD
- PSYCHOLOGY_LOGIN and PSYCHOLOGY_PASSWORD

The two specialist credential pairs must be distinct from one another and from current and legacy educator credentials. Use strong, unique passwords. Never commit or send real credentials in chat. Existing legacy entry points stay available if the corresponding new role is not configured. Do not use the legacy credential fallback as an access boundary.

The specialist worker token is valid for up to 30 days, tied to the role and current credentials, and rejected if the credentials are changed. Educator and parent session formats are unchanged.

## Permissions

All staff can view the shared patient list, directory, reports and chats and edit manual calendar events. Only doctors and psychologists can edit clinical discharge dates. Only educators can manage parent profiles, identity variants, daily reports, and broadcasts. Psychologists can submit and correct psychology reports. Doctors have read-only report access. A staff member can edit or delete messages from their own role; educators retain their previous moderation rights for parent messages.

Doctor and psychologist chat messages have distinct labels and colors on both staff and parent screens. Their notification previews omit clinical message text. The existing educator notification subscription flow remains intact; separate specialist device push subscriptions are not part of this rollout.

## Deployment smoke test

Use authorized staff accounts to verify each login, each permission boundary, patient and calendar loading, and role-colored chat. Use synthetic records in a safe test environment for write tests. Verify mobile Safari scrolling, card dimensions and mascot behavior. No schema migration is required for the role marker; the existing chat side and historical message keys are preserved.

Calendar import from Yandex Disk is intentionally not active until an agreed source file format and authorized path are available.

## Administrator

Set ADMINISTRATOR_LOGIN and ADMINISTRATOR_PASSWORD (at least 12 characters and distinct from every other staff password). The shared /administrator route uses its own role-bound token, expires after 24 hours, and validates saved sessions before opening. All existing staff report, roster, directory, discharge, calendar and chat-management actions are available; parent-authored text cannot be rewritten and parent read state stays private. Administrator messages retain the authenticated role internally but use the educator label in both chats. Separate device push subscriptions are not implemented. Existing deletion safeguards and medical record protections are unchanged.

The /team panel and old staff routes no longer require DOCTORS_ENABLED. The flag is ignored. Configure profiles in the administrator panel and retain the environment-backed reserve administrator.

## Shared permission matrix

`tutors/staff-permissions.js` is loaded by both the browser and the PostgreSQL API. Educator and administrator can use chats, daily reports, archive and directory management; only administrators can manage staff profiles. Doctors and directors share the same role: calendar, patient list, discharge changes, phones, therapy submission, read-only report archive and parent directory. Psychologists have calendar, patients, discharge changes, phones and therapy submission. No specialist chat access, including direct thread requests and protected media. Existing feature code remains; change the relevant capability to enable it again. Existing authenticated sessions are not revoked. Legacy shared logins still remain shared until explicitly revoked. Notification settings remain available; newly registered role-bound specialist subscriptions do not receive chat notifications. Previously registered unclassified subscriptions cannot be assigned to a role reliably.

## Staff report snapshots

Doctor and director therapy card is read-only. Administrator uses the same formatted latest therapy report and calendar history, with separate send/edit actions. Educators and psychologists retain their submission forms. Group therapy is omitted from the doctor/administrator raw report archive UI. All archive-enabled roles can read the stored morning/evening history for the selected existing child and linked parent profile. The server verifies both IDs and never matches by child name. Group history selects the latest stored source revision for each date and falls back to existing shared legacy snapshots only when no source is retained. No parent read markers, session state, or historical data are modified by viewing.

## Administrator panel preview

The eye is present only for the administrator. Four choices open the actual educator, doctor, psychologist or director panel on the same entry route with `staffPreview=1`. The selected role is verified on the server using a separate administrator-bound preview grant (30 minutes maximum, invalidated with administrator credential revocation). No ordinary staff account login or password is required. Preview grants are rejected by normal session, push, media and mutation handlers; only an explicit allowlist of role-checked read endpoints accepts them. The real panel's forms and navigation remain available to inspect, but writes and automatic read receipts are blocked. Settings such as notifications and real phone calls are disabled during preview. The normal administrator token is preserved, and the return button restores the regular panel. Palette selections in preview do not persist. Protected chat attachments that require a normal media grant may not load; live message text is read-only. No staff account or ordinary interface receives an administrator eye.
