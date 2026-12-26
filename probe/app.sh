#!/usr/bin/env bash
# Probe only: the real app's sign-in check and one real web screen view, in the simulator.
set -uo pipefail
app="$1"
out="$2"
mkdir -p "$out"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c \
    'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
device="$(xcrun simctl create genos-probe 'iPhone 17' "$runtime")"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null

# The same app without the app-bound domains, as `main` builds it.
cp -R "$app" "$out/without.app"
/usr/libexec/PlistBuddy -c 'Delete :WKAppBoundDomains' "$out/without.app/Info.plist"
codesign --force --sign - --preserve-metadata=entitlements "$out/without.app"
echo "with the key:    $(/usr/libexec/PlistBuddy -c 'Print :WKAppBoundDomains' "$app/Info.plist" | tr -d '\n')"
echo "without the key: $(/usr/libexec/PlistBuddy -c 'Print :WKAppBoundDomains' "$out/without.app/Info.plist" 2>&1)"

preference() {
    local data
    data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
    /usr/libexec/PlistBuddy -c "Print :$1" "$data/Library/Preferences/$bundle.plist" 2>/dev/null || true
}

# run <name> <app> <preference> <word that ends the wait> [launch arguments...]
run() {
    local name="$1" which="$2" key="$3" last="$4" got=""
    shift 4
    xcrun simctl uninstall "$device" "$bundle" >/dev/null 2>&1
    xcrun simctl install "$device" "$which"
    xcrun simctl launch "$device" "$bundle" "$@" >/dev/null
    for _ in $(seq 90); do
        got="$(preference "$key")"
        case "$got" in *"$last"*) break ;; esac
        sleep 1
    done
    sleep 2
    xcrun simctl io "$device" screenshot "$out/$name.png" >/dev/null 2>&1
    echo "PROBE $name: ${got:-nothing}"
    xcrun simctl terminate "$device" "$bundle" >/dev/null 2>&1
}

human=(-genosHumanCheck 1x00000000000000000000AA)
for round in 1 2; do
    run "human-without-key-$round" "$out/without.app" genosHumanCheckResult twice "${human[@]}"
    run "human-with-key-$round" "$app" genosHumanCheckResult twice "${human[@]}"
    run "human-with-key-and-flag-$round" "$app" genosHumanCheckResult twice "${human[@]}" -genosProbeBound 1
done
run "web-screen-with-key" "$app" genosProbeSaid ready -genosProbeBoot 1
run "web-screen-without-key" "$out/without.app" genosProbeSaid ready -genosProbeBoot 1
xcrun simctl shutdown "$device" >/dev/null 2>&1
xcrun simctl delete "$device" >/dev/null 2>&1
rm -rf "$out/without.app"
