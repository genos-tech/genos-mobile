#!/usr/bin/env bash
# macOS only. Installs a simulator build, proves that the first screen opens, and takes
# screenshots in light and dark. Usage: simulator-check.sh <App.app> <output folder>
set -euo pipefail

app="$1"
out="$2"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
mkdir -p "$out"

# The newest iOS runtime on the machine, on its current standard iPhone.
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c \
    'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
device="$(xcrun simctl create genos-check 'iPhone 17' "$runtime")"
trap 'xcrun simctl shutdown "$device" >/dev/null 2>&1 || true; xcrun simctl delete "$device" >/dev/null 2>&1 || true' EXIT
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null

# preference <key>: what the app wrote there, or nothing.
preference() {
    local data
    data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
    /usr/libexec/PlistBuddy -c "Print :$1" \
        "$data/Library/Preferences/$bundle.plist" 2>/dev/null || true
}

# shoot <name> <light|dark> <expected screen> [launch arguments...]
shoot() {
    local name="$1" appearance="$2" screen="$3"
    shift 3
    # A fresh install for every shot, so nothing from the last one can count as this one's proof.
    xcrun simctl uninstall "$device" "$bundle" >/dev/null 2>&1 || true
    xcrun simctl install "$device" "$app"
    xcrun simctl ui "$device" appearance "$appearance"
    xcrun simctl launch "$device" "$bundle" -genosExpectedScreen "$screen" "$@" >/dev/null
    # Signed in, the app must also have opened its encrypted database and exchanged messages
    # with a web part.
    local seen="" store="" part="" wanted="" wanted_part=""
    case "$screen" in
        sign-in | two-step | welcome) ;; # nothing is opened before it is clear for whom
        *)
            wanted="encrypted"
            wanted_part="ready"
            ;;
    esac
    for _ in $(seq 1 90); do
        seen="$(preference genosOpenedScreen)"
        store="$(preference genosStore)"
        part="$(preference genosWebPart)"
        [ "$seen" = "$screen" ] && [ "$store" = "$wanted" ] && [ "$part" = "$wanted_part" ] && break
        sleep 1
    done
    sleep 3 # let the launch screen fade
    xcrun simctl io "$device" screenshot "$out/$name.png" >/dev/null
    if [ "$seen" != "$screen" ]; then
        echo "FAIL $name: the screen '$screen' did not open (saw '${seen:-nothing}')." >&2
        return 1
    fi
    if [ "$store" != "$wanted" ]; then
        echo "FAIL $name: the encrypted database did not open." >&2
        return 1
    fi
    if [ "$part" != "$wanted_part" ]; then
        echo "FAIL $name: the web part did not answer." >&2
        return 1
    fi
    # Read the whole list first: `grep -q` on a pipe can fail under `pipefail`.
    local running
    running="$(xcrun simctl spawn "$device" launchctl list)"
    if ! grep -q "UIKitApplication:$bundle" <<<"$running"; then
        echo "FAIL $name: the app is not running any more." >&2
        return 1
    fi
    # The line above the tab bar is a system part: a screenshot shows it, this proves it was built.
    if [ "$screen" = "chats" ] && [ -z "$(preference genosLine)" ]; then
        echo "FAIL $name: the line above the tab bar did not appear." >&2
        return 1
    fi
    echo "PASS $name: '$screen' opened and the app is running."
}

# A new install opens on sign-in. The signed-in screens need the test session.
shoot sign-in-light light sign-in
shoot sign-in-dark dark sign-in
shoot sign-in-japanese light sign-in -AppleLanguages '(ja)' -AppleLocale ja_JP
shoot sign-in-error light sign-in -genosTestPath /sign-in-error
shoot sign-in-error-dark dark sign-in -genosTestPath /sign-in-error
shoot two-step-light light two-step -genosTestPath /two-step
shoot two-step-japanese dark two-step -genosTestPath /two-step \
    -AppleLanguages '(ja)' -AppleLocale ja_JP
shoot welcome-light light welcome -genosTestSession 1 -genosTestPath /welcome
# The human check, with its provider's public key for tests that always passes. It needs the
# provider's server, so a check that did not answer is only reported.
shoot sign-in-human-check light sign-in -genosHumanCheck 1x00000000000000000000AA
[ "$(preference genosHumanCheckResult)" = "passed" ] ||
    echo "NOTE sign-in-human-check: the check did not answer." >&2
shoot chats-light light chats -genosTestSession 1
shoot chats-dark dark chats -genosTestSession 1
shoot chats-japanese light chats -genosTestSession 1 -AppleLanguages '(ja)' -AppleLocale ja_JP
xcrun simctl ui "$device" content_size accessibility-large
shoot chats-large-text light chats -genosTestSession 1
xcrun simctl ui "$device" content_size large
# One chat, opened over the list.
chat=(-genosTestSession 1 -genosTestPath /chat/test-chat-2)
shoot chat-light light chat "${chat[@]}"
shoot chat-dark dark chat "${chat[@]}"
shoot chat-japanese light chat "${chat[@]}" -AppleLanguages '(ja)' -AppleLocale ja_JP
xcrun simctl ui "$device" content_size accessibility-large
shoot chat-large-text light chat "${chat[@]}"
xcrun simctl ui "$device" content_size large
# The answers to one of its messages.
thread=(-genosTestSession 1 -genosTestPath /chat/test-chat-2/thread/test-chat-2-2)
shoot thread-light light thread "${thread[@]}"
shoot thread-dark dark thread "${thread[@]}"
shoot thread-japanese light thread "${thread[@]}" -AppleLanguages '(ja)' -AppleLocale ja_JP
# Screens behind a button: the test build opens them itself.
capture=(-genosTestSession 1 -genosTestPath /capture)
shoot capture-light light capture "${capture[@]}"
shoot capture-dark dark capture "${capture[@]}"
shoot capture-japanese light capture "${capture[@]}" -AppleLanguages '(ja)' -AppleLocale ja_JP
# What waits for the person, and an inbox with nothing in it.
inbox=(-genosTestSession 1 -genosTestPath /inbox)
shoot inbox-light light inbox "${inbox[@]}"
shoot inbox-dark dark inbox "${inbox[@]}"
shoot inbox-japanese light inbox "${inbox[@]}" -AppleLanguages '(ja)' -AppleLocale ja_JP
xcrun simctl ui "$device" content_size accessibility-large
shoot inbox-large-text light inbox "${inbox[@]}"
xcrun simctl ui "$device" content_size large
shoot inbox-empty-light light inbox "${inbox[@]}" -genosTestInbox empty
shoot inbox-empty-dark dark inbox "${inbox[@]}" -genosTestInbox empty
shoot inbox-empty-japanese light inbox "${inbox[@]}" -genosTestInbox empty \
    -AppleLanguages '(ja)' -AppleLocale ja_JP
shoot ask-light light ask -genosTestSession 1 -genosTestPath /ask
shoot account-dark dark account -genosTestSession 1 -genosTestPath /account
