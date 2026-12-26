#!/usr/bin/env bash
# Probe only. Usage: probe-pictures.sh <App.app> <output folder>
set -euo pipefail
app="$1"
out="$2"
mkdir -p "$out"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c \
    'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
codesign -d --entitlements - "$app" 2>&1 | head -30 || true
failed=0
for run in light:light:large:written,rest dark:dark:large:written \
    japanese:light:large:japanese large-text:light:accessibility-extra-extra-extra-large:written; do
    IFS=: read -r variant appearance size sets <<<"$run"
    device="$(xcrun simctl create probe 'iPhone 17' "$runtime")"
    xcrun simctl boot "$device"
    xcrun simctl bootstatus "$device" -b >/dev/null
    if [ "$variant" = japanese ]; then
        xcrun simctl spawn "$device" defaults write -g AppleLanguages -array ja-JP
        xcrun simctl spawn "$device" defaults write -g AppleLocale ja_JP
        xcrun simctl shutdown "$device"
        xcrun simctl boot "$device"
        xcrun simctl bootstatus "$device" -b >/dev/null
    fi
    xcrun simctl ui "$device" appearance "$appearance"
    xcrun simctl ui "$device" content_size "$size"
    xcrun simctl install "$device" "$app"
    mkdir -p "$out/$variant"
    TEST_RUNNER_PROBE_VARIANT="$variant" TEST_RUNNER_PROBE_SETS="$sets" \
        bash scripts/test-touch.sh "$device" "$bundle" "$out/$variant" || failed=1
    xcrun simctl spawn "$device" log show --last 12m --style compact \
        --predicate 'eventMessage CONTAINS "GENOSPROBE"' >"$out/$variant/probe-log.txt" 2>&1 || true
    grep GENOSPROBE "$out/$variant/probe-log.txt" | sed 's/.*GENOSPROBE/GENOSPROBE/' || true
    xcrun simctl shutdown "$device" || true
    xcrun simctl delete "$device" || true
done
exit $failed
