#!/usr/bin/env bash
# Says whether what was just merged into `main` has had its pictures taken already.
#
# A pull request that holds the newest `main` leaves `main` with exactly its own files. Then the
# simulator would take the same pictures of the same app again, on several Macs for most of an hour.
# Prints `checked=<commit>` for that commit, or nothing: then everything runs, as it does whenever
# something is not certain. Needs the commit's parents (`fetch-depth: 2`) and GH_TOKEN.
set -euo pipefail

merged="$(git rev-parse --verify --quiet 'HEAD^2' || true)"
[ -n "$merged" ] || exit 0
[ "$(git rev-parse 'HEAD^{tree}')" = "$(git rev-parse "$merged^{tree}")" ] || exit 0

passed="$(gh api "repos/$GITHUB_REPOSITORY/commits/$merged/check-runs?per_page=100" --jq '
    [.check_runs[]
        | select(.name == "iPhone simulator build and first screen" and .app.slug == "github-actions")]
    | sort_by(.started_at) | last | .conclusion' 2>/dev/null || true)"
if [ "$passed" = success ]; then echo "checked=$merged"; fi
