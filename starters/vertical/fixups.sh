#!/usr/bin/env bash
# starters/vertical/fixups.sh
#
# One-off textual corrections a mechanical cut cannot infer, because they are
# editorial calls rather than integrity checks (integrity checks -- a dangling
# `location:` or `sort:` reference -- are handled generically by
# scripts/prune-places.py and scripts/prune-sort-lists.py). Registry tooling,
# not shipped: cut-starter.sh runs it with the working directory at site/
# after every re-cut. Every edit is idempotent -- a no-op once applied -- so
# re-running the cut is safe. See README.md beside this file.
set -euo pipefail

if [[ -f '八大山人.md' ]]; then
  mv '八大山人.md' index.md
fi

# 2. 文/文.md, 書/書.md, 畫/畫.md: the full site deliberately leaves
#    prev/next off across dozens of children. The starter keeps only a
#    handful per folder, where prev/next between the kept works earns its
#    keep -- turn on the `series: true` opt-in for those folders.
for f in 文/文.md 書/書.md 畫/畫.md; do
  grep -q '^series: true$' "$f" && continue
  awk 'BEGIN{c=0} /^---$/{c++; if(c==2){print "series: true"}} {print}' "$f" > "$f.tmp"
  mv "$f.tmp" "$f"
done

# 4. Pictures that are not in this cut. Only works whose images carry clear
#    reuse terms are kept, so the full site's home page, folder covers and
#    letters name images that are not here. Each step below is a no-op once
#    applied.

# 4a. The home page: a kept image for the share card, and a featured list of
#     kept works (the grid after the 書 畫 文 shelves): the cut keeps six
#     paintings, so the 畫 folder itself is the list, with no class in the page.
#     The comment bullets about the old share-card image go.
perl -pi -e 's/^cover: 孤禽圖_cover\.jpg$/cover: 畫\/荷花禽鳥圖_cover.jpg/' index.md
perl -0pi -e 's/(\[\[文\]\]\n:::\n\n):::grid[^\n]*\n.*?\n:::/$1!\[\[畫\/|style:summary\]\]/s' index.md

# 4b. Folder covers.
perl -pi -e 's/^cover: 安晚冊\.jpg$/cover: 雙鷹圖.jpg/' 畫/畫.md
perl -pi -e 's/^cover: 個山小像_cover\.jpg$/cover: 河上花歌_1.jpg/' 文/文.md

# 4c. Writings kept as text pages: their scans are not in the cut, and the
#     words read complete without them. Drop the opening picture, the caption
#     line under it when there is one, and the cover that pointed at it.
for f in 文/與石濤書.md 文/致方士琯十三札/專使促駕.md 文/致方士琯十三札/只手少甦.md 文/致方士琯十三札/窮變得意處.md; do
  perl -0pi -e 's/(\n---\n\n)!\[[^\]]*\]\([^)]*\)\n(?:\*[^\n]*\*\n)?\n/$1/; s/^cover: [^\n]*\.jpg\n//m' "$f"
done

# 4e. A wikilink to a page this cut does not carry becomes its plain text.
python3 - <<'PY'
import re
from pathlib import Path
stems = {p.stem for p in Path(".").rglob("*.md")} | {p.name for p in Path(".").rglob("*") if p.is_dir()}
link = re.compile(r'(?<!!)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]')
def fix(m):
    target, label = m.group(1), m.group(2)
    if target.rstrip("/").split("/")[-1] in stems or target == "/":
        return m.group(0)
    return label if label else target.rstrip("/").split("/")[-1]
for p in Path(".").rglob("*.md"):
    t = p.read_text(encoding="utf-8")
    n = link.sub(fix, t)
    if n != t:
        p.write_text(n, encoding="utf-8")
PY

# A starter inherits the destination folder name; its home is structural.
perl -0pi -e 's/^title:.*\n//m' index.md
