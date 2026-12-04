import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string };
type Fill = { editor: { title?: string; body: string }; title?: string; parts: ({ html: string } | { picture: { url: string; name: string; type: string; base64: string } })[] };

/** The console's home page as it answers a signed-in session, and its sign-in page. */
const home = (token = "1840239417") => `<script>window.wx.commonData = { data: { ticket: "tk9", t: "${token}", user_name: "gh_0a1b2c3d4e5f", nick_name: "河流笔记", time: "1795281186" } };</script>`;
const SIGN_IN_PAGE = `<script>window.wx.commonData = { data: { ticket: "", t: "", user_name: "", nick_name: "" } };</script>`;

const panel = { pages: [] as string[], on: {} as Record<string, (p?: unknown) => void>, opened: [] as string[], waits: [] as string[], /** The person is still on the sign-in page. */ scanning: false };
const site = {
  jar: (): Cookie[] | null => [],
  page: (): string => SIGN_IN_PAGE,
  asked: [] as { url: string; cookie: string }[],
  files: {} as Record<string, string>,
  tasks: [] as string[],
  fills: [] as Fill[],
  fill: (f: Fill): { result: "filled" | "no-editor" | "refused"; placed: number; missing: string[]; url: string } => ({ result: "filled", placed: f.parts.length, missing: [], url: panel.opened.at(-1)! }),
};
const filler = vi.hoisted(() => ({ on: true }));

vi.mock("@symbiosis-lab/moss-api", () => ({
  get fillEditor() {
    return filler.on ? async (f: Fill) => (site.fills.push(f), site.fill(f)) : undefined;
  },
  fetchUrl: vi.fn(async (url: string) => {
    refuseUnlisted(manifest, url, "example.org");
    return { ok: true, contentType: "image/png", body: new Uint8Array([1, 2, 3]) };
  }),
  openBrowser: vi.fn(async (url: string) => { panel.opened.push(url); return { closed: panel.scanning && url === "https://mp.weixin.qq.com/" ? new Promise(() => {}) : Promise.resolve() }; }),
  closeBrowser: vi.fn(async () => {}),
  openBrowserWithHtml: vi.fn(async (html: string) => { panel.pages.push(html); }),
  onEvent: vi.fn(async (name: string, handler: () => void) => { panel.on[name] = handler; return () => {}; }),
  startTask: vi.fn(async (label: string) => {
    site.tasks.push(label);
    return {
      awaiting: async (directive: string, venue: string) => { panel.waits.push(`${directive} in ${venue}`); },
      succeeded: async (m?: string) => { site.tasks.push(`succeeded: ${m ?? ""}`); },
      cancelled: async () => { site.tasks.push("cancelled"); },
      failed: async (m: string) => { site.tasks.push(`failed: ${m}`); },
    };
  }),
  getPluginCookie: vi.fn(async () => site.jar()),
  httpGet: vi.fn(async (url: string, opts: { headers: Record<string, string> }) => {
    refuseUnlisted(manifest, url, "example.org");
    site.asked.push({ url, cookie: opts.headers.cookie });
    return { status: 200, ok: true, text: () => site.page() };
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
import WechatPlugin, { consoleIn, copy_account, find_copy, login, publish_copy, withoutOutsideLinks, type CopyJob } from "../main";

const HOME = "https://mp.weixin.qq.com/";
const EDITOR = `${HOME}cgi-bin/appmsg?t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=0&token=1840239417&lang=zh_CN`;
const PAGE = "https://example.org/writing/on-rivers/";
const before = (): Cookie[] => [{ name: "ua_id", value: "u1" }];
const scanned = (): Cookie[] => [...before(), { name: "slave_sid", value: "sid1" }, { name: "slave_user", value: "gh_0a1b2c3d4e5f" }];
const config = () => JSON.parse(site.files["config.json"] ?? "{}");

function job(over: Partial<CopyJob> = {}): CopyJob {
  return { op: "publish", channel: "wechat", post: { url: PAGE, title: "On rivers" }, form: "long", article: { title: "On rivers", html: "<p>Long.</p>" }, config: {}, ...over };
}

const signIn = () => {
  site.jar = scanned;
  site.page = () => home();
};

beforeEach(() => {
  filler.on = true;
  Object.assign(panel, { pages: [], on: {}, opened: [], waits: [], scanning: false });
  Object.assign(site, { jar: () => [], page: () => SIGN_IN_PAGE, asked: [], files: {}, tasks: [], fills: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("publish_copy", () => {
  it("opens a new article in the console's editor and fills its title and body", async () => {
    signIn();
    const sent = await publish_copy(job());
    expect(panel.opened).toEqual([EDITOR]);
    expect(site.fills).toEqual([{ editor: { title: "#title", body: ".rich_media_content .ProseMirror" }, rules: undefined, title: "On rivers", parts: [{ html: "<p>Long.</p>" }] }]);
    expect(panel.waits).toEqual(["check and publish the article in WeChat"]);
    expect(sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: HOME } } });
  });

  it("puts the page's description into the console's own summary field, and nowhere in the text", async () => {
    signIn();
    await publish_copy(job({ article: { title: "On rivers", html: "<p>Long.</p>", description: " Where they begin " } }));
    expect(site.fills.map((f) => [f.editor.title, f.title, f.parts])).toEqual([
      ["#js_description", "Where they begin", []],
      ["#title", "On rivers", [{ html: "<p>Long.</p>" }]],
    ]);
  });

  it("leaves the summary field alone without a description, or with one it does not hold whole", async () => {
    signIn();
    for (const description of [undefined, null, "  ", "河".repeat(121)]) {
      site.fills = [];
      await publish_copy(job({ article: { title: "On rivers", html: "<p>Long.</p>", description } }));
      expect(site.fills.map((f) => f.editor.title)).toEqual(["#title"]);
    }
  });

  it("fills the article where the console has no summary field", async () => {
    signIn();
    site.fill = (f) => ({ result: "filled", placed: f.parts.length, missing: f.editor.title === "#title" ? [] : ["title"], url: EDITOR });
    const sent = await publish_copy(job({ article: { title: "On rivers", html: "<p>Long.</p>", description: "Where they begin" } }));
    expect(site.fills).toHaveLength(2);
    expect(sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: HOME } } });
  });

  it("gives each picture to the editor as a file, since the console drops one hosted elsewhere", async () => {
    signIn();
    await publish_copy(job({ article: { title: "On rivers", html: "", blocks: [{ html: "<p>One.</p>" }, { picture: { url: "https://example.org/img/delta.png", alt: "The delta" } }] } }));
    expect(site.fills[0].parts).toEqual([{ html: "<p>One.</p>" }, { picture: { url: "https://example.org/img/delta.png", name: "delta.png", type: "image/png", base64: "AQID" } }]);
  });

  it("writes a link out of WeChat as its text and address", async () => {
    signIn();
    await publish_copy(job({ article: { title: "On rivers", html: "", blocks: [{ html: `<p>See <a href="https://example.org/a?x=1&amp;y=2">the map</a> and <a href="https://mp.weixin.qq.com/s/abc">an earlier piece</a>.</p>` }] } }));
    expect(site.fills[0].parts).toEqual([{ html: `<p>See the map (https://example.org/a?x=1&amp;y=2) and <a href="https://mp.weixin.qq.com/s/abc">an earlier piece</a>.</p>` }]);
  });

  it("keeps the session's token out of the copy's record", async () => {
    signIn();
    site.fill = (f) => ({ result: "filled", placed: f.parts.length, missing: [], url: `${EDITOR}&appmsgid=100000123` });
    const sent = await publish_copy(job());
    expect(JSON.stringify(sent)).not.toContain("1840239417");
    expect(sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: HOME } } });
  });

  it("says in the log whether a filled editor was at the expected address, with no address, and nothing without a fill", async () => {
    signIn();
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const { fill } = site;
    const said = async (result: "filled" | "refused", url: string) => {
      info.mockClear();
      site.fill = (f) => ({ result, placed: f.parts.length, missing: [], url });
      const sent = publish_copy(job());
      if (result === "refused") {
        await vi.waitFor(() => expect(panel.pages).toHaveLength(1));
        panel.on["browser-closed"]();
      }
      await sent;
      return info.mock.calls;
    };
    expect(await said("filled", `${EDITOR}&appmsgid=100000123`)).toEqual([["editor address: expected"]]);
    expect(await said("filled", `${HOME}s/a-published-article`)).toEqual([["editor address: other"]]);
    expect(await said("refused", EDITOR)).toEqual([]);
    info.mockRestore();
    site.fill = fill;
  });

  it("signs in first when the console shows its sign-in page, then opens the editor with the new token", async () => {
    site.jar = before;
    panel.scanning = true;
    vi.useFakeTimers();
    const sent = publish_copy(job());
    await vi.advanceTimersByTimeAsync(2000);
    expect(panel.opened).toEqual([HOME]);
    expect(site.fills).toEqual([]);
    signIn();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await sent).success).toBe(true);
    expect(panel.opened).toEqual([HOME, EDITOR]);
    expect(site.fills).toHaveLength(1);
  });

  it("refuses, opening no editor, when the sign-in is dismissed", async () => {
    site.jar = before;
    expect(await publish_copy(job())).toEqual({ success: false, message: "sign in to WeChat first", copy: { refused: { cause: "auth", message: "sign in to WeChat first" } } });
    expect(panel.opened).toEqual([HOME]);
    expect(site.fills).toEqual([]);
  });

  it("refuses a job that carries no article", async () => {
    signIn();
    expect(await publish_copy(job({ article: null }))).toEqual({ success: false, message: "the copy has no article", copy: { refused: { cause: "content", message: "the copy has no article" } } });
    expect(panel.opened).toEqual([]);
  });

  it("shows the article to copy where moss cannot fill the editor", async () => {
    signIn();
    filler.on = false;
    const sent = publish_copy(job());
    await new Promise((r) => setTimeout(r, 10));
    expect(panel.pages[0]).toContain("Copy and open WeChat");
    panel.on["article-handoff:copied"]();
    expect(await sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: HOME } } });
    expect(panel.opened).toEqual([EDITOR]);
  });
});

describe("find_copy", () => {
  it("keeps the copy waiting in the console", async () => {
    expect(await find_copy(job({ op: "find" }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: HOME } } });
    expect(site.asked).toEqual([]);
  });
});

describe("login", () => {
  it("opens the console's own sign-in page, and records the account once its QR code is scanned", async () => {
    site.jar = before;
    panel.scanning = true;
    vi.useFakeTimers();
    const done = login();
    await vi.advanceTimersByTimeAsync(2000);
    expect(panel.opened).toEqual([HOME]);
    // The page's own cookie is no session: the console is not asked.
    expect(site.asked).toEqual([]);
    signIn();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toEqual({ success: true, message: "Signed in to WeChat as 河流笔记" });
    expect(config()).toEqual({ boundUserName: "河流笔记", boundUserHandle: "", boundUserId: "gh_0a1b2c3d4e5f" });
    expect(site.asked.at(-1)).toEqual({ url: HOME, cookie: "ua_id=u1; slave_sid=sid1; slave_user=gh_0a1b2c3d4e5f" });
  });

  it("keeps the panel open while the console still shows its sign-in page, whatever cookies it has set", async () => {
    site.jar = () => [...before(), { name: "xid", value: "x" }];
    panel.scanning = true;
    vi.useFakeTimers();
    const done = login();
    await vi.advanceTimersByTimeAsync(4000);
    expect(site.files).toEqual({});
    signIn();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await done).success).toBe(true);
  });

  it("records an account already signed in without opening the panel", async () => {
    signIn();
    expect(await login()).toEqual({ success: true, message: "Signed in to WeChat as 河流笔记" });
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
    expect(await copy_account({ channel: "wechat", config: {} })).toEqual({ success: true, copy: { signed_out: true } });
  });

  it("names the account recorded at sign-in, without asking the console", async () => {
    site.jar = scanned;
    expect(await copy_account({ channel: "wechat", config: { boundUserName: "河流笔记", boundUserHandle: "", boundUserId: "gh_0a1b2c3d4e5f" } })).toEqual({ success: true, copy: { account: "gh_0a1b2c3d4e5f", name: "河流笔记" } });
    expect(site.asked).toEqual([]);
  });
});

describe("consoleIn", () => {
  it("reads the token and never the ticket before it", () => {
    expect(consoleIn(home("77"))).toEqual({ token: "77", id: "gh_0a1b2c3d4e5f", name: "河流笔记" });
  });

  it("is signed out on the sign-in page", () => {
    expect(consoleIn(SIGN_IN_PAGE)).toBeNull();
  });
});

describe("withoutOutsideLinks", () => {
  it("leaves nothing of a heading's link to itself, and a footnote's number", async () => {
    const article = (at: string) => ({ title: "T", html: "", blocks: [{ html: `<h2 id="a-heading">A heading<a class="moss-heading-anchor" href="${at}#a-heading" aria-label="Permalink to this section"></a></h2><p>Words<sup id="fnref-1"><a href="${at}#fn-1">1</a></sup>, <a href="${at}more/">more</a>.</p>` }] });
    const clean = (at: string) => [{ html: `<h2 id="a-heading">A heading</h2><p>Words<sup id="fnref-1">1</sup>, more (${at}more/).</p>` }];
    signIn();
    await publish_copy(job({ article: article(PAGE) }));
    expect(site.fills[0].parts).toEqual(clean(PAGE));
    expect(withoutOutsideLinks(article("https://example.org/%E6%B2%B3/"), "https://example.org/河/").blocks).toEqual(clean("https://example.org/%E6%B2%B3/"));
  });

  it("drops the link and keeps its words when the words already are the address, or it has none", () => {
    expect(withoutOutsideLinks({ title: "T", html: `<a href="https://example.org/">https://example.org/</a> <a name="top">Top</a> <a href='/about'>About</a>` }, PAGE).html).toBe("https://example.org/ Top About");
  });
});

describe("logout", () => {
  it("signs out through the plugin's global, as moss calls it, and leaves the settings alone", async () => {
    site.files["config.json"] = JSON.stringify({ boundUserName: "河流笔记", boundUserHandle: "", boundUserId: "gh_0a1b2c3d4e5f" });
    const kept = site.files["config.json"];
    expect(await WechatPlugin.logout()).toEqual({ success: true });
    expect(site.files["config.json"]).toBe(kept);
  });
});
