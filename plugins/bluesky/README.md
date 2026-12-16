# Bluesky

[简体中文](README.zh-hans.md) · [繁體中文](README.zh-hant.md)

moss copies the posts you choose to your Bluesky account, each with a link back to your site.

## Turn it on

Bluesky is in preview. To see it in moss, press the gear <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>, then **App Settings**, and turn on **Preview features**.

Press <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-add.dark.png"><img src="images/channel-bar-ico-add.light.png" alt="+" width="18" height="18"></picture> at the foot of the [channel bar](https://mosspub.com/docs/your-folder/how-moss-works/#the-channel-bar), then **Bluesky**. Press the **Channels** tab, then **Sign in**. Bluesky's page opens in your browser: sign in and approve moss there. **Account ID** can stay empty.

Then, for each post you want there: open it, press Bluesky's icon <img src="images/bluesky.svg" alt="" width="18" height="18"> in the channel bar, and press **Publish** <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-publish.dark.png"><img src="images/channel-bar-ico-publish.light.png" alt="" width="18" height="18"></picture>. Once your site is online, moss sends the post by itself.

## What a post looks like

- **Up to 300 characters with title and link:** the whole post.
- **Longer:** it isn't sent, unless you write it as a thread.

To send a long post as a thread, put `---` on a line of its own between the parts, with an empty line above and below. Each part can have up to 300 characters.

Of a members-only page, only the part everyone can read is sent.

## When you change or delete a page

Change the page, and the copy stays as it was: moss can't edit posts on Bluesky.

Delete the page, and the copy stays until you delete it on Bluesky.

## Use your domain as your handle

In Bluesky, go to Settings, Account, Handle, I have my own domain, and copy your account ID, which starts with `did:plc:`. In moss, press the gear, then **Channels**, paste it into **Account ID**, and press **Publish**. Then choose your domain as your handle in Bluesky.

## What it can't do

- Pictures aren't sent.
- An account on a server of your own can't sign in.
- Replies on Bluesky don't come back to your site.

Something else doesn't work? [Tell us](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=Bluesky).

## For developers

Posts a copy of each new post on your moss site to your Bluesky account, linked back to the original, and moss writes the copy's address into the post's `syndicated:` list.

Name the channel for a folder of posts in its folder note:

```markdown
---
title: Notes
cascade:
  syndicate: [bluesky]
---
```

Then sign in once, in the moss app: press "Sign in to Bluesky" in the channel's settings, and approve moss on Bluesky's own page in your browser. There is nothing to type into moss. An account on a server you run yourself signs in through that server: type its address under Sign-in server first. moss keeps the session in its secret store on this computer, outside the site folder, and a `moss` command run here afterwards posts with it too. Signing out revokes the sign-in at Bluesky.

A post that fits in 300 characters is posted whole. A post written in parts, with a line holding only `---` between blank lines, is posted as a thread. Anything longer is refused: Bluesky has no long post, and moss sends no opening and link card in its place.

A copy cannot be edited once posted, because Bluesky has no edit; moss says so when a post changes after its copy went out. Each copy has a record key derived from the post's note id and the channel, nothing an author edits, so a send that is interrupted and tried again lands on the same record rather than making a second post.

Your site's domain can be your Bluesky handle. Copy your account ID from Bluesky (Settings, Account, Handle, I have my own domain) into the site's settings, publish, then choose your domain as your handle there. Every build writes the ID to `/.well-known/atproto-did`:

```toml
[services.bluesky]
did = "did:plc:…"
```

## Network access

- `https://bsky.social`: atproto OAuth (its server metadata, pushed authorization, the token endpoint, and revoking the sign-in when you sign out), signing in and refreshing the session.
- `https://plc.directory`: the account's DID document, which names its server.
- `*.bsky.network`, where Bluesky hosts accounts: the account's server, its protected-resource metadata, to check that it signs in through the server you signed in at, then `com.atproto.repo.createRecord`, `getRecord` and `deleteRecord` on your own repository.
- Your own server, at the address in the `issuer` setting, if you fill it in: the same sign-in, session and repository calls, in place of `bsky.social` and `*.bsky.network`.
- Nothing else. The plugin reads no page and calls no other service.
