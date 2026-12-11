import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string };
const panel = { pages: [] as string[], on: {} as Record<string, () => void>, opened: [] as string[], closes: 0, closed: Promise.resolve() as Promise<unknown>, waits: [] as string[] };
/** Substack's session in the panel's cookie jar: `jar()` is read on each look, null outside the app. */
const COVER = "https://substack-post-media.s3.amazonaws.com/public/images/c0.jpeg";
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
  /** Substack's answer to a picture sent to it. */
  image: { status: 200, body: { id: 9, url: COVER } as unknown },
  picture: { ok: true, contentType: "image/jpeg", body: new Uint8Array([1, 2, 3]) },
  toasts: [] as string[],
  /** Substack's answer for the draft `DRAFT`, by the dashboard's call. */
  held: { status: 200, body: {} as unknown },
};
vi.mock("@symbiosis-lab/moss-api", () => ({
  get fillEditor() { return site.fill; },
  fetchUrl: vi.fn(async () => site.picture),
  showToast: vi.fn(async (t: { message: string }) => { site.toasts.push(t.message); }),
  httpPost: vi.fn(async (url: string, body: unknown, opts: { headers: Record<string, string> }) => {
    refuseUnlisted(manifest, url);
    site.posted.push({ url, body, cookie: opts.headers.cookie });
    const { status, body: answer } = url.endsWith("/api/v1/image") ? site.image : site.draft;
    return { status, ok: status < 300, text: () => JSON.stringify(answer) };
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
    const { status, body } = url === PROFILE ? site.profile : url === `${HOME}/api/v1/drafts/${DRAFT.id}` ? site.held : { status: 404, body: { error: "Not found" } };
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
const DRAFT = { id: "225", url: `${HOME}/publish/post/225` };
const held = (over: object = {}) => ({ status: 200, body: { id: 225, is_published: false, post_date: null, email_sent_at: null, postSchedules: [], draft_subtitle: "", cover_image: null, draft_body: null, ...over } });

function job(over: Partial<CopyJob> = {}): CopyJob {
  return { op: "publish", channel: "substack", post: { url: PAGE, title: "On rivers" }, form: "long", article: { title: "On rivers", html: "<p>Long.</p>" }, config: { publication: `${HOME}/` }, ...over };
}

const PAGED = { title: "On rivers", html: "<p>Long.</p>", description: "Where they begin", cover: "https://example.org/rivers.jpg" };

const item = (canonical_url: string, body_html: string | null) => ({ canonical_url, body_html, slug: canonical_url.split("/").pop() });
const posts = (...items: object[]) => JSON.stringify({ posts: items, nextCursor: null });
const serve = (status: number, body = "") => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status < 400, status, json: async () => JSON.parse(body) })));

beforeEach(() => {
  vi.unstubAllGlobals();
  Object.assign(panel, { pages: [], on: {}, opened: [], closes: 0, closed: Promise.resolve(), waits: [] });
  Object.assign(site, { jar: () => [], profile: { status: 200, body: { id: 7, handle: "ada", name: "Ada", primaryPublication: { subdomain: "rivers", custom_domain: null } } }, asked: [], files: {}, tasks: [], fill: undefined, held: held(), draft: { status: 200, body: { id: 225658577 } }, posted: [], toasts: [], image: { status: 200, body: { id: 9, url: COVER } }, picture: { ok: true, contentType: "image/jpeg", body: new Uint8Array([1, 2, 3]) } });
});

afterEach(() => {
  vi.useRealTimers();
});

const LIVE = `${HOME}/p/on-rivers`;
const NO_POST: [number, string] = [404, ""];
const OUT: [number, string] = [200, JSON.stringify({ post: { is_published: true, canonical_url: LIVE } })];
/** What Substack can answer for `DRAFT`, and for a public post under its id, that is not a draft. */
const UNTOLD: [string, object, [number, string]][] = [
  ["unpublished, with a date", { held: held({ post_date: "2026-12-05T09:00:00Z" }) }, NO_POST],
  ["unpublished, and was mailed", { held: held({ email_sent_at: "2026-12-05T09:00:00Z" }) }, NO_POST],
  ["unpublished, with no list of schedules", { held: held({ postSchedules: undefined }) }, NO_POST],
  ["a draft here and published there", { held: held({ postSchedules: undefined }) }, OUT],
  ["another post", { held: held({ id: 226 }) }, NO_POST],
  ["published, with no public post", { held: held({ is_published: true }) }, NO_POST],
  ["published, with a public post that cannot be read", { held: held({ is_published: true }) }, [503, ""]],
  ["published, with a public answer that has no post", { held: held({ is_published: true }) }, [200, "{}"]],
  ["of no known state", { held: held({ is_published: undefined }) }, NO_POST],
  ["refused to this session", { held: { status: 403, body: {} } }, NO_POST],
  ["not asked for, signed out", { jar: () => [] }, NO_POST],
];
const NOT_DRAFTS: typeof UNTOLD = [...UNTOLD, ["scheduled", { held: held({ postSchedules: [{ trigger_at: "2026-12-05T09:00:00Z" }] }) }, NO_POST], ["published", { held: held({ is_published: true }) }, OUT]];

describe("update_copy", () => {
  const previous = DRAFT;
  beforeEach(() => { serve(404); site.jar = signedIn; });

  it("fills the draft an earlier send left in the editor again, and makes no second draft", async () => {
    const titles: unknown[] = [];
    site.fill = async (f) => { titles.push(f.title); return { result: "filled", placed: 1, missing: [], url: previous.url }; };
    expect(await update_copy(job({ op: "update", previous }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: previous.url, id: "225" } } });
    expect([panel.opened, titles]).toEqual([[previous.url], ["On rivers"]]);
  });

  it.each(NOT_DRAFTS)("puts nothing into an article that is %s, and opens it", async (_, answer, live) => {
    Object.assign(site, { fill: vi.fn(), ...answer });
    serve(...live);
    expect((await update_copy(job({ op: "update", previous, article: PAGED }))).success).toBe(false);
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "PUT")).toEqual([]);
    expect(panel.opened).toEqual([previous.url]);
    expect(site.fill).not.toHaveBeenCalled();
    expect([site.posted, site.files]).toEqual([[], {}]);
  });

  it.each([["401", { held: { status: 401, body: {} } }], ["500", { held: { status: 500, body: {} } }], ["signed out", { jar: () => [] }]])("logs why a draft was not read: %s", async (why, answer) => {
    Object.assign(site, answer);
    site.fill = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await update_copy(job({ op: "update", previous }));
    expect(warn.mock.calls.flat().join()).toContain(`does not say where the draft stands (${why})`);
    warn.mockRestore();
  });

  it("leaves a published post as it is", async () => {
    const r = await update_copy(job({ op: "update", previous: { id: PAGE, url: PAGE } }));
    expect(r).toMatchObject({ success: false, copy: { refused: { cause: "locked" } } });
    expect(panel.opened).toEqual([]);
  });
});

/** A draft on Substack that keeps what is written into it. */
describe("a draft's subtitle and cover", () => {
  const previous = DRAFT;
  const puts: { url: string; body: Record<string, unknown>; cookie: string }[] = [];
  const now = () => { const { draft_subtitle, cover_image } = site.held.body as Record<string, unknown>; return [draft_subtitle, cover_image]; };
  const set = (over: object) => { site.held = held({ ...(site.held.body as object), ...over }); };
  const cover = (url: string) => { site.image = { status: 200, body: { id: 9, url } }; };
  /** What a PUT answers besides what it was sent. */
  let answers: (sent: object) => { status: number; body: object };
  const send = async (article: object = PAGED) => {
    const r = await update_copy(job({ op: "update", previous, article: article as CopyJob["article"] }));
    expect(r.success).toBe(true);
    return (r.copy as { handoff: { missing?: string[] } }).handoff.missing ?? [];
  };

  beforeEach(() => {
    puts.length = 0;
    site.jar = signedIn;
    site.fill = vi.fn(async () => ({ result: "filled", placed: 1, missing: [], url: previous.url }));
    answers = (sent) => ({ status: 200, body: sent });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: { method: string; body: string; headers: Record<string, string> }) => {
      refuseUnlisted(manifest, url);
      const body = JSON.parse(init.body);
      puts.push({ url: `${init.method} ${url}`, body, cookie: init.headers.cookie });
      const { status, body: over } = answers(body);
      if (status < 300) set(over);
      return { ok: status < 300, status, json: async () => (status < 300 ? site.held.body : over) };
    }));
  });

  it("are the page's in a draft that has neither, whoever made it", async () => {
    expect(await send()).toEqual([]);
    expect(now()).toEqual(["Where they begin", COVER]);
    expect(site.posted).toEqual([{ url: `${HOME}/api/v1/image`, body: { image: "data:image/jpeg;base64,AQID" }, cookie: "substack.sid=s%3Asid1" }]);
    expect(puts).toEqual([{ url: `PUT ${HOME}/api/v1/drafts/225`, body: { draft_subtitle: "Where they begin", cover_image: COVER }, cookie: "substack.sid=s%3Asid1" }]);
    expect(site.fill).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      editor: expect.objectContaining({ at: [`${HOME}/publish/`] }),
    }));
  });

  it("allows only the two known editor origins for a custom domain", async () => {
    const publication = "https://rivers.example";
    const r = await update_copy(job({ op: "update", previous, config: { publication, substack_address: HOME } }));
    expect(r.success).toBe(true);
    expect(site.fill).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      editor: expect.objectContaining({ at: [`${publication}/publish/`, `${HOME}/publish/`] }),
    }));
  });

  it("are the page's in a new draft, and follow it from there", async () => {
    site.draft = { status: 200, body: { id: 225 } };
    expect(await makeDraft(job({ article: PAGED }), `${HOME}/publish/post`)).toEqual({ ...previous, coverPlaced: true });
    expect(now()).toEqual(["Where they begin", COVER]);
    cover("https://cdn/2.jpeg");
    await send({ ...PAGED, description: "Where they end" });
    expect(now()).toEqual(["Where they end", "https://cdn/2.jpeg"]);
  });

  it("follow the page when it loses them, and are then the page's again", async () => {
    await send();
    await send({ title: "On rivers", html: "<p>Long.</p>" });
    expect(now()).toEqual(["", null]);
    await send();
    expect(now()).toEqual(["Where they begin", COVER]);
  });

  it("stay when the person had their own, on a page with or without any", async () => {
    set({ draft_subtitle: "Mine", cover_image: "https://cdn/mine.jpeg", draft_body: '{"src":"https://cdn/other.jpeg"}' });
    for (const article of [PAGED, { title: "On rivers", html: "<p>Long.</p>" }]) expect(await send(article)).toEqual([]);
    expect(now()).toEqual(["Mine", "https://cdn/mine.jpeg"]);
    expect([puts, site.posted]).toEqual([[], []]);
  });

  it.each([["changed", "Mine", "https://cdn/mine.jpeg"], ["emptied", "", null]])("stay when the person has %s what moss wrote", async (_, draft_subtitle, cover_image) => {
    await send();
    set({ draft_subtitle, cover_image });
    const log = vi.spyOn(console, "log");
    await send({ ...PAGED, description: "Where they end" });
    expect(now()).toEqual([draft_subtitle, cover_image]);
    expect(log.mock.calls.flat()).toEqual(["the draft's draft_subtitle was changed on Substack and stays", "the draft's cover_image was changed on Substack and stays"]);
    log.mockRestore();
  });

  it("are each judged alone", async () => {
    await send();
    set({ draft_subtitle: "Mine" });
    cover("https://cdn/2.jpeg");
    await send();
    expect(now()).toEqual(["Mine", "https://cdn/2.jpeg"]);
  });

  it("follow the page in a draft whose subtitle an older version wrote", async () => {
    set({ draft_subtitle: "Where they begin" });
    await send();
    await send({ ...PAGED, description: "Where they end" });
    expect(now()[0]).toBe("Where they end");
  });

  it("take the page's cover over the text's picture Substack chose by itself", async () => {
    set({ draft_body: '{"text":"100% of it","src":"https://substack-post-media.s3.amazonaws.com/public/images/a1.png"}', cover_image: "https://substackcdn.com/image/fetch/w_1200/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2Fa1.png" });
    await send();
    expect(now()[1]).toBe(COVER);
  });

  it("are left alone where Substack's answer does not have them", async () => {
    set({ draft_subtitle: undefined, cover_image: undefined });
    const log = vi.spyOn(console, "log");
    await send();
    expect([puts, site.posted]).toEqual([[], []]);
    expect(log.mock.calls.flat()).toEqual(["Substack's answer has no draft_subtitle, so it is left alone", "Substack's answer has no cover_image, so it is left alone"]);
    log.mockRestore();
  });

  it.each([
    ["Substack refuses the picture", () => { site.image = { status: 413, body: {} }; }, "Where they begin"],
    ["Substack answers no address for it", () => { site.image = { status: 200, body: {} }; }, "Where they begin"],
    ["the site does not give it", () => { site.picture = { ...site.picture, ok: false }; }, "Where they begin"],
    ["Substack leaves it out of the draft", () => { answers = (sent) => ({ status: 200, body: { ...sent, cover_image: null } }); }, "Where they begin"],
    ["Substack refuses to write the draft", () => { answers = () => ({ status: 400, body: {} }); }, ""],
  ])("name the cover missing, with the text in, when %s", async (_, break_, subtitle) => {
    break_();
    expect(await send()).toEqual([PAGED.cover]);
    expect(now()).toEqual([subtitle, null]);
    expect(site.fill).toHaveBeenCalledOnce();
  });

  it("cannot cost the new draft, whatever Substack or the record answers", async () => {
    site.draft = { status: 200, body: { id: 225 } };
    site.files["drafts.json"] = "{";
    answers = () => ({ status: 500, body: {} });
    expect(await makeDraft(job({ article: PAGED }), `${HOME}/publish/post`)).toEqual({ ...previous, coverPlaced: false });
  });

  it("name a cover of a kind Substack does not take before anything opens, and keep the one there", async () => {
    await send();
    site.toasts = [];
    await send({ ...PAGED, cover: "https://example.org/rivers.avif" });
    expect(site.toasts).toEqual(["Substack takes no AVIF pictures: rivers.avif"]);
    expect(now()[1]).toBe(COVER);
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
  const post = LIVE;

  it("finds the post whose body links back to the page", async () => {
    serve(200, posts(item(`${HOME}/p/other`, `<p>See <a href="https://example.org/">home</a></p>`), item(post, `<p>Originally published on <a href="${PAGE.slice(0, -1)}">Example</a>.</p>`)));
    expect(await find_copy(job({ op: "find" }))).toEqual({ success: true, copy: { id: post, url: post } });
  });

  it("takes the oldest post that links back, over a later one that mentions the page", async () => {
    const link = `<p><a href="${PAGE}">the original</a></p>`;
    serve(200, posts(item(`${HOME}/p/a-year-on`, link), item(post, link)));
    expect((await find_copy(job({ op: "find" }))).copy?.url).toBe(post);
  });

  describe("for a draft", () => {
    const ask = () => find_copy(job({ op: "find", previous: DRAFT }));
    beforeEach(() => { serve(404); site.jar = signedIn; });

    it("says it is a draft, asked by its id with the panel's session", async () => {
      expect(await ask()).toEqual({ success: true, copy: { draft: true, handoff: { text: "", open_url: DRAFT.url, id: "225" } } });
      expect(site.asked).toEqual([{ url: `${HOME}/api/v1/drafts/225`, headers: { cookie: "substack.sid=s%3Asid1", accept: "application/json" } }]);
    });

    it("says it is scheduled, and not a draft", async () => {
      site.held = held({ postSchedules: [{ trigger_at: "2026-12-05T09:00:00Z" }] });
      expect(await ask()).toEqual({ success: true, copy: { handoff: { text: "", open_url: DRAFT.url, id: "225", scheduled: true } } });
    });

    it.each([["signed in", signedIn], ["signed out", () => []]])("finds the post it became by the same id, %s", async (_, jar) => {
      Object.assign(site, { jar, held: held({ is_published: true }) });
      serve(...OUT);
      expect(await ask()).toEqual({ success: true, copy: { id: LIVE, url: LIVE } });
      expect(vi.mocked(fetch).mock.calls).toEqual([[`${HOME}/api/v1/posts/by-id/225`]]);
    });

    it.each(UNTOLD)("says nothing of one that is %s", async (_, answer, live) => {
      Object.assign(site, answer);
      serve(...live);
      await expect(ask()).rejects.toThrow();
    });

    it("says a draft deleted on Substack is gone, so a new one can be made", async () => {
      site.held = { status: 404, body: {} };
      serve(...NO_POST);
      expect(await ask()).toEqual({ success: true, copy: { absent: true } });
    });

    it.each([["unpublished", [200, JSON.stringify({ post: { is_published: false, canonical_url: LIVE } })]], ["unreadable", [503, ""]]] as [string, [number, string]][])("says nothing of a draft the dashboard lacks whose post is %s", async (_, live) => {
      site.held = { status: 404, body: {} };
      serve(...live);
      await expect(ask()).rejects.toThrow();
    });

    it("does not take another post that links to the page for it", async () => {
      site.held = { status: 404, body: {} };
      const listed = JSON.parse(posts(item(LIVE, `<p><a href="${PAGE}">the original</a></p>`)));
      vi.stubGlobal("fetch", vi.fn(async (at: string) => (at.includes("/by-id/") ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => listed })));
      expect(await ask()).toEqual({ success: true, copy: { absent: true } });
    });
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
    expect(d).toEqual({ id: "225658577", url: "https://rivers.substack.com/publish/post/225658577", coverPlaced: true });
    expect(site.posted).toEqual([{ url: "https://rivers.substack.com/api/v1/drafts", cookie: "substack.sid=s1", body: { draft_title: "On rivers", draft_bylines: [{ id: 7, is_guest: false }], type: "newsletter", audience: "everyone" } }]);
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
