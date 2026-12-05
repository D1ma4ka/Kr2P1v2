# KraPiva P13 · управление VPS

На VPS Compose и резервы выполняет администратор. Сначала проверьте, что путь и имя проекта соответствуют рабочему окружению. По умолчанию приведённая конфигурация использует отдельный проект `krapiva-production`.

```bash
cd /opt/krapiva
kr=(docker compose --env-file /etc/krapiva/compose.env -f /opt/krapiva/compose.production.yaml)
"${kr[@]}" ps
"${kr[@]}" start db api
"${kr[@]}" stop api db
"${kr[@]}" logs --since 30m --tail 200 api db
curl -fsS --max-time 5 http://127.0.0.1:53001/health/live
curl -fsS --max-time 5 http://127.0.0.1:53001/health/ready
```

Команда `start` применяется после первого успешного развёртывания уже созданных контейнеров. До остановки согласуйте период недоступности и убедитесь, что резервное копирование или выкладка завершились. После включения Docker и перезагрузки контейнеры с политикой `unless-stopped` поднимутся, если их ранее явно не остановили.

Скопируйте `krapiva-monitor.{service,timer}` из `infra/production/` в `/etc/systemd/system/`. После пробного запуска включите `krapiva-monitor.timer`. Скрипт выводит загрузку, RAM, swap, диск, состояние контейнеров, размер БД и состояние API и проверяет давность последней локальной копии.

```bash
systemctl list-timers 'krapiva-*'
journalctl -u krapiva-monitor -u krapiva-backup --since today
docker stats --no-stream
journalctl -u nginx -u ssh -u fail2ban --since today
```

Для диагностики auth агрегируйте статусы из полей `route` и `statusCode` журнала API. Состояние почты проверяется в Admin на приватном доступе или средствами провайдера, реальная доставка — по контрольному письму. Инфраструктурный мониторинг пишет сбой в journald. Внешний канал оповещений и контроль доступности с независимой сети подключаются и проверяются отдельно.

На первоначальном окружении работоспособный HTTPS на имени FATMETAL проверяется отдельно от приложения. Пока существует `/etc/nginx/krapiva-maintenance`, публичные маршруты API возвращают 503. Внутренний health через loopback подходит для проверки контейнера до открытия доступа тестировщикам. Режим снимается после проверки закрытого доступа, контрольной почты и readiness. Состояние продления можно посмотреть командой `systemctl list-timers 'snap.certbot.*'`.
