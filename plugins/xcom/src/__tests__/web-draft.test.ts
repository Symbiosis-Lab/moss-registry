import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error plain JavaScript, shared with the syndication harness
import { IDS, SESSION, start } from "../../../../harness/syndication/providers/xcom.mjs";
import { pool } from "../../../article-handoff";
import { refuseUnlisted } from "../../../manifest-hosts";
import manifest from "../../assets/manifest.json";
type StandIn = Awaited<ReturnType<typeof start>>;
let x: StandIn;
const realFetch = globalThis.fetch;
/** Each call reaches the stand-in only where moss would let the plugin reach the host. */
const local = (url: string) => {
  refuseUnlisted(manifest, url, "site.example");
  return x.local(url);
};
const seen = { opened: [] as string[], fills: [] as { parts: unknown[] }[], toasts: [] as string[], order: [] as string[], files: {} as Record<string, string>, ct0: "", signedOut: false };

/** The refusal is in the log, and no file is left in the site folder. */
function onlyLogged(refusal: string) {
  expect(vi.mocked(console.warn).mock.calls.flat()).toContain(`X: ${refusal}`);
  expect(seen.files).toEqual({});
}

vi.mock("@symbiosis-lab/moss-api", () => ({
  getPluginCookie: async () => seen.signedOut ? [] : [
    { name: "auth_token", value: SESSION.auth_token },
    { name: "ct0", value: seen.ct0 || SESSION.ct0 },
    { name: "twid", value: SESSION.twid },
  ],
  fetchUrl: async (url: string) => {
    const r = await realFetch(local(url));
    return { ok: r.ok, contentType: r.headers.get("content-type"), body: new Uint8Array(await r.arrayBuffer()) };
  },
  httpPostMultipart: async (url: string, parts: { files: { field: string; filename: string; contentType: string; contentBase64: string }[] }, options: { headers: Record<string, string> }) => {
    const form = new FormData();
    for (const f of parts.files) form.append(f.field, new Blob([Buffer.from(f.contentBase64, "base64")], { type: f.contentType }), f.filename);
    const r = await realFetch(local(url), { method: "POST", headers: options.headers, body: form });
    const body = new Uint8Array(await r.arrayBuffer());
    return { status: r.status, ok: r.ok, contentType: r.headers.get("content-type"), body, text: () => new TextDecoder().decode(body) };
  },
  showToast: async (t: { message: string }) => {
    seen.order.push("toast");
    seen.toasts.push(t.message);
  },
  openBrowser: async (url?: string) => {
    if (!url) return void seen.order.push(`loading with ${x.state.drafts.size} drafts`), { closed: Promise.resolve({ type: "user" }) };
    seen.order.push("open");
    seen.opened.push(url);
    return { closed: Promise.resolve({ type: "user" }) };
  },
  openBrowserWithHtml: async () => {},
  closeBrowser: async () => {},
  onEvent: async () => () => {},
  startTask: async () => ({ awaiting: async () => {}, succeeded: async () => {}, cancelled: async () => {} }),
  fillEditor: async (job: { parts: unknown[] }) => {
    seen.fills.push(job);
    return { result: "filled", placed: job.parts.length, missing: [], url: seen.opened.at(-1) ?? "" };
  },
  writePluginFile: async (name: string, content: string) => {
    seen.files[name] = content;
  },
  readPluginFile: async () => "",
  pluginFileExists: async () => false,
  httpGet: async () => ({ status: 500, ok: false, text: () => "" }),
}));

const { find_copy, publish_copy, update_copy } = await import("../main");
const { contentState, htmlBlocks, draftAddress } = await import("../web-draft");

const PICTURES = {
  ...Object.fromEntries(["a.png", "b.jpg", "c.webp", "d.avif", "e.svg"].map((n, i) => [`/p/${n}`, Buffer.alloc(1000 + i * 100, i + 1)])),
  "/p/big.png": Buffer.alloc(4 * 1024 * 1024 + 1000, 7),
};

function job(names: string[], cover?: string) {
  const blocks = [{ html: '<h2>Autumn</h2><p>A <strong>walk</strong> by <a href="https://example.org/river">the river</a>.</p>' }, ...names.flatMap((n) => [{ picture: { url: `https://site.example/p/${n}`, alt: n } }, { html: `<p>After ${n}.</p>` }])];
  return { op: "publish" as const, channel: "xcom", idempotency_key: "k", post: { url: "https://site.example/river", source_path: "river.md", title: "River walk" }, form: "long" as const, article: { title: "River walk", html: "", blocks, ...(cover ? { cover: `https://site.example/p/${cover}` } : {}) }, config: {} };
}

async function run(names: string[], options: Record<string, unknown> = {}) {
  x = await start({ pictures: PICTURES, ...options });
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => realFetch(local(url), init));
  return publish_copy(job(names, options.cover as string | undefined));
}

const HELD = "2128165220023414784";
async function rewrite(names: string[], options: Record<string, unknown> = {}) {
  x = await start({ pictures: PICTURES, existing: { [HELD]: { title: "Old", content_state: { blocks: [], entity_map: [] }, lifecycle: options.lifecycle } }, ...options });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => url.includes("command=INIT") && options.noUploads ? new Response("", { status: 503 }) : realFetch(local(url), init));
  return update_copy({ ...job(names, "b.jpg"), op: "update", previous: { id: HELD, url: draftAddress(HELD) } });
}

const pictureTypes = (draft: { content_state: ReturnType<typeof contentState> }) => {
  const entities = new Map(draft.content_state.entity_map.map((e) => [e.key, e.value]));
  return draft.content_state.blocks.filter((b) => b.type === "atomic").map((b) => {
    const id = (entities.get(String(b.entity_ranges[0].key))!.data.media_items as { media_id: string }[])[0].media_id;
    return x.state.media.get(id).type;
  });
};

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await x?.stop();
  Object.assign(seen, { opened: [], fills: [], toasts: [], order: [], files: {}, ct0: "", signedOut: false });
});

describe("an X article made through X's web calls", () => {
  it("uploads its pictures at once, saves the draft with each in place, and opens the finished draft", async () => {
    const result = await run(["a.png", "b.jpg", "c.webp"], { hold: 3 });
    expect(x.state.mostOpen).toBe(3);
    expect(x.state.drafts.size).toBe(1);
    const [[id, draft]] = [...x.state.drafts];
    expect(draft.title).toBe("River walk");
    expect(pictureTypes(draft)).toEqual(["image/png", "image/jpeg", "image/webp"]);
    expect(draft.content_state.blocks.map((b: { type: string; text: string }) => [b.type, b.text])).toEqual([
      ["header-one", "Autumn"], ["unstyled", "A walk by the river."], ["atomic", " "], ["unstyled", "After a.png."], ["atomic", " "], ["unstyled", "After b.jpg."], ["atomic", " "], ["unstyled", "After c.webp."],
    ]);
    expect(seen.opened).toEqual([draftAddress(id)]);
    // The press is answered before X is asked for anything.
    expect(seen.order[0]).toBe("loading with 0 drafts");
    expect(seen.fills).toEqual([]);
    expect(result.copy?.handoff).toMatchObject({ open_url: draftAddress(id), id });
    expect(x.state.graphql.every((c: { transaction: string | null }) => c.transaction === null)).toBe(true);
  });

  it("falls back to the editor fill when X no longer knows the shipped operation id", async () => {
    await run(["a.png"], { ids: { ...IDS, articleComposerCreateDraftMutation: "Changed000000000000000" } });
    expect(x.state.drafts.size).toBe(0);
    expect(seen.opened[0]).toBe("https://x.com/compose/articles?action=create");
    expect(seen.fills.length).toBeGreaterThan(0);
    onlyLogged("draft not made through X's web calls: X refused articleComposerCreateDraftMutation (404)");
  });

  it("falls back to the editor fill when X answers create in another shape", async () => {
    await run(["a.png"], { answers: { articleentity_create_draft: { article_entity: { rest_id: "1" } } } });
    expect(seen.opened[0]).toBe("https://x.com/compose/articles?action=create");
    expect(seen.fills.length).toBeGreaterThan(0);
    onlyLogged("draft not made through X's web calls: X refused articleComposerCreateDraftMutation (200)");
  });

  it("fills the draft X made in place when X refuses its content, never making a second", async () => {
    const result = await run(["a.png"], { answers: { articleentity_update_content_state: null } });
    expect(x.state.drafts.size).toBe(1);
    const [[id]] = [...x.state.drafts];
    expect(seen.opened[0]).toBe(draftAddress(id));
    expect(seen.fills.length).toBeGreaterThan(0);
    expect(result.copy?.handoff).toMatchObject({ open_url: draftAddress(id), id });
    onlyLogged("draft not made through X's web calls: X refused articleComposerUpdateContentMutation (200)");
  });

  // The owner's build 34 send: the first style was italic, and X refused the body for it.
  it("writes italic, links, code and rules as X's own editor does, so X takes the body", async () => {
    x = await start({ pictures: PICTURES });
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => realFetch(local(url), init));
    const base = job(["a.png"]);
    base.article.blocks.unshift({ html: '<p><em>TIME</em> <u>and</u> <code>x()</code> <a href="https://example.org/">link</a> <del>gone</del></p><pre><code>a ``` b\n  c\n</code></pre><hr><p>End.</p>' });
    await publish_copy(base);
    expect(x.state.refused).toEqual([]);
    expect(seen.fills).toEqual([]);
    const [[, draft]] = [...x.state.drafts];
    expect(draft.content_state.blocks[0].inline_style_ranges.map((r: { style: string }) => r.style)).toEqual(["Italic", "Strikethrough"]);
    expect(draft.content_state.entity_map.map((e: { value: { type: string } }) => e.value.type)).toEqual(["LINK", "MARKDOWN", "DIVIDER", "LINK", "MEDIA"]);
    expect(draft.content_state.entity_map[1].value.data.markdown).toBe("````\na ``` b\n  c\n````");
  });

  it("sets the cover, in a draft that has it as a picture too", async () => {
    const result = await run(["a.png"], { cover: "a.png" });
    const [[, draft]] = [...x.state.drafts];
    expect(x.state.media.get(draft.cover).type).toBe("image/png");
    expect(result.copy?.handoff?.missing).toBeUndefined();
  });

  it("names the pictures and the cover it could not read, and makes the rest of the draft", async () => {
    const result = await run(["a.png", "gone.png"], { cover: "lost.jpg" });
    const [[, draft]] = [...x.state.drafts];
    expect(pictureTypes(draft)).toEqual(["image/png"]);
    expect(result.copy?.handoff?.missing).toEqual(["https://site.example/p/gone.png", "https://site.example/p/lost.jpg"]);
  });

  it("names a cover X refuses, and keeps the draft", async () => {
    const result = await run(["a.png"], { cover: "b.jpg", answers: { articleentity_update_cover_media: null } });
    expect(x.state.drafts.size).toBe(1);
    expect(seen.fills).toEqual([]);
    expect(result.copy?.handoff?.missing).toEqual(["https://site.example/p/b.jpg"]);
    onlyLogged("cover not set: X refused articleComposerUpdateCoverMutation (200)");
  });

  it("names the cover missing when the editor fill takes over before X has it", async () => {
    const result = await run(["a.png"], { cover: "b.jpg", ids: { ...IDS, articleComposerCreateDraftMutation: "Changed000000000000000" } });
    expect(seen.fills.length).toBeGreaterThan(0);
    expect(result.copy?.handoff?.missing).toEqual(["https://site.example/p/b.jpg"]);
  });

  it("writes a waiting draft again in place, pictures and cover too", async () => {
    const result = await rewrite(["a.png", "c.webp"]);
    expect([...x.state.drafts.keys()]).toEqual([HELD]);
    const draft = x.state.drafts.get(HELD);
    expect(draft.title).toBe("River walk");
    expect(pictureTypes(draft)).toEqual(["image/png", "image/webp"]);
    expect(x.state.media.get(draft.cover).type).toBe("image/jpeg");
    expect(seen.fills).toEqual([]);
    expect(seen.opened).toEqual([draftAddress(HELD)]);
    expect(result.copy?.handoff).toMatchObject({ id: HELD });
  });

  it("writes nothing into an article X already published", async () => {
    const result = await rewrite(["a.png"], { lifecycle: "Published" });
    expect(x.state.drafts.get(HELD).title).toBe("Old");
    expect(x.state.inits).toEqual([]);
    expect(seen.fills).toEqual([]);
    expect(seen.opened).toEqual([draftAddress(HELD)]);
    expect(result.success).toBe(false);
  });

  it.each([
    ["an id X changed", { ids: { ...IDS, articleComposerQuery: "Changed000000000000000" } }],
    ["a lifecycle moss does not know", { lifecycle: "Scheduled" }],
  ])("only opens a draft it cannot tell is unpublished: %s", async (_, over) => {
    const result = await rewrite(["a.png"], over);
    expect(x.state.drafts.get(HELD).title).toBe("Old");
    expect(seen.fills).toEqual([]);
    expect(seen.opened).toEqual([draftAddress(HELD)]);
    expect(result.success).toBe(false);
  });

  it.each([{ answers: { articleentity_update_content_state: null } }, { noUploads: true }])("finishes in the editor a draft X says is unpublished but will not take: %j", async (over) => {
    await rewrite(["a.png"], over);
    expect(seen.fills.length).toBeGreaterThan(0);
    expect(seen.opened).toEqual([draftAddress(HELD)]);
  });

  it("hands a session whose ct0 X no longer accepts to the editor fill, making no draft", async () => {
    seen.ct0 = "stale-ct0";
    await run(["a.png"]);
    expect(x.state.drafts.size).toBe(0);
    expect(seen.opened[0]).toBe("https://x.com/compose/articles?action=create");
    expect(seen.fills.length).toBeGreaterThan(0);
    onlyLogged("draft not made through X's web calls: X refused INIT (403)");
  });

  it("sends a picture larger than one upload segment in two, so X's total adds up", async () => {
    await run(["big.png"]);
    expect(x.state.appends.map((a: { segment_index: string }) => a.segment_index)).toEqual(["0", "1"]);
    const [[, draft]] = [...x.state.drafts];
    expect(pictureTypes(draft)).toEqual(["image/png"]);
  });

  it("uploads a picture the article shows twice once, in both places", async () => {
    await run(["a.png", "a.png"]);
    expect(x.state.inits).toHaveLength(1);
    const [[, draft]] = [...x.state.drafts];
    expect(pictureTypes(draft)).toEqual(["image/png", "image/png"]);
  });

  it("names avif and svg pictures before anything opens, and sends the rest", async () => {
    await run(["a.png", "d.avif", "e.svg"]);
    expect(seen.order[0]).toBe("toast");
    expect(seen.toasts[0]).toBe("X takes no AVIF or SVG pictures: d.avif, e.svg");
    expect(x.state.inits.map((i: { media_type: string }) => i.media_type)).toEqual(["image/png"]);
    const [[, draft]] = [...x.state.drafts];
    expect(pictureTypes(draft)).toEqual(["image/png"]);
  });
});

describe("where X says an article stands", () => {
  const url = draftAddress(HELD);
  const waiting = { success: true, copy: { handoff: { text: "", open_url: url, id: HELD } } };
  async function find(held: { lifecycle?: string; post?: string }, options: Record<string, unknown> = {}, previous = { id: HELD, url }) {
    x = await start({ existing: { [HELD]: { title: "Old", ...held } }, ...options });
    vi.stubGlobal("fetch", (at: string, init?: RequestInit) => realFetch(local(at), init));
    return find_copy({ ...job([]), op: "find", previous });
  }

  it("says it is a draft, and writes and opens nothing", async () => {
    expect(await find({ lifecycle: "Draft" })).toEqual({ success: true, copy: { draft: true, ...waiting.copy } });
    expect(x.state.graphql.map((c: { name: string }) => c.name)).toEqual(["articleComposerQuery"]);
    expect(seen.opened).toEqual([]);
  });

  it("answers a published one by the post X made for it", async () => {
    const post = "https://x.com/i/status/1999000000000000001";
    expect(await find({ lifecycle: "Published", post: "1999000000000000001" })).toEqual({ success: true, copy: { id: post, url: post } });
  });

  it.each([
    ["published, with no post named", { lifecycle: "Published" }, {}],
    ["published, with a post that is no id", { lifecycle: "Published", post: "../ada" }, {}],
    ["in a state moss does not know", { lifecycle: "Scheduled", post: "1999000000000000001" }, {}],
    ["asked for by an id X changed", { lifecycle: "Draft" }, { ids: { ...IDS, articleComposerQuery: "Changed000000000000000" } }],
    ["another article", { lifecycle: "Draft" }, { answers: { article_result_by_rest_id: { result: { rest_id: "1", lifecycle_state: { lifecycle: "Draft" } } } } }],
  ])("says nothing of one that is %s", async (_, held, options) => {
    await expect(find(held, options)).rejects.toThrow("X refused articleComposerQuery");
  });

  it("does not call it a draft signed out, nor a copy known only by its address, and asks X for neither", async () => {
    expect(await find({}, {}, { id: url, url })).toEqual({ success: true, copy: { handoff: { text: "", open_url: url, id: url } } });
    seen.signedOut = true;
    expect(await find({})).toEqual(waiting);
    expect(x.state.graphql).toEqual([]);
  });
});

describe("moss's article HTML as X's blocks", () => {
  it("keeps styles and links at their offsets, counted in code points", () => {
    expect(htmlBlocks('<p>🌊 <em>a</em> <a href="https://e.org/?a=1&amp;b=2"><strong>bc</strong></a></p>')).toEqual([
      { type: "unstyled", text: "🌊 a bc", styles: [{ style: "Italic", offset: 2, length: 1 }, { style: "Bold", offset: 4, length: 2 }], links: [{ url: "https://e.org/?a=1&b=2", offset: 4, length: 2 }] },
    ]);
  });

  it("counts CJK text in code points, so a style after it lands on its characters", () => {
    expect(htmlBlocks("<p>河流向东，<strong>不回头</strong>。</p>")).toEqual([
      { type: "unstyled", text: "河流向东，不回头。", styles: [{ style: "Bold", offset: 5, length: 3 }], links: [] },
    ]);
  });

  it("maps headings to two levels, lists, quotes, code and table rows", () => {
    const html = "<h1>One</h1><h3>Three</h3><ul><li>a</li><li>b</li></ul><ol><li>c</li></ol><blockquote><p>q</p></blockquote><pre><code>x = 1\ny = 2</code></pre><table><tr><th>k</th><th>v</th></tr><tr><td>1</td><td>2</td></tr></table><p>&lt;tag&gt; &#x4e2d;</p>";
    expect(htmlBlocks(html).map((b) => [b.type, b.text])).toEqual([
      ["header-one", "One"], ["header-two", "Three"], ["unordered-list-item", "a"], ["unordered-list-item", "b"], ["ordered-list-item", "c"], ["blockquote", "q"], ["code", "x = 1\ny = 2"], ["unstyled", "k | v"], ["unstyled", "1 | 2"], ["unstyled", "<tag> 中"],
    ]);
  });

  it("gives each link its own entity", () => {
    const state = contentState({ title: "t", html: '<p><a href="https://a.org">a</a> <a href="https://b.org">b</a></p>' }, new Map());
    expect(state.entity_map.map((e) => e.value)).toEqual([{ type: "LINK", mutability: "Mutable", data: { url: "https://a.org" } }, { type: "LINK", mutability: "Mutable", data: { url: "https://b.org" } }]);
    expect(state.blocks[0].entity_ranges).toEqual([{ key: 0, offset: 0, length: 1 }, { key: 1, offset: 2, length: 1 }]);
  });
});

describe("the upload pool", () => {
  it("starts nothing after a failure, while a lane still in flight finishes", async () => {
    const started: number[] = [];
    let finish!: () => void;
    const slow = new Promise<void>((r) => (finish = r));
    const work = async (i: number) => {
      started.push(i);
      if (i === 0) throw new Error("refused");
      if (i === 1) await slow;
      return i;
    };
    await expect(pool([0, 1, 2], 2, work)).rejects.toThrow("refused");
    finish();
    await new Promise((r) => setTimeout(r, 0));
    expect(started).toEqual([0, 1]);
  });
});
