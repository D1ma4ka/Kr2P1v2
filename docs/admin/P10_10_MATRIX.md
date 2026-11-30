# Матрица выполнения P10.10

Статусы отражают проверенный результат для конкретной строки исходного ТЗ. PASS обозначает реализованный и проверенный критерий, FAIL — обнаруженное расхождение в проверке, BLOCKED — внешнюю зависимость, NOT IMPLEMENTED — открытое требование. Для рабочего окружения и приёмки владельцем нужна отдельная проверка. [ТЗ](P10_10_REQUIREMENTS.md) · [Доказательства](../../KRAPIVA_P10_10_REPORT.md)

## 0. Подготовка и восстановление контекста

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L15](P10_10_REQUIREMENTS.md#L15) | AGENTS.md. | PASS |
| [L16](P10_10_REQUIREMENTS.md#L16) | README.md. | PASS |
| [L17](P10_10_REQUIREMENTS.md#L17) | CODEX_RECOVERY.md. | PASS |
| [L18](P10_10_REQUIREMENTS.md#L18) | KRAPIVA_RELEASE_READINESS.md. | PASS |
| [L19](P10_10_REQUIREMENTS.md#L19) | KRAPIVA_P10_8_REPORT.md. | PASS |
| [L20](P10_10_REQUIREMENTS.md#L20) | KRAPIVA_P10_9_REPORT.md. | PASS |
| [L21](P10_10_REQUIREMENTS.md#L21) | docs/p10/P10_9_BUSINESS_HANDOFF.md. | PASS |
| [L22](P10_10_REQUIREMENTS.md#L22) | Актуальную архитектуру backend, Android и PostgreSQL. | PASS |
| [L23](P10_10_REQUIREMENTS.md#L23) | Существующие API, административные механизмы, миграции и тесты. | PASS |
| [L24](P10_10_REQUIREMENTS.md#L24) | Последние коммиты и состояние веток GitHub. | PASS |
| [L26](P10_10_REQUIREMENTS.md#L26) | Если какой-либо документ отсутствует, явно зафиксируй это. | NOT IMPLEMENTED |
| [L28](P10_10_REQUIREMENTS.md#L28) | Начинай разработку с завершенной и проверенной версии P10.9. | PASS |
| [L30](P10_10_REQUIREMENTS.md#L30) | Создай отдельную ветку `p10/admin-panel`. | PASS |
| [L32](P10_10_REQUIREMENTS.md#L32) | Проведи аудит существующих административных API и инструментов. Не создавай дублирующие системы управления. | PASS |

## 1. Архитектура административной панели

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L36](P10_10_REQUIREMENTS.md#L36) | KraPiva Admin должна представлять собой отдельное адаптивное веб-приложение, доступное через браузер. | PASS |
| [L40](P10_10_REQUIREMENTS.md#L40) | Работа на Windows, macOS, Android и iOS через браузер. | PASS |
| [L41](P10_10_REQUIREMENTS.md#L41) | Единый backend с основным приложением KraPiva. | PASS |
| [L42](P10_10_REQUIREMENTS.md#L42) | Единая база данных. | PASS |
| [L43](P10_10_REQUIREMENTS.md#L43) | Отдельный административный интерфейс. | PASS |
| [L44](P10_10_REQUIREMENTS.md#L44) | Защищенные административные API. | PASS |
| [L45](P10_10_REQUIREMENTS.md#L45) | Разграничение прав доступа. | PASS |
| [L46](P10_10_REQUIREMENTS.md#L46) | Возможность дальнейшего расширения. | PASS |
| [L47](P10_10_REQUIREMENTS.md#L47) | Подготовка к развертыванию на отдельном поддомене. | PASS |
| [L48](P10_10_REQUIREMENTS.md#L48) | Возможность локального запуска через существующую инфраструктуру Docker Compose. | PASS |
| [L50](P10_10_REQUIREMENTS.md#L50) | Не создавай отдельную копию основной базы данных для административной панели. | PASS |
| [L52](P10_10_REQUIREMENTS.md#L52) | Выбери современный, легковесный и поддерживаемый frontend-стек с учетом текущей архитектуры проекта. | PASS |
| [L54](P10_10_REQUIREMENTS.md#L54) | Не усложняй систему микросервисами без объективной необходимости. | PASS |
| [L56](P10_10_REQUIREMENTS.md#L56) | Не подключай платные библиотеки, сервисы и подписки. | PASS |

## 2. Авторизация и безопасность

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L60](P10_10_REQUIREMENTS.md#L60) | Это критически важная часть проекта. | NOT IMPLEMENTED |
| [L62](P10_10_REQUIREMENTS.md#L62) | Предусмотри отдельный защищенный вход для администраторов. | PASS |
| [L64](P10_10_REQUIREMENTS.md#L64) | Обычные пользователи KraPiva не должны иметь доступа к административным функциям. | PASS |
| [L70](P10_10_REQUIREMENTS.md#L70) | Полное управление платформой. | NOT IMPLEMENTED |
| [L71](P10_10_REQUIREMENTS.md#L71) | Назначение административных ролей. | PASS |
| [L72](P10_10_REQUIREMENTS.md#L72) | Управление критическими настройками. | NOT IMPLEMENTED |
| [L73](P10_10_REQUIREMENTS.md#L73) | Просмотр журнала административных операций. | PASS |
| [L77](P10_10_REQUIREMENTS.md#L77) | Управление пользователями. | NOT IMPLEMENTED |
| [L78](P10_10_REQUIREMENTS.md#L78) | Каталогом. | NOT IMPLEMENTED |
| [L79](P10_10_REQUIREMENTS.md#L79) | Организациями. | NOT IMPLEMENTED |
| [L80](P10_10_REQUIREMENTS.md#L80) | Событиями. | NOT IMPLEMENTED |
| [L81](P10_10_REQUIREMENTS.md#L81) | Медалями. | NOT IMPLEMENTED |
| [L82](P10_10_REQUIREMENTS.md#L82) | Предметами питомцев. | NOT IMPLEMENTED |
| [L86](P10_10_REQUIREMENTS.md#L86) | Работа с жалобами. | NOT IMPLEMENTED |
| [L87](P10_10_REQUIREMENTS.md#L87) | Пользовательским контентом. | NOT IMPLEMENTED |
| [L88](P10_10_REQUIREMENTS.md#L88) | Предложениями исправлений. | NOT IMPLEMENTED |
| [L89](P10_10_REQUIREMENTS.md#L89) | Ограничениями аккаунтов в пределах назначенных полномочий. | NOT IMPLEMENTED |
| [L93](P10_10_REQUIREMENTS.md#L93) | Каталог. | NOT IMPLEMENTED |
| [L94](P10_10_REQUIREMENTS.md#L94) | Пивоварни. | NOT IMPLEMENTED |
| [L95](P10_10_REQUIREMENTS.md#L95) | Заведения. | NOT IMPLEMENTED |
| [L96](P10_10_REQUIREMENTS.md#L96) | Мероприятия. | NOT IMPLEMENTED |
| [L97](P10_10_REQUIREMENTS.md#L97) | Графические материалы. | NOT IMPLEMENTED |
| [L101](P10_10_REQUIREMENTS.md#L101) | Доступ к разрешенным агрегированным показателям без возможности изменять данные. | PASS |
| [L103](P10_10_REQUIREMENTS.md#L103) | Предусмотреть расширение набора ролей и разрешений. | PASS |
| [L107](P10_10_REQUIREMENTS.md#L107) | Серверную проверку полномочий для каждой операции. | PASS |
| [L108](P10_10_REQUIREMENTS.md#L108) | Двухфакторную аутентификацию для административных аккаунтов. | PASS |
| [L109](P10_10_REQUIREMENTS.md#L109) | Безопасное создание первого Super Admin. | PASS |
| [L110](P10_10_REQUIREMENTS.md#L110) | Ограничение попыток входа. | PASS |
| [L111](P10_10_REQUIREMENTS.md#L111) | Защищенные сессии с ограниченным сроком действия. | PASS |
| [L112](P10_10_REQUIREMENTS.md#L112) | Отзыв административных сессий. | PASS |
| [L113](P10_10_REQUIREMENTS.md#L113) | Защиту от CSRF, XSS, SQL Injection и обхода прав доступа. | PASS |
| [L114](P10_10_REQUIREMENTS.md#L114) | Повторное подтверждение личности перед критическими операциями. | PASS |
| [L115](P10_10_REQUIREMENTS.md#L115) | Журнал входов и административных действий. | PASS |
| [L117](P10_10_REQUIREMENTS.md#L117) | Не создавать универсальный пароль администратора. | PASS |
| [L119](P10_10_REQUIREMENTS.md#L119) | Не хранить секреты в GitHub. | PASS |
| [L121](P10_10_REQUIREMENTS.md#L121) | Не позволять администратору просматривать пароли, коды подтверждения, токены авторизации и другие секреты пользователей. | PASS |
| [L123](P10_10_REQUIREMENTS.md#L123) | Не допускать самостоятельного повышения пользователем или администратором своей роли. | PASS |
| [L125](P10_10_REQUIREMENTS.md#L125) | Проверить невозможность обхода ограничений через прямые запросы к API. | PASS |

## 3. Главная страница — Dashboard

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L129](P10_10_REQUIREMENTS.md#L129) | Создай информативную, но не перегруженную главную страницу. | PASS |
| [L135](P10_10_REQUIREMENTS.md#L135) | Общее количество зарегистрированных аккаунтов. | PASS |
| [L136](P10_10_REQUIREMENTS.md#L136) | Новые регистрации. | PASS |
| [L137](P10_10_REQUIREMENTS.md#L137) | Активные пользователи за сутки, неделю и месяц. | NOT IMPLEMENTED |
| [L138](P10_10_REQUIREMENTS.md#L138) | Количество возвращающихся пользователей. | NOT IMPLEMENTED |
| [L139](P10_10_REQUIREMENTS.md#L139) | Удержание D1, D7 и D30 при наличии достаточной истории. | NOT IMPLEMENTED |
| [L140](P10_10_REQUIREMENTS.md#L140) | Количество заблокированных и удаленных аккаунтов. | NOT IMPLEMENTED |
| [L144](P10_10_REQUIREMENTS.md#L144) | Количество позиций. | PASS |
| [L145](P10_10_REQUIREMENTS.md#L145) | Количество пивоварен. | PASS |
| [L146](P10_10_REQUIREMENTS.md#L146) | Количество заведений. | PASS |
| [L147](P10_10_REQUIREMENTS.md#L147) | Количество зарегистрированных штрихкодов. | NOT IMPLEMENTED |
| [L148](P10_10_REQUIREMENTS.md#L148) | Количество карточек без изображений. | NOT IMPLEMENTED |
| [L149](P10_10_REQUIREMENTS.md#L149) | Количество потенциальных дублей. | NOT IMPLEMENTED |
| [L150](P10_10_REQUIREMENTS.md#L150) | Количество предложений исправлений. | PASS |
| [L154](P10_10_REQUIREMENTS.md#L154) | Количество опубликованных чекинов. | PASS |
| [L155](P10_10_REQUIREMENTS.md#L155) | Комментарии. | NOT IMPLEMENTED |
| [L156](P10_10_REQUIREMENTS.md#L156) | Реакции. | NOT IMPLEMENTED |
| [L157](P10_10_REQUIREMENTS.md#L157) | Новые дружеские связи. | NOT IMPLEMENTED |
| [L158](P10_10_REQUIREMENTS.md#L158) | Подписки на бары и пивоварни. | NOT IMPLEMENTED |
| [L159](P10_10_REQUIREMENTS.md#L159) | Приглашения и регистрации по приглашениям при наличии соответствующих данных. | NOT IMPLEMENTED |
| [L163](P10_10_REQUIREMENTS.md#L163) | Количество созданных питомцев. | PASS |
| [L164](P10_10_REQUIREMENTS.md#L164) | Распределение по пяти персонажам. | NOT IMPLEMENTED |
| [L165](P10_10_REQUIREMENTS.md#L165) | Популярность одежды и аксессуаров. | NOT IMPLEMENTED |
| [L166](P10_10_REQUIREMENTS.md#L166) | Популярность предметов интерьера. | NOT IMPLEMENTED |
| [L167](P10_10_REQUIREMENTS.md#L167) | Начисленные и потраченные KrapiCoin. | NOT IMPLEMENTED |
| [L168](P10_10_REQUIREMENTS.md#L168) | Количество активных пользователей модуля питомца. | NOT IMPLEMENTED |
| [L172](P10_10_REQUIREMENTS.md#L172) | Новые жалобы. | NOT IMPLEMENTED |
| [L173](P10_10_REQUIREMENTS.md#L173) | Предложения исправлений. | NOT IMPLEMENTED |
| [L174](P10_10_REQUIREMENTS.md#L174) | Количество необработанных обращений. | NOT IMPLEMENTED |
| [L175](P10_10_REQUIREMENTS.md#L175) | Среднее время рассмотрения. | NOT IMPLEMENTED |
| [L179](P10_10_REQUIREMENTS.md#L179) | Статус API. | PASS |
| [L180](P10_10_REQUIREMENTS.md#L180) | Статус базы данных. | PASS |
| [L181](P10_10_REQUIREMENTS.md#L181) | Доступность хранилища. | PASS |
| [L182](P10_10_REQUIREMENTS.md#L182) | Статус фоновых задач. | NOT IMPLEMENTED |
| [L183](P10_10_REQUIREMENTS.md#L183) | Последние ошибки в обезличенном виде. | NOT IMPLEMENTED |
| [L184](P10_10_REQUIREMENTS.md#L184) | Версия приложения и сервера. | NOT IMPLEMENTED |
| [L186](P10_10_REQUIREMENTS.md#L186) | Предусмотреть фильтрацию по периоду. | PASS |
| [L188](P10_10_REQUIREMENTS.md#L188) | Не использовать фиктивную статистику. | PASS |
| [L190](P10_10_REQUIREMENTS.md#L190) | Если необходимые данные пока не собираются, реализовать минимально необходимый механизм сбора с соблюдением конфиденциальности либо обозначить показатель как недоступный. | NOT IMPLEMENTED |

## 4. Управление пользователями

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L194](P10_10_REQUIREMENTS.md#L194) | Создай раздел «Пользователи». | NOT IMPLEMENTED |
| [L200](P10_10_REQUIREMENTS.md#L200) | Поиск по имени, никнейму, ID и электронной почте для уполномоченных ролей. | NOT IMPLEMENTED |
| [L201](P10_10_REQUIREMENTS.md#L201) | Фильтры. | NOT IMPLEMENTED |
| [L202](P10_10_REQUIREMENTS.md#L202) | Сортировку. | NOT IMPLEMENTED |
| [L203](P10_10_REQUIREMENTS.md#L203) | Пагинацию. | PASS |
| [L204](P10_10_REQUIREMENTS.md#L204) | Дату регистрации. | NOT IMPLEMENTED |
| [L205](P10_10_REQUIREMENTS.md#L205) | Последнюю активность. | NOT IMPLEMENTED |
| [L206](P10_10_REQUIREMENTS.md#L206) | Статус аккаунта. | PASS |
| [L207](P10_10_REQUIREMENTS.md#L207) | Статус подтверждения почты. | NOT IMPLEMENTED |
| [L213](P10_10_REQUIREMENTS.md#L213) | ID. | PASS |
| [L214](P10_10_REQUIREMENTS.md#L214) | Никнейм. | PASS |
| [L215](P10_10_REQUIREMENTS.md#L215) | Имя. | PASS |
| [L216](P10_10_REQUIREMENTS.md#L216) | Аватар. | NOT IMPLEMENTED |
| [L217](P10_10_REQUIREMENTS.md#L217) | Статус аккаунта. | PASS |
| [L218](P10_10_REQUIREMENTS.md#L218) | Дату регистрации. | NOT IMPLEMENTED |
| [L219](P10_10_REQUIREMENTS.md#L219) | Социальную активность. | NOT IMPLEMENTED |
| [L220](P10_10_REQUIREMENTS.md#L220) | Историю нарушений. | NOT IMPLEMENTED |
| [L221](P10_10_REQUIREMENTS.md#L221) | Жалобы. | NOT IMPLEMENTED |
| [L222](P10_10_REQUIREMENTS.md#L222) | Питомца. | NOT IMPLEMENTED |
| [L223](P10_10_REQUIREMENTS.md#L223) | Баланс KrapiCoin. | NOT IMPLEMENTED |
| [L224](P10_10_REQUIREMENTS.md#L224) | Историю административных действий. | NOT IMPLEMENTED |
| [L226](P10_10_REQUIREMENTS.md#L226) | Персональные данные должны быть доступны только ролям, которым они необходимы. | NOT IMPLEMENTED |
| [L230](P10_10_REQUIREMENTS.md#L230) | Вынести предупреждение. | NOT IMPLEMENTED |
| [L231](P10_10_REQUIREMENTS.md#L231) | Временно ограничить аккаунт. | NOT IMPLEMENTED |
| [L232](P10_10_REQUIREMENTS.md#L232) | Заблокировать аккаунт с указанием причины. | NOT IMPLEMENTED |
| [L233](P10_10_REQUIREMENTS.md#L233) | Разблокировать аккаунт. | NOT IMPLEMENTED |
| [L234](P10_10_REQUIREMENTS.md#L234) | Ограничить публикацию контента. | NOT IMPLEMENTED |
| [L235](P10_10_REQUIREMENTS.md#L235) | Отозвать активные сессии. | NOT IMPLEMENTED |
| [L236](P10_10_REQUIREMENTS.md#L236) | Рассмотреть запрос на удаление аккаунта. | NOT IMPLEMENTED |
| [L237](P10_10_REQUIREMENTS.md#L237) | Просмотреть статус процедуры удаления. | NOT IMPLEMENTED |
| [L239](P10_10_REQUIREMENTS.md#L239) | Не добавлять скрытый вход в аккаунт пользователя от его имени. | PASS |
| [L241](P10_10_REQUIREMENTS.md#L241) | Не разрешать незаметное изменение пользовательских оценок, комментариев и персональной статистики. | PASS |
| [L243](P10_10_REQUIREMENTS.md#L243) | Персональная блокировка между пользователями и административная блокировка аккаунта должны оставаться разными механизмами. | PASS |

## 5. Управление каталогом пива

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L247](P10_10_REQUIREMENTS.md#L247) | Создай полноценный инструмент управления каталогом. | NOT IMPLEMENTED |
| [L253](P10_10_REQUIREMENTS.md#L253) | Создавать позиции. | NOT IMPLEMENTED |
| [L254](P10_10_REQUIREMENTS.md#L254) | Редактировать позиции. | NOT IMPLEMENTED |
| [L255](P10_10_REQUIREMENTS.md#L255) | Архивировать позиции. | NOT IMPLEMENTED |
| [L256](P10_10_REQUIREMENTS.md#L256) | Добавлять изображения. | NOT IMPLEMENTED |
| [L257](P10_10_REQUIREMENTS.md#L257) | Изменять названия. | NOT IMPLEMENTED |
| [L258](P10_10_REQUIREMENTS.md#L258) | Указывать пивоварню. | NOT IMPLEMENTED |
| [L259](P10_10_REQUIREMENTS.md#L259) | Указывать стиль. | NOT IMPLEMENTED |
| [L260](P10_10_REQUIREMENTS.md#L260) | Указывать ABV и IBU. | NOT IMPLEMENTED |
| [L261](P10_10_REQUIREMENTS.md#L261) | Добавлять описание. | NOT IMPLEMENTED |
| [L262](P10_10_REQUIREMENTS.md#L262) | Указывать объем. | NOT IMPLEMENTED |
| [L263](P10_10_REQUIREMENTS.md#L263) | Указывать тип упаковки. | NOT IMPLEMENTED |
| [L264](P10_10_REQUIREMENTS.md#L264) | Добавлять и исправлять штрихкоды. | NOT IMPLEMENTED |
| [L265](P10_10_REQUIREMENTS.md#L265) | Указывать источники информации. | NOT IMPLEMENTED |
| [L266](P10_10_REQUIREMENTS.md#L266) | Просматривать историю изменений. | NOT IMPLEMENTED |
| [L268](P10_10_REQUIREMENTS.md#L268) | Сохранить утвержденный принцип KraPiva: разные варианты упаковки одного пива могут быть отдельными позициями каталога. | PASS |
| [L270](P10_10_REQUIREMENTS.md#L270) | Не объединять позиции только на основании одинакового названия. | PASS |
| [L276](P10_10_REQUIREMENTS.md#L276) | Названия. | NOT IMPLEMENTED |
| [L277](P10_10_REQUIREMENTS.md#L277) | Пивоварни. | NOT IMPLEMENTED |
| [L278](P10_10_REQUIREMENTS.md#L278) | Стиля. | NOT IMPLEMENTED |
| [L279](P10_10_REQUIREMENTS.md#L279) | Крепости. | NOT IMPLEMENTED |
| [L280](P10_10_REQUIREMENTS.md#L280) | Штрихкода. | NOT IMPLEMENTED |
| [L281](P10_10_REQUIREMENTS.md#L281) | Объема. | NOT IMPLEMENTED |
| [L282](P10_10_REQUIREMENTS.md#L282) | Упаковки. | NOT IMPLEMENTED |
| [L284](P10_10_REQUIREMENTS.md#L284) | Объединение должно происходить только после подтверждения уполномоченным администратором. | NOT IMPLEMENTED |
| [L286](P10_10_REQUIREMENTS.md#L286) | Перед объединением показывать затрагиваемые данные. | NOT IMPLEMENTED |
| [L288](P10_10_REQUIREMENTS.md#L288) | Сохранять связанные чекины, оценки, коллекции и другие пользовательские данные. | NOT IMPLEMENTED |
| [L290](P10_10_REQUIREMENTS.md#L290) | Предусмотреть журнал объединения и контролируемое восстановление ошибочно объединенных записей. | NOT IMPLEMENTED |
| [L294](P10_10_REQUIREMENTS.md#L294) | Подготовить инструмент загрузки большого каталога через CSV и, при возможности использования безопасных библиотек, XLSX. | NOT IMPLEMENTED |
| [L296](P10_10_REQUIREMENTS.md#L296) | Поддержать импорт не менее 10 000 позиций. | NOT IMPLEMENTED |
| [L300](P10_10_REQUIREMENTS.md#L300) | Скачивание шаблона. | NOT IMPLEMENTED |
| [L301](P10_10_REQUIREMENTS.md#L301) | Загрузку файла. | NOT IMPLEMENTED |
| [L302](P10_10_REQUIREMENTS.md#L302) | Сопоставление столбцов. | NOT IMPLEMENTED |
| [L303](P10_10_REQUIREMENTS.md#L303) | Предварительную проверку. | NOT IMPLEMENTED |
| [L304](P10_10_REQUIREMENTS.md#L304) | Dry run без изменения основной базы. | NOT IMPLEMENTED |
| [L305](P10_10_REQUIREMENTS.md#L305) | Обнаружение дублей. | NOT IMPLEMENTED |
| [L306](P10_10_REQUIREMENTS.md#L306) | Проверку штрихкодов. | NOT IMPLEMENTED |
| [L307](P10_10_REQUIREMENTS.md#L307) | Проверку обязательных полей. | NOT IMPLEMENTED |
| [L308](P10_10_REQUIREMENTS.md#L308) | Отчет об ошибках. | NOT IMPLEMENTED |
| [L309](P10_10_REQUIREMENTS.md#L309) | Прогресс импорта. | NOT IMPLEMENTED |
| [L310](P10_10_REQUIREMENTS.md#L310) | Повторный безопасный запуск. | NOT IMPLEMENTED |
| [L311](P10_10_REQUIREMENTS.md#L311) | Отмену или контролируемый откат импорта. | NOT IMPLEMENTED |
| [L312](P10_10_REQUIREMENTS.md#L312) | Экспорт ошибочных строк. | NOT IMPLEMENTED |
| [L314](P10_10_REQUIREMENTS.md#L314) | Не загружать автоматически данные из сторонних источников без подтверждения прав на их использование. | PASS |
| [L316](P10_10_REQUIREMENTS.md#L316) | Подготовить архитектуру для будущего автоматизированного наполнения каталога. | NOT IMPLEMENTED |

## 6. Управление пивоварнями

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L320](P10_10_REQUIREMENTS.md#L320) | Создай раздел «Пивоварни». | NOT IMPLEMENTED |
| [L324](P10_10_REQUIREMENTS.md#L324) | Создание и редактирование карточек. | NOT IMPLEMENTED |
| [L325](P10_10_REQUIREMENTS.md#L325) | Название. | NOT IMPLEMENTED |
| [L326](P10_10_REQUIREMENTS.md#L326) | Логотип. | NOT IMPLEMENTED |
| [L327](P10_10_REQUIREMENTS.md#L327) | Описание. | NOT IMPLEMENTED |
| [L328](P10_10_REQUIREMENTS.md#L328) | Страна. | NOT IMPLEMENTED |
| [L329](P10_10_REQUIREMENTS.md#L329) | Город. | NOT IMPLEMENTED |
| [L330](P10_10_REQUIREMENTS.md#L330) | Адрес. | NOT IMPLEMENTED |
| [L331](P10_10_REQUIREMENTS.md#L331) | Сайт. | NOT IMPLEMENTED |
| [L332](P10_10_REQUIREMENTS.md#L332) | Социальные сети. | NOT IMPLEMENTED |
| [L333](P10_10_REQUIREMENTS.md#L333) | Связанные позиции каталога. | NOT IMPLEMENTED |
| [L334](P10_10_REQUIREMENTS.md#L334) | Связанные мероприятия. | NOT IMPLEMENTED |
| [L335](P10_10_REQUIREMENTS.md#L335) | Количество подписчиков. | NOT IMPLEMENTED |
| [L336](P10_10_REQUIREMENTS.md#L336) | Агрегированный рейтинг. | NOT IMPLEMENTED |
| [L337](P10_10_REQUIREMENTS.md#L337) | Статус организации. | NOT IMPLEMENTED |
| [L338](P10_10_REQUIREMENTS.md#L338) | История изменений. | NOT IMPLEMENTED |
| [L342](P10_10_REQUIREMENTS.md#L342) | Обычная карточка каталога. | NOT IMPLEMENTED |
| [L343](P10_10_REQUIREMENTS.md#L343) | Ожидает подтверждения. | NOT IMPLEMENTED |
| [L344](P10_10_REQUIREMENTS.md#L344) | Подтвержденная организация. | NOT IMPLEMENTED |
| [L345](P10_10_REQUIREMENTS.md#L345) | Архивная организация. | NOT IMPLEMENTED |
| [L347](P10_10_REQUIREMENTS.md#L347) | Не предоставлять права управления пивоварней только на основании изменения ее статуса. | PASS |
| [L349](P10_10_REQUIREMENTS.md#L349) | Будущая верификация бизнеса должна отдельно подтверждать полномочия владельца или представителя. | PASS |

## 7. Управление барами и заведениями

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L353](P10_10_REQUIREMENTS.md#L353) | Создай раздел «Заведения». | NOT IMPLEMENTED |
| [L357](P10_10_REQUIREMENTS.md#L357) | Создание и редактирование карточек. | NOT IMPLEMENTED |
| [L358](P10_10_REQUIREMENTS.md#L358) | Название. | NOT IMPLEMENTED |
| [L359](P10_10_REQUIREMENTS.md#L359) | Фотографии. | NOT IMPLEMENTED |
| [L360](P10_10_REQUIREMENTS.md#L360) | Тип заведения. | NOT IMPLEMENTED |
| [L361](P10_10_REQUIREMENTS.md#L361) | Адрес. | NOT IMPLEMENTED |
| [L362](P10_10_REQUIREMENTS.md#L362) | Город. | NOT IMPLEMENTED |
| [L363](P10_10_REQUIREMENTS.md#L363) | Координаты. | NOT IMPLEMENTED |
| [L364](P10_10_REQUIREMENTS.md#L364) | Время работы. | NOT IMPLEMENTED |
| [L365](P10_10_REQUIREMENTS.md#L365) | Контактные данные. | NOT IMPLEMENTED |
| [L366](P10_10_REQUIREMENTS.md#L366) | Социальные сети. | NOT IMPLEMENTED |
| [L367](P10_10_REQUIREMENTS.md#L367) | Описание. | NOT IMPLEMENTED |
| [L368](P10_10_REQUIREMENTS.md#L368) | Меню. | NOT IMPLEMENTED |
| [L369](P10_10_REQUIREMENTS.md#L369) | События. | NOT IMPLEMENTED |
| [L370](P10_10_REQUIREMENTS.md#L370) | Количество подписчиков. | NOT IMPLEMENTED |
| [L371](P10_10_REQUIREMENTS.md#L371) | Агрегированные оценки. | NOT IMPLEMENTED |
| [L372](P10_10_REQUIREMENTS.md#L372) | Статус работы заведения. | NOT IMPLEMENTED |
| [L373](P10_10_REQUIREMENTS.md#L373) | Статус подтверждения бизнеса. | NOT IMPLEMENTED |
| [L375](P10_10_REQUIREMENTS.md#L375) | Добавить возможность выбора координат через карту при наличии действующего лицензированного картографического сервиса. | BLOCKED |
| [L377](P10_10_REQUIREMENTS.md#L377) | Если ключ отсутствует, использовать ручной ввод координат и не имитировать доступную карту. | NOT IMPLEMENTED |
| [L383](P10_10_REQUIREMENTS.md#L383) | Добавлять позиции из общего каталога. | NOT IMPLEMENTED |
| [L384](P10_10_REQUIREMENTS.md#L384) | Указывать наличие. | NOT IMPLEMENTED |
| [L385](P10_10_REQUIREMENTS.md#L385) | Указывать объем подачи. | NOT IMPLEMENTED |
| [L386](P10_10_REQUIREMENTS.md#L386) | Указывать цену при необходимости. | NOT IMPLEMENTED |
| [L387](P10_10_REQUIREMENTS.md#L387) | Обновлять меню. | NOT IMPLEMENTED |
| [L388](P10_10_REQUIREMENTS.md#L388) | Архивировать отсутствующие позиции. | NOT IMPLEMENTED |
| [L389](P10_10_REQUIREMENTS.md#L389) | Просматривать дату последнего обновления. | NOT IMPLEMENTED |
| [L391](P10_10_REQUIREMENTS.md#L391) | В будущем управление меню будет передано подтвержденным представителям заведений через KraPiva for Business. | NOT IMPLEMENTED |

## 8. Модерация

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L395](P10_10_REQUIREMENTS.md#L395) | Создай единый центр модерации. | NOT IMPLEMENTED |
| [L399](P10_10_REQUIREMENTS.md#L399) | Жалобы на пользователей. | NOT IMPLEMENTED |
| [L400](P10_10_REQUIREMENTS.md#L400) | Жалобы на чекины. | NOT IMPLEMENTED |
| [L401](P10_10_REQUIREMENTS.md#L401) | Жалобы на комментарии. | NOT IMPLEMENTED |
| [L402](P10_10_REQUIREMENTS.md#L402) | Жалобы на фотографии. | NOT IMPLEMENTED |
| [L403](P10_10_REQUIREMENTS.md#L403) | Жалобы на бизнес-контент при его появлении. | NOT IMPLEMENTED |
| [L404](P10_10_REQUIREMENTS.md#L404) | Предложения исправления каталога. | NOT IMPLEMENTED |
| [L405](P10_10_REQUIREMENTS.md#L405) | Предложения исправления штрихкодов. | NOT IMPLEMENTED |
| [L406](P10_10_REQUIREMENTS.md#L406) | Предложения исправления заведений и пивоварен. | NOT IMPLEMENTED |
| [L408](P10_10_REQUIREMENTS.md#L408) | Использовать существующие механизмы P10.7 и P10.8. | NOT IMPLEMENTED |
| [L412](P10_10_REQUIREMENTS.md#L412) | Очередь обращений. | NOT IMPLEMENTED |
| [L413](P10_10_REQUIREMENTS.md#L413) | Фильтрацию по типу и статусу. | NOT IMPLEMENTED |
| [L414](P10_10_REQUIREMENTS.md#L414) | Приоритет обращения. | NOT IMPLEMENTED |
| [L415](P10_10_REQUIREMENTS.md#L415) | Назначение ответственного. | NOT IMPLEMENTED |
| [L416](P10_10_REQUIREMENTS.md#L416) | Просмотр исходного контента в пределах полномочий. | NOT IMPLEMENTED |
| [L417](P10_10_REQUIREMENTS.md#L417) | Принятие решения. | NOT IMPLEMENTED |
| [L418](P10_10_REQUIREMENTS.md#L418) | Запрос уточнения. | NOT IMPLEMENTED |
| [L419](P10_10_REQUIREMENTS.md#L419) | Причину решения. | NOT IMPLEMENTED |
| [L420](P10_10_REQUIREMENTS.md#L420) | Уведомление пользователя. | NOT IMPLEMENTED |
| [L421](P10_10_REQUIREMENTS.md#L421) | Историю рассмотрения. | NOT IMPLEMENTED |
| [L422](P10_10_REQUIREMENTS.md#L422) | Возможность пересмотра решения. | NOT IMPLEMENTED |
| [L424](P10_10_REQUIREMENTS.md#L424) | Для пользовательских исправлений показывать старое и предлагаемое значение. | NOT IMPLEMENTED |
| [L426](P10_10_REQUIREMENTS.md#L426) | Не применять исправления без подтверждения модератором. | PASS |
| [L428](P10_10_REQUIREMENTS.md#L428) | Не удалять материалы необратимо без соответствующего основания и полномочий. | PASS |
| [L430](P10_10_REQUIREMENTS.md#L430) | Не показывать личность автора жалобы пользователю, на которого она поступила. | PASS |

## 9. Социальные функции

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L434](P10_10_REQUIREMENTS.md#L434) | Создай инструменты административного управления функционалом P10.8 и P10.9. | NOT IMPLEMENTED |
| [L438](P10_10_REQUIREMENTS.md#L438) | Просмотр доступных для модерации чекинов. | NOT IMPLEMENTED |
| [L439](P10_10_REQUIREMENTS.md#L439) | Управление жалобами на комментарии. | NOT IMPLEMENTED |
| [L440](P10_10_REQUIREMENTS.md#L440) | Обработку жалоб на отметки друзей. | NOT IMPLEMENTED |
| [L441](P10_10_REQUIREMENTS.md#L441) | Просмотр агрегированной статистики реакций. | NOT IMPLEMENTED |
| [L442](P10_10_REQUIREMENTS.md#L442) | Просмотр статистики приглашений. | NOT IMPLEMENTED |
| [L443](P10_10_REQUIREMENTS.md#L443) | Просмотр количества подписчиков организаций. | NOT IMPLEMENTED |
| [L444](P10_10_REQUIREMENTS.md#L444) | Выявление подозрительной автоматизированной активности. | NOT IMPLEMENTED |
| [L445](P10_10_REQUIREMENTS.md#L445) | Управление доступностью отдельных социальных функций. | NOT IMPLEMENTED |
| [L447](P10_10_REQUIREMENTS.md#L447) | Администратор не должен иметь возможности накручивать реакции, подписчиков или оценки от имени реальных пользователей. | NOT IMPLEMENTED |
| [L449](P10_10_REQUIREMENTS.md#L449) | Не добавлять инструменты массового создания фиктивных аккаунтов. | NOT IMPLEMENTED |

## 10. События и мероприятия

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L453](P10_10_REQUIREMENTS.md#L453) | Создай раздел «Мероприятия». | NOT IMPLEMENTED |
| [L457](P10_10_REQUIREMENTS.md#L457) | Создать мероприятие. | NOT IMPLEMENTED |
| [L458](P10_10_REQUIREMENTS.md#L458) | Добавить название. | NOT IMPLEMENTED |
| [L459](P10_10_REQUIREMENTS.md#L459) | Добавить описание. | NOT IMPLEMENTED |
| [L460](P10_10_REQUIREMENTS.md#L460) | Добавить изображение. | NOT IMPLEMENTED |
| [L461](P10_10_REQUIREMENTS.md#L461) | Указать организатора. | NOT IMPLEMENTED |
| [L462](P10_10_REQUIREMENTS.md#L462) | Привязать заведение или пивоварню. | NOT IMPLEMENTED |
| [L463](P10_10_REQUIREMENTS.md#L463) | Указать дату и время. | NOT IMPLEMENTED |
| [L464](P10_10_REQUIREMENTS.md#L464) | Указать адрес. | NOT IMPLEMENTED |
| [L465](P10_10_REQUIREMENTS.md#L465) | Указать возрастные ограничения. | NOT IMPLEMENTED |
| [L466](P10_10_REQUIREMENTS.md#L466) | Привязать памятную медаль. | NOT IMPLEMENTED |
| [L467](P10_10_REQUIREMENTS.md#L467) | Привязать коллекционный предмет питомца. | NOT IMPLEMENTED |
| [L468](P10_10_REQUIREMENTS.md#L468) | Настроить период доступности. | NOT IMPLEMENTED |
| [L469](P10_10_REQUIREMENTS.md#L469) | Опубликовать мероприятие. | NOT IMPLEMENTED |
| [L470](P10_10_REQUIREMENTS.md#L470) | Отменить мероприятие. | NOT IMPLEMENTED |
| [L471](P10_10_REQUIREMENTS.md#L471) | Архивировать мероприятие. | NOT IMPLEMENTED |
| [L475](P10_10_REQUIREMENTS.md#L475) | Черновик. | NOT IMPLEMENTED |
| [L476](P10_10_REQUIREMENTS.md#L476) | Запланировано. | NOT IMPLEMENTED |
| [L477](P10_10_REQUIREMENTS.md#L477) | Опубликовано. | NOT IMPLEMENTED |
| [L478](P10_10_REQUIREMENTS.md#L478) | Завершено. | NOT IMPLEMENTED |
| [L479](P10_10_REQUIREMENTS.md#L479) | Отменено. | NOT IMPLEMENTED |
| [L480](P10_10_REQUIREMENTS.md#L480) | Архив. | NOT IMPLEMENTED |
| [L482](P10_10_REQUIREMENTS.md#L482) | Подготовить поддержку будущих партнерских мероприятий. | NOT IMPLEMENTED |
| [L484](P10_10_REQUIREMENTS.md#L484) | Награды за мероприятия не должны зависеть от количества или объема употребленного алкоголя. | NOT IMPLEMENTED |

## 11. Конструктор медалей и достижений

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L488](P10_10_REQUIREMENTS.md#L488) | Создай визуальный редактор достижений, чтобы владелец проекта мог добавлять новые медали без изменения Android-кода. | NOT IMPLEMENTED |
| [L492](P10_10_REQUIREMENTS.md#L492) | Название. | NOT IMPLEMENTED |
| [L493](P10_10_REQUIREMENTS.md#L493) | Описание. | NOT IMPLEMENTED |
| [L494](P10_10_REQUIREMENTS.md#L494) | Изображение. | NOT IMPLEMENTED |
| [L495](P10_10_REQUIREMENTS.md#L495) | Категорию. | NOT IMPLEMENTED |
| [L496](P10_10_REQUIREMENTS.md#L496) | Редкость. | NOT IMPLEMENTED |
| [L497](P10_10_REQUIREMENTS.md#L497) | Условия получения. | NOT IMPLEMENTED |
| [L498](P10_10_REQUIREMENTS.md#L498) | Дату начала. | NOT IMPLEMENTED |
| [L499](P10_10_REQUIREMENTS.md#L499) | Дату завершения. | NOT IMPLEMENTED |
| [L500](P10_10_REQUIREMENTS.md#L500) | Связь с мероприятием. | NOT IMPLEMENTED |
| [L501](P10_10_REQUIREMENTS.md#L501) | Связь с партнером. | NOT IMPLEMENTED |
| [L502](P10_10_REQUIREMENTS.md#L502) | Возможность скрытого достижения. | NOT IMPLEMENTED |
| [L503](P10_10_REQUIREMENTS.md#L503) | Статус доступности. | NOT IMPLEMENTED |
| [L504](P10_10_REQUIREMENTS.md#L504) | Предпросмотр. | NOT IMPLEMENTED |
| [L508](P10_10_REQUIREMENTS.md#L508) | Социальные. | NOT IMPLEMENTED |
| [L509](P10_10_REQUIREMENTS.md#L509) | Исследовательские. | NOT IMPLEMENTED |
| [L510](P10_10_REQUIREMENTS.md#L510) | Коллекционные. | NOT IMPLEMENTED |
| [L511](P10_10_REQUIREMENTS.md#L511) | Памятные. | NOT IMPLEMENTED |
| [L512](P10_10_REQUIREMENTS.md#L512) | Событийные. | NOT IMPLEMENTED |
| [L513](P10_10_REQUIREMENTS.md#L513) | Партнерские. | NOT IMPLEMENTED |
| [L514](P10_10_REQUIREMENTS.md#L514) | За полезный вклад в каталог. | NOT IMPLEMENTED |
| [L516](P10_10_REQUIREMENTS.md#L516) | Использовать безопасный декларативный механизм условий. | NOT IMPLEMENTED |
| [L518](P10_10_REQUIREMENTS.md#L518) | Не позволять выполнять произвольный SQL, JavaScript или другой код из административного интерфейса. | NOT IMPLEMENTED |
| [L520](P10_10_REQUIREMENTS.md#L520) | Поддержать предварительную проверку правил на синтетических данных. | NOT IMPLEMENTED |
| [L522](P10_10_REQUIREMENTS.md#L522) | Сохранять версии правил. | NOT IMPLEMENTED |
| [L524](P10_10_REQUIREMENTS.md#L524) | Ранее полученные достижения должны сохраняться при завершении срока доступности. | NOT IMPLEMENTED |
| [L526](P10_10_REQUIREMENTS.md#L526) | Не создавать достижения, стимулирующие опасное или чрезмерное употребление алкоголя. | NOT IMPLEMENTED |

## 12. Управление питомцами

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L530](P10_10_REQUIREMENTS.md#L530) | Создай отдельный раздел KraPiva Pets. | NOT IMPLEMENTED |
| [L532](P10_10_REQUIREMENTS.md#L532) | Предусмотреть управление пятью существующими питомцами. | NOT IMPLEMENTED |
| [L538](P10_10_REQUIREMENTS.md#L538) | Добавлять предметы. | NOT IMPLEMENTED |
| [L539](P10_10_REQUIREMENTS.md#L539) | Изменять название. | NOT IMPLEMENTED |
| [L540](P10_10_REQUIREMENTS.md#L540) | Изменять описание. | NOT IMPLEMENTED |
| [L541](P10_10_REQUIREMENTS.md#L541) | Загружать изображение. | NOT IMPLEMENTED |
| [L542](P10_10_REQUIREMENTS.md#L542) | Назначать категорию. | NOT IMPLEMENTED |
| [L543](P10_10_REQUIREMENTS.md#L543) | Изменять цену в KrapiCoin. | NOT IMPLEMENTED |
| [L544](P10_10_REQUIREMENTS.md#L544) | Устанавливать редкость. | NOT IMPLEMENTED |
| [L545](P10_10_REQUIREMENTS.md#L545) | Включать и отключать продажу. | NOT IMPLEMENTED |
| [L546](P10_10_REQUIREMENTS.md#L546) | Указывать период доступности. | NOT IMPLEMENTED |
| [L547](P10_10_REQUIREMENTS.md#L547) | Назначать партнера. | NOT IMPLEMENTED |
| [L548](P10_10_REQUIREMENTS.md#L548) | Связывать предмет с мероприятием. | NOT IMPLEMENTED |
| [L552](P10_10_REQUIREMENTS.md#L552) | Лакомства. | NOT IMPLEMENTED |
| [L553](P10_10_REQUIREMENTS.md#L553) | Одежда. | NOT IMPLEMENTED |
| [L554](P10_10_REQUIREMENTS.md#L554) | Аксессуары. | NOT IMPLEMENTED |
| [L555](P10_10_REQUIREMENTS.md#L555) | Предметы интерьера. | NOT IMPLEMENTED |
| [L556](P10_10_REQUIREMENTS.md#L556) | Стили комнаты. | NOT IMPLEMENTED |
| [L557](P10_10_REQUIREMENTS.md#L557) | Трофеи. | NOT IMPLEMENTED |
| [L558](P10_10_REQUIREMENTS.md#L558) | Партнерские предметы. | NOT IMPLEMENTED |
| [L562](P10_10_REQUIREMENTS.md#L562) | Добавить административный инструмент предпросмотра одежды и аксессуаров на каждом из пяти питомцев. | NOT IMPLEMENTED |
| [L564](P10_10_REQUIREMENTS.md#L564) | Использовать существующие риги, точки привязки и форматы ассетов P10.5 и P10.6. | NOT IMPLEMENTED |
| [L568](P10_10_REQUIREMENTS.md#L568) | Совместимости. | NOT IMPLEMENTED |
| [L569](P10_10_REQUIREMENTS.md#L569) | Масштаба. | NOT IMPLEMENTED |
| [L570](P10_10_REQUIREMENTS.md#L570) | Поворота. | NOT IMPLEMENTED |
| [L571](P10_10_REQUIREMENTS.md#L571) | Положения. | NOT IMPLEMENTED |
| [L572](P10_10_REQUIREMENTS.md#L572) | Масок. | NOT IMPLEMENTED |
| [L573](P10_10_REQUIREMENTS.md#L573) | Порядка слоев. | NOT IMPLEMENTED |
| [L575](P10_10_REQUIREMENTS.md#L575) | По возможности добавить визуальную настройку предусмотренных архитектурой параметров. | NOT IMPLEMENTED |
| [L577](P10_10_REQUIREMENTS.md#L577) | Не заменять качественные индивидуальные ассеты универсальными PNG. | NOT IMPLEMENTED |
| [L579](P10_10_REQUIREMENTS.md#L579) | Не позволять публиковать предмет, если обязательные ассеты отсутствуют или не прошли проверку. | NOT IMPLEMENTED |
| [L585](P10_10_REQUIREMENTS.md#L585) | Стилизацией стен. | NOT IMPLEMENTED |
| [L586](P10_10_REQUIREMENTS.md#L586) | Оформлением комнаты. | NOT IMPLEMENTED |
| [L587](P10_10_REQUIREMENTS.md#L587) | Настенным декором. | NOT IMPLEMENTED |
| [L588](P10_10_REQUIREMENTS.md#L588) | Напольным декором. | NOT IMPLEMENTED |
| [L589](P10_10_REQUIREMENTS.md#L589) | Предметами мебели. | NOT IMPLEMENTED |
| [L590](P10_10_REQUIREMENTS.md#L590) | Коллекционными бокалами. | NOT IMPLEMENTED |
| [L591](P10_10_REQUIREMENTS.md#L591) | Кубками. | NOT IMPLEMENTED |
| [L592](P10_10_REQUIREMENTS.md#L592) | Фигурками. | NOT IMPLEMENTED |
| [L593](P10_10_REQUIREMENTS.md#L593) | Памятными предметами. | NOT IMPLEMENTED |
| [L594](P10_10_REQUIREMENTS.md#L594) | Полками достижений. | NOT IMPLEMENTED |
| [L596](P10_10_REQUIREMENTS.md#L596) | Сохранить действующие ограничения размещения предметов, чтобы комнаты не становились перегруженными. | NOT IMPLEMENTED |
| [L602](P10_10_REQUIREMENTS.md#L602) | Черновик → предпросмотр → проверка → публикация → архивирование. | NOT IMPLEMENTED |
| [L604](P10_10_REQUIREMENTS.md#L604) | Подготовить доставку совместимых новых предметов через серверный каталог и версионированные ассеты без обязательного обновления Android-приложения. | NOT IMPLEMENTED |
| [L606](P10_10_REQUIREMENTS.md#L606) | Если новый предмет требует изменения рига или клиентской логики, явно обозначать необходимость выпуска новой версии приложения. | NOT IMPLEMENTED |
| [L608](P10_10_REQUIREMENTS.md#L608) | Удаление предмета из магазина не должно удалять его из инвентаря пользователей, которые уже его получили. | NOT IMPLEMENTED |

## 13. Управление KrapiCoin

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L612](P10_10_REQUIREMENTS.md#L612) | Создай отдельный финансово-технический раздел виртуальной валюты. | NOT IMPLEMENTED |
| [L616](P10_10_REQUIREMENTS.md#L616) | Просмотр общего количества начисленных монет. | NOT IMPLEMENTED |
| [L617](P10_10_REQUIREMENTS.md#L617) | Просмотр потраченных монет. | NOT IMPLEMENTED |
| [L618](P10_10_REQUIREMENTS.md#L618) | Остатки кошельков. | NOT IMPLEMENTED |
| [L619](P10_10_REQUIREMENTS.md#L619) | Историю транзакций. | NOT IMPLEMENTED |
| [L620](P10_10_REQUIREMENTS.md#L620) | Причины начислений и списаний. | NOT IMPLEMENTED |
| [L621](P10_10_REQUIREMENTS.md#L621) | Поиск подозрительных операций. | NOT IMPLEMENTED |
| [L622](P10_10_REQUIREMENTS.md#L622) | Аналитику популярных покупок. | NOT IMPLEMENTED |
| [L623](P10_10_REQUIREMENTS.md#L623) | Настройки допустимых источников начисления. | NOT IMPLEMENTED |
| [L624](P10_10_REQUIREMENTS.md#L624) | Просмотр действующих цен магазина. | NOT IMPLEMENTED |
| [L626](P10_10_REQUIREMENTS.md#L626) | Для уполномоченного администратора предусмотреть корректирующие операции с обязательным указанием причины. | NOT IMPLEMENTED |
| [L628](P10_10_REQUIREMENTS.md#L628) | Запрещено напрямую изменять баланс без соответствующей записи в журнале транзакций. | NOT IMPLEMENTED |
| [L630](P10_10_REQUIREMENTS.md#L630) | Не удалять историю операций. | NOT IMPLEMENTED |
| [L632](P10_10_REQUIREMENTS.md#L632) | Обеспечить атомарность, идемпотентность и защиту от повторных запросов. | NOT IMPLEMENTED |
| [L634](P10_10_REQUIREMENTS.md#L634) | Для критических корректировок предусмотреть дополнительное подтверждение. | NOT IMPLEMENTED |
| [L636](P10_10_REQUIREMENTS.md#L636) | KrapiCoin остается виртуальной валютой без денежной стоимости, вывода средств и обмена на реальные деньги. | NOT IMPLEMENTED |
| [L638](P10_10_REQUIREMENTS.md#L638) | Не подключать реальные платежи. | NOT IMPLEMENTED |

## 14. Уведомления и объявления

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L642](P10_10_REQUIREMENTS.md#L642) | Создай раздел управления системными сообщениями. | NOT IMPLEMENTED |
| [L646](P10_10_REQUIREMENTS.md#L646) | Создание объявления. | NOT IMPLEMENTED |
| [L647](P10_10_REQUIREMENTS.md#L647) | Предпросмотр. | NOT IMPLEMENTED |
| [L648](P10_10_REQUIREMENTS.md#L648) | Выбор допустимой аудитории. | NOT IMPLEMENTED |
| [L649](P10_10_REQUIREMENTS.md#L649) | Планирование времени публикации. | NOT IMPLEMENTED |
| [L650](P10_10_REQUIREMENTS.md#L650) | Отмена запланированного объявления. | NOT IMPLEMENTED |
| [L651](P10_10_REQUIREMENTS.md#L651) | История отправки. | NOT IMPLEMENTED |
| [L652](P10_10_REQUIREMENTS.md#L652) | Информация о статусе доставки, если она реально доступна. | NOT IMPLEMENTED |
| [L656](P10_10_REQUIREMENTS.md#L656) | Технические работы. | NOT IMPLEMENTED |
| [L657](P10_10_REQUIREMENTS.md#L657) | Новое обновление приложения. | NOT IMPLEMENTED |
| [L658](P10_10_REQUIREMENTS.md#L658) | Изменение правил сообщества. | NOT IMPLEMENTED |
| [L659](P10_10_REQUIREMENTS.md#L659) | Новые возможности KraPiva. | NOT IMPLEMENTED |
| [L660](P10_10_REQUIREMENTS.md#L660) | События платформы. | NOT IMPLEMENTED |
| [L662](P10_10_REQUIREMENTS.md#L662) | Не отправлять сообщения без подтверждения администратора. | NOT IMPLEMENTED |
| [L664](P10_10_REQUIREMENTS.md#L664) | Соблюдать пользовательские настройки уведомлений. | NOT IMPLEMENTED |
| [L666](P10_10_REQUIREMENTS.md#L666) | Разделять обязательные системные сообщения и необязательные информационные рассылки. | NOT IMPLEMENTED |
| [L668](P10_10_REQUIREMENTS.md#L668) | Если push-инфраструктура еще отсутствует, использовать существующий центр уведомлений и подготовить интерфейс для дальнейшего подключения push. | NOT IMPLEMENTED |

## 15. Аналитика

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L672](P10_10_REQUIREMENTS.md#L672) | Подготовь собственную базовую систему аналитики KraPiva. | NOT IMPLEMENTED |
| [L674](P10_10_REQUIREMENTS.md#L674) | Не подключай платные аналитические сервисы. | PASS |
| [L678](P10_10_REQUIREMENTS.md#L678) | DAU, WAU, MAU. | NOT IMPLEMENTED |
| [L679](P10_10_REQUIREMENTS.md#L679) | Регистрации. | PASS |
| [L680](P10_10_REQUIREMENTS.md#L680) | Удержание пользователей. | NOT IMPLEMENTED |
| [L681](P10_10_REQUIREMENTS.md#L681) | Воронка регистрации. | NOT IMPLEMENTED |
| [L682](P10_10_REQUIREMENTS.md#L682) | Воронка первого полезного действия. | NOT IMPLEMENTED |
| [L683](P10_10_REQUIREMENTS.md#L683) | Популярность разделов. | NOT IMPLEMENTED |
| [L684](P10_10_REQUIREMENTS.md#L684) | Использование сканера. | NOT IMPLEMENTED |
| [L685](P10_10_REQUIREMENTS.md#L685) | Количество успешных и неуспешных поисков. | NOT IMPLEMENTED |
| [L686](P10_10_REQUIREMENTS.md#L686) | Использование социальных функций. | NOT IMPLEMENTED |
| [L687](P10_10_REQUIREMENTS.md#L687) | Подписки на организации. | NOT IMPLEMENTED |
| [L688](P10_10_REQUIREMENTS.md#L688) | Использование питомцев. | NOT IMPLEMENTED |
| [L689](P10_10_REQUIREMENTS.md#L689) | Популярность предметов магазина. | NOT IMPLEMENTED |
| [L690](P10_10_REQUIREMENTS.md#L690) | Динамика модерации. | NOT IMPLEMENTED |
| [L691](P10_10_REQUIREMENTS.md#L691) | Производительность основных API. | NOT IMPLEMENTED |
| [L695](P10_10_REQUIREMENTS.md#L695) | Выбор периода. | PASS |
| [L696](P10_10_REQUIREMENTS.md#L696) | Сравнение периодов. | NOT IMPLEMENTED |
| [L697](P10_10_REQUIREMENTS.md#L697) | Графики. | NOT IMPLEMENTED |
| [L698](P10_10_REQUIREMENTS.md#L698) | Таблицы. | NOT IMPLEMENTED |
| [L699](P10_10_REQUIREMENTS.md#L699) | Экспорт разрешенной агрегированной статистики в CSV. | NOT IMPLEMENTED |
| [L701](P10_10_REQUIREMENTS.md#L701) | Документировать методику расчета каждого показателя. | NOT IMPLEMENTED |
| [L703](P10_10_REQUIREMENTS.md#L703) | Не показывать вымышленные значения при отсутствии данных. | PASS |
| [L705](P10_10_REQUIREMENTS.md#L705) | Не собирать содержимое личных сообщений, точную геолокацию, пароли, токены или другие избыточные персональные данные ради аналитики. | PASS |
| [L707](P10_10_REQUIREMENTS.md#L707) | Не использовать показатели количества употребленного алкоголя для стимулирования роста потребления. | PASS |

## 16. Настройки платформы

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L711](P10_10_REQUIREMENTS.md#L711) | Создай административный раздел конфигурации приложения. | NOT IMPLEMENTED |
| [L715](P10_10_REQUIREMENTS.md#L715) | Feature Flags. | NOT IMPLEMENTED |
| [L716](P10_10_REQUIREMENTS.md#L716) | Доступностью отдельных функций. | NOT IMPLEMENTED |
| [L717](P10_10_REQUIREMENTS.md#L717) | Режимом технических работ. | PASS |
| [L718](P10_10_REQUIREMENTS.md#L718) | Минимальной поддерживаемой версией клиента. | NOT IMPLEMENTED |
| [L719](P10_10_REQUIREMENTS.md#L719) | Рекомендуемой версией клиента. | NOT IMPLEMENTED |
| [L720](P10_10_REQUIREMENTS.md#L720) | Системными объявлениями. | NOT IMPLEMENTED |
| [L721](P10_10_REQUIREMENTS.md#L721) | Безопасными настройками каталога. | NOT IMPLEMENTED |
| [L722](P10_10_REQUIREMENTS.md#L722) | Настройками магазина питомцев. | NOT IMPLEMENTED |
| [L723](P10_10_REQUIREMENTS.md#L723) | Допустимыми ограничениями пользовательских действий. | NOT IMPLEMENTED |
| [L725](P10_10_REQUIREMENTS.md#L725) | Использовать типизированные и валидируемые параметры. | NOT IMPLEMENTED |
| [L727](P10_10_REQUIREMENTS.md#L727) | Перед изменением критической настройки показывать возможные последствия. | PASS |
| [L729](P10_10_REQUIREMENTS.md#L729) | Хранить версии конфигурации и историю изменений. | NOT IMPLEMENTED |
| [L731](P10_10_REQUIREMENTS.md#L731) | Предусмотреть возможность отката к предыдущей рабочей конфигурации. | PASS |
| [L733](P10_10_REQUIREMENTS.md#L733) | Не показывать и не редактировать секреты инфраструктуры через обычную административную панель. | PASS |

## 17. Журнал административных действий

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L737](P10_10_REQUIREMENTS.md#L737) | Создай защищенный журнал административных операций. | PASS |
| [L741](P10_10_REQUIREMENTS.md#L741) | Администратора. | PASS |
| [L742](P10_10_REQUIREMENTS.md#L742) | Его роль. | PASS |
| [L743](P10_10_REQUIREMENTS.md#L743) | Дату и время. | PASS |
| [L744](P10_10_REQUIREMENTS.md#L744) | Тип операции. | PASS |
| [L745](P10_10_REQUIREMENTS.md#L745) | Затронутый объект. | PASS |
| [L746](P10_10_REQUIREMENTS.md#L746) | Предыдущее значение в допустимом объеме. | NOT IMPLEMENTED |
| [L747](P10_10_REQUIREMENTS.md#L747) | Новое значение. | NOT IMPLEMENTED |
| [L748](P10_10_REQUIREMENTS.md#L748) | Причину операции. | NOT IMPLEMENTED |
| [L749](P10_10_REQUIREMENTS.md#L749) | Результат выполнения. | PASS |
| [L751](P10_10_REQUIREMENTS.md#L751) | Предусмотреть фильтрацию и поиск. | PASS |
| [L753](P10_10_REQUIREMENTS.md#L753) | Защитить журнал от произвольного редактирования и удаления. | PASS |
| [L755](P10_10_REQUIREMENTS.md#L755) | Не сохранять в журнале пароли, токены, секреты и избыточные персональные данные. | PASS |
| [L757](P10_10_REQUIREMENTS.md#L757) | Обычный администратор не должен иметь возможности скрыть собственные действия. | PASS |

## 18. Подготовка к KraPiva for Business

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L761](P10_10_REQUIREMENTS.md#L761) | Это обязательный архитектурный результат P10.10. | NOT IMPLEMENTED |
| [L763](P10_10_REQUIREMENTS.md#L763) | В дальнейшем бары и пивоварни получат собственные бизнес-аккаунты. | NOT IMPLEMENTED |
| [L767](P10_10_REQUIREMENTS.md#L767) | Организаций. | NOT IMPLEMENTED |
| [L768](P10_10_REQUIREMENTS.md#L768) | Владельцев. | NOT IMPLEMENTED |
| [L769](P10_10_REQUIREMENTS.md#L769) | Представителей. | NOT IMPLEMENTED |
| [L770](P10_10_REQUIREMENTS.md#L770) | Управляющих. | NOT IMPLEMENTED |
| [L771](P10_10_REQUIREMENTS.md#L771) | Редакторов. | NOT IMPLEMENTED |
| [L772](P10_10_REQUIREMENTS.md#L772) | Подтверждения полномочий. | NOT IMPLEMENTED |
| [L773](P10_10_REQUIREMENTS.md#L773) | Управления несколькими организациями. | NOT IMPLEMENTED |
| [L774](P10_10_REQUIREMENTS.md#L774) | Приглашения сотрудников. | NOT IMPLEMENTED |
| [L775](P10_10_REQUIREMENTS.md#L775) | Смены владельца. | NOT IMPLEMENTED |
| [L776](P10_10_REQUIREMENTS.md#L776) | Отзыва полномочий. | NOT IMPLEMENTED |
| [L777](P10_10_REQUIREMENTS.md#L777) | Модерации бизнес-публикаций. | NOT IMPLEMENTED |
| [L778](P10_10_REQUIREMENTS.md#L778) | Партнерских мероприятий. | NOT IMPLEMENTED |
| [L779](P10_10_REQUIREMENTS.md#L779) | Партнерских медалей. | NOT IMPLEMENTED |
| [L780](P10_10_REQUIREMENTS.md#L780) | Партнерских предметов питомцев. | NOT IMPLEMENTED |
| [L781](P10_10_REQUIREMENTS.md#L781) | Будущих тарифов. | NOT IMPLEMENTED |
| [L782](P10_10_REQUIREMENTS.md#L782) | Будущих ограничений бизнес-функций. | NOT IMPLEMENTED |
| [L784](P10_10_REQUIREMENTS.md#L784) | Обычный пользовательский аккаунт должен оставаться отдельным от полномочий управления организацией. | NOT IMPLEMENTED |
| [L786](P10_10_REQUIREMENTS.md#L786) | Подписчики должны сохраняться при смене владельца организации. | NOT IMPLEMENTED |
| [L788](P10_10_REQUIREMENTS.md#L788) | Подготовить минимальный административный интерфейс проверки и управления статусами организаций, насколько это возможно без реализации самого бизнес-кабинета. | NOT IMPLEMENTED |
| [L790](P10_10_REQUIREMENTS.md#L790) | Не реализовывать полноценный KraPiva for Business в текущем патче. | NOT IMPLEMENTED |
| [L792](P10_10_REQUIREMENTS.md#L792) | Не подключать платежные системы. | NOT IMPLEMENTED |
| [L794](P10_10_REQUIREMENTS.md#L794) | Не создавать реальные платные подписки. | NOT IMPLEMENTED |
| [L796](P10_10_REQUIREMENTS.md#L796) | Это задачи P10.11 и P10.12. | NOT IMPLEMENTED |

## 19. Дизайн KraPiva Admin

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L800](P10_10_REQUIREMENTS.md#L800) | Создай профессиональный современный интерфейс административной панели. | NOT IMPLEMENTED |
| [L804](P10_10_REQUIREMENTS.md#L804) | Фирменный зеленый KraPiva. | PASS |
| [L805](P10_10_REQUIREMENTS.md#L805) | Темная и светлая темы. | PASS |
| [L806](P10_10_REQUIREMENTS.md#L806) | Логотип KraPiva. | PASS |
| [L807](P10_10_REQUIREMENTS.md#L807) | Умеренное использование фиолетового цвета в разделе KrapiCoin. | NOT IMPLEMENTED |
| [L808](P10_10_REQUIREMENTS.md#L808) | Четкая типографика. | PASS |
| [L809](P10_10_REQUIREMENTS.md#L809) | Удобные таблицы. | NOT IMPLEMENTED |
| [L810](P10_10_REQUIREMENTS.md#L810) | Компактные графики. | NOT IMPLEMENTED |
| [L811](P10_10_REQUIREMENTS.md#L811) | Понятные формы. | NOT IMPLEMENTED |
| [L812](P10_10_REQUIREMENTS.md#L812) | Боковое меню на компьютере. | PASS |
| [L813](P10_10_REQUIREMENTS.md#L813) | Адаптивное меню на телефоне. | PASS |
| [L815](P10_10_REQUIREMENTS.md#L815) | Вся пользовательская часть интерфейса должна быть на русском языке. | PASS |
| [L817](P10_10_REQUIREMENTS.md#L817) | Не использовать чрезмерное количество декоративных элементов. | PASS |
| [L819](P10_10_REQUIREMENTS.md#L819) | Приоритет — скорость, удобство и понятность работы. | NOT IMPLEMENTED |
| [L823](P10_10_REQUIREMENTS.md#L823) | Поиск. | PASS |
| [L824](P10_10_REQUIREMENTS.md#L824) | Фильтры. | NOT IMPLEMENTED |
| [L825](P10_10_REQUIREMENTS.md#L825) | Сортировку. | NOT IMPLEMENTED |
| [L826](P10_10_REQUIREMENTS.md#L826) | Пагинацию. | NOT IMPLEMENTED |
| [L827](P10_10_REQUIREMENTS.md#L827) | Выбор необходимых столбцов. | NOT IMPLEMENTED |
| [L828](P10_10_REQUIREMENTS.md#L828) | Экспорт там, где это разрешено. | NOT IMPLEMENTED |
| [L830](P10_10_REQUIREMENTS.md#L830) | Для необратимых и критических действий предусмотреть отдельное подтверждение с понятным описанием последствий. | PASS |

## 20. Тестирование

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L834](P10_10_REQUIREMENTS.md#L834) | Проведи комплексное тестирование административной панели. | NOT IMPLEMENTED |
| [L838](P10_10_REQUIREMENTS.md#L838) | Вход администратора. | PASS |
| [L839](P10_10_REQUIREMENTS.md#L839) | Двухфакторную аутентификацию. | PASS |
| [L840](P10_10_REQUIREMENTS.md#L840) | Разграничение ролей. | PASS |
| [L841](P10_10_REQUIREMENTS.md#L841) | Попытки обхода прав доступа. | PASS |
| [L842](P10_10_REQUIREMENTS.md#L842) | Управление тестовыми пользователями. | NOT IMPLEMENTED |
| [L843](P10_10_REQUIREMENTS.md#L843) | Модерацию. | NOT IMPLEMENTED |
| [L844](P10_10_REQUIREMENTS.md#L844) | Исправления каталога. | NOT IMPLEMENTED |
| [L845](P10_10_REQUIREMENTS.md#L845) | Создание пивоварен и заведений. | NOT IMPLEMENTED |
| [L846](P10_10_REQUIREMENTS.md#L846) | Массовый импорт каталога. | NOT IMPLEMENTED |
| [L847](P10_10_REQUIREMENTS.md#L847) | Обнаружение дублей. | NOT IMPLEMENTED |
| [L848](P10_10_REQUIREMENTS.md#L848) | Создание мероприятий. | NOT IMPLEMENTED |
| [L849](P10_10_REQUIREMENTS.md#L849) | Добавление медалей. | NOT IMPLEMENTED |
| [L850](P10_10_REQUIREMENTS.md#L850) | Добавление предметов питомцев. | NOT IMPLEMENTED |
| [L851](P10_10_REQUIREMENTS.md#L851) | Предпросмотр одежды. | NOT IMPLEMENTED |
| [L852](P10_10_REQUIREMENTS.md#L852) | Изменение цен. | NOT IMPLEMENTED |
| [L853](P10_10_REQUIREMENTS.md#L853) | Корректировки KrapiCoin. | NOT IMPLEMENTED |
| [L854](P10_10_REQUIREMENTS.md#L854) | Журналирование. | PASS |
| [L855](P10_10_REQUIREMENTS.md#L855) | Системные уведомления. | NOT IMPLEMENTED |
| [L856](P10_10_REQUIREMENTS.md#L856) | Feature Flags. | NOT IMPLEMENTED |
| [L857](P10_10_REQUIREMENTS.md#L857) | Откат конфигурации. | PASS |
| [L858](P10_10_REQUIREMENTS.md#L858) | Адаптивность веб-интерфейса. | PASS |
| [L862](P10_10_REQUIREMENTS.md#L862) | Создание позиции через Admin и ее появление в каталоге. | NOT IMPLEMENTED |
| [L863](P10_10_REQUIREMENTS.md#L863) | Изменение карточки заведения и обновление данных в приложении. | NOT IMPLEMENTED |
| [L864](P10_10_REQUIREMENTS.md#L864) | Создание мероприятия и его отображение. | NOT IMPLEMENTED |
| [L865](P10_10_REQUIREMENTS.md#L865) | Публикация совместимого предмета питомца и его появление в магазине. | NOT IMPLEMENTED |
| [L866](P10_10_REQUIREMENTS.md#L866) | Изменение цены предмета и корректное отображение. | NOT IMPLEMENTED |
| [L867](P10_10_REQUIREMENTS.md#L867) | Модерация пользовательского контента. | NOT IMPLEMENTED |
| [L868](P10_10_REQUIREMENTS.md#L868) | Изменение доступности функции. | NOT IMPLEMENTED |
| [L870](P10_10_REQUIREMENTS.md#L870) | Все тесты проводить на изолированном стенде с синтетическими данными. | PASS |
| [L872](P10_10_REQUIREMENTS.md#L872) | Не использовать реальные персональные данные. | PASS |
| [L874](P10_10_REQUIREMENTS.md#L874) | Не считать интерфейс готовым, если кнопки не связаны с реальными серверными операциями. | NOT IMPLEMENTED |
| [L876](P10_10_REQUIREMENTS.md#L876) | Для неподключенных возможностей явно обозначать статус BLOCKED или NOT IMPLEMENTED. | NOT IMPLEMENTED |

## 21. Порядок выполнения и сохранения

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L880](P10_10_REQUIREMENTS.md#L880) | Это крупный этап. Раздели его на контрольные подэтапы. | NOT IMPLEMENTED |
| [L884](P10_10_REQUIREMENTS.md#L884) | Архитектура. | PASS |
| [L885](P10_10_REQUIREMENTS.md#L885) | Веб-интерфейс. | PASS |
| [L886](P10_10_REQUIREMENTS.md#L886) | Авторизация. | PASS |
| [L887](P10_10_REQUIREMENTS.md#L887) | Роли. | PASS |
| [L888](P10_10_REQUIREMENTS.md#L888) | Журналирование. | PASS |
| [L889](P10_10_REQUIREMENTS.md#L889) | Навигация. | PASS |
| [L893](P10_10_REQUIREMENTS.md#L893) | Пользователи. | NOT IMPLEMENTED |
| [L894](P10_10_REQUIREMENTS.md#L894) | Каталог. | NOT IMPLEMENTED |
| [L895](P10_10_REQUIREMENTS.md#L895) | Массовый импорт. | NOT IMPLEMENTED |
| [L896](P10_10_REQUIREMENTS.md#L896) | Пивоварни. | NOT IMPLEMENTED |
| [L897](P10_10_REQUIREMENTS.md#L897) | Заведения. | NOT IMPLEMENTED |
| [L898](P10_10_REQUIREMENTS.md#L898) | Модерация. | NOT IMPLEMENTED |
| [L902](P10_10_REQUIREMENTS.md#L902) | События. | NOT IMPLEMENTED |
| [L903](P10_10_REQUIREMENTS.md#L903) | Медали. | NOT IMPLEMENTED |
| [L904](P10_10_REQUIREMENTS.md#L904) | Питомцы. | NOT IMPLEMENTED |
| [L905](P10_10_REQUIREMENTS.md#L905) | Магазин. | NOT IMPLEMENTED |
| [L906](P10_10_REQUIREMENTS.md#L906) | Интерьер. | NOT IMPLEMENTED |
| [L907](P10_10_REQUIREMENTS.md#L907) | KrapiCoin. | NOT IMPLEMENTED |
| [L911](P10_10_REQUIREMENTS.md#L911) | Dashboard. | PASS |
| [L912](P10_10_REQUIREMENTS.md#L912) | Аналитика. | NOT IMPLEMENTED |
| [L913](P10_10_REQUIREMENTS.md#L913) | Социальные функции. | NOT IMPLEMENTED |
| [L914](P10_10_REQUIREMENTS.md#L914) | Уведомления. | NOT IMPLEMENTED |
| [L915](P10_10_REQUIREMENTS.md#L915) | Feature Flags. | NOT IMPLEMENTED |
| [L916](P10_10_REQUIREMENTS.md#L916) | Настройки. | NOT IMPLEMENTED |
| [L920](P10_10_REQUIREMENTS.md#L920) | Архитектурная подготовка P10.11. | NOT IMPLEMENTED |
| [L921](P10_10_REQUIREMENTS.md#L921) | Безопасность. | NOT IMPLEMENTED |
| [L922](P10_10_REQUIREMENTS.md#L922) | Интеграционные тесты. | NOT IMPLEMENTED |
| [L923](P10_10_REQUIREMENTS.md#L923) | Документация. | NOT IMPLEMENTED |
| [L924](P10_10_REQUIREMENTS.md#L924) | Визуальная проверка. | NOT IMPLEMENTED |
| [L928](P10_10_REQUIREMENTS.md#L928) | Выполняй необходимые тесты. | PASS |
| [L929](P10_10_REQUIREMENTS.md#L929) | Делай commit и push на GitHub. | PASS |
| [L930](P10_10_REQUIREMENTS.md#L930) | Обновляй CODEX_RECOVERY.md. | PASS |
| [L931](P10_10_REQUIREMENTS.md#L931) | Сохраняй скриншоты. | PASS |
| [L932](P10_10_REQUIREMENTS.md#L932) | Фиксируй статус реализации. | PASS |
| [L933](P10_10_REQUIREMENTS.md#L933) | Документируй изменения API и базы данных. | PASS |
| [L935](P10_10_REQUIREMENTS.md#L935) | Не дожидайся завершения всего P10.10 для первого сохранения результатов. | PASS |
| [L937](P10_10_REQUIREMENTS.md#L937) | При снижении доступного недельного лимита ниже 25%, если это значение можно проверить, выполни безопасную остановку. | BLOCKED |
| [L939](P10_10_REQUIREMENTS.md#L939) | Если лимит недоступен, не выдумывай его значение. | PASS |
| [L941](P10_10_REQUIREMENTS.md#L941) | При остановке обязательно сохрани точный статус каждого подпункта, последний коммит, результаты тестов и инструкцию для продолжения другим агентом. | NOT IMPLEMENTED |

## 22. Инструкция для владельца

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L947](P10_10_REQUIREMENTS.md#L947) | `docs/admin/KRAPIVA_ADMIN_GUIDE_RU.md` | NOT IMPLEMENTED |
| [L951](P10_10_REQUIREMENTS.md#L951) | Как запустить административную панель локально. | PASS |
| [L952](P10_10_REQUIREMENTS.md#L952) | Как создать первого администратора. | PASS |
| [L953](P10_10_REQUIREMENTS.md#L953) | Как войти в систему. | PASS |
| [L954](P10_10_REQUIREMENTS.md#L954) | Как настроить двухфакторную аутентификацию. | PASS |
| [L955](P10_10_REQUIREMENTS.md#L955) | Как добавить пиво. | NOT IMPLEMENTED |
| [L956](P10_10_REQUIREMENTS.md#L956) | Как загрузить большой каталог. | NOT IMPLEMENTED |
| [L957](P10_10_REQUIREMENTS.md#L957) | Как исправить карточку. | NOT IMPLEMENTED |
| [L958](P10_10_REQUIREMENTS.md#L958) | Как добавить заведение. | NOT IMPLEMENTED |
| [L959](P10_10_REQUIREMENTS.md#L959) | Как создать мероприятие. | NOT IMPLEMENTED |
| [L960](P10_10_REQUIREMENTS.md#L960) | Как добавить медаль. | NOT IMPLEMENTED |
| [L961](P10_10_REQUIREMENTS.md#L961) | Как добавить одежду или декор питомца. | NOT IMPLEMENTED |
| [L962](P10_10_REQUIREMENTS.md#L962) | Как изменить цену предмета. | NOT IMPLEMENTED |
| [L963](P10_10_REQUIREMENTS.md#L963) | Как модерировать жалобы. | NOT IMPLEMENTED |
| [L964](P10_10_REQUIREMENTS.md#L964) | Как посмотреть аналитику. | PASS |
| [L965](P10_10_REQUIREMENTS.md#L965) | Как восстановить ошибочно измененные данные в пределах реализованных механизмов. | NOT IMPLEMENTED |
| [L966](P10_10_REQUIREMENTS.md#L966) | Как подготовить панель к подключению постоянного сервера. | PASS |
| [L968](P10_10_REQUIREMENTS.md#L968) | Инструкция должна быть понятна человеку без опыта программирования. | PASS |

## 23. Итоговые материалы

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L974](P10_10_REQUIREMENTS.md#L974) | Рабочую административную веб-панель. | NOT IMPLEMENTED |
| [L975](P10_10_REQUIREMENTS.md#L975) | Инструкцию локального запуска. | PASS |
| [L976](P10_10_REQUIREMENTS.md#L976) | Перечень реализованных разделов. | PASS |
| [L977](P10_10_REQUIREMENTS.md#L977) | Матрицу ролей и полномочий. | PASS |
| [L978](P10_10_REQUIREMENTS.md#L978) | Описание новых API. | PASS |
| [L979](P10_10_REQUIREMENTS.md#L979) | Описание миграций базы данных. | PASS |
| [L980](P10_10_REQUIREMENTS.md#L980) | Результаты тестирования. | PASS |
| [L981](P10_10_REQUIREMENTS.md#L981) | Скриншоты всех основных разделов. | NOT IMPLEMENTED |
| [L982](P10_10_REQUIREMENTS.md#L982) | Ссылки на коммиты. | PASS |
| [L983](P10_10_REQUIREMENTS.md#L983) | Ссылки на GitHub Actions. | PASS |
| [L984](P10_10_REQUIREMENTS.md#L984) | Известные ограничения. | PASS |
| [L985](P10_10_REQUIREMENTS.md#L985) | Отчет о безопасности. | NOT IMPLEMENTED |
| [L986](P10_10_REQUIREMENTS.md#L986) | Документ KRAPIVA_P10_10_REPORT.md. | PASS |
| [L987](P10_10_REQUIREMENTS.md#L987) | Документ docs/business/P10_11_ARCHITECTURE_HANDOFF.md. | PASS |
| [L988](P10_10_REQUIREMENTS.md#L988) | Актуальный APK, если изменялся Android-клиент и сборка доступна. | BLOCKED |
| [L990](P10_10_REQUIREMENTS.md#L990) | Обнови README.md и необходимую техническую документацию. | PASS |
| [L992](P10_10_REQUIREMENTS.md#L992) | Не публикуй административную панель в открытом интернете. | PASS |
| [L994](P10_10_REQUIREMENTS.md#L994) | Не подключай production-сервер. | PASS |
| [L996](P10_10_REQUIREMENTS.md#L996) | Не совершай покупки. | PASS |
| [L998](P10_10_REQUIREMENTS.md#L998) | Не подключай платные услуги. | PASS |
| [L1000](P10_10_REQUIREMENTS.md#L1000) | Не используй force push. | PASS |
| [L1002](P10_10_REQUIREMENTS.md#L1002) | Не удаляй существующие ветки. | PASS |
| [L1004](P10_10_REQUIREMENTS.md#L1004) | Не изменяй чужие параллельные задачи. | PASS |
| [L1006](P10_10_REQUIREMENTS.md#L1006) | Не начинай P10.11 самостоятельно. | PASS |
| [L1008](P10_10_REQUIREMENTS.md#L1008) | Главная цель — создать безопасный, удобный и реально работающий инструмент управления всей платформой KraPiva, который позволит владельцу самостоятельно развивать приложение после его публикации. | NOT IMPLEMENTED |

## 24. Приоритет № 0 — простота административной панели

| Строка | Критерий | Статус |
| --- | --- | --- |
| [L1012](P10_10_REQUIREMENTS.md#L1012) | Владелец KraPiva не должен обладать навыками программирования для управления платформой. | NOT IMPLEMENTED |
| [L1014](P10_10_REQUIREMENTS.md#L1014) | Простота, скорость и интуитивность интерфейса являются приоритетом № 0 при разработке KraPiva Admin. | NOT IMPLEMENTED |
| [L1018](P10_10_REQUIREMENTS.md#L1018) | Большинство повседневных операций выполняются за 1–3 клика. | NOT IMPLEMENTED |
| [L1019](P10_10_REQUIREMENTS.md#L1019) | Главная страница содержит быстрые действия и ключевые показатели. | PASS |
| [L1020](P10_10_REQUIREMENTS.md#L1020) | Аналитика переключается одним нажатием: сегодня, вчера, 7 дней, 30 дней, 90 дней, всё время или произвольный период. | PASS |
| [L1021](P10_10_REQUIREMENTS.md#L1021) | Предусмотреть глобальный поиск по всей административной панели. | PASS |
| [L1022](P10_10_REQUIREMENTS.md#L1022) | Добавить избранные разделы и быстрый доступ к часто используемым функциям. | PASS |
| [L1023](P10_10_REQUIREMENTS.md#L1023) | Предусмотреть переключение между заранее настроенными серверными окружениями с явным отображением активного окружения. | PASS |
| [L1024](P10_10_REQUIREMENTS.md#L1024) | Отображать состояние сервера, базы данных и основных сервисов. | PASS |
| [L1025](P10_10_REQUIREMENTS.md#L1025) | Позволить включать режим технических работ через интерфейс. | PASS |
| [L1026](P10_10_REQUIREMENTS.md#L1026) | Переключение production-окружения и критические операции должны требовать дополнительного подтверждения, проверки доступности и безопасного отката. | NOT IMPLEMENTED |
| [L1027](P10_10_REQUIREMENTS.md#L1027) | Сложные технические настройки вынести в отдельный раздел «Расширенные настройки». | PASS |
| [L1028](P10_10_REQUIREMENTS.md#L1028) | Не заставлять владельца редактировать JSON, SQL, конфигурационные файлы или исходный код для повседневных операций. | NOT IMPLEMENTED |
| [L1029](P10_10_REQUIREMENTS.md#L1029) | Использовать понятные русскоязычные названия вместо технической терминологии. | PASS |
| [L1031](P10_10_REQUIREMENTS.md#L1031) | Не перегружать интерфейс. Сложность внутренней архитектуры не должна переноситься на пользователя административной панели. | PASS |
| [L1033](P10_10_REQUIREMENTS.md#L1033) | Перед завершением разработки отдельно оцени удобство панели для человека без технического образования и сократи количество действий в наиболее распространенных сценариях. | PASS |
