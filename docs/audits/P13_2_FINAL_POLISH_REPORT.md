# KraPiva P13.2 — исходный аудит

Рабочая ветка `p13.2/final-polish` основана на `01cfbf30e0c39c7c52d7f3bcbb33cf25d02d0700` из `p13.1/ux-rework`. P13 `0032cda86701e158652c3cc9d7545b3c036c62bd` входит в её историю. Удалённая `main` была на `634feca5d14ed0463d9e6ef7268be1b9e23c48ef` и содержала README и правила проекта. Перед созданием ветки проверены отслеживаемые и неотслеживаемые файлы. Рабочая копия была чистой.

## P13.1

Итог исходного этапа — **36 PASS, 0 FAIL, 4 BLOCKED** из 40. Результат 32 PASS, 1 FAIL и 7 BLOCKED относился к промежуточной остановке. GitHub подтвердил успешный Android CI на `15c7bc3` и Backend CI на `41e04d7`. От этих ревизий до базы P13.2 отсутствуют изменения соответственно в Android относительно отчёта и в backend. Android CI включал целевой чекин, основной регресс, холодное восстановление сессии и датчик наклона. [Отчёт P13.1](P13_1_UX_REWORK_REPORT.md) · [Android CI](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47644391663) · [Backend CI](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47635057455)

Открытые строки P13.1 — 20 и 21 для тайлов и маркеров MapKit, 37 для полной функциональной проверки Release, 40 для обновления рабочего пакета с подписью выпуска. Тестовое обновление подписанных общей тестовой подписью Debug APK уже сохранило сессию, черновик и серверную подборку. Эти результаты унаследованы как исходные доказательства. P13.2 ведёт собственную матрицу.

## Исследованные точки входа

| Область | Компоненты исходной версии |
| --- | --- |
| Android, темы, навигация | `MainActivity`, `AccountApp`, `AccountViewModel`, `ClubNavigation`, `KraPivaTheme`, `KraPivaBackdrop` |
| Главная, дневник, профиль | `HomeScreen` и `HomeViewModel`, `ClubProfile`, `DiaryApp`, `DiaryViewModel`, `backend/src/checkins/routes.ts` |
| Каталог, камера, места | `CatalogApp`, `CatalogViewModel`, `ScannerScreen`, `PlacesApp`, `NativeVenueMap`, `backend/src/catalog` и `backend/src/venues` |
| Чекины, социальные сценарии, питомец | `diary/`, `social/`, `pets/` в Android. Соответствующие HTTP и PostgreSQL-операции в `backend/src/checkins`, `backend/src/social`, `backend/src/pets` |
| Сервер | `backend/src/app.ts` регистрирует общие Fastify API и OpenAPI. `backend/src/db/migrate.ts` применяет версионированные миграции. Состояние и данные хранятся в PostgreSQL, Android хранит локальные данные владельца через `AccountStore` |
| Admin и Business | UI в `backend/admin/` и `backend/business/`, отдельные серверные маршруты в `backend/src/admin/` и `backend/src/business/`. Готовые Playwright-сценарии в `backend/test/admin-browser.mjs`, `business-browser.mjs`, `admin-environment-browser.mjs` |

P13.1 уже принёс профиль с закреплёнными значками, статистику по уникальным позициям и часовому поясу, отдельные разделы поиска и пресеты, карточки мест с ручным выбором города, комнату и инвентарь, временные позиции и сборки Release по ABI. Эти функции входят в регрессию. Перечень обнаруженных дефектов и ожидаемых проверок ведётся в [бэклоге](P13_2_BUG_BACKLOG.md).

## Справочные сценарии

В актуальной документации Untappd 5.0 поиск имеет собственную вкладку, публикация начинается с поиска позиции, а лента различает активность друзей и места. Для KraPiva применимы быстрые переходы к поиску и записи, группировка дополнительных полей по назначению и сохранение контекста при возврате. Состав шести вкладок и фирменное оформление задаёт ТЗ KraPiva. [Навигация Untappd 5.0](https://help.untappd.com/hc/en-us/articles/54602318106516-Getting-Around-Untappd-5-0) · [Сценарий чекина](https://help.untappd.com/hc/en-us/articles/360034404451-How-to-Check-In-a-Drink) · [Лента](https://help.untappd.com/hc/en-us/articles/54602332457236-The-Community-Feed)

[Матрица](P13_2_REQUIREMENTS_MATRIX.md) · [Визуальная проверка](P13_2_VISUAL_REVIEW.md) · [Производительность](P13_2_PERFORMANCE_REPORT.md) · [Готовность к выпуску](P13_2_RELEASE_READINESS.md)
