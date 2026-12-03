# WeChat Official Account

Puts each article on your moss site into your WeChat Official Account's own editor at mp.weixin.qq.com, inside moss, for you to check and publish.

Sign in from the channel's settings: the account's console opens in moss's panel, and you scan its QR code with WeChat. moss remembers the sign-in and shows which account it is. Name the channel for a folder of articles in its folder note:

```markdown
---
title: Writing
cascade:
  syndicate: [wechat]
---
```

After the site is published, moss opens a new article in the console's editor with the title, the summary, the text and the pictures in place. The summary is the page's `description`, when it has one of at most 120 characters. Add a cover, then save or publish it there. Once it is published, list its address in the article so moss knows the copy is out:

```markdown
syndicated:
  - https://mp.weixin.qq.com/s/…
```

WeChat does not save an article that links outside WeChat, so each such link is written as its text followed by the address. To link back to the original, paste the page's address into the editor's 原文链接 field.

Where moss cannot fill the editor, it shows the article with one button, Copy and open WeChat, and you paste it.

The plugin only fills the editor. It never saves or publishes for you, and it does not use the Official Account API, which works only from a server on the account's IP whitelist.

## Network access

- `mp.weixin.qq.com`: the account's console in moss's panel (sign-in and the editor), and one read of its home page for the account's name and the console's session token.

Each picture in an article is fetched from your own site, to give it to the editor as a file.

## Development

```sh
npm ci
npm test
npm run build
```
