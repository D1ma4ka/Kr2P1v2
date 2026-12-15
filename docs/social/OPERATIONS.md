# P6 social API and local acceptance

All endpoints require the existing bearer session. 120 requests/user/minute,
body limits and standard JSON errors remain enforced. No public server is needed.
Run the P5 local PostgreSQL/SMTP stack, then apply all migrations including 008.
Use existing `.env` privately; never copy it into reports or Git.

```sh
cd backend
npm ci --ignore-scripts --no-fund --no-audit
npm run build
node --env-file=../.env dist/src/db/migrate.js
node --env-file=../.env --test dist/test/social.test.js
```

The test creates an isolated PostgreSQL database, upgrades P5 rows, registers two
accounts over HTTP, reads real SMTP messages from local Mailpit, verifies email,
logs in and exercises actual social API. Only test catalog fixtures are synthetic;
account/social operations use the actual application. Temporary DB/media are removed
at test end. No external recipients, fake HTTP responses or production fixtures.

| Route | Semantics |
|---|---|
| GET /v1/users?q=... | Search visible profiles by handle or display name, >=2 characters. Omit q for recommendations |
| GET /v1/users/:id | Existing P3 field-level profile privacy |
| GET /v1/users/:id/relationship | Own friendship and pending request IDs |
| GET /v1/friends | Own mutual friends, bounded pages |
| GET /v1/friend-requests | Own incoming/outgoing pending requests |
| PUT /v1/friend-requests/:clientUuid | `{userId}`; stable UUID for uncertain retries |
| PUT /v1/friend-requests/:id/decision | `{status: accepted/rejected/cancelled}`; recipient accepts/rejects, sender cancels |
| DELETE /v1/friends/:userId | Idempotent mutual removal |
| GET /v1/feed | Current friends' visible checkins/photos/counts |
| GET /v1/users/:id/checkins | Viewer-visible profile content |
| GET /v1/users/:id/statistics | Viewer-visible total/distinct/rated/average; inaccessible profile=404 |
| GET /v1/social/checkins/:id | Visible detail, likeCount/liked/commentCount |
| PUT/DELETE /v1/social/checkins/:id/like | Set/unset own unique like |
| GET /v1/social/checkins/:id/comments | Visible comments, descending server creation date |
| PUT /v1/social/checkins/:id/comments/:clientUuid | `{body}`; 1–2000 nonblank characters, exact retry |
| DELETE /v1/social/checkins/:id/comments/:commentId | Own comment only, idempotent tombstone |

Lists use limit=1…50 (default20), nextCursor or null. Cursors are bound to viewer,
endpoint and search filters; changed scopes/malformed cursors return400. Feed is
ordered by server creation timestamp/UUID, independent of editable occurredAt.
Android's next-page action replaces the previous page and revalidates server access;
refresh returns to the first page. It does not append stale private content.

Profiles start private. Set profile visibility to public to be discoverable for a
first invitation; after accepting, friends-only profile/checkins remain restricted
to current mutual friends. A private profile hides its checkins even if a checkin
itself is public. Identity in your own request/friend list remains available for
relationship management; other profile fields require normal ACL. Suspended users
are omitted. A new first request cannot target an invisible private profile.

Direct checkin/media/comments reads return404 after hide/delete/revocation. The
owner-only P5 diary and its encrypted cache are unchanged. Social views/photos have
no persisted offline cache; foreground refresh and resume fetch current state.
No background polling, push integration, paid service or public hosting introduced.
FR-068 extended reports/blocking remain SHOULD deferred; FR-090 moderation workflow
is still assigned to P7/P8 in the approved requirements matrix.

Android acceptance: SocialIntegrationTest in the existing P3AcceptanceSuite. The
test registers two real local accounts, uses HTTP/SQL/SMTP and actual Compose UI,
checks shared photos/like/comment/accept/remove, privacy revocation and radio-off.
P6 screenshots are generated alongside earlier evidence. Physical TalkBack and
RU VPS acceptance need their respective devices/infrastructure; do not infer PASS.


SocialRetentionTest uses the actual Activity/ViewModel scope: a typed unsent comment
survives recreation and an explicit fresh entry resets it; logout clears the scope.
The local container drill (`backend/test/runtime-check.mjs`) additionally checks
social UUIDs/feed/counts after API+PostgreSQL restart and isolated SQL/media restore.
Do not run acceptance against production or external mail recipients.

## П13.3.2 · Поиск и рекомендации

До обновления API применить миграцию `079_people_search.sql` от владельца схемы. Она сохраняет все прежние уровни приватности и создаёт GIN для ников и двухсимвольных сочетаний. Планировать окно для построения индексов, поскольку обычный CREATE INDEX блокирует запись. При откате приложения оставить добавленные объекты и согласовать с API контрольные суммы миграций. Не редактировать историю миграций.

- `GET /v1/users?limit=20` без q возвращает рекомендации. Учитываются общие друзья с открытыми профилями, совпавшие позиции в чекинах, активность, дата регистрации и наличие аватара или описания. Используется выборка последних 2 000 публичных чекинов за 90 дней. Собственные оценки, приватные предпочтения и имена общих друзей в ответ не входят. При нехватке сигналов остаются открытые профили. Действующие друзья в рекомендации не попадают.
- `GET /v1/users?q=%40MasterBear` ищет по нику и имени. В обеих выдачах исключены сам пользователь, блокировки в обе стороны, приостановленные, ограниченные и скрытые аккаунты. В поиске доступны также друзья с видимостью «Друзья». Приватный профиль не виден даже при точном совпадении. Ник может отсутствовать у старого аккаунта.
- Ответ дополняют `avatarAssetId`, `mutualFriends`, `friends`, `incomingId` и `outgoingId`. Передавать nextCursor без изменений с тем же q и аккаунтом. Лимит от 1 до 50. При изменении запроса начинать с первой страницы. Порядок при равном ранге определяет UUID.
- `GET /v1/me` возвращает `searchable`. Поле необязательно в `PATCH /v1/me/profile`, старый клиент сохраняет прежний выбор. По умолчанию профиль остаётся закрытым. Для видимости незнакомым людям открыть «Профиль» → «Редактировать профиль» → «Видимость профиля и фото» → «Все пользователи», включить «Показывать меня в поиске и рекомендациях» и сохранить. Открытие профиля делает доступными другим пользователям также его публичные данные и фото. Выключение поиска не закрывает доступ по прямой ссылке.
- `GET /v1/friend-requests?direction=incoming` возвращает входящие ожидающие заявки. Центр уведомлений запрашивает пять последних при открытии и обновлении. Остальные доступны в «Заявках». Одно состояние на сервере исключает дубликаты уведомлений после повтора запроса. Решение, отмена и блокировка убирают заявку из списка. Внешний push не требуется.

Из каталога backend после сборки и запуска изолированных PostgreSQL и Mailpit выполнить следующие команды.

```sh
node --env-file=../.env --test --test-concurrency=1 dist/test/social.test.js dist/test/handles.test.js
node --env-file=../.env test/people-load.mjs
```

Сценарии создают отдельные базы через testDatabase. Запускать только с локальным TEST_DATABASE_URL. Нагрузочный тест переносит данные между размерами одной временной базы, проверяет HTTP-ответы с авторизацией и удаляет временную базу после завершения.
