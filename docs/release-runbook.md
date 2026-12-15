# Медси Бот 2.0 — релизы, GitHub и архивы

Дата обновления: 2026-11-05.

## Production
- GitHub: `medsi-bot-main` — default branch и код Timeweb App Platform 2.0.
- Backend: Node.js / PostgreSQL 18 / существующий Timeweb S3. Домен `медси-бот.рф` и `www.медси-бот.рф` направлены на App 2.0 по последнему отчёту миграции. Прямые проверки и публикации должны подтверждаться оператором.
- Изменения `medsi-bot-main` могут автоматически развертываться в Timeweb App Platform 2.0. Не коммитить в неё заведомо неработающую сборку; запускать `npm run verify`, `npm run verify:postgres-next` и проверки доступа.
- GitHub workflow `verify.yml` проверяет исходники на PR и изменениях default branch; `verify-postgres-next.yml` использует одноразовую PostgreSQL 18 и синтетические данные.

## Legacy integrations — не публиковать
Старые GitHub Actions для выката Apps Script и Cloudflare Workers / D1 убраны из default branch, но могут оставаться в исторической `timeweb-next`: **не пушить эту ветку для релиза**, пока не установлено, что нельзя вызвать повторный запуск старых систем.

Сами Google Sheets, Apps Script, Cloudflare D1, KV и Workers **не удалены** и могут быть нужны для сверки пропущенных после 2026-11-05 ~17:43/17:50 MSK изменений и для отката. Перед выключением нужна реальная сверка и процедура сохранения дельты.

## Исторические исходники
Старые UI, код Apps Script и Workers, D1 миграции и прежние процессы сохраняются в Git history, исторических ветках `archive/timeweb-next-2026-11-05`, `archive/timeweb-production-2026-11-05`, а также пока в активном дереве для старых тестов. Папка `archive/` убрана из default branch, но доступна в истории — не использовать её для runtime.

Шесть необходимых модулей распределения отчётов побайтово сохранены в `services/postgres-next/legacy-report-source/`, загружаются локально `report-engine.mjs`. Вызовы Google Apps Script для выполнения отчётного движка не используются.

Работы по окончательному удалению `apps-script/medsi-bot/`, `services/cloudflare/`, старых тестов и устаревших веток завершать после замены регрессионных проверок и сверки данных. См. `docs/POST_CUTOVER_CLEANUP.md`.

## Секреты
Хранить только в менеджерах секретов Timeweb / других одобренных сервисов. Не переносить реальные отчёты, сообщения, фотографии или секреты в Git, Issues, Actions, логи или чат. Архивные ветки не являются защищённым секретным хранилищем.


## Deployment health and transient database startup (2026-12-15)
- Keep Timeweb's healthcheck path `/health`: it returns 200 only once protected services are initialized, and does not query external systems after readiness. `/__health` is a separate live PostgreSQL diagnostic and `/__group-therapy-health` is an optional integration diagnostic; do not use either as the platform liveness probe.
- Startup logs record `MEDSI_NEXT_STARTUP_STAGE` with a fixed stage code and elapsed milliseconds, followed by `MEDSI_NEXT_STAND_READY` on successful startup. Known transient PostgreSQL connection/lock/transaction errors during required startup preparation retry with capped exponential backoff on the same HTTP listener; permanent configuration or schema failures stay unready. No change to database schema, credentials, or protected route access.
- If deployment stops before `MEDSI_NEXT_STAND_ENTRY_STARTED` or port binding, inspect Timeweb build/install/container logs. If it stops after `MEDSI_NEXT_STAND_READY`, inspect platform healthcheck routing, container termination and resource limits. Preserve previous production deployment until a new version is verified.
