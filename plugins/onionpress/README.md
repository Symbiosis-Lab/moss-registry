# OnionPress

[简体中文](README.zh-hans.md) · [繁體中文](README.zh-hant.md)

Your own Mac puts your site on Tor, where people read it with [Tor Browser](https://www.torproject.org/download/).

## Turn it on

OnionPress is in preview. To see it in moss, press the gear <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>, then **App Settings**, and turn on **Preview features**.

You need a Mac with Apple silicon. You don't need an account.

Press the gear, open **Host** under **Publishing**, press **Add a host…**, then **OnionPress**. moss downloads OnionPress and starts it. When that's done, press **Publish** <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-publish.dark.png"><img src="images/channel-bar-ico-publish.light.png" alt="" width="18" height="18"></picture>. Type an onion name and press **Claim & Publish**, or press **Publish without a name**.

Your site is online while your Mac is awake and OnionPress is running.

## Your address

Your site gets a long address that ends in `.onion`. With a name, you also get a short link that leads to it, such as `onionpress.org/yourname`. To add a name later, press the gear and then **Claim a name**, beside **Onion address**.

Your own domain doesn't work on Tor.

## What doesn't work there

[Subscribing](https://mosspub.com/docs/your-readers/subscribers/), [Forms](https://mosspub.com/docs/your-readers/forms/), [Comments](https://mosspub.com/docs/your-readers/comments/), [visit counts](https://mosspub.com/docs/data-and-privacy/analytics/) and [Members-only pages](https://mosspub.com/docs/your-readers/members/) don't work on a Tor site.

## When you stop using it

Your site stays on Tor as long as OnionPress runs on your Mac. To take it down, quit OnionPress from its icon in the menu bar. Visitors may then see a copy kept by the Internet Archive.

Something else doesn't work? [Tell us](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=OnionPress).

## For developers

The package is `@symbiosis-lab/moss-plugin-onionpress`.

A moss deploy plugin that hands the sealed build generation to a locally-running
[OnionPress](https://github.com/Symbiosis-Lab) receiver, which serves it as a Tor
onion service. Deploy is loopback-only: the plugin probes for the receiver on
`127.0.0.1`, uploads a tar of `.moss/build/current`, and commits it.

The wire protocol between this plugin and the receiver is the loopback publish contract the OnionPress receiver implements.

## How it works

On Publish, the `deploy` hook:

1. **Discovers** the receiver — probes `GET /status` on ports `8080, 18080,
   28080, 38080, 48080` and takes the first port whose JSON carries
   `receiver_version`. No receiver → a "Start OnionPress first" toast.
2. **Packs** the current generation — `tar -cf /tmp/moss-<ts>.tar -C
   .moss/build/current .` (follows the `current` symlink).
3. **Uploads** the tar — `POST /generation?id=moss-<ts>`, as multipart
   (`curl -F tar=@...`) against a receiver advertising `receiver_version >=
   1.2`, or as a raw `application/x-tar` body against an older receiver. A
   rejected upload aborts before commit.
4. **Commits** — `POST /commit` flips the live site and returns the onion URL.
5. **Cleans up** the temporary tar.

moss persists the returned onion URL as the site's `site_url` via the hook's
`DeploymentInfo` (`method: "onionpress"`).

Transport uses the sanctioned `execute_binary` host-fn (`curl` + `tar`) — the
same escape hatch the github plugin uses for git. No new moss host-fn and no
moss release are required.

## Network access

**No external hosts.** Every request this plugin makes goes to your own machine
over loopback:

- `http://127.0.0.1:<port>/wp-json/onionpress/v1` — the OnionPress receiver's
  REST namespace, probed on ports `8080, 18080, 28080, 38080, 48080`
  (multi-user installs offset the port by +10000 per user). Three endpoints are
  used: `GET /status` (discovery and liveness), `POST /generation` (upload the
  build tar), and `POST /commit` (flip the live site).

Requests are issued with `curl` through the `execute_binary` host function —
`curl` for transport and `tar` for packing the generation are the whole reason
this plugin declares `requires: ["execute_binary"]`.

The site's `.onion` address is never fetched from here. The receiver runs its
own Tor-routed reachability check and reports the outcome in `/status`; this
plugin only reads that field.

## Sideloading for a real test

See [SIDELOAD.md](./SIDELOAD.md).

## Stability

This plugin is 0.x. APIs may change between minor versions until 1.0.

## License

MIT — see [LICENSE](../../LICENSE).
