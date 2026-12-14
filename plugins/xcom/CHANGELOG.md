# Changelog

## 0.5.14

- Sending again to a draft whose editor keeps the old article through moss's delete writes the article into a new draft, and leaves the old one as it is, instead of failing with the draft left as it was.

## 0.5.13

- Out of preview: moss offers it to everyone, not only to people who turned on Preview features in Settings. Needs moss 0.15.34, which carries the fixes these channels were tested with.

## 0.5.12

- Built against moss-api 0.24, which sends the app the after-fill reveal: the editor stays out of sight until the article is in, instead of showing blank first.

## 0.5.11

- X's panel opens the moment you publish, with moss's loading state, while the draft is made.

## 0.5.10

- The editor opens with the article already in it, not blank first. Needs moss with the after-fill reveal.

## 0.5.9

- When X will not say the account's name, the app's log says why.

## 0.5.8

- Retry reading an already signed-in account's handle when X rotates its session's CSRF cookie. Settings never opens a browser in the background to check the name.
- When a person signs in, recognize the profile tab's absolute or decorated link. Do not keep a name from a session that changed while the name was being read.

## 0.5.7

- Only fill at X’s article editor address. Needs moss 0.15.34 with editor address guards.

## 0.5.6

- moss asks X for an article by its draft's id. One you published is recorded with its post's address and not written into again. Needs moss 0.15.34.
- An editor nothing was put into is reported as a failure, not as a saved draft.
- Sending an article leaves no file of its own in the site folder.

## 0.5.5

- Publishing to several networks opens their editors one after another. Closing this one leaves the rest for your next Publish, and nothing is made on X before its turn. Needs moss 0.15.33.

## 0.5.4

- Where X's settings call gives no name, the name is read from X's page again.

## 0.5.3

- An article with italic, bold, code or links is made as X's own draft again, pictures in place. X had refused it.
- The article's cover goes with it. A picture or cover X did not get is listed with the send.
- Publishing again writes a waiting draft again, pictures and cover included.

## 0.5.2

- Names the signed-in account when it is not the one the folder signed in with.

## 0.5.1

- When X's editor can't open, the send says so and why, instead of "Draft saved in X". A draft already on X still counts as saved.
- Pictures X didn't take are listed with the send, not only in the log.

## 0.5.0

- An X article opens with every picture already in place. moss uploads the pictures and saves the draft with your signed-in X session first, then opens the finished draft. If X refuses, moss fills the editor as before.
- Pictures X does not take (AVIF, SVG) are named before the panel opens.

## 0.4.6

- Closing the panel no longer says "Publish on X complete", which claimed X had published the article. Once X's page has opened it says "Opened in X"; closed before then, it ends as stopped.

## 0.4.5

- The manifest lists the hosts the plugin contacts (`network`), and your site's own address, where an article's pictures are fetched to paste into the editor. moss refuses a request to any other host.

## 0.4.4

- When X's settings will not give the account's name, moss reads the @handle from your X page, so Settings shows it after you sign in. Where it cannot, no name is shown, never a number.
- The Articles setting is gone. A long page goes into X's article editor, and where your account has no Articles it goes as its title, description and link.

## 0.4.3

- Publishing an X article again fills the draft it already made with the new text instead of starting a second draft. If X will not open the draft, moss says so and leaves it as it was. Needs moss 0.15.30 or later.

## 0.4.2

- With Articles on and an account X gives no Articles, X answers its article editor with "this page doesn't exist". moss now sees that page and opens X's composer with the article's title, its description and its link, instead of a copy sheet that led back to the same page.

## 0.4.1

- After you sign in, Settings shows your @handle rather than your account number. If you see a number, sign out and sign in again.

## 0.4.0

- With Articles off, a page too long for a post and its thread is posted as its title, its own description and its link; a description that does not fit whole is left out, and moss never quotes the page in its place. Needs moss 0.15.29 or later.
- An article goes straight into X's article editor, pictures in their places, for you to check and publish. Publishing again makes no second draft. Where the editor cannot be filled (an account without articles, for one), the article is shown to copy as before. Needs moss 0.15.28 or later.
- Sign in to X with X's own sign-in page, opened in moss's panel from the channel's settings. moss remembers the sign-in, shows which account it is, and does not ask again; if you are already signed in to X in the panel, it only records the account.
- The API key and token fields are gone. Every copy goes to X's composer, where you press Post; moss no longer posts through X's paid API, so it no longer looks interrupted sends up among your posts or removes copies itself.
- Copies wait while you are signed out of X in the panel. Once another X account is signed in in the panel, moss leaves alone the copies sent from the first; connect again so the settings show it.
- Needs moss 0.15.26.

## 0.3.0

- Long pages can go to X as Articles. Turn on Articles in the channel's settings (X has them for paid accounts): moss shows the article with a button that copies it and opens X's article editor in the panel; paste, check and publish there, then list the article's address under `syndicated:`. With Articles off, a long page is still sent as its opening with a link.
- A copy listed by its address under `syndicated:` is removed on X itself: moss says so, where it used to report it removed.
- X's composer stays open until you close it, and the next channel's page waits for it.
- Needs moss 0.15.25.

## 0.2.2

### Added

- The manifest lists the hosts the plugin contacts (`network`), so moss can refuse a request to any other host.

## 0.2.1

- With API keys, tells moss which account it is signed in to, so copies posted from one account are left alone while another is signed in. This costs one read from X's API in each publish that has copies for X.

## 0.2.0

- Works without API keys: X's composer opens in moss's panel with the copy filled in, and you press Post. A thread's later parts are shown to add as replies. List the post's address under `syndicated:` to keep track of it. With API keys, moss still posts by itself.

## 0.1.1

- The channel button shows the X logo.

## 0.1.0

- A preview (`"preview": true`): moss offers and installs it only for users who have turned on Preview features in its Settings.
- Posts each new post's copy to X through moss's syndication contract: short posts whole, posts written in parts as threads of replies, longer posts and articles as their opening with a link to the original, which X shows as a card.
- Looks an interrupted send up among the account's latest posts before posting again, and removes a copy when its post is deleted.
