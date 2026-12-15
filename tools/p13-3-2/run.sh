#!/usr/bin/env bash
# Requires the built backend, local .env, PostgreSQL, Mailpit and Android SDK 36.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p work
export KRAPIVA_FRIENDS_QA="$(mktemp -d "$PWD/work/friends-XXXXXXXX")"
export KRAPIVA_DEV_API_BASE_URL=http://127.0.0.1:53000/
mkdir "$KRAPIVA_FRIENDS_QA/shots"
echo "Screenshots in $KRAPIVA_FRIENDS_QA/shots"
(
    cd backend
    exec node --env-file=../.env ../tools/p13-3-2/stand.mjs
) &
server=$!
cleanup() {
    kill -TERM "$server" 2>/dev/null || true
    wait "$server" || true
    rm -f "$KRAPIVA_FRIENDS_QA"/{session.json,test-key,a/session.enc,b/session.enc}
}
trap cleanup EXIT
for attempt in {1..60}; do
    kill -0 "$server"
    if test -s "$KRAPIVA_FRIENDS_QA/session.json"; then break; fi
    sleep 1
done
test -s "$KRAPIVA_FRIENDS_QA/session.json"
cd android
./gradlew -I ../tools/p13-3-2/friends.gradle :app:testDebugUnitTest --tests '*FriendsEvidenceTest.journey'
# The client process must recover without either original login response.
rm -f "$KRAPIVA_FRIENDS_QA/session.json"
./gradlew -I ../tools/p13-3-2/friends.gradle :app:testDebugUnitTest --tests '*FriendsEvidenceTest.afterRestart'
