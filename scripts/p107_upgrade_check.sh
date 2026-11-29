#!/usr/bin/env bash
# Isolated GitHub emulator only. The previous APK uses the same ephemeral debug signer.
set -euo pipefail
device_check() {
  local class=$1 name=$2 theme=${3:-light}
  adb shell am instrument -w -r -e tourTheme "$theme" -e class "$class" ru.krapiva.app.debug.test/androidx.test.runner.AndroidJUnitRunner > "work/p10-$name.instrumentation"
  grep -Eq '^OK \([1-9][0-9]* tests?\)' "work/p10-$name.instrumentation" || { tail -30 "work/p10-$name.instrumentation"; return 1; }
}
adb install work/previous/android/app/build/outputs/apk/debug/app-debug.apk
adb install android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb push work/p10-device-fixture.json /data/local/tmp/p10-fixture.json
device_check 'ru.krapiva.app.ReleaseReadinessTest#seedPreviousInstall' old-install
adb install -r "$P10_APK"
adb shell dumpsys package ru.krapiva.app.debug | grep 'versionCode=3 '
for scenario in upgradedSessionDraftAndScreenTour authEntryScreens; do
  for theme in light dark; do
    if [ "$theme" = dark ]; then adb shell cmd uimode night yes; else adb shell cmd uimode night no; fi
    adb shell am force-stop ru.krapiva.app.debug
    device_check "ru.krapiva.app.ReleaseReadinessTest#$scenario" "$scenario-$theme" "$theme"
  done
done
adb shell cmd uimode night no
device_check 'ru.krapiva.app.offline.LocalStorageTest,ru.krapiva.app.offline.EditorOfflineTest' offline-storage
device_check 'ru.krapiva.app.account.AuthLayoutRegressionTest' auth-layout
mkdir -p work/p10-device-evidence
for trial in 1 2 3 4 5; do
  adb shell am start -S -W -n ru.krapiva.app.debug/ru.krapiva.app.MainActivity | grep -E 'Status:|TotalTime:|WaitTime:'
done > work/p10-device-evidence/cold-start.txt
adb shell dumpsys meminfo ru.krapiva.app.debug | grep -E 'TOTAL PSS|TOTAL RSS|Native Heap|Dalvik Heap' > work/p10-device-evidence/memory.txt
