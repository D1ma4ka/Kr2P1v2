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

## 1.03 · маршрутизация проверок

В исходной ветке оба push-фильтра пропускали стабилизацию, а ветка adb распознавала только friends-search. В [ci.yml](../../.github/workflows/ci.yml) и [backend.yml](../../.github/workflows/backend.yml) добавлена fix/p1332-stabilization. Сохранены исходные ветки, read-only permissions и ограничение экспорта образа на p13/production-deployment. Публикация APK для стабилизации не включена.

Проверка — actionlint 1.7.9 для двух файлов, bash из changed-components на парах коммитов во временном репозитории с EVENT_NAME=push, BASE_SHA=HEAD^, HEAD_SHA=HEAD и проверкой paths и условий jobs. 13/13 ожидаемых маршрутов. A — Foundation с Android, B — Backend с integration.

| Изменение | Результат |
|---|---|
| Android, assets, prepare_android_emulator.py, tools/p13-3-2/run.sh, tools/p13-3-2/ui/*.kt по отдельности | A |
| backend, Android вместе с backend, init_dev.py, оба workflow | A+B |
| infra, backend.yml, docs/api/openapi.yaml по отдельности | B |
| docs/PROGRESS.md | без запуска |

Обычный push с кодом идёт через установку двух APK, P3AcceptanceSuite и проверку холодного старта. Последний AccountIntegrationTest оставляет сессию для неё. Только для явно помеченного в заголовке коммита `[p1332-baseline]` на этой ветке с diff в пределах workflow и документации предусмотрена частичная диагностика. Она проверяет метод двух пользователей через adb, включая статус метода. Полная регрессия и зависимый холодный старт остаются открытыми. Смена исходников при том же маркере проверена в тесте маршрутов и не включает сокращение. Smart Bar и два процесса друзей работают с временными БД. Результаты реального CI см. в протоколе 1.04.
