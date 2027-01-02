#!/usr/bin/env bash
# PROBE. Usage: run.sh <App.app> <out> <iOS major>
set -uo pipefail
app="$1"
out="$2"
major="$3"
here="$(cd "$(dirname "$0")" && pwd)"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
mkdir -p "$out"
work="$(mktemp -d)"
cp "$here"/*.swift "$here/project.rb" "$work/"
PATH="$(dirname "$(command -v pod)"):$PATH" ruby "$work/project.rb" "$work"
runtime="$(xcrun simctl list runtimes ios available -j | MAJOR=$major python3 -c '
import json, os, sys
found = [r for r in json.load(sys.stdin)["runtimes"] if r["version"].split(".")[0] == os.environ["MAJOR"]
         and any(d["name"] == "iPhone 17" for d in r.get("supportedDeviceTypes", []))]
found.sort(key=lambda r: [int(p) for p in r["version"].split(".")])
print(found[-1]["identifier"])
')"
echo "=== $runtime"
device="$(xcrun simctl create probe 'iPhone 17' "$runtime")"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl install "$device" "$app"
TEST_RUNNER_APP_ID="$bundle" xcodebuild test -project "$work/Touch.xcodeproj" \
    -scheme Touch -destination "id=$device" -derivedDataPath "$work/build" \
    -resultBundlePath "$work/result.xcresult" >"$out/log.txt" 2>&1 || true
grep -E "Test Case .*(passed|failed)|error:|NOTE probe:" "$out/log.txt" || tail -40 "$out/log.txt"
xcrun xcresulttool export attachments --path "$work/result.xcresult" --output-path "$out/shots" >/dev/null 2>&1 || true
xcrun simctl shutdown "$device" || true
xcrun simctl delete "$device" || true
