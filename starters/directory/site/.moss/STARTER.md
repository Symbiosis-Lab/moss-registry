---
title: "Starter notes"
draft: true
---
# Making this site yours

This site starts as a directory: one page per entry, each with a few facts, browsable by city, affiliation and activity, with a map, counts and a form for people to suggest an entry. It is filled with the 43 settlement houses of the *Handbook of Settlements* (1911), a public-domain book, so you can see a finished directory before you add one of your own entries.

This file lives in `.moss/` on purpose, so it is never built as a page. Delete it whenever you like.

## What to replace

- `Houses/` holds the entries, one Markdown page each. Replace them with yours. A new entry starts from the template `.moss/templates/house.md` and shows up in every list, count and the map without anything else changed. Rename the folder if your entries are not houses, and change the `/houses/` links in `index.md` to match.
- `index.md` is the home page: a picture, a sentence of counts, the map, the bars by affiliation and the grid of entries. Keep `home: true` in its frontmatter. Replace the picture in `assets/` and its credit in `About.md`.
- `About.md` says where the entries come from. Rewrite it for your source.
- `Add a house.md` is the contribution form, and `Thanks.md` is the page a person sees after sending it.

## How it is put together

- Each entry's frontmatter holds its fields: `city`, `founded`, `affiliation`, `activities`, `status_1911`, `status_note` and `head`. `.moss/config.toml` declares them under `[fields.*]`: `type = "choice"` keeps `affiliation` to a fixed list, and `place = "facts"` shows a field in the facts at the head of the page. The `deck` group shows the city and the year under the title.
- `[terms.cities]`, `[terms.affiliations]` and `[terms.activities]` turn those fields into browsable lists: each value gets its own page listing its entries, with a count. A new value makes a new page on the next build.
- `cities` is a place kind: each city is located in `.moss/places.toml`, which draws the map. A city missing from that file is named in the build notes; add its `lat` and `lng`.
- Every entry ends with a source line linking the printed page it came from. Keep one on yours: it is what makes the directory checkable.
- The theme is `.moss/theme/style.css`.

## Entries people send

The form on `Add a house.md` asks for a name, a city and a source. Each entry a person sends arrives in your folder on the next publish as a page in `Inbox/`, which is never published. Read it, and move the page into `Houses/` to publish it. A page you move to `Inbox/Rejected/` stays unpublished, and entries held as spam wait in `Inbox/On hold/`. `[forms.add-a-house] key = ["title", "city"]` in `.moss/config.toml` means a second entry with the same name and city gets no page.

The form needs somewhere to send its entries. On moss hosting it has one built in. On another host, set `[services.forms] endpoint` in `.moss/config.toml` to a receiver's address. Until then, the published site leaves the form out, and the preview shows it with sending simulated.

## Turning it into a tracker

A directory records what exists; a tracker also records what changed and who says so. Starting from this site:

1. Give the status a short fixed list of states, including the ones that undo a state (for example `open`, `closed`, `restored`, `withdrawn`), in `[fields.status_1911]` (rename it `state`, say: moss keeps `status` for itself), and write a page that says what each state means.
2. Make the source on each entry a link field with a type (report, filing, news story) and a flag for whether it is claimed or confirmed, declared under `[fields.*]` so it shows in the facts.
3. Add a corrections page: who to write to, what happens to a correction and when, and a dated list of changes. The contribution form can serve as the way in.
