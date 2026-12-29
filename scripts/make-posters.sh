#!/usr/bin/env bash
# make-posters.sh -- regenerate a starter's two posters.
#
# Usage: MOSS=/path/to/moss scripts/make-posters.sh <starter-id> [<folder-name>]
#
# Builds a scratch copy of starters/<id>/site (never the repo itself: moss
# writes `uid:` lines into whatever it builds), screenshots the built home
# page at 1600x1000 in the light and the dark colour scheme, and writes
# starters/<id>/posters/home-light.jpg and home-dark.jpg -- the whole first
# viewport, JPEG quality 85 with full chroma so type stays clean.
#
# A site with no title of its own shows its folder's name, so a theme that
# draws the site title needs <folder-name> (default `site`) to be a real one:
# scripts/make-posters.sh vertical 八大山人
#
# Needs Chromium through Playwright (set NODE_PATH to a node_modules that has
# it) and Pillow for python3.
set -euo pipefail

id=${1:?usage: MOSS=/path/to/moss $0 <starter-id> [<folder-name>]}
folder=${2:-site}
: "${MOSS:?set MOSS to a moss binary}"

repo_root=$(git rev-parse --show-toplevel)
site="$repo_root/starters/$id/site"
[[ -d "$site" ]] || { echo "make-posters: no such starter: $id" >&2; exit 1; }

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
cp -R "$site" "$scratch/$folder"
"$MOSS" build "$scratch/$folder" --strict > "$scratch/build.log" 2>&1 || true
built=$(sed -n 's/^Output: //p' "$scratch/build.log")
[[ -f "$built/index.html" ]] || { cat "$scratch/build.log" >&2; echo "make-posters: no built home page at '$built'" >&2; exit 1; }

mkdir -p "$scratch/png" "$repo_root/starters/$id/posters"
node "$repo_root/scripts/make-posters.cjs" "$built" "$scratch/png"

python3 - "$scratch/png" "$repo_root/starters/$id/posters" <<'PY'
import sys
from PIL import Image
src, dst = sys.argv[1:]
for scheme in ("light", "dark"):
    im = Image.open(f"{src}/home-{scheme}.png").convert("RGB")
    assert im.size == (1600, 1000), im.size
    im.save(f"{dst}/home-{scheme}.jpg", "JPEG", quality=85, subsampling=0, optimize=True)
PY
ls -l "$repo_root/starters/$id/posters"
