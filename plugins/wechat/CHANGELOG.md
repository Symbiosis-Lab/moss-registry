# Changelog

## 0.1.5

- Built against moss-api 0.24, which sends the app the after-fill reveal: the editor stays out of sight until the article is in, instead of showing blank first.

## 0.1.4

- A heading no longer ends in its own address, and a footnote's number stays a number.

## 0.1.3

- An editor nothing was put into is reported as a failure, not as a saved draft.
- The log says whether the filled editor was at the address moss expects, and nothing else of it. Needs moss 0.15.34.

## 0.1.2

- Publishing to several networks opens their editors one after another. Closing this one leaves the rest for your next Publish, and nothing is made on WeChat before its turn. Needs moss 0.15.33.

## 0.1.1

- The page's description goes into the editor's own summary field (摘要). One longer than the field's 120 characters is left out.
- Signing in works, and an article's pictures can be read from your site. Before, moss refused both, since the plugin did not list the addresses it reaches.

## 0.1.0

- Sign in to your WeChat Official Account by scanning the console's own QR code in moss's panel. moss remembers the sign-in and shows the account's name.
- An article goes into a new article in the console's editor, title, text and pictures in place, for you to check and publish. A link that leaves WeChat is written as its text and address. Needs moss 0.15.29 or later.
