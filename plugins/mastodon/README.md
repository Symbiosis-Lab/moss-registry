# Mastodon

[简体中文](README.zh-hans.md) · [繁體中文](README.zh-hant.md)

moss copies the posts you choose to your Mastodon account, each with a link back to your site.

## Turn it on

Mastodon is in preview. To see it in moss, press the gear <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>, then **App Settings**, and turn on **Preview features**.

Press <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-add.dark.png"><img src="images/channel-bar-ico-add.light.png" alt="+" width="18" height="18"></picture> at the foot of the [channel bar](https://mosspub.com/docs/your-folder/how-moss-works/#the-channel-bar), then **Mastodon**. Press the **Channels** tab, then **Sign in**. Type your server and press **Sign in** again. Your server's page opens in your browser: approve moss there. **Account** can stay empty.

Then, for each post you want there: open it, press Mastodon's icon <img src="images/mastodon.svg" alt="" width="18" height="18"> in the channel bar, and press **Publish** <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-publish.dark.png"><img src="images/channel-bar-ico-publish.light.png" alt="" width="18" height="18"></picture>.

## What a post looks like

- **Up to 500 characters with title and link:** the whole post.
- **Longer:** the title, the description and the link.

You write the description in [Page properties](https://mosspub.com/docs/write/page-properties/). Of a members-only page, only the part everyone can read is sent.

To send a long post as a thread, put `---` on a line of its own between the parts, with an empty line above and below. Each part can have up to 500 characters.

## When you change or delete a page

Change the page and press **Publish**, and the copy changes too. It stays as it was if a short post has grown past 500 characters, or a thread has more or fewer parts than before.

Delete the page, and the copy stays until you delete it on Mastodon.

## What it can't do

- Pictures aren't sent.
- A copy is always public.
- Replies on Mastodon don't come back to your site.

Something else doesn't work? [Tell us](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=Mastodon).

## For developers

Posts a copy of each new post on your moss site to your Mastodon account, linked back to the original, and moss writes the copy's address into the post's `syndicated:` list. It works with any server that offers the Mastodon client API, GoToSocial included.

Name the channel for a folder of posts in its folder note:

```markdown
---
title: Notes
cascade:
  syndicate: [mastodon]
---
```

Then sign in once: in the moss app, press "Sign in" in the channel's settings, type the server your account is on (`mastodon.social`, or your whole address, `@you@mastodon.social`), press it again, and approve moss on your server's own page, which opens in your browser. moss registers itself on your server for this and keeps the token outside the site folder. Signing out revokes the token on your server.

A post that fits in 500 characters is posted whole, with every link counted as 23 characters, as Mastodon counts it. A post written in parts, with a line holding only `---` between blank lines, is posted as a thread of replies. Mastodon has no long post on a person's account, so anything longer is posted as its title, the `description` from its front matter, and its link. The description is left out when there is none or when it does not fit whole; moss never quotes the page in its place.

When a post changes, each status of its copy is edited in place. A thread can change its words but not its number of parts; moss says so if it does. A send that is interrupted is looked up among your recent statuses before anything is posted again: by its text, or a link post by its link to the page. If no single status matches, or a thread is only partly there or goes on past the post's last part, moss asks you rather than risk a second copy.

Sign in, and every page links to your Mastodon profile with `rel="me"` and names you as its author with `fediverse:creator`. Add your site's address to a field on your profile to get the verified mark, and your domain to your profile's author attribution so link previews credit you. Signing out removes both, unless you write the account in `.moss/config.toml`:

```toml
[services.mastodon]
account = "@name@mastodon.social"
```

## Network access

- Your server, at the address in the `server` setting: to sign in, `GET /api/v1/instance` to check it is a Mastodon server, `POST /api/v1/apps`, its sign-in page `/oauth/authorize` in your browser, and `POST /oauth/token`; to sign out, `POST /oauth/revoke`; to post, `GET`, `POST`, `PUT` and `DELETE` on `/api/v1/statuses`, and, to look a copy up, `/api/v1/accounts/verify_credentials` and your own account's statuses.
- Nothing else. The plugin reads no page and calls no other service.
