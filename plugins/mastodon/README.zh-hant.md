# Mastodon

[English](README.md) · [简体中文](README.zh-hans.md)

青苔會把你選的文章，在你的 Mastodon 帳號上也發一份，並附上回到網站的連結。

## 開始使用

Mastodon 還在預覽階段。要在青苔裡看到它，先按齒輪 <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-settings.dark.png"><img src="images/channel-bar-ico-settings.light.png" alt="" width="18" height="18"></picture>，再按**應用程式設定**，打開**預覽功能**。

按[管道欄](https://mosspub.com/zh-hant/docs/your-folder/how-moss-works/#管道欄)底部的 <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-add.dark.png"><img src="images/channel-bar-ico-add.light.png" alt="+" width="18" height="18"></picture>，再按 **Mastodon**。按**管道**分頁，再按**登入**，輸入你的伺服器，然後再按一次**登入**。瀏覽器會打開你的伺服器頁面，在那裡核准青苔。**Account** 可以留空。

之後想發哪一篇，就打開那一篇，按管道欄裡 Mastodon 的圖示 <img src="images/mastodon.svg" alt="" width="18" height="18">，再按**發佈** <picture><source media="(prefers-color-scheme: dark)" srcset="images/channel-bar-ico-publish.dark.png"><img src="images/channel-bar-ico-publish.light.png" alt="" width="18" height="18"></picture>。

## 發過去的樣子

- **連標題和連結在內不超過 500 字元**：全文。
- **超過 500 字元**：標題、描述和連結。

描述在[頁面屬性](https://mosspub.com/zh-hant/docs/write/page-properties/)裡寫。會員專屬頁面只會發出所有人都能讀的部分。

想把長文章發成一串嘟文，就在各段之間單獨寫一行 `---`，上下各空一行。每段最多 500 字元。

## 改動或刪除頁面之後

改了頁面再按**發佈**，Mastodon 上那一份也會跟著改。但如果短文章改到超過 500 字元，或一串嘟文的段數變了，那一份就維持原樣。

刪掉頁面，Mastodon 上那一份還會留著，要到 Mastodon 上自己刪。

## 做不到的事

- 圖片不會發出去。
- 發出去的嘟文一律公開。
- Mastodon 上的回覆不會出現在你的網站上。

還有別的問題？[告訴我們](https://github.com/Symbiosis-Lab/moss-registry/issues/new?template=bug_report.yml&plugin=Mastodon)。
