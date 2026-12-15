# Changelog

## 0.1.2

- Built against moss-api 0.24, which sends the app the after-fill reveal: the editor stays out of sight until the article is in, instead of showing blank first.

## 0.1.1

- Publishing to several networks opens their editors one after another. Closing this one leaves the rest for your next Publish, and nothing is made on Douban before its turn. Needs moss 0.15.34.
- The manifest lists the hosts the plugin reaches. Without it, moss refused to read the account's name and an article's pictures.
- An editor nothing was put into is reported as a failure, not as a saved draft.

## 0.1.0

- Sign in to Douban on Douban's own sign-in page in moss's panel. moss remembers the sign-in and shows the account's name.
- A short post opens Douban's share form with the page, its title and the text filled in, for you to post as a 广播. A long post is shown with one button, Copy and open Douban, which opens the note (日记) editor for you to paste and publish. Needs moss 0.15.29 or later.
