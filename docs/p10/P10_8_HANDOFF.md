# P10.8 · Передача

Ветка `codex/p10-8-social-community` продолжает итоговую P10.7 `f6d0755`. Для dev-стенда применить миграции 026 и 027 через обычный backend runner. Проверка готовности требует обе миграции. Сверить вершину с `git ls-remote origin refs/heads/codex/p10-8-social-community` и открыть [отчёт](../../KRAPIVA_P10_8_REPORT.md).

## Миграции и API

Миграция 026 добавляет настройки отметок в `user_profiles` и таблицу `checkin_companions`. Связь создаётся в транзакции создания чекина. Удаление записи и блокировка очищают отметки триггерами. Удаление аккаунта опирается на каскадную ссылку. Старые клиенты могут отправлять прежнее тело и повторять сохранённые запросы.

Миграция 027 добавляет очередь и историю исправлений. Применение меняет только разрешённые поля и записывает обратимое изменение в той же транзакции. При конфликте с более свежим значением сервер возвращает 409. Дубликаты получают обратимую ссылку на возможный дубликат. Для GTIN требуется точное соответствие позиции упаковки и объёма. Пользовательское предложение о меню может быть принято как предупреждение о неактуальности опубликованного меню.

- `PUT /v1/catalog-corrections/{id}` отправляет предложение. UUID запроса повторно используется при повторной отправке того же тела. `targetKey` — UUID, для `barcode` — GTIN.
- `GET /v1/me/catalog-corrections` и `GET /v1/me/catalog-corrections/{id}/history` возвращают предложения пользователя. `POST /v1/me/catalog-corrections/{id}/clarification` передаёт уточнение по версии запроса. `GET /v1/me/catalog-correction-events` возвращает последние решения владельцу.
- `GET /v1/moderation/catalog-corrections` поддерживает очередь по статусу. `GET /v1/moderation/catalog-corrections/{id}/history` возвращает историю решений. `POST /v1/moderation/catalog-corrections/{id}/decision` принимает `version`, `action`, `reason` и при необходимости `value`. Действия `accepted`, `rejected`, `needs_info`, `restored`. Доступ проверяет действующая роль модератора или администратора.
- Для привязки к другой упаковке модератор указывает UUID позиции. При нескольких штрихкодах на карточке исправление принимает старый и новый через запятую. Для принятия материала как нового изображения требуются вложение, HTTPS-источник и подтверждение прав.
- Уведомления приходят в существующий центр Android при открытии и обновлении. Подключение внешней доставки и production-домена требует отдельной настройки. [Контракт](../api/openapi.yaml) · [App Links и Universal Links](P10_8_PROFILE_LINKS.md)

## Проверки

Backend — `npm run build`, `npm run openapi`, `node --env-file=../.env --test --test-concurrency=1 dist/test/*.test.js` на отдельной PostgreSQL 17.7. Android — `./gradlew assembleDebug assembleDebugAndroidTest lintDebug testDebugUnitTest`. GitHub Actions запускает существующую приёмку на Android 35 при push с изменениями Android или backend. [Снимки и PNG](evidence/p10-8/)
