import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string };

/** `/mine/` as it answers a signed-out request (fetched 2026-11-21), and as it is reported to answer a signed-in one. */
const REFUSAL = `<html><head><title>没有访问权限</title></head><body>你没有权限访问这个页面。请 <a href="https://www.douban.com/accounts/login?redir=https://www.douban.com/mine/">登录</a> 后重试。</body></html>`;
const person = () => `<html><head><title>\n  河流笔记\n</title><link rel="canonical" href="https://www.douban.com/people/riverbook/"></head><body></body></html>`;

const panel = { pages: [] as string[], on: {} as Record<string, (p?: unknown) => void>, opened: [] as string[], waits: [] as string[], /** The person is still on the sign-in page. */ signingIn: false, shut: false };
const site = {
  jar: (): Cookie[] | null => [],
  mine: (): { status: number; html: string } => ({ status: 403, html: REFUSAL }),
  asked: [] as { url: string; cookie: string }[],
  files: {} as Record<string, string>,
  fills: [] as unknown[],
};

vi.mock("@symbiosis-lab/moss-api", () => ({
  fillEditor: async (f: unknown) => (site.fills.push(f), { result: "filled", placed: 1, missing: [], url: panel.opened.at(-1)! }),
  fetchUrl: vi.fn(async (url: string) => (refuseUnlisted(manifest, url, "example.org"), { ok: true, contentType: "image/png", body: new Uint8Array([1, 2, 3]) })),
  openBrowser: vi.fn(async (url: string) => {
    panel.opened.push(url);
    if (panel.shut) throw new Error("no panel here");
    return { closed: panel.signingIn && url.startsWith("https://accounts.douban.com/") ? new Promise(() => {}) : Promise.resolve() };
  }),
  closeBrowser: vi.fn(async () => {}),
  openBrowserWithHtml: vi.fn(async (html: string) => { panel.pages.push(html); }),
  onEvent: vi.fn(async (name: string, handler: () => void) => { panel.on[name] = handler; return () => {}; }),
  startTask: vi.fn(async () => ({
    awaiting: async (directive: string, venue: string) => { panel.waits.push(`${directive} in ${venue}`); },
    succeeded: async () => {},
    cancelled: async () => {},
    failed: async () => {},
  })),
  getPluginCookie: vi.fn(async () => site.jar()),
  httpGet: vi.fn(async (url: string, opts: { headers: Record<string, string> }) => {
    refuseUnlisted(manifest, url);
    site.asked.push({ url, cookie: opts.headers.cookie });
    const { status, html } = site.mine();
    return { status, ok: status >= 200 && status < 300, text: () => html };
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
import { copy_account, find_copy, login, logout, personIn, publish_copy, shareUrl, type CopyJob } from "../main";

const LOGIN = "https://accounts.douban.com/passport/login";
const MINE = "https://www.douban.com/mine/";
const NOTES = "https://www.douban.com/topic/create?subtype=note";
const PAGE = "https://example.org/writing/on-rivers/";
const before = (): Cookie[] => [{ name: "bid", value: "b1" }, { name: "ll", value: "108288" }];
const signedIn = (): Cookie[] => [...before(), { name: "dbcl2", value: '"18273645:Zq9xYw"' }, { name: "ck", value: "k1" }];
const config = () => JSON.parse(site.files["config.json"] ?? "{}");
const share = (q: Record<string, string>) => `https://www.douban.com/share/service?${new URLSearchParams(q)}`;

function job(over: Partial<CopyJob> = {}): CopyJob {
  return { op: "publish", channel: "douban", post: { url: PAGE, title: "On rivers" }, form: "short", parts: [{ text: `The river rose.\n\n${PAGE}`, links: [PAGE] }], config: {}, ...over };
}

const signIn = () => {
  site.jar = signedIn;
  site.mine = () => ({ status: 200, html: person() });
};

beforeEach(() => {
  Object.assign(panel, { pages: [], on: {}, opened: [], waits: [], signingIn: false, shut: false });
  Object.assign(site, { jar: () => [], mine: () => ({ status: 403, html: REFUSAL }), asked: [], files: {}, fills: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("publish_copy, short", () => {
  it("opens Douban's own share form, prefilled, and waits while the author posts it", async () => {
    const sent = await publish_copy(job());
    const url = share({ href: PAGE, name: "On rivers", text: "The river rose." });
    expect(panel.opened).toEqual([url]);
    expect(panel.waits).toEqual(["post in Douban"]);
    expect(sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: url } } });
  });

  it("calls none of Douban's endpoints and fills nothing", async () => {
    await publish_copy(job());
    expect(site.asked).toEqual([]);
    expect(site.fills).toEqual([]);
  });

  it("stays a hand-off when the panel cannot open: the form's address carries the text", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    panel.shut = true;
    expect(await publish_copy(job())).toEqual({ success: true, copy: { handoff: { text: "", open_url: share({ href: PAGE, name: "On rivers", text: "The river rose." }) } } });
  });

  it("refuses a copy with no text, opening nothing", async () => {
    expect(await publish_copy(job({ parts: [] }))).toEqual({ success: false, message: "the copy has no text", copy: { refused: { cause: "content", message: "the copy has no text" } } });
    expect(panel.opened).toEqual([]);
  });
});

describe("shareUrl", () => {
  it("writes the page's title and address once, as the form's own fields", () => {
    const titled = job({ parts: [{ text: `On rivers\n\nWhere the water goes.\n\n${PAGE}`, links: [PAGE] }] });
    expect(shareUrl(titled)).toBe(share({ href: PAGE, name: "On rivers", text: "Where the water goes." }));
  });

  it("keeps the text whole when it names neither", () => {
    expect(shareUrl(job({ post: { url: PAGE, title: "" }, parts: [{ text: "A note, no link back.", links: [] }] }))).toBe(share({ href: PAGE, text: "A note, no link back." }));
  });
});

describe("publish_copy, long", () => {
  it("fails, with no draft reported, when the panel is shut before the article is copied", async () => {
    const sending = publish_copy(job({ form: "long", parts: undefined, article: { title: "On rivers", html: "<p>Long.</p>" } }));
    await vi.waitFor(() => expect(panel.pages).toHaveLength(1));
    panel.on["browser-closed"]();
    expect(await sending).toEqual({ success: false, message: "Douban: nothing was put into the editor", copy: {} });
    expect(panel.opened).toEqual([]);
  });

  it("shows the article with one button that copies it and opens the note editor", async () => {
    const sending = publish_copy(job({ form: "long", parts: undefined, article: { title: "On rivers", html: "<p>Long.</p>" } }));
    await vi.waitFor(() => expect(panel.pages).toHaveLength(1));
    expect(panel.pages[0]).toContain("Copy and open Douban");
    expect(panel.pages[0]).toContain("Long.");
    panel.on["article-handoff:copied"]();
    const sent = await sending;
    expect(panel.opened).toEqual([NOTES]);
    expect(site.fills).toEqual([]);
    expect(sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: NOTES } } });
  });

  it("refuses a job that carries no article", async () => {
    expect((await publish_copy(job({ form: "long", article: null }))).success).toBe(false);
    expect(panel.pages).toEqual([]);
  });
});

describe("find_copy", () => {
  it("keeps each copy waiting where it was handed off", async () => {
    expect(await find_copy(job())).toEqual({ success: true, copy: { handoff: { text: "", open_url: share({ href: PAGE, name: "On rivers", text: "The river rose." }) } } });
    expect(await find_copy(job({ form: "long" }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: NOTES } } });
  });
});

describe("login", () => {
  it("opens Douban's sign-in page, and records the account once /mine/ shows the person's own page", async () => {
    site.jar = before;
    panel.signingIn = true;
    vi.useFakeTimers();
    const done = login();
    await vi.advanceTimersByTimeAsync(2000);
    expect(panel.opened).toEqual([LOGIN]);
    // The sign-in page's own cookies are no session: Douban is not asked.
    expect(site.asked).toEqual([]);
    signIn();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toEqual({ success: true, message: "Signed in to Douban as 河流笔记" });
    expect(config()).toEqual({ boundUserName: "河流笔记", boundUserHandle: "", boundUserId: "18273645" });
    expect(site.asked.at(-1)).toEqual({ url: MINE, cookie: 'bid=b1; ll=108288; dbcl2="18273645:Zq9xYw"; ck=k1' });
  });

  it("keeps the panel open while /mine/ answers 403, whatever cookies the sign-in page has set", async () => {
    site.jar = () => [...before(), { name: "ap_v", value: "0,6.0" }];
    panel.signingIn = true;
    vi.useFakeTimers();
    const done = login();
    await vi.advanceTimersByTimeAsync(4000);
    expect(site.asked.length).toBeGreaterThan(0);
    expect(site.files).toEqual({});
    signIn();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await done).success).toBe(true);
  });

  it("names the account by its page's id when no dbcl2 cookie carries one", async () => {
    signIn();
    site.jar = () => [...before(), { name: "ck", value: "k1" }];
    await login();
    expect(config().boundUserId).toBe("riverbook");
  });

  it("records an account already signed in without opening the panel", async () => {
    signIn();
    expect(await login()).toEqual({ success: true, message: "Signed in to Douban as 河流笔记" });
    expect(panel.opened).toEqual([]);
  });

  it("takes closing the panel as a dismissal, and records no account", async () => {
    site.jar = before;
    expect(await login()).toEqual({ success: true, message: "Sign-in dismissed" });
    expect(site.files).toEqual({});
  });
});

describe("copy_account", () => {
  it("is signed out before any sign-in", async () => {
    site.jar = before;
    expect(await copy_account({ channel: "douban", config: {} })).toEqual({ success: true, copy: { signed_out: true } });
  });

  it("names the account recorded at sign-in, without asking Douban", async () => {
    site.jar = signedIn;
    expect(await copy_account({ channel: "douban", config: { boundUserName: "河流笔记", boundUserHandle: "", boundUserId: "18273645" } })).toEqual({ success: true, copy: { account: "18273645", name: "河流笔记" } });
    expect(site.asked).toEqual([]);
  });
});

describe("logout", () => {
  it("signs out and leaves the settings file as it is", async () => {
    site.files["config.json"] = JSON.stringify({ boundUserName: "河流笔记", boundUserHandle: "", boundUserId: "18273645" });
    const before = site.files["config.json"];
    expect(await logout()).toEqual({ success: true });
    expect(site.files["config.json"]).toBe(before);
  });
});

describe("personIn", () => {
  it("is signed out on Douban's refusal page and on its sign-in page", () => {
    expect(personIn(REFUSAL)).toBeNull();
    expect(personIn("<title>登录豆瓣</title>")).toBeNull();
  });
});
