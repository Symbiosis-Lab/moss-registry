# @symbiosis-lab/moss-plugin-github

> Publish moss sites to GitHub Pages.

[![status](https://img.shields.io/badge/status-experimental-orange)](#stability)

A moss publishing plugin for GitHub Pages. See [moss.pub](https://mosspub.com) and the [registry](https://github.com/Symbiosis-Lab/moss-registry) for the full plugin lineup.

## Network access

- **`github.com`** — the device-code sign-in that obtains your token, and pushing your built site to your repository over HTTPS. The plugin runs `git` for the push, which is why it declares the `execute_binary` capability in its manifest.
- **`api.github.com`** — reads who you are, creates the repository if it does not exist, turns on GitHub Pages, sets a custom domain when you configure one, and reads back deployment status so moss can tell you when the site is live.
- **`*.github.io`**, or your own domain when you set one — one request after publishing, to check that the site answers.

Nothing else is contacted. The plugin sends only your built site and the repository settings you configure. It never sends your folder's own files, and it does not send analytics.

The window where you choose a repository holds no token and contacts nothing. When the name you type is taken, the plugin says so as it creates the repository, and the window asks for another name.

## Stability

This plugin is 0.x. APIs may change between minor versions until 1.0. See [CHANGELOG.md](./CHANGELOG.md).

## License

MIT.
