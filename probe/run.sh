#!/usr/bin/env bash
set -uo pipefail
app="$1" out="$2"
s=scripts/simulator-check.sh
{ sed -n '1,/^# A new install opens on sign-in/p' $s
  grep -E '^(chats|chat|group_chat|person|own|status|edit|team_edit|invite|team_page|account)=\(' $s
  grep -E '^(check|largest) (chat-group|own-page|status|edit-profile|edit-picture-menu|member-role-menu|edit-team|invite|invite-results)-' $s
  grep -E '^(check|largest) (team-(light|dark|large-text)|account-(light|japanese|large-text)|person-(light|large-text)) ' $s
  sed -n '/^# With real touches/,/^# The cover for the app switcher/p' $s
  sed -n '/^if \[ "\$failed" -gt 0/,$p' $s; } >scripts/probe-check.sh
chmod +x scripts/probe-check.sh
scripts/probe-check.sh "$app" "$out"
