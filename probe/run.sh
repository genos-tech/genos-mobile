#!/usr/bin/env bash
set -uo pipefail
app="$1" out="$2"
s=scripts/simulator-check.sh
{ sed -n '1,/^# A new install opens on sign-in/p' $s
  sed -n '/^person=(/,/^largest team-large-text/p' $s
  grep -E '^(chat|account|page|reactions)=\(' $s | grep -v '^reactions' 
  grep -E '^reactions=\(' $s
  grep -E '^check (chat-light|reactions-light|account-light|account-japanese|chat-profile-light) ' $s
  sed -n '/^# With real touches/,$p' $s; } >scripts/probe-check.sh
chmod +x scripts/probe-check.sh
scripts/probe-check.sh "$app" "$out"
