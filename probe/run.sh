#!/usr/bin/env bash
set -uo pipefail
app="$1" out="$2"
s=scripts/simulator-check.sh
{ sed -n '1,/^# A new install opens on sign-in/p' $s
  grep -E '^(chats|chat|group_chat|person|own|status|edit|team_edit|invite|team_page|account)=\(' $s
  grep -E '^(check|largest) (chat-group-japanese|own-page-(light|japanese)|status-(light|japanese|large-text)|edit-profile-japanese|edit-team-light|invite-japanese|member-role-menu-light) ' $s
  grep -E '^(check|largest) (team-japanese|account-(light|japanese)) ' $s
  sed -n '/^if \[ "\$failed" -gt 0/,$p' $s; } >scripts/probe-check.sh
chmod +x scripts/probe-check.sh
scripts/probe-check.sh "$app" "$out"
