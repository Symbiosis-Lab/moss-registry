# Douban

Hands each post on your moss site to Douban's own pages, inside moss, for you to post: a short post to Douban's share form as a 广播, a long one to the note (日记) editor.

Sign in from the channel's settings: Douban's sign-in page opens in moss's panel. moss remembers the sign-in and shows which account it is. Name the channel for a folder of posts in its folder note:

```markdown
---
title: Writing
cascade:
  syndicate: [douban]
---
```

After the site is published, a short post opens Douban's share form with the page's address, its title and the text filled in; press 推荐 there. A post longer than 140 characters is shown with one button, Copy and open Douban, which copies the article and opens the note editor for you to paste and publish. Once the copy is out, list its address in the post so moss knows:

```markdown
syndicated:
  - https://www.douban.com/note/…
```

The plugin is a preview because no source gives the length limit of a 广播: 140 characters is a placeholder, kept until a signed-in try measures the real one. You see the filled-in form before anything is posted.

The plugin only opens Douban's pages. It never posts for you and calls none of Douban's own endpoints: Douban's terms ask that the service be used through its own pages, and its API takes no new keys.

## Network access

- `douban.com`: Douban's sign-in page, share form and note editor in moss's panel, and one read of `www.douban.com/mine/` for the account's name.
- Your site's own address: an article's pictures, fetched to put them into the editor.

## Development

```sh
npm ci
npm test
npm run build
```
