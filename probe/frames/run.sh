#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "$0")"
echo "127.0.0.1 listed.test sub.listed.test other.test" | sudo tee -a /etc/hosts >/dev/null
python3 server.py 8765 >server.log 2>&1 &
server=$!
trap 'kill $server' EXIT
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c \
    'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
device="$(xcrun simctl create genos-frames 'iPhone 17' "$runtime")"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
mkdir -p build/Probe.app
xcrun swiftc -sdk "$sdk" -target arm64-apple-ios17.0-simulator main.swift -o build/Probe.app/Probe
cp Info.plist build/Probe.app/Info.plist
codesign --force --sign - build/Probe.app
xcrun simctl install "$device" build/Probe.app
perl -e 'alarm 180; exec @ARGV' xcrun simctl launch --console-pty "$device" dev.genos.probe.frames 2>&1 | grep PROBE
echo "== what the server was asked for"
grep SEEN server.log | grep -v "view=warm" | sort | uniq -c
xcrun simctl shutdown "$device" >/dev/null 2>&1
xcrun simctl delete "$device" >/dev/null 2>&1
