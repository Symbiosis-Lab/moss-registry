# Substack

Hands each article on your moss site to your Substack publication, linked back to the original. Substack has no way for a program to post, so you publish in Substack's own editor, inside moss.

Sign in from the channel's settings: Substack's own sign-in page opens in moss's panel. moss remembers the sign-in, shows which account it is, and does not ask again; if you are already signed in to Substack in the panel, it only records the account. After you sign in to another account in the panel, sign in again from the settings so they show it. Signing in also records your publication's address, its own domain if it has one. Name the channel for a folder of articles in its folder note:

```markdown
---
title: Writing
cascade:
  syndicate: [substack]
---
```

After the site is published, moss's panel shows the article with one button, Copy and open Substack. Press it: the article is copied with its headings, links and pictures, and your publication's editor opens in the panel. Type the title, paste into the body, check it, and publish with Substack's own choices (web only, or by email as well). Close the panel.

moss then asks Substack for the draft by its id. Once it is published, moss writes the post's address into the page's `syndicated:` list. A scheduled or published post is never written into, nor one Substack doesn't tell of. Where no draft was recorded, moss looks for the post that links back to the page among your publication's latest; with `link_back` off there is no link to find it by, so add the address to `syndicated:` yourself.

The page's `description` is the draft's subtitle and its `cover` the draft's cover. Publishing the page again updates both, except one you changed or emptied on Substack: that stays as you have it.

Check tables, footnotes and pictures after pasting.

## Network access

- `https://substack.com`, in moss's panel: Substack's sign-in page.
- `https://substack.com/api/v1/user/profile/self`, once per sign-in, sent with the panel's Substack session, to read the account's id and handle for the settings and its publication's address. Which account is signed in is otherwise read from the panel's own cookies and the account recorded at sign-in, with nothing sent to Substack.
- Your publication's `example.substack.com` address, sent with the panel's Substack session: `POST /api/v1/drafts`, a draft holding only the article's title, which the editor then opens to be filled; `POST /api/v1/image`, the page's cover; and `PUT /api/v1/drafts/<id>`, the draft's subtitle and cover.
- The same address, with that session: `GET /api/v1/drafts/<id>`, to read whether the draft is still one; and without it `GET /api/v1/posts/by-id/<id>`, for a published post's address.
- The same address, even when the publication has its own domain: `GET /api/v1/posts?limit=20`, its 20 latest public posts, to find the published post.
- Your site's own address: an article's cover and pictures, fetched to give them to Substack.
- Nothing else. The editor opens in moss's panel, and the plugin reads no other page.
