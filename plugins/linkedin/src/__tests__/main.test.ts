import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string };
const secrets: Record<string, string | null> = {};
const panel = { pages: [] as string[], on: {} as Record<string, () => void>, opened: [] as string[], options: [] as unknown[], closes: 0, closed: Promise.resolve() as Promise<unknown>, waits: [] as string[] };
/** The site's pictures, by address, as moss's fetchUrl reads them. */
const pictures: Record<string, string> = {};
/** LinkedIn's session in the panel's cookie jar: `jar()` is read on each look, null outside the app. */
const site = {
  jar: (): Cookie[] | null => [],
  me: { status: 200, body: { plainId: 123456, miniProfile: { publicIdentifier: "ada-lovelace", entityUrn: "urn:li:fs_miniProfile:ACoAAA" } } as unknown },
  asked: [] as { url: string; headers: Record<string, string> }[],
  files: {} as Record<string, string>,
  tasks: [] as string[],
  /** The panel's own address. */
  at: "https://www.linkedin.com/article/new/",
  /** moss's fill; undefined is an app without it. */
  fill: undefined as undefined | ((job: { editor: { body: string } }) => Promise<{ result: string; placed: number; missing: string[]; url: string }>),
};
vi.mock("@symbiosis-lab/moss-api", () => ({
  get fillEditor() {
    const { fill } = site;
    return fill && (async (f: { editor: { body: string } }) => (f.editor.body === "body" ? { result: "filled", placed: 0, missing: [], url: site.at } : fill(f)));
  },
  fetchUrl: vi.fn(async (url: string) => {
    refuseUnlisted(manifest, url);
    return url in pictures ? { ok: true, contentType: pictures[url], body: new Uint8Array([1, 2, 3]) } : { ok: false, contentType: null, body: new Uint8Array() };
  }),
  showToast: vi.fn(async () => {}),
  getSecret: vi.fn(async (k: string) => secrets[k] ?? null),
  openBrowser: vi.fn(async (url: string, options?: unknown) => { panel.opened.push(url); panel.options.push(options); return { closed: panel.closed }; }),
  closeBrowser: vi.fn(async () => { panel.closes++; }),
  openBrowserWithHtml: vi.fn(async (html: string) => { panel.pages.push(html); }),
  onEvent: vi.fn(async (name: string, handler: () => void) => { panel.on[name] = handler; return () => {}; }),
  startTask: vi.fn(async (label: string) => {
    site.tasks.push(label);
    return {
      awaiting: async (directive: string, venue: string) => { panel.waits.push(`${directive} in ${venue}`); },
      succeeded: async (m?: string) => { site.tasks.push(`succeeded: ${m ?? ""}`); },
      cancelled: async () => {},
      failed: async (m: string) => { site.tasks.push(`failed: ${m}`); },
    };
  }),
  getPluginCookie: vi.fn(async () => site.jar()),
  httpGet: vi.fn(async (url: string, opts: { headers: Record<string, string> }) => {
    refuseUnlisted(manifest, url);
    site.asked.push({ url, headers: opts.headers });
    const { status, body } = site.me;
    return { status, ok: status < 300, text: () => JSON.stringify(body) };
  }),
  pluginFileExists: vi.fn(async (path: string) => path in site.files),
  readPluginFile: vi.fn(async (path: string) => {
    if (!(path in site.files)) throw new Error("not found");
    return site.files[path];
  }),
  writePluginFile: vi.fn(async (path: string, content: string) => { site.files[path] = content; }),
}));

import { refuseUnlisted } from "../../../manifest-hosts";
import manifest from "../../assets/manifest.json";
import { fetchUrl, getPluginCookie, getSecret, writePluginFile } from "@symbiosis-lab/moss-api";
import LinkedinPlugin, { copy_account, delete_copy, littleText, login, publish_copy, update_copy, type CopyJob } from "../main";

const SIGN_IN = "https://www.linkedin.com/login";
const ME = "https://www.linkedin.com/voyager/api/me";
const signedIn = (): Cookie[] => [{ name: "li_at", value: "AQEDAT" }, { name: "JSESSIONID", value: '"ajax:42"' }, { name: "bcookie", value: "v2" }];
const config = () => JSON.parse(site.files["config.json"] ?? "{}");

/** Reads little text back to what was meant; an unescaped reserved character is markup, so it is refused. */
function unescape(s: string): string | null {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") out += s[++i] ?? "";
    else if ("|{}@[]()<>#*_~".includes(s[i])) return null;
    else out += s[i];
  }
  return out;
}

/** An in-memory Posts API: one member, the calls the plugin makes, with the headers LinkedIn requires. */
function fakeLinkedin(opts: { token?: string; failWith?: number; noId?: boolean; userinfo?: number } = {}) {
  const posts = new Map<string, any>();
  const calls: string[] = [];
  let next = 6844785523593134000;
  const reply = (status: number, body?: unknown, headers: Record<string, string> = {}) => ({
    ok: status < 400,
    status,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: any) => {
      const u = new URL(url);
      const method = init?.method ?? "GET";
      const h = init.headers;
      calls.push(`${method} ${u.pathname}${h["X-RestLi-Method"] ? ` ${h["X-RestLi-Method"]}` : ""}`);
      if (h.authorization !== `Bearer ${opts.token ?? "token"}`) return reply(401, { status: 401, message: "Invalid access token" });
      if (u.pathname === "/v2/userinfo") return opts.userinfo ? reply(opts.userinfo, { message: "Service unavailable" }) : reply(200, { sub: "782bbtaQ", name: "Alex" });
      if (!/^\d{6}$/.test(h["Linkedin-Version"] ?? "") || h["X-Restli-Protocol-Version"] !== "2.0.0") return reply(400, { status: 400, message: "A version header is missing" });
      if (opts.failWith) return reply(opts.failWith, { status: opts.failWith, message: "Content is a duplicate" });
      // A URN in the path must be encoded.
      if (/^\/rest\/posts\/.*:/.test(u.pathname)) return reply(400, { status: 400, message: "INVALID_URN_TYPE" });
      const urn = decodeURIComponent(u.pathname.replace(/^\/rest\/posts\/?/, ""));
      if (method === "POST" && !urn) {
        const body = JSON.parse(init.body);
        const text = unescape(body.commentary);
        if (text === null) return reply(422, { status: 422, message: "commentary has unescaped markup" });
        if (body.author !== "urn:li:person:782bbtaQ") return reply(403, { status: 403, message: "not the member's own author" });
        const id = `urn:li:share:${next++}`;
        posts.set(id, { ...body, text });
        return reply(201, undefined, opts.noId ? {} : { "x-restli-id": id });
      }
      if (method === "POST" && h["X-RestLi-Method"] === "PARTIAL_UPDATE") {
        if (!posts.has(urn)) return reply(404, { status: 404, message: "Not found" });
        const text = unescape(JSON.parse(init.body).patch.$set.commentary);
        if (text === null) return reply(422, { status: 422, message: "commentary has unescaped markup" });
        posts.get(urn).text = text;
        return reply(204);
      }
      if (method === "DELETE" && h["X-RestLi-Method"] === "DELETE") {
        posts.delete(urn);
        return reply(204);
      }
      return reply(404, { status: 404, message: "Not found" });
    }),
  );
  return { posts, calls };
}

function job(over: Partial<CopyJob> = {}): CopyJob {
  return {
    op: "publish",
    channel: "linkedin",
    idempotency_key: "0123456789abcdef0123456789abcdef",
    post: { url: "https://notes.example.org/notes/a/", source_path: "notes/a.md", title: "", lang: "en", date: "2026-11-06T14:32:00Z" },
    form: "short",
    parts: [{ text: "Autumn's first hotpot (by the river) #food https://example.org/a_b", links: ["https://example.org/a_b"] }],
    config: { api: "http://127.0.0.1:9/" },
    ...over,
  };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  secrets.access_token = "token";
  Object.assign(panel, { pages: [], on: {}, opened: [], options: [], closes: 0, closed: Promise.resolve(), waits: [] });
  for (const k of Object.keys(pictures)) delete pictures[k];
  Object.assign(site, { jar: () => [], me: { status: 200, body: { plainId: 123456, miniProfile: { publicIdentifier: "ada-lovelace", entityUrn: "urn:li:fs_miniProfile:ACoAAA" } } }, asked: [], files: {}, tasks: [], fill: undefined });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("littleText", () => {
  it("escapes every character LinkedIn reads as markup, and nothing else", () => {
    expect(littleText("a|b{c}d@e[f]g(h)i<j>k#l\\m*n_o~p")).toBe("a\\|b\\{c\\}d\\@e\\[f\\]g\\(h\\)i\\<j\\>k\\#l\\\\m\\*n\\_o\\~p");
    expect(littleText("Plain words, and 100%!")).toBe("Plain words, and 100%!");
  });
});

describe("publish_copy", () => {
  it("posts the text publicly as the member, and returns the post's address", async () => {
    const li = fakeLinkedin();
    const r = await publish_copy(job());
    const urn = "urn:li:share:6844785523593134000";
    expect(r).toEqual({ success: true, copy: { id: urn, url: `https://www.linkedin.com/feed/update/${urn}/`, parts: [] } });
    const post = li.posts.get(urn);
    expect(post.text).toBe("Autumn's first hotpot (by the river) #food https://example.org/a_b");
    expect([post.visibility, post.lifecycleState, post.distribution.feedDistribution]).toEqual(["PUBLIC", "PUBLISHED", "MAIN_FEED"]);
    expect(post.content).toBeUndefined();
  });

  it("sends a teaser with an article card for the original", async () => {
    const li = fakeLinkedin();
    const teaser = { title: "On autumn", description: "Why the season reads as an ending.", url: "https://notes.example.org/essays/on-autumn/" };
    await publish_copy(job({ form: "teaser", teaser, parts: [{ text: `On autumn\n\nWhy the season reads as an ending.\n\n${teaser.url}`, links: [teaser.url] }] }));
    expect([...li.posts.values()][0].content).toEqual({ article: { source: teaser.url, title: "On autumn", description: "Why the season reads as an ending." } });
  });

  it("leaves the card's description out when the page has none", async () => {
    const li = fakeLinkedin();
    const teaser = { title: "On autumn", description: "", url: "https://notes.example.org/essays/on-autumn/" };
    await publish_copy(job({ form: "teaser", teaser, parts: [{ text: `On autumn\n\n${teaser.url}`, links: [teaser.url] }] }));
    expect([...li.posts.values()][0].content).toEqual({ article: { source: teaser.url, title: "On autumn" } });
  });

  it("names what kind of refusal each answer is", async () => {
    for (const [status, cause] of [[401, "auth"], [403, "auth"], [422, "content"], [400, "content"], [429, "rate"]] as const) {
      fakeLinkedin({ failWith: status });
      expect((await publish_copy(job())).copy?.refused?.cause, String(status)).toBe(cause);
    }
  });

  it("without a token, opens LinkedIn's composer filled with the post, and waits for the author", async () => {
    const li = fakeLinkedin();
    secrets.access_token = null;
    const text = "Autumn's first hotpot (by the river) #food https://example.org/a_b";
    const open_url = `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`;
    let close!: () => void;
    panel.closed = new Promise((resolve) => { close = () => resolve({ type: "user" }); });
    let settled = false;
    const sent = publish_copy(job()).then((r) => { settled = true; return r; });
    await new Promise((r) => setTimeout(r, 10));
    expect(panel.opened).toEqual([open_url]);
    expect(panel.waits).toEqual(["post in LinkedIn"]);
    expect(settled).toBe(false);
    close();
    expect(await sent).toEqual({ success: true, copy: { handoff: { text, open_url } } });
    expect(li.calls).toEqual([]);
  });

  it("refuses, opening nothing, when the token cannot be read", async () => {
    vi.mocked(getSecret).mockRejectedValueOnce(new Error("keychain locked"));
    const r = await publish_copy(job());
    expect(r.copy?.refused?.cause).toBe("network");
    expect(panel.opened).toEqual([]);
  });

  it("without a token, hands a teaser to the composer with the page's address for its card", async () => {
    secrets.access_token = null;
    const text = "On rivers\n\nA walk.\n\nhttps://notes.example.org/notes/a/";
    const r = await publish_copy(job({ form: "teaser", parts: [{ text, links: ["https://notes.example.org/notes/a/"] }], teaser: { title: "On rivers", description: "A walk.", url: "https://notes.example.org/notes/a/" } }));
    expect(r.copy?.handoff?.open_url).toBe(`https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`);
  });

  it("sends the token nowhere but LinkedIn or a local test server", async () => {
    const li = fakeLinkedin();
    expect((await publish_copy(job({ config: { api: "https://api.example.net" } }))).copy?.refused?.cause).toBe("auth");
    expect(li.calls).toEqual([]);
  });

  it("answers a failure before anything is posted as a refusal, so the copy is sent again", async () => {
    const li = fakeLinkedin({ userinfo: 503 });
    expect((await publish_copy(job())).copy?.refused?.cause).toBe("network");
    expect(li.posts.size).toBe(0);
  });

  it("throws when the post may exist but its id is unknown", async () => {
    fakeLinkedin({ noId: true });
    await expect(publish_copy(job())).rejects.toThrow(/did not say its id/);
    fakeLinkedin({ failWith: 500 });
    await expect(publish_copy(job())).rejects.toThrow();
  });
});

describe("update_copy", () => {
  it("edits the copy's text in place and keeps its address", async () => {
    const li = fakeLinkedin();
    const posted = (await publish_copy(job())).copy!;
    const r = await update_copy(job({ op: "update", parts: [{ text: "Edited (twice) #food", links: [] }], previous: { id: posted.id!, url: posted.url!, parts: [] } }));
    expect(r.copy).toEqual({ id: posted.id, url: posted.url, parts: [] });
    expect(li.posts.get(posted.id!).text).toBe("Edited (twice) #food");
  });

  it("refuses an edit that names no copy", async () => {
    fakeLinkedin();
    const r = await update_copy(job({ op: "update", parts: [{ text: "Edited", links: [] }], previous: null }));
    expect(r.success).toBe(false);
    expect(r.copy?.refused?.message).toMatch(/no copy to edit/);
  });
});

describe("delete_copy", () => {
  it("removes the copy", async () => {
    const li = fakeLinkedin();
    const posted = (await publish_copy(job())).copy!;
    expect((await delete_copy(job({ op: "delete", previous: { id: posted.id!, url: posted.url!, parts: [] } }))).success).toBe(true);
    expect(li.posts.size).toBe(0);
    expect(li.calls.at(-1)).toBe(`DELETE /rest/posts/${encodeURIComponent(posted.id!)} DELETE`);
  });

  it("has nothing to remove when the delete names no copy", async () => {
    const li = fakeLinkedin();
    expect((await delete_copy(job({ op: "delete", previous: null }))).success).toBe(true);
    expect(li.calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
  });
});

describe("an article", () => {
  it("published again fills its draft in the editor again, without the API", async () => {
    const li = fakeLinkedin();
    secrets.access_token = null;
    const previous = { id: "75", url: "https://www.linkedin.com/article/edit/75/", parts: [] };
    const titles: unknown[] = [];
    site.fill = async (f) => {
      expect(f.editor).toMatchObject({ at: ["https://www.linkedin.com/article/"] });
      titles.push((f as { title?: string }).title);
      return { result: "filled", placed: 1, missing: [], url: previous.url };
    };
    const r = await update_copy(job({ op: "update", form: "long", parts: [], article: { title: "On rivers", html: "<p>New.</p>" }, previous }));
    expect(r).toEqual({ success: true, copy: { handoff: { text: "", open_url: previous.url, id: "75" } } });
    expect([panel.opened, titles, li.calls]).toEqual([[previous.url], ["On rivers"], []]);
  });

  describe("published again to a draft it cannot fill", () => {
    const previous = { id: "75", url: "https://www.linkedin.com/article/edit/75/", parts: [] };
    const again = () => update_copy(job({ op: "update", form: "long", parts: [], article: { title: "On rivers", html: "<p>New.</p>" }, previous }));

    it("says a draft whose page shows no editor is gone", async () => {
      fakeLinkedin();
      site.fill = async () => ({ result: "no-editor", placed: 0, missing: [], url: previous.url });
      expect(await again()).toEqual({ success: true, copy: { absent: true } });
    }, 20000);

    it("forgets what it noted of a draft it says is gone", async () => {
      fakeLinkedin();
      site.files["drafts.json"] = JSON.stringify({ "75": { cover: "abc" }, "76": { cover: "def" } });
      site.fill = async () => ({ result: "no-editor", placed: 0, missing: [], url: previous.url });
      expect(await again()).toEqual({ success: true, copy: { absent: true } });
      expect(JSON.parse(site.files["drafts.json"])).toEqual({ "76": { cover: "def" } });
    }, 20000);

    it("leaves the draft as it was when the fill throws", async () => {
      fakeLinkedin();
      site.fill = async () => {
        throw new Error("the panel went away");
      };
      expect(await again()).toMatchObject({ success: false, message: "LinkedIn: the draft could not be filled again and is as it was" });
    });

    it("leaves the draft as it was when the author shut the panel first", async () => {
      fakeLinkedin();
      site.fill = async () => {
        panel.on["browser-closed"]?.();
        return { result: "no-editor", placed: 0, missing: [], url: previous.url };
      };
      expect((await again()).copy).not.toEqual({ absent: true });
    }, 20000);

    it("writes a fresh article when the draft's editor will not empty, and leaves that draft alone", async () => {
      fakeLinkedin();
      const fresh = "https://www.linkedin.com/article/edit/80/";
      site.files["drafts.json"] = JSON.stringify({ "75": { cover: "abc" } });
      let fills = 0;
      site.fill = async () => {
        // LinkedIn's editor keeps the old body through moss's delete.
        if (++fills === 1) return { result: "refused", why: "not-cleared", placed: 0, missing: [], url: previous.url };
        return { result: "filled", placed: 0, missing: [], url: (site.at = fresh) };
      };
      expect(await again()).toEqual({ success: true, copy: { handoff: { text: "", open_url: fresh, id: "80" } } });
      expect(panel.opened).toEqual([previous.url, "https://www.linkedin.com/article/new/"]);
      expect(JSON.parse(site.files["drafts.json"])).toEqual({});
    }, 20000);
  });

  it("is shown to copy, then LinkedIn's article editor opens; the API is not called", async () => {
    const li = fakeLinkedin();
    const sent = publish_copy(job({ form: "long", parts: [], article: { title: "On rivers", html: "<p>Long.</p>" } }));
    await new Promise((r) => setTimeout(r, 10));
    expect(panel.pages[0]).toContain("Copy and open LinkedIn");
    expect(panel.waits).toEqual(["paste and publish the article in LinkedIn"]);
    panel.on["article-handoff:copied"]();
    const editor = "https://www.linkedin.com/article/new/";
    expect(await sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: editor } } });
    expect(panel.opened).toEqual([editor]);
    expect(li.calls).toEqual([]);
  });

  it.each(["no-editor", "filled"])("leaves no file in the site folder: %s", async (result) => {
    fakeLinkedin();
    site.fill = async () => ({ result, placed: 0, missing: [], url: (site.at = "https://www.linkedin.com/article/edit/7/") });
    const sent = publish_copy(job({ form: "long", parts: [], article: { title: "On rivers", html: "<p>Long.</p>" } }));
    if (result === "no-editor") {
      for (let i = 0; i < 400 && !panel.pages.length; i++) await new Promise((r) => setTimeout(r, 10));
      expect(panel.pages[0]).toContain("Copy and open LinkedIn");
      panel.on["article-handoff:copied"]();
    }
    expect((await sent).success).toBe(true);
    expect(site.files).toEqual({});
  }, 20000);

  it("opens LinkedIn's sign-in, not the paste page, when the editor shows no sign-in while the jar still holds a session", async () => {
    fakeLinkedin();
    site.jar = () => signedIn();
    site.fill = async () => ({ result: "no-editor", placed: 0, missing: [], url: (site.at = "https://www.linkedin.com/article/edit/7/") });
    const sent = publish_copy(job({ form: "long", parts: [], article: { title: "On rivers", html: "<p>Long.</p>" } }));
    for (let i = 0; i < 400 && !panel.pages.length; i++) await new Promise((r) => setTimeout(r, 10));
    expect(panel.opened).toContain(SIGN_IN);
    panel.on["article-handoff:copied"]?.();
    await sent;
  }, 20000);

  it("hands over each picture in the text as a file with its bytes, never as an <img> in the paste", async () => {
    fakeLinkedin();
    pictures["https://notes.example.org/river.png"] = "image/png";
    const jobs: { title?: string; parts: ({ html: string } | { picture: unknown })[] }[] = [];
    const draft = "https://www.linkedin.com/article/edit/7/";
    site.fill = async (f) => {
      jobs.push(f as never);
      // The title makes the draft, and the editor moves to its address.
      if (jobs.length === 1) site.at = draft;
      return { result: "filled", placed: 0, missing: [], url: draft };
    };
    const article = {
      title: "On rivers",
      html: "<p>Long.</p>",
      blocks: [{ html: "<p>Long.</p>" }, { picture: { url: "https://notes.example.org/river.png", alt: "A river" } }],
    };
    const r = await publish_copy(job({ form: "long", parts: [], article }));
    expect(jobs.map((j) => j.title)).toEqual(["On rivers", undefined]);
    expect(jobs[1].parts).toEqual([{ html: "<p>Long.</p>" }, { picture: { url: "https://notes.example.org/river.png", name: "river.png", type: "image/png", base64: "AQID" } }]);
    expect(r).toEqual({ success: true, copy: { handoff: { text: "", open_url: draft, id: "7" } } });
  }, 20000);

  it("names the pictures LinkedIn did not take, beside the draft it made", async () => {
    fakeLinkedin();
    const draft = "https://www.linkedin.com/article/edit/7/";
    const gif = "https://notes.example.org/loop.gif";
    let fills = 0;
    site.fill = async () => {
      if (++fills === 1) site.at = draft;
      return { result: "filled", placed: 1, missing: fills === 1 ? [] : [gif], url: draft };
    };
    const article = {
      title: "On rivers",
      html: "<p>Long.</p>",
      blocks: [{ picture: { url: "https://notes.example.org/river.png", alt: "" } }, { picture: { url: gif, alt: "" } }],
    };
    const r = await publish_copy(job({ form: "long", parts: [], article }));
    expect(r).toEqual({ success: true, copy: { handoff: { text: "", open_url: draft, id: "7", missing: [gif] } } });
  }, 20000);

  describe("with a cover", () => {
    const draft = "https://www.linkedin.com/article/edit/7/";
    const cover = "https://notes.example.org/covers/river.jpg";
    const article = { title: "On rivers", html: "<p>Long.</p>", cover };
    const send = async (answer: (f: { cover?: unknown }) => { cover?: "placed" | "missing" }) => {
      fakeLinkedin();
      pictures[cover] = "image/jpeg";
      const jobs: { title?: string; more?: boolean; cover?: { open: string; field: string; picture: { name: string; base64: string } } }[] = [];
      site.fill = async (f) => {
        jobs.push(f as never);
        if (jobs.length === 1) site.at = draft;
        return { result: "filled", placed: 0, missing: [], url: draft, ...answer(f as never) };
      };
      return { jobs, r: await publish_copy(job({ form: "long", parts: [], article })) };
    };

    it("is set through LinkedIn's own upload control with the body, after the title has made the draft, out of sight until then", async () => {
      const { jobs, r } = await send((f) => (f.cover ? { cover: "placed" } : {}));
      expect(panel.options).toEqual([{ reveal: "after-fill" }]);
      expect(jobs[0]).toMatchObject({ title: "On rivers", more: true });
      expect(jobs[0].cover).toBeUndefined();
      expect(jobs[1].more).toBeUndefined();
      expect(jobs[1].cover).toMatchObject({ open: "text:Upload from computer", field: "#media-editor-file-selector__file-input", picture: { name: "river.jpg", base64: "AQID" } });
      expect(r).toEqual({ success: true, copy: { handoff: { text: "", open_url: draft, id: "7" } } });
    }, 20000);

    it("sends the body's pictures as files through LinkedIn's own image control, which a pasted file only previews", async () => {
      const picture = "https://notes.example.org/media/bank.png";
      fakeLinkedin();
      pictures[picture] = "image/png";
      const jobs: { editor: { picture?: unknown }; parts?: { picture?: { name: string } }[] }[] = [];
      site.fill = async (f) => {
        jobs.push(f as never);
        if (jobs.length === 1) site.at = draft;
        return { result: "filled", placed: 1, missing: [], url: draft };
      };
      const blocks = [{ html: "<p>Long.</p>" }, { picture: { url: picture, alt: "" } }];
      await publish_copy(job({ form: "long", parts: [], article: { title: "On rivers", html: "<p>Long.</p>", blocks } }));
      const body = jobs[jobs.length - 1];
      expect(body.parts?.[1]).toMatchObject({ picture: { name: "bank.png" } });
      expect(body.editor.picture).toEqual({
        open: ".article-editor-toolbar .article-editor-toolbar__button-group:last-child button.scaffold-formatted-text-editor-icon-button",
        field: "#media-editor-file-selector__file-input",
        confirm: "text:Next",
        done: ".ProseMirror figure img, [data-test-article-editor-content-textbox] figure img",
      });
    }, 20000);

    it("that cannot be read is named missing, and LinkedIn's upload control is never opened for it", async () => {
      const unread = "https://notes.example.org/covers/gone.jpg";
      fakeLinkedin();
      const jobs: { cover?: unknown }[] = [];
      site.fill = async (f) => {
        jobs.push(f as never);
        site.at = draft;
        return { result: "filled", placed: 0, missing: [], url: draft };
      };
      const r = await publish_copy(job({ form: "long", parts: [], article: { ...article, cover: unread } }));
      expect(jobs.map((j) => j.cover)).toEqual([undefined, undefined]);
      expect(r.copy?.handoff?.missing).toEqual([unread]);
    }, 20000);

    it("names a GIF cover before the panel opens, and sends none", async () => {
      const { showToast } = await import("@symbiosis-lab/moss-api");
      fakeLinkedin();
      const gif = "https://notes.example.org/covers/spin.gif";
      const jobs: { cover?: unknown }[] = [];
      site.fill = async (f) => { jobs.push(f as never); return { result: "filled", placed: 0, missing: [], url: draft }; };
      await publish_copy(job({ form: "long", parts: [], article: { ...article, cover: gif } }));
      expect(showToast).toHaveBeenCalledWith({ message: "LinkedIn takes no GIF pictures: spin.gif", variant: "warning", persistent: true });
      expect(jobs.every((j) => !j.cover)).toBe(true);
    }, 20000);

    it("stays a hand-off of the draft the title made, even when the panel's close fails", async () => {
      const { r } = await send((f) => (f.cover ? { cover: "placed" } : {}));
      expect(r.success).toBe(true);
      panel.closed = Promise.reject(new Error("the panel went away"));
      panel.closed.catch(() => {});
      const again = await send((f) => (f.cover ? { cover: "placed" } : {}));
      expect(again.r).toEqual({ success: true, copy: { handoff: { text: "", open_url: draft, id: "7" } } });
    }, 40000);

    describe("in a draft sent again", () => {
      const previous = { id: "7", url: draft, parts: [] };
      const again = async (bytes: number[], answer: () => Promise<{ cover?: "placed" | "missing"; cover_kept?: boolean; missing?: string[] }> = async () => ({ cover: "placed", cover_kept: true })) => {
        vi.mocked(fetchUrl).mockResolvedValueOnce({ ok: true, contentType: "image/jpeg", body: new Uint8Array(bytes) } as never);
        site.fill = async () => ({ result: "filled", placed: 0, missing: [], url: draft, ...(await answer()) });
        return (await update_copy(job({ op: "update", form: "long", parts: [], article, previous }))).copy?.handoff?.missing;
      };

      it("is named once when the page's cover is another one than moss placed, also under the same address", async () => {
        await send((f) => (f.cover ? { cover: "placed" } : {}));
        expect(await again([1, 2, 3])).toBeUndefined();
        expect(await again([4, 5, 6])).toEqual([cover]);
        expect(await again([4, 5, 6])).toBeUndefined();
        expect(await again([7, 8, 9])).toEqual([cover]);
      }, 40000);

      it("is the person's when moss placed none, and is not named", async () => {
        fakeLinkedin();
        site.files["drafts.json"] = "{";
        expect(await again([4, 5, 6])).toBeUndefined();
      });

      it("still has the pictures it lacks named when what moss placed cannot be remembered", async () => {
        fakeLinkedin();
        vi.mocked(writePluginFile).mockRejectedValueOnce(new Error("no room"));
        expect(await again([1, 2, 3], async () => ({ cover: "placed", missing: ["river.png"] }))).toEqual(["river.png"]);
      });
    });

    it("is named missing when the editor did not take it, as a moss without the cover step answers", async () => {
      const { r } = await send(() => ({}));
      expect(r.copy?.handoff?.missing).toEqual([cover]);
    }, 20000);
  });

  it("is refused when the job carries none, and no empty post is made in its place", async () => {
    const li = fakeLinkedin();
    const r = await publish_copy(job({ form: "long", parts: [], article: null }));
    expect(r.copy?.refused?.cause).toBe("content");
    expect(panel.pages).toEqual([]);
    expect(li.calls).toEqual([]);
  });

  it("listed by its address is edited and removed on LinkedIn, not through the API", async () => {
    const li = fakeLinkedin();
    const listed = "https://www.linkedin.com/pulse/on-rivers-alex-abc123/";
    const previous = { id: listed, url: listed, parts: [] };
    const removed = await delete_copy(job({ op: "delete", previous }));
    expect(removed.success).toBe(false);
    expect(removed.copy?.refused).toEqual({ cause: "content", message: `remove it on LinkedIn: ${listed}` });
    const edited = await update_copy(job({ op: "update", previous }));
    expect(edited.copy?.refused).toEqual({ cause: "content", message: `edit it on LinkedIn: ${listed}` });
    expect(li.calls).toEqual([]);
  });
});

describe("login", () => {
  /** Runs `login` with the poll's clock advanced by hand, the panel open until `closed`. */
  async function signIn(steps: (tick: () => Promise<void>) => Promise<void>, closed: Promise<unknown> = new Promise(() => {})) {
    panel.closed = closed;
    vi.useFakeTimers();
    const done = login({});
    const tick = () => vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(0);
    await steps(tick);
    return done;
  }

  it("opens LinkedIn's own sign-in page in the panel, and records no member for a session signed in there, and sends LinkedIn nothing", async () => {
    site.files["config.json"] = JSON.stringify({ kept: 1 });
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([SIGN_IN]);
      expect(panel.waits).toEqual(["Sign in to LinkedIn in "]);
      await tick();
      expect(site.asked).toEqual([]);
      site.jar = () => signedIn();
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to LinkedIn" });
    expect(config()).toEqual({ kept: 1 });
    expect(site.asked).toEqual([]);
    expect(panel.closes).toBe(1);
    expect(site.tasks).toEqual(["Sign in to LinkedIn", "succeeded: Signed in to LinkedIn"]);
  });

  it("records a member already signed in without opening the panel", async () => {
    site.jar = () => signedIn();
    expect((await login({})).success).toBe(true);
    expect(panel.opened).toEqual([]);
    expect(config()).toEqual({ boundUserName: "ada-lovelace", boundUserId: "123456", boundUserHandle: "ada-lovelace" });
    expect(site.asked).toHaveLength(1);
  });

  it("opens the panel for a kept li_at whose JSESSIONID a restart dropped, and reads the member once LinkedIn issues a new one", async () => {
    site.jar = () => signedIn().filter((c) => c.name !== "JSESSIONID");
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([SIGN_IN]);
      await tick();
      expect(site.asked).toEqual([]);
      site.jar = () => signedIn();
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to LinkedIn as @ada-lovelace" });
    expect(site.asked).toHaveLength(1);
  });

  it("takes closing the panel as a dismissal, and records no member", async () => {
    let close!: () => void;
    const closed = new Promise((resolve) => { close = () => resolve({ type: "user" }); });
    const r = await signIn(async (tick) => {
      await tick();
      close();
      await tick();
    }, closed);
    expect(r).toEqual({ success: true, message: "Sign-in dismissed" });
    expect(site.files["config.json"]).toBeUndefined();
    expect(site.asked).toEqual([]);
    expect(site.tasks).toEqual(["Sign in to LinkedIn", "succeeded: Sign-in dismissed"]);
  });

  it("shows the member's name, with no @, when LinkedIn gives no public profile name, and stores no name when it gives neither", async () => {
    site.jar = () => signedIn();
    expect((await login({})).success).toBe(true);
    delete site.files["config.json"];
    site.me = { status: 200, body: { plainId: 123456, miniProfile: { firstName: "Ada", lastName: "Lovelace" } } };
    expect(await login({})).toEqual({ success: true, message: "Signed in to LinkedIn as Ada Lovelace" });
    expect(config()).toEqual({ boundUserName: "Ada Lovelace", boundUserId: "123456", boundUserHandle: "" });
    expect(await copy_account({ channel: "linkedin", config: config() })).toEqual({ success: true, copy: { account: "123456", name: "Ada Lovelace" } });
    delete site.files["config.json"];
    site.me = { status: 200, body: { plainId: 123456, miniProfile: {} } };
    expect((await login({})).success).toBe(true);
    expect(config()).toEqual({ boundUserId: "123456", boundUserHandle: "" });
  });

  it("signs in again as the member recorded, sending nothing to LinkedIn", async () => {
    site.jar = () => signedIn();
    expect((await login({})).success).toBe(true);
    site.asked = [];
    const r = await login({});
    expect(r).toEqual({ success: true, message: "Signed in to LinkedIn as @ada-lovelace" });
    expect(site.asked).toEqual([]);
  });

  it("never takes the member recorded for the session before as the next session's: a new li_at records none, and LinkedIn is not asked", async () => {
    site.files["config.json"] = JSON.stringify({ boundUserName: "old", boundUserId: "999", boundUserHandle: "old" });
    site.jar = () => signedIn();
    panel.closed = new Promise(() => {});
    const done = (async () => {
      vi.useFakeTimers();
      const d = login({}, true);
      await vi.advanceTimersByTimeAsync(2000);
      expect(panel.opened).toEqual([SIGN_IN]);
      site.jar = () => [{ name: "li_at", value: "AQEDAU" }, { name: "JSESSIONID", value: '"ajax:43"' }];
      await vi.advanceTimersByTimeAsync(2000);
      return d;
    })();
    expect(await done).toEqual({ success: true, message: "Signed in to LinkedIn" });
    expect(config()).toEqual({});
    expect(site.asked).toEqual([]);
  });

  it("fails after one refused request, never asking again, and records nothing", async () => {
    site.jar = () => signedIn();
    site.me = { status: 999, body: {} };
    expect(await login({})).toEqual({ success: false, message: "Sign-in to LinkedIn failed: LinkedIn answered 999" });
    expect(site.asked).toHaveLength(1);
    expect(site.files["config.json"]).toBeUndefined();
  });

  it.each([401, 403])("opens the sign-in page again when LinkedIn answers %i for the session it finds", async (status) => {
    site.jar = () => signedIn();
    site.me = { status, body: {} };
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([SIGN_IN]);
      site.me = { status: 200, body: { plainId: 123456, miniProfile: { publicIdentifier: "ada-lovelace" } } };
      site.jar = () => [{ name: "li_at", value: "AQEDAU" }, { name: "JSESSIONID", value: '"ajax:43"' }];
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to LinkedIn" });
    expect(site.asked).toHaveLength(1);
    expect(config().boundUserId).toBeUndefined();
  });

  it("asks LinkedIn once about a refused li_at, however long the panel stays open, and waits for a new one", async () => {
    site.jar = () => signedIn();
    site.me = { status: 401, body: {} };
    const r = await signIn(async (tick) => {
      for (let i = 0; i < 15; i++) await tick();
      expect(site.files["config.json"]).toBeUndefined();
      expect(site.asked).toHaveLength(1);
      site.me = { status: 200, body: { plainId: 123456, miniProfile: { publicIdentifier: "ada-lovelace" } } };
      site.jar = () => [{ name: "li_at", value: "AQEDAU" }, { name: "JSESSIONID", value: '"ajax:43"' }];
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to LinkedIn" });
    expect(site.asked).toHaveLength(1);
    expect(config().boundUserId).toBeUndefined();
  });

});

describe("copy_account", () => {
  const query = (config: Record<string, unknown> = {}) => ({ channel: "linkedin", config });
  const fetched = vi.fn();
  beforeEach(() => { fetched.mockReset(); vi.stubGlobal("fetch", fetched); });

  it("fails, never signed out, where LinkedIn's session cannot be read", async () => {
    secrets.access_token = null;
    site.jar = () => null;
    const r = await copy_account(query({ boundUserId: "123456" }));
    expect(r.success).toBe(false);
    expect(r.copy?.signed_out).toBeUndefined();
  });

  it("is signed out when the session holds no sign-in and there is no access token", async () => {
    secrets.access_token = null;
    site.jar = () => [{ name: "bcookie", value: "v2" }];
    expect(await copy_account(query({ boundUserId: "123456", boundUserName: "ada-lovelace" }))).toEqual({ success: true, copy: { signed_out: true } });
  });

  it("leaves copies untied, not held, when an access token posts without a session", async () => {
    site.jar = () => [{ name: "bcookie", value: "v2" }];
    expect(await copy_account(query())).toEqual({ success: true, copy: {} });
  });

  it("leaves copies untied outside the app when an access token posts", async () => {
    site.jar = () => null;
    expect(await copy_account(query({ boundUserId: "123456" }))).toEqual({ success: true, copy: {} });
  });

  it("names the member recorded at sign-in, without asking LinkedIn, whatever session the panel holds", async () => {
    site.jar = () => signedIn();
    expect((await login({})).success).toBe(true);
    site.asked = [];
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "123456", name: "@ada-lovelace" } });
    site.jar = () => [{ name: "li_at", value: "AQEDAU" }, { name: "JSESSIONID", value: '"ajax:43"' }];
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "123456", name: "@ada-lovelace" } });
    expect(site.asked).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("fails when the session cannot be read, even with an access token", async () => {
    vi.mocked(getPluginCookie).mockRejectedValueOnce(new Error("no panel"));
    expect(await copy_account(query())).toEqual({ success: false, message: "LinkedIn's session could not be read: no panel" });
  });
});

describe("logout", () => {
  it("signs out through the plugin's global, as moss calls it, and leaves the settings alone", async () => {
    site.files = { "config.json": JSON.stringify({ boundUserId: "7", boundUserName: "ada" }) };
    expect(await LinkedinPlugin.logout()).toEqual({ success: true });
    expect(JSON.parse(site.files["config.json"])).toEqual({ boundUserId: "7", boundUserName: "ada" });
  });
});
