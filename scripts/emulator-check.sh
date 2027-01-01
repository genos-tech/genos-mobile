#!/usr/bin/env bash
# Installs a build with the simulator check on the Android device or emulator that `adb` sees, opens
# the main screens and takes their screenshots. A screen fails when the app is gone, or when the
# picture stays empty; the others go on, and the check fails at the end. Every wait has a time
# limit and says what it waited for, so a stuck or dead emulator fails in minutes.
# Usage: emulator-check.sh <app.apk> <output folder>
set -euo pipefail

apk="$1"
out="$2"
app=dev.genosai.app.dev
mkdir -p "$out"
failed=()

# limit <seconds> <what is waited for> <command>...
limit() {
    local seconds="$1" what="$2" rc=0
    shift 2
    timeout -k 10 "$seconds" "$@" || rc=$?
    [ "$rc" = 0 ] && return 0
    [ "$rc" = 124 ] && what="$what (no end after ${seconds}s)"
    echo "Stopped at: $what, exit $rc" >&2
    return "$rc"
}

echo "Waiting for an emulator"
limit 180 "no emulator appeared (did it start? see its log)" adb wait-for-device
echo "Waiting for Android to start"
limit 420 "Android did not finish starting" \
    adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
echo "Installing the app"
limit 240 "installing the app" adb install -r "$apk" >/dev/null
# The system's own "isn't responding" boxes of a slow emulator would stand in every picture.
limit 60 "turning the error boxes off" adb shell settings put global hide_error_dialogs 1
for one in window_animation_scale transition_animation_scale animator_duration_scale; do
    limit 60 "turning $one off" adb shell settings put global "$one" 0
done

# check <name> <light|dark> <path> [en|ja] [text size] [more of the address]
check() {
    local name="$1" look="$2" path="$3" language="${4:-en}" size="${5:-1.0}" more="${6:-}" night=no
    [ "$look" = dark ] && night=yes
    local address="genos-dev://?genosTestSession=1&genosTestPath=$path$more"
    case "$path" in
        /sign-in*) address="genos-dev://?genosTestPath=$path$more" ;;
    esac
    if show; then
        echo "ok   $name"
        return
    fi
    echo "FAIL $name"
    limit 30 "reading the log of $name" adb logcat -d '*:E' ReactNativeJS:V >"$out/$name-log.txt" || true
    failed+=("$name")
    # Without a device the other screens would only wait for their limits one after another.
    limit 30 "the emulator is gone after $name" adb shell true || exit 1
}

# Opens the screen of `check` and takes its picture. Each line hands a failure on: `set -e` does
# not work inside an `if`.
show() {
    limit 30 "$name: closing the app" adb shell am force-stop "$app" || return 1
    limit 30 "$name: light or dark" adb shell cmd uimode night "$night" >/dev/null || return 1
    limit 30 "$name: text size" adb shell settings put system font_scale "$size" || return 1
    limit 30 "$name: language" \
        adb shell cmd locale set-app-locales "$app" --locales "$language" >/dev/null || return 1
    limit 30 "$name: emptying the log" adb logcat -c || return 1
    limit 90 "$name: opening the screen" \
        adb shell "am start -W -a android.intent.action.VIEW -d '$address' $app" >/dev/null || return 1
    sleep "${WAIT:-7}"
    local said=1
    for _ in 1 2 3 4 5; do
        limit 30 "$name: taking the picture" adb exec-out screencap -p >"$out/$name.png" || return 1
        said=0
        node "$(dirname "$0")/check-picture.mjs" "$out/$name.png" || said=$?
        [ "$said" = 0 ] && break
        sleep 3
    done
    if [ "$said" != 0 ]; then
        echo "$name: the picture stayed empty" >&2
        return 1
    fi
    limit 30 "$name: the app is gone" adb shell pidof "$app" >/dev/null || return 1
}

check sign-in-light light /sign-in
check sign-in-dark dark /sign-in
check chats-light light /chats
check chats-dark dark /chats
check chats-japanese light /chats ja
check chats-large-text light /chats en 2.0
check chat-light light /chat/test-chat-2
check chat-dark dark /chat/test-chat-2
check inbox-light light /inbox
check tasks-light light /tasks
check task-light light /task/test-task-214
check notes-light light /notes
check ask-light light /ask
check capture-light light /capture
check account-light light /account

limit 30 "setting the text size back" adb shell settings put system font_scale 1.0
if [ "${#failed[@]}" -gt 0 ]; then
    echo "Failed: ${failed[*]}" >&2
    exit 1
fi
