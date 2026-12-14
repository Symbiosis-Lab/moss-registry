# Matters

[简体中文](README.zh-hans.md) · [繁體中文](README.zh-hant.md)

moss copies the posts you choose to your Matters account, each with a link back to your site.

## Turn it on

Matters is in preview. To see it in moss, press the gear <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>, then **App Settings**, and turn on **Preview features**.

Press <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-add.dark.png"><img src="images/channel-bar-ico-add.light.png" alt="+" width="18" height="18"></picture> at the foot of the [channel bar](https://mosspub.com/docs/your-folder/how-moss-works/#the-channel-bar), then **Matters**. Press the **Channels** tab, then **Sign in**. Matters' own page opens in moss: sign in there.

Then, for each post you want there: open it, press Matters' icon <img src="images/matters.svg" alt="" width="18" height="18"> in the channel bar, and press **Publish** <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-publish.dark.png"><img src="images/channel-bar-ico-publish.light.png" alt="" width="18" height="18"></picture>.

## What a post looks like

A post of up to 240 characters, its title and link included, becomes a moment. Only its text is sent.

A longer one becomes an article, with its pictures, sound, cover and tags. The description you write in [Page properties](https://mosspub.com/docs/write/page-properties/) is its summary, and its last line links to your site.

Both are published at once, not saved as drafts. Of a members-only page, only the part everyone can read is sent.

## When you change or delete a page

Change the page and press **Publish**, and the article changes too. Matters limits how often an article can be revised; after that, it stays as it is. A moment can't be changed.

Delete the page, and the copy stays until you delete it on Matters.

## Comments from Matters

If [Comments](https://mosspub.com/docs/your-readers/comments/) are on, what people write under the article on Matters also shows under the post on your site, after a later **Publish**. Comments under a moment don't come back.

Something else doesn't work? [Tell us](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=Matters).

## For developers

The package is `@symbiosis-lab/moss-plugin-matters`.

## Network access

- **`server.matters.town`** — the GraphQL API: publishing posts, uploading their pictures, and reading the comments on the copies it published.
- **`server.matters.icu`** — the same API on the staging environment, used only when a project is pointed at `matters.icu` for testing.

You sign in on `matters.town` in a moss window; the plugin itself contacts only the hosts above, which its manifest declares.

External image URLs in outgoing posts are also submitted to Matters for asset upload. The plugin sends only the posts whose `syndicate:` names Matters, a short post as a moment and an article published directly after every picture has uploaded; it does not send analytics.

## Stability

This plugin is a preview. See [CHANGELOG.md](./CHANGELOG.md).

## License

MIT.
