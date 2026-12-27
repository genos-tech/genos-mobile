#!/usr/bin/env bash
# macOS only. Taps in the app with XCUITest, whose touches take the same way as those of a finger.
# Usage: test-touch.sh <simulator> <bundle identifier> <output folder>, with the app installed.
set -euo pipefail
device="$1"
bundle="$2"
out="$3"
here="$(cd "$(dirname "$0")/touch" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cp -R "$here/." "$work/"
# The library that CocoaPods writes projects with, so nothing more has to be installed.
pods="$(dirname "$(command -v pod)")"
PATH="$pods:$PATH" ruby "$work/project.rb" "$work"
said=0
TEST_RUNNER_APP_ID="$bundle" xcodebuild test -project "$work/Touch.xcodeproj" -scheme Touch \
    -destination "id=$device" -derivedDataPath "$work/build" \
    -resultBundlePath "$work/touch.xcresult" >"$out/touch-log.txt" 2>&1 || said=$?
grep -E "Test Case .*(passed|failed)|error:|NOTE touch:" "$out/touch-log.txt" || tail -40 "$out/touch-log.txt"
# The pictures it took, and what was on the screen when something failed.
xcrun xcresulttool export attachments --path "$work/touch.xcresult" \
    --output-path "$out/touch" >/dev/null 2>&1 || true
exit "$said"
