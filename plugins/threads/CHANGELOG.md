# Changelog

## 0.2.4

- Signing in works again: moss refused the call that collects the sign-in from moss's server.

## 0.2.3

- A failed check no longer talks about publication.

## 0.2.2

- The Threads row in settings names the signed-in account by its @username, and before sign-in shows only the Sign in action, not an error.

## 0.2.1

- Posts a long article as its title, its description and its link, with a link card, instead of the article as a text attachment.

## 0.2.0

- Sign in to Threads with Threads' own page, from the channel's settings: no access token to paste. moss remembers the account and shows which one it is.
- Posts a long article as a Threads text attachment (up to 10,000 characters, plain text) under its title. A longer article is posted as its title, its own description and its link; a description that does not fit whole is left out, and moss never quotes the page in its place.
- Needs moss 0.15.29 or later.

## 0.1.3

### Added

- The manifest lists the hosts the plugin contacts (`network`), so moss can refuse a request to any other host.

## 0.1.2

- Shows the Threads mark in moss instead of a letter.

## 0.1.1

- Tells moss which account it is signed in to, so copies posted from one account are left alone while another is signed in.

## 0.1.0

Add a preview Threads channel for short posts, reply threads and linked teasers, with manual access-token renewal, bounded container readiness, conservative UTF-16 shaping, reverse rollback on explicit refusals, and recovery that preserves uncertain publication outcomes. Include unit tests and a loopback syndication harness. Live API semantics and host redirect enforcement remain unverified; see README before live use.
