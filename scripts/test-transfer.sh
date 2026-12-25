#!/usr/bin/env bash
# Compiles the file transfer and the switch of the web cache, and tries them against two small
# servers: one that is the app's own, and one that a redirect points to. With Swift on macOS;
# elsewhere in Docker, where nothing else is needed.
# The upload that a server refuses half way is tried on macOS only: a fault of Swift's Linux
# networking can stop the program there.
set -euo pipefail
cd "$(dirname "$0")/../modules/genos-transfer"

work="$(mktemp -d)"
stop=(true)
trap '"${stop[@]}" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT

wait_for_port() {
    for _ in $(seq 50); do
        port="$("$@" 2>/dev/null || true)"
        [ -n "$port" ] && return
        sleep 0.1
    done
    echo "The test servers did not start." >&2
    exit 1
}

if [ "$(uname)" = Darwin ]; then
    node test/server.mjs >"$work/port" &
    stop=(kill $!)
    wait_for_port cat "$work/port"
    swiftc -swift-version 5 -o "$work/try" ios/Transfer.swift ios/WebCache.swift test/main.swift
    "$work/try" "http://127.0.0.1:$port"
else
    servers="$(docker run --rm -d -v "$PWD/test:/test:ro" node:24-trixie-slim node /test/server.mjs)"
    stop=(docker rm -f "$servers")
    wait_for_port docker logs "$servers"
    docker run --rm --network "container:$servers" -v "$PWD:/part:ro" -w /tmp \
        swift:6.2-noble bash -c \
        "swiftc -swift-version 5 -o try /part/ios/Transfer.swift /part/ios/WebCache.swift /part/test/main.swift &&
            timeout 60 ./try http://127.0.0.1:$port"
fi
