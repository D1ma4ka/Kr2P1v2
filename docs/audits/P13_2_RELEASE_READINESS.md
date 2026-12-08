# KraPiva P13.2 — готовность к выпуску

**Комплект для внутреннего QA собран. Публичный выпуск — BLOCKED.** Актуальные APK и AAB собраны из `fb05d19`. Для публичного выпуска остаются открытый P1 в профиле, подпись выпуска и проверка обновления рабочего пакета, MapKit и аппаратные сценарии Android. [Матрица требований](P13_2_REQUIREMENTS_MATRIX.md)

| Условие | Статус |
| --- | --- |
| Backend, миграции и OpenAPI | PASS, 100/100, миграции и OpenAPI в итоговом прогоне. [Backend CI](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47675363858) |
| Android JVM, lint и сборка | PASS. JVM 56/56 на `ac06185` с изолированным PostgreSQL-стендом Smart Bar. GitHub Actions повторил сборку, обычный JVM-набор и lint на `e0180be`. [GitHub Actions](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47698732256/job/146237669356) |
| Android instrumentation и сквозные сценарии | PASS в `47705387267`. Пройдены 27 основных сценариев, дневник, холодное восстановление, 3 сценария под флагами и обход обеих тем. Тест устройства повторил 20 сочетаний навигации, CameraX проверен в регрессии. [Регрессия](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47705387267/job/146258718240) · [Флаги и темы](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47705387267/job/146258718227) · [Устройства](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47705387267/job/146258718216) |
| Admin и Business в Chromium | PASS, включая desktop, 390 px и две темы и проверку переключения окружений по HTTPS. [Браузерные проверки](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47675363858/job/146163885819) |
| Release по четырём ABI, AAB, подпись, установка, контрольные суммы | Четыре локальных QA APK и AAB проверены. Четыре APK до подписания совпали по SHA-256 с GitHub Actions. CI подписал и установил x86_64 APK, MainActivity запустилась за 1 628 мс. [Журнал Android](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47705387267/job/146258718216) |
| Release на изолированном API и обновление тестового APK | В `47849678725` прошли установка подписанного x86_64 QA Release, вход, восстановление сессии, поиск, карточка и подтверждённая API публикация через HTTPS. В `47705387267` обновление тестового Debug с P13.1 сохранило сессию, черновик и подборку. Проверены рекомендация обновления, примечания и действие «Позже». [Release HTTPS](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47849678725/job/146734866354) · [Обновление Debug](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47705387267/job/146258718216) |
| Полноценная проверка MapKit | BLOCKED, требуется ключ для тестового пакета |
| Обновление установленного рабочего Android | BLOCKED, требуется ключ выпуска |
| Итоговые снимки, BEFORE/AFTER и замеры | IN PROGRESS. Android 35 и локальный HTTP описаны в отдельных отчётах |
| Стабильность редактирования профиля | Открыт P1. В `7910e21` зафиксировано падение процесса Compose после успешного сохранения профиля, на участке сценария до контрольного кадра с фото. В двух других прогонах сценарий прошёл. Воспроизводимая причина пока не установлена. [Бэклог](P13_2_BUG_BACKLOG.md) · [Последний успешный повтор](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47705387267/job/146258718240) |
| Доступ к production, свежая копия и проверка восстановления VPS | BLOCKED, отдельное разрешение владельца |

## Пакеты предыдущего прогона `6c29f5e`

Четыре APK с тестовой подписью v2/v3, AAB без подписи и контрольные суммы находятся в `/workspace/shared/downloads/KraPiva-P13.2-QA-6c29f5e/`. Сборка выполнена из рабочего дерева `6c29f5e724184cea4301dd55916662d4edf75332`. Исходники приложения, конфигурация Gradle и ресурсы совпадают с `5f26f8b3b9f86560e178de901bd850fdac7a7ba4` и соответствуют CI на `e0180be`. `SOURCE_COMMIT.txt` фиксирует Git tree приложения, версии инструментов, настройки и команды сборки. [Прогон Android](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47698732495)

Каждый APK проверен `zipalign -c -P 16 4`, `aapt dump badging`, `apksigner verify` и `unzip -tq`. Bundletool 1.18.3 проверил AAB. В его архиве подтверждены четыре ABI, библиотеки MapKit и ресурсы пяти питомцев. `sha256sum -c SHA256SUMS.txt` прошёл для пяти пакетов и двух файлов метаданных. Адрес сборок `https://example.invalid`, пакет `ru.krapiva.app`, `versionCode=6`, `versionName=0.1.0-p13.2`. SHA-256 QA-сертификата `2451be858a05337559b75ece343ab8d641f9efff409c98110e995061440a1736`.

Конфигурация AAB задаёт `PAGE_ALIGNMENT_16K`. Во всех ELF-библиотеках `arm64-v8a` и `x86_64` сегменты загрузки выровнены на 16 КиБ. В 32-разрядных `armeabi-v7a` и `x86` библиотека MapKit использует выравнивание на 4 КиБ. Это статическая проверка файлов.

Независимые сборки CI на `6c29f5e`, `712e27b` и `fd8f16c` дали те же SHA-256 для всех четырёх APK до подписания. SHA-256 неподписанного x86_64 APK — `ffed796db6a9301e268052b66e6afa6e0ad9b9ce7d7c4a786d7586b75e551baa`. Размеры AAB совпадают. SHA-256 CI и локального AAB различаются, оба AAB проверены отдельно. Встроенное поле AGP `version-control-info.textproto` содержит `NO_SUPPORTED_VCS_FOUND`. Происхождение фиксируют Git checkout, дерево исходников, журнал сборки и `SOURCE_COMMIT.txt`. [Сборка и контрольные суммы CI](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47705387267/job/146258718216)

На программном эмуляторе Cloud подтверждён установленный файл с SHA-256 локального подписанного x86_64 APK. `am start -W` вернул `Status: ok` для MainActivity. Диалог ANR системного интерфейса перекрыл контрольный кадр. Визуальный запуск и время оцениваются по Android 35 в GitHub Actions.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 571 496 | `3d3d1c0eefca45630f51c916a1e92946c67eba76837909ae1d254add678109bc` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 051 248 | `09c2e6149e938f21fdf0addc00141524d7490064101292dd9f75a382d915cd53` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 848 860 | `ad35b8e07c5f652ec67541432e9b3c55f5f9731b3525c7ace47da26efd016534` |
| `KraPiva-P13.2-QA-x86.apk` | 40 274 832 | `7695a8ee9e431ee83ec789366f2ac983e83cf82575f210a0b0e7a0349cda82ab` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 718 697 | `8ebf3fe5c69938b0762f40bdb157912d322716ed055349003ace7d9c80f276b3` |

## Сборки и HTTPS от 7 декабря 2026

Собраны четыре APK и AAB из дерева Android `54372c2305ba53644dea8ce9febb421d3526ae31` на `4bdc4fc`. APK используют новый локальный QA-сертификат SHA-256 `5920f8e435eccf5326d9471c8f91a5698a81a20daa07cf5e6df05f992f03a567`. Проверены v2/v3, ZIP и выравнивание, package `ru.krapiva.app`, `versionCode=6` и `versionName=0.1.0-p13.2`. AAB без подписи прошёл Bundletool 1.18.3, проверены версия и библиотеки четырёх ABI. Адрес этих пакетов — `https://example.invalid`. Установка допускается на чистое тестовое устройство с соответствующим ABI. Для проверки обновления нужен APK с тем же сертификатом.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 571 498 | `c86f657866dc9ce576910678f0519e5e418f54f9d1d47806550a3bafaebdb655` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 051 250 | `5a232b2152425d6a6ecb09592d5a870a32f3c824795cd72487d21420965814b6` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 848 862 | `bdc7e2ef782ceb22fa297b2f05886d9bec806946abe448e446367ec0acd76573` |
| `KraPiva-P13.2-QA-x86.apk` | 40 274 834 | `bb4274a1805f8e6aff5df86d5a44420d56ff44e9188539633026f70b67ea6f07` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 718 610 | `72fd5c05b6d5ad43b26b7960901f16f55774207d244879f9c7eea71fb56c3063` |

Локальные пакеты и метаданные сохранены в закрытом каталоге `/workspace/work/p13.2/qa-4bdc4fc-private/`. Сверка `sha256sum -c SHA256SUMS.txt` прошла. Для повторной сборки необходимо выбрать `4bdc4fc`, выполнить из `android/` отдельно `KRAPIVA_PROD_API_BASE_URL=https://example.invalid ./gradlew --no-daemon -PkrapivaSplitApks=true assembleRelease` и `KRAPIVA_PROD_API_BASE_URL=https://example.invalid ./gradlew --no-daemon bundleRelease`. Повторная локальная подпись другим QA-ключом изменит суммы подписанных APK.

Отдельный контур `api.krapiva.test:53443` принимает запросы на loopback и передаёт их синтетическому Fastify. На хосте проверены доверенная и недоверенная цепочки сертификатов, вход, профиль, повтор записи с одним ключом идемпотентности и сверка ID через API. В CI режим `p132_focus=release-https` собирает отдельный x86_64 Release с временным тестовым CA, которому доверяет только `api.krapiva.test` в этой сборке. Прокси открывает CONNECT только к этому имени и порту. [Функциональный прогон QA Release](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47755503127)

## Предыдущий комплект `9ca66cd`

Локальные четыре APK и AAB собраны из коммита `9ca66cd072d9627a76cb6db27a3174be2de0ebdc`, дерево `android/app` — `a8cc44f4b1e8c9850154bf6fd7516b32fa0376a0`. У APK тестовые подписи v2/v3 с SHA-256 сертификата `c5d77e44380b05b496c9407caac6a4c14b63c71f10c4542dbd799674cee20327`. Подтверждены ABI, версия `0.1.0-p13.2`, код `6`, выравнивание ZIP и целостность. AAB без подписи прошёл Bundletool 1.18.3, `PAGE_ALIGNMENT_16K` и выравнивание сегментов всех четырёх ELF в каждом 64-битном ABI. Этим пакетам задан `https://example.invalid`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 526 243 | `b5bd8e4e7e1297f1eff88d6f7b6a135b42c76c272641f2b40f6f33a44adb1ae8` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 005 995 | `2f18d1f703874144f1b3ac4d87eb26dc8a4caf05764509bd9fe228a8f2e9fe77` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 803 607 | `43c1dcf3ba84f1567dae6dad4a4fcf00345316d4c5e366e92ef39234cc27642b` |
| `KraPiva-P13.2-QA-x86.apk` | 40 229 579 | `de3eba73f0ae4ae8635181417424cafc2d1314a0b98fa28d40c8b592e2c113e4` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 719 203 | `06347424be974e10d06f2829fb02340a37203176a33678f54762bd50f1708d05` |

Файлы, контрольные суммы и происхождение сохранены в закрытом каталоге `/workspace/work/p13.2/qa-9ca66cd-private/`. Для повторной сборки применяются команды секции выше на `9ca66cd`. Контрольные суммы APK после повторной подписи другим QA-ключом изменятся. Для проверки файла используйте `sha256sum -c SHA256SUMS.txt` в папке комплекта.

Прогон на `e03577e` подтвердил установку отдельного оптимизированного x86_64 QA Release с временным тестовым CA, вход в синтетический аккаунт и переход в профиль и редактор. Пять холодных запусков восстановили авторизованную главную через TLS. Пять тёплых пересозданий сохранили PID. Прогон `d50fc3b` с кодом кандидата добавил поиск, открытие карточки и публикацию чекина без фото через HTTPS. Интерфейс показал подтверждение, независимое чтение Fastify нашло одну запись с ожидаемым ID позиции. [Расширенный прогон](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47845288254/job/146721768212) · [Подтверждение на экране](evidence/p13.2/d50fc3b-checkin-confirmation.png) [Установка и TLS](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47841247286) · [Замеры](P13_2_PERFORMANCE_REPORT.md)

Обычный x86_64 QA Release из независимой сборки CI `848c1a3` прошёл установку и холодный запуск MainActivity за 1 487 мс. CI проверил отдельные APK всех ABI и AAB. Пользовательский код совпадает с `9ca66cd`. Контрольные суммы APK до подписи отличаются от локальных файлов. [Установка и четыре ABI](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47843981443/job/146714836313) · [Повтор HTTPS на том же коде](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47843988101/job/146714921363)

## Комплект `e496b09` предыдущего прохода

Четыре QA APK v2/v3 и AAB без подписи собраны на `e496b098dc790c8b6ed9c17753f6ee84b6bf6996`, дерево `android/app` — `d9a7728138403b63a54ee4a5d84ca0310f4ab490`. SHA-256 QA-сертификата `b93e80d628630341a16bdea4d4b69b831a3071b4a0f3b3051f22da7f2db48ec8`. Подтверждены пакет `ru.krapiva.app`, `versionCode=6`, `versionName=0.1.0-p13.2`, соответствие ABI, целостность ZIP, `zipalign` и выравнивание сегментов всех ELF arm64-v8a и x86_64. Bundletool 1.18.3 подтвердил AAB и конфигурацию `PAGE_ALIGNMENT_16K`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 526 243 | `d859119abd214951e3bd99e98577fe6e3274c6c3714a9f099b903ebe8f025c94` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 005 995 | `ca2452a888bc5a991889124fd09ac065c8ad7570a752230919b1255aff7856db` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 719 206 | `69725a3b8e9ab85aaad27c37ad55a93b3e1c2b39b7be8c52acbac8ce94330813` |
| `KraPiva-P13.2-QA-x86.apk` | 40 229 579 | `173749eedd562f36d112eaf771ccae4f73f926f933089c46701c781b2c2f5288` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 803 607 | `8ad2c9aa4c89bbe7d47102b95ead6a554183b317b5c1283de8802878f7e61a80` |

Комплект и файлы `SIZES_BYTES.txt`, `SHA256SUMS.txt`, `SOURCE_COMMIT.txt`, `UNSIGNED_APK_SHA256.txt` находятся в закрытом каталоге `/workspace/work/p13.2/qa-e496b09-private/`. Сверка `sha256sum -c SHA256SUMS.txt` прошла. Для повторной сборки используйте `e496b09` и команды с `KRAPIVA_PROD_API_BASE_URL=https://example.invalid` из предыдущего раздела. Контрольные суммы APK изменятся при использовании другого QA-сертификата.

Этот путь относился к предыдущей Cloud-сессии. В текущей сессии наличие пяти файлов не подтверждено. Отдельный артефакт `16074383230` в GitHub Actions хранит результаты HTTPS-сценария. GitHub подтвердил ZIP размером 815 185 байт с SHA-256 `c16733d46816a52aff34e6999fc8d1f481182277a02d32ec95479e77dffc5df5`. Загрузка ZIP из Cloud вернула HTTP 403. Функциональное прохождение подтверждено полным журналом job. [Метаданные артефакта](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47849678725/artifacts/16074383230) · [Журнал Android](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47849678725/job/146734866354)

## Комплект QA `f578d8d`

Четыре APK с тестовой подписью v2/v3 и AAB без подписи собраны из одного checkout `f578d8d862349db20c7e047573a7afe49f1b4ab9`, дерево `android/app` — `861df0ee4c25b39525b60025186cc9febb064690`, дерево основных исходников — `1a39de88e9403e2a95d165efeaa2f8060dad7192`. JDK 21.0.9, Gradle 8.11.1, SDK 36 и Build Tools 35.0.0. Подтверждены отдельные ABI, пакет `ru.krapiva.app`, код 6, версия `0.1.0-p13.2`, целостность ZIP и `zipalign -c -P 16 4`. Bundletool 1.18.3 подтвердил AAB и `PAGE_ALIGNMENT_16K`. Все ELF-сегменты загрузки arm64-v8a и x86_64 выровнены минимум на 16 КиБ. SHA-256 QA-сертификата `60ca41615db0bbf6e15843fe8dd399524e13b12934c557629cdb2b043b777418`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 526 243 | `6c34a9658bbd572c28b6b3beeaaec4f0ce7413a4a7662e22f9c97d47a023cbfe` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 005 995 | `6c7f0e997142cbef01ece7cd155373340abf72b2732253b8bd09ce7302e92e31` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 803 607 | `a51e96454884eff4db1423eb9c4b655037ccce2d1121f0d9a4d421e6377b13db` |
| `KraPiva-P13.2-QA-x86.apk` | 40 229 579 | `3e3537bd3db7a48021c014d1164a11b742f5d59ff4f5157affa5963cbd2c1a4f` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 726 196 | `7a031e4de6eb19b0b562e6602bf49b0fd0787cd20bb5386a311977776ffe3c43` |

Комплект лежит в `/workspace/shared/downloads/KraPiva-P13.2-QA-f578d8d/`. Архив `/workspace/shared/downloads/KraPiva-P13.2-QA-f578d8d.zip` прошёл проверку ZIP. SHA-256 архива `862b4513013250ff758d946fdd10968d7eaf38b6bcc6e8449fa5e4653ba725a9`. Внутри также находятся происхождение, размеры, хеши исходных APK и `SHA256SUMS.txt`. Сверка `sha256sum -c SHA256SUMS.txt` прошла. В локальных пакетах указан зарезервированный адрес `https://example.invalid`. Функциональный HTTPS-прогон использует отдельный экземпляр из тех же исходников с локальным QA CA. [Проверка кандидата](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47870049228)

## Условия публичного запуска

Диагностика комнаты питомца дала p95 65 и 93 мс в двух Debug-прогонах на эмуляторе с ручным продвижением часов Compose. Плавность на телефоне требует контрольного замера в Release. [Замеры](P13_2_PERFORMANCE_REPORT.md)

| Условие | Оставшаяся проверка |
| --- | --- |
| Стабильность профиля | Проверить KP-132-12 на реальном Release и устранить воспроизводимое падение процесса перед выпуском. [Бэклог](P13_2_BUG_BACKLOG.md) |
| Карта, тайлы, маркеры и кластеры | Предоставить действующий ключ MapKit для тестируемого пакета через действующий механизм конфигурации |
| Выпуск и обновление установленной версии | Предоставить разрешённый контур подписи, предыдущую подписанную рабочую сборку и отдельный HTTPS API для функционального прогона Release с тестовыми данными |
| Оптическая камера, фонарик и доступность | Предоставить физический Android для съёмки этикетки, фонарика и проверки сценариев TalkBack |
| Эксплуатация и восстановление VPS | Отдельно согласовать доступ, свежую резервную копию и проверку восстановления в изолированном контуре. [Порядок восстановления](../deployment/BACKUP_RESTORE.md) |

## Состояние при аварийной остановке

На `494c819` успешно завершились Backend 100/100, Admin и Business Chromium и изолированная проверка PostgreSQL и медиа. На `f578d8d` отдельный x86_64 QA Release подтвердил вход, восстановление сессии, профиль, редактор, карточку из поиска и независимую серверную проверку публикации через HTTPS. Дополнительный диагностический прогон Release с измерением кадров и PSS оставлен на проверку журнала. [Итог Backend](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47873535400) · [Release HTTPS](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47870049228) · [Диагностика Release](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47871866239)

## Комплект `033cae5` после возобновления

Четыре QA APK v2/v3 и AAB без подписи собраны из `033cae59129e0af334be44d31e179003fbed1d6d`. Дерево `android/app` — `7ef01dd81c1b7d05f3d1cff4e9f9759e71204e71`, дерево `android/app/src/main` — `589b761177f30e1ef339aace7e2ca750e5dd0ae6`. Проверены `ru.krapiva.app`, код 6, версия `0.1.0-p13.2`, четыре ABI, целостность ZIP, `zipalign -c -P 16 4`, Bundletool 1.18.3, `PAGE_ALIGNMENT_16K` и сегменты загрузки ELF arm64-v8a и x86_64. SHA-256 тестового сертификата `e9674307162840e96466f3bb6872dcbe244cf86d8cb80bc2f8285b04e5f0781b`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 542 627 | `53ab438674a80b5aab0875599117fae7e5dd2935cca95b32c3da0a4ccc081ae6` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 022 379 | `c426c3d0680c793967c86f0bef4ac1fac054d6cbd2fefee124739bf26d87db27` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 819 991 | `530d819c47e5b97203a6123cbd1a82cc096b274e3faba0fe76abc2a4994c754c` |
| `KraPiva-P13.2-QA-x86.apk` | 40 245 963 | `3974cc08cf393ceccfdf2a6f45924297bc0e2520b6013ad536f88f64ca61f80e` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 730 496 | `7ed65b35ec24e57bf3fd3b150152a1c2ffbb6bab84d8e256129edbeabbe1a2b8` |

Архив `/workspace/shared/downloads/KraPiva-P13.2-QA-033cae5.zip`, 208 364 987 байт, SHA-256 `f2d1da3084d6d1e18fe5b7c0a29588d6f711208c74e3abf11b4b706909d05185`. `unzip -tq` и `sha256sum -c SHA256SUMS.txt` прошли. Архив использует `https://example.invalid`. Для сквозного теста CI собирает вариант с теми же основными исходниками, адресом изолированного API и отдельной тестовой цепочкой TLS.

## Комплект `336096c`

Четыре QA APK v2/v3 и AAB без подписи собраны из `336096c6e923fcf8e2a0b7e29fd263de6aa3bc71`. Дерево `android/app` — `c30dafe48718d769865ebd1c935df46904251c04`, дерево `android/app/src/main` — `e888b3241dcfd656e3d1df633dbed2e057255a9f`. Подтверждены `ru.krapiva.app`, код 6, версия `0.1.0-p13.2`, четыре ABI, ZIP, `zipalign -c -P 16 4`, Bundletool 1.18.3, `PAGE_ALIGNMENT_16K` и сегменты загрузки ELF arm64-v8a и x86_64. SHA-256 QA-сертификата `6483d3d8fc242734e8bf035601bf566fb912c6547a48f385be91364d0a008fbe`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 542 627 | `7521f42c614e6a235b52556768b23783b59b4bfac465380bc0326d66af19aa5f` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 022 379 | `73e038588c6ec2262527941e1cd734719397d2f1dbaa17051e2eedba49cd780a` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 819 991 | `a1ee5832dfc60a17ee5ea2533068ee0465c59af47a7205446d6bf3d14d3b07f0` |
| `KraPiva-P13.2-QA-x86.apk` | 40 245 963 | `08181f7bcffdf71a39ebe709a964dfd4f43c64bb75ca798919d1fdfe7fa6a661` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 732 803 | `3bc148b98d80ea33b444377a43738125fbe054c093616ccfe2886c3540573` |

Архив `/workspace/shared/downloads/KraPiva-P13.2-QA-336096c.zip`, 208 367 294 байта, SHA-256 `12c373db4cdd0f728996eb92861e72273f94665611dd2ac520987b91d140e2ff`. Проверены содержимое ZIP и все файлы по `SHA256SUMS.txt`. Пакеты используют `https://example.invalid`. [Функциональный CI через QA HTTPS](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47881029345)

Подписанный x86_64 QA Release из тех же основных исходников прошёл через изолированный HTTPS. Подтверждены вход, профиль и редактор, пять холодных запусков с восстановлением сессии, пять пересозданий Activity в том же процессе, поиск, открытие позиции и один опубликованный чекин с независимой сверкой ID на сервере. Сняты данные памяти и кадров после шести жестов прокрутки детальной карточки. [Журнал Release](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47881029345/job/146845705645) · [Артефакт](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47881029345/artifacts/16086808674)

## Воспроизведение комплекта `336096c` · 8 декабря 2026

Архив из предыдущей сессии отсутствовал. Четыре QA APK и AAB заново собраны из `336096c6e923fcf8e2a0b7e29fd263de6aa3bc71` в отдельном checkout. Сборку воспроизвели с тем же адресом `https://example.invalid`, Gradle 8.11.1, SDK Platform 36, Build Tools 35.0.0 и Temurin 21.0.13.1. Новый QA-сертификат имеет SHA-256 `aba778dee59694cbd12b462c449bac0f2f2c214fca6c6a452c0a07a6a944ca6a`. Подтверждены подписи APK v2/v3, четыре ABI, пакет `ru.krapiva.app`, код 6, версия `0.1.0-p13.2`, проверка ZIP и `zipalign -c -P 16 4`. Bundletool 1.18.3 подтвердил четыре ABI и `PAGE_ALIGNMENT_16K`. Проверены все ELF-сегменты `arm64-v8a` и `x86_64` и отсутствие подписи AAB.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 542 627 | `2ce47a9140ce02cfd41e79b434c839c7b7c74b4e96b8d4d62074ec285f49a461` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 022 379 | `d85b382c9b4fd706df824d2616a284d1442576a2de0e8db4e6d4de6d047dd2bd` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 819 991 | `45f3df77577e3e2ffaf1318ef4365cadd36604be1dd7f6b2cf7bc77e7870da2f` |
| `KraPiva-P13.2-QA-x86.apk` | 40 245 963 | `c47ab6d19eaaf7b2d53f2bc7fbb0a7cc7630ca0337c1e17c866793dac10e5a4d` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 732 801 | `4afeec9a90d51427e84b1c53e0dc70c1ed1f569d6808c1a05c5d6b439d50789d` |

Архив в текущей Cloud-сессии `/workspace/shared/downloads/KraPiva-P13.2-QA-336096c.zip` занимает 208 366 709 байт. SHA-256 `f120bb774922dfc0cda9936514f21c1528ab7d303d897a28dcad537f3fa7edce`. `SHA256SUMS.txt` подтверждает пять пакетов и файлы `SOURCE_COMMIT.txt`, `SIZES.txt`. Размеры APK совпали с первым комплектом. Размер AAB сократился на 2 байта относительно архива от 7 декабря.

## Комплект QA `f533eee` · 8 декабря 2026

После добавления диагностики Android оба варианта Release собраны из `f533eeed69e595bf46bfe74d7dcb8d2fd1bdd1db`. Дерево `android/app` — `9ea7f418c2da4c0f743314985eb5035cbe86adbe`, дерево `android/app/src/main` — `8ef93840e4a167e48ce8c77baa4d46c825ee9cb2`. Повторены проверки APK v2/v3, четырёх ABI, ZIP, `zipalign -c -P 16 4`, AAB без подписи, Bundletool 1.18.3, `PAGE_ALIGNMENT_16K` и ELF arm64-v8a и x86_64. Использован тот же новый QA-сертификат, что у воспроизведённого комплекта `336096c`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 542 627 | `b27a1b9a3fdba2d7d582e82df2eb52bc313177c909ee329b64bb3f9c8e07afae` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 022 379 | `d55b723bc5ea3aaa886a04fdfb8224c52df69527f0fc9ff33c22997232bf804d` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 819 991 | `6e6e857d4f1f5dd78da8e0f7d2b1bfdca419621874e2fcfd5b538b18262abd92` |
| `KraPiva-P13.2-QA-x86.apk` | 40 245 963 | `803a3b893a185e29582cd501c07d13be32ebaac1c9571386bc761f942dd78726` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 732 362 | `fc26d19024036396b2dd51ce7016528b710c14fa0c7eff79e8cddb3a367a2539` |

Архив `/workspace/shared/downloads/KraPiva-P13.2-QA-f533eee.zip` занимает 208 366 270 байт, SHA-256 `31b32aa26fe58be33c5172b1f21ef75deda39d9ece4e888aa872a638349d38a1`. Пакеты используют `https://example.invalid`. Размеры четырёх APK совпали с воспроизведённым `336096c`, у AAB разница −439 байт. В обоих архивах есть `SOURCE_COMMIT.txt`, `SIZES.txt` и `SHA256SUMS.txt`.

На том же SHA подписанный x86_64 QA Release через отдельный изолированный HTTPS прошёл вход, пять холодных восстановлений сессии, пять пересозданий Activity, профиль, поиск, карточку и публикацию с независимой HTTP-сверкой. [Функциональный Release](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/48004662583/job/147268000287) · [Замеры PSS и кадров](P13_2_PERFORMANCE_REPORT.md#контроль-release-f533eee-на-android-35)

## Комплект QA `5c8e018` с исправлением профиля

Четыре QA APK v2/v3 и AAB без подписи собраны из `5c8e0188801c7eb96564d1b7302afbbf09d7b7f7`. Дерево `android/app` — `c63c9b84c3bc2d9411cb5f4785fabc2dde77ef69`, дерево `android/app/src/main` — `4439325002b14a505ba627ad954d6a67c2893398`. Пакет `ru.krapiva.app`, код 6, версия `0.1.0-p13.2`, адрес `https://example.invalid`. Подтверждены четыре ABI, ZIP, `zipalign -c -P 16 4`, Bundletool 1.18.3, `PAGE_ALIGNMENT_16K` и сегменты ELF для arm64-v8a и x86_64. Использован QA-сертификат с SHA-256 `aba778dee59694cbd12b462c449bac0f2f2c214fca6c6a452c0a07a6a944ca6a`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 542 627 | `884d9b25f7841d2eff3d05b4b274124766f74a26135c1c5d9efde0ea86813f32` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 022 379 | `be5968f7eb7dd52aa08eca9c56055012619110400cecd544560d1e8dc8404677` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 819 991 | `222894e9315a4b91ab8314855e526400c2e0fafabf6f17e3d9ab3d5091047c65` |
| `KraPiva-P13.2-QA-x86.apk` | 40 245 963 | `c559a9e3310014416083d6e79ecccce820dda85e7b06695dbba14c532e1bc2d8` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 732 571 | `65c0f448d58ab78fe49221611a3221d6720aa01d6db132f3b5ec6267a7b6f0b0` |

Архив `/workspace/shared/downloads/KraPiva-P13.2-QA-5c8e018.zip` занимает 208 366 479 байт. SHA-256 `790f9100c4fde3a7cdd4c831414688e66e658649a8a0827163fa72156ea636bf`. Размеры APK совпали с `f533eee`, AAB вырос на 209 байт. `SHA256SUMS.txt` подтверждает пакеты и метаданные. Функциональный подписанный x86_64 QA Release из того же SHA подтвердил профиль, вход, восстановление сессии, поиск и публикацию с независимым чтением API через изолированный стенд. [Функциональный Release](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/48008042714/job/147279043096)

## Комплект QA `f4186d1`

Из одного checkout `f4186d10f1cf4724a227957628f81c98cff03a76` собраны четыре QA APK v2/v3 и AAB без подписи. Дерево `android/app` — `5b5b447aa9e4c51f4e6ee031cdfcc85e555a05ca`, дерево `android/app/src/main` — `569e361e82f9a844058ea7e4d0b4b421fd4b6a6f`. Temurin 21.0.13.1, Gradle 8.11.1, SDK Platform 36, Build Tools 35.0.0. Пакет `ru.krapiva.app`, код 6, версия `0.1.0-p13.2`, адрес `https://example.invalid`. Проверены все ABI, подписи APK, ZIP и `zipalign -c -P 16 4`. Bundletool 1.18.3 подтвердил `PAGE_ALIGNMENT_16K`, проверены сегменты ELF для `arm64-v8a` и `x86_64`. SHA-256 тестового сертификата `a56d4f9b05dd8f966385a0dd60c8cca0d753503685078c8033eb4863c92c0b81`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 587 880 | `eb01e719ea0850f1569e51bbc21119b00fb5931ccbee90d1294efe2403d6c28a` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 067 632 | `42d9553b64da7780329245d1a1ffb8e29ebf8e67caff554602600c250b05478d` |
| `KraPiva-P13.2-QA-x86.apk` | 40 291 216 | `404a01d4671bf20286b86a15033b31f4c8a95c3aee84503afd0caa7187750008` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 865 244 | `458dfe24411922fb64760683979b452d8f3a5b55ffe76e5c7ff9cc873e775d90` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 733 967 | `72cf529fc2aa229dc40fdda1b550869e4a6f4cd26b98642a1a086d165b23f352` |

Архив `/workspace/shared/downloads/KraPiva-P13.2-QA-f4186d1.zip` занимает 208 589 585 байт. SHA-256 `e3bd5cf1eee3c03d5e5a83ebd7da61f1ec38fe3ea734f56e2696615cc3f00d37`. Внутри `SOURCE_COMMIT.txt`, `SIZES.txt`, `SHA256SUMS.txt`, сведения о подписи и метаданные. Проверены ZIP, `sha256sum -c SHA256SUMS.txt` и совпадение суммы копии в общем каталоге Cloud.

Функциональный x86_64 QA Release из того же дерева Android проверен с изолированным HTTPS и временным QA CA. Подтверждены вход, профиль, холодное восстановление сессии, каталог и чекин с независимым чтением API. [Release CI](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/48115109378/job/147651935373) · [Основная регрессия](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/48115114699/job/147652924239)

## Комплект QA `fb05d19`

Из checkout `fb05d19f7b5f7e4802cbacd635c27f4d9f6602fb` собраны четыре QA APK v2/v3 и AAB без подписи. Дерево `android/app` — `0c9222fb292365f77b57890f3668edecdb7e2e51`, дерево `android/app/src/main` — `d6e34e1cea58f4c354f6af387780d84514efc6b7`. Temurin 21.0.13.1, Gradle 8.11.1, SDK Platform 36, Build Tools 35.0.0. Пакет `ru.krapiva.app`, код 6, версия `0.1.0-p13.2`, адрес `https://example.invalid`. Проверены ABI, подписи APK, ZIP, `zipalign -c -P 16 4`, AAB через Bundletool 1.18.3, `PAGE_ALIGNMENT_16K` и сегменты ELF для `arm64-v8a` и `x86_64`. APK используют тот же QA-сертификат, что и комплект `f4186d1`, SHA-256 `a56d4f9b05dd8f966385a0dd60c8cca0d753503685078c8033eb4863c92c0b81`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 587 880 | `0cf22e02d622cc7571648ee776f9c36b18f557edba000a86a3e734aaf94ac681` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 067 632 | `37ab2a81eaa360c029d0ed03a2f9b0eab59c3158fc94e084eabc6936ce0fe270` |
| `KraPiva-P13.2-QA-x86.apk` | 40 291 216 | `f39a6ba3546b6db5c8ac3c560f2d903e3ce4f752bd91ce30fc40dc4a06c3c2d6` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 865 244 | `2abf4229f59ad510167e49fb6cb1406bf76e706c4c4939dcb2f2030ad141c106` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 734 023 | `877a7f63223020ee93c2150e0521dbac26032e2832a4b7defc888f3033b0aeaf` |

Архив `/workspace/shared/downloads/KraPiva-P13.2-QA-fb05d19.zip` занимает 208 589 641 байт, SHA-256 `b7bdc90cd56b30a7585f4d794e5d7fa4ce137644da09570a47f3f2a24ae9be97`. Проверены целостность копии в общем каталоге Cloud и суммы пяти пакетов и метаданных по `SHA256SUMS.txt`.

Функциональный x86_64 QA Release из `fb05d19` прошёл вход, холодное восстановление сессии, профиль, поиск и подтверждённый API чекин через изолированный HTTPS. [Release CI](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/48119752420/job/147666918524)

## Ресурсы для оставшейся приёмки

| Критерии | Действие владельца | Проверка после подключения |
| --- | --- | --- |
| 5.6, 14.1, 16.1, 16.2 | Предоставить физический Android для изолированного QA и физическую этикетку с известным в тестовом каталоге GTIN | Оптическое распознавание и фонарик. Системная тактильная отдача при оценке, сохранении и реакции питомца. PSS, кадры Release и повтор серии поиска на обычном HTTPS |
| 10.1, 16.2 | Передать `MAPKIT_API_KEY` для проверяемого `applicationId` через защищённую конфигурацию среды | Время первого отображения карты, тайлы, маркеры, кластеры и переход между картой и списком |
| 17.2 | Предоставить устройство или эмулятор с доступной службой TalkBack | Порядок фокуса, подписи действий и публикация чекина с TalkBack |
| 20.2, 20.3 | Предоставить разрешённый контур подписи и предыдущий рабочий APK `ru.krapiva.app` с совместимым сертификатом | Подписать кандидат через контур и проверить обновление поверх предыдущей установки с сохранением сессии и локальных данных |
