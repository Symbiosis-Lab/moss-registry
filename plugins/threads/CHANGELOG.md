# Changelog

## 0.2.0

- Posts a long article as a Threads text attachment (up to 10,000 characters, plain text) under its title; a longer article is refused.
- A page too long for a post and its thread is refused; moss no longer sends an opening with a link.

## 0.1.1

- Tells moss which account it is signed in to, so copies posted from one account are left alone while another is signed in.

## 0.1.0

Add a preview Threads channel for short posts, reply threads and linked teasers, with manual access-token renewal, bounded container readiness, conservative UTF-16 shaping, reverse rollback on explicit refusals, and recovery that preserves uncertain publication outcomes. Include unit tests and a loopback syndication harness. Live API semantics and host redirect enforcement remain unverified; see README before live use.
