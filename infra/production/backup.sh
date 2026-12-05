#!/usr/bin/env bash
# Run as root on the VPS. The decryption identity stays off the server.
set -euo pipefail
umask 077

root=/opt/krapiva
settings=/etc/krapiva
out=/var/backups/krapiva
install -d -m 0700 "$out"
exec 9>/run/lock/krapiva-production.lock
flock -w 30 9
compose=(docker compose --env-file "$settings/compose.env" -f "$root/compose.production.yaml")

check=(curl --fail --silent --show-error --max-time 4 http://127.0.0.1:53001/health/ready)
"${check[@]}" >/dev/null
test -s "$settings/backup-recipients.txt"
command -v age >/dev/null
scratch=$(mktemp -d "$out/.staging.XXXXXXXX")
restart_api=false
cleanup() {
  result=$?
  trap - EXIT
  if "$restart_api"; then
    "${compose[@]}" up -d --wait --wait-timeout 120 api || result=1
  fi
  rm -rf -- "$scratch"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Coordinate DB and media while the API and its workers are stopped.
# Operators must keep other writers stopped while this lock is held.
api=$("${compose[@]}" ps -q api)
test -n "$api"
restart_api=true
"${compose[@]}" stop api
"${compose[@]}" exec -T db pg_dump -U krapiva_owner -d krapiva -Fc --no-owner --no-acl >"$scratch/database.dump"
docker cp "$api:/data/media/." - >"$scratch/media.tar"
install -m 0600 "$settings/compose.env" "$settings/api.env" "$scratch"
"${compose[@]}" up -d --wait --wait-timeout 120 api
restart_api=false
"${check[@]}" >/dev/null

"${compose[@]}" exec -T db pg_restore --list <"$scratch/database.dump" >/dev/null
tar -tf "$scratch/media.tar" >/dev/null
backup="krapiva-$(date -u +%Y%m%dT%H%M%SZ).tar.gz.age"
(
  cd "$scratch"
  sha256sum database.dump media.tar compose.env api.env >SHA256SUMS
  tar -czf - database.dump media.tar compose.env api.env SHA256SUMS
) | age -R "$settings/backup-recipients.txt" >"$scratch/$backup"
test -s "$scratch/$backup"
mv -- "$scratch/$backup" "$out/$backup"
find "$out" -maxdepth 1 -type f -name 'krapiva-*.tar.gz.age' -mtime +13 -delete
printf '%s\n' "Backup complete: $backup"
