#!/usr/bin/env bash
# macOS only. Installs a simulator build, proves that each screen opens, and takes screenshots.
# A screen that fails does not stop the others, until six have failed: what the app recorded is
# printed, its log and what its threads did are kept with the screenshots, and the check fails at
# the end.
# A screen whose picture stays empty fails too.
# Usage: simulator-check.sh <App.app> <output folder> [<share> <of how many>]
# With a share, this machine takes its part of the list below and others take the rest: the first of
# three takes the checks 1, 4, 7 and so on. `<output folder>.txt` says what became of each check, for
# `gather-pictures.mjs`. A new check needs nothing for this; only lines that look into a picture's
# app after its check go inside `if [ "$taken" ]; then`.
set -euo pipefail

app="$1"
out="$2"
share="${3:-1}"
shares="${4:-1}"
bundle="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")"
program="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Info.plist")"
mkdir -p "$out"
: >"$out.txt"
touch "$out/.started" # only reports of a crash from after this are this run's

# The newest iOS runtime on the machine, on its current standard iPhone.
runtime="$(xcrun simctl list runtimes ios available -j | python3 -c \
    'import json,sys; r=json.load(sys.stdin)["runtimes"]; print(max(r, key=lambda x: [int(p) for p in x["version"].split(".")])["identifier"])')"
device="$(xcrun simctl create genos-check 'iPhone 17' "$runtime")"
trap 'xcrun simctl shutdown "$device" >/dev/null 2>&1 || true; xcrun simctl delete "$device" >/dev/null 2>&1 || true' EXIT
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
# The system's own tip about typing would cover the keyboard in a picture.
xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences \
    DidShowContinuousPathIntroduction -bool true || true

# preference [key]: what the app wrote there, or nothing. With no key: everything it wrote.
# `data`: the app's folder, if it was asked for already. Asking takes a second.
preference() {
    local data="${data:-}"
    [ -n "$data" ] || data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
    /usr/libexec/PlistBuddy -c "Print${1:+ :$1}" \
        "$data/Library/Preferences/$bundle.plist" 2>/dev/null || true
}

# limited <seconds> <command...>: macOS has no `timeout`.
limited() { perl -e 'alarm shift; exec @ARGV' "$@"; }

# explain <name>: what tells why a screen did not get there.
explain() {
    local name="$1" pid
    echo "--- $name: what the app recorded"
    preference | grep genos || true
    pid="$(pgrep -f "/$program.app/$program" | head -1 || true)"
    if [ -n "$pid" ]; then
        limited 60 sample "$pid" 2 -file "$out/$name-threads.txt" >/dev/null 2>&1 || true
    fi
    limited 100 xcrun simctl spawn "$device" log show --last 4m --style compact \
        --predicate "process == \"$program\"" >"$out/$name-log.txt" 2>&1 || true
    echo "--- process '${pid:-none}'; $name-threads.txt and $name-log.txt are with the screenshots"
    [ -n "$pid" ] || ended "$name"
}

# ended <name>: an app that is gone wrote nothing about why. The system did: its lines about the
# app are kept, and the report it writes of a crash.
ended() {
    local name="$1"
    limited 100 xcrun simctl spawn "$device" log show --last 5m --style compact \
        --predicate "process != \"$program\" AND eventMessage CONTAINS \"$bundle\"" \
        >"$out/$name-system-log.txt" 2>&1 || true
    echo "--- $name: what the system said of the app's end ($name-system-log.txt)"
    grep -iE "exit|terminat|crash|jetsam|kill" "$out/$name-system-log.txt" | tail -20 || true
    find "$HOME/Library/Logs/DiagnosticReports" -name "$program*" -newer "$out/.started" \
        -exec cp {} "$out/" \; -exec echo "--- report of a crash, with the screenshots:" {} \; \
        2>/dev/null || true
}

# start <name> [launch arguments...]: now and then a simulator does not know yet the app it has just
# installed. Only then it gets a moment and is asked again: any other refusal is a failure.
start() {
    local name="$1" said="" try
    shift
    for try in 1 2 3 4; do
        said="$(xcrun simctl launch "$device" "$bundle" "$@" 2>&1)" && return 0
        case "$said" in
            *"is unknown to FrontBoard"*) ;;
            *) break ;;
        esac
        if [ "$try" -lt 4 ]; then
            echo "NOTE $name: the simulator does not know the app yet, asking again."
            sleep 5
        fi
    done
    echo "$said" >&2
    return 1
}

# slow_start: the app's own lines about a process of the web part that the system took three
# seconds or more to start (about one is usual), or nothing.
slow_start() {
    local pid
    pid="$(pgrep -f "/$program.app/$program" | head -1 || true)"
    [ -n "$pid" ] || return 0
    limited 100 xcrun simctl spawn "$device" log show --last 5m --style compact \
        --predicate "process == \"$program\" AND eventMessage CONTAINS \"seconds to launch\"" \
        2>/dev/null | grep -E "\[$pid:.* took ([3-9]|[1-9][0-9]+)\.[0-9]+ seconds to launch" || true
}

# drawn <name>: the screenshot shows something. A screen can be recorded before it is drawn, so an
# empty picture is taken again for a while.
drawn() {
    local name="$1" file="$out/$1.png" try said
    for try in $(seq 15); do
        said=0
        node "$(dirname "$0")/check-picture.mjs" "$file" || said=$?
        case "$said" in
            0) return 0 ;;
            1) ;;
            *)
                echo "FAIL $name: the screenshot could not be read." >&2
                return 1
                ;;
        esac
        if [ "$try" = 1 ]; then
            echo "NOTE $name: the picture is empty, taking it again."
        fi
        sleep 2
        if ! xcrun simctl io "$device" screenshot "$file" >/dev/null; then
            echo "FAIL $name: no screenshot." >&2
            return 1
        fi
    done
    echo "FAIL $name: the picture is empty." >&2
    return 1
}

# remove <name>: uninstalls the app and waits until the system does not know it any more. An
# uninstall that is still at work can take away what is installed next, and end it.
remove() {
    xcrun simctl uninstall "$device" "$bundle" >/dev/null 2>&1 || true
    local try
    for try in $(seq 60); do
        xcrun simctl get_app_container "$device" "$bundle" >/dev/null 2>&1 || return 0
        sleep 0.5
    done
    echo "NOTE $1: the last app is still there, installing over it."
}

# removed: the app is not running, and the system says that an uninstall ended it after `since`.
removed() {
    local running said
    running="$(xcrun simctl spawn "$device" launchctl list || true)"
    if grep -q "UIKitApplication:$bundle" <<<"$running"; then return 1; fi
    said="$(limited 100 xcrun simctl spawn "$device" log show --start "$since" --style compact \
        --predicate "process != \"$program\" AND eventMessage CONTAINS \"$bundle\" AND eventMessage CONTAINS \"uninstalling app\"" \
        2>/dev/null || true)"
    # The log repeats what was asked of it, which has the same words.
    said="$(grep -v 'Filtering the log data' <<<"$said" | grep -F 'uninstalling app' || true)"
    [ -n "$said" ] || return 1
    tail -3 <<<"$said"
}

# shoot <name> <light|dark> <expected screen> [launch arguments...]
# A shot that failed because an uninstall ended the app says nothing about the screen: it is taken
# once more. Every other failure stays one.
shoot() {
    local since=""
    shot "$@" && return 0
    [ -n "$since" ] && removed || return 1
    echo "NOTE $1: an uninstall ended the app, so that try does not count. Starting once more."
    shot "$@"
}

# shot <the arguments of shoot>: one try.
shot() {
    local name="$1" appearance="$2" screen="$3"
    shift 3
    # A fresh install for every shot, so nothing from the last one can count as this one's proof.
    remove "$name"
    if ! xcrun simctl install "$device" "$app" ||
        ! xcrun simctl ui "$device" appearance "$appearance" ||
        ! { since="$(date '+%Y-%m-%d %H:%M:%S')" && start "$name" -genosExpectedScreen "$screen" "$@"; }; then
        echo "FAIL $name: the app did not start." >&2
        return 1
    fi
    # Signed in, the app must also have opened its encrypted database and exchanged messages
    # with a web part.
    local seen="" store="" part="" wanted="" wanted_part=""
    case "$screen" in
        sign-in | sign-in-email | two-step | apple-account | welcome | update) ;; # nothing is opened before it is clear for whom
        *)
            wanted="encrypted"
            wanted_part="ready"
            ;;
    esac
    # A slow runner can take two minutes to start a process of the web part.
    local deadline=$((SECONDS + 180)) data
    data="$(xcrun simctl get_app_container "$device" "$bundle" data || true)"
    while [ "$SECONDS" -lt "$deadline" ]; do
        seen="$(preference genosOpenedScreen)"
        store="$(preference genosStore)"
        part="$(preference genosWebPart)"
        [ "$seen" = "$screen" ] && [ "$store" = "$wanted" ] && [ "$part" = "$wanted_part" ] && break
        sleep 0.5
    done
    sleep 3 # let the launch screen fade
    if ! xcrun simctl io "$device" screenshot "$out/$name.png" >/dev/null; then
        echo "FAIL $name: no screenshot." >&2
        return 1
    fi
    if [ "$seen" != "$screen" ]; then
        echo "FAIL $name: the screen '$screen' did not open (saw '${seen:-nothing}')." >&2
        return 1
    fi
    if [ "$store" != "$wanted" ]; then
        echo "FAIL $name: the encrypted database did not open." >&2
        return 1
    fi
    if [ "$part" != "$wanted_part" ]; then
        # A page still loading when the system's file viewer covers it never answers, however
        # long it is waited for. So after a slow start, and only then, the screen is asked once more.
        local slow=""
        [ -n "${asked_again:-}" ] || slow="$(slow_start)"
        if [ -n "$slow" ]; then
            echo "NOTE $name: the system was slow to start the web part, asking once more."
            echo "$slow"
            local asked_again=1
            shot "$name" "$appearance" "$screen" "$@"
            return
        fi
        echo "FAIL $name: the web part did not answer." >&2
        return 1
    fi
    # Read the whole list first: `grep -q` on a pipe can fail under `pipefail`.
    local running
    running="$(xcrun simctl spawn "$device" launchctl list || true)"
    if ! grep -q "UIKitApplication:$bundle" <<<"$running"; then
        echo "FAIL $name: the app is not running any more." >&2
        return 1
    fi
    # The line above the tab bar is a system part: a screenshot shows it, this proves it was built.
    if [ "$screen" = "chats" ] && [ -z "$(preference genosLine)" ]; then
        echo "FAIL $name: the line above the tab bar did not appear." >&2
        return 1
    fi
    drawn "$name" || return 1
    echo "PASS $name: '$screen' opened and the app is running."
}

failed=0
asked=0
taken=""
# check <the arguments of shoot>. Each function handles its own errors: `set -e` is off in here.
# `size`, if set, is the text size. Leaves in `taken` whether this machine took the picture.
check() {
    taken=""
    if [ $((asked % shares + 1)) = "$share" ]; then taken=1; fi
    asked=$((asked + 1))
    # The lines after such a check ask a server on this machine what it heard, so every machine
    # takes it.
    case " $* " in *" http://localhost:"*) taken=1 ;; esac
    if [ -z "$taken" ]; then
        echo "OTHER $1" >>"$out.txt"
        return
    fi
    # More would tell nothing new, and the job must end before its time limit.
    if [ "$failed" -ge 6 ]; then
        echo "SKIP $1: six screens failed already."
        echo "SKIP $1" >>"$out.txt"
        return
    fi
    [ -z "${size:-}" ] || xcrun simctl ui "$device" content_size "$size" || true
    if shoot "$@"; then
        echo "PASS $1" >>"$out.txt"
    else
        echo "FAIL $1" >>"$out.txt"
        failed=$((failed + 1))
        explain "$1"
    fi
    [ -z "${size:-}" ] || xcrun simctl ui "$device" content_size large || true
}

# Every state of a screen, for a person to look at: run with ALL=1. The run of each change has a
# time limit, so it takes only the pictures that would show a break.
more() {
    if [[ -n "${ALL:-}" ]]; then "$@"; fi
}

japanese=(-AppleLanguages '(ja)' -AppleLocale ja_JP)
# Arabic is not one of the app's languages yet. This turns the layout around, for the parts that move.
turned=(-RCTI18nUtil_allowRTL YES -RCTI18nUtil_forceRTL YES -AppleTextDirection YES \
    -NSForceRightToLeftWritingDirection YES)
# largest <check arguments...>: at the largest text size the person can choose.
largest() { size=accessibility-extra-extra-extra-large check "$@"; }

chat=(-genosTestSession 1 -genosTestPath /chat/test-chat-2)
japanese=(-AppleLanguages '(ja)' -AppleLocale ja_JP)

# The cover for the app switcher (`modules/genos-cover`). The check cannot open the switcher, so it
# does what happens on the way there: another app comes to the front, the system takes its picture of
# this one, and the person comes back. Then the cover is held in front, for a look at it.
# covered <shown|gone>: waits until the app says so.
covered() {
    local try
    for try in $(seq 60); do
        [ "$(preference genosCover)" = "$1" ] && return
        sleep 0.5
    done
    echo "FAIL switcher-cover: the cover is not '$1' (the app says '$(preference genosCover)')." >&2
    return 1
}
# opened: waits until the chat is on the screen.
opened() {
    local try
    for try in $(seq 360); do
        [ "$(preference genosOpenedScreen)" = chat ] && return
        sleep 0.5
    done
    echo "FAIL switcher-cover: the chat did not open." >&2
    return 1
}
# switcher_back: covered in the background, and the chat again on the way back.
switcher_back() {
    local data file
    remove switcher-back-light
    xcrun simctl install "$device" "$app" && xcrun simctl ui "$device" appearance light &&
        start switcher-back-light "${chat[@]}" -genosExpectedScreen chat || return 1
    data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
    opened || return 1
    sleep 3
    xcrun simctl launch "$device" com.apple.Preferences >/dev/null || return 1
    covered shown || return 1
    sleep 3
    # The system's own picture of the app, kept with the screenshots where it can be read.
    while IFS= read -r file; do
        sips -s format png "$file" --out "$out/switcher-system-$(basename "$file" .ktx).png" \
            >/dev/null 2>&1 || true
    done < <(find "$data/Library/SplashBoard/Snapshots" -name '*.ktx' 2>/dev/null)
    xcrun simctl launch "$device" "$bundle" >/dev/null || return 1
    covered gone || return 1
    sleep 2
    xcrun simctl io "$device" screenshot "$out/switcher-back-light.png" >/dev/null &&
        drawn switcher-back-light
}
# switcher_held <name> <light|dark> <seconds until the cover> [launch arguments...]
switcher_held() {
    local name="$1" appearance="$2" after="$3" data
    shift 3
    remove "$name"
    xcrun simctl install "$device" "$app" && xcrun simctl ui "$device" appearance "$appearance" &&
        start "$name" "${chat[@]}" -genosExpectedScreen chat -genosTestCover "$after" "$@" || return 1
    data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
    opened && covered shown || return 1
    sleep 3
    xcrun simctl io "$device" screenshot "$out/$name.png" >/dev/null && drawn "$name"
}
# tell <name> <command...>: runs it and writes down how it went, as `check` does.
tell() {
    local name="$1"
    shift
    if "$@"; then
        echo "PASS $name" >>"$out.txt"
        echo "PASS $name."
    else
        echo "FAIL $name" >>"$out.txt"
        failed=$((failed + 1))
        explain "$name"
    fi
}
if [ "$share" = 1 ]; then
    tell switcher-back-light switcher_back
    tell switcher-cover-light switcher_held switcher-cover-light light 8
    tell switcher-cover-dark switcher_held switcher-cover-dark dark 8
    # With the keyboard up: the cover is over it too.
    tell switcher-cover-keyboard-light \
        switcher_held switcher-cover-keyboard-light light 25 -genosTestPress write
fi

if [ "$failed" -gt 0 ]; then
    echo "$failed of the checks failed." >&2
    exit 1
fi
