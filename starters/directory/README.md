# directory

A directory: one page per entry with a few declared facts, lists by each field with counts, a map by city, bars by affiliation, and a contribution form whose entries land in an unpublished inbox for a person to read. It answers "I keep a list of places (or groups, or projects) and want it browsable, mapped, and open to suggestions without letting anything publish unread." A tracker is the same site with a status vocabulary, typed sources and a corrections page; `site/.moss/STARTER.md` says how to turn one into the other, so there is no second starter.

The picker shows it as **Directory**.

## What fills it, and why

The 43 settlement houses of the *Handbook of Settlements* (Robert A. Woods and Albert J. Kennedy, Russell Sage Foundation; New York: Charities Publication Committee, 1911), public domain in the United States as a 1911 publication. Each house page holds the book's facts in frontmatter (city, year founded, affiliation, activities, status in 1911, head resident) and a short summary of its entry, and ends with a link to the printed page in the Internet Archive scan `handbooksettlem00woodgoog` (scan page n = printed page + 21). Every entry was checked against the page image.

A directory needs real variety to show: houses in 33 cities give the map and the city pages something to show, the book's own affiliations give the bars a fixed vocabulary, and its activity lists give a term with many values. The book's own status notes (active or discontinued in 1911) are kept as the status field.

The home page picture is a 1900s postcard of Hull-House, Chicago (V. O. Hammon Publishing Company), public domain in the United States, from Wikimedia Commons; its printed caption is cropped off and it is cut to 2000 px. The credit is on About.

## What it needs from moss

The fields, terms, places map and counts are in released moss. The bars (`style:bars`) and the contribution inbox (`[forms.<name>] key`, `Inbox/`) arrive with 0.15.35, which is the `min_moss_version`. A request form with no `[services.forms] endpoint` builds clean under `--strict` from that release: the build notes the form is left off the published pages until an endpoint is set or the site is on moss hosting.

## What was left out

43 of the book's several hundred entries are here, from 23 states and the District of Columbia, 7 of them from its list of discontinued settlements: enough for every list and the map to look full, and few enough to replace by hand. City coordinates in `.moss/places.toml` are at city precision only.
