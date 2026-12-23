#!/usr/bin/env bash
# macOS only. Installs a simulator build, proves that each screen opens, and takes screenshots.
# A failed screen does not stop the others: it prints what the app recorded, its log and what its
# threads do, and the check fails at the end. Usage: simulator-check.sh <App.app> <output folder>
set -euo pipefail

app="$1"
out="$2"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
program="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Info.plist")"
mkdir -p "$out"

# The newest iOS runtime on the machine, on its current standard iPhone.
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c \
    'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
device="$(xcrun simctl create genos-check 'iPhone 17' "$runtime")"
trap 'xcrun simctl shutdown "$device" >/dev/null 2>&1 || true; xcrun simctl delete "$device" >/dev/null 2>&1 || true' EXIT
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null

# limited <seconds> <command...>: macOS has no `timeout`.
limited() { perl -e 'alarm shift; exec @ARGV' "$@"; }


# value <key> <lines>
value() { sed -n "s/^ *\"\{0,1\}$1\"\{0,1\} = \"\{0,1\}\([^\";]*\)\"\{0,1\};\$/\1/p" <<<"$2"; }

plist_file() {
    echo "$(xcrun simctl get_app_container "$device" "$bundle" data)/Library/Preferences/$bundle.plist"
}

# What the app recorded, as "key = value;" lines, from the system's preferences service.
recorded() { limited 20 xcrun simctl spawn "$device" defaults read "$(plist_file)" 2>/dev/null || true; }

app_pid() { pgrep -f "/$program.app/$program" | head -1 || true; }

# explain <name>: everything that tells why a screen did not get there.
explain() {
    local name="$1" pid
    echo "--- $name: recorded, from the preferences service"
    recorded
    echo "--- $name: recorded, from the file"
    ls -lT "$(plist_file)" 2>&1 || true
    /usr/libexec/PlistBuddy -c Print "$(plist_file)" 2>&1 | grep -v "Apple\|AK" || true
    echo "--- $name: processes"
    ps -axo pid,etime,time,stat,command | grep -E "$program|WebKit" | grep -v grep | cut -c1-170 || true
    uptime
    pid="$(app_pid)"
    if [ -n "$pid" ]; then
        limited 60 sample "$pid" 2 -file "$out/$name-threads.txt" >/dev/null 2>&1 || true
        echo "--- $name: main thread, then JavaScript thread"
        awk '/^    [0-9]+ Thread_/ { show = /main-thread|JavaScript/; n = 0 } show && n++ < 45' \
            "$out/$name-threads.txt" | cut -c1-200 || true
    fi
    limited 100 xcrun simctl spawn "$device" log show --last 4m --style compact \
        --predicate "process == \"$program\"" >"$out/$name-log.txt" 2>&1 || true
    echo "--- $name: the app's log, React and WebKit errors"
    grep -E "facebook|\[genos\]|WebKit|WebContent|Terminated| (E|F) " "$out/$name-log.txt" |
        cut -c1-260 | head -60 || true
    # DIAGNOSIS: values the app had written are flushed when it ends; ones it never wrote are not.
    xcrun simctl terminate "$device" "$bundle" || true
    sleep 5
    echo "--- $name: the file 5 s after the app was ended"
    ls -lT "$(plist_file)" 2>&1 || true
    /usr/libexec/PlistBuddy -c Print "$(plist_file)" 2>&1 | grep genos || true
    echo "--- $name: the service 5 s after the app was ended"
    recorded | grep genos || true
    echo "--- $name: end"
}

# shoot <name> <light|dark> <expected screen> [launch arguments...]
shoot() {
    local name="$1" appearance="$2" screen="$3"
    shift 3
    # A fresh install for every shot, so nothing from the last one can count as this one's proof.
    xcrun simctl uninstall "$device" "$bundle" >/dev/null 2>&1 || true
    if ! xcrun simctl install "$device" "$app" ||
        ! xcrun simctl ui "$device" appearance "$appearance" ||
        ! xcrun simctl launch "$device" "$bundle" -genosExpectedScreen "$screen" "$@" >/dev/null; then
        echo "FAIL $name: the app did not start."
        return 1
    fi
    # Signed in, the app must also have opened its encrypted database and exchanged messages
    # with a web part.
    local start=$SECONDS lines="" seen="" store="" part="" line="" missing="" file="" when=""
    local file_seen="" file_when="never" plist
    plist="$(plist_file)"
    while [ $((SECONDS - start)) -lt 90 ]; do
        lines="$(recorded)"
        seen="$(value genosOpenedScreen "$lines")"
        store="$(value genosStore "$lines")"
        part="$(value genosWebPart "$lines")"
        line="$(value genosLine "$lines")"
        file_seen="$(/usr/libexec/PlistBuddy -c 'Print :genosOpenedScreen' "$plist" 2>/dev/null || true)"
        [ "$file_when" = never ] && [ "$file_seen" = "$screen" ] && file_when="$((SECONDS - start))s"
        missing=""
        [ "$seen" = "$screen" ] || missing="$missing screen"
        if [ "$screen" != "sign-in" ]; then
            [ "$store" = "encrypted" ] || missing="$missing encrypted-database"
            [ "$part" = "ready" ] || missing="$missing web-part"
        fi
        if [ "$screen" = "chats" ] && [ -z "$line" ]; then missing="$missing line-above-tabs"; fi
        [ -z "$missing" ] && break
        sleep 1
    done
    when="$((SECONDS - start))s"
    # DIAGNOSIS: how long after the service the file has it.
    while [ "$file_when" = never ] && [ $((SECONDS - start)) -lt 60 ]; do
        file_seen="$(/usr/libexec/PlistBuddy -c 'Print :genosOpenedScreen' "$plist" 2>/dev/null || true)"
        [ "$file_seen" = "$screen" ] && file_when="$((SECONDS - start))s"
        sleep 1
    done
    echo "INFO $name: service '$seen' '$store' '$part' '$line' after $when; file '$file_seen' after $file_when"
    sleep 3 # let the launch screen fade
    xcrun simctl io "$device" screenshot "$out/$name.png" >/dev/null 2>&1 || missing="$missing picture"
    [ -n "$(app_pid)" ] || missing="$missing running-app"
    if [ -n "$missing" ]; then
        echo "FAIL $name: missing:$missing (screen '${seen:-nothing}', expected '$screen')."
        return 1
    fi
    if [ "$file_when" = never ] && [ "$explained" -lt 3 ]; then
        explained=$((explained + 1))
        explain "$name"
    fi
    echo "PASS $name: '$screen' opened and the app is running."
}

failed=0
explained=0
check() {
    shoot "$@" && return
    failed=$((failed + 1))
    if [ "$failed" -le 2 ]; then explain "$1"; fi
}

# A new install opens on sign-in. The signed-in screens need the test session.
check sign-in-light light sign-in
check sign-in-dark dark sign-in
check sign-in-japanese light sign-in -AppleLanguages '(ja)' -AppleLocale ja_JP
check chats-light light chats -genosTestSession 1
if [ "$failed" -gt 0 ]; then
    # DIAGNOSIS: which part is at fault.
    for part in web store line; do
        shoot "omit-$part" light chats -genosTestSession 1 -genosTestOmit "$part" || true
    done
fi
check chats-dark dark chats -genosTestSession 1
check chats-japanese light chats -genosTestSession 1 -AppleLanguages '(ja)' -AppleLocale ja_JP
# Screens behind a button: the test build opens them itself.
check capture-light light capture -genosTestSession 1 -genosTestPath /capture
check capture-japanese light capture -genosTestSession 1 -genosTestPath /capture \
    -AppleLanguages '(ja)' -AppleLocale ja_JP
check ask-light light ask -genosTestSession 1 -genosTestPath /ask
check account-dark dark account -genosTestSession 1 -genosTestPath /account

# DIAGNOSIS: how often the file misses what the service has. Reads only the file at first, as the
# check did before, so that asking the service cannot change the outcome.
found=0
for i in $(seq 1 24); do
    [ "$SECONDS" -lt 2300 ] && [ "$found" -lt 3 ] || break
    xcrun simctl uninstall "$device" "$bundle" >/dev/null 2>&1 || true
    xcrun simctl install "$device" "$app"
    xcrun simctl launch "$device" "$bundle" -genosExpectedScreen chats -genosTestSession 1 >/dev/null
    plist="$(plist_file)"
    start=$SECONDS
    has=""
    while [ $((SECONDS - start)) -lt 45 ]; do
        has="$(/usr/libexec/PlistBuddy -c Print "$plist" 2>/dev/null | grep -E 'genos(Opened|Store|Web|Line)' | tr -s ' \n' ' ' || true)"
        [ "$(grep -o = <<<"$has" | wc -l)" -eq 4 ] && break
        sleep 1
    done
    echo "INFO again-$i: after $((SECONDS - start))s the file has:$has"
    if [ "$(grep -o = <<<"$has" | wc -l)" -ne 4 ]; then
        found=$((found + 1))
        xcrun simctl io "$device" screenshot "$out/again-$i.png" >/dev/null 2>&1 || true
        explain "again-$i"
    fi
done

if [ "$failed" -gt 0 ]; then
    echo "$failed of the screens failed." >&2
    exit 1
fi
