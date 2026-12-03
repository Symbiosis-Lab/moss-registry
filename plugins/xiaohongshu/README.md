# Red Note

Puts each article on your moss site into a new Red Note (小红书) note on the creator site, inside moss, for you to check and publish.

Sign in from the channel's settings: the creator site's sign-in page opens in moss's panel, with a phone code or the Red Note app's QR code. moss remembers the sign-in. Name the channel for a folder of articles in its folder note:

```markdown
---
title: Writing
cascade:
  syndicate: [xiaohongshu]
---
```

After the site is published, moss opens Red Note's 长文 (long-form) editor with the whole article in it, its pictures in place, and a title of up to 64 characters. Where your account has no 写长文 tab, moss opens a picture note instead, with the article's pictures uploaded and its title and text in place: a picture note keeps a title to 20 characters and its text to 1000, so a longer one is cut with "…", and holds at most 18 pictures. Choose who can see it, then publish it there. Once it is published, list its address in the article so moss knows the copy is out:

```markdown
syndicated:
  - https://www.xiaohongshu.com/explore/…
```

A picture note needs at least one picture. For an article without one, where there is no 写长文 tab, and wherever moss cannot fill the page, it shows the note with one button that copies it and opens Red Note, and you paste it.

A picture note's text has no links: Red Note's rules treat an outside address as sending readers away. The plugin only fills the page. It never publishes for you and calls no Red Note endpoint. Red Note's terms restrict third-party software, and accounts have been banned for automated posting, so try it first with a note set to 仅自己可见.

When the page changes and moss sends it again, it reopens the note you already made for you to edit; it does not fill it again or start a second note. Red Note's publish page holds no address for a note, so moss cannot tell whether the note was deleted, and a deleted note is not made again by itself.

## Network access

- `creator.xiaohongshu.com`: the creator site in moss's panel (sign-in and the publish page).
- Your site's own address: an article's pictures, fetched to put them into the editor.
