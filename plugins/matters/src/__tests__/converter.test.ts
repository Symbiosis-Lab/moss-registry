import { describe, it, expect } from "vitest";
import { parseFrontmatter } from "../converter";

describe("parseFrontmatter", () => {
  it("parses basic frontmatter", () => {
    const content = `---
title: "Test Title"
---
Body content`;
    const result = parseFrontmatter(content);
    expect(result).not.toBeNull();
    expect(result?.frontmatter.title).toBe("Test Title");
    expect(result?.body).toBe("Body content");
  });

  it("parses array values", () => {
    const content = `---
title: "Test"
tags:
  - "tag1"
  - "tag2"
---
Body`;
    const result = parseFrontmatter(content);
    expect(result?.frontmatter.tags).toEqual(["tag1", "tag2"]);
  });

  it("returns null for content without frontmatter", () => {
    const content = "Just some text without frontmatter";
    expect(parseFrontmatter(content)).toBeNull();
  });

  it("returns null for malformed frontmatter", () => {
    const content = `---
title: Test
No closing delimiter`;
    expect(parseFrontmatter(content)).toBeNull();
  });

  it("handles empty body", () => {
    const content = `---
title: "Test"
---
`;
    const result = parseFrontmatter(content);
    expect(result?.body).toBe("");
  });

  // moss's build pipeline (uid stamping, editor round-trips) rewrites
  // frontmatter with serde_yaml, which emits UNINDENTED, unquoted list items
  // (`- item`, not `  - "item"`). Every synced vault ends up in this format,
  // and the whole identity system (article dedup by syndicated shortHash,
  // folder detection, collection markers) reads through this parser — so it
  // must accept both formats or renamed/stamped files become invisible.
  it("parses serde_yaml-normalized (moss-rewritten) frontmatter", () => {
    // Verbatim shape of a real uid-stamped article file
    const content = `---
uid: 46b110ee
tags:
- 互联网
- 區塊鏈
title: 下一代开放互联网
syndicated:
- https://matters.town/@alice/下一代开放互联网-vt5utvta7h49
---
Body`;
    const result = parseFrontmatter(content);
    expect(result?.frontmatter.syndicated).toEqual([
      "https://matters.town/@alice/下一代开放互联网-vt5utvta7h49",
    ]);
    expect(result?.frontmatter.tags).toEqual(["互联网", "區塊鏈"]);
    expect(result?.frontmatter.title).toBe("下一代开放互联网");
  });

  it("strips single quotes from unindented list items", () => {
    const content = `---
syndicated:
- 'https://matters.town/@alice/collections/Q29sbGVjdGlvbjo0ODQx'
---
Body`;
    const result = parseFrontmatter(content);
    expect(result?.frontmatter.syndicated).toEqual([
      "https://matters.town/@alice/collections/Q29sbGVjdGlvbjo0ODQx",
    ]);
  });

  it("strips single quotes from scalar values (serde_yaml quotes ambiguous scalars)", () => {
    // serde_yaml single-quotes scalars that would otherwise parse as
    // number/bool — e.g. an all-digit uid, or `is_collection: 'true'`
    const content = `---
uid: '46110234'
is_collection: 'true'
---
Body`;
    const result = parseFrontmatter(content);
    expect(result?.frontmatter.uid).toBe("46110234");
    expect(result?.frontmatter.is_collection).toBe("true");
  });

  it("unescapes doubled apostrophes inside single-quoted values", () => {
    // YAML single-quoted style escapes ' as '' — both scalars and list items
    const content = `---
title: 'it''s here'
tags:
- 'rock ''n'' roll'
---
Body`;
    const result = parseFrontmatter(content);
    expect(result?.frontmatter.title).toBe("it's here");
    expect(result?.frontmatter.tags).toEqual(["rock 'n' roll"]);
  });
});
