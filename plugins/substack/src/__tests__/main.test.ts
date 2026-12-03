import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string };
const panel = { pages: [] as string[], on: {} as Record<string, () => void>, opened: [] as string[], closes: 0, closed: Promise.resolve() as Promise<unknown>, waits: [] as string[] };
/** Substack's session in the panel's cookie jar: `jar()` is read on each look, null outside the app. */
const site = {
  jar: (): Cookie[] | null => [],
  profile: { status: 200, body: { id: 7, handle: "ada", name: "Ada", primaryPublication: { subdomain: "rivers", custom_domain: null } } as unknown },
  asked: [] as { url: string; headers: Record<string, string> }[],
  files: {} as Record<string, string>,
  tasks: [] as string[],
  draft: { status: 200, body: { id: 225658577 } as unknown },
  /** moss's fill; undefined is an app without it: the copy page. */
  fill: undefined as undefined | ((job: { title?: string }) => Promise<{ result: string; placed: number; missing: string[]; url: string }>),
  posted: [] as { url: string; body: unknown; cookie: string }[],
};
vi.mock("@symbiosis-lab/moss-api", () => ({
  get fillEditor() { return site.fill; },
  fetchUrl: undefined,
  httpPost: vi.fn(async (url: string, body: unknown, opts: { headers: Record<string, string> }) => {
    refuseUnlisted(manifest, url);
    site.posted.push({ url, body, cookie: opts.headers.cookie });
    return { status: site.draft.status, ok: site.draft.status < 300, text: () => JSON.stringify(site.draft.body) };
  }),
  openBrowser: vi.fn(async (url: string) => { panel.opened.push(url); return { closed: panel.closed }; }),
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
    const { status, body } = site.profile;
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
import SubstackPlugin, { copy_account, find_copy, login, makeDraft, publish_copy, update_copy, type CopyJob } from "../main";

const SIGN_IN = "https://substack.com/sign-in";
const PROFILE = "https://substack.com/api/v1/user/profile/self";
const signedIn = (): Cookie[] => [{ name: "substack.sid", value: "s%3Asid1" }, { name: "ab_testing_id", value: "x" }];
const config = () => JSON.parse(site.files["config.json"] ?? "{}");

const HOME = "https://rivers.substack.com";
const PAGE = "https://example.org/writing/on-rivers/";

function job(over: Partial<CopyJob> = {}): CopyJob {
  return { op: "publish", channel: "substack", post: { url: PAGE, title: "On rivers" }, form: "long", article: { title: "On rivers", html: "<p>Long.</p>" }, config: { publication: `${HOME}/` }, ...over };
}

const item = (canonical_url: string, body_html: string | null) => ({ canonical_url, body_html, slug: canonical_url.split("/").pop() });
const posts = (...items: object[]) => JSON.stringify({ posts: items, nextCursor: null });
const serve = (status: number, body = "") => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status < 400, status, json: async () => JSON.parse(body) })));

beforeEach(() => {
  vi.unstubAllGlobals();
  Object.assign(panel, { pages: [], on: {}, opened: [], closes: 0, closed: Promise.resolve(), waits: [] });
  Object.assign(site, { jar: () => [], profile: { status: 200, body: { id: 7, handle: "ada", name: "Ada", primaryPublication: { subdomain: "rivers", custom_domain: null } } }, asked: [], files: {}, tasks: [], fill: undefined });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("update_copy", () => {
  beforeEach(() => serve(404));

  it("fills the draft an earlier send left in the editor again, and makes no second draft", async () => {
    const previous = { id: "225", url: `${HOME}/publish/post/225` };
    const titles: unknown[] = [];
    site.fill = async (f) => { titles.push(f.title); return { result: "filled", placed: 1, missing: [], url: previous.url }; };
    expect(await update_copy(job({ op: "update", previous }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: previous.url, id: "225" } } });
    expect([panel.opened, titles]).toEqual([[previous.url], ["On rivers"]]);
  });

  it("leaves the draft's subtitle as the person has it when the page is sent again", async () => {
    const previous = { id: "225", url: `${HOME}/publish/post/225` };
    const article = { title: "On rivers", html: "<p>Long.</p>", description: "Where they begin" };
    const fills: object[] = [];
    site.jar = signedIn;
    site.fill = async (f) => { fills.push(f); return { result: "filled", placed: 0, missing: [], url: previous.url }; };
    for (const [op, send] of [["update", update_copy], ["publish", publish_copy]] as const) {
      site.posted = [];
      expect((await send(job({ op, previous, article }))).success).toBe(true);
      expect(site.posted).toEqual([]);
    }
    expect(fills).toHaveLength(1);
    expect(JSON.stringify(fills)).not.toContain("Where they begin");
  });

  it("puts nothing into an article Substack shows as published, nor into one it cannot tell of, and opens it", async () => {
    const previous = { id: "225", url: `${HOME}/publish/post/225` };
    site.fill = vi.fn();
    for (const answer of [[200, JSON.stringify({ post: { is_published: true, canonical_url: `${HOME}/p/on-rivers` } })], [503, ""], [200, "{}"]] as const) {
      serve(...answer);
      panel.opened = [];
      expect((await update_copy(job({ op: "update", previous }))).success).toBe(false);
      expect(panel.opened).toEqual([previous.url]);
      expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`${HOME}/api/v1/posts/by-id/225`);
    }
    expect(site.fill).not.toHaveBeenCalled();
  });

  it("leaves a published post as it is", async () => {
    const r = await update_copy(job({ op: "update", previous: { id: PAGE, url: PAGE } }));
    expect(r).toMatchObject({ success: false, copy: { refused: { cause: "locked" } } });
    expect(panel.opened).toEqual([]);
  });
});

describe("publish_copy", () => {
  it("shows the article to copy, then opens the publication's editor", async () => {
    const sent = publish_copy(job());
    await new Promise((r) => setTimeout(r, 10));
    expect(panel.pages[0]).toContain("Copy and open Substack");
    expect(panel.waits).toEqual(["paste and publish the article in Substack"]);
    expect(panel.opened).toEqual([]);
    panel.on["article-handoff:copied"]();
    expect(await sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: `${HOME}/publish/post` } } });
    expect(panel.opened).toEqual([`${HOME}/publish/post`]);
  });

  it("opens no editor when the panel is closed before copying", async () => {
    const sent = publish_copy(job());
    await new Promise((r) => setTimeout(r, 10));
    panel.on["browser-closed"]();
    expect(await sent).toEqual({ success: false, message: "Substack: nothing was put into the editor", copy: {} });
    expect(panel.opened).toEqual([]);
  });

  it("refuses without the publication's address, and says when one is not https", async () => {
    for (const publication of [undefined, "", "rivers"]) {
      expect((await publish_copy(job({ config: { publication } }))).copy?.refused).toEqual({ cause: "auth", message: "sign in to Substack first" });
    }
    expect((await publish_copy(job({ config: { publication: "http://rivers.substack.com" } }))).copy?.refused).toEqual({ cause: "auth", message: "your Substack's address must start with https://, not http://rivers.substack.com" });
    expect(panel.pages).toEqual([]);
  });

  it("refuses a job that carries no article", async () => {
    expect((await publish_copy(job({ article: null }))).copy?.refused?.cause).toBe("content");
    expect(panel.pages).toEqual([]);
  });
});

describe("find_copy", () => {
  const post = `${HOME}/p/on-rivers`;

  it("finds the post whose body links back to the page", async () => {
    serve(200, posts(item(`${HOME}/p/other`, `<p>See <a href="https://example.org/">home</a></p>`), item(post, `<p>Originally published on <a href="${PAGE.slice(0, -1)}">Example</a>.</p>`)));
    expect(await find_copy(job({ op: "find" }))).toEqual({ success: true, copy: { id: post, url: post } });
  });

  it("takes the oldest post that links back, over a later one that mentions the page", async () => {
    const link = `<p><a href="${PAGE}">the original</a></p>`;
    serve(200, posts(item(`${HOME}/p/a-year-on`, link), item(post, link)));
    expect((await find_copy(job({ op: "find" }))).copy?.url).toBe(post);
  });

  it("finds the post its draft became by the draft's id, however old", async () => {
    vi.stubGlobal("fetch", vi.fn(async (at: string) => ({ ok: true, status: 200, json: async () => (at.endsWith("/by-id/225") ? { post: { is_published: true, canonical_url: post } } : { posts: [] }) })));
    expect(await find_copy(job({ op: "find", previous: { id: "225", url: `${HOME}/publish/post/225` } }))).toEqual({ success: true, copy: { id: post, url: post } });
  });

  it("still finds the post by its link when Substack cannot answer for the draft's id", async () => {
    const listed = JSON.parse(posts(item(post, `<p><a href="${PAGE}">the original</a></p>`)));
    vi.stubGlobal("fetch", vi.fn(async (at: string) => (at.includes("/by-id/") ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => listed })));
    expect((await find_copy(job({ op: "find", previous: { id: "225", url: `${HOME}/publish/post/225` } }))).copy?.url).toBe(post);
  });

  it("keeps waiting when no listed post links back, or shows no body", async () => {
    serve(200, posts(item(`${HOME}/p/other`, `<p>On rivers, but about ${PAGE}</p>`), item(`${HOME}/p/paid`, null)));
    expect(await find_copy(job({ op: "find" }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: `${HOME}/publish/post` } } });
  });

  it("reads the latest posts from the substack.com address when the publication has its own domain", async () => {
    serve(200, posts());
    await find_copy(job({ op: "find", config: { publication: "https://rivers.example.org", substack_address: HOME } }));
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`${HOME}/api/v1/posts?limit=20`);
  });

  it("says nothing is known when the posts cannot be read", async () => {
    serve(503);
    await expect(find_copy(job({ op: "find" }))).rejects.toThrow("503");
    serve(200, "<html>Sign in</html>");
    await expect(find_copy(job({ op: "find" }))).rejects.toThrow("lists no posts");
    serve(200, "{}");
    await expect(find_copy(job({ op: "find" }))).rejects.toThrow("lists no posts");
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

  it("opens Substack's own sign-in page in the panel, and shows the account's handle once signed in", async () => {
    site.files["config.json"] = JSON.stringify({ publication: HOME });
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([SIGN_IN]);
      expect(panel.waits).toEqual(["Sign in to Substack in "]);
      await tick();
      expect(site.asked).toEqual([]);
      site.jar = () => signedIn();
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to Substack as @ada" });
    expect(config()).toEqual({ publication: HOME, boundUserName: "ada", boundUserId: "7", substack_address: HOME });
    expect(site.asked).toEqual([{ url: PROFILE, headers: expect.objectContaining({ cookie: "substack.sid=s%3Asid1" }) }]);
    expect(panel.closes).toBe(1);
    expect(site.tasks).toEqual(["Sign in to Substack", "succeeded: Signed in to Substack as @ada"]);
  });

  it("records an account already signed in without opening the panel", async () => {
    site.jar = () => signedIn();
    expect(await login({})).toEqual({ success: true, message: "Signed in to Substack as @ada" });
    expect(panel.opened).toEqual([]);
    expect(config()).toEqual({ boundUserName: "ada", boundUserId: "7", publication: HOME, substack_address: HOME });
    expect(site.asked).toHaveLength(1);
  });

  it.each([401, 403])("opens the sign-in page again when Substack answers %i for the session it finds", async (status) => {
    site.jar = () => signedIn();
    site.profile = { status, body: {} };
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([SIGN_IN]);
      site.profile = { status: 200, body: { id: 7, handle: "ada", primaryPublication: { subdomain: "rivers", custom_domain: null } } };
      site.jar = () => [{ name: "substack.sid", value: "s%3Asid2" }];
      await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to Substack as @ada" });
    expect(site.asked).toHaveLength(2);
  });

  it("keeps the panel open on an anonymous sid, asking Substack every 10 seconds until that same sid is signed in", async () => {
    site.jar = () => signedIn();
    site.profile = { status: 401, body: {} };
    const r = await signIn(async (tick) => {
      expect(panel.opened).toEqual([SIGN_IN]);
      for (let i = 0; i < 4; i++) await tick();
      expect(site.asked).toHaveLength(1);
      await tick();
      expect(site.asked).toHaveLength(2);
      expect(site.files["config.json"]).toBeUndefined();
      site.profile = { status: 200, body: { id: 7, handle: "ada", primaryPublication: { subdomain: "rivers", custom_domain: null } } };
      for (let i = 0; i < 5; i++) await tick();
    });
    expect(r).toEqual({ success: true, message: "Signed in to Substack as @ada" });
    expect(site.asked).toHaveLength(3);
    expect(new Set(site.asked.map((a: { headers: { cookie: string } }) => a.headers.cookie)).size).toBe(1);
  });

  it("takes closing the panel as a dismissal, and records no account", async () => {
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
    expect(site.tasks).toEqual(["Sign in to Substack", "succeeded: Sign-in dismissed"]);
  });

  it("stores no name when Substack's profile has no handle", async () => {
    site.jar = () => signedIn();
    site.profile = { status: 200, body: { id: 7, primaryPublication: { subdomain: "rivers" } } };
    expect((await login({})).success).toBe(true);
    expect(config()).toMatchObject({ boundUserId: "7" });
    expect(config()).not.toHaveProperty("boundUserName");
  });

  it("learns the publication's own domain, and its substack.com address for reading posts", async () => {
    site.jar = () => signedIn();
    site.profile = { status: 200, body: { id: 7, handle: "ada", primaryPublication: { subdomain: "rivers", custom_domain: "rivers.example.org" } } };
    expect((await login({})).success).toBe(true);
    expect(config()).toEqual({ boundUserName: "ada", boundUserId: "7", publication: "https://rivers.example.org", substack_address: HOME });
  });

  it("learns the substack.com address of the primary publication when it has no domain of its own", async () => {
    site.jar = () => signedIn();
    site.profile = { status: 200, body: { id: 7, handle: "ada", primaryPublication: null, publicationUsers: [{ is_primary: false, publication: { subdomain: "other" } }, { is_primary: true, publication: { subdomain: "rivers", custom_domain: null } }] } };
    expect((await login({})).success).toBe(true);
    expect(config()).toEqual({ boundUserName: "ada", boundUserId: "7", publication: HOME, substack_address: HOME });
  });

  it("keeps an address already set, and records no substack.com address for another publication", async () => {
    site.jar = () => signedIn();
    site.files["config.json"] = JSON.stringify({ publication: "https://notes.example.net" });
    expect((await login({})).success).toBe(true);
    expect(config()).toEqual({ publication: "https://notes.example.net", boundUserName: "ada", boundUserId: "7" });
  });

  it("fails in one sentence, recording nothing, when the account has no publication", async () => {
    site.jar = () => signedIn();
    site.profile = { status: 200, body: { id: 7, handle: "ada", primaryPublication: null, publicationUsers: [] } };
    expect(await login({})).toEqual({ success: false, message: "This Substack account has no publication yet." });
    expect(site.files["config.json"]).toBeUndefined();
  });

  it("fails, recording nothing, when Substack will not say which account it is", async () => {
    site.jar = () => signedIn();
    site.profile = { status: 500, body: {} };
    const r = await login({});
    expect(r).toEqual({ success: false, message: "Sign-in to Substack failed: Substack answered 500" });
    expect(site.files["config.json"]).toBeUndefined();
    expect(site.asked).toHaveLength(1);
  });
});

describe("copy_account", () => {
  const query = (config: Record<string, unknown> = {}) => ({ channel: "substack", config });
  const fetched = vi.fn();
  beforeEach(() => { fetched.mockReset(); vi.stubGlobal("fetch", fetched); });

  it("fails, never signed out, where Substack's session cannot be read", async () => {
    site.jar = () => null;
    const r = await copy_account(query({ boundUserId: "7" }));
    expect(r.success).toBe(false);
    expect(r.copy?.signed_out).toBeUndefined();
  });

  it("is signed out when the session holds no sign-in", async () => {
    site.jar = () => [{ name: "ab_testing_id", value: "x" }];
    expect(await copy_account(query({ boundUserId: "7", boundUserName: "ada" }))).toEqual({ success: true, copy: { signed_out: true } });
  });

  it("names the account recorded at sign-in, without asking Substack, whatever session the panel holds", async () => {
    site.jar = () => signedIn();
    expect((await login({})).success).toBe(true);
    site.asked = [];
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "7", name: "@ada" } });
    site.jar = () => [{ name: "substack.sid", value: "s%3Asid2" }];
    expect(await copy_account(query(config()))).toEqual({ success: true, copy: { account: "7", name: "@ada" } });
    expect(site.asked).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("makeDraft", () => {
  const draftJob = (config: Record<string, unknown>) => ({ op: "publish" as const, channel: "substack", post: { url: "https://site.example/p", title: "On rivers" }, form: "long" as const, article: { title: "On rivers", html: "<p>x</p>" }, config });

  it("makes a title-only draft with the account's byline at the substack.com address, and answers its edit page", async () => {
    site.jar = () => [{ name: "substack.sid", value: "s1" }];
    site.posted = [];
    const d = await makeDraft(draftJob({ boundUserId: "7", substack_address: "https://rivers.substack.com" }), "https://rivers.example/publish/post");
    expect(d).toEqual({ id: "225658577", url: "https://rivers.substack.com/publish/post/225658577" });
    expect(site.posted).toEqual([{ url: "https://rivers.substack.com/api/v1/drafts", cookie: "substack.sid=s1", body: { draft_title: "On rivers", draft_bylines: [{ id: 7, is_guest: false }], type: "newsletter", audience: "everyone" } }]);
  });

  it("puts the page's description into the draft's subtitle, and nothing there without one", async () => {
    site.jar = () => [{ name: "substack.sid", value: "s1" }];
    const j = draftJob({ boundUserId: "7" });
    for (const [description, subtitle] of [[" Where they begin ", "Where they begin"], ["", undefined], [null, undefined]] as const) {
      site.posted = [];
      await makeDraft({ ...j, article: { ...j.article, description } }, `${HOME}/publish/post`);
      expect(site.posted.map((p) => (p.body as Record<string, unknown>).draft_subtitle)).toEqual([subtitle]);
    }
  });

  it("answers null when signed out, without asking Substack", async () => {
    site.jar = () => [];
    site.posted = [];
    expect(await makeDraft(draftJob({ boundUserId: "7" }), "https://rivers.substack.com/publish/post")).toBeNull();
    expect(site.posted).toEqual([]);
  });

  it("answers null when Substack has ended the session", async () => {
    site.jar = () => [{ name: "substack.sid", value: "old" }];
    site.draft = { status: 401, body: {} };
    expect(await makeDraft(draftJob({ boundUserId: "7" }), "https://rivers.substack.com/publish/post")).toBeNull();
    site.draft = { status: 200, body: { id: 225658577 } };
  });
});

describe("logout", () => {
  /** As moss calls it: through the plugin's global. */
  const logout = () => SubstackPlugin.logout();

  it("forgets the publication, so the next account's sign-in posts to its own", async () => {
    site.jar = () => signedIn();
    await login({});
    expect(config().publication).toBe(HOME);
    expect(await logout()).toEqual({ success: true });
    expect(config()).toEqual({ boundUserName: "ada", boundUserId: "7" });
    site.profile = { status: 200, body: { id: 8, handle: "bo", name: "Bo", primaryPublication: { subdomain: "lakes", custom_domain: null } } };
    await login({});
    expect(config().publication).toBe("https://lakes.substack.com");
  });

  it("leaves a folder that never signed in alone", async () => {
    expect(await logout()).toEqual({ success: true });
    expect(site.files).toEqual({});
  });
});
