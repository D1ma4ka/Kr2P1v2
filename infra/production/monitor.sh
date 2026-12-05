#!/usr/bin/env bash
# Systemd captures output in journald. Script fits a server without a metrics stack.
set -euo pipefail

settings=/etc/krapiva
compose=(docker compose --env-file "$settings/compose.env" -f /opt/krapiva/compose.production.yaml)
result=0

uptime
free -m
swapon --show
df -h /var/lib/docker /var/backups/krapiva
"${compose[@]}" ps db api || result=1
"${compose[@]}" exec -T db pg_isready -U krapiva_owner -d krapiva || result=1
"${compose[@]}" exec -T db psql -X -U krapiva_owner -d krapiva -Atc 'SELECT pg_database_size(current_database())' || result=1
for path in live ready; do
  curl -fsS --max-time 4 -o /dev/null "http://127.0.0.1:53001/health/$path" || result=1
done
if ! df -P /var/lib/docker /var/backups/krapiva | awk 'NR > 1 {used=$5; sub(/%$/, "", used); if (used >= 85) failed=1} END {exit failed}'; then
  echo 'Disk usage at or above 85%'
  result=1
fi
if ! find /var/backups/krapiva -maxdepth 1 -type f -name 'krapiva-*.tar.gz.age' -mmin -1560 -print -quit | grep -q .; then
  echo 'No local backup completed within the last 26 hours'
  result=1
fi
exit "$result"
