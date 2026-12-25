#!/usr/bin/env bash
# Installs the Bun that package.json's packageManager names, from Bun's GitHub release, checked
# against the release's SHASUMS256.txt.
# Usage: install.sh [where the releases are] [where to install], which the test sets
# (scripts/install-bun.test.ts).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
version="$(node -p 'require("./package.json").packageManager.replace(/^bun@/, "")')"
release="${1:-https://github.com/oven-sh/bun/releases/download}/bun-v${version}"
bin="${2:-/usr/local/bin}"
dir="$(mktemp -d)"
cd "$dir"
# GitHub now and then refuses a download with a 403, which --retry alone takes as final. Five more
# tries, after 1, 2, 4, 8 and 16 seconds.
fetch() { curl -fsSL --retry 5 --retry-all-errors -o "$1" "$release/$1"; }
fetch bun-linux-x64.zip
fetch SHASUMS256.txt
grep ' bun-linux-x64.zip$' SHASUMS256.txt | sha256sum -c -
node "$here/unzip.mjs" bun-linux-x64.zip bun-linux-x64/bun bun
install -m 755 bun "$bin/bun"
ln -sf bun "$bin/bunx"
"$bin/bun" --version
