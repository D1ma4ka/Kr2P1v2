#!/usr/bin/env bash
# Only the disposable API 35 runner. The regular P3 job keeps its own DB and session.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REF_NAME:-}" == fix/p1332-stabilization ]]
[[ "$(adb get-serialno)" == emulator-* ]]
adb install -r -t android/app/build/outputs/apk/debug/app-debug.apk
adb install -r -t android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
check_method() {
  adb shell pm clear ru.krapiva.app.debug | grep -Fx Success || return 1
  python scripts/check_android_account.py method "$@"
}
result=0
check_method retry 'home.HomeIntegrationTest#revisitingHomeReusesPersonalSummaryAndReloadsPrivateFeed' -e p1332Retry true || result=1
curl --fail --silent http://127.0.0.1:53000/__qa__/catalog-delay |
  jq -e '.homeReads == 4 and .feedReads == 6' || result=1
check_method network 'catalog.CatalogIntegrationTest#cancelsAnInFlightSearchAndRendersTheNewerQuery' -e p132CatalogNetwork true || result=1
curl --fail --silent http://127.0.0.1:53000/__qa__/catalog-delay |
  jq -e '.started == 1 and .cancelled == 1 and .forwarded == 0 and
         .recoveringStarted == 1 and .recoveringForwarded == 1 and
         .breweryReads == 4 and .venueReads == 1' || result=1

# Give the ten writes and their warm-up the same minute budget as the P13.2 run.
sleep "$((60 - $(date -u +%s) % 60))"
check_method timing 'diary.DiaryIntegrationTest#measuresRepeatedPublicationsWithoutPhotos' -e p132Timing true || result=1
[[ "$(grep -oE 'p132DiaryTiming=sample=([1-9]|10) ' work/account-timing.txt | sort -u | wc -l)" == 10 ]] || result=1

mkdir -p work/p7
P132_EDITOR_CHOICES=1 node --env-file=.env scripts/prepare_p7_fixture.mjs
adb push work/p7/android-fixture.json /data/local/tmp/p7-android-fixture.json
(
  trap 'adb shell wm size reset; adb shell wm density reset; adb shell settings delete system font_scale' EXIT
  adb shell wm size 640x1280 && adb shell wm density 320 &&
    adb shell settings put system font_scale 1.3 &&
    check_method editor 'diary.DiaryIntegrationTest#publishesAnUnratedCheckinWithTasteVenueAndCompanion' -e p132EditorChoices true
) || result=1

check_method rotate 'account.ProfilePhotoRecreationTest#recreatesMainActivityWithTwoPendingNativePhotoSelections' -e p1332Rotate true -e p1332Locations true || result=1
curl --fail --silent http://127.0.0.1:53000/__qa__/catalog-delay |
  jq -e '.countryStarted == 1 and .countryCancelled == 1 and .countryForwarded == 0' || result=1
[[ "$(grep -c 'stage=rotation_saved ' work/account-rotate.txt)" == 10 ]] || result=1

# Separate instrumentation processes, same owner and app data. Do not clear between phases.
subscription='social.SocialIntegrationTest#brewerySubscriptionPersistsAndCanBeManaged'
if check_method sub-seed "$subscription" -e p1332Subscription seed; then
  adb shell am force-stop ru.krapiva.app.debug
  python scripts/check_android_account.py method sub-restore "$subscription" -e p1332Subscription restore || result=1
  [[ "$(grep -hoE 'pid=[0-9]+ stage=sub_(register|restore) ' work/account-sub-{seed,restore}.txt |
    cut -d' ' -f1 | sort -u | wc -l)" == 2 ]] || result=1
else
  result=1
fi

# Keep the matched pair off the regular suite's hourly authentication budget.
if [[ "$(git log -1 --format=%s)" == *"[neighbor-trace]"* ]]; then
  adb shell pm clear ru.krapiva.app.debug | grep -Fx Success
  python scripts/check_android_account.py neighbor || result=1
fi

set_experience() {
  docker compose exec -T db psql -v ON_ERROR_STOP=1 -U krapiva_owner -d krapiva -v enabled="$1" <<'SQL'
UPDATE platform_settings SET taste_compatibility=:'enabled',experience_training=:'enabled' WHERE version=1;
SQL
}
trap 'set_experience false' EXIT
set_experience true
suite=social.SocialIntegrationTest
check_method taste "$suite#tasteComparisonRespectsSharingAndOpensDetails" -e tasteAcceptance true || result=1
check_method training "$suite#trainingOffersPreferencesAfterConfirmationAndRemembersCompletion" -e tasteAcceptance true || result=1
check_method hints "$suite#contextualHintsSupportBothThemesDismissalAndReplay" -e tasteAcceptance true || result=1
exit "$result"
