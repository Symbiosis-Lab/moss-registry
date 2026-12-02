# Bluesky

Posts a copy of each new post on your moss site to your Bluesky account, linked back to the original, and moss writes the copy's address into the post's `syndicated:` list.

Name the channel for a folder of posts in its folder note:

```markdown
---
title: Notes
cascade:
  syndicate: [bluesky]
---
```

Then sign in once, in the moss app: press "Sign in" in the channel's settings, and approve moss on Bluesky's own page in your browser. There is nothing to type into moss. It signs in accounts Bluesky hosts; an account on a server you run yourself cannot sign in yet. moss keeps the session in its secret store on this computer, outside the site folder, and a `moss` command run here afterwards posts with it too. Signing out revokes the sign-in at Bluesky.

A post that fits in 300 characters is posted whole. A post written in parts, with a line holding only `---` between blank lines, is posted as a thread. Anything longer is refused: Bluesky has no long post, and moss sends no opening and link card in its place.

A copy cannot be edited once posted, because Bluesky has no edit; moss says so when a post changes after its copy went out. Each copy has a record key derived from the post's note id and the channel, nothing an author edits, so a send that is interrupted and tried again lands on the same record rather than making a second post.

Your site's domain can be your Bluesky handle. Sign in, publish, then choose your domain as your handle in Bluesky (Settings, Account, Handle, I have my own domain). Every build writes your account ID to `/.well-known/atproto-did`. Signing out removes it, unless you write the ID in `.moss/config.toml`, which also covers an account moss cannot sign in:

```toml
[services.bluesky]
did = "did:plc:…"
```

## Network access

- `https://bsky.social`: atproto OAuth (its server metadata, pushed authorization, the token endpoint, and revoking the sign-in when you sign out), signing in and refreshing the session.
- `https://plc.directory`: the account's DID document, which names its server.
- `*.bsky.network`, where Bluesky hosts accounts: the account's server, its protected-resource metadata, to check that it signs in through bsky.social, then `com.atproto.repo.createRecord`, `getRecord` and `deleteRecord` on your own repository.
- Nothing else. The plugin reads no page and calls no other service.
