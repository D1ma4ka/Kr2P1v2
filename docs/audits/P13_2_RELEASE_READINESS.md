# KraPiva P13.2 — готовность к выпуску

**Статус этапа — IN PROGRESS.** Тестовые пакеты P13.2 собраны. Открытые проверки указаны в [матрице требований](P13_2_REQUIREMENTS_MATRIX.md).

| Условие | Статус |
| --- | --- |
| Backend, миграции и OpenAPI | PASS, 100/100 после изменения поиска в `7133a36`. При параллельной Android-сборке первый запуск дал 99/100 из-за тайм-аута блокировки. Отдельная перепроверка миграций и последовательный полный прогон прошли |
| Android JVM, lint и сборка | PASS локально на `ac06185`. JVM 56/56 с изолированным PostgreSQL-стендом Smart Bar. Расширенный тест и lint собраны на `8934505` |
| Android instrumentation и сквозные сценарии | Основной набор, дневник, восстановление сессии, флаги и счётчик запросов главной прошли на `ac06185`. Проверка итогового кандидата в GitHub Actions |
| Admin и Business в Chromium | PASS в Chromium, включая desktop, 390 px и две темы |
| Release по четырём ABI, AAB, подпись, установка, контрольные суммы | Пакеты `ea5004b` проверены локально. Запуск x86_64 подтверждён на Android 35 для `f8a8de0`, `4e3bddf` и `9096c28` |
| Полный Release на изолированном API и обновление тестового APK | Обновление тестового Debug с P13.1 на `9096c28` сохранило сессию, черновик и подборку. Функциональный прогон оптимизированного Release открыт |
| Полноценная проверка MapKit | BLOCKED, требуется ключ для тестового пакета |
| Обновление установленного рабочего Android | BLOCKED, требуется ключ выпуска |
| Итоговые снимки, BEFORE/AFTER и замеры | IN PROGRESS. Android 35 и локальный HTTP описаны в отдельных отчётах |
| Доступ к production, свежая копия и проверка восстановления VPS | BLOCKED, отдельное разрешение владельца |

## Пакеты QA

Четыре APK с тестовой подписью v2/v3, AAB без подписи и контрольные суммы находятся в `/workspace/shared/downloads/KraPiva-P13.2-QA/`. Исходная ревизия приложения `839fdb3b14ced06496ac33e38b979c5f61317bf7`. Проверен нулевой diff исходников и Gradle-конфигурации приложения и ресурсов до ревизии Android CI `6f27449fe716c9e8d65c8775c3eb42a0f21876f7`. Метаданные Gradle не определили Git из отдельного worktree. Происхождение записано в `SOURCE_COMMIT.txt` и подтверждено проверкой git diff и журналами сборки. [Прогон Android](https://github.com/D1ma4ka/Kr2P1v2/actions/runs/47676098915)

Каждый APK проверен `zipalign -c -P 16 4`, `aapt dump badging` и `apksigner verify`. Bundletool 1.18.3 проверил AAB с четырьмя ABI, библиотеками MapKit и ресурсами пяти питомцев. `sha256sum -c SHA256SUMS.txt` прошёл для пяти пакетов и четырёх файлов метаданных. Адрес сборок `https://example.invalid`, пакет `ru.krapiva.app`, `versionCode=6`, `versionName=0.1.0-p13.2`. SHA-256 QA-сертификата `fe1065bf88b2a9ed557848fd7f9e4bafc0aca52bbc94c563c6a558886f0b7626`.

| Файл | Байты | SHA-256 |
| --- | ---: | --- |
| `KraPiva-P13.2-QA-arm64-v8a.apk` | 37 571 486 | `7cf6d6b52a95b81cc0741c80ddc21b0314bcf01a8e9175f75d51cb55f715a3be` |
| `KraPiva-P13.2-QA-armeabi-v7a.apk` | 30 051 238 | `acb63dec6c65b0a14cf0c6c32502e16e486f94abd4d187577c197c3a8ab7f2c9` |
| `KraPiva-P13.2-QA-x86_64.apk` | 39 848 850 | `5d3dd4407e65c01a8c4429c270a3b29845b9728a9c5c2e1d47380f1e2bfbd0df` |
| `KraPiva-P13.2-QA-x86.apk` | 40 274 822 | `00ddbc2a306a5fb1f7068eaa2ea4625d8799f7b986cce5c9a2e85024e7f2cf20` |
| `KraPiva-P13.2-QA-unsigned.aab` | 60 712 210 | `fd96a376371fdb9c1adfe1444c6881c3a6a717435b447cb5abff58b382d58f5b` |
