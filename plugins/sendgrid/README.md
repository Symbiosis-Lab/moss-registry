# SendGrid

[简体中文](README.zh-hans.md) · [繁體中文](README.zh-hant.md)

Your newsletter goes out from your own SendGrid account instead of from moss.

## Set up SendGrid first

You need a [SendGrid](https://sendgrid.com) account that can send your newsletter; SendGrid bills you for it. In SendGrid, open **Settings**, then **Sender Authentication**, and verify the address your letters should come from, or your domain.

## Turn it on

SendGrid is in preview. To see it in moss, press the gear <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>, then **App Settings**, and turn on **Preview features**.

1. Start a list, if you have none ([Subscribers](https://mosspub.com/docs/your-readers/subscribers/#start-a-list)).
2. Press the gear, then **Subscribers**. Under **Newsletter service**, pick **More services…** and press **SendGrid**.
3. Go back to **Subscribers** and pick **SendGrid** under **Newsletter service**.
4. Press **Open API Keys in SendGrid**. There, press **Create API Key**, name it `moss`, keep **Full Access**, and press **Create & View**.
5. Copy the key, paste it under **API key** in moss and press **Connect**.
6. Pick a **List** in SendGrid, or **New list**. Then pick your address under **Send from**.

moss makes a key of its own that can do less, and deletes the one named `moss`.

## What goes to SendGrid, and what stays

SendGrid gets your readers' email addresses, their answers to any questions in your subscribe box, and every letter they're sent: your newsletter, the link to confirm, the welcome letter and the link to sign in.

Your list stays in your folder. When someone unsubscribes through SendGrid, moss marks them there too.

## When you stop using it

Press the gear, then **Subscribers**, then **Disconnect**, and pick moss under **Newsletter service**. Your list stays, and moss sends your letters again.

SendGrid keeps its copy. Delete the list there, and the key named `moss delivery` under **API Keys**.

Something else doesn't work? [Tell us](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=SendGrid).

## For developers

Copies a site's subscribers to a list in the site's own SendGrid account, and sends the mail its readers get (the subscribe confirmation, sign-in links and each issue) from that account. Once it is connected, the site's `.moss/config.toml` reads:

```toml
[channels.email]
service = "sendgrid"
```

The pasted key is used once and never stored: moss's server makes a narrower key from it, and deletes the pasted one when it is named `moss`. The plugin holds no code; the SendGrid side runs on moss's server.

## Network access

None. The plugin makes no requests; moss's server calls `api.sendgrid.com` with the key.
