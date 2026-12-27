#!/usr/bin/env bash
# Compiles the code that opens a notification and tries it on a sample the server sealed, and the
# deleting of the pictures kept for notifications, the keeping of an answer, and a call. With
# Swift and CryptoKit on macOS; elsewhere in Docker, with swift-crypto, which has the same calls.
set -euo pipefail
cd "$(dirname "$0")/../modules/genos-push"

if [ "$(uname)" = Darwin ]; then
    work="$(mktemp -d)"
    trap 'rm -rf "$work"' EXIT
    swiftc -swift-version 5 -o "$work/try" ios/PushSeal.swift ios/PushRemoval.swift \
        ios/PushReplies.swift ios/RingWords.swift ios/PushSound.swift test/main.swift
    "$work/try"
else
    docker run --rm -v "$PWD:/part:ro" swift:6.2-noble bash -c '
        set -e
        mkdir -p /tmp/try/Sources/try && cd /tmp/try
        cp /part/ios/PushSeal.swift /part/ios/PushRemoval.swift /part/ios/PushReplies.swift \
            /part/ios/RingWords.swift /part/ios/PushSound.swift /part/test/main.swift Sources/try/
        cat > Package.swift <<PACKAGE
// swift-tools-version:5.9
import PackageDescription
let package = Package(
    name: "try",
    dependencies: [.package(url: "https://github.com/apple/swift-crypto.git", exact: "3.15.1")],
    targets: [.executableTarget(
        name: "try", dependencies: [.product(name: "Crypto", package: "swift-crypto")])]
)
PACKAGE
        swift build --quiet && ./.build/debug/try'
fi
