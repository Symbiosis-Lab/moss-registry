# Changelog

## 0.2.1

- Signing in finishes: 0.2.0 stopped after you chose your server, with an error about a setting moss would not keep.

## 0.2.0

- A page too long for one post and its thread is posted as its title, its own description and its link; a description that does not fit whole is left out, and moss never quotes the page in its place. Needs moss 0.15.29 or later.
- Signs in with one button: choose your server, or find one to join, then sign in or create an account on the server's own page, in your browser. No address or access token to fill in. A token pasted under an earlier version no longer works: sign in once. Needs moss 0.15.29 or later.
- Says when the server has refused the sign-in, so moss asks you to sign in again rather than failing at publish.

## 0.1.2

- Tells moss which account it is signed in to, so copies posted from one account are left alone while another is signed in.

## 0.1.1

- The channel button shows the Mastodon logo.

## 0.1.0

- A preview (`"preview": true`): moss offers and installs it only for users who have turned on Preview features in its Settings.
- Posts each new post's copy to Mastodon through moss's syndication contract: short posts whole, posts written in parts as threads of replies, longer posts and articles as their opening with a link to the original.
- Edits a copy in place when its post changes, looks an interrupted send up before posting again, and removes a copy when its post is deleted.
