# Changelog

## 0.2.1

- Built against moss-api 0.24, which sends the app the after-fill reveal: the editor stays out of sight until the article is in, instead of showing blank first.

## 0.2.0

- An article goes into Red Note's 长文 (long-form) editor whole, its pictures in place, with a title of up to 64 characters. An account without 写长文 gets the picture note as before, in the same panel.
- moss can read an article's pictures from your site. Before, the manifest didn't ask for it and the pictures did not arrive.
- An editor nothing was put into is reported as a failure, not as a saved draft.

## 0.1.3

- Publishing to several networks opens their editors one after another. Closing this one leaves the rest for your next Publish, and nothing is made on Red Note before its turn. Needs moss 0.15.34.

## 0.1.2

- The icon is the white 小红书 wordmark on a red tile.

## 0.1.1

- Publishing an article again reopens the note you already made, for you to check, instead of starting a second note. moss cannot see whether you deleted that note on Red Note, so it never makes a new one by itself. Needs moss 0.15.30 or later.

## 0.1.0

- Sign in to Red Note on the creator site's own page in moss's panel. moss remembers the sign-in.
- An article becomes a new picture note: its pictures uploaded, the title and the text in place and cut to Red Note's limits, for you to check and publish. An article without a picture gets the copy page. Needs moss 0.15.29 or later.
