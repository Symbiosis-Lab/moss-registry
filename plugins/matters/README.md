# @symbiosis-lab/moss-plugin-matters

> Publish moss posts to matters.town.

[![status](https://img.shields.io/badge/status-experimental-orange)](#stability)

A moss publishing plugin for matters.town. See [moss.pub](https://mosspub.com) and the [registry](https://github.com/Symbiosis-Lab/moss-registry) for the full plugin lineup.

## Network access

- **`server.matters.town`** — the GraphQL API: publishing posts, uploading their pictures, and reading the comments on the copies it published.
- **`server.matters.icu`** — the same API on the staging environment, used only when a project is pointed at `matters.icu` for testing.

You sign in on `matters.town` in a moss window; the plugin itself contacts only the hosts above, which its manifest declares.

External image URLs in outgoing posts are also submitted to Matters for asset upload. The plugin sends only the posts whose `syndicate:` names Matters, a short post as a moment and an article published directly after every picture has uploaded; it does not send analytics.

## Stability

This plugin is a preview. See [CHANGELOG.md](./CHANGELOG.md).

## License

MIT.
