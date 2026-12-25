#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
app="$1" out="$2"
mkdir -p "$out"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c 'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
device="$(xcrun simctl list devices available -j | python3 -c 'import json,sys; d=json.load(sys.stdin)["devices"][sys.argv[1]]; print(next((x["udid"] for x in d if x["name"]=="iPhone 17"),""))' "$runtime")"
[ -n "$device" ] || device="$(xcrun simctl create probe 'iPhone 17' "$runtime")"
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
echo "TIME ready $SECONDS"
if false; then
# With real taps.
xcrun simctl uninstall "$device" "$bundle"; xcrun simctl install "$device" "$app"
brew install xcodegen >/dev/null 2>&1
cd "$here" && xcodegen generate
brew install ffmpeg >/dev/null 2>&1
xcrun simctl io "$device" recordVideo --codec=h264 --force "$out/taps.mp4" >/dev/null 2>&1 &
film=$!
TEST_RUNNER_APP_ID="$bundle" xcodebuild test -project Probe.xcodeproj -scheme Tests \
    -only-testing:Tests/HeldTests/test3Choose -retry-tests-on-failure -test-iterations 3 \
    -destination "id=$device" -resultBundlePath "$out/taps.xcresult" >"$out/taps.log" 2>&1
kill -INT "$film"; wait "$film"
pref genosFrames | tr '|' '\n' >"$out/frames.txt"
mkdir -p "$out/film"
grep PROBE "$out/taps.log" || tail -60 "$out/taps.log"
xcrun xcresulttool export attachments --path "$out/taps.xcresult" --output-path "$out/taps" || true
rm -rf "$out/taps.xcresult"
echo "TIME tapped $SECONDS"
sed -i '' 's/^check() {$/check() { [[ "$1" =~ $ONLY ]] || return 0;/' "$here/../scripts/simulator-check.sh"
ONLY='^(sign-in-light|sign-in-keyboard-light|sign-in-error|sign-in-large-text|two-step-light|choose-team-(light|dark)|update-(light|large-text)|welcome-light|ask-light|new-group-light|task-description-light|task-write-light|write-light|file-light|picture-light|project-filter-light|projects-light|chats-empty-light|tasks-empty-light|inbox-empty-light|flagged-empty-light|inbox-keyboard-light|chosen-dark|found-dark|capture-message-light)$' \
    "$here/../scripts/simulator-check.sh" "$app" "$out/pictures" 2>&1 | grep -v "^SKIP"
echo "TIME done $SECONDS"
fi
