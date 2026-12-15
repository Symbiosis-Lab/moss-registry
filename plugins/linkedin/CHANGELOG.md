# Changelog

## 0.4.18

- moss sees you press Publish in the editor panel and goes on to the next channel: the publish request itself, with the draft in it and a 200 answer, says it went out. LinkedIn's reply carries nothing to read, so the article is recorded at its editor's address.
- Sending again to a draft whose editor keeps the old article through moss's delete writes the article into a new draft, and leaves the old one as it is, instead of failing with the draft left as it was.

## 0.4.17

- Out of preview: moss offers it to everyone, not only to people who turned on Preview features in Settings. Needs moss 0.15.34, which carries the fixes these channels were tested with.

## 0.4.16

- A picture LinkedIn took into the article is counted as placed as soon as it shows in the editor, instead of after a 20 second wait that ended with it called missing.

## 0.4.15

- A draft LinkedIn no longer has is forgotten, with what the plugin noted of it, when moss finds it gone; moss then makes a fresh draft in the same send, with no Try again.

## 0.4.14

- Publishing an update to an article whose LinkedIn draft was deleted no longer ends having done nothing: moss says the draft is gone, and Try again fills a fresh one. A fill that fails on the way, or a panel closed early, still leaves the draft as it was.

## 0.4.13

- Built against moss-api 0.24, which sends the app the after-fill reveal: the editor stays out of sight until the article is in, instead of showing blank first.

## 0.4.12

- Signing in again keeps the member already recorded and sends nothing to LinkedIn, so LinkedIn no longer ends the session moss had just opened.
- When LinkedIn's editor shows no sign-in but moss still holds a session, LinkedIn's sign-in page opens instead of the paste page.

## 0.4.11

- The article's pictures are uploaded through LinkedIn's own image button, so they stay in the draft. A pasted picture only showed a preview that LinkedIn never saved. Needs moss with the editor picture control; an older moss pastes them as before.

## 0.4.10

- Sign in finishes on its own when LinkedIn kept you signed in but moss's copy of the session had lapsed.
- A page LinkedIn sends back in a picture's place is no longer taken as the picture.

## 0.4.9

- The editor opens with the article already in it, not blank first. Needs moss with the after-fill reveal.

## 0.4.8

- Only fill at LinkedIn’s article editor address. Needs moss 0.15.34 with editor address guards.

- When a draft still shows an earlier cover and your page now has another one, the cover is listed as not placed. Before, it counted as placed.

## 0.4.7

- moss reads from LinkedIn's own editor whether an article is still a draft. One you published or scheduled there is recorded and not written into again. Needs moss 0.15.34.
- An editor nothing was put into is reported as a failure, not as a saved draft.
- Sending an article leaves no file of its own in the site folder.

## 0.4.6

- Publishing to several networks opens their editors one after another. Closing this one leaves the rest for your next Publish, and nothing is made on LinkedIn before its turn. Needs moss 0.15.33.

## 0.4.5

- moss gives LinkedIn each picture in an article as a file. Before, they went in as links to your site, and the pictures did not arrive. Needs moss 0.15.33; on an older one the pictures are named as not placed.

## 0.4.4

- An article's cover can be read from your site. Before, moss refused the read, and the cover step ran with nothing to give LinkedIn.
- A cover that can't be read is listed as not placed, and LinkedIn's upload control is left alone.
- Signing in shows your LinkedIn name. Before, moss refused the call that reads it, and the sign-in failed.
- The icon's letters are white on a dark background too.

## 0.4.3

- The article goes in as soon as LinkedIn has made its draft, not always 15 seconds later.

## 0.4.2

- Publishing an article again fills its LinkedIn draft with the page as it is now. Before, it was refused for want of an access token.
- A long page always goes to LinkedIn as an article, in its own editor, filled. The Articles setting is gone. Sent where moss has no panel (`moss deploy`), a long page is not posted, token or not.
- A picture still at your site's address once the article is in LinkedIn is named as not placed.

## 0.4.1

- Signing in again after quitting moss opens LinkedIn and finishes on its own, without typing your password, when LinkedIn still remembers you. It used to stop with "LinkedIn's session has no JSESSIONID".

## 0.4.0

- Pictures arrive in a LinkedIn article. They go in as part of the article, which LinkedIn copies from your site, so there are no more 15-second waits per picture.
- The page's cover goes in as the article's cover. Needs the moss version that adds the cover step; with an older one the cover is listed as not placed.
- When the editor can't open, the send says so and why, instead of "Draft saved in LinkedIn".

## 0.3.2

- Closing the panel no longer says "Publish on LinkedIn complete", which claimed LinkedIn had published the article. Once LinkedIn's page has opened it says "Opened in LinkedIn"; closed before then, it ends as stopped.

## 0.3.1

- moss finds LinkedIn's article editor by its "Title" and "Write here" boxes, so the article is filled in rather than shown to copy. If the editor still can't be found, moss notes which boxes the page had, without any of your text, so the next version can find it.

## 0.3.0

- With Articles off, a page too long for a post is posted with an article card: its title, its own description and its link; a description that does not fit whole is left out, and moss never quotes the page in its place. Needs moss 0.15.29 or later.
- An article goes straight into LinkedIn's article editor, pictures in their places, for you to check and publish. Publishing again makes no second draft. Where the editor cannot be filled, the article is shown to copy as before. Needs moss 0.15.28 or later.
- Sign in to LinkedIn with LinkedIn's own sign-in page, opened in moss's panel from the channel's settings. moss remembers the sign-in, shows which profile it is, and does not ask again; if you are already signed in to LinkedIn in the panel, it only records the profile.
- Without an access token, each post goes to LinkedIn's composer in the panel, filled in: press Post, then list its address under `syndicated:`.
- The access token field is gone from the settings. A token already in moss's secret store still posts as before, and copies keep going out with it while the panel is signed out.
- Without a token, copies wait while you are signed out of LinkedIn in the panel. After you sign in to another LinkedIn profile in the panel, sign in again from the settings: only then does moss leave alone the copies sent from the first.
- The settings show your public profile name, or your name when you have none.
- Needs moss 0.15.26.

## 0.2.0

- Long pages can go to LinkedIn as articles. Turn on Articles in the channel's settings. LinkedIn's API cannot make articles, so moss shows the article with a button that copies it and opens LinkedIn's article editor in the panel; paste, check and publish there, then list the article's address under `syndicated:`. Posts that fit are still posted by moss, and with Articles off a long page is still posted as its opening with a link.
- A copy listed by its address under `syndicated:` is edited and removed on LinkedIn itself: moss says so.
- Needs moss 0.15.25.

## 0.1.2

### Added

- The manifest lists the hosts the plugin contacts (`network`), so moss can refuse a request to any other host.

## 0.1.1

- The channel button shows the LinkedIn logo.

## 0.1.0

- A preview (`"preview": true`): moss offers and installs it only for users who have turned on Preview features in its Settings.
- Posts each new post's copy to your LinkedIn profile through moss's syndication contract: posts that fit whole, longer posts and articles as their opening with an article card linking the original.
- Edits a copy's text in place when its post changes, and removes a copy when its post is deleted.
