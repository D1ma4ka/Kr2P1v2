# KraPiva P13 · выпуск и откат

GitHub Actions `Backend foundation` проверяет изменения backend и инфраструктуры на `p13/production-deployment`. После интеграционных проверок с PostgreSQL и SMTP, браузерных тестов и репетиции восстановления workflow сохраняет уже проверенный образ Linux amd64 с SHA исходников, ID образа и SHA-256 файлов. Экспорт привязан к этой ветке. Репозиторий публичный, поэтому артефакт должен содержать только образ из опубликованных исходников и метаданные сборки. Релиз допускается при успешном завершении всего запуска. Оператор выбирает точный SHA и номер этого запуска, затем продвигает образ на VPS в контролируемое окно.

Получить артефакт из доверенного запуска, проверить привязку SHA к ветке и скачать на административную машину. Перенести файлы образа через проверенный SSH. Серверный ключ GitHub создаётся отдельно и подключается как read-only deploy key к Kr2P1v2. Для GitHub сверить host key по официальному списку и проверить `git ls-remote git@github.com:D1ma4ka/Kr2P1v2.git refs/heads/p13/production-deployment`. Личную учётную запись и ключ Mac для чтения GitHub на VPS не копировать. Репозиторий используется как источник манифеста и скриптов для выбранного SHA. [Deploy keys GitHub](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys)

## Backend

1. Сверить окно обслуживания, текущий образ, текущую миграцию и последнюю проверенную копию. Сохранять предыдущий образ и конфигурацию. Остановить прочие источники записи. Перед обновлением выполнить свежий [согласованный backup](BACKUP_RESTORE.md).
2. В каталоге доверенного артефакта выполнить `sha256sum -c SHA256SUMS`. Сверить `source-commit.txt` с успешным запуском, загрузить образ командой `gzip -dc backend.tar.gz | docker image load` с `set -o pipefail`. Запустить `sudo python3 /opt/krapiva/infra/production/verify-release-image.py /path/to/verified-artifact`. Проверка сверяет платформу, слои и идентичность конфигурации образа. Если Docker 29 возвращает digest манифеста OCI, дополнительно проверяется связь этого манифеста с конфигурацией из CI. Сохранить артефакт и SHA для восстановления отдельно от VPS.
3. В одной административной Bash-сессии выполнить `exec 9>/run/lock/krapiva-production.lock` и `flock -n 9`. При занятом lock дождаться завершения другой операции и повторить. Сверить состояние данных после созданной копии и остановить API перед миграцией. Если после снимка были записи, согласовать потери либо снять новый снимок с остановленными записями перед расширением схемы. Обновить root-owned `KRAPIVA_IMAGE` в `/etc/krapiva/compose.env`, установить согласованную ревизию манифеста и проверить `config --quiet`.
4. С тем же lock выполнить из `/opt/krapiva`:

```bash
kr=(docker compose --env-file /etc/krapiva/compose.env -f /opt/krapiva/compose.production.yaml)
"${kr[@]}" up -d --wait --wait-timeout 120 db
"${kr[@]}" stop api
"${kr[@]}" run --rm -T migrate </dev/null
"${kr[@]}" exec -T db psql -X -U krapiva_owner -d krapiva -v ON_ERROR_STOP=1 < infra/production/restrict-migration-ledger.sql
"${kr[@]}" up -d --wait --wait-timeout 120 api
curl -fsS --max-time 5 http://127.0.0.1:53001/health/live
curl -fsS --max-time 5 http://127.0.0.1:53001/health/ready
```

Команды запускают по одной, продолжая только при нулевом коде предыдущей. Сверить оба health по внешнему HTTPS и закрытие DB. Зафиксировать время, SHA, ID образа и проверку, после чего освободить lock.

### Возврат

Сначала сверить ledger с требованиями предыдущего образа. Если он совпадает, под тем же lock вернуть предыдущую конфигурацию и образ, поднять API и проверить локальный и внешний health. Если применены миграции, предыдущая версия ожидает свой точный ledger. Восстановить согласованный предрелизный набор в новые тома, проверить совместимый образ изолированно и согласовать смену данных. После начала новых записей возврат к копии теряет эти записи, поэтому требуется решение владельца и снимок текущего состояния.

## Android

Уточнить DNS-имя, сертификат и устройство. Local development использует `KRAPIVA_DEV_API_BASE_URL` или внутренний адрес эмулятора. Для беты с отдельным package ID на доверенном JDK 21 и SDK 36 выполнить `KRAPIVA_STAGING_API_BASE_URL=https://<dns-host>/ ./gradlew :app:assembleStaging` из `android/`. Сверить package ID, trust chain, SHA-256, подпись, код версии и воспроизводимый SHA источников. Production release использует `KRAPIVA_PROD_API_BASE_URL` и согласованный постоянный signing key. Параметр `KRAPIVA_PROFILE_LINK_HOST` задаёт имя App Links; опубликовать assetlinks для сертификата конкретной сборки и проверить в Android. Выпустить на телефон через доверенный закрытый канал после эмулятора и проверки с мобильной сети.
