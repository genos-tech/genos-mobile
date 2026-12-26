#!/usr/bin/env bash
# Compiles the folder that the share extension fills and the app empties, and tries it. With Swift
# on macOS; elsewhere in Docker.
set -euo pipefail
cd "$(dirname "$0")/../modules/genos-share"

if [ "$(uname)" = Darwin ]; then
    work="$(mktemp -d)"
    trap 'rm -rf "$work"' EXIT
    swiftc -swift-version 5 -o "$work/try" ios/ShareInbox.swift test/main.swift
    "$work/try"
else
    docker run --rm -v "$PWD:/part:ro" swift:6.2-noble bash -c '
        swiftc -swift-version 5 -o /tmp/try /part/ios/ShareInbox.swift /part/test/main.swift
        /tmp/try'
fi
