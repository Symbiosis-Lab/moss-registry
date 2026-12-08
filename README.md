# moss-registry

> Plugins, themes and starters for [moss](https://mosspub.com) — and the registry that distributes them.

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

This repository holds the source of everything moss can install or begin a site from — plugins, themes and starter sites, first-party and community alike — plus the registry metadata the app reads to offer them. **Pull requests are welcome** — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Plugins and themes

Two kinds of package live here. The difference is not a label — it decides
whether moss ever executes your code, which is why it also decides how you are
reviewed.

- A **plugin** *does* something. It is code moss runs on your machine, in one of two forms: JavaScript in a sandboxed engine with access to host functions (the network, your project's files, and, when declared, native programs), or a native program moss downloads and runs for a derivation (a conversion such as PDF to text) that the manifest declares. A package is one form or the other, never both.
- A **theme** *looks like* something. It is presentation the site build reads —
  CSS and assets. moss never executes it.

The practical rule: **if it needs to run code, it is a plugin; if it only
changes how things look, it is a theme.** A theme that wants logic is really a
plugin, and moss has a presentation hook for exactly that.

### What actually differs

|  | plugin | theme |
|---|---|---|
| lives in | `plugins/<id>/` | `themes/<id>/` |
| moss executes it | yes, sandboxed | never |
| how many are active | many at once, each by the capabilities it declares | exactly one, chosen by a pointer in your config |
| installs to | `.moss/plugins/<id>/` | `.moss/themes/<id>/` |
| review reads | source, dependencies, host capabilities | CSS and assets |
| revoking it | stops it loading on every machine that refreshes | cannot recall a site already published with it |

That last row is an honest asymmetry rather than an oversight. Revocation is a
kill switch for code that runs; a theme's output has already left for someone's
website by the time anyone could revoke it. It is why v1 themes are CSS and
assets with no `script.js` — the thing that makes them un-revokable is also the
thing that makes them safe enough not to need it.

### How the difference is recorded

**The directory decides.** A package under `plugins/` is a plugin and one under
`themes/` is a theme; there is no separate switch to set and nothing to keep in
sync. Your `manifest.json` may restate it as `"type"`, because once the artifact
is a release zip the directory is no longer visible and moss should still be able
to tell what it is holding — but CI rejects a manifest whose `type` disagrees
with where it lives. Two declarations that can differ are worse than one.

That kind travels to moss as the `type` field on the package's index entry, and
**moss ignores entries whose `type` it does not recognise.** That rule is what
makes the schema genuinely theme-ready rather than theme-ready in principle: a
copy of moss shipped today keeps working unchanged on the day the first theme
appears in the index, instead of choking on an entry it was never taught about.

The registry itself is the layer the two kinds share — submit, review, release,
index, install, update, revoke — and none of it cares which kind is moving.

> **Status:** plugins are live; themes are designed but not yet published. There
> is no `themes/` directory here yet, and CI has no theme rules. The `type` field
> exists in the index from day one anyway, for the compatibility reason above.

> Previously this repo was a read-only mirror, generated from the moss monorepo
> and force-pushed on each sync — which is why older docs said PRs could not be
> merged. That is no longer true: this repo is now the source of truth for
> plugin code.

## Syndication channels

[Bluesky](plugins/bluesky/README.md), [Mastodon](plugins/mastodon/README.md), [LinkedIn](plugins/linkedin/README.md) and [Threads](plugins/threads/README.md) post copies of site content through moss’s syndication contract; LinkedIn without an access token opens each copy in its own composer instead. Threads is a preview with manual token renewal; its README records the live API and host redirect checks still needed. [X](plugins/xcom/README.md) signs in through X's own page in moss's panel and hands each copy to X's composer, and [Substack](plugins/substack/README.md) has no posting API, so it hands each article to Substack's own editor. [WeChat Official Account](plugins/wechat/README.md) does the same in the account's console, signed in by its QR code. [Douban](plugins/douban/README.md) hands a short post to Douban's own share form and a long one to its note editor, and [Red Note](plugins/xiaohongshu/README.md) has each article put into its creator site's editor. The [syndication harness](harness/syndication/README.md) checks the four that post by themselves locally. Catalog entries are generated from published release manifests, so a source plugin gets no hand-written index entry.

## Starters

A **starter** is a complete small site a new moss site can begin as: real pages, a real theme and a real map, filled with public-domain or openly licensed words and pictures, so a newcomer sees a finished site before writing anything. There are three today: `essays` (a writer's own site), `organisation` (a society's site) and `vertical` (a vertical Chinese site). Each lives in `starters/<id>/` with a manifest, two posters and the `site/` folder that becomes the user's. Like a theme, a starter is content moss never executes. [`starters/README.md`](starters/README.md) is the contract: what a starter contains, what it guarantees, how it is packed for download and how to add one.

> **Status:** the starters are checked on every pull request, and each version merged to `main` is published as a release (`starter-<id>-v<version>`, with a source zip and a preview zip) and listed in the live index as a `"type": "starter"` entry. Clients skip index entries of a type they do not know.

## How distribution works

A plugin is one of two shapes. A JavaScript plugin is a TypeScript package bundled by esbuild into a single IIFE that moss loads in a sandboxed QuickJS engine. A native plugin is only a manifest plus the source of a program: it has no `entry`, declares `contributes.derivations`, and CI builds the program from `native/` and attaches it to the release. At first use moss downloads that program, checks the sha256 the manifest pins, and runs it. End users do **not** install plugins from npm or build anything.

1. You open a PR adding or updating a plugin directory.
2. CI validates it and builds it from your source: the bundle for a JavaScript plugin, the program for a native one, on a runner of each platform it declares.
3. A maintainer reviews that source and merges.
4. On merge, CI packages `<id>-<version>.zip`, attaches it to a GitHub Release (a native plugin's release also carries its program archives, and the zip's manifest pins their URLs and sha256), and regenerates the registry index.
5. moss reads that index so users can install the plugin from the app, and shows
   an update badge when a newer version is published.

The index is served from a single pinned origin,
[`symbiosis-lab.org/moss-registry/index.json`](https://symbiosis-lab.org/moss-registry/index.json)
— see [`registry/`](registry/) for what it contains and how a package is retired.
The same two documents are also published as the assets of this repository's Latest release, at `https://github.com/Symbiosis-Lab/moss-registry/releases/latest/download/index.json` and `.../revoked.json`, as a second address the app falls back to.

Updates are never applied silently — the user chooses when to update. If a
version turns out to be harmful it can be revoked via
[`registry/revoked.json`](registry/revoked.json), which moss honours on its next
refresh.

The in-app catalog that consumes this index ships in an upcoming moss release.
Until then, a published plugin can be installed by unpacking its release zip into
a project's `.moss/plugins/<id>/`.

## Active plugins

| Plugin | Package | Purpose |
|---|---|---|
| github | `@symbiosis-lab/moss-plugin-github` | Publish moss sites to GitHub Pages |
| matters | `@symbiosis-lab/moss-plugin-matters` | Publish posts to matters.town |

Both are **first-party** — they ship bundled inside moss — and neither is a
special case here. Their source sits in `plugins/` like everyone else's, this
repository's CI builds it, and the release it publishes is the one moss
installs. Bundling only decides what a fresh moss starts with; the registry is
how a bundled plugin gets updated between moss releases.

They are the most installed plugins here and they run with the same host access
any plugin gets, so holding them to a weaker standard than a contributor's would
be exactly backwards. Read them, build them:

```bash
cd plugins/github && npm ci && npm run build
```

Their directories carry a `.generated` marker, because their source of truth is
the moss repository — moss copies them here on each release, with
`@symbiosis-lab/moss-api` pinned to a published version and a lockfile
committed so this repository can build them standalone. CI refuses a pull
request that edits a marked directory; send the change to moss instead.

## Repository layout

```
plugins/<id>/        a published plugin
  src/               TypeScript source — this is what reviewers read
  assets/            manifest.json + icon, copied verbatim into the bundle
  package.json       standalone; pins @symbiosis-lab/moss-api, own lockfile
  dist/              build output — gitignored; CI builds it from src/
  .generated         only on generated dirs — source of truth is moss
                     a native plugin has no src/, package.json or dist/; it has
  native/            the program's source, Cargo.toml and a build-<platform>.sh per
                     platform, and an assets/manifest.json whose artifacts carry no
                     url or sha256 (CI fills them in)
themes/<id>/         a published theme (planned): style.css, assets, manifest,
                     preview.png — no executable entry point
starters/<id>/       a starter site: manifest.json, posters/, site/ (what a user's
                     new site starts as), plus .cut, fixups.sh and README.md
                     for maintainers — see starters/README.md
scripts/             tooling for starters (cut, check, posters, pack, fetch-moss) and
                     pack-native-plugin, which builds and packages a native plugin
registry/
  revoked.json       versions moss must refuse to load (the kill switch)
```

Everything here is published, or is the metadata describing what is published.
Unfinished experiments, retired plugins and internal test harnesses used to live
here too, inherited from the days when this repository was a generated mirror of
moss's `plugins/` directory. They are back in moss now: this repository is
public and its contents are an offer to users, so anything nobody should install
does not belong in it.

`plugins/` holds exactly what the registry publishes, which is what lets CI and
the publisher both select work by the same rule — a directory under `plugins/`
gets validated, released and indexed, and nothing elsewhere in the tree does.

Installed packages land in different places, and neither overwrites work you
authored yourself: a plugin installs to `.moss/plugins/<id>/`, a theme to
`.moss/themes/<id>/`. Your own hand-written `.moss/theme/style.css` is yours
alone — moss never replaces it, and it wins over an installed theme.

`dist/` is never committed. The artifact users install is always built by CI from
the source in the pull request, so what a reviewer reads is what ships.

Each JavaScript plugin is an independent package with its own `package.json` and `package-lock.json` — there is no workspace, so a PR only ever touches its own dependency tree. A native plugin carries its own `Cargo.toml` and lockfile under `native/` in the same way.

## Building a plugin locally

```bash
cd plugins/<id>
npm ci
npm run build      # bundles src/ -> dist/main.bundle.js and copies assets
npm test
npm run dev        # rebuild on change, for live development against moss
```

Development builds against local moss-api source, so it is never blocked by an npm release: `scripts/use-local-moss-api.sh <id>` builds the sibling moss checkout's `packages/moss-api` and installs it into the plugin without saving (pass a directory, or set `MOSS_API_DIR`, for another checkout). `package.json` and the lockfile keep the published version, which a release pins and CI installs with `npm ci`; run `npm ci` to go back to it. Never commit a `file:` dependency.

## Stability

All plugins are 0.x and track the moss plugin API, which may change between
minor versions until 1.0. Each plugin has its own `CHANGELOG.md`; declare the
oldest moss you support with `min_moss_version` in your manifest.

## License

MIT — see [LICENSE](LICENSE). Contributions are accepted under the same license.

The MIT license covers the code and the tooling. What a starter is filled with keeps its own status: public domain, or the open licence its README names.
