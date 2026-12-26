#!/usr/bin/env bash
set -uo pipefail
app="$1" out="$2"
s=scripts/simulator-check.sh
{ sed -n '1,/^# A new install opens on sign-in/p' $s
  sed -n '/^person=(/,/^    -genosTestPath "\/group/p' $s
  sed -n '/^# With real touches/,$p' $s; } >scripts/probe-check.sh
chmod +x scripts/probe-check.sh
scripts/probe-check.sh "$app" "$out"
