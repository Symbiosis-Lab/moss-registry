# GitHub Pages

[简体中文](README.zh-hans.md) · [繁體中文](README.zh-hant.md)

moss puts your site on GitHub Pages, in your own GitHub account.

## Turn it on

GitHub Pages is in preview. To see it in moss, press the gear <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>, then **App Settings**, and turn on **Preview features**.

You need a [GitHub account](https://github.com/signup). Publishing from Windows doesn't work yet.

Press the gear, open **Host** under **Publishing**, press **Add a host…**, then **GitHub**. Press **Publish** <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-publish.dark.png"><img src="images/channel-bar-ico-publish.light.png" alt="" width="18" height="18"></picture>, then **Sign in to GitHub**. moss shows a code, and GitHub opens in your browser: type the code there and approve moss. GitHub asks for access to all your repositories; moss writes only to the one your site is in.

If moss says Git is needed, press **Download**.

## Your address

Your site is at `yourname.github.io`, in a public repository of that name that moss makes for you.

If you already have that repository, moss asks where the site should go. **Deploy to yourname.github.io** replaces the site that is there. Or type a name and press **Create & Deploy**: your site is then at `yourname.github.io/name`.

If your folder is already a repository on GitHub, the site goes into it, on the branch `gh-pages`.

To use your own domain, open the repository on GitHub, then **Settings**, then **Pages**, and fill in **Custom domain**. GitHub says [which records to add](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site) where you bought it. Then press **Publish** again.

## What to know

- What works on a host other than moss is under [Hosting](https://mosspub.com/docs/on-the-web/hosting/#change-the-host).
- At an address such as `yourname.github.io/name`, everyone sees only the public part of a [members-only page](https://mosspub.com/docs/your-readers/members/).
- A page you delete leaves your site, but anyone can still find it in the repository's history.
- A site with a file over 100 MB can't be published.

## When you stop using it

Your site stays on GitHub. To take it down, open the repository's **Settings**, then **Pages**, press the three dots beside the address and choose **Unpublish site**. The files stay in the repository until you delete them.

Something else doesn't work? [Tell us](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=GitHub%20Pages).

## For developers

The package is `@symbiosis-lab/moss-plugin-github`.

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
