#!/usr/bin/env bash
# Builds a plugin against local moss-api source instead of the published pin.
# Usage: scripts/use-local-moss-api.sh <plugin-id> [path/to/moss/packages/moss-api]
# Installs without saving, so package.json and the lockfile keep the pin; `npm ci` restores it.
set -euo pipefail
id="${1:?usage: use-local-moss-api.sh <plugin-id> [moss-api dir]}"
root="$(cd "$(dirname "$0")/.." && pwd)"
api="${2:-${MOSS_API_DIR:-$root/../moss/packages/moss-api}}"
[ -f "$api/package.json" ] || { echo "no moss-api at $api; pass its directory or set MOSS_API_DIR" >&2; exit 1; }
(cd "$api" && npm run build)
cd "$root/plugins/$id"
npm install --no-save --ignore-scripts "$api"
