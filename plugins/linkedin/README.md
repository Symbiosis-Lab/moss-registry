# LinkedIn

Posts a copy of each new post on your moss site to your LinkedIn profile, linked back to the original, and moss writes the copy's address into the post's `syndicated:` list.

Name the channel for a folder of posts in its folder note:

```markdown
---
title: Notes
cascade:
  syndicate: [linkedin]
---
```

Sign in from the channel's settings: LinkedIn's own sign-in page opens in moss's panel. moss remembers the sign-in, shows which profile it is, and does not ask again; if you are already signed in to LinkedIn in the panel, it only records the profile. After you sign in to another profile in the panel, sign in again from the settings so they show it.

When moss sends a copy, LinkedIn's composer opens in the panel with the post filled in: press Post, close the panel, then put the post's address in the page's `syndicated:` list. moss also shows the text, to paste if the composer opens empty.

For moss to post by itself instead, it needs an access token, which the settings do not ask for. In LinkedIn's developer portal, make an app and add the products Share on LinkedIn and Sign In with LinkedIn using OpenID Connect. Then make an access token with the token generator, with the scopes `openid`, `profile` and `w_member_social`, and put it in moss's secret store, which is outside the site folder:

```sh
printf '%s' 'the-access-token' | moss plugin secret set linkedin access_token ~/my-site
```

The token lasts 60 days, and LinkedIn offers no way to renew it outside its approved partners. When it has expired, moss reports the copy as refused for its credential, and you make a new one the same way.

LinkedIn posts carry no threads, and its API publishes no articles of its own, only posts. A post that fits in 3,000 characters is posted whole; a post written in parts is posted whole as one when it fits. Anything longer goes to LinkedIn as an article, which only its own editor can make: moss opens LinkedIn's article editor in the panel and fills it. Check it and publish. moss reads from LinkedIn's own editor whether the article is a draft, scheduled or published: a published one is recorded with its address and never written into again, and one moss can't tell of is left as it is. Where moss didn't see it, put the article's address in the page's `syndicated:` list. Sent where moss has no panel (`moss deploy`), a long page is not posted, token or not. A link post already made as a page's title, description and link is still updated as one. The limit is checked on the text as written: LinkedIn reads `| { } @ [ ] ( ) < > # \ * _ ~` as markup, so moss posting with a token sends each escaped with a backslash, and a post within a few characters of the limit that uses many of them can be refused for its length.

When a post changes, a copy moss posted has its text edited in place, and the card cannot change; a copy you posted in the composer is edited on LinkedIn. LinkedIn lets an app look up a member's posts only with a permission it grants to approved partners, so a send that is interrupted cannot be checked: moss leaves it for you to confirm, by adding the copy's address to the post's `syndicated:` if it went out, or by running `moss deploy --retry-copies=linkedin` if it did not.

## Network access

- `https://www.linkedin.com`, in moss's panel: LinkedIn's sign-in page, its composer and its article editor.
- `https://www.linkedin.com/voyager/api/me`, once per sign-in, sent with the panel's LinkedIn session, to read your member id and profile name for the settings. It is the call linkedin.com's own pages make. LinkedIn restricts accounts it takes for automated, so this request is never repeated or retried; otherwise moss reads only whether the panel holds a session, and uses the profile recorded at sign-in, with nothing sent to LinkedIn.
- `https://api.linkedin.com`, with an access token: `GET /v2/userinfo` for your member id, and `POST` and `DELETE` on `/rest/posts` for your own posts.
- Your site's own address: an article's cover and pictures, fetched to put them into the editor as files.
- Nothing else. The plugin reads no other page and calls no other service.
