# P10.10.2 · Временные ограничения и очередь жалоб · 30 ноября 2026

Код `010f748853e93d769ec1ff18cb8047071571926f`, ветка `p10/admin-panel`, миграция 038. Ограничения входа и публикаций, назначение и приоритет жалоб, личные предупреждения, уведомления о решении и история жалоб. Повторный прогон Android прошёл на API 35. Подтверждено 411 из 632 критериев (65,0%). [Передача](admin/P10_10_HANDOFF.md#модерация-и-повторная-проверка-android) · [Матрица](admin/P10_10_MATRIX.md) · [Backend Actions](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46501010237)

# P10.10 · Остановка по команде владельца · 30 ноября 2026

Ветка `p10/admin-panel`, последний коммит с кодом `1f015013dbd2bb5e18d7d5ed8281d83416afd900`. Сохранены подэтапы P10.10.1–P10.10.5 в текущем объёме, объединение позиций с откатом и загрузка фото карточек. Миграции 030–037. По матрице подтверждено 400 из 632 требований (63,3%). Этап в работе. Дальше открыты расширенная модерация, проверка Android на устройстве и итоговая приёмка владельца. [Передача](admin/P10_10_HANDOFF.md#предыдущая-контрольная-точка-30-ноября-2026) · [Матрица](admin/P10_10_MATRIX.md) · [Отчёт](../KRAPIVA_P10_10_REPORT.md)

# P10.10.5 · Подтверждения организаций · 30 ноября 2026

Миграция 035. Пройдены проверки сохранения подписок, идентичности организации и независимых полномочий представителя. [Передача](business/P10_11_ARCHITECTURE_HANDOFF.md)

# P10.10.4 · Настройки и аналитика · 30 ноября 2026

Миграция 034. Версии настроек, флаги, порог версии приложения, объявления с согласиями, агрегаты активности, воронка и экспорт. PostgreSQL, OpenAPI и Chromium прошли. [Отчёт](../KRAPIVA_P10_10_REPORT.md)

# P10.10.3 · События, предметы и KrapiCoin · 30 ноября 2026

Миграция 033. 26 целевых тестов и Chromium. Результаты публикации события, привязки медали, изменения цены и корректировки кошелька подтверждены через мобильные API. [Отчёт](../KRAPIVA_P10_10_REPORT.md) · [Матрица](admin/P10_10_MATRIX.md)

# P10.10.2 · Общий каталог, меню и модерация · 30 ноября 2026

Миграция 032. Пользовательский API проверен после изменений карточек, штрихкодов и меню через панель. Пройдено 27 целевых проверок и браузерный прогон. CSV/XLSX по 10 000 строк, безопасное архивирование неиспользованного импорта. [Матрица](admin/P10_10_MATRIX.md)

# P10.10.1 · Управление командой · 30 ноября 2026

Завершены приглашения, смена ролей, отзыв доступа и восстановление MFA. Проверены PostgreSQL и Chromium. Следующие открытые операции описаны в [матрице](admin/P10_10_MATRIX.md).

# P10.10 · Основа KraPiva Admin · 30 ноября 2026

Ветка `p10/admin-panel`, проверенный код `17107217467b0373e4c2282a6680c737b86ffbc9`. Отдельный вход с MFA, главная, дата отчёта, поиск, избранное, проверка окружений, состояние сервисов, версия режима техработ и откат. PostgreSQL 17.7 и Mailpit — 65/65. Chromium — сценарий владельца с двумя темами и двумя размерами экрана. Миграция 030. Редакторы и полная приёмка этапа открыты. [Отчёт](../KRAPIVA_P10_10_REPORT.md) · [Передача](admin/P10_10_HANDOFF.md) · [Снимки](admin/evidence/) · [Actions](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46446877664)

## P10.8 · Social & Community Update

Ветка `codex/p10-8-social-community` от P10.7 `f6d0755`. P10.8.1–P10.8.4 реализованы. Backend 61/61, Android API 35 24/24, JVM 52 и один опциональный пропуск, Lint без ошибок. Проверенный Android `567544e`, модерация с дополнительной защитой метаданных `3f2f484`. Следующая точка — проверка владельцем. [Отчёт](../KRAPIVA_P10_8_REPORT.md) · [Передача](p10/P10_8_HANDOFF.md) · [Интеграционный прогон](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46323306571).

## STOP · P10.7

По команде владельца код сохранён в `p10/pre-release-quality-audit` на `c8185be`. Новые задачи ожидают команды. [Проверки и незавершённая работа](../CODEX_RECOVERY.md) · [Состояние релиза](../KRAPIVA_RELEASE_READINESS.md).

## P10.7 · продолжение предрелизного аудита

Ветка `p10/pre-release-quality-audit`, исходная контрольная точка `66bcbe2`. Разобраны Android CI и артефакты, восстановлено обновление профиля, уточнены инструментальные проверки. Текущие результаты и ссылки — в [отчёте P10.7](../KRAPIVA_RELEASE_READINESS.md) и [передаче](../CODEX_RECOVERY.md).

## P10.6 · Pet Shop, Wardrobe & Collectibles · 29 ноября 2026

Ветка `p10/pet-shop-wardrobe-collectibles` продолжает P10.5. Добавлены витрина из 18 позиций, примерка восьми предметов на пяти питомцах и коллекция с размещением вещей на полках. Миграция 022 добавляет подтверждение участия в событии и данные каталога. Прошли оба сценария Android 35, 13 проверок ригов и 7 целевых серверных тестов. Три сбоя общего серверного прогона воспроизводятся на P10.5. Проверенный код — `8a797e35cfe142b432963dc0ab9d98c2737e1f97`. [Передача P10.6](p10/P10_6_HANDOFF.md) · [Матрица посадки](p10/evidence/p10-6/wardrobe-matrix.webp)

## P10.5 · Pet Room Visual Redesign · 29 ноября 2026

Ветка `p10/pet-room-visual-redesign` от принятой P10.4. KraRoom стала мини-баром с четырьмя кранами, гардеробом, полками и столиком. Пять утверждённых ригов стоят на общей линии пола. Мебель открывает гардероб, лакомства, коллекцию и интерьер. Баланс открывает информацию и историю KrapiCoin. На Android 35 прошли семь сценариев при 320 × 640, 412 × 880 и 640 × 360. Сохранены снимки всех пяти питомцев в обеих темах. Замеры на физическом телефоне остаются открытыми. Проверенная ревизия `74f2a64`. [Передача, проверки и снимки](p10/P10_5_HANDOFF.md)

## P10.4 · Знакомство с питомцем и экономика · 29 ноября 2026

Ветка `p10/pet-onboarding-economy` продолжает P10.3. Четыре шага знакомят с пятью существующими питомцами, выбором имени и KrapiCoin. Повтор доступен из настроек. Первая подходящая активность за сутки UTC приносит 2 KC. У дневника, сохранения заведения и списка желаний общий предел. Миграция 021 сохраняет кошельки и инвентарь. На Android 35 проверены выбор всех пяти питомцев, повтор знакомства и восстановление комнаты и баланса после переустановки. Проверенная ревизия `e81895d`. [Передача P10.4 и результаты проверок](p10/P10_4_HANDOFF.md)

## P10.3 · Яндекс Карты и места рядом · 28 ноября 2026

Ветка `p10/yandex-maps-nearby`. На Android 35 проверены разрешения, отказ, ручной город, офлайн, повторный запрос, карточки, меню и события. Три GPS-точки подтверждены локально и в GitHub Actions. Отдельный Android-тест подтвердил отсутствие автоматического поиска по переданной точке Сиэтла. Сборка с ключом прошла нативный тест центрирования, кластера, панорамирования, метки и переходов к карточке. Приёмка подложки ждёт сетевого доступа к серверу MapKit. [Результаты и как продолжить](p10/P10_3_HANDOFF.md).

# P10 · KraPet · Приёмка

## KraRoom · Доработка интерьера и посадки · 27 ноября 2026

Ветка `p10/kra-room-refinement` создана от `6d6cba1` в `p10/krapet`. В KraRoom появился мини-бар с задними полками для наград, шкафом справа и столиком слева. Питомец опирается на линию перспективного пола. Для пяти ригов уточнена посадка одежды и аксессуаров. Android собран, семь сценариев при 320 dp на API 35 с PostgreSQL пройдены. Исходники проверенной сборки — `9e74245`. [Снимки до и после](p10/evidence/kra-room-refinement/before-after.webp) · [Отчёт](p10/P10_QA_REPORT.md) · [Передача](p10/P10_RECOVERY.md) · [Сборка и тесты](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46060105747)

### Предыдущая приёмка

В ветке `p10/krapet` проверены все допустимые стартовые комплекты, добавлены реакции на подарок и моргание за столом, оптимизирована отрисовка. Пройдены 52 серверных, 13 тестов ригов и 49 JVM-тестов. APK `b2319610fd8c05a9c32ae8e14602324ab2fd5571` проверен по подписи, коммиту и SHA-256. Полностью закрыты 16 из 18 строк. Проверка напечатанных кодов и замеры слабого телефона остаются открытыми. [APK](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46039256659/artifacts/15219418194) · [Отчёт](p10/P10_QA_REPORT.md) · [Восстановление](p10/P10_RECOVERY.md) · [Аппаратная приёмка](p10/P10_HARDWARE_QA.md)

---

# П8.7.2 · «Что нового рядом» · 26 ноября 2026

Ветка `codex/krapiva-p8.7.2-whats-new`, база П8.7.1 `747d8c0`, исходники
`8a0e04996b72a8bcea401e5c03d59eab411a58ec`. Android debug `0.1.0-p8.7.2`.
В «Находках рядом» добавлен подбор подтверждённых новых выпусков из текущих
меню с учётом посещений, истории чекинов и предпочтений. Мягкий подбор
Advisor, расширение окна при малом числе результатов, 150 сменных заголовков.
Миграция 016 добавляет поля даты выхода и источника. Подтверждённые даты
в реальном каталоге ещё не внесены.
Backend build, OpenAPI и 50/50 тестов на PostgreSQL и Mailpit прошли.
Android debug APK собран, подпись проверена, lint без ошибок, JVM 48/48.
Приёмка интерфейса на устройстве открыта.

[Документ передачи и ручная приёмка](stages/P8.7_02_HANDOFF.md).

---

# P8.6.7 · интеграция и QA Smart Bar · 22 ноября 2026

На ветке `codex/krapiva-p8.6-smart-bar` проверен маршрут от тестового входа до обновления Advisor после публикации чекина. Исправлены зависимость маршрута меню от состояния карты, лишняя загрузка каталога и пропущенный диапазон объёма. Код и тесты `d72f5ee`. Backend 46/46, Android host JVM 48/48, debug APK собран и подпись проверена. Инструментальный APK собран, запуск на устройстве открыт. [Итоговый отчёт](stages/P8.6_FINAL_REPORT.md) · [Приёмка](stages/P8.6_ACCEPTANCE.md) · [Бэклог](stages/P8.6_KNOWN_ISSUES.md)

# P8.6.5–P8.6.6 · сравнение и Advisor · 22 ноября 2026

Ветка `codex/krapiva-p8.6-smart-bar` от `8112793`. Добавлены сравнение 2–4 позиций одного заведения и три режима Advisor с объяснениями на собственных последних чекинах. Backend 46/46, Android JVM 46/46. Проверки интерфейса на устройстве открыты. [Передача](stages/P8.6_HANDOFF.md)

# P8.6.2–P8.6.4 · меню и фильтры Smart Bar · 22 ноября 2026

Ветка `codex/krapiva-p8.6-smart-bar` от `ed95a81`. Реализованы опубликованное меню и защищённое редактирование, фильтрация по всему ассортименту, пять тем и личные правила для любого заведения. Серверные тесты 45/45, Android JVM 38/38, оба debug APK собраны, lint без ошибок. Ручная приёмка на устройстве открыта. [Передача](stages/P8.6_HANDOFF.md)

# P8.6.1 · аудит и архитектура Smart Bar · 22 ноября 2026

Выбрана база checkin-polish `39182f8`, включающая QA и UX от 20–21 ноября. Спроектированы шесть модулей, сверены официальные источники Untappd, записаны критерии и ограничения. Изменения этапа только в документации. [Передача P8.6.1](stages/P8.6_HANDOFF.md). Следующий этап ожидает команды владельца.

# Чекины и уточнения UX · автоматическая приёмка

Ветка `codex/krapiva-checkin-polish`, база `72bfa63`, проверенные исходники
`52e65c7ecccdb87f8e98b83595bc4e0640ac820f`. Форматы подачи записываются
отдельно. Два чекина одного выпуска дают 2 записи и 1 уникальное пиво.
Исправлены редактирование, история поиска и уведомления. Добавлены
«В календарь», «Мои места» и сравнение упаковок. Миграция 014 добавляет
сохранённые заведения в данные аккаунта.

Android debug и инструментальный APK, lint, JVM 32/32 и backend 44/44 PASS.
Приёмка на эмуляторе и телефоне открыта. Проверки, хеш APK и точка продолжения
в [документе передачи](KRAPIVA_CHECKIN_POLISH_HANDOFF.md).

---

# Обновление Android UX · реализация и автоматическая приёмка

Ветка `codex/krapiva-ux-refresh`, база аудита `c956b2d`, проверенный
исходный коммит `6e4b11bf6795469696f62694869f5b75186ca035`.
Реализованы системная тема, крапивный фон, обновлённые поиск и личные
разделы, статистика профиля, настройки, геолокация, карта и местные
открытия. Подтверждение локальных значков выполняется сервером.

Сборка Android debug и инструментального APK, lint и JVM 31/31 PASS.
Backend 43/43 PASS на изолированных PostgreSQL и Mailpit. Визуальная и
инструментальная приёмка на устройстве открыта. Таблица девяти пунктов,
хеш локального debug APK, порядок наполнения и точка продолжения —
в [документе передачи](KRAPIVA_UX_REFRESH_HANDOFF.md).

---

# P8.4 — кандидат F1–F10 сохранён, ручная приёмка PENDING

Рабочая ветка `codex/krapiva-p8.4-offline`, база P8.3 `da92ee5`.
Каждая функция сохранена отдельным commit/push с проверкой remote SHA; есть
промежуточные checkpoints. Без force-push/main merge/изменений backend.
Android assembleDebug/lintDebug **PASS**, 27 JVM tests **PASS**,
assembleDebugAndroidTest **PASS**. Instrumented executed/визуальная приёмка/
update-over-install **PENDING**: нет устройства/KVM и прежнего debug signing key.
Новые локальные данные AES-GCM + owner scope; SQLite v3→v4 additive.
[Полный отчёт и матрица](stages/P8.4.md), [ручная приёмка и установка](P8.4_ACCEPTANCE.md),
[будущая синхронизация](P8.4_FUTURE_SYNC.md), [метаданные APK](verification/p8.4/manifest.json).
[Скачать P8.4 debug APK](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/43723838252/artifacts/14165733301) — Actions 43723838252 SUCCESS, private GitHub sign-in, до 22.11.2026 17:28 Europe/Istanbul.
Подпись отличается от скачиваемого P8.3: обновление требует прежнего ключа; данные не удалять.
Исторические результаты ниже сохранены. П9 не начинался.

---

# P8.3 A5–A10 · 15 ноября 2026

Ветка `codex/krapiva-p8.2`, база `f7de215` с завершёнными A1–A4.
Welcome использует оригинальный налив/пену/пузырьки, gravity/accelerometer и
fallback с lifecycle/reduced motion. Миграция 012 добавляет уникальный nullable
handle; UUID/hashes/сессии/история/фото/достижения сохранены. Старые аккаунты
могут выбрать handle после входа либо продолжить через «Позже».
Email/handle/@handle используют тот же scrypt и sessions. Новый пароль от 8
Unicode символов, без изменения пробелов/регистра. Усилен узор обеих тем,
порядок полей и A4 states сохранены. Код офлайн-черновиков P8.1 не менялся.

Backend 42/42, JVM 22/22, debug/test APK, lint и foundation PASS.
Device runtime/physical tilt/visual/keyboard/large font acceptance NOT RUN:
устройства нет. Все instrumented проверки только скомпилированы.
Production/внешняя почта не разворачивались, локальный Mailpit проверен.
Каждый этап commit/push. [Отчёт, APK и продолжение](stages/P8.3.md).
П9 не начат.

---

# PATCH P8.2 · 15 ноября 2026

Ветка `codex/krapiva-p8.2` от последнего `fix/auth-theme-motion` (`5771075`).
Регистрация объясняет блокирующие поля, весь ряд 18+ нажимается; пароли не
обрезаются. Восстановление через email-bound шестизначный код, с scrypt,
10 минутами, пятью попытками и resend/cooldown. Новая миграция 011 аддитивная.
Существующие hashes/legacy tokens сохраняются. Официальный logo на auth,
нижняя надпись удалена, sensor-aware пиво на реальной загрузке вместо auth.

Backend **40/40**, JVM **18/18**, `assembleDebug assembleDebugAndroidTest
testDebugUnitTest lintDebug` **PASS**, lint 0 errors/9 warnings в прежних файлах.
Runtime API с рабочей DB role: `/health/ready` 200. Письма фактически получены
в локальном Mailpit; внешняя доставка и аккаунт владельца в другой БД
**не проверены**. Android runtime/визуальная приёмка/датчик **NOT RUN**:
подключённых устройств нет, `/dev/kvm` отсутствует.

Каждый checkpoint сохранён commit/push, force-push не использовался.
Сборка `0.1.0-p8.2`, APK вне Git. [Отчёт, список файлов и продолжение](stages/P8.2.md).
Полная приёмка P8.2 остаётся открытой до проверки на устройстве. П9 не начат.

---

# Исправления авторизации, темы и motion · 14 ноября 2026

Отдельная задача владельца поверх актуального П8.1, ветка `fix/auth-theme-motion`.
Source commit `11f7b577a34187454d91e29604fdd907472bc99b`. В письме подтверждения
один шестизначный OTP; убраны технические подсказки auth и уточнён пароль.
Графитовый DARK с тонкой векторной крапивой, живое пиво на auth/loading и общий
foreground-only sensor controller с инерцией/fallback/reduced motion.

Backend **39/39**, Android JVM **17/17**, debug/test APK, lint (0 errors/7 прежних
warnings), provenance/foundation и подпись APK **PASS**. Android UI/visual/TalkBack
и физический датчик **NOT RUN**: программный эмулятор без KVM не завершил загрузку
за 10 минут, попытка остановлена. Полная Android → API цепочка не заявляется.
Исходники сохранены; APK вне Git. П9, production, платные сервисы и merge не выполнялись.

[Полный отчёт, файлы, доказательства и получение APK](stages/AUTH_THEME_MOTION.md).

---

# П8 — автоматическая стабилизация подготовлена · 12 ноября 2026

P8.1 добавил autosave офлайн-черновиков, сохранение черновиков владельца после
logout и обязательный `/v1/positions/similar` перед публикацией чекина. Подробности:
[P8.1 handoff](P8.1_HANDOFF.md), [stage report](stages/P8.1.md).

Выполнена отдельная ветка `codex/krapiva-p8` поверх П7 `43af2ce`. Исправлены
повторяемые чтения Android только для GET/HEAD, восстановление после повреждённой
сессии, локальный logout без сети, безопасное чтение URI и security headers API.
Публичные API, миграции и пользовательские данные не менялись.

**Backend 38/38 PASS**, Android JVM 12/12, `assembleDebug`,
`assembleDebugAndroidTest`, `lintDebug`, OpenAPI, provenance/foundation guards и
`npm audit --omit=dev` PASS. Миграции 001–010 применены/проверены в существующем
локальном volume без удаления данных. Debug APK сохранён в
`work/p8/krapiva-p8-debug.apk`; SHA-256 и ручной чек-лист — в
[P8 handoff](P8_HANDOFF.md) и [отчёте этапа](stages/P8.md).

**Статус: P8 automatic stabilization PASS; device/visual acceptance PENDING.**
Телефон, `adb`, `/dev/kvm`, instrumented/runtime, MapLibre gestures/tiles,
optical scan, TalkBack, 320dp, screenshots, staging/production и iOS в этой
среде недоступны и не объявляются пройденными. П9 не начинался.

# П7 — реализация подготовлена · 10 ноября 2026

По прямой команде владельца выполнен П7 поверх `e8f4ba6` (П6.1 candidate).
Код: `c1c51cfea4a1e99d829e983dd5aba0e5a6fe41bd`, ветка `codex/krapiva-p7`. Нативная MapLibre-карта/кластеры/bbox/список/карточки и
привязка места к чекину; 10 server-driven badge rules/прогресс/3 ordered pins/отзыв;
публичные жалобы и защищённые venue/report/role/audit API. Пять вкладок и дизайн П6.1 сохранены.

**Backend 38/38, Android JVM 12/12, debug APK/androidTest APK/build/lint PASS.**
Миграция010 применена локально после backup; isolated restore PASS, исходные
аккаунты/чекины/медиа сохранены. Production и платные сервисы не затрагивались.
MapLibre/OkHttp notices включены в APK; публичные OSM tiles только для limited dev.

**Статус: IMPLEMENTED CANDIDATE, device/visual acceptance PENDING.**
Нет KVM/подключённого устройства; native gesture/cluster runtime, обе темы,
TalkBack/320dp/offline/permission/recreate и новая Android регрессия NOT RUN.
OSM endpoint блокирует CONNECT proxy403 этой среды; доступность из РФ не проверена.
Реальный справочник не заполнен: только явные dev/testOnly fixtures, Craft Republic
без внешнего подтверждения не выдаётся за проверенное настоящее место.

[Отчёт П7](stages/P7.md), [операции и устройство](places/OPERATIONS.md),
[машинное свидетельство проверок](places/VERIFICATION.json),
[ADR-0010](decisions/ADR-0010-P7-map-badges-moderation.md).
Полная приёмка П6.1 остаётся PENDING. Исторический STOP перед П8 заменён текущей
передачей П8 выше; следующая точка — device/visual acceptance, П9 не начинать.
Ниже сохранены исторические статусы предыдущих этапов; прежний запрет начала П7
заменён новой прямой командой, их результаты не являются runtime-проверкой новой карты.

---

# П6.1 — полный кандидат реализации · 10 ноября 2026

Реализован весь согласованный объём П6.1 по новой команде владельца, без промежуточной остановки на главной. Android: `333085b`; backend: `7a16b0a`; ветка `codex/p6-1-recovery`.

- Две темы и общая навигация; каталог/коллекция/лента/профиль/форма чекина обновлены на реальных API.
- Подтверждённый сервером success, новые splash/пена/пузырьки, skip/reduced motion; 8000 уникальных сообщений.
- Подтверждение почты шестью цифрами с persistent attempt limit/expiry/email binding; перенос e-mail, совместимость прежних token API и password reset.
- Android build/test APK/lint/JVM: PASS, 10 JVM, 0 lint errors / 6 warnings. Backend: 22/22 PASS. Новый локальный HTTP→SMTP→verification→login PASS. Source/provenance/assets PASS.

**Статус: реализация кандидата подготовлена, device/visual acceptance PENDING.** Новых реальных UI screenshots нет, instrumented/TalkBack/320dp/full restart NOT RUN. Это не production/release и не завершение всего продукта. Следующий шаг — общая проверка на устройстве, затем визуальная приёмка. П7 не начинался.

Полные изменения, доказательства, APK для USB reverse и честные визуальные отклонения: [P61_COMPLETE_CANDIDATE.md](design/P61_COMPLETE_CANDIDATE.md). Ниже — история прежнего home-only состояния, а не актуальный список незавершённой реализации.

---

## История предыдущих состояний

# П6.1 — восстановление и безопасная передача · 10 ноября 2026

## Новая сессия: сборки восстановлены, Android runtime BLOCKED

Продолжено с `3122f0ca83b8f8d2173678b403befa669d21b5ac` в `codex/p6-1-recovery`. Реализация первого этапа не менялась. **Свежие `assembleDebug` и `assembleDebugAndroidTest` PASS**, обе подписи APK проверены; APK находятся в ignored `work/p61-resume/`. Все 14 макетов прошли SHA-256/size-проверку, `check_foundation.py` PASS. Backend build/migrations/readiness и HTTP login/home/feed/friends/author на новой локальной синтетической фикстуре PASS. Старых `.env`, фикстур и volumes в этой машине не было; существующие данные не удалялись.

**Runtime/визуальная приёмка NOT RUN:** нет `/dev/kvm` (включая проверку вне песочницы) и подключённого устройства. Медленный эмулятор не запускался. Нет новых runtime screenshots и доказательств успешных UI-сценариев; причина старого `Process crashed` не установлена. Lint/JVM suite повторно не запускались, код не менялся. Этап не завершён; П7 и остальные экраны не начинались. Нужна среда с аппаратным ускорением или доступное устройство для адресного `HomeIntegrationTest` и оставшихся проверок, затем screenshots обеих тем и приёмка владельца.

Новые доказательства, APK hashes, команды запуска и ограничения: [отчёт продолжения](design/p61-evidence/resume-2026-11-10.md). Ниже сохранено историческое состояние передачи.

**Текущая ветка передачи: `codex/p6-1-recovery`.** Код первого этапа уже существует в `2ba71ef0c2425960c7b50e802a36bcdfc708ed03`. Дизайн-система, обе темы, общая навигация и главная на реальных API реализованы в исходниках. **IN PROGRESS / визуальная приёмка BLOCKED**, весь П6.1 не завершён.

Полная матрица экранов, список файлов, происхождение документации, артефакты, ограничения и точка продолжения: [P6_1_HANDOFF.md](P6_1_HANDOFF.md). Все 14 утверждённых PNG сохранены в Git с [manifest](design/p61-approved/manifest.json): семь видов экранов × две темы.

Прежние build/lint/8 JVM tests PASS; инструментальная проверка оборвалась (`Process crashed`), реальных новых screenshots нет. [Доказательства](design/p61-evidence/build.log). При текущем аудите сборки, приложение и тесты не запускались; Android/backend код не менялся. Перенесена совместимая документация из docs/p6-1-design-handoff на cdb3be4; локальный отчёт сохранён без перезаписи. APK и приватные фикстуры остаются только в прежнем workspace, подробные пути и hashes — в handoff.

Следующий шаг по отдельной команде: адресная runtime/визуальная проверка уже написанной главной на исправном эмуляторе/устройстве, затем приёмка владельца. **STOP; П7 не начинать.**

---

Ниже сохранён исторический отчёт П6; его результаты не подтверждают новую реализацию П6.1.

# KraPiva 2.0 — P6 завершён, STOP перед P7

8 ноября 2026, Europe/Istanbul. **Обязательные функции P6 реализованы,
автоматическая приёмка PASS. P0–P5 сохранены. P7 НЕ НАЧАТ.**
Ветка: `codex/krapiva-2-p3`. P5 baseline: `b2cc8441d3b9e0f226bf8e552a9010c6f94a46ab`.
Draft PR: https://github.com/D1ma4ka/Kr2P1v2/pull/6 — без merge.
Последний проверенный code/test commit: `299558e530177a100275c08d15e59f5b2f3c303e`.
Финальный docs/visual-only commit с [skip ci] — HEAD; SHA сообщается владельцу.

## Что реализовано

- Настоящие PostgreSQL поиск видимых пользователей, взаимные заявки/accept/reject/
  cancel/remove, лента друзей с фото, чужие профили и доступная зрителю статистика.
- Уникальный лайк PUT/DELETE, комментарии с UUID и безопасным повтором, удаление
  только своего; cursor pagination, terminal request и comment tombstone без дублей.
- Profile AND checkin privacy, hidden/deleted/suspended, права прямого доступа к
  записям/комментариям/медиа. SQL locks для конкурентных privacy/unfriend и записей.
- Android home/profile/own-checkin entry, поиск/друзья/заявки/лента/профиль/обсуждение;
  KraPiva Dark, loading/empty/error/offline/retry, подтверждение удаления.
- Social data/photos не сохраняются в disk cache; очистка stop/dispose/failure,
  revalidation на resume/refresh. Comment draft/retry UUID переживают Activity
  recreation; явный новый переход сбрасывает ввод, logout очищает account scope.
- Additive migration008, общий Android/iOS-neutral OpenAPI, ADR-0007.
  Нет заглушек, production fixtures, платных ресурсов или отдельной БД для платформ.

## Пройденные проверки

Backend: https://github.com/D1ma4ka/Kr2P1v2/actions/runs/42398072924
`7ad1584379af9604d691e1b64c31a0277b200a3f`: **21/21 PASS**,20.54s, audit0.
Build/OpenAPI, migrations, non-root container, PostgreSQL/SMTP/media restart и
isolated pg_restore PASS. Backend code после этого прогона не менялся.
Два аккаунта social test зарегистрированы через HTTP→SMTP→verification→login;
проверены graph/feed/like/comment/restart, IDOR/privacy/direct media, concurrent
retries и actual PostgreSQL lock wait→privacy/unfriend denial без вставки записи.
Restore сохраняет social UUID/feed/counts/comment, private photo bytes и session ACL.

Android: https://github.com/D1ma4ka/Kr2P1v2/actions/runs/42463380380
`299558e530177a100275c08d15e59f5b2f3c303e`: **SUCCESS,11/11 device tests PASS**,
0 skipped/failed,4m55s. Build/lint/unit8/source/assets PASS. Прежние9 tests сохранены.
SocialIntegrationTest: реальные signup/SMTP/API двух аккаунтов, UI invite/accept/
remove/feed/photo/like/comment/delete, второй клиент проверяет изменения и отзывает
видимость; первый после refresh теряет доступ. Radio-off→error, чужого disk cache нет.
SocialRetentionTest: actual recreation сохраняет ввод/model, новый entry сбрасывает,
logout очищает scope. Cold process→Keystore→API profile/editing PASS. Actual sensor
motion PASS (+10/−4px). Новые тесты после успешной приёмки не запускались.

Семь P6 screenshots проверены; [baseline](design/p6-review.jpg) и
[hash manifest](design/p6-screenshot-manifest.json). Источник42398404892, social2/2
PASS; production social UI после него не менялся. Полный финальный прогон — выше.
Финальные verify_p0.py / check_foundation.py / git diff --check: PASS.

## Исправленные ошибки и сохранность

Direct-entry effect сбрасывал comment при recreation — исправлен navigation token.
UI tests: lazy comment scroll и закрытие IME; native permission coordinate click
попадал в ручную форму сканера — заменён реальным accessibility action конкретной
системной кнопки. Actual denied/granted permission и готовая камера проверяются.
Test fixture соблюдает исходный контракт POST Idempotency-Key / DELETE version.
API/ACL/assertions не ослаблялись. Все11 device tests после исправлений PASS.

Аварийные STOP сохранены b929b7e и97d4153 [skip ci]; работа продолжалась только
после новых команд владельца. Checkpoints b30de95/bb0f898/7ad1584/08386c0/60a1d16/
90f65ca/299558e отправлены в эту же ветку. Полный перечень файлов и доказательств:
[отчёт P6](stages/P6.md), [операции](social/OPERATIONS.md).

## Осталось за пределами обязательного P6

Известных незакрытых функциональных ошибок P6 в проверенных сценариях нет.
Physical phone/TalkBack/physical optical scan NOT RUN; RU VPS/staging не подключён.
FR-068 extended blocking/reports SHOULD отложены; mandatory moderation FR-090
по утверждённой матрице P7/P8. iOS P10–P13 NOT STARTED; A38 parity ещё NOT RUN.
Realtime/push revoke не заявляется: bytes уже доставленного ответа не отзываются,
каждый следующий HTTP проверяет актуальные права. Social offline намеренно закрыт.
Это не production launch и не завершение всего KraPiva2.0.

**Точная следующая задача: ждать команды владельца.** После отдельного разрешения
определить следующий этап по ТЗ/ROADMAP; P7 и VPS самостоятельно не начинать.
Публичный сервер, APK release, main merge/force push и платные сервисы не выполнялись.
Credentials, DB volumes, временные screenshots/logs/backups остаются вне Git.
Точные остатки лимитов недоступны; при сигнале ≤25%/≤50% — safe save/STOP.
**STOP — ожидание следующей команды владельца.**

## 20 ноября 2026 — аварийная остановка независимого аудита П8.4

Ветка audit/krapiva-qa-product-20261120. База продукта 83403b4. Сохранены прогон backend 42/42, 12 замечаний, матрица ТЗ, UX-аудит, реальные кадры до входа и 22 продуктовые гипотезы. Приёмка авторизованных экранов и итоговая оценка открыты. [Промежуточный отчёт](audits/KRAPIVA_FULL_QA_REPORT.md) · [Инструкция восстановления](../CODEX_RECOVERY.md). STOP до новой команды.
