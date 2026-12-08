#!/usr/bin/env bash
set -euo pipefail

adb install -r -t android/app/build/outputs/apk/debug/app-debug.apk
adb install -r -t android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell setprop log.tag.KP132Search DEBUG
arguments=()
if [[ "${P132_OBSERVE_WITHOUT_SCROLLING:-}" == true ]]; then
  arguments=(-e p132ObserveWithoutScrolling true)
fi
result=0
adb shell am instrument --user 0 -w -r \
  -e p132Timing true \
  -e class 'ru.krapiva.app.catalog.P132CatalogAcceptanceTest#measuresWarmTabSwitchesAndLiveCatalogRequests' \
  "${arguments[@]}" \
  ru.krapiva.app.debug.test/androidx.test.runner.AndroidJUnitRunner | tee work/p132-android-timing-catalog.txt || result=1
grep -Fq 'OK (1 test)' work/p132-android-timing-catalog.txt || result=1
test "$(grep -c 'p132AndroidTiming=sample=' work/p132-android-timing-catalog.txt)" = 10 || result=1
adb logcat -d -s KP132Search:D '*:S' -v brief | tee work/p132-android-timing-search-phases.txt
jq -Rc 'fromjson? | select(.msg=="request completed" and .route=="/v1/positions") | {time,requestId,statusCode,durationMs}' \
  work/android-api.log | tee work/p132-android-timing-server-search.txt
exit "$result"
