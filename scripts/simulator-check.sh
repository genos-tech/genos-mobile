#!/usr/bin/env bash
# macOS only. Installs a simulator build, proves that each screen opens, and takes screenshots.
# A screen that fails does not stop the others, until six have failed: what the app recorded is
# printed, its log and what its threads did are kept with the screenshots, and the check fails at
# the end.
# A screen whose picture stays empty fails too.
# Usage: simulator-check.sh <App.app> <output folder> [<share> <of how many>]
# With a share, this machine takes its part of the list below and others take the rest, check by
# check. The first one takes 3 for every 5 of the others: it also runs the tap tests, which take about
# as long as the pictures it leaves out. `<output folder>.txt` says what became of each check, for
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

# The newest iOS runtime the chosen Xcode can drive, on its current standard iPhone. A runner image
# can carry a runtime newer than the chosen Xcode, which refuses the device ("Incompatible device").
sdk="$(xcrun --sdk iphonesimulator --show-sdk-version)"
# runtime_for <phone>: the newest such runtime that takes that phone, or a failure. One runtime
# does not take all: the iPhone Duo has one of its own beside the one of the other phones.
runtime_for() {
    xcrun simctl list runtimes ios available -j | SDK="$sdk" PHONE="$1" python3 -c '
import json, os, sys
def parts(text):
    return [int(p) for p in text.split(".")]
sdk = parts(os.environ["SDK"])[:2]
runtimes = [
    r for r in json.load(sys.stdin)["runtimes"]
    if parts(r["version"])[:2] <= sdk
    and any(d["name"] == os.environ["PHONE"] for d in r.get("supportedDeviceTypes", []))
]
print(max(runtimes, key=lambda r: parts(r["version"]))["identifier"])
'
}
runtime="$(runtime_for 'iPhone 17')"
echo "simulator: $runtime (SDK $sdk)"
device="$(xcrun simctl create genos-check 'iPhone 17' "$runtime")"
trap 'xcrun simctl shutdown "$device" >/dev/null 2>&1 || true; xcrun simctl delete "$device" >/dev/null 2>&1 || true' EXIT
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
# A new simulator starts the services of a phone in use: search indexing, photo analysis, Siri,
# widgets, iCloud and more. No screen needs them, and on a Mac with three cores they take much of it
# and make every picture slower. The tap tests get them back: see `touches`. One that this runtime
# does not have is no harm.
for service in searchd spotlightknowledged spotlightknowledged.updater corespotlightservice \
    suggestd photoanalysisd mediaanalysisd assetsd siriknowledged assistantd siriinferenced \
    intelligenceplatformd knowledgeconstructiond healthd newsd chronod cloudd bird routined \
    mobileassetd triald dasd weatherd passd remindd calaccessd proactiveeventtrackerd \
    ScreenTimeAgent sirittsd translationd gamed itunesstored appstored financed homed apsd; do
    xcrun simctl spawn "$device" launchctl bootout "user/foreground/com.apple.$service" \
        >/dev/null 2>&1 &
done
wait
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

# running: the app is a process of this simulator. Its processes are processes of the Mac, so this
# asks the Mac: asking the simulator takes a second or two.
running() {
    pgrep -f "Devices/$device/.*/$program\.app/$program" >/dev/null
}

# written <key>: its value in `$wrote`, which is what `preference` printed. Or nothing.
written() {
    local rest="${wrote#*"    $1 = "}" newline=$'\n'
    [ "$rest" = "$wrote" ] || printf '%s' "${rest%%"$newline"*}"
}

# screenshot <file>: the screen of the phone. A phone with two screens (iPhone Duo) is told which
# one by `display`: `simctl` refuses to choose.
display=""
screenshot() {
    xcrun simctl io "$device" screenshot ${display:+"--display=$display"} "$1" >/dev/null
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
        if ! screenshot "$file"; then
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
        sign-in | sign-in-email | two-step | apple-account | welcome | first-invitation | update) ;; # nothing is opened before it is clear for whom
        *)
            wanted="encrypted"
            wanted_part="ready"
            ;;
    esac
    # A slow runner can take two minutes to start a process of the web part.
    local deadline=$((SECONDS + 180)) data wrote
    data="$(xcrun simctl get_app_container "$device" "$bundle" data || true)"
    while [ "$SECONDS" -lt "$deadline" ]; do
        # All it wrote, read once: the three are then from the same moment too.
        wrote="$(preference)"
        seen="$(written genosOpenedScreen)"
        store="$(written genosStore)"
        part="$(written genosWebPart)"
        [ "$seen" = "$screen" ] && [ "$store" = "$wanted" ] && [ "$part" = "$wanted_part" ] && break
        sleep 0.5
    done
    sleep 1.5 # let the launch screen fade
    if ! screenshot "$out/$name.png"; then
        echo "FAIL $name: no screenshot." >&2
        return 1
    fi
    if [ "$seen" != "$screen" ]; then
        # On a busy Mac a screen can be there, or still on its way, without the app's note of it. An
        # app that still runs is asked once more. One that ended is not: that is a failure.
        if [ -z "${asked_again:-}" ] && running; then
            echo "NOTE $name: the app runs but did not say that '$screen' opened, asking once more."
            local asked_again=1
            shot "$name" "$appearance" "$screen" "$@"
            return
        fi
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
    if ! running; then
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
    # In every `5 * shares - 2` checks the first part takes three, each other one five: first all
    # take turns three times, then all but the first twice.
    local turn=$((asked % (5 * shares - 2))) part
    if [ "$turn" -lt $((3 * shares)) ]; then
        part=$((turn % shares + 1))
    else
        part=$(((turn - 3 * shares) % (shares - 1) + 2))
    fi
    if [ "$part" = "$share" ]; then taken=1; fi
    asked=$((asked + 1))
    # The lines after such a check may ask a server on this machine what it heard, so every machine
    # takes it. Not with `one_mac` set: then any such lines are inside `if [ "$taken" ]`.
    if [ -z "${one_mac:-}" ]; then
        case " $* " in *" http://localhost:"*) taken=1 ;; esac
    fi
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
# The layout turned around in English, for the parts that move.
turned=(-RCTI18nUtil_allowRTL YES -RCTI18nUtil_forceRTL YES -AppleTextDirection YES \
    -NSForceRightToLeftWritingDirection YES)
# largest <check arguments...>: at the largest text size the person can choose.
largest() { size=accessibility-extra-extra-extra-large check "$@"; }

# A new install opens on sign-in. The signed-in screens need the test session.
check sign-in-light light sign-in
check sign-in-dark dark sign-in
check sign-in-japanese light sign-in "${japanese[@]}"
largest sign-in-large-text light sign-in
# With the keyboard open: what is above the field stays below the bar.
email=(-genosTestPress sign-in-email)
check sign-in-keyboard-light light sign-in-email "${email[@]}"
largest sign-in-keyboard-large-text light sign-in-email "${email[@]}"
check sign-in-error light sign-in -genosTestPath /sign-in-error
check sign-in-error-dark dark sign-in -genosTestPath /sign-in-error
# The link of an invitation was tapped by a person who is signed out.
check sign-in-invited-light light sign-in -genosTestPath /sign-in-invited
more check sign-in-invited-japanese dark sign-in -genosTestPath /sign-in-invited "${japanese[@]}"
more largest sign-in-invited-large-text light sign-in -genosTestPath /sign-in-invited
# The passkey's and Apple's button, which are there only where the server has them on, and the step
# before a new account.
check sign-in-apple-light light sign-in -genosTestPath /sign-in-apple
more check sign-in-apple-dark dark sign-in -genosTestPath /sign-in-apple
more check sign-in-apple-japanese light sign-in -genosTestPath /sign-in-apple "${japanese[@]}"
more largest sign-in-apple-large-text light sign-in -genosTestPath /sign-in-apple
no_address=(-genosTestPath /apple-no-address)
check sign-in-apple-no-address-light light sign-in "${no_address[@]}"
more check sign-in-apple-no-address-dark dark sign-in "${no_address[@]}"
more check sign-in-apple-no-address-japanese light sign-in "${no_address[@]}" "${japanese[@]}"
more largest sign-in-apple-no-address-large-text light sign-in "${no_address[@]}"
new_account=(-genosTestPath /apple-account)
check apple-account-light light apple-account "${new_account[@]}"
more check apple-account-dark dark apple-account "${new_account[@]}"
more check apple-account-japanese light apple-account "${new_account[@]}" "${japanese[@]}"
more largest apple-account-large-text light apple-account "${new_account[@]}"
check two-step-light light two-step -genosTestPath /two-step
check two-step-japanese dark two-step -genosTestPath /two-step "${japanese[@]}"
more largest two-step-large-text light two-step -genosTestPath /two-step
# Which account it is, after a sign-in in the browser, and which team, for a person in several.
check welcome-light light welcome -genosTestSession 1 -genosTestPath /welcome
team=(-genosTestSession 1 -genosTestPath /choose-team)
check choose-team-light light welcome "${team[@]}"
check choose-team-dark dark welcome "${team[@]}"
check choose-team-japanese light welcome "${team[@]}" "${japanese[@]}"
# A person in no team: their workspace is being made, or they join a team or create one here.
none=(-genosTestSession 1)
check no-team-light light welcome "${none[@]}" -genosTestPath /no-team
check no-team-dark dark welcome "${none[@]}" -genosTestPath /no-team
check no-team-japanese light welcome "${none[@]}" -genosTestPath /no-team "${japanese[@]}"
# "I have an invitation": the field, and the way back.
first=(-genosTestPath /no-team -genosTestPress first-invitation)
check no-team-invitation-light light first-invitation "${none[@]}" "${first[@]}"
more check no-team-invitation-japanese dark first-invitation "${none[@]}" "${first[@]}" "${japanese[@]}"
more largest no-team-invitation-large-text light first-invitation "${none[@]}" "${first[@]}"
# The page behind "Delete account" is the web's and needs a real sign-in: the link alone is seen.
more largest no-team-large-text light welcome "${none[@]}" -genosTestPath /no-team
more check no-team-starting-light light welcome "${none[@]}" -genosTestPath /no-team-starting
more check no-team-invited-japanese light welcome "${none[@]}" -genosTestPath /no-team-invited "${japanese[@]}"
check no-team-waiting-dark dark welcome "${none[@]}" -genosTestPath /no-team-waiting
more check no-team-waiting-japanese light welcome "${none[@]}" -genosTestPath /no-team-waiting "${japanese[@]}"
largest no-team-waiting-large-text light welcome "${none[@]}" -genosTestPath /no-team-waiting
# A version the server does not take any more.
old=(-genosTestPath /update)
check update-light light update "${old[@]}"
check update-dark dark update "${old[@]}"
check update-japanese light update "${old[@]}" "${japanese[@]}"
largest update-large-text light update "${old[@]}"
# The human check, with its provider's public key for tests that always passes. It needs the
# provider's server, so a check that did not answer is only reported.
check sign-in-human-check light sign-in -genosHumanCheck 1x00000000000000000000AA
if [ "$taken" ]; then
    human=""
    for _ in $(seq 30); do
        human="$(preference genosHumanCheckResult)"
        [ "$human" = "passed" ] && break
        sleep 1
    done
    [ "$human" = "passed" ] && echo "PASS human-check: it answered." ||
        echo "NOTE sign-in-human-check: the check did not answer." >&2
fi
chats=(-genosTestSession 1)
check chats-light light chats "${chats[@]}"
check chats-dark dark chats "${chats[@]}"
check chats-japanese light chats "${chats[@]}" "${japanese[@]}"
largest chats-large-text light chats "${chats[@]}"
# At large text the line above the tabs steps aside while a list is scrolled.
largest chats-scrolling-large-text light chats-scrolling "${chats[@]}" -genosTestPress chats-scrolling
# Picture emoji in the short lines: the list, the peek, the inbox and the search.
lines=(-genosTestCodes 1)
check lines-chats-light light chats "${chats[@]}" "${lines[@]}"
check lines-chats-dark dark chats "${chats[@]}" "${lines[@]}"
largest lines-chats-large-text light chats "${chats[@]}" "${lines[@]}"
check lines-peek-light light chat-peek "${chats[@]}" "${lines[@]}" -genosTestPress chat-peek
check chats-offline-light light chats "${chats[@]}" -genosTestOffline 1
check chats-offline-dark dark chats "${chats[@]}" -genosTestOffline 1
check chats-empty-light light chats "${chats[@]}" -genosTestChats empty
# What a swipe shows behind a row.
swiped=("${chats[@]}" -genosTestPress chat-swipe)
check chat-swipe-light light chat-swipe "${swiped[@]}"
check chat-swipe-dark dark chat-swipe "${swiped[@]}"
check chat-swipe-japanese light chat-swipe "${swiped[@]}" "${japanese[@]}"
check chat-swipe-turned light chat-swipe "${swiped[@]}" "${turned[@]}"
largest chat-swipe-large-text light chat-swipe "${swiped[@]}"
# What a held chat shows, as a sheet: the system's own preview needs a finger.
check chat-peek-light light chat-peek "${chats[@]}" -genosTestPress chat-peek
check chat-peek-dark dark chat-peek "${chats[@]}" -genosTestPress chat-peek
largest chat-peek-large-text light chat-peek "${chats[@]}" -genosTestPress chat-peek
# Starting a chat, over the list: the people, and what a group asks for.
new_chat=(-genosTestSession 1 -genosTestPath /new-chat)
check new-chat-light light new-chat "${new_chat[@]}"
check new-chat-dark dark new-chat "${new_chat[@]}"
check new-chat-japanese light new-chat "${new_chat[@]}" "${japanese[@]}"
largest new-chat-large-text light new-chat "${new_chat[@]}"
check new-group-light light new-group "${new_chat[@]}" -genosTestPress new-group
check new-group-dark dark new-group "${new_chat[@]}" -genosTestPress new-group
check new-group-japanese light new-group "${new_chat[@]}" -genosTestPress new-group "${japanese[@]}"
largest new-group-large-text light new-group "${new_chat[@]}" -genosTestPress new-group
# The groups one is not in: open ones, a private one to ask for, and one that was asked for.
find_groups=(-genosTestSession 1 -genosTestPath /find-groups)
check find-groups-light light find-groups "${find_groups[@]}"
check find-groups-dark dark find-groups "${find_groups[@]}"
check find-groups-japanese light find-groups "${find_groups[@]}" "${japanese[@]}"
largest find-groups-large-text light find-groups "${find_groups[@]}"
# What another app shared, and where to: a page, pictures, a document. And as a new task.
share_page=(-genosTestSession 1 -genosTestShare page)
share_pictures=(-genosTestSession 1 -genosTestShare pictures)
share_document=(-genosTestSession 1 -genosTestShare document)
check share-page-light light share "${share_page[@]}"
check share-page-dark dark share "${share_page[@]}"
check share-page-japanese light share "${share_page[@]}" "${japanese[@]}"
largest share-page-large-text light share "${share_page[@]}"
check share-pictures-light light share "${share_pictures[@]}"
more check share-pictures-dark dark share "${share_pictures[@]}"
check share-document-light light share "${share_document[@]}"
check share-task-light light share-task "${share_pictures[@]}" -genosTestPress share-task
check share-task-dark dark share-task "${share_page[@]}" -genosTestPress share-task
more largest share-task-large-text light share-task "${share_document[@]}" -genosTestPress share-task
# What a link to a private group one is not in leads to.
not_in=(-genosTestSession 1 -genosTestPath /chat/test-chat-2 -genosTestPress chat-left)
check not-in-chat-light light chat-left "${not_in[@]}"
check not-in-chat-dark dark chat-left "${not_in[@]}"
check not-in-chat-japanese light chat-left "${not_in[@]}" "${japanese[@]}"
largest not-in-chat-large-text light chat-left "${not_in[@]}"
# One chat, opened over the list. Its last message was refused.
chat=(-genosTestSession 1 -genosTestPath /chat/test-chat-2)
check chat-light light chat "${chat[@]}"
check chat-dark dark chat "${chat[@]}"
check chat-japanese light chat "${chat[@]}" "${japanese[@]}"
largest chat-large-text light chat "${chat[@]}"
# Turned around, the line under a message that was not sent was cut off (MIP-4056).
more largest chat-turned-large-text light chat "${chat[@]}" "${turned[@]}"
# Messages of one person in a row, in a group.
group_chat=(-genosTestSession 1 -genosTestPath /chat/test-chat-8)
check chat-group-light light chat "${group_chat[@]}"
check chat-group-dark dark chat "${group_chat[@]}"
check chat-group-japanese light chat "${group_chat[@]}" "${japanese[@]}"
largest chat-group-large-text light chat "${group_chat[@]}"
check chat-offline-light light chat "${chat[@]}" -genosTestOffline 1
# Tasks an AI app made one after another, as one card.
ai_tasks=("${chat[@]}" -genosTestAiTasks 1)
check chat-ai-tasks-light light chat "${ai_tasks[@]}"
check chat-ai-tasks-dark dark chat "${ai_tasks[@]}"
check chat-ai-tasks-japanese light chat "${ai_tasks[@]}" "${japanese[@]}"
largest chat-ai-tasks-large-text light chat "${ai_tasks[@]}"
# Who somebody is, and who a group such as "@design" stands for. With calls on: "Message" and
# "Call" stand side by side. "Call" opens the window before a call.
person=(-genosTestSession 1 -genosTestHuddle live -genosTestPath "/person/Ben%20Okafor")
check person-light light person "${person[@]}"
check person-dark dark person "${person[@]}"
check person-japanese light person -genosTestSession 1 -genosTestHuddle live \
    -genosTestPath "/person/%E9%AB%98%E6%A9%8B%20%E5%81%A5%E4%B8%80" "${japanese[@]}"
largest person-large-text light person "${person[@]}"
check person-call-light light person-call "${person[@]}" -genosTestPress person-call

# One's own page, and what is changed from it.
own=(-genosTestSession 1 -genosTestPath /person/test-user)
check own-page-light light person "${own[@]}"
check own-page-dark dark person "${own[@]}"
check own-page-japanese light person "${own[@]}" "${japanese[@]}"
largest own-page-large-text light person "${own[@]}"
# Whether the others see one as online, and the choice to appear offline, where it is tapped.
check own-presence-menu-light light presence "${own[@]}" -genosTestPress presence
check own-presence-menu-dark dark presence "${own[@]}" -genosTestPress presence
status=(-genosTestSession 1 -genosTestPath /status)
check status-light light status "${status[@]}"
check status-dark dark status "${status[@]}"
check status-japanese light status "${status[@]}" "${japanese[@]}"
largest status-large-text light status "${status[@]}"
check status-end-menu-light light status-end "${status[@]}" -genosTestPress status-end
edit=(-genosTestSession 1 -genosTestPath /edit-profile)
check edit-profile-light light edit-profile "${edit[@]}"
check edit-profile-dark dark edit-profile "${edit[@]}"
check edit-profile-japanese light edit-profile "${edit[@]}" "${japanese[@]}"
largest edit-profile-large-text light edit-profile "${edit[@]}"
check edit-picture-menu-light light edit-picture "${edit[@]}" -genosTestPress edit-picture

# What an editor changes in the team. The page of the team and of a person in it are above and below.
check member-role-menu-light light member-role "${person[@]}" -genosTestPress member-role
team_edit=(-genosTestSession 1 -genosTestPath /edit-team)
check edit-team-light light edit-team "${team_edit[@]}"
check edit-team-dark dark edit-team "${team_edit[@]}"
invite=(-genosTestSession 1 -genosTestPath /invite)
check invite-light light invite "${invite[@]}"
check invite-japanese light invite "${invite[@]}" "${japanese[@]}"
check invite-results-light light invite-results "${invite[@]}" -genosTestPress invite-results
check invite-results-dark dark invite-results "${invite[@]}" -genosTestPress invite-results
largest invite-results-large-text light invite-results "${invite[@]}" -genosTestPress invite-results
check mention-group-light light mention-group -genosTestSession 1 \
    -genosTestPath "/group/7?name=design"
team_page=(-genosTestSession 1 -genosTestPath /team)
check team-light light team "${team_page[@]}"
check team-dark dark team "${team_page[@]}"
check team-japanese light team "${team_page[@]}" "${japanese[@]}"
largest team-large-text light team "${team_page[@]}"
# The one search: what stands there before anything is typed, then what is found, of every kind.
find=(-genosTestSession 1 -genosTestPath "/search?scope=all")
check find-light light find "${find[@]}"
check find-dark dark find "${find[@]}"
check find-japanese light find "${find[@]}" "${japanese[@]}"
largest find-large-text light find "${find[@]}"
find_demo=("${find[@]}" -genosTestPress search -genosTestQuery demo)
check find-results-light light search "${find_demo[@]}"
check find-results-dark dark search "${find_demo[@]}"
check find-results-japanese light search "${find[@]}" -genosTestPress search \
    -genosTestQuery デモ "${japanese[@]}"
largest find-results-large-text light search "${find_demo[@]}"
check find-results-offline-light light search "${find_demo[@]}" -genosTestOffline 1
check find-none-light light search "${find[@]}" -genosTestPress search -genosTestQuery giraffe
# Nothing under one filter: which one, and the way to all of them.
none_in=(-genosTestSession 1 -genosTestPath "/search?scope=tasks" -genosTestPress search
    -genosTestQuery giraffe)
check find-none-tasks-light light search "${none_in[@]}"
check find-none-tasks-japanese dark search "${none_in[@]}" "${japanese[@]}"
largest find-none-tasks-large-text light search "${none_in[@]}"
check find-id-light light search "${find[@]}" -genosTestPress search -genosTestQuery KSK-214
# People, as a kind of their own.
people=(-genosTestSession 1 -genosTestPath "/search?scope=people")
check find-people-light light find "${people[@]}"
check find-people-japanese dark find "${people[@]}" "${japanese[@]}"
largest find-people-large-text light find "${people[@]}"
# Search in every chat, then in this one, and the chat and a thread opened at what was found.
search_chats=(-genosTestSession 1 -genosTestPath "/search?scope=chats" -genosTestPress search)
search=("${search_chats[@]}" -genosTestQuery demo)
check search-light light search "${search[@]}"
check search-dark dark search "${search[@]}"
check search-japanese light search "${search_chats[@]}" \
    -genosTestQuery デモ "${japanese[@]}"
largest search-large-text light search "${search[@]}"
check search-offline-light light search "${search[@]}" -genosTestOffline 1
check search-none-light light search "${search_chats[@]}" -genosTestQuery giraffe
# The same, typed a second after the field was opened, as a person does. Above it is typed at once,
# while the bar still moves. In both the first result is below the field. A field that did not open,
# or lost the keyboard before the picture, fails the check.
search_later=(-genosTestTypeLater 1)
check search-later-light light search "${search[@]}" "${search_later[@]}"
check search-later-dark dark search "${search[@]}" "${search_later[@]}"
check search-later-japanese light search "${search_chats[@]}" \
    -genosTestQuery デモ "${search_later[@]}" "${japanese[@]}"
largest search-later-large-text light search "${search[@]}" "${search_later[@]}"
check search-later-offline-light light search "${search[@]}" "${search_later[@]}" \
    -genosTestOffline 1
search_chat=("${chat[@]}" -genosTestPress search-chat -genosTestQuery hours)
check lines-search-light light search "${search[@]}" -genosTestCodes 1
check lines-search-dark dark search "${search[@]}" -genosTestCodes 1
largest lines-search-large-text light search "${search[@]}" -genosTestCodes 1
check search-chat-light light search-chat "${search_chat[@]}"
check search-chat-dark dark search-chat "${search_chat[@]}"
check search-chat-later-light light search-chat "${search_chat[@]}" "${search_later[@]}"
check search-chat-later-dark dark search-chat "${search_chat[@]}" "${search_later[@]}"
# The chat gets another name and more members while the field is open: it stays open.
check search-chat-renamed-light light search-chat "${search_chat[@]}" -genosTestChatChange 1
check search-chat-renamed-later-light light search-chat "${search_chat[@]}" "${search_later[@]}" \
    -genosTestChatChange 1
found=(-genosTestSession 1 -genosTestPath "/chat/test-chat-2?messageId=test-chat-2-2")
check found-light light chat "${found[@]}"
check found-dark dark chat "${found[@]}"
largest found-large-text light chat "${found[@]}"
check found-thread-light light thread -genosTestSession 1 \
    -genosTestPath "/chat/test-chat-2/thread/test-chat-2-2?messageId=test-chat-2-2-1"
# One member is left while it is open: the bar has the new name and no line of members.
check chat-alone-light light chat-alone "${chat[@]}" -genosTestPress chat-alone
# What is behind its buttons: the test build presses them itself.
check message-menu-light light message-menu "${chat[@]}" -genosTestPress message-menu
check message-menu-dark dark message-menu "${chat[@]}" -genosTestPress message-menu
check message-menu-japanese light message-menu "${chat[@]}" -genosTestPress message-menu \
    "${japanese[@]}"
# What is behind "Keep for later…" (of a flagged message) and "More…", in the same card.
keep=("${chat[@]}" -genosTestPress message-menu-keep)
check message-keep-light light message-menu-keep "${keep[@]}"
check message-keep-dark dark message-menu-keep "${keep[@]}"
check message-keep-japanese light message-menu-keep "${keep[@]}" "${japanese[@]}"
largest message-keep-large-text light message-menu-keep "${keep[@]}"
check message-more-light light message-menu-more "${chat[@]}" -genosTestPress message-menu-more
# One that is flagged, with a reminder.
check flagged-menu-light light flagged-menu "${chat[@]}" -genosTestPress flagged-menu
check flagged-menu-dark dark flagged-menu "${chat[@]}" -genosTestPress flagged-menu
largest message-menu-large-text light message-menu "${chat[@]}" -genosTestPress message-menu

emoji=("${chat[@]}" -genosTestPress emoji)
# Before the pictures of the built-in emoji are there, and without a connection once they are.
check emoji-first-light light emoji "${emoji[@]}" -genosTestPictures none
check emoji-offline-light light emoji "${emoji[@]}" -genosTestOffline 1
check emoji-light light emoji "${emoji[@]}"
check emoji-dark dark emoji "${emoji[@]}"
check emoji-japanese light emoji "${emoji[@]}" "${japanese[@]}"
largest emoji-large-text light emoji "${emoji[@]}"
check emoji-query-light light emoji "${emoji[@]}" -genosTestQuery party

gif=("${chat[@]}" -genosTestPress gif)
check gif-light light gif "${gif[@]}"
check gif-dark dark gif "${gif[@]}"
check gif-japanese light gif "${gif[@]}" "${japanese[@]}"
largest gif-large-text light gif "${gif[@]}"
check gif-query-light light gif "${gif[@]}" -genosTestQuery demo
check gif-chosen-light light chat "${chat[@]}" -genosTestPress gif-chosen
check gif-chosen-dark dark chat "${chat[@]}" -genosTestPress gif-chosen

# Huddles, with invented people and no media server: a chat where one runs, the window before it,
# the call itself, and somebody who calls. `huddle_in` <scene> names what happens in it.
huddle_in() { huddle=(-genosTestSession 1 -genosTestHuddle "$1"); }
huddle_in live
check huddle-list-light light chats "${huddle[@]}"
more check huddle-list-japanese dark chats "${huddle[@]}" "${japanese[@]}"
more largest huddle-list-large-text light chats "${huddle[@]}"
group=(-genosTestPath /chat/test-chat-4)
check huddle-chat-light light chat "${huddle[@]}" "${group[@]}"
more check huddle-chat-japanese dark chat "${huddle[@]}" "${group[@]}" "${japanese[@]}"
more largest huddle-chat-large-text light chat "${huddle[@]}" "${group[@]}"
window=(-genosTestPath "/huddle?chat=test-chat-4&join=1")
check huddle-join-light light huddle "${huddle[@]}" "${window[@]}"
more check huddle-join-dark dark huddle "${huddle[@]}" "${window[@]}"
more check huddle-join-japanese light huddle "${huddle[@]}" "${window[@]}" "${japanese[@]}"
largest huddle-join-large-text light huddle "${huddle[@]}" "${window[@]}"
more check huddle-start-light light huddle "${huddle[@]}" -genosTestPath "/huddle?chat=test-chat-1"
for scene in call-2 call-5 call-sharing call-alone call-ringing call-blocked call-moved; do
    huddle_in "$scene"
    lead=more
    if [ "$scene" = call-5 ]; then lead=; fi
    $lead check "huddle-$scene-light" light call "${huddle[@]}" -genosTestPath /call
    more check "huddle-$scene-japanese" dark call "${huddle[@]}" -genosTestPath /call "${japanese[@]}"
    more largest "huddle-$scene-large-text" light call "${huddle[@]}" -genosTestPath /call
done
# What can be done in a call: a reaction or a hand, ringing others, and what is put on it.
huddle_in call-5
tray=(-genosTestPath /call -genosTestPress call-tray)
check huddle-tray-light light call-tray "${huddle[@]}" "${tray[@]}"
more check huddle-tray-japanese dark call-tray "${huddle[@]}" "${tray[@]}" "${japanese[@]}"
more largest huddle-tray-large-text light call-tray "${huddle[@]}" "${tray[@]}"
for sheet in people things; do
    # With few people in the call, there are more to ring.
    if [ "$sheet" = people ]; then huddle_in call-2; else huddle_in call-5; fi
    over=(-genosTestPath "/call-$sheet")
    check "huddle-$sheet-light" light "call-$sheet" "${huddle[@]}" "${over[@]}"
    more check "huddle-$sheet-japanese" dark "call-$sheet" "${huddle[@]}" "${over[@]}" "${japanese[@]}"
    more largest "huddle-$sheet-large-text" light "call-$sheet" "${huddle[@]}" "${over[@]}"
done
# The settings, from the account and from the call; and straight into a call, without the window.
huddle_in live
settings=(-genosTestPath /huddle-settings)
check huddle-settings-light light huddle-settings "${huddle[@]}" "${settings[@]}"
check huddle-settings-dark dark huddle-settings "${huddle[@]}" "${settings[@]}"
check huddle-settings-japanese light huddle-settings "${huddle[@]}" "${settings[@]}" "${japanese[@]}"
largest huddle-settings-large-text light huddle-settings "${huddle[@]}" "${settings[@]}"
check huddle-settings-end-light light huddle-settings-end "${huddle[@]}" "${settings[@]}" -genosTestPress huddle-settings-end
more check huddle-settings-end-japanese dark huddle-settings-end "${huddle[@]}" "${settings[@]}" -genosTestPress huddle-settings-end "${japanese[@]}"
more largest huddle-settings-end-large-text light huddle-settings-end "${huddle[@]}" "${settings[@]}" -genosTestPress huddle-settings-end
more check huddle-settings-off-light light huddle-settings-end "${huddle[@]}" "${settings[@]}" -genosTestPress huddle-settings-end -genosTestNotices off
more check huddle-settings-quality-light light huddle-quality "${huddle[@]}" "${settings[@]}" -genosTestPress huddle-quality
check huddle-settings-background-light light huddle-background "${huddle[@]}" "${settings[@]}" -genosTestPress huddle-background
more check huddle-settings-background-japanese dark huddle-background "${huddle[@]}" "${settings[@]}" -genosTestPress huddle-background "${japanese[@]}"
# In quotes of its own: iOS reads an argument that starts with a brace as a list of its own kind.
straight='"{\"checkOnJoin\":false}"'
more check huddle-straight-light light call "${huddle[@]}" "${window[@]}" -genosHuddlePrefs "$straight"
huddle_in full
more check huddle-straight-full-light light huddle "${huddle[@]}" "${window[@]}" -genosHuddlePrefs "$straight"
huddle_in call-2
more check huddle-settings-call-light light huddle-settings "${huddle[@]}" "${settings[@]}"
huddle_in call-5
# From the call to its chat, and to a task that is on it: the call is put away and goes on.
check huddle-to-chat-light light call-chat "${huddle[@]}" -genosTestPath /call -genosTestPress call-chat
more check huddle-to-task-light light call-thing "${huddle[@]}" "${over[@]}" -genosTestPress call-thing
# The call goes on behind the other screens.
huddle_in call-2
check huddle-mark-light light chat "${huddle[@]}" "${group[@]}"
more check huddle-mark-dark dark chats "${huddle[@]}"
more largest huddle-mark-large-text light chat "${huddle[@]}" "${group[@]}"
for scene in ring missed; do
    huddle_in "$scene"
    check "huddle-$scene-light" light chats "${huddle[@]}"
    more check "huddle-$scene-dark" dark chats "${huddle[@]}" "${japanese[@]}"
    more largest "huddle-$scene-large-text" light chats "${huddle[@]}"
done

reactions=("${chat[@]}" -genosTestPress reactions)
check reactions-light light reactions "${reactions[@]}"
check reactions-dark dark reactions "${reactions[@]}"
check reactions-japanese light reactions "${reactions[@]}" "${japanese[@]}"
# The messages that were flagged for later.
flagged=(-genosTestSession 1 -genosTestPath /flagged)
check flagged-light light flagged "${flagged[@]}"
check flagged-dark dark flagged "${flagged[@]}"
check flagged-japanese light flagged "${flagged[@]}" "${japanese[@]}"
largest flagged-large-text light flagged "${flagged[@]}"
check flagged-offline-light light flagged "${flagged[@]}" -genosTestOffline 1
check flagged-empty-light light flagged "${flagged[@]}" -genosTestFlags empty
swiped=("${flagged[@]}" -genosTestPress flagged-swipe)
check flagged-swipe-light light flagged-swipe "${swiped[@]}"
check flagged-swipe-dark dark flagged-swipe "${swiped[@]}"
check flagged-swipe-japanese light flagged-swipe "${swiped[@]}" "${japanese[@]}"
# When to be reminded of a message: none is set, and one is.
remind=(-genosTestSession 1 -genosTestPath "/remind?messageId=test-chat-2-0")
remind_set=(-genosTestSession 1 -genosTestPath "/remind?messageId=test-chat-2-2")
check remind-light light remind "${remind[@]}"
check remind-dark dark remind "${remind_set[@]}"
check remind-japanese light remind "${remind_set[@]}" "${japanese[@]}"
largest remind-large-text light remind "${remind_set[@]}"
check write-light light write "${chat[@]}" -genosTestPress write
check write-dark dark write "${chat[@]}" -genosTestPress write
# The field with formatting: a text that has some, and its colors.
rich=("${chat[@]}" -genosTestPress write-rich)
check rich-light light write-rich "${rich[@]}"
check rich-dark dark write-rich "${rich[@]}"
check rich-japanese light write-rich "${rich[@]}" "${japanese[@]}"
largest rich-large-text light write-rich "${rich[@]}"
# The same text sent and in the field: the two must look alike.
check rich-as-sent dark formats "${chat[@]}" -genosTestPress formats -genosTestQuery mix
# Every format in the field, a few at a time.
for one in marks lists blocks; do
    formats=("${chat[@]}" -genosTestPress formats -genosTestQuery "$one")
    check "rich-$one-light" light formats "${formats[@]}"
    check "rich-$one-dark" dark formats "${formats[@]}"
    check "rich-$one-japanese" light formats "${formats[@]}" "${japanese[@]}"
    largest "rich-$one-large-text" light formats "${formats[@]}"
done
check rich-colors-light light colors "${chat[@]}" -genosTestPress colors
check rich-colors-dark dark colors "${chat[@]}" -genosTestPress colors
# Who and what can be named after "@" and "#".
check name-at-light light write-at "${chat[@]}" -genosTestPress write-at
check name-at-japanese light write-at "${chat[@]}" "${japanese[@]}" -genosTestPress write-at
check name-hash-light light write-hash "${chat[@]}" -genosTestPress write-hash
check name-hash-dark dark write-hash "${chat[@]}" -genosTestPress write-hash
# Every kind of formatting goes into the native field and must come back the same.
check rich-round-trip light round-trip "${chat[@]}" -genosTestPress round-trip
if [ "$taken" ]; then
    echo "NOTE rich-round-trip: $(preference genosRoundTrip)"
fi
# One that was not sent: what can be done about it.
check unsent-menu-light light unsent-menu "${chat[@]}" -genosTestPress unsent-menu
check unsent-menu-dark dark unsent-menu "${chat[@]}" -genosTestPress unsent-menu
largest unsent-menu-large-text light unsent-menu "${chat[@]}" -genosTestPress unsent-menu
check choose-files-light light choose-files "${chat[@]}" -genosTestPress choose-files
check choose-files-japanese dark choose-files "${chat[@]}" -genosTestPress choose-files \
    "${japanese[@]}"
# Its picture and its file, opened in the system's viewer.
picture=(-genosTestSession 1 -genosTestPath /open-picture)
check picture-light light picture "${picture[@]}"
check picture-dark dark picture "${picture[@]}"
check picture-japanese light picture "${picture[@]}" "${japanese[@]}"
check file-light light file -genosTestSession 1 -genosTestPath /open-file
# The field with a picture and a file that were chosen.
chosen=(-genosTestSession 1 -genosTestPath /chat/test-chat-3)
check chosen-light light chat "${chosen[@]}"
check chosen-dark dark chat "${chosen[@]}"
check chosen-japanese light chat "${chosen[@]}" "${japanese[@]}"
# The answers to one of its messages.
thread=(-genosTestSession 1 -genosTestPath /chat/test-chat-2/thread/test-chat-2-2)
check thread-light light thread "${thread[@]}"
# Writing a reply outside a project: the box that sends it to the chat as well.
reply=(-genosTestSession 1 -genosTestPath /chat/test-chat-1/thread/test-chat-1-last)
check thread-write-light light write "${reply[@]}" -genosTestPress write
check thread-write-japanese light write "${reply[@]}" "${japanese[@]}" -genosTestPress write
check thread-dark dark thread "${thread[@]}"
check thread-japanese light thread "${thread[@]}" "${japanese[@]}"
largest thread-large-text light thread "${thread[@]}"
# A muted thread with three tasks and a note, and what its "…" offers.
about=("${reply[@]}" -genosTestThread 1)
check thread-about-light light thread "${about[@]}"
more check thread-about-dark dark thread "${about[@]}"
check thread-about-japanese light thread "${about[@]}" "${japanese[@]}"
largest thread-about-large-text light thread "${about[@]}"
check thread-menu-light light thread-menu "${about[@]}" -genosTestPress thread-menu
more check thread-menu-dark dark thread-menu "${about[@]}" -genosTestPress thread-menu
# What a connected AI app wrote for the person to send: over the field, in it, and discarded.
draft=("${chat[@]}" -genosTestDrafts claude)
check chat-draft-light light chat "${draft[@]}"
check chat-draft-dark dark chat "${draft[@]}"
check chat-draft-japanese light chat "${draft[@]}" "${japanese[@]}"
largest chat-draft-large-text light chat "${draft[@]}"
check chat-draft-long-light light chat "${chat[@]}" -genosTestDrafts long
more largest chat-draft-long-large-text light chat "${chat[@]}" -genosTestDrafts long
more check chat-draft-table-dark dark chat "${chat[@]}" -genosTestDrafts table
more check chat-draft-table-japanese light chat "${chat[@]}" -genosTestDrafts table "${japanese[@]}"
check chat-draft-used-light light app-draft-use "${draft[@]}" -genosTestPress app-draft-use
more check chat-draft-used-dark dark app-draft-use "${draft[@]}" -genosTestPress app-draft-use
largest chat-draft-used-large-text light app-draft-use "${draft[@]}" -genosTestPress app-draft-use
check chat-draft-discarded-light light app-draft-discard "${draft[@]}" \
    -genosTestPress app-draft-discard
check chat-draft-typing-light light write "${draft[@]}" -genosTestPress write
check thread-draft-light light thread "${thread[@]}" -genosTestDrafts other
check chats-drafts-light light chats -genosTestSession 1 -genosTestDrafts claude
more check chats-drafts-japanese dark chats -genosTestSession 1 -genosTestDrafts chatgpt \
    "${japanese[@]}"
# Screens behind a button: the test build opens them itself.
capture=(-genosTestSession 1 -genosTestPath /capture)
check capture-light light capture "${capture[@]}"
check capture-dark dark capture "${capture[@]}"
check capture-japanese light capture "${capture[@]}" "${japanese[@]}"
largest capture-large-text light capture "${capture[@]}"
check capture-task-light light capture "${capture[@]}" -genosTestCapture task
# A task of nearly the same name is there already: one line, which shows it.
similar=("${capture[@]}" -genosTestCapture similar)
check capture-similar-light light capture "${similar[@]}"
check capture-similar-dark dark capture "${similar[@]}"
check capture-similar-japanese light capture "${similar[@]}" "${japanese[@]}"
largest capture-similar-large-text light capture "${similar[@]}"
# The reminder of a to-do, a menu at its chip.
check capture-remind-light light reminder "${capture[@]}" -genosTestPress reminder
check capture-remind-dark dark reminder "${capture[@]}" -genosTestPress reminder
check capture-message-light light capture "${capture[@]}" -genosTestCapture message
check capture-message-japanese dark capture "${capture[@]}" -genosTestCapture message \
    "${japanese[@]}"
check capture-offline-light light capture "${capture[@]}" -genosTestOffline 1
# What waits for the person, and an inbox with nothing in it.
inbox=(-genosTestSession 1 -genosTestPath "/inbox?view=updates")
check inbox-light light inbox "${inbox[@]}"
check inbox-dark dark inbox "${inbox[@]}"
check inbox-peek-light light inbox-peek "${inbox[@]}" -genosTestPress inbox-peek
check inbox-peek-japanese dark inbox-peek "${inbox[@]}" -genosTestPress inbox-peek \
    "${japanese[@]}"
check inbox-japanese light inbox "${inbox[@]}" "${japanese[@]}"
# The activities alone: a close that no person made, a task that a rule moved, and a row written
# through an AI app.
rows=(-genosTestInbox activities)
check inbox-rows-light light inbox "${inbox[@]}" "${rows[@]}"
check inbox-rows-dark dark inbox "${inbox[@]}" "${rows[@]}"
check inbox-rows-japanese light inbox "${inbox[@]}" "${rows[@]}" "${japanese[@]}"
largest inbox-large-text light inbox "${inbox[@]}"
# A question answered in own words, with the keyboard open.
words=(-genosTestInbox words -genosTestPress inbox-answer)
check lines-inbox-light light inbox "${inbox[@]}" "${rows[@]}" -genosTestCodes 1
check lines-inbox-dark dark inbox "${inbox[@]}" "${rows[@]}" -genosTestCodes 1
largest lines-inbox-large-text light inbox "${inbox[@]}" "${rows[@]}" -genosTestCodes 1
check inbox-keyboard-light light inbox-answer "${inbox[@]}" "${words[@]}"
largest inbox-keyboard-large-text light inbox-answer "${inbox[@]}" "${words[@]}"
# A question with ready answers, answered in other words.
check inbox-other-light light inbox-other "${inbox[@]}" -genosTestPress inbox-other
check inbox-other-dark dark inbox-other "${inbox[@]}" -genosTestPress inbox-other "${japanese[@]}"
largest inbox-other-large-text light inbox-other "${inbox[@]}" -genosTestPress inbox-other
check inbox-offline-light light inbox "${inbox[@]}" -genosTestOffline 1
check inbox-empty-light light inbox "${inbox[@]}" -genosTestInbox empty
check inbox-empty-dark dark inbox "${inbox[@]}" -genosTestInbox empty
check inbox-empty-japanese light inbox "${inbox[@]}" -genosTestInbox empty "${japanese[@]}"
swiped=("${inbox[@]}" -genosTestPress inbox-swipe)
check inbox-swipe-light light inbox-swipe "${swiped[@]}"
check inbox-swipe-dark dark inbox-swipe "${swiped[@]}"
check inbox-swipe-japanese light inbox-swipe "${swiped[@]}" "${japanese[@]}"
# A row that is read already: "Unread" stands where "Done" does on a new one.
read_swiped=("${inbox[@]}" "${rows[@]}" -genosTestPress inbox-swipe-read)
check inbox-swipe-read-light light inbox-swipe-read "${read_swiped[@]}"
check inbox-swipe-read-japanese dark inbox-swipe-read "${read_swiped[@]}" "${japanese[@]}"
# The activities by kind: the menu, one kind with a row, and one with none.
check inbox-kinds-light light inbox-kinds "${inbox[@]}" -genosTestPress inbox-kinds
check inbox-kinds-japanese dark inbox-kinds "${inbox[@]}" -genosTestPress inbox-kinds \
    "${japanese[@]}"
mentions=("${inbox[@]}" -genosTestPress inbox-kind-mention)
check inbox-kind-light light inbox-kind-mention "${mentions[@]}"
check inbox-kind-dark dark inbox-kind-mention "${mentions[@]}"
check inbox-kind-japanese light inbox-kind-mention "${mentions[@]}" "${japanese[@]}"
largest inbox-kind-large-text light inbox-kind-mention "${mentions[@]}"
check inbox-kind-none-light light inbox-kind-reaction "${inbox[@]}" "${rows[@]}" \
    -genosTestPress inbox-kind-reaction
# What the person's AI apps do: the other view of the Inbox.
agents=(-genosTestSession 1 -genosTestPath "/inbox?view=agents")
# With an AI app connected, the Inbox opens on it by itself.
check agents-first-light light agents -genosTestSession 1 -genosTestPath /inbox
check agents-light light agents "${agents[@]}"
check agents-dark dark agents "${agents[@]}"
check agents-japanese light agents "${agents[@]}" "${japanese[@]}"
largest agents-large-text light agents "${agents[@]}"
check agents-open-light light agents-open "${agents[@]}" -genosTestPress agents-open
check agents-open-dark dark agents-open "${agents[@]}" -genosTestPress agents-open
check agents-jump-light light agents-jump "${agents[@]}" -genosTestPress agents-jump
check agents-intro-light light agents "${agents[@]}" -genosTestAgents intro -genosTestInbox empty
check agents-intro-dark dark agents "${agents[@]}" -genosTestAgents intro -genosTestInbox empty
check agents-intro-japanese light agents "${agents[@]}" -genosTestAgents intro \
    -genosTestInbox empty "${japanese[@]}"
largest agents-intro-large-text light agents "${agents[@]}" -genosTestAgents intro \
    -genosTestInbox empty
check agents-empty-light light agents "${agents[@]}" -genosTestAgents empty -genosTestInbox empty
check agents-failed-light light agents "${agents[@]}" -genosTestAgents failed -genosTestInbox empty
check agents-offline-light light agents "${agents[@]}" -genosTestAgents offline -genosTestOffline 1
# The tidy report's two answers a line: as it opens, asked about, done, and what two of them open.
tidy=(-genosTestSession 1 -genosTestPath /genos-report/test-inbox-16)
check tidy-report-light light genos-report "${tidy[@]}"
check tidy-report-dark dark genos-report "${tidy[@]}"
check tidy-report-japanese light genos-report "${tidy[@]}" "${japanese[@]}"
largest tidy-report-large-text light genos-report "${tidy[@]}"
check tidy-ask-light light tidy-ask "${tidy[@]}" -genosTestPress tidy-ask
check tidy-done-light light tidy-done "${tidy[@]}" -genosTestPress tidy-done
check tidy-done-dark dark tidy-done "${tidy[@]}" -genosTestPress tidy-done
check tidy-place-light light tidy-place "${tidy[@]}" -genosTestPress tidy-place
check tidy-compare-light light tidy-compare "${tidy[@]}" -genosTestPress tidy-compare
check tidy-compare-japanese dark tidy-compare "${tidy[@]}" -genosTestPress tidy-compare \
    "${japanese[@]}"
tasks=(-genosTestSession 1 -genosTestPath /tasks)
check tasks-light light tasks "${tasks[@]}"
check tasks-dark dark tasks "${tasks[@]}"
check tasks-japanese light tasks "${tasks[@]}" "${japanese[@]}"
largest tasks-large-text light tasks "${tasks[@]}"
check tasks-offline-light light tasks "${tasks[@]}" -genosTestOffline 1
check tasks-empty-light light tasks "${tasks[@]}" -genosTestTasks empty
swiped=("${tasks[@]}" -genosTestPress task-swipe)
check task-swipe-light light task-swipe "${swiped[@]}"
check task-swipe-dark dark task-swipe "${swiped[@]}"
check task-swipe-japanese light task-swipe "${swiped[@]}" "${japanese[@]}"
largest task-swipe-large-text light task-swipe "${swiped[@]}"
check projects-light light projects "${tasks[@]}" -genosTestPress projects
# The to-dos, the first part of the same tab. The pictures above ask for the second one.
todos=("${tasks[@]}" -genosTestPart todo)
check todos-light light tasks "${todos[@]}"
check todos-dark dark tasks "${todos[@]}"
check todos-japanese light tasks "${todos[@]}" "${japanese[@]}"
largest todos-large-text light tasks "${todos[@]}"
check todos-offline-light light tasks "${todos[@]}" -genosTestOffline 1
many=("${todos[@]}" -genosTestTodos many)
check todos-show-all-light light tasks "${many[@]}"
more check todos-show-all-dark dark tasks "${many[@]}"
more check todos-show-all-japanese light tasks "${many[@]}" "${japanese[@]}"
more largest todos-show-all-large-text light tasks "${many[@]}"
check todos-empty-light light tasks "${todos[@]}" -genosTestTodos empty
# Above the to-dos stands what is left of today's calendar; without Google, one row that closes.
check todos-no-calendar-light light tasks "${todos[@]}" -genosTestCalendar none
# A day with nothing in it: one bar.
free=("${todos[@]}" -genosTestCalendar free)
check todos-free-light light tasks "${free[@]}"
check todos-free-dark dark tasks "${free[@]}"
check todos-free-japanese light tasks "${free[@]}" "${japanese[@]}"
largest todos-free-large-text light tasks "${free[@]}"
check todos-turned light tasks "${todos[@]}" "${turned[@]}"
folds=("${todos[@]}" -genosTestTodos few -genosTestPress todo-folds)
check todo-folds-light light todo-folds "${folds[@]}"
check todo-folds-dark dark todo-folds "${folds[@]}"
# What a swipe shows, one to-do with its parts and one with notes, and its reminder.
swiped=("${todos[@]}" -genosTestPress todo-swipe)
check todo-swipe-light light todo-swipe "${swiped[@]}"
check todo-swipe-dark dark todo-swipe "${swiped[@]}"
check todo-swipe-japanese light todo-swipe "${swiped[@]}" "${japanese[@]}"
todo=(-genosTestSession 1 -genosTestPart todo -genosTestPath "/todo?id=2")
check todo-light light todo "${todo[@]}"
check todo-dark dark todo "${todo[@]}"
check todo-japanese light todo "${todo[@]}" "${japanese[@]}"
largest todo-large-text light todo "${todo[@]}"
check todo-notes-light light todo -genosTestSession 1 -genosTestPart todo \
    -genosTestPath "/todo?id=6"
check todo-remind-light light remind -genosTestSession 1 -genosTestPart todo \
    -genosTestPath "/remind?todoId=1"
# Ticked just now, with the way back above the tab bar.
check todo-ticked-light light todo-tick "${todos[@]}" -genosTestPress todo-tick
check todo-ticked-dark dark todo-tick "${todos[@]}" -genosTestPress todo-tick
# Its tag: the sheet to choose one, and the filter of the list with its menu.
check todo-pick-tag-light light todo-pick-tag "${todo[@]}" -genosTestPress todo-pick-tag
check todo-pick-tag-dark dark todo-pick-tag "${todo[@]}" -genosTestPress todo-pick-tag
more check todo-pick-tag-japanese light todo-pick-tag "${todo[@]}" -genosTestPress todo-pick-tag "${japanese[@]}"
largest todo-pick-tag-large-text light todo-pick-tag "${todo[@]}" -genosTestPress todo-pick-tag
check todo-filter-light light todo-filter "${todos[@]}" -genosTestPress todo-filter
check todo-filter-dark dark todo-filter "${todos[@]}" -genosTestPress todo-filter "${japanese[@]}"
check todo-filtered-light light todo-filtered "${todos[@]}" -genosTestPress todo-filtered
more check todo-filtered-dark dark todo-filtered "${todos[@]}" -genosTestPress todo-filtered "${japanese[@]}"
# The "+" of the bar: quick capture for a to-do.
new_todo=(-genosTestSession 1 -genosTestPath "/capture?kind=todo")
check new-todo-light light capture "${new_todo[@]}"
check new-todo-dark dark capture "${new_todo[@]}"
check new-todo-japanese light capture "${new_todo[@]}" "${japanese[@]}"
largest new-todo-large-text light capture "${new_todo[@]}"
# The tags and the repeating to-dos (MIP-4002), reached from the tag sheet and the end of the list.
tags=(-genosTestSession 1 -genosTestPart todo -genosTestPath /todo-tags)
check todo-tags-light light todo-tags "${tags[@]}"
check todo-tags-dark dark todo-tags "${tags[@]}"
check todo-tags-japanese light todo-tags "${tags[@]}" "${japanese[@]}"
largest todo-tags-large-text light todo-tags "${tags[@]}"
check todo-tags-empty-light light todo-tags "${tags[@]}" -genosTestTodos empty
tag=(-genosTestSession 1 -genosTestPart todo -genosTestPath "/todo-tag?id=2")
check todo-tag-light light todo-tag "${tag[@]}"
check todo-tag-dark dark todo-tag "${tag[@]}"
check todo-tag-japanese light todo-tag "${tag[@]}" "${japanese[@]}"
largest todo-tag-large-text light todo-tag "${tag[@]}"
repeats=(-genosTestSession 1 -genosTestPart todo -genosTestPath /todo-repeats)
check todo-repeats-light light todo-repeats "${repeats[@]}"
check todo-repeats-dark dark todo-repeats "${repeats[@]}"
check todo-repeats-japanese light todo-repeats "${repeats[@]}" "${japanese[@]}"
largest todo-repeats-large-text light todo-repeats "${repeats[@]}"
check todo-repeats-empty-light light todo-repeats "${repeats[@]}" -genosTestTodos empty
# A paused one that ends, a weekly one with its days, and a new one.
repeat=(-genosTestSession 1 -genosTestPart todo -genosTestPath "/todo-repeat?id=2")
check todo-repeat-light light todo-repeat "${repeat[@]}"
check todo-repeat-dark dark todo-repeat "${repeat[@]}"
check todo-repeat-japanese light todo-repeat "${repeat[@]}" "${japanese[@]}"
largest todo-repeat-large-text light todo-repeat "${repeat[@]}"
check todo-repeat-weekly-light light todo-repeat -genosTestSession 1 -genosTestPart todo \
    -genosTestPath "/todo-repeat?id=1"
check todo-repeat-new-light light todo-repeat -genosTestSession 1 -genosTestPart todo \
    -genosTestPath /todo-repeat
# A task that repeats (MIP-4108): the button on its due date, its rows, the mark in the list, and
# the sheet. `-genosTestRepeat` is on, paused or new; without it, the server does not offer it.
unrepeated=(-genosTestSession 1 -genosTestPath /task/test-task-214 -genosTestRepeat new)
check task-repeat-button-light light task-more "${unrepeated[@]}" -genosTestPress task-more
largest task-repeat-button-large-text light task-more "${unrepeated[@]}" -genosTestPress task-more
repeating=(-genosTestSession 1 -genosTestPath /task/test-task-214 -genosTestRepeat on)
check task-repeating-light light task "${repeating[@]}"
check task-repeating-dark dark task "${repeating[@]}"
check task-repeating-japanese light task "${repeating[@]}" "${japanese[@]}"
largest task-repeating-large-text light task "${repeating[@]}"
check task-repeat-list-light light tasks -genosTestSession 1 -genosTestPath /tasks \
    -genosTestRepeat on
sheet=(-genosTestSession 1 -genosTestPath "/task-repeat?id=test-task-214")
check task-repeat-light light task-repeat "${sheet[@]}" -genosTestRepeat on
check task-repeat-dark dark task-repeat "${sheet[@]}" -genosTestRepeat on
check task-repeat-japanese light task-repeat "${sheet[@]}" -genosTestRepeat on "${japanese[@]}"
largest task-repeat-large-text light task-repeat "${sheet[@]}" -genosTestRepeat on
check task-repeat-new-light light task-repeat "${sheet[@]}" -genosTestRepeat new
check task-repeat-weekly-light light task-repeat "${sheet[@]}" -genosTestRepeat new \
    -genosTestPress repeat-weekly
check task-repeat-weekly-japanese dark task-repeat "${sheet[@]}" -genosTestRepeat new \
    -genosTestPress repeat-weekly "${japanese[@]}"
check task-repeat-paused-light light task-repeat "${sheet[@]}" -genosTestRepeat paused
check task-repeat-stop-light light task-repeat "${sheet[@]}" -genosTestRepeat on \
    -genosTestPress repeat-stop
# The star of a milestone, filled (MIP-4018). The pictures of the project show a project's.
starred=(-genosTestSession 1 -genosTestPath /task/test-task-180 -genosTestStar milestone)
check milestone-star-light light task "${starred[@]}"
check milestone-star-dark dark task "${starred[@]}"
largest milestone-star-large-text light task "${starred[@]}"
largest project-large-text light project -genosTestSession 1 -genosTestPath /project/1
project=(-genosTestSession 1 -genosTestPath /project/1)
check project-light light project "${project[@]}"
check project-dark dark project "${project[@]}"
check project-japanese light project "${project[@]}" "${japanese[@]}"
check project-filter-light light project-filter "${project[@]}" -genosTestPress project-filter
# A long section: its first few, then "Show all".
many=("${project[@]}" -genosTestTasks many)
check project-show-all-light light project "${many[@]}"
more check project-show-all-dark dark project "${many[@]}"
more check project-show-all-japanese light project "${many[@]}" "${japanese[@]}"
profile=(-genosTestSession 1 -genosTestPath /project/1/profile)
check project-profile-light light project-profile "${profile[@]}"
check project-profile-dark dark project-profile "${profile[@]}"
check project-profile-japanese light project-profile "${profile[@]}" "${japanese[@]}"
largest project-profile-large-text light project-profile "${profile[@]}"
check project-member-light light project-member "${profile[@]}" -genosTestPress project-member
reworks=(-genosTestSession 1 -genosTestPath "/edit-project?project=1")
check edit-project-light light edit-project "${reworks[@]}"
check edit-project-dark dark edit-project "${reworks[@]}"
check edit-project-japanese light edit-project "${reworks[@]}" "${japanese[@]}"
largest edit-project-large-text light edit-project "${reworks[@]}"
check add-to-project-light light add-people-pick -genosTestSession 1 \
    -genosTestPath "/add-people?project=1" -genosTestPress add-people-pick
# The page of a group, and what differs in the others.
page=(-genosTestSession 1 -genosTestPath /chat/test-chat-4/profile)
check chat-profile-light light chat-profile "${page[@]}"
check chat-profile-dark dark chat-profile "${page[@]}"
check chat-profile-japanese light chat-profile "${page[@]}" "${japanese[@]}"
largest chat-profile-large-text light chat-profile "${page[@]}"
check chat-profile-project-light light chat-profile -genosTestSession 1 \
    -genosTestPath /chat/test-chat-2/profile
check chat-profile-archived-light light chat-profile -genosTestSession 1 \
    -genosTestPath /chat/test-chat-old/profile
check chat-archived-light light chat -genosTestSession 1 -genosTestPath /chat/test-chat-old
pins=(-genosTestSession 1 -genosTestPath /chat/test-chat-2/pinned)
check chat-pinned-light light chat-pinned "${pins[@]}"
check chat-pinned-swipe-dark dark pinned-swipe "${pins[@]}" -genosTestPress pinned-swipe
check chat-pinned-japanese light chat-pinned "${pins[@]}" "${japanese[@]}"
largest chat-pinned-large-text light chat-pinned "${pins[@]}"
check chat-pinned-empty-light light chat-pinned -genosTestSession 1 \
    -genosTestPath /chat/test-chat-4/pinned
check chat-profile-people-light light chat-profile -genosTestSession 1 \
    -genosTestPath /chat/test-chat-people/profile
check chat-profile-leave-dark dark chat-profile-leave -genosTestSession 1 \
    -genosTestPath /chat/test-chat-people/profile -genosTestPress chat-profile-leave
own=(-genosTestSession 1 -genosTestPath /chat/test-chat-own/profile)
check chat-own-light light chat-profile "${own[@]}"
check chat-own-dark dark chat-profile "${own[@]}"
check chat-own-japanese light chat-profile "${own[@]}" "${japanese[@]}"
largest chat-own-large-text light chat-profile "${own[@]}"
check chat-member-light light chat-member "${own[@]}" -genosTestPress chat-member
check chat-member-japanese dark chat-member "${own[@]}" -genosTestPress chat-member "${japanese[@]}"
edits=(-genosTestSession 1 -genosTestPath "/edit-group?chat=test-chat-own")
check edit-group-light light edit-group "${edits[@]}"
check edit-group-dark dark edit-group "${edits[@]}"
check edit-group-japanese light edit-group "${edits[@]}" "${japanese[@]}"
largest edit-group-large-text light edit-group "${edits[@]}"
deletes=(-genosTestSession 1 -genosTestPath "/delete-group?chat=test-chat-own")
check delete-group-light light delete-group "${deletes[@]}"
check delete-group-hard-dark dark delete-group-hard "${deletes[@]}" -genosTestPress delete-group-hard
largest delete-group-hard-large-text light delete-group-hard "${deletes[@]}" \
    -genosTestPress delete-group-hard
check delete-group-japanese light delete-group "${deletes[@]}" "${japanese[@]}"
largest delete-group-large-text light delete-group "${deletes[@]}"
adds=(-genosTestSession 1 -genosTestPath "/add-people?chat=test-chat-people")
check add-people-light light add-people-pick "${adds[@]}" -genosTestPress add-people-pick
check add-people-dark dark add-people-pick "${adds[@]}" -genosTestPress add-people-pick
check add-people-japanese light add-people "${adds[@]}" "${japanese[@]}"
largest add-people-large-text light add-people "${adds[@]}"
# A project's milestones and running sprint, and a new milestone.
project=(-genosTestSession 1 -genosTestPath /project/1)
milestones=("${project[@]}" -genosTestPress project-milestones)
check milestones-light light project-milestones "${milestones[@]}"
check milestones-dark dark project-milestones "${milestones[@]}"
check milestones-japanese light project-milestones "${milestones[@]}" "${japanese[@]}"
largest milestones-large-text light project-milestones "${milestones[@]}"
check milestones-closed-light light milestones-fold "${project[@]}" -genosTestPress milestones-fold
sprint=("${project[@]}" -genosTestPress project-sprint)
check sprint-light light project-sprint "${sprint[@]}"
check sprint-japanese light project-sprint "${sprint[@]}" "${japanese[@]}"
new_milestone=(-genosTestSession 1 -genosTestPath "/new-milestone?project=1&sprint=1"
    -genosTestPress milestone-name)
check milestone-new-light light milestone-name "${new_milestone[@]}"
check milestone-new-dark dark milestone-name "${new_milestone[@]}"
check milestone-new-japanese light milestone-name "${new_milestone[@]}" "${japanese[@]}"
largest milestone-new-large-text light milestone-name "${new_milestone[@]}"
task=(-genosTestSession 1 -genosTestPath /task/test-task-214)
check task-light light task "${task[@]}"
check task-dark dark task "${task[@]}"
check task-japanese light task "${task[@]}" "${japanese[@]}"
largest task-large-text light task "${task[@]}"
check task-end-light light task-end "${task[@]}" -genosTestPress task-end
largest task-end-large-text light task-end "${task[@]}" -genosTestPress task-end
# What is left out until it is asked for: finished tasks under it, and older comments.
children=("${task[@]}" -genosTestPress task-children)
check task-children-light light task-children "${children[@]}"
check task-children-dark dark task-children "${children[@]}"
check task-children-japanese light task-children "${children[@]}" "${japanese[@]}"
largest task-children-large-text light task-children "${children[@]}"
check task-children-none-closed-light light task-children "${children[@]}" \
    -genosTestTask none-closed
check task-children-all-closed-light light task-children "${children[@]}" \
    -genosTestTask all-closed
check task-children-shown-light light task-children-shown "${task[@]}" \
    -genosTestPress task-children-shown
talk=("${task[@]}" -genosTestTask long -genosTestPress task-comments)
check task-comments-light light task-comments "${talk[@]}"
check task-comments-dark dark task-comments "${talk[@]}"
check task-comments-japanese light task-comments "${talk[@]}" "${japanese[@]}"
largest task-comments-large-text light task-comments "${talk[@]}"
check task-comments-shown-light light task-comments-shown "${task[@]}" -genosTestTask long \
    -genosTestPress task-comments-shown
# The comment that a link led to opens its own menu: one's own, then one of another person.
for one in own:2 theirs:1; do
    comment=(-genosTestSession 1 -genosTestPath "/task/test-task-214?commentId=${one#*:}"
        -genosTestPress task-comment-menu)
    check "task-comment-${one%:*}-light" light task-comment-menu "${comment[@]}"
    check "task-comment-${one%:*}-dark" dark task-comment-menu "${comment[@]}"
    check "task-comment-${one%:*}-japanese" light task-comment-menu "${comment[@]}" "${japanese[@]}"
    largest "task-comment-${one%:*}-large-text" light task-comment-menu "${comment[@]}"
done
# Asking an AI app from a comment: the state lines, what holding one offers, and the "@" list.
asks=("${task[@]}" -genosTestTask asks -genosTestPress task-comments)
check task-asks-light light task-comments "${asks[@]}"
check task-asks-dark dark task-comments "${asks[@]}"
check task-asks-japanese light task-comments "${asks[@]}" "${japanese[@]}"
largest task-asks-large-text light task-comments "${asks[@]}"
for one in done:1 seen:2 waiting:3; do
    ask=(-genosTestSession 1 -genosTestPath "/task/test-task-214?commentId=${one#*:}"
        -genosTestTask asks -genosTestPress task-comment-menu)
    check "task-ask-menu-${one%:*}-light" light task-comment-menu "${ask[@]}"
done
check task-ask-at-light light write "${task[@]}" -genosTestTask asks -genosTestPress write
check task-ask-at-dark dark write "${task[@]}" -genosTestTask asks -genosTestPress write
check task-ask-at-japanese light write "${task[@]}" -genosTestTask asks -genosTestPress write \
    "${japanese[@]}"
largest task-ask-at-large-text light write "${task[@]}" -genosTestTask asks -genosTestPress write
# The same from a chat: the state lines and the result, what a tap on one offers (MIP-4345).
chat_asks=("${chat[@]}" -genosTestChatAsks 1)
check chat-asks-light light chat "${chat_asks[@]}"
check chat-asks-dark dark chat "${chat_asks[@]}"
check chat-asks-japanese light chat "${chat_asks[@]}" "${japanese[@]}"
largest chat-asks-large-text light chat "${chat_asks[@]}"
check chat-ask-menu-light light chat-ask-menu "${chat_asks[@]}" -genosTestPress chat-ask-menu
check task-title-light light task-title "${task[@]}" -genosTestPress task-title
check task-title-japanese light task-title "${task[@]}" "${japanese[@]}" -genosTestPress task-title
largest task-title-large-text light task-title "${task[@]}" -genosTestPress task-title
check task-tags-light light task-tags "${task[@]}" -genosTestPress task-tags
check task-tags-dark dark task-tags "${task[@]}" -genosTestPress task-tags
# The field comes up over the keyboard and the field for comments.
check task-add-light light task-add "${task[@]}" -genosTestPress task-add
check task-collaborators-light light task-collaborators "${task[@]}" \
    -genosTestPress task-collaborators
check task-more-light light task-more "${task[@]}" -genosTestPress task-more
check task-more-dark dark task-more "${task[@]}" -genosTestPress task-more
check task-more-japanese light task-more "${task[@]}" "${japanese[@]}" -genosTestPress task-more
largest task-more-large-text light task-more "${task[@]}" -genosTestPress task-more
# An AI app's open question, on the task itself.
question=("${task[@]}" -genosTestTask question)
check task-question-light light task "${question[@]}"
check task-question-dark dark task "${question[@]}"
check task-question-japanese light task "${question[@]}" "${japanese[@]}"
largest task-question-large-text light task "${question[@]}"
check task-attached-light light task-comments "${task[@]}" -genosTestPress task-comments
check task-delete-light light task-delete "${task[@]}" -genosTestPress task-delete
check task-status-light light task-status "${task[@]}" -genosTestPress task-status
# The other lists to pick from, and the status one again in the dark, in Japanese and large.
for one in priority effort assignee; do
    check "task-$one-light" light "task-$one" "${task[@]}" -genosTestPress "task-$one"
    check "task-$one-dark" dark "task-$one" "${task[@]}" -genosTestPress "task-$one"
done
check task-status-dark dark task-status "${task[@]}" -genosTestPress task-status
check task-assignee-japanese light task-assignee "${task[@]}" "${japanese[@]}" \
    -genosTestPress task-assignee
largest task-assignee-large-text light task-assignee "${task[@]}" -genosTestPress task-assignee
# A milestone: one assignee, and Collaborators as on a task. Then the sheet of each.
opened=(-genosTestSession 1 -genosTestPath /task/test-task-180)
check milestone-page-light light task "${opened[@]}"
check milestone-page-dark dark task "${opened[@]}"
check milestone-page-japanese light task "${opened[@]}" "${japanese[@]}"
largest milestone-page-large-text light task "${opened[@]}"
for sheet in assignee collaborators; do
    on_sheet=("${opened[@]}" -genosTestPress "task-$sheet")
    check "milestone-$sheet-light" light "task-$sheet" "${on_sheet[@]}"
    check "milestone-$sheet-dark" dark "task-$sheet" "${on_sheet[@]}"
    check "milestone-$sheet-japanese" light "task-$sheet" "${on_sheet[@]}" "${japanese[@]}"
    largest "milestone-$sheet-large-text" light "task-$sheet" "${on_sheet[@]}"
done
# An assignee who is not in the project: the mark on the task, and the question before adding.
outsider=("${task[@]}" -genosTestOutsider 1)
check task-outsider-light light task "${outsider[@]}"
check task-outsider-dark dark task "${outsider[@]}"
check task-outsider-japanese light task "${outsider[@]}" "${japanese[@]}"
largest task-outsider-large-text light task "${outsider[@]}"
check task-outsider-list-light light task-assignee "${outsider[@]}" -genosTestPress task-assignee
check task-outsider-ask-light light task-assignee-outside "${task[@]}" \
    -genosTestPress task-assignee-outside
check task-outsider-ask-dark dark task-assignee-outside "${task[@]}" \
    -genosTestPress task-assignee-outside
check task-outsider-ask-japanese light task-assignee-outside "${task[@]}" "${japanese[@]}" \
    -genosTestPress task-assignee-outside
largest task-outsider-ask-large-text light task-assignee-outside "${task[@]}" \
    -genosTestPress task-assignee-outside
check task-status-japanese light task-status "${task[@]}" "${japanese[@]}" \
    -genosTestPress task-status
largest task-status-large-text light task-status "${task[@]}" -genosTestPress task-status
check task-due-light light task-due "${task[@]}" -genosTestPress task-due
check task-due-dark dark task-due "${task[@]}" -genosTestPress task-due
check task-due-japanese light task-due "${task[@]}" "${japanese[@]}" -genosTestPress task-due
largest task-due-large-text light task-due "${task[@]}" -genosTestPress task-due
check task-write-light light write "${task[@]}" -genosTestPress write
check task-write-japanese light write "${task[@]}" "${japanese[@]}" -genosTestPress write
# The editor of its description, behind the button. The simulator cannot load the editor itself:
# the picture shows the screen around it.
check task-description-light light task-description "${task[@]}" -genosTestPress task-description
check task-description-japanese light task-description "${task[@]}" "${japanese[@]}" \
    -genosTestPress task-description
check description-dark dark description -genosTestSession 1 \
    -genosTestPath "/task/test-task-214/description?projectId=1"
# The calendar and one of its events.
calendar=(-genosTestSession 1 -genosTestPath /calendar)
check calendar-light light calendar "${calendar[@]}"
check calendar-dark dark calendar "${calendar[@]}"
check calendar-japanese light calendar "${calendar[@]}" "${japanese[@]}"
largest calendar-large-text light calendar "${calendar[@]}"
check calendar-offline-light light calendar "${calendar[@]}" -genosTestOffline 1
check calendar-not-connected-light light calendar "${calendar[@]}" -genosTestCalendar none
event=(-genosTestSession 1 -genosTestPath "/event?id=test-event-1")
check event-light light event "${event[@]}"
check event-dark dark event "${event[@]}"
check event-japanese light event "${event[@]}" "${japanese[@]}"
largest event-large-text light event "${event[@]}"
notes=(-genosTestSession 1 -genosTestPath /notes)
# A note on its way (the editor itself does not load in the simulator), and the device's copy of
# it, which is what is read without a connection.
note=(-genosTestSession 1 -genosTestPath "/note/test-note-1?kind=personal")
check note-opening-light light note "${note[@]}"
check note-opening-dark dark note "${note[@]}"
note+=(-genosTestOffline 1)
check note-copy-light light note "${note[@]}"
check note-copy-dark dark note "${note[@]}"
check note-copy-japanese light note "${note[@]}" "${japanese[@]}"
largest note-copy-large-text light note "${note[@]}"
more check note-copy-page-light light note -genosTestSession 1 \
    -genosTestPath "/note/test-note-2?kind=personal" -genosTestOffline 1
# The note's bar has its "…" in the pictures above. The menu itself is the system's and cannot be
# opened here: what two of its lines lead to is pictured.
check note-delete-light light note-delete "${note[@]}" -genosTestPress note-delete
check note-delete-japanese dark note-delete "${note[@]}" -genosTestPress note-delete \
    "${japanese[@]}"
move=(-genosTestSession 1 -genosTestPath "/move-note?id=test-note-2")
check note-move-light light move-note "${move[@]}"
check note-move-dark dark move-note "${move[@]}"
more check note-move-japanese light move-note "${move[@]}" "${japanese[@]}"
largest note-move-large-text light move-note "${move[@]}"
# The sign that something is on its way to the server: over a note, and over a sheet.
check working-light light working-sign "${note[@]}" -genosTestPress working-sign
check working-dark dark working-sign "${note[@]}" -genosTestPress working-sign
check working-japanese light working-sign "${note[@]}" -genosTestPress working-sign "${japanese[@]}"
largest working-large-text light working-sign "${note[@]}" -genosTestPress working-sign
check working-over-sheet-light light working-sign "${move[@]}" -genosTestPress working-sign
check notes-light light notes "${notes[@]}"
# What was decided, reached from the first page of the notes.
decided=(-genosTestSession 1 -genosTestPath /notes/decisions)
check decisions-light light decisions "${decided[@]}"
check decisions-dark dark decisions "${decided[@]}"
check decisions-japanese light decisions "${decided[@]}" "${japanese[@]}"
largest decisions-large-text light decisions "${decided[@]}"
check notes-dark dark notes "${notes[@]}"
check notes-japanese light notes "${notes[@]}" "${japanese[@]}"
largest notes-large-text light notes "${notes[@]}"
check notes-offline-light light notes "${notes[@]}" -genosTestOffline 1
check notes-empty-light light notes "${notes[@]}" -genosTestNotes empty
check notes-team-light light notes-section -genosTestSession 1 -genosTestPath /notes/team
folder=(-genosTestSession 1 -genosTestPath "/notes/mine?folder=2")
check notes-folder-light light notes-section "${folder[@]}"
check notes-folder-dark dark notes-section "${folder[@]}"
largest notes-folder-large-text light notes-section "${folder[@]}"
# Task Notes: the projects, one project with its milestones, one milestone. Chat Notes: the chats.
tasknotes=(-genosTestSession 1 -genosTestPath /notes/task)
check notes-task-light light notes-section "${tasknotes[@]}"
more check notes-task-dark dark notes-section "${tasknotes[@]}"
project=(-genosTestSession 1 -genosTestPath "/notes/task?project=1")
check notes-project-light light notes-section "${project[@]}"
check notes-project-dark dark notes-section "${project[@]}"
check notes-project-japanese light notes-section "${project[@]}" "${japanese[@]}"
largest notes-project-large-text light notes-section "${project[@]}"
more check notes-milestone-light light notes-section -genosTestSession 1 \
    -genosTestPath "/notes/task?project=1&milestone=180"
more check notes-chats-light light notes-section -genosTestSession 1 -genosTestPath /notes/chat
# Ask Genos: before the first question, while it is typed, and each way an answer can go. The app
# plays the server itself here, and no model is asked.
genos=(-genosTestSession 1 -genosTestPath /ask)
check ask-light light ask "${genos[@]}"
# The question before AI is used for the first time.
check ask-consent-light light ask "${genos[@]}" -genosTestAsk consent
more check ask-consent-dark dark ask "${genos[@]}" -genosTestAsk consent
more check ask-consent-japanese light ask "${genos[@]}" -genosTestAsk consent "${japanese[@]}"
more largest ask-consent-large-text light ask "${genos[@]}" -genosTestAsk consent
more check ask-dark dark ask "${genos[@]}"
more check ask-japanese light ask "${genos[@]}" "${japanese[@]}"
largest ask-large-text light ask "${genos[@]}"
more check ask-offline-light light ask "${genos[@]}" -genosTestAsk typed -genosTestOffline 1
more check ask-write-light light ask-write "${genos[@]}" -genosTestAsk typed -genosTestPress ask-write
check ask-write-japanese dark ask-write "${genos[@]}" -genosTestAsk typed \
    -genosTestPress ask-write "${japanese[@]}"
# A chosen name has its colour in the field too.
check ask-named-light light ask "${genos[@]}" -genosTestAsk named
more check ask-named-dark dark ask "${genos[@]}" -genosTestAsk named
more check ask-named-japanese light ask "${genos[@]}" -genosTestAsk named "${japanese[@]}"
more largest ask-named-large-text light ask "${genos[@]}" -genosTestAsk named
more check ask-wait-light light ask "${genos[@]}" -genosTestAsk wait
more check ask-wait-dark dark ask "${genos[@]}" -genosTestAsk wait
more check ask-come-light light ask "${genos[@]}" -genosTestAsk come
more check ask-done-light light ask "${genos[@]}" -genosTestAsk done
check ask-done-dark dark ask "${genos[@]}" -genosTestAsk done
more check ask-done-japanese light ask "${genos[@]}" -genosTestAsk done "${japanese[@]}"
more largest ask-done-large-text light ask "${genos[@]}" -genosTestAsk done
more check ask-stopped-light light ask "${genos[@]}" -genosTestAsk stopped
more check ask-failed-light light ask "${genos[@]}" -genosTestAsk failed
more check ask-lost-dark dark ask "${genos[@]}" -genosTestAsk lost
more check ask-limit-light light ask "${genos[@]}" -genosTestAsk limit
check ask-limit-japanese dark ask "${genos[@]}" -genosTestAsk limit "${japanese[@]}"
check ask-change-light light ask "${genos[@]}" -genosTestAsk change
more check ask-change-japanese dark ask "${genos[@]}" -genosTestAsk change "${japanese[@]}"
largest ask-change-large-text light ask "${genos[@]}" -genosTestAsk change
more check ask-change-comment-light light ask "${genos[@]}" -genosTestAsk change-comment
more check ask-change-update-dark dark ask "${genos[@]}" -genosTestAsk change-update
more check ask-change-web-light light ask "${genos[@]}" -genosTestAsk change-web
# Asked from a task, a thread or a message; what "#" and "/" offer; and what an answer allows.
check ask-about-task-light light ask "${genos[@]}" -genosTestAsk about-task
check ask-about-thread-japanese dark ask "${genos[@]}" -genosTestAsk about-thread "${japanese[@]}"
largest ask-about-task-large-text light ask "${genos[@]}" -genosTestAsk about-task
check ask-about-task-japanese light ask "${genos[@]}" -genosTestAsk about-task "${japanese[@]}"
more check ask-about-message-light light ask "${genos[@]}" -genosTestAsk about-message
check ask-name-light light ask "${genos[@]}" -genosTestAsk name
more check ask-skill-dark dark ask "${genos[@]}" -genosTestAsk skill
check ask-undo-light light ask "${genos[@]}" -genosTestAsk undo
check ask-save-light light ask-save "${genos[@]}" -genosTestAsk done -genosTestPress ask-save
check task-ask-light light task-ask -genosTestSession 1 -genosTestPath /task/test-task-214 \
    -genosTestPress task-ask
earlier=(-genosTestSession 1 -genosTestPath /earlier-questions)
check ask-earlier-light light ask-earlier "${earlier[@]}"
more check ask-earlier-dark dark ask-earlier "${earlier[@]}"
more check ask-earlier-japanese light ask-earlier "${earlier[@]}" "${japanese[@]}"
more largest ask-earlier-large-text light ask-earlier "${earlier[@]}"
more check ask-earlier-none-light light ask-earlier "${earlier[@]}" -genosTestAsk earlier-none
account=(-genosTestSession 1 -genosTestPath /account -genosTestHuddle live)
check account-light light account "${account[@]}"
# A menu in a sheet of part of the height: the sheet stays behind it.
check account-presence-menu-light light presence "${account[@]}" -genosTestPress presence
check account-dark dark account "${account[@]}"
check account-japanese light account "${account[@]}" "${japanese[@]}"
largest account-large-text light account "${account[@]}"
more check account-end-light light account-end "${account[@]}" -genosTestPress account-end
# "AI apps" with none connected. The others above name two.
more check account-no-ai-apps-light light account -genosTestSession 1 -genosTestPath /account -genosTestAiApps none
# The sound of notifications, and one chosen with the tick moved to it.
sound=(-genosTestSession 1 -genosTestPath /notification-sound)
check sound-light light notification-sound "${sound[@]}"
more check sound-dark dark notification-sound "${sound[@]}"
more check sound-japanese light notification-sound "${sound[@]}" "${japanese[@]}"
largest sound-large-text light notification-sound "${sound[@]}"
check sound-chosen-light light sound-choose "${sound[@]}" -genosTestPress sound-choose
# A person in several teams: the team that is open on every tab, the list of them, and the change.
teams=(-genosTestSession 1 -genosTestTeams 1)
check teams-chats-light light chats "${teams[@]}"
check teams-chats-dark dark chats "${teams[@]}"
more check teams-chats-japanese light chats "${teams[@]}" "${japanese[@]}"
largest teams-chats-large-text light chats "${teams[@]}"
# The team's name stands under the title of the other tabs too.
check teams-inbox-light light inbox "${teams[@]}" -genosTestPath /inbox
more check teams-tasks-light light tasks "${teams[@]}" -genosTestPath /tasks
more check teams-notes-dark dark notes "${teams[@]}" -genosTestPath /notes
check teams-account-light light account "${teams[@]}" -genosTestPath /account
more check teams-account-dark dark account "${teams[@]}" -genosTestPath /account
more check teams-account-japanese light account "${teams[@]}" -genosTestPath /account "${japanese[@]}"
more largest teams-account-large-text light account "${teams[@]}" -genosTestPath /account
check teams-list-light light teams "${teams[@]}" -genosTestPress teams
check teams-list-dark dark teams "${teams[@]}" -genosTestPress teams
more check teams-list-japanese light teams "${teams[@]}" -genosTestPress teams "${japanese[@]}"
largest teams-list-large-text light teams "${teams[@]}" -genosTestPress teams
check teams-changed-light light change-team "${teams[@]}" -genosTestPress change-team
# Join a team or create one, for a person who is in one.
join=(-genosTestSession 1 -genosTestPath /join-team)
check join-team-found-light light team-find "${join[@]}" -genosTestPress team-find
more check join-team-found-dark dark team-find "${join[@]}" -genosTestPress team-find
more largest join-team-found-large-text light team-find "${join[@]}" -genosTestPress team-find
more check join-team-invited-japanese light team-invited "${join[@]}" -genosTestPress team-invited "${japanese[@]}"
check join-team-create-light light team-create "${join[@]}" -genosTestPress team-create
more check join-team-create-japanese dark team-create "${join[@]}" -genosTestPress team-create "${japanese[@]}"
more largest join-team-create-large-text light team-create "${join[@]}" -genosTestPress team-create

# Report and block, which the server has switched off: the test build switches it on. The value
# names who is blocked.
safety=(-genosTestSession 1 -genosTestSafety on)
# The invented people have other names in Japanese.
folded=(-genosTestSession 1 -genosTestSafety "Clara Lind,Ben Okafor,森 愛子,高橋 健一")
in_chat=("${safety[@]}" -genosTestPath /chat/test-chat-2)
# safety_check <name> <screen> [launch arguments...]: light here; the others only when asked for.
safety_check() {
    local name="$1" screen="$2"
    shift 2
    check "$name-light" light "$screen" "$@"
    more check "$name-dark" dark "$screen" "$@"
    more check "$name-japanese" light "$screen" "$@" "${japanese[@]}"
    more largest "$name-large-text" light "$screen" "$@"
}
safety_check safety-menu safety-menu "${in_chat[@]}" -genosTestPress safety-menu
safety_check safety-report safety-report "${in_chat[@]}" -genosTestPress safety-report
safety_check safety-folded chat "${folded[@]}" -genosTestPath /chat/test-chat-2
safety_check safety-chats chats "${folded[@]}"
safety_check safety-direct chat -genosTestSession 1 -genosTestSafety "Ben Okafor,佐藤 美咲" \
    -genosTestPath /chat/test-chat-1
safety_check safety-filter chat "${in_chat[@]}" -genosTestRefused 1
ben=(-genosTestPath "/person/Ben%20Okafor")
kenichi=(-genosTestPath "/person/%E9%AB%98%E6%A9%8B%20%E5%81%A5%E4%B8%80" "${japanese[@]}")
check safety-person-light light safety-person "${safety[@]}" "${ben[@]}" -genosTestPress safety-person
more check safety-person-dark dark safety-person "${safety[@]}" "${ben[@]}" \
    -genosTestPress safety-person
more check safety-person-japanese light safety-person "${safety[@]}" "${kenichi[@]}" \
    -genosTestPress safety-person
more largest safety-person-large-text light safety-person "${safety[@]}" "${ben[@]}" \
    -genosTestPress safety-person
# The same two at the top of the page, behind "…".
check person-menu-light light person-menu "${safety[@]}" "${ben[@]}" -genosTestPress person-menu
more check person-menu-dark dark person-menu "${safety[@]}" "${ben[@]}" -genosTestPress person-menu
more check person-menu-japanese light person-menu "${safety[@]}" "${kenichi[@]}" \
    -genosTestPress person-menu
more largest person-menu-large-text light person-menu "${safety[@]}" "${ben[@]}" \
    -genosTestPress person-menu
check safety-person-blocked-light light safety-person "${folded[@]}" "${ben[@]}" \
    -genosTestPress safety-person
check safety-block-light light safety-block "${safety[@]}" "${ben[@]}" -genosTestPress safety-block
more check safety-block-dark dark safety-block "${safety[@]}" "${ben[@]}" \
    -genosTestPress safety-block
more check safety-block-japanese light safety-block "${safety[@]}" "${kenichi[@]}" \
    -genosTestPress safety-block
more largest safety-block-large-text light safety-block "${safety[@]}" "${ben[@]}" \
    -genosTestPress safety-block
safety_check safety-blocked safety-blocked "${folded[@]}" -genosTestPath /blocked \
    -genosTestPress safety-blocked
safety_check safety-account account "${safety[@]}" -genosTestPath /account
safety_check safety-inbox inbox "${safety[@]}" -genosTestPath "/inbox?view=updates"
safety_check safety-task task-end "${safety[@]}" -genosTestPath /task/test-task-214 \
    -genosTestPress task-end
safety_check safety-task-folded task-end -genosTestSession 1 -genosTestSafety "Daniel Reyes" \
    -genosTestPath /task/test-task-214 -genosTestPress task-end
safety_check safety-answer ask "${safety[@]}" -genosTestPath /ask -genosTestAsk done
safety_check safety-report-answer safety-report-answer "${safety[@]}" -genosTestPath /ask \
    -genosTestAsk done -genosTestPress safety-report-answer

# The same over a real connection, to a small server on this machine: the first half of an answer is
# on the screen before the second is sent, an answer may be silent for longer than the system's usual
# minute, and stopping it ends it on the server too.
heard="$(mktemp)"
node "$(dirname "$0")/ask-server.mjs" 0 75 >"$heard" &
stand_in=$!
trap 'kill "$stand_in" 2>/dev/null || true; xcrun simctl shutdown "$device" >/dev/null 2>&1 || true; xcrun simctl delete "$device" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 50); do [ -s "$heard" ] && break || sleep 0.2; done
stream=("${genos[@]}" -genosTestAskServer "http://localhost:$(head -1 "$heard")")
# Long ones (the end of an answer takes a minute and a half), so one Mac takes each, not all.
one_mac=1 check ask-live-light light ask-live "${stream[@]}" -genosTestAsk live
one_mac=1 check ask-live-end-light light ask-live-end "${stream[@]}" -genosTestAsk live-end
stopped_before="$(grep -c "closed by the app" "$heard" || true)"
one_mac=1 check ask-live-stop-light light ask-live-stop "${stream[@]}" -genosTestAsk live-stop
if [ "$taken" ]; then
    if [ "$(grep -c "closed by the app" "$heard" || true)" -gt "$stopped_before" ]; then
        echo "PASS ask-live-stop: the server heard of it."
    else
        echo "FAIL ask-live-stop: the server went on with an answer that was stopped." >&2
        cat "$heard"
        failed=$((failed + 1))
    fi
fi

# A page of the web app as it last opened, which stands in for it while it loads: a board made here is
# pictured (`modules/genos-picture`), and that picture is shown.
check page-picture-light light page-picture -genosTestSession 1 -genosTestPress page-picture
if [ "$taken" ]; then echo "page-picture: $(preference genosPicture)"; fi
check page-picture-dark dark page-picture -genosTestSession 1 -genosTestPress page-picture

# web_cache: the system must not keep an answer of the server in its web cache. A small server gives
# one that may be kept for an hour. First with the cache left on, as an older version of the app
# would have it: the answer is found then, or this check could not see one. Then as the app really
# starts, over what is left: nothing is found.
words="words-of-a-chat-$RANDOM$RANDOM"
served="$(mktemp)" # its port, then a line for each answer
node -e '
    require("http").createServer((_, answer) => {
        answer.setHeader("Cache-Control", "public, max-age=3600");
        answer.end(JSON.stringify({ text: process.argv[1] }), () => console.log("answered"));
    }).listen(0, "127.0.0.1", function () { console.log(this.address().port); });
' "$words" >"$served" &
server=$!
trap 'kill "$server" "$stand_in" 2>/dev/null || true; xcrun simctl shutdown "$device" >/dev/null 2>&1 || true; xcrun simctl delete "$device" >/dev/null 2>&1 || true' EXIT
for _ in $(seq 50); do [ -s "$served" ] && break || sleep 0.2; done

# ask <answers so far> [launch arguments...]: starts the app, which asks the server once.
ask() {
    local answers="$1"
    shift
    xcrun simctl terminate "$device" "$bundle" >/dev/null 2>&1 || true
    if ! xcrun simctl launch "$device" "$bundle" "$@" \
        -genosTestAddress "http://localhost:$(head -1 "$served")/" >/dev/null; then
        echo "FAIL web-cache: the app did not start." >&2
        return 1
    fi
    for _ in $(seq 60); do
        [ "$(grep -c answered "$served")" -gt "$answers" ] && return
        sleep 1
    done
    echo "FAIL web-cache: the app did not ask the test server." >&2
    return 1
}
# kept <seconds>: whether the words are in a file of the app, looked for that long.
kept() {
    local data
    data="$(xcrun simctl get_app_container "$device" "$bundle" data)"
    for _ in $(seq "$1"); do
        LC_ALL=C grep -rqaF "$words" "$data" 2>/dev/null && return
        sleep 1
    done
    return 1
}
web_cache() {
    remove web-cache
    if ! xcrun simctl install "$device" "$app"; then
        echo "FAIL web-cache: the app was not installed." >&2
        return 1
    fi
    ask 0 -genosTestWebCache 1 || return 1
    kept 30 ||
        echo "NOTE web-cache: not found with the cache on either, so this check proves little." >&2
    ask 1 || return 1
    sleep 5 # the system writes a little later
    if kept 1; then
        echo "FAIL web-cache: the system kept an answer of the server." >&2
        return 1
    fi
    echo "PASS web-cache: no answer of the server is kept."
}
if [ "$share" = "$shares" ] && ! web_cache; then
    failed=$((failed + 1))
    explain web-cache
fi

# With real touches: the presses above call a part of the app and do not go through the screen.
# They go through Safari, the share sheet and notifications, so they get the simulator as it comes:
# a restart brings back the services that were stopped above.
touches() {
    if ! { xcrun simctl shutdown "$device" && xcrun simctl boot "$device" &&
        xcrun simctl bootstatus "$device" -b >/dev/null; }; then
        echo "FAIL touch: the simulator did not restart." >&2
        return 1
    fi
    remove touch
    xcrun simctl ui "$device" appearance light || true
    if ! xcrun simctl install "$device" "$app" ||
        ! "$(dirname "$0")/test-touch.sh" "$device" "$bundle" "$out"; then
        echo "FAIL touch: a tap did not do what it should." >&2
        return 1
    fi
    echo "PASS touch: names open under a finger, and so does the list of teams."
}
# The other languages of the web app, one screen each, and Arabic, right to left, on the main ones.
spanish=(-AppleLanguages '(es)' -AppleLocale es_ES)
french=(-AppleLanguages '(fr)' -AppleLocale fr_FR)
chinese=(-AppleLanguages '(zh-Hans)' -AppleLocale zh_CN)
hindi=(-AppleLanguages '(hi)' -AppleLocale hi_IN)
# Not ar_SA: it counts the days by another calendar.
arabic=(-AppleLanguages '(ar)' -AppleLocale ar_AE "${turned[@]}")
check chats-spanish light chats "${chats[@]}" "${spanish[@]}"
check todos-french light tasks "${todos[@]}" "${french[@]}"
check inbox-chinese light inbox "${inbox[@]}" "${chinese[@]}"
check account-hindi light account "${account[@]}" "${hindi[@]}"
check chats-arabic light chats "${chats[@]}" "${arabic[@]}"
check chat-arabic light chat "${chat[@]}" "${arabic[@]}"
check tasks-arabic light tasks "${tasks[@]}" "${arabic[@]}"
check todos-arabic dark tasks "${todos[@]}" "${arabic[@]}"
check notes-arabic light notes "${notes[@]}" "${arabic[@]}"
check account-arabic light account "${account[@]}" "${arabic[@]}"
largest chats-arabic-large-text light chats "${chats[@]}" "${arabic[@]}"

if [ "$share" = 1 ] && ! touches; then
    failed=$((failed + 1))
fi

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
        # Named with their folder, which says whose picture it is: a scene's or the launch screen's.
        sips -s format png "$file" \
            --out "$out/switcher-system-$(basename "$(dirname "$file")" | tr -c 'A-Za-z0-9\n' '-')-$(basename "$file" .ktx).png" \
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
    # With the keyboard up: the field and the chat are covered, the system's keyboard stays.
    tell switcher-cover-keyboard-light \
        switcher_held switcher-cover-keyboard-light light 25 -genosTestPress write
fi

# iPhone Duo (MIP-4084): the app on its cover screen, which is short and wide. Only where this
# Xcode has that phone. `simctl` cannot open it, so its inner screen is not pictured here (see
# `store-pictures.sh`). A picture that cannot be taken is reported and fails nothing, until runs
# on a Mac have shown that this holds.
duo_take() {
    [ -z "${size:-}" ] || xcrun simctl ui "$device" content_size "$size" || true
    if shoot "$@"; then
        echo "PASS $1" >>"$out.txt"
    else
        echo "NOTE $1: no picture of the iPhone Duo."
        rm -f "$out/$1.png"
    fi
    [ -z "${size:-}" ] || xcrun simctl ui "$device" content_size large || true
}
duo_pictures() {
    local duo duo_runtime
    if ! xcrun simctl list devicetypes | grep -q '^iPhone Duo ('; then
        echo "NOTE duo: this Xcode has no iPhone Duo."
        return 0
    fi
    duo_runtime="$(runtime_for 'iPhone Duo' 2>/dev/null)" || {
        echo "NOTE duo: no iOS runtime here takes the iPhone Duo."
        return 0
    }
    duo="$(xcrun simctl create genos-duo 'iPhone Duo' "$duo_runtime")" || {
        echo "NOTE duo: the simulator of the iPhone Duo was not made."
        return 0
    }
    xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
    xcrun simctl delete "$device" >/dev/null 2>&1 || true
    device="$duo" # the trap above removes this one
    if ! { xcrun simctl boot "$device" && xcrun simctl bootstatus "$device" -b >/dev/null; }; then
        echo "NOTE duo: the simulator of the iPhone Duo did not start."
        return 0
    fi
    xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences \
        DidShowContinuousPathIntroduction -bool true || true
    display=1 # the cover screen; 3 is the inner one
    duo_take duo-sign-in-light light sign-in
    duo_take duo-chats-light light chats "${chats[@]}"
    duo_take duo-chat-keyboard-light light chat "${chat[@]}" -genosTestPress write
    duo_take duo-inbox-dark dark inbox "${inbox[@]}"
    duo_take duo-task-light light task "${task[@]}"
    size=accessibility-extra-extra-extra-large duo_take duo-chats-japanese-large-text light chats \
        "${chats[@]}" "${japanese[@]}"
}
if [ "$share" = "$shares" ]; then duo_pictures; fi

if [ "$failed" -gt 0 ]; then
    echo "$failed of the checks failed." >&2
    exit 1
fi
