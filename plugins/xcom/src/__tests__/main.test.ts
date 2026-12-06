import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string };
const panel = { pages: [] as string[], on: {} as Record<string, () => void>, opened: [] as string[], closes: 0, closed: Promise.resolve({ type: "user" }), app: true, waits: [] as string[], landed: undefined as string | undefined, taskRefused: undefined as string | undefined };
/** X's session in the panel's cookie jar: `jar()` is read on each look, null outside the app. */
const x = {
  jar: (): Cookie[] | null => [],
  settings: { status: 200, body: { screen_name: "alex" } as unknown },
  /** X's answer to the settings read, by the headers sent; `settings` when unset. */
  answer: undefined as undefined | ((headers: Record<string, string>) => { status: number; body: unknown }),
  asked: [] as { url: string; headers: Record<string, string> }[],
  files: {} as Record<string, string>,
  tasks: [] as string[],
  /** moss's fill, answering each call in turn; undefined is an app without it. */
  fill: undefined as undefined | ((job: { editor: { body: string; ready?: string } }) => Promise<{ result: string; placed: number; missing: string[]; url: string }>),
};
vi.mock("@symbiosis-lab/moss-api", () => ({
  get fillEditor() {
    const { fill } = x;
    return fill && (async (f: { editor: { body: string; ready?: string } }) => (f.editor.body === "body" ? { result: "filled", placed: 0, missing: [], url: panel.landed ?? panel.opened.at(-1) ?? "about:blank" } : fill(f)));
  },
  fetchUrl: undefined,
  showToast: vi.fn(async () => {}),
  httpPostMultipart: vi.fn(async () => { throw new Error("no upload in these tests"); }),
  openBrowser: vi.fn(async (url?: string) => {
    if (!panel.app) throw new Error("open_action_panel needs the moss app");
    if (url) panel.opened.push(url);
    return { closed: panel.closed };
  }),
  closeBrowser: vi.fn(async () => { panel.closes++; }),
  openBrowserWithHtml: vi.fn(async (html: string) => {
    if (!panel.app) throw new Error("set_action_panel_html needs the moss app");
    panel.pages.push(html);
  }),
  onEvent: vi.fn(async (name: string, handler: () => void) => { panel.on[name] = handler; return () => {}; }),
  startTask: vi.fn(async (label: string) => {
    if (panel.taskRefused) throw new Error(panel.taskRefused);
    x.tasks.push(label);
    return {
      awaiting: async (directive: string, venue: string) => { panel.waits.push(`${directive} in ${venue}`); },
      succeeded: async (m?: string) => { x.tasks.push(`succeeded: ${m ?? ""}`); },
      cancelled: async () => {},
      failed: async (m: string) => { x.tasks.push(`failed: ${m}`); },
    };
  }),
  getPluginCookie: vi.fn(async () => x.jar()),
  httpGet: vi.fn(async (url: string, opts: { headers: Record<string, string> }) => {
    refuseUnlisted(manifest, url);
    x.asked.push({ url, headers: opts.headers });
    const { status, body } = x.answer?.(opts.headers) ?? x.settings;
    return { status, ok: status < 300, text: () => JSON.stringify(body) };
  }),
  pluginFileExists: vi.fn(async (path: string) => path in x.files),
  readPluginFile: vi.fn(async (path: string) => {
    if (!(path in x.files)) throw new Error("not found");
    return x.files[path];
  }),
  writePluginFile: vi.fn(async (path: string, content: string) => { x.files[path] = content; }),
}));

import { readFileSync } from "node:fs";
import { refuseUnlisted } from "../../../manifest-hosts";
import manifest from "../../assets/manifest.json";
import XcomPlugin, { copy_account, find_copy, login, publish_copy, type CopyJob } from "../main";

const LOGIN = "https://x.com/i/flow/login";
const signedIn = (token = "tok"): Cookie[] => [
  { name: "auth_token", value: token },
  { name: "ct0", value: "csrf1" },
  { name: "twid", value: '"u%3D42"' },
  { name: "guest_id", value: "v1" },
];
const config = () => JSON.parse(x.files["config.json"] ?? "{}");

function job(over: Partial<CopyJob> = {}): CopyJob {
  return {
    op: "publish",
    channel: "xcom",
    idempotency_key: "0123456789abcdef0123456789abcdef",
    post: { url: "https://notes.example.org/notes/a/", source_path: "notes/a.md", title: "", lang: "en", date: "2026-11-06T14:32:00Z" },
    form: "short",
    parts: [{ text: "Autumn's first hotpot https://example.org/river", links: ["https://example.org/river"] }],
    config: {},
    ...over,
  };
}

const thread = [{ text: "One.", links: [] }, { text: "Two.", links: [] }, { text: "Three.", links: [] }];
const composer = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`;

beforeEach(() => {
  Object.assign(panel, { pages: [], on: {}, opened: [], closes: 0, closed: Promise.resolve({ type: "user" }), app: true, waits: [], landed: undefined, taskRefused: undefined });
  Object.assign(x, { jar: () => [], settings: { status: 200, body: { screen_name: "alex" } }, answer: undefined, asked: [], files: {}, tasks: [], fill: undefined });
  // X refusing its web calls, as for an account without Articles: the draft is left to the editor (web-draft.test.ts covers the calls).
  vi.stubGlobal("fetch", async () => new Response('{"errors":[{"message":"Forbidden"}]}', { status: 403 }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("publish_copy", () => {
  it("opens X's composer filled with the post, and waits for the author", async () => {
    let close!: () => void;
    panel.closed = new Promise((resolve) => { close = () => resolve({ type: "user" }); });
    let settled = false;
    const sent = publish_copy(job()).then((r) => { settled = true; return r; });
    await new Promise((r) => setTimeout(r, 10));
    expect(panel.opened).toEqual([composer("Autumn's first hotpot https://example.org/river")]);
    expect(panel.waits).toEqual(["post in X"]);
    expect(settled).toBe(false);
    close();
    expect(await sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: composer("Autumn's first hotpot https://example.org/river") } } });
  });

  it("hands back a thread's later parts to add as replies", async () => {
    const r = await publish_copy(job({ form: "thread", parts: thread }));
    expect(panel.opened).toEqual([composer("One.")]);
    expect(r.copy?.handoff).toEqual({ text: "Two.\n\nThree.", open_url: composer("One.") });
  });

  it("gives the composer's address when there is no app to open it in", async () => {
    panel.app = false;
    const r = await publish_copy(job());
    expect(r.copy?.handoff?.open_url).toBe(composer("Autumn's first hotpot https://example.org/river"));
  });

  it("refuses a copy with no text, and opens nothing", async () => {
    const r = await publish_copy(job({ parts: [] }));
    expect(r.copy?.refused?.cause).toBe("content");
    expect(panel.opened).toEqual([]);
  });
});

describe("find_copy", () => {
  it("answers that a handed-off copy still waits in the composer, without opening it again", async () => {
    expect(await find_copy(job({ op: "find", form: "thread", parts: thread }))).toEqual({ success: true, copy: { handoff: { text: "Two.\n\nThree.", open_url: composer("One.") } } });
    expect(panel.opened).toEqual([]);
  });

  it("says nothing is known when the copy's text is gone", async () => {
    for (const parts of [undefined, []]) {
      const r = await find_copy(job({ op: "find", form: undefined, parts }));
      expect(r.success).toBe(false);
      expect(r.copy).toBeUndefined();
    }
  });
});

describe("an article", () => {
  const article = { title: "On rivers", html: "<h1>On rivers</h1><p>Long.</p>" };
  const editor = "https://x.com/compose/articles?action=create";

  it("is shown to copy, then X's article editor opens", async () => {
    const sent = publish_copy(job({ form: "long", parts: [], article }));
    await new Promise((r) => setTimeout(r, 10));
    expect(panel.pages).toHaveLength(1);
    expect(panel.pages[0]).toContain("Copy and open X");
    expect(panel.waits).toEqual(["paste and publish the article in X"]);
    expect(panel.opened).toEqual([]);
    panel.on["article-handoff:copied"]();
    expect(await sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: editor } } });
    expect(panel.opened).toEqual([editor]);
  });

  it("goes as its title, description and address in X's composer where X shows its missing page for the editor", async () => {
    // The editor's wait ends at X's missing page; the look that follows finds it there.
    x.jar = () => signedIn();
    x.fill = async (f) => ({ result: f.editor.body === '[data-testid="error-detail"]' ? "filled" : "no-editor", placed: 0, missing: [], url: editor });
    const described = { ...article, description: "Where they go." };
    const text = "On rivers\n\nWhere they go.\n\nhttps://notes.example.org/notes/a/";
    expect(await publish_copy(job({ form: "long", parts: [], article: described }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: composer(text) } } });
    expect(panel.opened).toEqual([editor, composer(text)]);
    expect(panel.pages).toEqual([]);
  });

  it("leaves out a description that does not fit X's 280, counted as X counts", async () => {
    x.fill = async (f) => ({ result: f.editor.body === '[data-testid="error-detail"]' ? "filled" : "no-editor", placed: 0, missing: [], url: editor });
    const described = { ...article, description: "河".repeat(130) };
    const r = await publish_copy(job({ form: "long", parts: [], article: described }));
    expect(r.copy?.handoff?.open_url).toBe(composer("On rivers\n\nhttps://notes.example.org/notes/a/"));
  });

  it("waits to be listed under syndicated:", async () => {
    expect(await find_copy(job({ op: "find", form: "long", parts: [], article }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: editor } } });
  });

  it("fails with the cause when the panel cannot open, never as a draft saved", async () => {
    x.fill = async () => ({ result: "filled", placed: 1, missing: [], url: "https://x.com/compose/articles/edit/9" });
    panel.app = false;
    const r = await publish_copy(job({ form: "long", parts: [], article }));
    expect(r).toEqual({ success: false, message: "X's editor did not open: open_action_panel needs the moss app", copy: {} });
  });

  it("fails with the cause when moss refuses the task the panel waits under", async () => {
    x.fill = async () => ({ result: "filled", placed: 1, missing: [], url: "https://x.com/compose/articles/edit/9" });
    x.jar = () => signedIn();
    panel.taskRefused = "another task holds the panel";
    const r = await publish_copy(job({ form: "long", parts: [], article }));
    expect(r.success).toBe(false);
    expect(r.message).toBe("X's editor did not open: another task holds the panel");
    expect(panel.opened).toEqual([]);
  });

  it("fills the editor itself when the session has no ct0, without calling X's web API", async () => {
    let called = 0;
    vi.stubGlobal("fetch", async () => { called++; return new Response("{}", { status: 200 }); });
    // Signed in, but the jar holds no CSRF token: X's write calls cannot be made.
    x.jar = () => signedIn().filter((c) => c.name !== "ct0");
    x.fill = async () => ({ result: "filled", placed: 1, missing: [], url: "https://x.com/compose/articles/edit/9" });
    const r = await publish_copy(job({ form: "long", parts: [], article }));
    expect(called).toBe(0);
    expect(r).toEqual({ success: true, copy: { handoff: { text: "", open_url: "https://x.com/compose/articles/edit/9", id: "9" } } });
  });

  it("names a GIF before the panel opens, since X's editor takes none", async () => {
    const { showToast } = await import("@symbiosis-lab/moss-api");
    x.jar = () => signedIn();
    x.fill = async () => ({ result: "filled", placed: 0, missing: [], url: "https://x.com/compose/articles/edit/9" });
    const blocks = [{ html: "<p>Long.</p>" }, { picture: { url: "https://notes.example.org/spin.gif", alt: "" } }];
    await publish_copy(job({ form: "long", parts: [], article: { ...article, blocks } }));
    expect(showToast).toHaveBeenCalledWith({ message: "X takes no GIF pictures: spin.gif", variant: "warning", persistent: true });
  });

  it("stays a hand-off when the panel cannot open a draft already on X", async () => {
    panel.taskRefused = "another task holds the panel";
    const previous = { id: "9", url: "https://x.com/compose/articles/edit/9" };
    const r = await publish_copy(job({ form: "long", parts: [], article, previous }));
    expect(r).toEqual({ success: true, copy: { handoff: { text: "", open_url: previous.url, id: "9" } } });
  });

  it("names the pictures the editor did not take", async () => {
    x.jar = () => signedIn();
    x.fill = async () => ({ result: "filled", placed: 1, missing: ["river.png"], url: "https://x.com/compose/articles/edit/9" });
    const r = await publish_copy(job({ form: "long", parts: [], article }));
    expect(r.copy?.handoff?.missing).toEqual(["river.png"]);
  });

  it("is refused when the job carries none, and nothing is posted in its place", async () => {
    const r = await publish_copy(job({ form: "long", parts: [], article: null }));
    expect(r.copy?.refused?.cause).toBe("content");
    expect(panel.pages).toEqual([]);
    expect(panel.opened).toEqual([]);
  });
});

describe("the Articles switch", () => {
  it("is gone from the manifest: no visible setting, no gate on the long form", () => {
    const manifest = JSON.parse(readFileSync(new URL("../../assets/manifest.json", import.meta.url), "utf8"));
    const channel = manifest.contributes.channel;
    expect(channel.setup?.settings ?? []).toEqual([]);
    expect(channel.syndication.long_setting).toBeUndefined();
    expect(channel.syndication.forms).toContain("long");
  });

  it("fills X's article editor, with no setting, where the account has Articles", async () => {
    const filled: { title?: string; editor: { body: string } }[] = [];
    x.fill = async (f: { title?: string; editor: { body: string } }) => {
      filled.push(f);
      return { result: "filled", placed: 1, missing: [], url: "https://x.com/compose/articles/edit/9" };
    };
    x.jar = () => signedIn();
    const article = { title: "On rivers", html: "<p>Long.</p>" };
    const r = await publish_copy(job({ form: "long", parts: [], article, config: {} }));
    expect(filled[0].title).toBe("On rivers");
    expect(filled[0].editor).toMatchObject({ at: ["https://x.com/compose/articles"] });
    expect(r.copy?.handoff?.open_url).toBe("https://x.com/compose/articles/edit/9");
    expect(panel.opened).toEqual(["https://x.com/compose/articles?action=create"]);
  });
});

describe("login", () => {
  /** Runs `login` with the poll's clock advanced by hand, the panel open until `closed`. */
  async function signIn(steps: (tick: () => Promise<void>) => Promise<void>, closed = new Promise<{ type: string }>(() => {})) {
    panel.closed = closed;
    vi.useFakeTimers();
    const done = login({});
    const tick = () => vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(0);
    await steps(tick);
    return done;
  }

  it("opens X's own sign-in page in the panel, and shows the account's name once signed in", async () => {
    x.files["config.json"] = JSON.stringify({ articles: true });
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([LOGIN]);
      expect(panel.waits).toEqual(["Sign in to X in "]);
      await tick();
      expect(x.files["config.json"]).toBe(JSON.stringify({ articles: true }));
      x.jar = () => signedIn();
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to X as @alex" });
    expect(config()).toEqual({ articles: true, boundUserName: "alex", boundUserId: "42" });
    expect(x.asked).toEqual([{
      url: "https://api.x.com/1.1/account/settings.json",
      headers: expect.objectContaining({ cookie: "auth_token=tok; ct0=csrf1", "x-csrf-token": "csrf1", authorization: expect.stringMatching(/^Bearer AAAA/) }),
    }]);
    expect(panel.closes).toBe(1);
    expect(x.tasks).toEqual(["Sign in to X", "succeeded: Signed in to X as @alex"]);
  });

  it("reads the @handle from X's page when the settings call gives no name", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 403, body: {} };
    panel.landed = "https://x.com/alex_w";
    // The fixture page: a signed-in tab bar whose profile link is /alex_w.
    x.fill = async (f) => ({ result: f.editor.body.includes('[data-testid="AppTabBar_Profile_Link"][href="/alex_w" i]') ? "filled" : "no-editor", placed: 0, missing: [], url: "https://x.com/alex_w" });
    vi.useFakeTimers();
    const done = login({});
    await vi.runAllTimersAsync();
    expect(await done).toEqual({ success: true, message: "Signed in to X as @alex_w" });
    expect(panel.opened).toEqual(["https://x.com/i/user/42"]);
    expect(config()).toEqual({ boundUserName: "alex_w", boundUserId: "42" });
    expect((await copy_account({ channel: "xcom", config: config() })).copy).toEqual({ account: "42", name: "@alex_w" });
  });

  it("reads the profile handle when the tab uses an absolute, decorated link", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 403, body: {} };
    const url = "https://x.com/alex_w/";
    panel.landed = url;
    x.fill = async (f) => ({
      result: f.editor.body.includes('[data-testid="AppTabBar_Profile_Link"][href^="https://x.com/alex_w?" i]') ? "filled" : "no-editor",
      placed: 0, missing: [], url,
    });
    vi.useFakeTimers();
    const done = login({});
    await vi.runAllTimersAsync();
    expect(await done).toEqual({ success: true, message: "Signed in to X as @alex_w" });
    expect(config()).toMatchObject({ boundUserName: "alex_w", boundUserId: "42" });
  });

  it("does not name the account if the panel navigates away before confirming its profile link", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 403, body: {} };
    panel.landed = "https://x.com/alex_w";
    x.fill = async () => ({ result: "filled", placed: 0, missing: [], url: "https://example.test/alex_w" });
    vi.useFakeTimers();
    const done = login({});
    await vi.runAllTimersAsync();
    expect((await done).success).toBe(true);
    expect(config()).toEqual({ boundUserId: "42" });
  });

  it("opens no window for a background sign-in, and records no name", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 403, body: {} };
    panel.landed = "https://x.com/alex_w";
    x.fill = async () => ({ result: "filled", placed: 0, missing: [], url: "" });
    vi.useFakeTimers();
    const done = login({ trigger: "background" });
    await vi.runAllTimersAsync();
    expect((await done).success).toBe(true);
    expect(panel.opened).toEqual([]);
    expect(config()).toEqual({ boundUserId: "42" });
  });

  it("records no name, never the id, when the page shows no profile link for the address it landed on", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 403, body: {} };
    panel.landed = "https://x.com/home";
    x.fill = async () => ({ result: "no-editor", placed: 0, missing: [], url: "" });
    vi.useFakeTimers();
    const done = login({});
    await vi.runAllTimersAsync();
    expect((await done).success).toBe(true);
    expect(config()).toEqual({ boundUserId: "42" });
  });

  it("records an account already signed in without opening the panel", async () => {
    x.jar = () => signedIn();
    const r = await login({});
    expect(r.success).toBe(true);
    expect(panel.opened).toEqual([]);
    expect(panel.closes).toBe(0);
    expect(config()).toEqual({ boundUserName: "alex", boundUserId: "42" });
  });

  it("takes closing the panel as a dismissal, and records no account", async () => {
    let close!: () => void;
    const closed = new Promise<{ type: string }>((resolve) => { close = () => resolve({ type: "user" }); });
    const r = await signIn(async (tick) => {
      await tick();
      close();
      await tick();
    }, closed);
    expect(r).toEqual({ success: true, message: "Sign-in dismissed" });
    expect(x.files["config.json"]).toBeUndefined();
    expect(x.tasks).toEqual(["Sign in to X", "succeeded: Sign-in dismissed"]);
  });

  it("records no name when X will not say it", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 500, body: {} };
    const r = await login({});
    expect(r.success).toBe(true);
    expect(config()).toEqual({ boundUserId: "42" });
  });

  it.each([401, 403])("records no name when X answers %i for the name after a sign-in in the panel", async (status) => {
    x.settings = { status, body: {} };
    const r = await signIn(async (tick) => {
      x.jar = () => signedIn();
      await tick();
      await tick();
      await tick();
    });
    expect(r.success).toBe(true);
    expect(config()).toEqual({ boundUserId: "42" });
    expect(panel.closes).toBe(1);
  });

  it("waits for X's CSRF token before reading the name", async () => {
    x.answer = (h) => (h["x-csrf-token"] === "csrf1" ? { status: 200, body: { screen_name: "alex" } } : { status: 403, body: { errors: [{ code: 353 }] } });
    const r = await signIn(async (tick) => {
      x.jar = () => signedIn().filter((c) => c.name !== "ct0");
      for (let i = 0; i < 4; i++) await tick();
      x.jar = () => signedIn();
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to X as @alex" });
    expect(config()).toEqual({ boundUserName: "alex", boundUserId: "42" });
  });

  it("reads the name again with the CSRF token x.com set after sign-in", async () => {
    x.answer = (h) => (h["x-csrf-token"] === "fresh" ? { status: 200, body: { screen_name: "alex" } } : { status: 403, body: { errors: [{ code: 353 }] } });
    const stale = () => signedIn().map((c) => (c.name === "ct0" ? { ...c, value: "stale" } : c));
    const r = await signIn(async (tick) => {
      x.jar = stale;
      await tick();
      x.jar = () => signedIn().map((c) => (c.name === "ct0" ? { ...c, value: "fresh" } : c));
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to X as @alex" });
    expect(config()).toEqual({ boundUserName: "alex", boundUserId: "42" });
  });

  it("records the account id, without asking for a sign-in again, when X refuses only the name read", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 403, body: {} };
    vi.useFakeTimers();
    const done = login({});
    await vi.runAllTimersAsync();
    const r = await done;
    expect(panel.opened).toEqual([]);
    expect(r.success).toBe(true);
    expect(config()).toEqual({ boundUserId: "42" });
  });

  it("asks for a new sign-in when X refuses the session the panel still holds, and waits for the new one", async () => {
    x.jar = () => signedIn("old");
    x.settings = { status: 401, body: {} };
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([LOGIN]);
      await tick();
      expect(x.files["config.json"]).toBeUndefined();
      x.settings = { status: 200, body: { screen_name: "alex" } };
      x.jar = () => signedIn("new");
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to X as @alex" });
    expect(config()).toEqual({ boundUserName: "alex", boundUserId: "42" });
  });

  it("asks X once about a refused cookie, however long the panel stays open", async () => {
    x.jar = () => signedIn("old");
    x.settings = { status: 401, body: {} };
    let close!: () => void;
    const closed = new Promise<{ type: string }>((resolve) => { close = () => resolve({ type: "user" }); });
    const r = await signIn(async (tick) => {
      for (let i = 0; i < 15; i++) await tick();
      expect(x.asked).toHaveLength(1);
      close();
      await tick();
    }, closed);
    expect(r).toEqual({ success: true, message: "Sign-in dismissed" });
    expect(x.files["config.json"]).toBeUndefined();
  });
});

describe("copy_account", () => {
  const query = (config: Record<string, unknown> = {}) => ({ channel: "xcom", config });

  it("fails, never signed out, where X's session cannot be read", async () => {
    x.jar = () => null;
    const r = await copy_account(query());
    expect(r.success).toBe(false);
    expect(r.copy?.signed_out).toBeUndefined();
  });

  it("is signed out when the session holds no sign-in", async () => {
    x.jar = () => [{ name: "guest_id", value: "v1" }];
    expect(await copy_account(query({ boundUserName: "alex" }))).toEqual({ success: true, copy: { signed_out: true } });
  });

  it("names the account recorded at sign-in, without asking X", async () => {
    x.jar = () => signedIn();
    expect((await login({})).success).toBe(true);
    const asked = x.asked.length;
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "42", name: "@alex" } });
    expect(x.asked).toHaveLength(asked);
  });

  /** A sign-in whose name read failed: config.json holds the id and no name. */
  async function unnamed() {
    x.jar = () => signedIn();
    x.settings = { status: 500, body: {} };
    expect((await login({})).success).toBe(true);
    x.settings = { status: 200, body: { screen_name: "alex" } };
    x.asked = [];
  }

  it("reads a name the sign-in could not, and keeps it", async () => {
    await unnamed();
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "42", name: "@alex" } });
    expect(config()).toMatchObject({ boundUserName: "alex", boundUserId: "42" });
    expect(config().nameTriedAt).toBeUndefined();
    expect(x.asked).toHaveLength(1);
  });

  it("recovers an existing sign-in's handle after X rotates its CSRF cookie", async () => {
    await unnamed();
    x.answer = (headers) => {
      if (headers["x-csrf-token"] === "fresh") return { status: 200, body: { screen_name: "alex" } };
      x.jar = () => signedIn().map((c) => c.name === "ct0" ? { ...c, value: "fresh" } : c);
      return { status: 403, body: {} };
    };
    vi.useFakeTimers();
    const checked = copy_account(query(config()));
    await vi.runAllTimersAsync();
    expect(await checked).toEqual({ success: true, copy: { account: "42", name: "@alex" } });
    expect(config()).toMatchObject({ boundUserName: "alex", boundUserId: "42" });
    expect(panel.opened).toEqual([]);
    expect(x.asked).toHaveLength(2);
  });

  it("does not keep a handle if the X session changes while the name request is in flight", async () => {
    await unnamed();
    x.answer = () => {
      x.jar = () => signedIn("new").map((c) => c.name === "twid" ? { ...c, value: "u%3D7" } : c);
      return { status: 200, body: { screen_name: "alex" } };
    };
    await copy_account(query(config()));
    expect(config().boundUserName).toBeUndefined();
  });

  it("logs why X would not say the name, and keeps it out of config.json", async () => {
    await unnamed();
    x.settings = { status: 403, body: {} };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await copy_account(query(config()));
    expect(warn).toHaveBeenCalledWith("X: no account name (X answered 403)");
    expect(config().nameError).toBeUndefined();
    warn.mockRestore();
  });

  it("asks X for the name at most once in ten minutes", async () => {
    await unnamed();
    x.settings = { status: 500, body: {} };
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "42", name: "42" } });
    x.settings = { status: 200, body: { screen_name: "alex" } };
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "42", name: "42" } });
    expect(x.asked).toHaveLength(1);
  });

  it("makes one read for calls that arrive together", async () => {
    await unnamed();
    const answers = await Promise.all([copy_account(query(config())), copy_account(query(config()))]);
    expect(answers.map((a) => a.copy?.name)).toEqual(["@alex", "@alex"]);
    expect(x.asked).toHaveLength(1);
  });

  it("takes a name equal to the id, as earlier versions stored it, as unread", async () => {
    x.jar = () => signedIn();
    x.files["config.json"] = JSON.stringify({ boundUserName: "42", boundUserId: "42" });
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "42", name: "@alex" } });
    expect(config()).toMatchObject({ boundUserName: "alex", boundUserId: "42" });
  });

  it("names the account twid names, never the recorded one, once another is signed in in the panel", async () => {
    x.jar = () => signedIn();
    const ada = { boundUserName: "ada", boundUserId: "7" };
    x.files["config.json"] = JSON.stringify(ada);
    for (let i = 0; i < 2; i++) expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "42", name: "@alex" } });
    expect(config()).toMatchObject(ada);
    expect(x.asked).toHaveLength(1);
  });

  it("asks at most once in ten minutes for another account's name", async () => {
    x.jar = () => signedIn();
    x.settings = { status: 500, body: {} };
    x.files["config.json"] = JSON.stringify({ boundUserName: "ada", boundUserId: "7" });
    for (let i = 0; i < 2; i++) expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "42" } });
    expect(x.asked).toHaveLength(1);
  });
});

describe("logout", () => {
  it("signs out through the plugin's global, as moss calls it, and leaves the settings alone", async () => {
    x.files = { "config.json": JSON.stringify({ boundUserId: "7", boundUserName: "ada" }) };
    expect(await XcomPlugin.logout()).toEqual({ success: true });
    expect(JSON.parse(x.files["config.json"])).toEqual({ boundUserId: "7", boundUserName: "ada" });
  });
});
