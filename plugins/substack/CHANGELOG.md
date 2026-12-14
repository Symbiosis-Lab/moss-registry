# Changelog

## 0.2.15

- Sending again to a draft whose editor keeps the old article through moss's delete writes the article into a new draft, and leaves the old one as it is, instead of failing with the draft left as it was.

## 0.2.14

- Out of preview: moss offers it to everyone, not only to people who turned on Preview features in Settings. Needs moss 0.15.34, which carries the fixes these channels were tested with.

## 0.2.13

- A draft deleted on Substack is reported gone, so Try again makes a new draft instead of saying the draft was left as it was.

## 0.2.12

- Built against moss-api 0.24, which sends the app the after-fill reveal: the editor stays out of sight until the article is in, instead of showing blank first.

## 0.2.11

- Substack's panel opens the moment you publish, with moss's loading state, while the draft is made.

## 0.2.10

- The editor opens with the article already in it, not blank first. Needs moss with the after-fill reveal.

## 0.2.9

- Only fill at the publication’s editor addresses, including a known Substack address when the publication uses a custom domain. Needs moss 0.15.34 with editor address guards.

## 0.2.8

- The page's description is the Substack draft's subtitle, and its cover the draft's cover, in a draft that already exists as well as in a new one. They follow the page each time you publish it. One you changed or emptied on Substack stays as you have it. A cover Substack does not take is named as not placed. Needs moss 0.15.34.

## 0.2.7

- moss asks Substack for the draft by its id. One you published or scheduled is recorded and not written into again, and another post that links to the page is no longer taken for it. Needs moss 0.15.34.
- An editor nothing was put into is reported as a failure, not as a saved draft.

## 0.2.6

- Publishing to several networks opens their editors one after another. Closing this one leaves the rest for your next Publish, and nothing is made on Substack before its turn. Needs moss 0.15.33.

## 0.2.5

- A new Substack draft has the page's description as its subtitle. Publishing the page again leaves the subtitle as you have it there.

## 0.2.4

- Publishing a page again leaves an article you have already published on Substack as it is, however old.

## 0.2.3

- Publishing an article again opens its Substack draft, filled with the page as it is now.

## 0.2.2

- When Substack's editor can't open, the send says so and why, instead of "Draft saved in Substack". A draft already on Substack still counts as saved.

## 0.2.1

- Closing the panel no longer says "Publish on Substack complete", which claimed Substack had published the article. Once Substack's page has opened it says "Opened in Substack"; closed before then, it ends as stopped.

## 0.2.0

- Signing out also forgets the publication, so the next account you sign in with posts to its own.
- An article goes straight into a new Substack draft: moss makes the draft with its title and puts the whole article into Substack's editor, pictures in their places, for you to check and publish. Publishing again makes no second draft. Where the editor cannot be filled, the article is shown to copy as before. Needs moss 0.15.28 or later.
- Sign in to Substack with Substack's own sign-in page, opened in moss's panel from the channel's settings. moss remembers the sign-in, shows which account it is, and does not ask again; if you are already signed in to Substack in the panel, it only records the account.
- The Publication field is gone: signing in records your publication's address, its own domain if it has one. An address set before is kept. An account with no publication cannot sign in.
- The published post is found among the publication's latest posts, read from its `substack.com` address even when it has its own domain.
- Articles wait while you are signed out of Substack in the panel. After you sign in to another Substack account in the panel, sign in again from the settings: only then does moss leave alone the articles sent from the first.
- Needs moss 0.15.26.

## 0.1.0

- A preview (`"preview": true`): moss offers and installs it only for users who have turned on Preview features in its Settings.
- Hands each article to Substack's own editor: moss shows the article with a button that copies it and opens your publication's editor in the panel; you paste and publish.
- Finds the published post in your publication's feed by its link back to the page, and records its address.
