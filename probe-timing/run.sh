#!/usr/bin/env bash
# Probe only.
set -euo pipefail
url="https://raw.githubusercontent.com/genos-tech/genos-mobile/main/assets/genos-mark.png"
swiftc -swift-version 5 -o "$RUNNER_TEMP/before" probe-timing/TransferBefore.swift probe-timing/main.swift
swiftc -swift-version 5 -o "$RUNNER_TEMP/after" modules/genos-transfer/ios/Transfer.swift probe-timing/main.swift
for round in 1 2 3 4 5; do
    "$RUNNER_TEMP/before" "$url" "before $round"
    "$RUNNER_TEMP/after" "$url" "after $round"
done
