#!/usr/bin/env bash
# Compiles the part of the screen extension that sends the pictures to the app, and tries it against
# a socket that reads as the media library does. With Swift on macOS; elsewhere in Docker.
set -euo pipefail
cd "$(dirname "$0")/../modules/genos-screen"
parts="extension/ScreenMessage.swift extension/ScreenLine.swift test/main.swift"

if [ "$(uname)" = Darwin ]; then
    work="$(mktemp -d)"
    trap 'rm -rf "$work"' EXIT
    # shellcheck disable=SC2086
    swiftc -swift-version 5 -o "$work/try" $parts
    "$work/try"
else
    docker run --rm -v "$PWD:/part:ro" -w /part swift:6.2-noble bash -c \
        "swiftc -swift-version 5 -o /tmp/try $parts && /tmp/try"
fi
