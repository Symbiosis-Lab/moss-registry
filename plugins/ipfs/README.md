# IPFS

[简体中文](README.zh-hans.md) · [繁體中文](README.zh-hant.md)

moss puts your site on IPFS, a network where anyone can keep a copy of it and pass it on.

## Turn it on

IPFS is in preview. To see it in moss, press the gear <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>, then **App Settings**, and turn on **Preview features**.

You need an account at [Pinata](https://pinata.cloud), which keeps your site online.

Press the gear, open **Host** under **Publishing**, press **Add a host…**, then **IPFS**. Press **Publish** <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-publish.dark.png"><img src="images/channel-bar-ico-publish.light.png" alt="" width="18" height="18"></picture>. moss asks for a key: at Pinata, open **API Keys**, press **New Key**, and copy the JWT. Paste it in moss and press **Save & Deploy**.

## Use your own computer instead

Install [IPFS Desktop](https://docs.ipfs.tech/install/ipfs-desktop/) and open it. In moss, press the gear and type `local` in **IPFS Provider**, under **Host**. Your site is then online only while your computer is on and IPFS is running.

## Your address

After the first publish, moss lists the links to your site. Share the one at **dweb.link**.

Every publish that changes something gives your site a new address. The old address goes on showing the old version.

Your own domain doesn't work with IPFS yet.

## What doesn't work there

- [Subscribing](https://mosspub.com/docs/your-readers/subscribers/), [Forms](https://mosspub.com/docs/your-readers/forms/), [Comments](https://mosspub.com/docs/your-readers/comments/) and [visit counts](https://mosspub.com/docs/data-and-privacy/analytics/).
- [Members-only pages](https://mosspub.com/docs/your-readers/members/): everyone sees only the public part.

## When you stop using it

Your site stays on IPFS. Delete its files at Pinata, one for each time you published. If someone else has kept a copy, it stays online.

Something else doesn't work? [Tell us](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=IPFS).

## For developers

The package is `@symbiosis-lab/moss-plugin-ipfs`.

A moss publishing plugin that pins your built site to IPFS and hands back a shareable
gateway URL. Two backends are supported behind one interface:

- **Pinata** (hosted pinning service) — paste a Pinata JWT once; moss pins your site and
  keeps it available.
- **Local Kubo node** — publish through your own node, no account required. If IPFS
  is installed but not running, moss starts it for you; if it isn't installed, the
  plugin explains in-app and links the installer (it never downloads binaries
  silently). `node_rpc` can point it at an always-on node (NAS, Raspberry Pi, VPS)
  instead. A locally-kept site stays online only while the node runs — the plugin
  says so after every such deploy, and co-pinning to Pinata closes the gap.

Optionally publishes a stable **IPNS** name (so the shared URL doesn't change on every
deploy) and can wire up a custom domain via **DNSLink**. On moss builds with the keystore
API, the IPNS name is **identity-backed**: derived from an ed25519 key moss holds
(`getKey`/`signWithKey`), with the record built and signed by the plugin
(`src/ipns-record.ts`, validated live against Kubo) — so the name is the same across
providers and machines. Older builds fall back to the local node's keystore.

## Configuration

Settings render in moss from the plugin manifest:

| Setting | Default | Meaning |
|---|---|---|
| IPFS Provider (`provider`) | `pinata` | `pinata` (hosted) or `local` (your Kubo daemon). |
| Custom Gateway Host (`gateway`) | _blank_ | Path-style gateway host for View-site links, e.g. `gateway.pinata.cloud`. Blank uses `dweb.link`. |
| Pin Name (`pin_name`) | site name | Label for the pin in your provider (falls back to `moss-site`). |
| Use IPNS (`use_ipns`) | `true` | Publish a stable IPNS name so your URL/DNSLink don't change each deploy. |
| Gateway-Portable Links (`relative_urls`) | `true` | Rewrite absolute HTML links to relative so the site renders on any gateway. |
| Node RPC Endpoint (`node_rpc`) | _blank_ | Kubo RPC for the local provider. Blank = this machine; set for a NAS/Pi/VPS node. |
| Co-Pin (`co_pin`) | `false` | Also pin each deploy to the other backend when available — same CID, one more keeper. |

The Pinata JWT is a secret and is stored per-project in a plugin cookie
(`src/credentials.ts`), never in `config.json`.

## Network access

Endpoints this plugin talks to, and why:

- `https://uploads.pinata.cloud/v3/files` — site upload (Pinata provider; JWT auth).
- `https://api.pinata.cloud/data/testAuthentication` — JWT pre-flight check (Pinata).
- `<node_rpc>/api/v0/*` (default `http://127.0.0.1:5001`, also tried as `localhost:5001`) — local provider: add,
  verification (`ls`), keys, IPNS `name/publish`, and identity-IPNS `routing/put`.
- `http://<cid>.ipfs.localhost:8080` (the local node's gateway) / `https://dweb.link` / `https://ipfs.io` /
  `https://ipfs.filebase.io` — read-only gateway checks (structure verification and the
  informational liveness probe) and the View-site links surfaced to the user.
No other hosts are contacted. The named binary grants (`execute_binary:ipfs`,
`execute_binary:sh`) cover detecting and starting an already-installed Kubo
(`ipfs version` / `ipfs init`, and `sh` only for the detached `ipfs daemon`
spawn) — the plugin never downloads binaries. Site content is uploaded only to the provider(s) the user
configured.

## Architecture

Backends implement the `IpfsProvider` interface (`src/providers/types.ts`) and are
registered in `src/providers/index.ts` — adding a provider (e.g. web3.storage) is one
class plus one switch case. Deploy orchestration lives in `src/main.ts`: one multipart
directory upload (the host's encoder preserves directory paths — verified at the wire),
plus a one-time per-provider structure verification; a proven-broken tree fails the
deploy loudly rather than ever shipping a broken site. All HTTP goes through moss-api's
Rust-side helpers (`src/http.ts`) — never browser `fetch`.

## Development

```sh
npm ci
npm run build   # esbuild IIFE bundle → dist/
npm test        # vitest: unit + integration projects
```

The IPNS record test suite includes a live check that publishes a plugin-built record to
a local Kubo daemon and resolves it; it skips automatically when no daemon is reachable.

## Stability

This plugin is 0.x. Verified live against moss v0.7.21 (full deploy cycles through the
real binary on both providers, wire-level multipart capture, IPNS publish/resolve on a
real Kubo node, public gateway serving of Pinata-pinned deploys). See
[CHANGELOG.md](./CHANGELOG.md).

## License

MIT — see [LICENSE](../../LICENSE).
