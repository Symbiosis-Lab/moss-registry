# Changelog

## 0.3.2

- Signing in is all it asks: the Account setting is gone, and your profile links come from the signed-in account. One you wrote in `.moss/config.toml` still wins.

## 0.3.1

- Signing out revokes the token on GoToSocial servers too. If you signed out of one on 0.3.0, remove moss from the authorized apps there.

## 0.3.0

- A page too long for one post and its thread is posted as its title, its own description and its link; a description that does not fit whole is left out, and moss never quotes the page in its place.
- Signs in with one button: type your server beside it, then sign in or create an account on the server's own page, in your browser. No access token to fill in. A token pasted under an earlier version no longer works: sign in once.
- Signing out revokes the token on your server.
- Says when the server has refused the sign-in, so moss asks you to sign in again rather than failing at publish.
- Needs moss 0.15.30 or later.

## 0.2.1

### Added

- The manifest lists the hosts the plugin contacts (`network`), so moss can refuse a request to any other host.

## 0.2.0

- Set your account, and every page links to your Mastodon profile with `rel="me"` (add your site's address to your profile to get the verified mark there) and credits you on link previews with `fediverse:creator`. Needs moss 0.15.27.

## 0.1.2

- Tells moss which account it is signed in to, so copies posted from one account are left alone while another is signed in.

## 0.1.1

- The channel button shows the Mastodon logo.

## 0.1.0

- A preview (`"preview": true`): moss offers and installs it only for users who have turned on Preview features in its Settings.
- Posts each new post's copy to Mastodon through moss's syndication contract: short posts whole, posts written in parts as threads of replies, longer posts and articles as their opening with a link to the original.
- Edits a copy in place when its post changes, looks an interrupted send up before posting again, and removes a copy when its post is deleted.
