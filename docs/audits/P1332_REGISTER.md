# Реестр стабилизации П13.3.2 · 2.01

Срез 18 декабря 2026 года, ветка `fix/p1332-stabilization`, передача `97f6ba0`, проверенный код и CI `8dbbfc0`. У продукта нет изменений с `376fbcb`. Техническая приёмка остаётся открытой. На первом месте воспроизведённый LOCK и незавершённый TIME.

## Источники и трактовка

- [Issues во всех состояниях](https://github.com/D1ma4ka/Kr2P1v2/issues?q=is%3Aissue) — 0. [PR](https://github.com/D1ma4ka/Kr2P1v2/pulls?q=is%3Apr) №3–6 открыты, №1–2 закрыты. Через GitHub сверены comments, reviews и review threads каждого. В №1–2 только по одному служебному сообщению Codex, в остальных сообщений нет. Новых замечаний не найдено. Issues и PR не менялись.
- K — [исходные KP](P13_2_BUG_BACKLOG.md) на b042eac, M — [П13.2](P13_2_REQUIREMENTS_MATRIX.md) на c95413d, D — [П12.7](../p12/P12_7_MATRIX.md) на e951dfc. Числа рядом с M и D обозначают пункт, SHA документа фиксирует срез доказательств, включая ссылки на исходные прогоны. У K указан коммит наблюдения или изменения. Номер KP всегда сохраняет ссылку на его исходную строку.
- P — [П13.3](P13_3_REPORT.md), U — [П13.3.1](P13_3_1_REPORT.md), S — [П13.3.2](P13_3_2_REPORT.md). F — [проверки 1.04](P1332_FREEZE.md) и связанные запуски. Для S исходная передача 376fbcb дополнена проверками 8dbbfc0. Для U поздняя проверка семейства на 3a69a5b имеет приоритет над ранней отметкой о нереализованном выборе. Меню v10 и возврат из него учитываются по 7f31d2e. Для KP-132-12 также учтены успешные повторы на 9a15585.
- **F** — воспроизведён FAIL, **O** — открытая диагностика или неполное наблюдение, **B** — BLOCKED, **E** — ограничение среды, **R** — контроль регрессии по имеющимся доказательствам. R не присваивает PASS всей функции. Колонка «Кандидат» относится к будущему финальному дереву. Прежние и частичные проверки сохраняют собственную ревизию. Приоритет отражает риск, P0 не подтверждены.
- Строка наблюдения является канонической. Ссылки M, D и A ниже служат указателями, без повторного учёта. Назначение одной карточки разным записям не объединяет причины. Расширение области допускается только по новым доказательствам.

[Диагностика 2.03](P1332_DIAGNOSTICS.md) добавляет SPEC по результатам проверки живых маршрутов и контролируемый повтор LOCK.

## Наблюдения

| ID | Приоритет | Категория | Состояние | Источник | Наблюдение | Проверка и ожидаемый эффект | Далее | Кандидат |
|---|---|---|---|---|---|---|---|---|
| KP-132-01 | P1 | UI | R | [K](P13_2_BUG_BACKLOG.md#L7) · [M1.1 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L12) | Роли обеих тем и системный режим | ThemeContrastTest и диалоги без чужого акцента | 3.07 | NOT RUN |
| KP-132-02 | P2 | UI | R | [K](P13_2_BUG_BACKLOG.md#L8) · [M1.2 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L13) | Обводки, крапива и повтор заголовка | P132DarkEvidenceTest, сравнить читаемость профиля и настроек | 3.07 | NOT RUN |
| KP-132-03 | P1 | Frontend | R | [K](P13_2_BUG_BACKLOG.md#L9) · [M2.1 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L15) | Повторная загрузка главной | HomeIntegrationTest, счётчик запросов при возврате и после записи | 3.09 | NOT RUN |
| KP-132-04 | P1 | UX | R | [K](P13_2_BUG_BACKLOG.md#L10) · [M3.2 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L18) | Пять вкладок, «Моё пиво» через профиль и Back | CatalogRetentionTest, DiaryRetentionTest, вернуться к той же позиции | 3.08 | NOT RUN |
| KP-132-05 | P1 | Frontend | R | [K](P13_2_BUG_BACKLOG.md#L11) · [M5.1 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L23) | Ввод при busy, отмена и поздний ответ | cancelsAnInFlightSearchAndRendersTheNewerQuery, виден новый результат | 3.10 | NOT RUN |
| KP-132-06 | P2 | UX | R | [K](P13_2_BUG_BACKLOG.md#L12) · [M8.2 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L37) | Жест обновления и приватность после паузы | SocialIntegrationTest, публикация и отзыв исчезают по обновлению | 3.16 | NOT RUN |
| KP-132-07 | P1 | Интеграция | B | [K](P13_2_BUG_BACKLOG.md#L13) · [U · 7f31d2e](P13_3_1_REPORT.md) | Реальная карта, камера и возврат из меню | ViewportTest + маршрут метка → карточка → меню → два Back, камера прежняя | 3.17 | BLOCKED |
| KP-132-08 | P1 | Интеграция | B | [K](P13_2_BUG_BACKLOG.md#L14) · [M20.3 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L69) | Обновление рабочего Release | ReleaseReadinessTest + установить поверх предыдущего Release, сверить данные | 3.06 | BLOCKED |
| KP-132-09 | P1 | Frontend | R | [K](P13_2_BUG_BACKLOG.md#L15) · [M8.2 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L37) | После обсуждения терялась страница 2 | returningFromDiscussionRevalidatesTheSecondFeedPageAndRestoresItsPosition, повтор с отзывом | 3.16 | NOT RUN |
| KP-132-10 | P2 | Интеграция | R | [K · 6f27449](P13_2_BUG_BACKLOG.md#L16) | Back закрывал окно никнейма в тесте | HomeIntegrationTest, с ником закрыть уведомления, без ника проверить «Позже» | 3.09 | NOT RUN |
| KP-132-11 | P2 | UI | R | [K · 5f26f8b](P13_2_BUG_BACKLOG.md#L17) | Подписи вкладок на 320 dp | HomeIntegrationTest, шрифт 1,3, два ряда без разрыва слова | 3.08 | NOT RUN |
| KP-132-12 | P1 | Frontend | O | [K · 7910e21](P13_2_BUG_BACKLOG.md#L18) | Повторное измерение Compose в профиле | AccountIntegrationTest с журналом IME, фото и пересозданием на 9a15585 проходил, причина открыта | 3.02 | NOT RUN |
| KP-132-13 | P2 | Frontend | R | [K · 58bb111](P13_2_BUG_BACKLOG.md#L19) | Неверный статус после повтора по UUID | DiaryIntegrationTest, один ID и доставленный статус при потере ответа | 3.13 | NOT RUN |
| KP-132-14 | P2 | Frontend | R | [K · 3bf038a](P13_2_BUG_BACKLOG.md#L20) | Черновик ссылок и видимость | ProfilePhotoRecreationTest, восстановить форму и сверить API | 3.02 | NOT RUN |
| KP-132-15 | P2 | UI | R | [K · 9ca66cd](P13_2_BUG_BACKLOG.md#L21) | Четвёртая вкладка, длинное имя и тара | P132CatalogAcceptanceTest, 320 dp, видны вкладки, имя и перевод | 3.23 | NOT RUN |
| KP-132-16 | P1 | Frontend | O | [K · fb05d19](P13_2_BUG_BACKLOG.md#L22) | Каталог, прямой TLS p95 717 мс, 10 проб | P132CatalogAcceptanceTest, отдельная серия до видимой карточки | 3.24 | NOT RUN |
| KP-132-17 | P2 | UI | R | [K · f578d8d](P13_2_BUG_BACKLOG.md#L23) | Нулевой прогресс и размеры награды | BadgeMedallionTest, 0/5, 1/5, 5/5 и замена закрепления | 3.14 | NOT RUN |
| KP-132-18 | P2 | Frontend | R | [K](P13_2_BUG_BACKLOG.md#L24) · [M16.1 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L56) | Лишние GET рейтинга и wishlist | P132CatalogAcceptanceTest, проверить первые четыре элемента и число запросов | 3.10 | NOT RUN |
| KP-132-19 | P2 | UI | R | [K · 033cae5](P13_2_BUG_BACKLOG.md#L25) | «Изменить» сжимала имя напитка | DiaryIntegrationTest, узкая карточка переносит кнопку | 3.23 | NOT RUN |
| KP-132-20 | P1 | Frontend | R | [K · 9a15585](P13_2_BUG_BACKLOG.md#L26) | После смены PID терялись редактор и фото | ProfilePhotoRecreationTest, системный picker и смена владельца | 3.02 | NOT RUN |
| TIME | P1 | Интеграция | O | [F · 794f181](P1332_FREEZE.md) | Последний тест P3 не вернул статус | AccountIntegrationTest#androidAccountFlowAndCacheIsolation и затем cold start | 3.01 | NOT RUN |
| SKIP | P1 | Интеграция | O | [F · 794f181](P1332_FREEZE.md) | Шесть условных пропусков в P3 | Сверить шесть методов и флаги, получить отдельный итог каждого | 3.01 | NOT RUN |
| SUB | P1 | Frontend | O | [K · 340e340](P13_2_BUG_BACKLOG.md) | Процесс завершился на подписке до профиля | brewerySubscriptionPersistsAndCanBeManaged, отдельная трасса и чтение после входа | 3.10 | NOT RUN |
| SPEC | P1 | Интеграция | F | [2.03 · d6611d0](P1332_DIAGNOSTICS.md) | Два действующих GET отсутствуют в OpenAPI | Сопоставить legal/documents и health/live с YAML и Swagger, сохранить ответы 200 и контроль 401 | 3.04 | NOT RUN |
| LOCK | P1 | Backend | F | [F · 8dbbfc0](P1332_FREEZE.md) | 55P03 в двух migrate, 103/104 локально | migrations.test.ts, одновременный запуск и сверка журнала | 3.03 | NOT RUN |
| INIT | P2 | Интеграция | E | [F · 8dbbfc0](P1332_FREEZE.md) | Bind mount SQL 0600 недоступен PostgreSQL, восстановлено stdin | Чистый Compose и права runtime без DDL, CI прошёл | 3.03 | NOT RUN |
| CI | P1 | Интеграция | R | [F · 8dbbfc0](P1332_FREEZE.md) | Ветка отсутствовала в фильтрах, теперь оба jobs успешны | 13 маршрутов 1.03, отдельный adb, production export пропущен | 3.01 | NOT RUN |
| VERSION | P1 | Интеграция | B | [F · 8dbbfc0](P1332_FREEZE.md) | Идентичность Debug, staging и Release, разные суффиксы | aapt и apksigner, версия и сертификат каждого пакета независимо | 3.04 | BLOCKED |
| UPDATE | P1 | Интеграция | B | [U · 7f31d2e](P13_3_1_REPORT.md) | p133 поверх v9 на S9+, v10 без подписи | Сессия, наборы, город, черновик, 18+ и разрешения после замены | 3.06 | BLOCKED |
| LEGACY | P2 | Интеграция | B | [P · 67bc0be](P13_3_REPORT.md) | Обычный staging отдельно от p133 | Тестовый staging с предыдущим сертификатом и данными v4, обновление без потерь | 3.06 | BLOCKED |
| SCAN | P1 | Интеграция | B | [M5.6 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L28) | Физическая этикетка и фонарик | GtinTest, BarcodeDecoderTest + известный и неизвестный код, отказ и повтор | 3.12 | BLOCKED |
| HAPTIC | P1 | UX | B | [M14.1 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L52) | Физическая вибрация при оценке, чекине и реакции питомца | DiaryIntegrationTest и PetAcceptanceTest + системный переключатель | 3.23 | BLOCKED |
| TALK | P1 | UX | B | [M17.2 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L60) | Порядок фокуса и доступность управления | TalkBack, увеличить шрифт, пройти формы с IME, жестами и тремя кнопками | 3.08 | BLOCKED |
| PERF | P1 | Frontend | O | [M16.1 · c95413d](P13_2_REQUIREMENTS_MATRIX.md#L56) | PSS, кадры, старт, переходы и карта на телефоне | Повторный маршрут и сравнение p95 и памяти на одном устройстве | 3.25 | NOT RUN |
| ANR | P1 | Интеграция | O | [D5.2 · e951dfc](../p12/P12_7_MATRIX.md#L25) | После завершения процесса доставка ANR не подтверждена | DiagnosticsAcceptanceTest + приём в Admin после запуска | 3.20 | NOT RUN |
| CHANNEL | P1 | Интеграция | B | [D6.2 · e951dfc](../p12/P12_7_MATRIX.md#L28) | Загрузка по каналу владельца | AndroidUpdateAcceptanceTest + согласованный источник и совпадение хеша | 3.20 | BLOCKED |
| QR | P1 | Интеграция | B | [D8.1 · e951dfc](../p12/P12_7_MATRIX.md#L33) | Постоянный HTTPS QR меню | Отсканировать до и после публикации, тот же адрес и актуальная версия | 3.22 | BLOCKED |
| TV | P2 | UX | B | [D8.2 · e951dfc](../p12/P12_7_MATRIX.md#L35) | Чтение TV в физическом браузере | Меню в полный экран, смена страницы и отзыв ссылки | 3.22 | BLOCKED |
| MAIL | P1 | Интеграция | B | [D8.7 · e951dfc](../p12/P12_7_MATRIX.md#L41) | Внешняя отправка отчёта | business-reports.test.ts + тестовый SMTP, одно письмо и отказ | 3.22 | BLOCKED |
| POS | P2 | Интеграция | B | [D8.9 · e951dfc](../p12/P12_7_MATRIX.md#L44) | iiko, r_keeper, Quick Resto | business-pos.test.ts + независимый повтор импорта для каждого поставщика | 3.22 | BLOCKED |
| STAND | P1 | Интеграция | B | [U · 69bd7d0](P13_3_1_REPORT.md) | CONNECT 403, состояние внешнего контура неизвестно | QA-стенд, /health/ready, версия 078 и 079, фильтры, меню и пользователи | 3.04 | BLOCKED |
| PEOPLE | P1 | Интеграция | B | [S · 8dbbfc0](P13_3_2_REPORT.md) | Поиск A и B на стенде владельца | social.test.ts и FriendsEvidenceTest локально пройдены, отдельно видимость на стенде | 3.15 | BLOCKED |
| LATENCY | P1 | Frontend | O | [F · 8dbbfc0](P1332_FREEZE.md) | Люди, один результат 1190 мс на AVD | Отдельная серия до релевантного userId с учётом debounce | 3.24 | NOT RUN |
| GPS | P1 | Интеграция | B | [U · 7f31d2e](P13_3_1_REPORT.md) | Нет проверки GPS и отказа на устройстве | DeviceFixTest + ручной город и место без координат без ложной метки | 3.17 | BLOCKED |
| LINK | P2 | Интеграция | B | [F · 8dbbfc0](P1332_FREEZE.md) | Верификация профиля по домену | ProfileQrLinksTest + открытие HTTPS извне при входе и без сессии | 3.20 | BLOCKED |
| START | P2 | Интеграция | E | [U · 3a69a5b](P13_3_1_REPORT.md) | SystemUI ANR и медленный API 30 без KVM | Сверить пакет, PID и холодный старт на Android 11 с ускорением | 3.25 | NOT RUN |
| PETDATA | P2 | Интеграция | B | [P · 67bc0be](P13_3_REPORT.md) | Наличие ассортимента стенда неизвестно | pets.test.ts и агрегаты импорта по хешам, сохранить снятые вещи | 3.19 | BLOCKED |
| PETUI | P2 | UI | O | [P · 67bc0be](P13_3_REPORT.md) | Посадка вещей и отправка общего кадра | PetAcceptanceTest и ShareImageTest, пять питомцев, экспорт и отмена | 3.19 | NOT RUN |
| TRAIN | P2 | UX | O | [U · 3a69a5b](P13_3_1_REPORT.md) | Первый запуск и отложенные решения после замены | Регистрация, «Позже», пропуск обучения, перезапуск, второй владелец | 3.05 | NOT RUN |
| SET | P2 | UX | O | [U · 3a69a5b](P13_3_1_REPORT.md) | Полный цикл диалогов набора на телефоне | Копия, редактирование, отмена, перезапуск, удаление в каталоге и меню | 3.11 | NOT RUN |
| PALETTE | P2 | UI | O | [P · 67bc0be](P13_3_REPORT.md) | Неактивные состояния на AMOLED | Обе действующие темы, контраст и читаемость формы на устройстве | 3.07 | NOT RUN |
| PHONE | P2 | UX | O | [U · 3a69a5b](P13_3_1_REPORT.md) | На телефоне не пройдены подборка с фото, статистика и заполненная лента | Сверить с API и вернуться из второй страницы обсуждений | 3.14 | NOT RUN |
| GROUPS | P1 | Frontend | R | [P · 67bc0be](P13_3_REPORT.md) | Общий ввод, три независимые группы | 503 пивоварен, сохранить пиво и места, повторить только сбой | 3.10 | NOT RUN |
| HOME | P2 | Frontend | R | [U · 7f31d2e](P13_3_1_REPORT.md) | Камера главной, город на аккаунт, список без GPS | ViewportTest, отменить радиус и сравнить область с исходной | 3.09 | NOT RUN |
| FAMILY | P2 | Интеграция | R | [U · 3a69a5b](P13_3_1_REPORT.md) | Семейство целиком, emptyGroups, поздние фасеты | style-families.test.ts и FilterDraftTest, 20 стилей, счётчик 51 → 25 | 3.11 | NOT RUN |
| SERVE | P1 | Интеграция | R | [U · 3a69a5b](P13_3_1_REPORT.md) | Порции и 078, старый клиент | menus.test.ts и MenuFilterTest, две порции, цена и наличие одной строки, TV показывает основную | 3.18 | NOT RUN |
| SOCIAL | P1 | Интеграция | R | [S · 8dbbfc0](P13_3_2_REPORT.md) | Приватность, ранжирование, пагинация и заявки | social.test.ts и FriendsEvidenceTest, закрыт → доступен → отзыв, сохранение после рестарта | 3.15 | NOT RUN |
| FEED | P2 | UX | R | [U · 3a69a5b](P13_3_1_REPORT.md) | Источники ленты и чужой курсор | organizations.test.ts, две страницы пивоварен и отклонение чужого курсора | 3.16 | NOT RUN |
| AUTH | P1 | Интеграция | R | [F · 8dbbfc0](P1332_FREEZE.md) | Коды, восстановление и смена сессии | accounts.test.ts и password-reset-code.test.ts, повтор и истечение | 3.05 | NOT RUN |
| ACL | P1 | Backend | R | [F · 8dbbfc0](P1332_FREEZE.md) | Права на фото, медиа, черновики | diary.test.ts и EditorOfflineTest, два владельца и отзыв | 3.06 | NOT RUN |
| API | P1 | Интеграция | R | [F · 8dbbfc0](P1332_FREEZE.md) | Схемы и совместимость контрактов | contract.test.ts, старое тело запроса, 429 и 503 без потери данных | 3.04 | NOT RUN |
| WRITE | P1 | Backend | R | [F · 8dbbfc0](P1332_FREEZE.md) | Чекин, временная позиция и перепривязка | catalog-enrichment.test.ts и diary.test.ts, один UUID и история | 3.13 | NOT RUN |
| STATS | P1 | Backend | R | [U · 3a69a5b](P13_3_1_REPORT.md) | §18, количество и уникальность, четверти и пустые месяцы | ProfileStatisticsTest и diary.test.ts, A/A/B, null и правка | 3.14 | NOT RUN |
| COIN | P2 | Backend | R | [F · 8dbbfc0](P1332_FREEZE.md) | Баланс и инвентарь | pets.test.ts, повтор покупки и недостаток средств | 3.19 | NOT RUN |
| AUX | P2 | UX | R | [U · 3a69a5b](P13_3_1_REPORT.md) | QR, уведомления, блокировки, справка и виджеты | ProfileQrTest, WidgetAcceptanceTest, HelpCenterAcceptanceTest, выход и смена аккаунта | 3.20 | NOT RUN |
| ADMIN | P1 | Backend | R | [F · 8dbbfc0](P1332_FREEZE.md) | Администратор, модерация и восстановление | admin-browser.mjs и runtime-check.mjs, роли и проверка после перезапуска | 3.21 | NOT RUN |
| BIZ | P1 | Интеграция | R | [F · 8dbbfc0](P1332_FREEZE.md) | Business, роли и публикация | business-browser.mjs, независимое чтение публичного снимка | 3.22 | NOT RUN |
| LINT | P3 | Frontend | R | [F · 8dbbfc0](P1332_FREEZE.md) | Lint, 58 предупреждений и 2 подсказки в двух CI | lintDebug, сравнить категории предупреждений и отсутствие ошибок | 3.07 | NOT RUN |

## Прослеживаемость П13.2

Сверены 65/65 идентификаторов, условий и статусов с приложением к плану. История — 56 PASS, 4 IN PROGRESS, 5 BLOCKED. Строки 0.1–0.5 фиксируют подготовку и историю, 0.3 не возобновляется. Все продуктовые маршруты также требуют 4.03 и 4.04. Подписанный p133 и обычный staging проверяются отдельно от M20.3.

| M | Условие | История | Канонические записи | Карточки плана | Кандидат |
|---|---|---|---|---|---|
| [0.1](P13_2_REQUIREMENTS_MATRIX.md#L7) | Найти интегрированную базу, сверить историю и локальные файлы, создать рабочую ветку | PASS | CI | 1.01 | архив |
| [0.2](P13_2_REQUIREMENTS_MATRIX.md#L8) | Изучить документацию и текущие реализации Android, backend, Admin, Business, данных и API, сверить итог P13.1 | PASS | VERSION | 1.02 | архив |
| [0.3](P13_2_REQUIREMENTS_MATRIX.md#L9) | Изучить актуальные сценарии Untappd и составить бэклог с доказательствами | PASS | архив | архив | архив |
| [0.4](P13_2_REQUIREMENTS_MATRIX.md#L10) | Запустить исходное приложение и снять все основные экраны в обеих темах | PASS | CI | 1.04 | архив |
| [0.5](P13_2_REQUIREMENTS_MATRIX.md#L11) | Измерить производительность и размер исходной сборки | PASS | PERF | 1.04 | архив |
| [1.1](P13_2_REQUIREMENTS_MATRIX.md#L12) | Светлая, тёмная и системная темы, графитово-зелёные поверхности, янтарь, отсутствие случайного фиолетового, контраст | PASS | KP-132-01 | 3.07 | NOT RUN |
| [1.2](P13_2_REQUIREMENTS_MATRIX.md#L13) | Крапивный фон, типографика, карточки, кнопки, переключатели, поля, иконки, скругления, отступы и области нажатия | PASS | KP-132-02 | 3.07 | NOT RUN |
| [1.3](P13_2_REQUIREMENTS_MATRIX.md#L14) | Умеренные обводки, компактные заголовки внутренних экранов, корректные системные панели | PASS | KP-132-02 | 3.07 | NOT RUN |
| [2.1](P13_2_REQUIREMENTS_MATRIX.md#L15) | Заметные чекин и сканер, последнее действие, места, друзья, события и достижения | PASS | KP-132-03, HOME | 3.09 | NOT RUN |
| [2.2](P13_2_REQUIREMENTS_MATRIX.md#L16) | Доступ к уведомлениям, настройкам, подпискам, без дублей и повторных загрузок | PASS | KP-132-10, AUX | 3.09 | NOT RUN |
| [3.1](P13_2_REQUIREMENTS_MATRIX.md#L17) | Шесть вкладок, включая «Моё пиво» и отдельного питомца | PASS | KP-132-04, KP-132-11 | 3.08 | NOT RUN |
| [3.2](P13_2_REQUIREMENTS_MATRIX.md#L18) | Позиция прокрутки, запросы и контекст между вкладками и вложенными экранами | PASS | KP-132-04, KP-132-09 | 3.08 | NOT RUN |
| [3.3](P13_2_REQUIREMENTS_MATRIX.md#L19) | Логичный системный и внутренний Back, без дублирующих действий и запросов | PASS | KP-132-04 | 3.08 | NOT RUN |
| [4.1](P13_2_REQUIREMENTS_MATRIX.md#L20) | Шапка, аватар, обложка, редактор, три закрепления, достижения и приглашение внизу | PASS | KP-132-14, KP-132-20 | 3.02 | NOT RUN |
| [4.2](P13_2_REQUIREMENTS_MATRIX.md#L21) | Счётчики, гистограмма, круговая диаграмма, периоды и переходы по показателям | PASS | STATS | 3.14 | NOT RUN |
| [4.3](P13_2_REQUIREMENTS_MATRIX.md#L22) | Пересчёт при создании/редактировании/удалении, повторные позиции, упаковки, часовые пояса, без рейтинга | PASS | STATS | 3.14 | NOT RUN |
| [5.1](P13_2_REQUIREMENTS_MATRIX.md#L23) | Debounce 300–400 мс, IME, отмена устаревших запросов | PASS | KP-132-05 | 3.10 | NOT RUN |
| [5.2](P13_2_REQUIREMENTS_MATRIX.md#L24) | Опечатки, транслит, раскладка, релевантность и пагинация | PASS | GROUPS | 3.10 | NOT RUN |
| [5.3](P13_2_REQUIREMENTS_MATRIX.md#L25) | Пиво, пивоварни, заведения, списки, сортировка, сохранённые фильтры | PASS | FAMILY | 3.11 | NOT RUN |
| [5.4](P13_2_REQUIREMENTS_MATRIX.md#L26) | Сохранение запроса и прокрутки, очистка истории и состояние без результатов | PASS | KP-132-05 | 3.10 | NOT RUN |
| [5.5](P13_2_REQUIREMENTS_MATRIX.md#L27) | Компактные карточки с метаданными, изображением или заглушкой, рейтинги при наличии | PASS | KP-132-15, KP-132-18 | 3.10 | NOT RUN |
| [5.6](P13_2_REQUIREMENTS_MATRIX.md#L28) | Сканер, фонарик, разрешения, неизвестный штрихкод | BLOCKED | SCAN | 3.12, 4.05 | BLOCKED |
| [6.1](P13_2_REQUIREMENTS_MATRIX.md#L29) | Фото, обязательные метаданные, общая и личная оценки, CTA на первом экране | PASS | GROUPS | 3.10 | NOT RUN |
| [6.2](P13_2_REQUIREMENTS_MATRIX.md#L30) | Отзывы, личная история, wishlist, упаковки, компактные служебные действия и источники | PASS | KP-132-15 | 3.10 | NOT RUN |
| [6.3](P13_2_REQUIREMENTS_MATRIX.md#L31) | Неизвестные значения и идентичность позиции | PASS | STATS | 3.14 | NOT RUN |
| [7.1](P13_2_REQUIREMENTS_MATRIX.md#L32) | Оценка 0,25 или без оценки, подача, фото, место, друзья, вкусы, приватность и доступная публикация | PASS | WRITE | 3.13 | NOT RUN |
| [7.2](P13_2_REQUIREMENTS_MATRIX.md#L33) | Двойное нажатие, офлайн, несколько фото, закрытие, восстановление черновика | PASS | KP-132-13 | 3.13 | NOT RUN |
| [7.3](P13_2_REQUIREMENTS_MATRIX.md#L34) | Временная позиция, модерация и перепривязка, отсутствие дублей, обновление статистики | PASS | WRITE | 3.13, 3.21 | NOT RUN |
| [7.4](P13_2_REQUIREMENTS_MATRIX.md#L35) | Скорость простого чекина после выбора позиции | PASS | PERF | 4.06 | NOT RUN |
| [8.1](P13_2_REQUIREMENTS_MATRIX.md#L36) | Лента и карточки, фото без визуального скачка, реакции, комментарии и уведомления | PASS | FEED | 3.16 | NOT RUN |
| [8.2](P13_2_REQUIREMENTS_MATRIX.md#L37) | Swipe-to-refresh, сохранение позиции, ошибка и повтор реакции | PASS | KP-132-06, KP-132-09 | 3.16 | NOT RUN |
| [8.3](P13_2_REQUIREMENTS_MATRIX.md#L38) | Дружба, подписки, заявки, блокировки, жалобы, отметки и приватность | PASS | SOCIAL | 3.15 | NOT RUN |
| [9.1](P13_2_REQUIREMENTS_MATRIX.md#L39) | Комната, композиция, анимация и пять питомцев со всеми доступными категориями | PASS | PETUI | 3.19 | NOT RUN |
| [9.2](P13_2_REQUIREMENTS_MATRIX.md#L40) | Гардероб, магазин, инвентарь, декор, предпросмотр, партнёрские награды, экспорт | PASS | PETDATA | 3.19 | NOT RUN |
| [9.3](P13_2_REQUIREMENTS_MATRIX.md#L41) | Атомарность покупок, баланс, сохранение инвентаря, повтор запроса | PASS | COIN | 3.19 | NOT RUN |
| [10.1](P13_2_REQUIREMENTS_MATRIX.md#L42) | MapKit, маркеры, кластеры, карта и список | BLOCKED | KP-132-07, GPS | 3.17, 4.05 | BLOCKED |
| [10.2](P13_2_REQUIREMENTS_MATRIX.md#L43) | Карточки, меню, события, город и радиус, разрешение и отказ, ручной выбор | PASS | SERVE | 3.18 | NOT RUN |
| [10.3](P13_2_REQUIREMENTS_MATRIX.md#L44) | Без интернета и ключа, различие обычных и партнёрских заведений | PASS | HOME | 3.17 | NOT RUN |
| [11.1](P13_2_REQUIREMENTS_MATRIX.md#L45) | Значки, размеры, прогресс, три статуса награды, подробности и закрепление до трёх | PASS | KP-132-17 | 3.14 | NOT RUN |
| [11.2](P13_2_REQUIREMENTS_MATRIX.md#L46) | Визуал и анимация получения достижения | PASS | KP-132-17 | 3.23 | NOT RUN |
| [12.1](P13_2_REQUIREMENTS_MATRIX.md#L47) | Группы настроек, поддержка, выход и удаление в отдельной секции | PASS | AUX | 3.20 | NOT RUN |
| [12.2](P13_2_REQUIREMENTS_MATRIX.md#L48) | Локальные и серверные параметры, перезапуск | PASS | AUX | 3.20 | NOT RUN |
| [13.1](P13_2_REQUIREMENTS_MATRIX.md#L49) | Приветствие, регистрация, 18+, согласия, валидация, подтверждение, вход, сброс и повтор кода | PASS | AUTH, TRAIN | 3.05 | NOT RUN |
| [13.2](P13_2_REQUIREMENTS_MATRIX.md#L50) | Клавиатура, сессия, смена аккаунта, выход и удаление | IN PROGRESS | KP-132-12, KP-132-20, TIME | 3.02, 3.06 | NOT RUN |
| [13.3](P13_2_REQUIREMENTS_MATRIX.md#L51) | Сенсорная анимация пива без задержки входа, ошибки без технических деталей | PASS | PERF | 3.25 | NOT RUN |
| [14.1](P13_2_REQUIREMENTS_MATRIX.md#L52) | Переходы, тактильная обратная связь, оценка, сохранение, чекин и питомец | IN PROGRESS | HAPTIC | 4.05 | BLOCKED |
| [14.2](P13_2_REQUIREMENTS_MATRIX.md#L53) | Уместные skeleton-загрузки и отсутствие искусственной задержки | PASS | KP-132-03 | 3.09 | NOT RUN |
| [15.1](P13_2_REQUIREMENTS_MATRIX.md#L54) | Первое использование, пусто, загрузка, медленная сеть, ошибка или отсутствие сети | PASS | API | 3.04 | NOT RUN |
| [15.2](P13_2_REQUIREMENTS_MATRIX.md#L55) | Отсутствие фото, отказ в разрешении, истёкшая сессия, удалённая карточка | PASS | ACL | 3.06 | NOT RUN |
| [16.1](P13_2_REQUIREMENTS_MATRIX.md#L56) | Запросы, Compose, память, изображения, основной поток, кэш и прокрутка | IN PROGRESS | PERF | 3.25, 4.06 | NOT RUN |
| [16.2](P13_2_REQUIREMENTS_MATRIX.md#L57) | Метрики запуска, вкладок, поиска, карточки, публикации и карты | IN PROGRESS | KP-132-16, LATENCY | 3.24, 4.06 | NOT RUN |
| [16.3](P13_2_REQUIREMENTS_MATRIX.md#L58) | Размер APK по ABI, сохранение ресурсов, сравнение до и после | PASS | VERSION | 4.08 | NOT RUN |
| [17.1](P13_2_REQUIREMENTS_MATRIX.md#L59) | 320, 360, 393, 412, 600+ dp в обеих темах, системный шрифт и длинные строки | PASS | KP-132-11 | 4.04 | NOT RUN |
| [17.2](P13_2_REQUIREMENTS_MATRIX.md#L60) | Клавиатура, жесты, три кнопки, доступность, области нажатия и семантика | BLOCKED | TALK | 4.04 | BLOCKED |
| [18.1](P13_2_REQUIREMENTS_MATRIX.md#L61) | Общий стиль, навигация, мобильная адаптация, таблицы, фильтры, формы и ошибки | PASS | BIZ | 3.23 | NOT RUN |
| [18.2](P13_2_REQUIREMENTS_MATRIX.md#L62) | Каталог, модерация, пользователи, заведения, жалобы и доступы Admin | PASS | ADMIN | 3.21 | NOT RUN |
| [18.3](P13_2_REQUIREMENTS_MATRIX.md#L63) | Меню, QR, аналитика, бизнес-инструменты и доступы Business | PASS | BIZ | 3.22 | NOT RUN |
| [19.1](P13_2_REQUIREMENTS_MATRIX.md#L64) | API, миграции, обновление, сохранность данных, офлайн-черновики и повтор синхронизации | PASS | LOCK, KP-132-13 | 3.03, 3.13 | NOT RUN |
| [19.2](P13_2_REQUIREMENTS_MATRIX.md#L65) | Изоляция, приватность фото и публикаций, блокировки и жалобы | PASS | ACL | 3.06 | NOT RUN |
| [19.3](P13_2_REQUIREMENTS_MATRIX.md#L66) | Повторы, конкуренция, баланс, инвентарь, восстановление, отмена, секреты | PASS | COIN | 3.19, 4.01 | NOT RUN |
| [20.1](P13_2_REQUIREMENTS_MATRIX.md#L67) | Полные тесты backend, JVM, Android instrumentation, lint, сборка, Admin и Business | PASS | TIME, SKIP | 4.01, 4.02 | NOT RUN |
| [20.2](P13_2_REQUIREMENTS_MATRIX.md#L68) | Release APK по ABI и AAB, подпись, SHA-256, установка и функции в Release | BLOCKED | VERSION | 4.08 | BLOCKED |
| [20.3](P13_2_REQUIREMENTS_MATRIX.md#L69) | Обновление рабочего APK с сохранением данных | BLOCKED | KP-132-08 | 4.08 | BLOCKED |
| [20.4](P13_2_REQUIREMENTS_MATRIX.md#L70) | Итоговые скриншоты, BEFORE/AFTER, повторный просмотр и исправление регрессий | PASS | PALETTE | 4.04, 4.09 | NOT RUN |
| [20.5](P13_2_REQUIREMENTS_MATRIX.md#L71) | Отчёты и контрольные суммы артефактов, критерии готовности | PASS | CI | 4.10 | NOT RUN |

## Остальные соответствия

П12.7 проверена целиком. Из 40 строк шесть BLOCKED и одна IMPLEMENTED, NOT TESTED. Открытые D5.2, D6.2, D8.1, D8.2, D8.7 и D8.9 распределены выше по фактической строке. Локальные PASS с такими же номерами относятся к другим проверкам. Отдельная [D3, WidgetKit](../p12/P12_7_MATRIX.md#L20) остаётся BLOCKED для iOS вне текущей заморозки. Остальные строки — история в исходной матрице, включая импорт, сети, отчёты, обучение и виджеты.

[QA_TEST_PLAN на 2405380](../QA_TEST_PLAN.md) задаёт дополнительные связи с E2E. A23 сверять по пяти фактическим вкладкам и дополнительному входу через профиль. Исторический пункт M3.1 с шестью вкладками изменён в 09ba898. См. [карту действий](P1332_ACTIONS.md). A31–A43 относятся к обязательному будущему клиенту iOS и не входят в знаменатель этой версии.

| A | Наблюдения по порядку, по одному на ID |
|---|---|
| A1–A10 | AUTH, WRITE, WRITE, STATS, SOCIAL, ACL, KP-132-15, KP-132-17, SCAN, KP-132-07 |
| A11–A20 | ADMIN, AUTH, STATS, STATS, KP-132-20, KP-132-07, GPS, HOME, ADMIN, STAND |
| A21–A30 | SCAN, KP-132-01, KP-132-04, KP-132-03, PERF, PERF, PERF, PERF, KP-132-11, API |

Вне текущего продукта остаются новые типы напитков, неподтверждённые атрибуты состава и награды конкретного напитка, глобальная цена, номер крана, вложенные подгруппы, отдельное «избранное» сверх существующих подборок, новые тарифы и новые варианты палитры. Для них нет подтверждённого источника данных или решения владельца о включении. См. [границы П13.3.1](P13_3_1_REPORT.md#L60). Права на данные и MapKit, юридические документы, эксплуатация и разрешение выпуска остаются условиями 4.10.
