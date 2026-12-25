#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
app="$1" out="$2"
mkdir -p "$out"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c 'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
device="$(xcrun simctl create probe 'iPhone 17' "$runtime")"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
pref() {
    /usr/libexec/PlistBuddy -c "Print :$1" "$(xcrun simctl get_app_container "$device" "$bundle" data)/Library/Preferences/$bundle.plist" 2>/dev/null
}
shot() { # name, wait for screen, args
    local name="$1" screen="$2"; shift 2
    xcrun simctl uninstall "$device" "$bundle" >/dev/null 2>&1
    xcrun simctl install "$device" "$app"
    xcrun simctl launch "$device" "$bundle" -genosExpectedScreen "$screen" -genosTestSession 1 "$@" >/dev/null
    local end=$((SECONDS + 60))
    while [ $SECONDS -lt $end ] && [ "$(pref genosOpenedScreen)" != "$screen" ]; do sleep 1; done
    sleep 4
    xcrun simctl io "$device" screenshot "$out/$name.png" >/dev/null 2>&1
    echo "TRAIL $name | opened=$(pref genosOpenedScreen)"
}
chat=(-genosTestPath /chat/test-chat-2 -genosTestPress search-chat -genosTestQuery hours)
for i in 1 2 3 4; do shot "once-$i" search-chat "${chat[@]}"; done
for ms in 0 100 300 500 700 0 100 300 500 700; do shot "press-$ms-$SECONDS" search-chat "${chat[@]}" -genosTestPressAfter $ms; done
for i in 1 2; do shot "renamed-$i" search-chat "${chat[@]}" -genosTestChatChange 1; done
shot renamed-later search-chat "${chat[@]}" -genosTestTypeLater 1 -genosTestChatChange 1
# With real taps.
xcrun simctl uninstall "$device" "$bundle"; xcrun simctl install "$device" "$app"
brew install xcodegen >/dev/null 2>&1
cd "$here" && xcodegen generate
TEST_RUNNER_APP_ID="$bundle" xcodebuild test -project Probe.xcodeproj -scheme Tests \
    -destination "id=$device" -resultBundlePath "$out/taps.xcresult" >"$out/taps.log" 2>&1
grep PROBE "$out/taps.log" || tail -60 "$out/taps.log"
xcrun xcresulttool export attachments --path "$out/taps.xcresult" --output-path "$out/taps" || true
rm -rf "$out/taps.xcresult"
