#!/usr/bin/env bash
# Makes the JavaScript of the simulator build without Xcode, byte for byte as Xcode's build phase
# does (react-native-xcode.sh). For CI on Linux: the app of an earlier build gets it when nothing
# native changed. A full build compares the two (see `ci.yml`).
# Usage: simulator-bundle.sh <output folder> <folder where Xcode puts the bundle>
set -euo pipefail
cd "$(dirname "$0")/.."
out="$1"
place="$2" # its path ends up in the compiled file
mkdir -p "$out" "$place"
NODE_ENV=production npx expo export:embed --platform ios --dev false --minify false --reset-cache \
    --entry-file node_modules/expo-router/entry.js \
    --bundle-output "$place/main.jsbundle" --assets-dest "$out"
node_modules/hermes-compiler/hermesc/linux64-bin/hermesc -emit-binary -w -O \
    -out "$out/main.jsbundle" "$place/main.jsbundle"
