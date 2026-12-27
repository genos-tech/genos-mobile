#!/usr/bin/env bash
# macOS only. Takes the pictures of the App Store page from a simulator build, in English and in
# Japanese, at the two sizes of the store: a 6.3-inch iPhone (1206×2622) and a 6.9-inch one
# (1320×2868). They show the invented workspace of the simulator check, never a person's data.
# Usage: store-pictures.sh <App.app> <output folder>
# The app is built for the simulator with EXPO_PUBLIC_SIMULATOR_CHECK=1 and
# EXPO_PUBLIC_TEST_SESSION=1, as `ci.yml` builds it for the simulator check.
# Writes `<output folder>/<size>/<en|ja>/<number>-<name>.jpg`: JPEG, because the store takes no
# picture with transparency. Ends with 1 if a picture could not be taken.
set -euo pipefail

app="$1"
out="$2"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c \
    'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"

device=""
done_with_device() {
    [ -z "$device" ] && return
    xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
    xcrun simctl delete "$device" >/dev/null 2>&1 || true
    device=""
}
trap done_with_device EXIT

# opened <screen>: waits until the app says that the screen is there.
opened() {
    local data seen="" try
    data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
    for try in $(seq 360); do
        seen="$(/usr/libexec/PlistBuddy -c 'Print :genosOpenedScreen' \
            "$data/Library/Preferences/$bundle.plist" 2>/dev/null || true)"
        [ "$seen" = "$1" ] && return
        sleep 0.5
    done
    echo "the screen '$1' did not open (saw '${seen:-nothing}')." >&2
    return 1
}

# The app's own time zone, a whole number of hours from UTC, in which it is now between 8:42 and
# 9:41: the times in the chats are then before the 9:41 of the status bar.
morning_zone() {
    local hour minute offset
    hour="$((10#$(date -u +%H)))"
    minute="$((10#$(date -u +%M)))"
    offset=$((9 - hour))
    [ "$minute" -le 41 ] || offset=$((8 - hour))
    [ "$offset" -ge -12 ] || offset=$((offset + 24))
    [ "$offset" -le 14 ] || offset=$((offset - 24))
    # The signs of these names are the other way round: Etc/GMT-5 is UTC+5.
    if [ "$offset" -ge 0 ]; then echo "Etc/GMT-$offset"; else echo "Etc/GMT+$((-offset))"; fi
}

# picture <file> <expected screen> <light|dark> [launch arguments...]
picture() {
    local file="$1" screen="$2" appearance="$3" try
    shift 3
    # A fresh install, so that nothing of the last picture is left.
    xcrun simctl uninstall "$device" "$bundle" >/dev/null 2>&1 || true
    sleep 2
    xcrun simctl install "$device" "$app" || return 1
    xcrun simctl ui "$device" appearance "$appearance" || return 1
    # Now and then a simulator does not know yet the app it has just installed.
    for try in 1 2 3 4; do
        SIMCTL_CHILD_TZ="$(morning_zone)" xcrun simctl launch "$device" "$bundle" \
            -genosExpectedScreen "$screen" \
            -genosTestSession 1 -genosTestStore 1 "$@" >/dev/null && break
        [ "$try" -lt 4 ] || return 1
        sleep 5
    done
    opened "$screen" || return 1
    sleep 6 # what moves has come to rest
    xcrun simctl io "$device" screenshot "$file.png" >/dev/null || return 1
    node "$(dirname "$0")/check-picture.mjs" "$file.png" || return 1
    sips -s format jpeg -s formatOptions 95 "$file.png" --out "$file.jpg" >/dev/null || return 1
    rm "$file.png"
}

failed=0
taken=0
# take <name> <expected screen> <light|dark> [launch arguments...]: in the language of the loop.
take() {
    local name="$1"
    shift
    if picture "$folder/$name" "$@" ${language[@]+"${language[@]}"}; then
        taken=$((taken + 1))
        echo "OK $folder/$name"
    else
        failed=$((failed + 1))
        echo "FAIL $folder/$name" >&2
    fi
}

for model in 'iPhone 17' 'iPhone 17 Pro Max'; do
    done_with_device
    device="$(xcrun simctl create genos-store "$model" "$runtime")"
    xcrun simctl boot "$device"
    xcrun simctl bootstatus "$device" -b >/dev/null
    xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged \
        --batteryLevel 100 --wifiBars 3 --cellularBars 4
    case "$model" in *Max) size=6.9 ;; *) size=6.3 ;; esac
    for code in en ja; do
        language=()
        [ "$code" = ja ] && language=(-AppleLanguages '(ja)' -AppleLocale ja_JP)
        folder="$out/$size/$code"
        mkdir -p "$folder"
        # The order is the order on the page. The list and its reasons: the store page draft.
        take 1-chats chats light
        take 2-thread thread light -genosTestPath /chat/test-chat-2/thread/test-chat-2-2
        take 3-inbox inbox light -genosTestPath /inbox
        take 4-tasks tasks light -genosTestPath /tasks
        take 5-task task light -genosTestPath /task/test-task-214
        take 6-ask ask light -genosTestPath /ask -genosTestAsk done
        take 7-call call light -genosTestHuddle call-5 -genosTestPath /call
        take 8-project project light -genosTestPath /project/1
        take 9-notes notes light -genosTestPath /notes
        take 10-dark chats dark
    done
done

echo "$taken pictures taken, $failed failed."
[ "$failed" = 0 ]
