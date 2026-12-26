#!/bin/bash
# Builds the probe for the simulator and runs it. No Xcode project, nothing of the app.
set -euo pipefail
cd "$(dirname "$0")"
python3 server.py 2> server.log &
server=$!
trap 'kill $server' EXIT
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
device=$(xcrun simctl list devices available -j | python3 -c 'import json,sys; d=json.load(sys.stdin)["devices"]; print([x["udid"] for k in sorted(d) if "iOS" in k for x in d[k] if x["name"].startswith("iPhone")][-1])')
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" > /dev/null
for v in bound today; do
    mkdir -p "build/$v.app"
    xcrun swiftc -sdk "$sdk" -target arm64-apple-ios17.0-simulator main.swift -o "build/$v.app/Probe"
    cp "Info-$v.plist" "build/$v.app/Info.plist"
    codesign --force --sign - "build/$v.app"
    xcrun simctl install "$device" "build/$v.app"
done
# Twice: the second start shows what the first left on the phone.
for v in bound today; do
    echo "== start $v"
    perl -e 'alarm 180; exec @ARGV' xcrun simctl launch --console-pty "$device" "dev.genos.probe.$v" 2>&1 | grep -v "^$" || echo "no output"
    echo "left with ${PIPESTATUS[0]}"
done
echo "== requests the server saw"
sort server.log | uniq -c
