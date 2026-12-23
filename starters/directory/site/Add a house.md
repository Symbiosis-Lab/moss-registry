---
nav: true
order: 3
---

A person reads each entry before it appears.

:::form {#add-a-house next=/thanks/ button="Send the house"}
- Name of the house * {name=title}
- City * {name=city}
- Year founded {type=text name=founded}
- Affiliation {type=select name=affiliation}
  - Catholic
  - College or university
  - Independent
  - Jewish
  - Non-sectarian
  - Other
  - Protestant church
  - Women's club or committee
  - Women's organization
- What it does {type=textarea}
- Source * {name=source}
  A link, or a book and page.
- Your email * {type=email name=email}
  So we can ask a question. It is never published.
:::
