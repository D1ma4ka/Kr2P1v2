# Стабилизация П13.3.2 · этап 1 · 18 декабря 2026

## 1.01 · PASS · исходная точка

Исполнитель сессии — Codex по поручению владельца D1ma4ka. Единственная рабочая ветка — `fix/p1332-stabilization`. Начальная карточка 1.01. Текущую точку при передаче см. в начале [CODEX_RECOVERY](../../CODEX_RECOVERY.md).

- `git status --short --branch`, `git branch -vv` и `git log -1` показали чистую `work` без upstream на `634feca5d14ed0463d9e6ef7268be1b9e23c48ef`. Это также origin/main и результат `git merge-base work origin/p13.3.2/friends-search`.
- `git ls-remote --heads origin` не показал существующей ветки стабилизации или более поздней передачи. После fetch `git rev-list --left-right --count work...origin/p13.3.2/friends-search` дал 0 / 630. Ветка создана от `376fbcb705df52400779f4414693889109e6490a`, совпадает с [передачей П13.3.2](P13_3_2_REPORT.md) и журналами. Обе проверки `git merge-base --is-ancestor <sha> HEAD` для 69bd7d0 и 376fbcb вернули 0. Между ними шесть коммитов. Старые ветки и PR не объединялись.
- По ТЗ v1.3 репозиторий предполагался приватным. Фактически GitHub сообщает public. Владелец разрешил отправить изменения CI и обезличенные отчёты. Исключены APK, секреты, персональные данные и необработанные логи.

Заморожены функции, дизайн, архитектура, контракты, версии и схема. В этапе 1 разрешены паспорт, настройка проверок, изолированные прогоны и фиксация результатов. Без production, внешней БД, выкладки, выдачи ключей и изменений прав. Разработка iOS остаётся в ТЗ. Решение о выпуске — **NO-GO**.

## 1.02 · PASS · паспорт исходной версии

Источник — `376fbcb`, конфигурация не менялась. В [Android](../../android/settings.gradle.kts) один модуль `:app`. [Gradle](../../android/app/build.gradle.kts) задаёт min / target / compile SDK 26 / 36 / 36, JDK 21, AGP 8.10.1, Gradle 8.11.1, Kotlin 2.1.20, Compose Material 3, OkHttp 4.12.0, CameraX 1.4.2, ZXing 3.5.3, MapKit Lite 4.45.0. ABI при `-PkrapivaSplitApks=true` — arm64-v8a, armeabi-v7a, x86_64, x86 без дополнительного универсального APK. По умолчанию разделение отключено. [Манифест](../../android/app/src/main/AndroidManifest.xml) разрешает установку без камеры, отключает backup, запрашивает доступ к камере, геолокации и уведомлениям. Проверять итоговый APK через aapt dump badging и apksigner verify.

| Сценарий | applicationId | versionCode / versionName | API и подпись |
|---|---|---|---|
| Debug, разработка и тесты | ru.krapiva.app.debug | 4 / 0.1.0-p12.7 | debug key, KRAPIVA_DEV_API_BASE_URL, по умолчанию http://10.0.2.2:53000/ для эмулятора. AndroidJUnitRunner в .debug.test |
| Staging, отдельный стенд | ru.krapiva.app.staging | 10 / 0.1.0-staging | KRAPIVA_STAGING_API_BASE_URL, HTTPS DNS, подпись вне Gradle |
| Staging с -PkrapivaParallelTest=true, S9+ | ru.krapiva.app.staging.p133 | 10 / 0.1.0-p13.3.1-test | Тот же параметр HTTPS, требуется ключ p133 |
| Release, оптимизированный | ru.krapiva.app | 6 / 0.1.0-p13.2 | KRAPIVA_PROD_API_BASE_URL, HTTPS DNS, R8 и сжатие ресурсов, отдельная подпись выпуска |

Суффиксы остались от П12.7, П13.3.1 и П13.2. Ревизию определяет SHA исходников. [Журнал П13.3.1](P13_3_1_REPORT.md) подтверждает подписанную v9 и неподписанную arm64 v10. До обновления проверить установленный пакет, версию и сертификат. Нужны совпадение ID и сертификата и больший код. Debug и Release проверяют другие пакеты. Номер версии в рамках заморозки не повышался.

[Backend](../../backend/package.json) 0.1.0 — Node 24.22.1, TypeScript, Fastify 5.12.8, pg 8.23.1. В том же сервисе работают Admin и Business. Общий HTTP API /v1, [OpenAPI](../api/openapi.yaml) 3.0.3, info.version 1.0.0. В [Compose](../../compose.yaml) PostgreSQL 17.7, Mailpit 1.27.8, мигратор и API. 79 SQL-файлов до `079_people_search.sql`. [Readiness](../../backend/src/db/readiness.ts) сравнивает упорядоченные имена и SHA-256 всех миграций и проверяет доступность полей и прав через запросы LIMIT 0. Контроль — /health/ready и тест восстановления. Применение 079 за пределами изолированного контура не проверялось.

### Ресурсы приёмки

| Проверка | Доступность и условие |
|---|---|
| Разработка и автоматические проверки | В Cloud есть JDK 21, Node 24, Chromium, Docker и Compose. SDK 36, adb и KVM локально не обнаружены. Путь эмулятора API 35 x86_64 — GitHub Actions. Для локальных API, SQL и SMTP предусмотрены порты 53000, 55432, 51025 и UI Mailpit 58025. Результаты запусков учитываются отдельно. |
| Обновление S9+ и подписи | BLOCKED. Владелец предоставляет тестовый S9+ и выполняет защищённую подпись тем же ключом v9. Для Release владелец отдельно подтверждает сертификат и канал обновления. Устройства и обеих подписей в сессии нет. |
| Оптика, фонарик, вибрация и TalkBack | BLOCKED. Нужны тестировщик с физической камерой, этикетками, TalkBack и наблюдение на устройстве. В Cloud нет USB-устройства или видеовхода. |
| Карта, GPS, жесты, возврат | BLOCKED. Владелец настраивает MAPKIT_API_KEY вне Git для нужного пакета и предоставляет устройство с разрешениями. В среде переменной и local.properties нет. См. [MapKit](../places/YANDEX_MAPKIT.md). |
| Стенд владельца, почта, ссылки | BLOCKED. Владелец подтверждает тестовый HTTPS DNS, миграцию 079 и тестовые аккаунты, отдельно SMTP и контрольный ящик. Для App Links требуется KRAPIVA_PROFILE_LINK_HOST и проверка домена. Локальная доставка ограничена Mailpit. |
| Канал установки, внешний QR, TV и кассы | BLOCKED. По [П12.7](../p12/P12_7_MATRIX.md) §§6.2, 8.1–2, 8.7, 8.9 нужны утверждённые источник, постоянный HTTPS, телевизор и тестовые организации поставщиков. Их обеспечивает владелец. |

## 1.03 · PASS · маршрутизация проверок

В исходной ветке оба push-фильтра пропускали стабилизацию, а ветка adb распознавала только friends-search. В [ci.yml](../../.github/workflows/ci.yml) и [backend.yml](../../.github/workflows/backend.yml) добавлена fix/p1332-stabilization. Сохранены исходные ветки, read-only permissions и ограничение экспорта образа на p13/production-deployment. Публикация APK для стабилизации не включена.

Проверка — actionlint 1.7.9 для двух файлов, bash из changed-components на парах коммитов во временном репозитории с EVENT_NAME=push, BASE_SHA=HEAD^, HEAD_SHA=HEAD и проверкой paths и условий jobs. 13/13 ожидаемых маршрутов. A — Foundation с Android, B — Backend с integration.

| Изменение | Результат |
|---|---|
| Android, assets, prepare_android_emulator.py, tools/p13-3-2/run.sh, tools/p13-3-2/ui/*.kt по отдельности | A |
| backend, Android вместе с backend, init_dev.py, оба workflow | A+B |
| infra, backend.yml, docs/api/openapi.yaml по отдельности | B |
| docs/PROGRESS.md | без запуска |

Обычный push с кодом идёт через установку двух APK, P3AcceptanceSuite и проверку холодного старта. Последний AccountIntegrationTest оставляет сессию для неё. Только для явно помеченного в заголовке коммита `[p1332-baseline]` на этой ветке с diff в пределах workflow и документации предусмотрена частичная диагностика. Она проверяет метод двух пользователей через adb, включая статус метода. Полная регрессия и зависимый холодный старт остаются открытыми. Смена исходников при том же маркере проверена в тесте маршрутов и не включает сокращение. Smart Bar и два процесса друзей работают с временными БД. Результаты реального CI см. в протоколе 1.04.

## 1.04 · протокол исходных проверок

Проверенный SHA — [8dbbfc07d38559fcafdedab3daab99e7f919ed2d](https://github.com/D1ma4ka/Kr2P1v2/commit/8dbbfc07d38559fcafdedab3daab99e7f919ed2d). Между 376fbcb и этой ревизией изменены только CI и документация. Без изменений клиента, backend, миграций и дизайна. [Предыдущие снимки и замеры](P13_3_2_REPORT.md) остаются историческими. Новых сравнений интерфейса и измерений задержки на телефоне нет.

GitHub принял push именно на этом SHA. Обе проверки changed-components завершились успешно, [проверка исходников](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/50241588410/job/154955224832) прошла. Запущены [Backend integration](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/50241588389/job/154955284601) и [Android, частичная диагностика](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/50241588410/job/154955301987).

### Cloud · Linux x86_64

Python 3.12.14, Node 24.22.1, npm 11.9.0, TypeScript 5.9.3, Chromium 156.0.8078.79, Docker 29.9.2 rootless, Compose 2.40.3. Свободные порты проверены до старта. Выделенный проект `COMPOSE_PROJECT_NAME=kp1332-8dbbfc0`. Новая игнорируемая .env создана один раз `python3 scripts/init_dev.py`. PostgreSQL 17.7 и Mailpit 1.27.8, только синтетические данные. Время в секундах по часам оболочки с точностью до секунды, для тестов Node по отчёту раннера.

| Проверка | Код | Секунды | Результат |
|---|---:|---:|---|
| `python3 scripts/verify_p0.py`, `python3 scripts/check_foundation.py`, `git diff --check HEAD^ HEAD` | 0 / 0 / 0 | <1 / 1 / <1 | PASS, 135 FR и 45 NFR, исходные материалы и защита от лишних файлов |
| `docker compose up -d --wait db mailpit` | 1 | 42 | FAIL инициализации в Cloud, повтор и восстановление ниже |
| В backend, `npm ci --ignore-scripts --no-fund --no-audit`, `npm run typecheck`, `npm run build` | 0 / 0 / 0 | 7 / 10 / 17 | PASS, dist 3 122 148 байт по du -sb |
| В backend, `node --env-file=../.env dist/src/db/migrate.js`, затем `databaseReady` через пул DATABASE_URL | 0 / 0 | 1 / <1 | PASS, 79/79 SHA-256, последняя 079_people_search.sql, роль приложения без superuser и createdb |
| Набор Node, команда ниже | 1 | 432,43 | **103/104 PASS, 1 FAIL**, отмен и пропусков 0. Пройдены регистрация, почта, поиск каталога и людей, запись чекина, права, дружба и OpenAPI. Сбой миграций описан в реестре |
| admin-browser / business-browser / admin-environment-browser | 0 / 0 / 0 | 176 / 19 / 12 | PASS 3/3 в Chromium, те же команды и флаги, что в CI |
| Отдельный повтор migrations.test.js после браузерных проверок | 0 | 2,29 | PASS 1/1 без пропусков, исходный FAIL остаётся открытым |

Локальные db и mailpit остановлены через docker compose stop, оба контейнера в состоянии exited. Тома сохранены.

**Повтор сбоя среды.** В новой облачной копии `stat -c %a infra/postgres/01-runtime-role.sql` дал 600. На пустом томе rootless Docker команда запуска выше завершилась после CREATE DATABASE на чтении bind mount. В `docker compose logs db` видно `01-runtime-role.sql: Permission denied`. PostgreSQL успел создать кластер, роль ещё не была создана. В этом конкретном состоянии повторный запуск тех же сервисов прошёл за 5 с, затем из корня выполнена команда ниже (код 0, менее секунды). Подтверждены CREATE ROLE, два GRANT и два ALTER DEFAULT PRIVILEGES. Тома сохранены. Повторно создавать роль в уже настроенной БД нельзя.

```bash
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U krapiva_owner -d krapiva < infra/postgres/01-runtime-role.sql
```

Контроль журнала на тестовой БД после миграции из каталога backend выполняется так.

```bash
node --env-file=../.env --input-type=module - <<'JS'
import {createPool} from './dist/src/db/pool.js'
import {databaseReady} from './dist/src/db/readiness.js'
import assert from 'node:assert/strict'
const pool = createPool(process.env.DATABASE_URL)
try {
  await databaseReady(pool)
  const {rows:[row]} = await pool.query('SELECT count(*)::int AS n, max(name) AS last FROM schema_migrations')
  assert.equal(row.n, 79)
  assert.equal(row.last, '079_people_search.sql')
} finally { await pool.end() }
JS
```

### GitHub Actions · Ubuntu 24.04

Длительности округлены по UTC-меткам журнала шагов и итогам тест-раннеров. Код 0 для завершившихся успешно команд. Набор из backend запускается командой `node --env-file=../.env --test --test-concurrency=1 dist/test/*.test.js`. Браузерные проверки — `node --env-file=../.env test/<имя>.mjs`. Для Business задан CHROMIUM_PATH и включены BUSINESS_FULL_BROWSER, BUSINESS_COMMUNICATION_BROWSER и BUSINESS_ANALYTICS_BROWSER (все 1).

| Backend, Node 24.22.1, npm 11.19.1 | Код | Секунды | Результат |
|---|---:|---:|---|
| Compose db и mailpit, npm ci, typecheck, build | 0 | 10 / 3 / 5 / 6 | PASS, стандартный запуск с чистой БД |
| Последовательный набор Node | 0 | 188,64 | **104/104 PASS**, пропусков и отмен 0. Конкурентные миграции 640 мс. Поиск П13.3.2 с приватностью и курсором 483 мс за тест |
| admin-browser | 0 | 164 | PASS, владелец, desktop и 390 px, обе темы |
| business-browser | 0 | 8 | PASS, кабинет, приглашение, публикация, аналитика, мобильная тема |
| admin-environment-browser | 0 | 22 | PASS, локальный HTTPS, разделение сессий и возврат после отказа |
| npm audit --audit-level=high | 0 | <1 | PASS, обнаружено 0 уязвимостей в этом запуске |
| docker compose build api, run --rm migrate, up -d --wait api | 0 | 30 | PASS, непривилегированный API, миграции и health/ready |
| runtime-check, затем остановка сервисов | 0 | 12 / 1 | PASS, перезапуск, резервная копия SQL и медиа, pg_restore в другую БД, совпадение байтов фото, прав, сессий и социальных связей |

Идентификатор собранного образа `krapiva-backend:p2` — `sha256:480b9df24d61b35705424d08c8416dee81c346db241f1da4d48746f502685d80`. Шаги экспорта и прикрепления production-образа пропущены по условию ветки. Для повтора с чистой тестовой конфигурацией см. [backend.yml](../../.github/workflows/backend.yml). Восстановление проверено в отдельном Compose-проекте раннера.

| Android, Temurin 21.0.13, Gradle 8.11.1, SDK 36, Build Tools 35.0.0 | Код | Секунды | Результат |
|---|---:|---:|---|
| В android, `./gradlew --no-daemon assembleDebug assembleDebugAndroidTest lintDebug testDebugUnitTest` | 0 | ~240 | PASS сборки и lint, 0 ошибок, 58 предупреждений, 2 подсказки. JVM 66 PASS, 1 SKIP, ошибок 0 |
| Установка APK и адресный adb на API 35 x86_64 с фикстурой каталога | 0 | 31,243 за тест | PASS 1/1, INSTRUMENTATION_STATUS_CODE от 1 до 0, OK (1 test). Одна запись Friend result 1190 мс, без вывода о p95 или каталоге |
| `python scripts/check_android_motion.py` | 0 | 19 | PASS, наклон поверхности +21 и −22,5 px |
| SmartBarJourneyTest с PostgreSQL и собранным backend | 0 | 16 | PASS 1/1, XML tests=1, skipped=0, failures=0, errors=0, 2,099 с за метод. Это единственный пропущенный метод общего JVM-запуска |
| `bash tools/p13-3-2/run.sh` при свободном 53000 | 0 | 60 | PASS, FriendsEvidenceTest.journey и afterRestart, два процесса Robolectric API 36, восстановление после удаления исходных ответов входа |

Суммарно 67 различных JVM-тестов прошли за два запуска. Исторический локальный отчёт указывал 42 предупреждения. В [предыдущем CI на 794f181](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/49480921331/job/152324049915) уже было 58 предупреждений и 2 подсказки при 0 ошибок. Полный P3 и зависимый холодный старт в этой диагностике NOT RUN.

**Пара APK по aapt и SHA-256**. В обоих minSdk 26, target и compile 36. Сборка для изолированного API эмулятора http://10.0.2.2:53000/. APK не опубликованы.

| Пакет | Байт | SHA-256 |
|---|---:|---|
| ru.krapiva.app.debug, 4 / 0.1.0-p12.7, arm64-v8a, armeabi-v7a, x86 и x86_64 | 128 547 850 | `9174b9bb5202d6505d7fa2fe02785a5e7a1d5e980233f7663283e838326ff964` |
| ru.krapiva.app.debug.test | 1 632 533 | `a56027b3442a20f43afac3f5d59f41a463fcf358d636d9547613fcca10c72003` |

Для воспроизведения см. [ci.yml](../../.github/workflows/ci.yml). После сборки backend и запуска тестовых PostgreSQL и Mailpit отдельный запуск Smart Bar из корня использует только локальную тестовую строку подключения.

```bash
export TEST_DATABASE_URL="$(node --env-file=.env -p 'process.env.TEST_DATABASE_URL')"
(cd android && KRAPIVA_SMART_BAR_TEST_BACKEND="$PWD/../backend" ./gradlew --no-daemon :app:testDebugUnitTest --tests '*SmartBarJourneyTest')
```

После подготовки эмулятора, API и фикстур по workflow и установки обоих Debug APK выполняется один метод.

```bash
adb shell am instrument --user 0 -w -r \
  -e class 'ru.krapiva.app.social.SocialIntegrationTest#twoRegisteredAccountsFriendshipFeedPhotosReactionsCommentsPrivacyAndOffline' \
  ru.krapiva.app.debug.test/androidx.test.runner.AndroidJUnitRunner
```

### Реестр исходных отклонений

| ID и статус | Подтверждение и минимальный повтор | Ответственный и условие закрытия |
|---|---|---|
| 3.03 · P1 · **FAIL продукта** в Cloud | PostgreSQL 17.7, `backend/test/migrations.test.ts`, Promise.all из двух migrate на свежей тестовой БД. Второй вызов получил 55P03 на SELECT pg_advisory_lock(220020) в 06:44:23 UTC. В `backend/src/db/pool.ts` lock_timeout 2000 мс. В CI на том же SHA тест прошёл. В момент локального падения сборка TypeScript уже закончилась. | Backend. Проверить конкуренцию и состояние схемы при разной нагрузке. Причина разницы сред пока не установлена. Один успешный повтор не закрывает FAIL. Миграции и тайм-аут не менялись. |
| 3.01 / 4.02 · P1 · OPEN | В [исходном прогоне](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/49480921331/job/152324049915) 27 PASS, 6 SKIP, androidAccountFlowAndCacheIsolation не завершён. Минимальный повтор после отдельного разрешения соответствующего этапа — AccountIntegrationTest#androidAccountFlowAndCacheIsolation в подготовленной среде API 35 с записью журналов до запуска. | Android. Установить шаг зависания, затем проверить полный P3 и холодный старт. Успех отдельного социального метода не закрывает инцидент. |
| 1.04 · среда Cloud · восстановлено | Нечитаемый файл инициализации PostgreSQL при режиме 600. Штатный запуск на GitHub прошёл. Локальный обход описан выше. | Исполнитель проверок. На свежей машине проверить доступность SQL внутри контейнера до первого старта. |
| 4.05 / 4.07 / 4.08 · BLOCKED | Физические сценарии, внешние интеграции и подписи перечислены в паспорте 1.02. | Владелец и QA. Требуются перечисленные там ресурсы и отдельное разрешение на внешние действия. |

Для отдельной проверки риска 55P03 достаточно выполнить в backend с доступной изолированной БД и собранным dist следующую команду.

```bash
node --env-file=../.env --test --test-concurrency=1 dist/test/migrations.test.js
```

**Выход этапа 1.** Карточки 1.01–1.04 выполнены. Основа зафиксирована, проверки воспроизводимы, исходный сбой записан. Стабильность продукта пока не подтверждена. Решение **NO-GO**. Этап 2 не начат.
