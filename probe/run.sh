#!/usr/bin/env bash
set -uo pipefail
app="$1" out="$2"
s=scripts/simulator-check.sh
{ sed -n '1,/^# A new install opens on sign-in/p' $s
  grep -E '^(chats|chat)=\(' $s
  grep -E '^(check|largest) (chat-(light|dark|japanese|large-text)|message-menu-light) ' $s
  sed -n '/^person=(/,/^largest person-large-text/p' $s
  grep -E '^thread=\(' $s
  grep -E '^(check|largest) thread-(light|large-text) ' $s
  grep -E '^check chat-peek-light ' $s
  sed -n '/^# With real touches/,$p' $s; } >scripts/probe-check.sh
chmod +x scripts/probe-check.sh
scripts/probe-check.sh "$app" "$out"
