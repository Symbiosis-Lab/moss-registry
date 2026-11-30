# Mastodon

Posts a copy of each new post on your moss site to your Mastodon account, linked back to the original, and moss writes the copy's address into the post's `syndicated:` list. It works with any server that offers the Mastodon client API, GoToSocial included.

Name the channel for a folder of posts in its folder note:

```markdown
---
title: Notes
cascade:
  syndicate: [mastodon]
---
```

Then sign in once: in the moss app, press "Sign in to Mastodon" in the channel's settings, say which server your account is on (`mastodon.social`, or your whole address, `@you@mastodon.social`), and approve moss on your server's own page, which opens in your browser. moss registers itself on your server for this and keeps the token outside the site folder.

Headless, make an application on your server under Preferences, Development, with the scopes `read:accounts`, `read:statuses` and `write:statuses`, put the server in the plugin's settings and the token in moss's secret store:

```sh
printf '%s' 'the-access-token' | moss plugin secret set mastodon access_token ~/my-site
```

A post that fits in 500 characters is posted whole, with every link counted as 23 characters, as Mastodon counts it. A post written in parts, with a line holding only `---` between blank lines, is posted as a thread of replies. Mastodon has no long post on a person's account, so anything longer is posted as its title, the `description` from its front matter, and its link. The description is left out when there is none or when it does not fit whole; moss never quotes the page in its place.

When a post changes, each status of its copy is edited in place. A thread can change its words but not its number of parts; moss says so if it does. A send that is interrupted is looked up among your recent statuses before anything is posted again: by its text, or a link post by its link to the page. If no single status matches, or a thread is only partly there or goes on past the post's last part, moss asks you rather than risk a second copy.

Set your account in the site's settings, and every page links to your Mastodon profile with `rel="me"` and names you as its author with `fediverse:creator`. Add your site's address to a field on your profile to get the verified mark, and your domain to your profile's author attribution so link previews credit you:

```toml
[services.mastodon]
account = "@name@mastodon.social"
```

## Network access

- Your server, at the address in the `server` setting: to sign in, `POST /api/v1/apps`, its sign-in page `/oauth/authorize` in your browser, and `POST /oauth/token`; to post, `GET`, `POST`, `PUT` and `DELETE` on `/api/v1/statuses`, and, to look a copy up, `/api/v1/accounts/verify_credentials` and your own account's statuses.
- Nothing else. The plugin reads no page and calls no other service.
