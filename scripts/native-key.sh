#!/usr/bin/env bash
# Prints a key for everything the compiled part of the app can depend on. Two commits with the same
# key differ in JavaScript only. It names what cannot matter, so a new kind of file changes the key
# until somebody says otherwise. `ci.yml` counts: it has the build command, its settings and Xcode.
set -euo pipefail
cd "$(dirname "$0")/.."
but=()
for path in 'src/*.ts' 'src/*.tsx' shared __tests__ __mocks__ scripts '*.md' .github \
    .prettierrc .prettierignore .gitignore eslint.config.js; do
    but+=(":(exclude)$path")
done
files="$(git ls-files --stage -- . "${but[@]}" && git ls-files --stage -- .github/workflows/ci.yml)"
git hash-object --stdin <<<"$files"
