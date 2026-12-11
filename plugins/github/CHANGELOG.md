# Changelog

## [Unreleased]

### Changed

- (`1.6.7`) The window where you choose a repository no longer holds your GitHub token or checks the name as you type. When the name is taken, the plugin says so as it creates the repository, and the window asks for another name.
- (`1.6.7`) Each publish replaces the `gh-pages` branch instead of adding to it, so a page you take off your site is gone from the branch too. Earlier versions kept every publish in the branch's history, where anyone could still read a page you had taken off. The first publish with this version removes those earlier versions from the branch. GitHub may still show an old commit to someone who has its address for a while, and forks and clones of your repository keep their own copies. If something must be gone for good, ask GitHub Support to remove it, or delete the repository and publish to a new one. A publish still sends only the files that changed.
- (`1.6.7`) If a rule on your repository forbids force pushes to `gh-pages`, publishing stops and says where to allow them on GitHub.
- (`1.6.5`) The manifest lists the hosts the plugin contacts: `github.com`, `api.github.com`, `*.github.io` and the site's own address. moss refuses a plugin's request to any host it does not list.

### Fixed

- (`1.6.6`) Publishing no longer shortens the history of your own git repository. If your site's folder is a git repository whose `origin` is the GitHub repository you publish to, earlier versions cut its history on your computer at each publish: `git log` ended at the last commit you had pushed. No commit was lost on GitHub. To bring the history back, run this once in the folder: `git fetch --unshallow origin`. If it answers "--unshallow on a complete repository does not make sense", your history was not cut. The plugin now works in a git directory of its own, which moss deletes after the publish, and only reads your repository's `origin`.
- (`1.6.6`) A folder that is not a git repository still gets one, so that the next publish knows where to go, but it stays empty: it holds the address of the GitHub repository and no copy of your site.
- (`1.6.6`) The commits on `gh-pages` are made in moss's name, never with the name and email address of your own git repository.
- (`1.6.6`) When your repository's `origin` is missing or is not the GitHub repository you chose, the message says which command to run. The plugin no longer runs `rm`, and the manifest no longer requests it.
- (`1.6.5`) Publishing sends only your built site. It no longer pushes your folder's own files to the repository's `main` branch after the site is live. Files an earlier version pushed there stay until you delete them from the repository. `DeployResult.commitSha` and the deployment's `commit_sha` metadata are removed, and the manifest no longer requests `sh` or `find`.
- (`1.6.4`) Publishing no longer fails for people whose git signs every commit with a key held in their SSH agent. The deploy commits moss makes are left unsigned, since moss no longer hands a plugin's programs your SSH agent.
- (`1.6.4`) Publishing reads the copy of your site that moss sets aside for the publish, so a build or cleanup that runs meanwhile can no longer change what goes to GitHub Pages; if that copy loses a file, nothing is pushed and the publish says so. Publishing also stops touching your folder's own git staging area. Needs moss 0.15.20 or newer.
- (`1.6.3`) Publishing works again. Since moss 0.15.1 keeps the built site in `.moss/build.nosync/`, the plugin looked for it in the old place and every publish stopped with "Cannot locate current generation". It now reads the new place, still reads the old one on earlier moss, and stops with git's own reason if the build cannot be staged instead of going on to publish nothing. The build is taken back out of git's index once its tree is written, so the copy of your source pushed to `main` never carries it.
- (`1.6.3`) Pages marked `draft: true` are no longer published to GitHub Pages. moss builds drafts for the preview and leaves them off the list of files it hands a deploy plugin; the plugin staged the whole build instead of that list.
- (`1.6.3`) The copy of your site's source that publishing pushes to the repository's `main` branch leaves out pages marked `draft: true`, so a public repository never shows a draft. A draft already on `main` is removed from it at the next publish; its earlier commits remain in the repository's history.
- (`1.6.3`) On Windows, publishing stops at once with "Publishing to GitHub Pages from Windows arrives in the next moss update." instead of failing part-way on tools Windows does not have.

### Changed

- When git is not installed, publishing waits with a Download button for moss's copy of git, and goes on once it is there, instead of failing straight away. It fails with the usual git message if nothing arrives within ten minutes.
- Publishing reports each step once, when it starts, instead of repeating the same line on a timer. The repetition existed to convince moss the plugin had not hung; moss now counts the work itself as being alive — a push or an upload it is running, and, while the repository form is open, the fact that the plugin is waiting on you. The panel says which one it is waiting for instead of showing a progress bar that never moves, and a repository form you close or leave alone is reported as cancelled rather than as a step that succeeded.
- Signing in happens before publishing, not in the middle of it. moss now asks the plugin whether your GitHub account is connected when you click Publish, and shows a "Sign in to GitHub" button in its own window if it is not — instead of the old behaviour, where a publish would start, reach the halfway point, and quietly wait for a sign-in behind a progress bar that said it was working.

- Losing your connection no longer signs you out of GitHub. Every Publish click checks the stored sign-in with GitHub first, and a check that could not reach GitHub at all — offline, or GitHub rate-limiting you — used to be read as "GitHub rejected you" and threw the sign-in away. It now tells the two apart, so publishing works again the moment you are back online rather than after signing in from scratch. Only GitHub actually refusing the sign-in clears it.

- Signing out now actually forgets the GitHub token. The plugin cleared it by storing an empty cookie set, which moss accepted and ignored, so the old token was still there on the next launch; it now calls `clearPluginCookies()`, and moss refuses the empty write rather than reporting a success that never happened.

- The plugin now marks itself as a preview in its manifest (`"preview": true`). It appears in moss's plugin catalog only for users who have turned on preview features — replacing the hidden-for-everyone list moss used to keep in its own binary. Sideloaded and already-installed copies stay visible and manageable either way.

- The plugin now declares `requires: ["execute_binary"]` in its manifest. moss has begun refusing privileged host capabilities that a plugin has not declared, and this plugin runs `git` to publish. Without the declaration, publishing to GitHub Pages would stop working.
- The plugin now states its display name and the oldest moss it supports, so it reads as "GitHub" rather than "Github" wherever moss lists it — in Settings today, and in the plugin catalog arriving in a future release. Its published copy is now built and released from moss itself; the registry previously kept a second copy of the source, which had already begun to diverge.

### Fixed

- Deploying no longer wipes a git repository the plugin didn't create. If a project folder already had its own `.git` — pointed at a different GitHub repository, using an SSH remote, or with no `origin` at all — the plugin used to delete that repository's entire history and start over; it now fails the deploy instead, naming both the folder's current origin and the configured deploy target.
- The plugin now recognizes its own repository under any common remote spelling, and repoints rather than deletes. A repo it already deployed to is reused as-is no matter how its remote is written; a repo it *created* whose deploy target later changes gets its `origin` updated in place instead of being wiped.

## 1.5.1

### Patch Changes

- [#738](https://github.com/Symbiosis-Lab/moss/pull/738) [`8539776`](https://github.com/Symbiosis-Lab/moss/commit/853977618a92b5d66853be8ca9558012b45183e5) Thanks [@guoliu](https://github.com/guoliu)! - First publish of the github and matters moss plugins to npm under the @symbiosis-lab scope. Sources consolidated into the moss monorepo; published from the changesets workflow. (The five other plugins originally listed here — douban, linkedin, substack, x, xiaohongshu — do not yet exist as packages and were removed so `changeset version` can resolve.)

All notable changes to this plugin are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

- Fixed (`1.5.1`): deploy from the active build generation instead of the now-permanently-empty `.moss/build/site/` (generations model). The plugin resolves `.moss/build/current` via `readlink`, derives the generation ID, and runs `git add` / `git write-tree --prefix` against `.moss/build/generations/<id>/`; the generated GitHub Actions workflow template now uploads from `.moss/build/current`. New exported `resolveCurrentGenDir()`.
- README / public-mirror documentation refresh.

## [1.5.0] - 2026-04-20

### Changed

- Open-source release: source moved to public mirror at Symbiosis-Lab/moss-plugins.
- CI integration via `pnpm test-plugins` in the monorepo test suite.

### Fixed

- Deploy pushes from `.moss/build/site/` (not stale `.moss/site/`).
- Deploy heartbeat re-emits last known step instead of hardcoded progress value.
- Remove `index.lock` before write-tree to handle iCloud re-locking race.
- `.moss/.gitignore` ownership moved into the moss-managed `.gitignore` (not plugin-owned).
- Resolve 240+ Dependabot security alerts in transitive dependencies.
