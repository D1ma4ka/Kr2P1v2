# Доказательства приёмки переключателей действий

Проверенный исходный код — [`f18a8190e35ca1b9fefa7a9827758b780626697c`](https://github.com/D1ma4ka/Kr2P1v2/commit/f18a8190e35ca1b9fefa7a9827758b780626697c). Оба прогона GitHub Actions завершились успешно и относятся к этой ревизии.

| Источник | Наблюдение |
| --- | --- |
| [Backend integration](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46596398158/job/142466557470) | `tests 76`, `pass 76`, `fail 0`, `skipped 0`. В журнале прошли `individual switches pause new writes while preserving reads, deletions and safe replays` и `platform settings rollback, minimum versions, announcements and aggregate activity use real data`. |
| [Chromium](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46596398158/artifacts/15462530990) | Действующая административная форма показала предварительное предупреждение о приостановке продаж. Принятие и откат новой конфигурации подтверждены отдельным серверным тестом. |
| [Android 35](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46596398176/job/142466480449) | `BUILD SUCCESSFUL`, `OK (1 test)`. При новой конфигурации Android-клиент прочитал чекин и получил HTTP 503 на новый комментарий. [Журнал instrumentation](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/46596398176/artifacts/15461757645) |
| Локальная сверка PostgreSQL 17.7 | `admin-settings.test.js` и `migrations.test.js`, 3 PASS, 0 FAIL. Стандартное удаление синтетических баз отключено только в локальном скомпилированном помощнике. |

Зачтены L445, L721–L723, L915 и L916. L868 остаётся открытым до проверки изменения доступности через интерфейс Android.
