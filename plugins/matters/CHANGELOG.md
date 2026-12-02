# Changelog

## [1.8.2]

### Changed

- The manifest lists the hosts the plugin contacts, `server.matters.town` and `server.matters.icu`. moss refuses a plugin's request to any host it does not list.

### Fixed

- Retrying a Matters post you deleted there now posts it again, and a post Matters will no longer let you revise is left as it is, instead of failing on the edit.

## [1.8.1]

### Fixed

- The Matters row in settings names the signed-in account by its @handle instead of an internal account id.

## [1.8.0]

### Removed

- Import from Matters: the plugin no longer brings articles, drafts, collections or their pictures into the folder, and the Auto-Import Posts setting is gone. Content goes one way, from the site to Matters. Pages imported before stay in the folder as ordinary pages; nothing is deleted.

## [1.7.3]

### Changed

- Comments left on the Matters copies of the site's pages still come back on every build, for each page whose `syndicated:` list holds its Matters article address.
- Matters no longer declares a teaser form: a page too long for a moment is sent as an article or refused, never as a moment with a link.

### Fixed

- Signing out in moss forgets the folder's Matters token. A sign-out that cannot erase it says so, and the folder stops using it either way.
- Opening a site with Matters copies no longer rebuilds it several times in a row: the comment file is saved only when a copy has new comments.

## [1.7.2]

### Fixed

- The Matters icon keeps its two gradients in moss: it no longer relies on a stylesheet, classes or a gradient transform, which moss strips from an icon.

## [1.7.1]

### Removed

- `delete_copy`: deleting a post now leaves its copies on Matters, so moss no longer asks the plugin to delete or archive one.

### Changed

- `find_copy` answers `absent: true` when Matters has no such copy (a missing or archived article, a deleted copy, a draft never published), so moss posts an interrupted copy again only on that answer.

### Added

- `copy_account` answers the signed-in Matters account. moss keeps it on each copy and leaves a copy posted from another account alone until that account is signed in again.

## [1.7.0]

### Changed

- Long copies publish directly and return the confirmed Article ID and URL. Interrupted publication remains recoverable without an original-site backlink.
- Every image and cover must upload to Matters before publication; a failed picture refuses the copy. Formula images preserve their alt text. Legacy SVG, MathML and TeX carriers explicitly refuse until core supplies typeset images; ordinary inline code remains intact.
- **BREAKING:** Removed `add_canonical_link` and plugin-added original links. Core owns `link_back` and its wording.

### Added

- `update_copy` revises the existing article and explains when the revision limit prevents further changes.
- `delete_copy` deletes moments and archives articles, explaining that Matters retains the archive.

## 1.4.2

### Patch Changes

- [#738](https://github.com/Symbiosis-Lab/moss/pull/738) [`8539776`](https://github.com/Symbiosis-Lab/moss/commit/853977618a92b5d66853be8ca9558012b45183e5) Thanks [@guoliu](https://github.com/guoliu)! - First publish of the github and matters moss plugins to npm under the @symbiosis-lab scope. Sources consolidated into the moss monorepo; published from the changesets workflow. (The five other plugins originally listed here — douban, linkedin, substack, x, xiaohongshu — do not yet exist as packages and were removed so `changeset version` can resolve.)

All notable changes to this plugin are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

_Pending publish — cumulative since `1.1.2` (last released on main); full detail under [1.4.0] and [1.2.0]._

- Changed (`1.6.0`): Matters is now a channel like any other: a post goes to Matters when its folder names it in `syndicate:`, and moss records the copy's address in the post's `syndicated:`. A short post becomes a Matters moment. An article becomes a draft that opens in Matters' editor for you to publish; if you close it unpublished, or publish from the command line, the draft waits on Matters and moss picks up its address once you publish it there. Needs moss 0.15.19 or later.

- Changed: the Matters panel opens at once with a loader and stays open from sign-in until your draft is ready.

- Changed: with several articles to import, the loader returns for each one.

- Changed: the plugin's progress lines now appear in the app log.

- Changed (`1.5.6`): images imported from Matters are written into your articles as standard Markdown, `![](../assets/photo.jpg)`, the path from the article to the file, instead of `![[photo.jpg]]`, which only moss and Obsidian understand. A space or parenthesis in the file name is written as `%20`, `%28` and the like. Articles already imported keep the form they have.

- Changed (`1.5.5`): no behaviour change. Comments in the plugin's source were shortened, and the version moves because the source did.

- Fixed (`1.5.4`): moss no longer shows a line in the progress panel for something that didn't happen. Turning off Auto-Import Posts used to still leave a "Matters auto-import off" line sitting next to an unrelated "Publish failed" line; it's now silent, since a setting you chose isn't something worth reporting on every build. Publishing your site is the same: it no longer shows "No new articles to syndicate" or "Syndicated · 0 posts" when Matters had nothing new to report — a line only appears when there's something to tell you, whether a real publish or something that still needs your attention, like a draft saved for later. Separately, a background build with no usable Matters session now names the real problem — "Matters session expired" or "Matters not connected" — instead of always saying "not connected" even when you'd been logged in before and the session simply expired.

- Changed (`1.5.2`): your Matters login is now kept by moss, in the same place it keeps your signing keys, instead of in a file inside your site folder. That file was part of what gets committed to your repository and uploaded by whatever syncs the folder — Google Drive, iCloud, Dropbox — so anyone with a copy of the folder had a working login. Upgrading moves it for you: you stay signed in, and the old file is emptied only once moss has confirmed it can read the login back. Emptying the file does not cancel the login that was in it: every earlier commit and every file version your sync service kept still holds one that works until it expires, so if that folder has been shared, sign out of Matters in moss and sign back in — that replaces the login, and only the new one is kept outside the folder. If two folders are connected to two different Matters accounts, each keeps its own account, as before.

- Changed (`1.5.1`): no behaviour change. The manifest now spells "you connect a Matters account" as `login: true` inside `contributes.channel`, the name moss uses for it everywhere else; the old `requires_login` spelling still reads the same way, so an installed copy keeps its connection row and its account.

- Fixed (`1.4.13`): syndicating no longer edits articles it has nothing to add to. Recording a published Matters URL rewrote the whole file even when that URL was already listed — re-serializing hand-written frontmatter and triggering a site rebuild for a no-op — and every rewrite also grew one extra blank line between the frontmatter and the first paragraph. An already-recorded article is now left untouched, and a real recording no longer adds the blank line.
- Changed (`1.4.13`): comments saved into the site's social data now name their source (`"source": "matters"` on each comment, schema `1.1.0` per moss's social data standard), so a site merging comments from several services can tell them apart. Existing files load unchanged.

- Changed (`1.4.12`): the plugin now marks itself as a preview in its manifest, so moss offers
  it only to people who have turned on preview features. It is not ready to be offered to
  everyone yet, and a channel that half-works is worse to meet than one that isn't offered at
  all. An already-installed copy is untouched: it stays
  listed, configurable and fully functional, because an install is real state and readiness only
  decides what gets *offered*. Turning preview features on in App Settings brings it back into
  the catalog.

- Changed (`1.4.11`): no behaviour change, recorded because the thing it depends on moved: moss's heading permalink is now an **empty** `<a class="moss-heading-anchor">`, with the `#` drawn in CSS rather than written as text. `stripHeadingAnchors` already removed the whole anchor rather than its text, so it keeps working across the change — a syndicated heading reads "1." either way. The version moves only because the source file did (the release gate cannot tell a comment from a behaviour change, and should not try); an installed site that updates to it gets identical bundle bytes. Before the glyph moved into CSS, Matters' sanitizer kept the anchor's text and the heading syndicated as "1.#", a stray linked `#`; that is the failure this function exists to prevent, and the tests now pin both forms so a future revert cannot silently reintroduce it.

- Changed (`1.4.10`): the plugin now states its display name and the oldest moss it supports, so it reads as "Matters" rather than a lowercase id wherever moss lists it — including the plugin catalog arriving in a future release. Its published copy is now built and released from moss itself; the registry previously kept a second copy of the source, which had already begun to diverge.

- Fixed (`1.4.9`): typeset equations still show up when syndicated to Matters. moss's website now typesets math as an inline image (SVG), but Matters' editor cannot show that image — it silently drops it, so an equation would have vanished from the Matters copy while the sync still reported success. The syndicated copy now falls back to the equation's LaTeX source (e.g. `$E = mc^2$`), the same readable form used before typesetting existed, taken from the accessibility text the typeset image already carries. A Matters reader always sees the formula, never a blank. (A future step may upload the equation to Matters as a picture; the source fallback is the correct behavior until then.)
- Fixed (`1.4.8`): equations now survive syndication to Matters. moss renders math as its LaTeX source, and Matters' sanitizer collapses newlines inside a paragraph — so a multi-line display equation arrived as one run-on line, and a LaTeX `%` comment (which ends at a newline) swallowed everything after it, publishing a valid-looking but **wrong** formula with no author-visible signal. A display equation alone in its paragraph is now hoisted into `<pre><code>`, the only whitespace-preserving container Matters keeps, so `align`/`cases` line structure survives; `%` comments are dropped from every equation, hoisted or not, since a comment is lossless for the formula while a collapsed newline is not.
- Fixed (`1.4.8`): images, audio embeds and display equations alone in a paragraph are wrapped/hoisted again. These transforms matched a bare `<p>`, but the HTML the plugin receives (`article-map.json`) keeps moss's `data-source-line` attribute on every top-level paragraph — the attribute is stripped only from the shipped page files. So the hoists matched nothing in practice and the affected content degraded to Matters' fallback handling.

- Fixed (`1.4.7`): a locally renamed collection folder is no longer re-created on every sync. Collections now have identity like articles: (1) a collection whose id is in `config.knownCollectionIds` is never re-created — a local rename/move/delete is authoritative, matching the "download new content only" model; (2) collection files carry their Matters collection URL (`https://<domain>/@user/collections/<id>`) in `syndicated:` as an identity marker (stamped on creation and backfilled byte-preservingly into the resolved home file of collections synced before the marker existed), so syncs recognize them under any local name even without config state; (3) new member articles are placed into the collection's *resolved* local location — marker location first (layout-aware: self-named/index folder homes map to their folder, plain pages to their own URL), else the folder holding the plurality of already-synced member articles that belong to this collection first (a shared resolved dir is kept only by the collection with the most own-member votes; unresolved known collections place new members at the article-folder root, never re-creating a remote-title folder). Homepage pinned-works links go through the same resolution. **BREAKING (types):** `syncToLocalFiles` gained an optional `knownCollectionIds: Set<string>` parameter and its result now includes `syncedCollectionIds: string[]` — persist `nextKnownCollectionIds(stored, syncedCollectionIds)` (union; a failed creation is absent and retried next run, and ids missing from one remote fetch are kept). New exports: `collectionUrl(userName, collectionId)` / `extractCollectionId(url)` in `domain.ts`; `scanLocalContent()` / `majorityParentDir()` / `nextKnownCollectionIds()` in `sync.ts` (`scanLocalArticles()` is now a thin wrapper; collection marker files never enter the social-fetch list or influence article-folder/bound-user detection). `extractShortHash` now returns `null` for `/collections/` URLs instead of a bogus hash when the id contains a hyphen.
- Fixed (`1.4.7`): `parseFrontmatter` now reads serde_yaml-normalized frontmatter — unindented `- item` list entries, single- and double-quoted values in both scalars and list items, with YAML `''` → `'` unescaping — in addition to the plugin's own `  - "item"` emission. moss's uid stamping rewrites every synced file into the normalized form, which made `syndicated:` arrays invisible to the plugin — silently disabling article dedup, folder detection, and comment fetch for stamped files.

- Changed (`1.4.6`): settings panel cleanup. **BREAKING:** removed the `auto_publish` config field/toggle — nothing in the plugin ever read it, so this is dead-config removal with no behavior change. **BREAKING:** removed the `sync_drafts` config field/toggle; draft import is now permanently off (`shouldSyncDrafts()` takes no config and always returns false), matching the default essentially every project already had in practice. Renamed the "Sync On Build" toggle to "Auto-Import Posts" (same `sync_on_build` config key — only the label changed) since it specifically controls automatic import of new Matters.town posts/drafts on each rebuild, not the general sync-status concept shown elsewhere on the same panel. "Add Canonical Link" now correctly shows ON by default for a project that has never touched the setting (previously it always rendered off regardless of the manifest's declared default).
- Fixed (`1.4.6`): a settings toggle you changed could silently stop taking effect once the plugin had written its own `config.json` (e.g. after first login) — `get_plugin_config` treated `config.json` and `config.toml` as alternatives instead of merging them, so `config.toml`'s settings-driven fields (Add Canonical Link, Auto-Import Posts) became invisible the moment `config.json` existed. Both files are now merged, with `config.json` winning on a genuine key conflict.
- Changed (`1.4.5`): a no-network Matters sync failure is now quiet. It surfaces a sync-status row on the Matters settings page (driven by the plugin task lifecycle) instead of a persistent blocking toast, the duplicate Rust "plugin could not run" advisory is suppressed for the self-reporting Matters plugin (capability-gated), and the redundant per-preview custom-domain configuration no longer posts a red "Could not configure …" error on every preview rebuild (throttled, with the backoff cleared on deploy).
- Fixed (`1.4.4`): images whose CDN URL returned a non-retryable HTTP error (403, 404, 410) are now recorded in `failed-media.json` so subsequent builds skip them without a network attempt, eliminating the repeated "Image could not be downloaded" advisory toast on every sync. Permanently unavailable images are listed in the Matters settings page for review. Transient errors (5xx, timeouts) are still retried on the next build and are not memoized.

- Added: standalone, reopenable Matters login. A new `login` capability lets you connect your account from Settings or when previewing an unlogged vault — no import required — via the shell's single-bar login chrome; login auto-opens once on an unlogged preview with a dismiss latch so it doesn't nag, and a locale-aware "Connected to Matters" toast confirms success (the profile language is now persisted on the first login so the toast localizes correctly).
- Fixed: fast logins are no longer missed — the first cookie check starts after 1 s instead of 20 s, there's no artificial login timeout, and the in-flight watchdog no longer fires while a hook is awaiting keys. Login-path milestones (connect / panel / url / domain) are now logged for diagnosability.
- Fixed: login is now detected on the staging web app (`matters.icu`) — its auth-token cookie is named `__dev__access_token`, not production's `__access_token`. The login poll now derives the cookie name from the resolved domain (`accessTokenCookieName()`) instead of hardcoding the production name, so staging logins were previously never detected.
- Changed (`1.4.1`): the login flow is quieter and recoverable — a cancelled or failed Matters login now returns you to the editor (empty-folder onboarding) instead of leaving an empty action panel, the login status label reads calmer, and the in-flight watchdog is preserved across the cancel.
- Fixed (`1.4.1`): a freshly imported vault's homepage title comes from the vault folder name, not the Matters display name.
- Fixed: the import progress bar no longer stalls during media download. Per-article sync and image-download progress now drive the unified progress surface, so the hairline advances smoothly through the heaviest phase. (These previously used a legacy progress channel that moss's panel drops for background imports, so the bar appeared frozen while images downloaded.)
- Changed: the sync receipt now leads with a noun and reads as one fact — e.g. "12 articles already up to date" instead of a bare, truncated "5 unchanged, images: 1 failed, 0 new comments". Image/link/comment outcomes no longer clutter it (zero-count clauses dropped), and a failed image download is surfaced as its own advisory carrying the image's **URL** (the dead CDN reference still in the body) so you can see which image broke, rather than an opaque "1 failed" count.
- Fixed: section headings no longer show a stray `#` on Matters. moss appends a hover-only `<a class="moss-heading-anchor">#</a>` permalink to every heading; Matters' sanitizer kept the `#` text, so headings synced as e.g. "1.#". The anchor (web-only chrome) is now stripped during syndication. Verified against `server.matters.icu`.
- Fixed: comments now download for articles syndicated with a Matters **short-link** URL (`https://matters.town/a/<shortHash>`), not only the canonical `https://matters.town/@user/<slug>-<shortHash>` form. Previously `extractShortHash` required a hyphen in the final path segment, so short-link articles were silently dropped from `scanLocalArticles` and never fetched comments. The two duplicate `extractShortHash` implementations (sync + downloader) are now one shared function in `domain.ts` that understands both forms; an unparseable syndicated URL is now logged instead of dropped silently.
- Fixed: images, covers, and audio now upload to Matters correctly. Assets are uploaded by **bytes** read from the local build output (multipart `singleFileUpload`), not by URL. Matters' server cannot reliably fetch assets by URL from a deployed site (Caddy/moss-seta hosts return `UNABLE_TO_UPLOAD_FROM_URL`), and `embedaudio` rejects url-upload entirely — so previously images often broke and audio never uploaded. On upload failure, image/audio srcs fall back to the absolutized deployed URL so they still display. Verified end-to-end against `server.matters.icu`.
- Fixed: audio embeds now syndicate to Matters at all. moss's `<audio class="moss-embed">` is rewritten into Matters' required `<figure class="audio">` shape (the only shape its sanitizer keeps; previously the entire `<audio>` was stripped to stray fallback text), then the audio bytes are uploaded via `embedaudio`.
- Local-first comments: `uid` contract, env-derived Artalk server URL, tombstone reconcile, morph-proof preview stub.
- Social data written to `.moss/data/social/`; stranded-comment recovery.
- Session-expiry handling: JWT decode, tri-state session, dead-token filter, trigger-aware auth routing, honest receipts.

## [1.4.0] - 2026-06-11

### Added

- Local-first comments integration: `uid` contract, env-derived Artalk server URL,
  tombstone reconcile, morph-proof preview stub.
- Social data written to `.moss/data/social/` alongside build; recovers stranded comments.
- Diagnostic advisories on hook-failure with full refetch on cleared counts.

### Fixed

- Full refetch on cleared platform counts to avoid stale display.

## [1.2.0] - 2026-06-04

### Added

- Session-expiry handling across 7 implementation tasks (T1–T7):
  - Decode JWT `exp` claim locally (T1).
  - Tri-state session check with dead-token filtering and persisted nudge stamp (T2).
  - Typed `MattersAuthError` from response bodies (T3).
  - Pure trigger-aware auth router (T4).
  - Trigger-aware auth routing, gated binding guard, honest receipts (T5).
  - Mid-sync auth failure copy and tri-state syndicate gate (T6).
  - Review fixes: cookie dead-token filter, `queryMode` reset, receipt copy (T6.5).
  - Reconciled plugin version after rebase (T7).
- `MOSS_MATTERS_DOMAIN` env var to switch test/prod domain in-webview.
- `MOSS_MATTERS_TEST_PROFILE` env var bypasses login in test builds.
- moss-injected trigger context; terminated leaked background tasks.

## [1.1.2] - 2026-05-30

### Changed

- Reconcile plugin manifest after QuickJS runtime upgrade in moss v0.7.x.

## [1.1.1] - 2026-05-29

### Fixed

- Rebuild bundled plugin correctly on release build (`cargo build --release`).
- Language-aware article folder (文章 for Chinese content).
- Convert HTML via moss's shared htmd converter.
- Emit filename-only wikilinks for assets.
- Trim tag whitespace; localize legacy non-UUID assets.
- Pre-merge review fixes: G runtime no-op, title wikilink, hairline clip.

### Added

- Generate self-named home article with `home: true` marker.
- Marker-aware home detection exposed to plugin-facing API.

## [0.0.2] - 2026-05-29

> **Note:** This npm publication was experimental. The plugin version lineage returned to
> 1.x after the open-source consolidation; `0.0.2` is documented here for history only
> and was never successfully published to npm.

Initial publication attempt under the `@symbiosis-lab` scope, bundled with the
open-source release pipeline.
