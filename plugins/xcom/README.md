# X

Posts a copy of each new post on your moss site to your X account, linked back to the original, and moss writes the copy's address into the post's `syndicated:` list.

Name the channel for a folder of posts in its folder note:

```markdown
---
title: Notes
cascade:
  syndicate: [xcom]
---
```

Sign in once: in the moss app, open the channel's settings and press the connect button. X's own sign-in page opens in moss's panel; sign in as you would on x.com, and the panel closes by itself. The settings then show which account is signed in, and moss stays signed in until you sign out of X in the panel. If you were already signed in to X there, moss only records the account. After you sign in to another account in the panel, connect again so the settings show it. Closing the panel before signing in leaves things as they were.

When moss posts a copy, X's composer opens in the panel with the post filled in: press Post, then close the panel. For a thread, the composer holds the first post and moss shows the rest to add as replies. Then put the post's address in the page's `syndicated:` list, and moss keeps track of that copy from then on.

A long page is put into X's article editor: moss shows the article with a button that copies it and opens the editor in the panel: type the title, paste, check the pictures, publish. moss asks X for the article by its draft's id: a published one is recorded with its post's address. When the page changes and X says the article is still a draft, moss fills the same draft again; if X will not open it, or doesn't say, moss reports it, writes nothing and does not start a new one. Where your account has no Articles (X answers the editor with its missing page), the page goes to the composer as its title, the `description` from its front matter, and its link. The description is left out when there is none or when it does not fit whole; moss never quotes the page in its place.

A post that fits in 280 characters goes out whole, counted as X counts: every link as 23, and Chinese, Japanese, Korean and emoji characters as two. A post written in parts, with a line holding only `---` between blank lines, goes out as a thread. Anything longer goes as an article, or as a link post where the account has no Articles.

A copy cannot be edited once posted: X allows edits only in the first 30 minutes and makes each edit a new post, so moss says so when a post changes after its copy went out. Once you connect a different X account from the one a copy went out from, moss leaves that copy alone. If X ends the session, X's sign-in page shows in the panel the next time a copy is handed off.

## Network access

- `https://x.com`, in moss's panel: X's sign-in page, composer and article editor.
- `https://api.x.com/1.1/account/settings.json`, once per sign-in, sent with the panel's X session, to read the account's name for the settings. It is the call x.com makes for its own settings page, with the bearer token x.com's web app uses. Which account is signed in is otherwise read from the panel's own cookies and the account recorded at sign-in, with nothing sent to X.
- `https://api.x.com/graphql` and `https://upload.x.com/i/media/upload.json`, for an article, sent with the panel's X session: the calls x.com's own article editor makes to upload each picture and to create, title and fill the draft before the panel opens it.
- Your site's own address: an article's pictures, fetched to paste them into the editor as files.
- Nothing else. The plugin reads no other page and calls no other service.
