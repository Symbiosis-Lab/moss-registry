import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Cookie = { name: string; value: string };
type Part = { html: string } | { picture: { url: string; name: string; type: string; base64: string } };
type Fill = { editor: { upload?: string; title?: string; body: string; ready?: string }; title?: string; parts: Part[] };
type Answer = { result: "filled" | "no-editor" | "refused"; placed: number; missing: string[]; url: string };

const panel = { pages: [] as string[], on: {} as Record<string, (p?: unknown) => void>, opened: [] as string[], waits: [] as string[], /** The person is still on the sign-in page. */ signing: false };
const site = {
  jar: (): Cookie[] | null => [],
  files: {} as Record<string, string>,
  tasks: [] as string[],
  fills: [] as Fill[],
  fill: (_f: Fill): Answer => ({ result: "filled", placed: 1, missing: [], url: panel.opened.at(-1)! }),
};
const filler = vi.hoisted(() => ({ on: true }));

vi.mock("@symbiosis-lab/moss-api", () => ({
  get fillEditor() {
    return filler.on ? async (f: Fill) => (site.fills.push(f), site.fill(f)) : undefined;
  },
  fetchUrl: vi.fn(async (url: string) => (refuseUnlisted(manifest, url, "example.org"), { ok: true, contentType: "image/jpeg", body: new Uint8Array([1, 2, 3]) })),
  openBrowser: vi.fn(async (url: string) => {
    panel.opened.push(url);
    return { closed: panel.signing && url.endsWith("/login") ? new Promise(() => {}) : Promise.resolve() };
  }),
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
  pluginFileExists: vi.fn(async (path: string) => path in site.files),
  readPluginFile: vi.fn(async (path: string) => {
    if (!(path in site.files)) throw new Error("not found");
    return site.files[path];
  }),
  writePluginFile: vi.fn(async (path: string, content: string) => { site.files[path] = content; }),
}));

import { refuseUnlisted } from "../../../manifest-hosts";
import manifest from "../../assets/manifest.json";
import XiaohongshuPlugin, { asNote, copy_account, find_copy, login, publish_copy, LONG_TITLE_MAX, PICTURES_MAX, TEXT_MAX, type CopyJob } from "../main";

const PUBLISH = "https://creator.xiaohongshu.com/publish/publish?from=menu&target=image";
const LONG = "https://creator.xiaohongshu.com/publish/publish?from=menu&target=article";
const LOGIN = "https://creator.xiaohongshu.com/login";
const PAGE = "https://example.org/writing/on-rivers/";
const before = (): Cookie[] => [{ name: "acw_tc", value: "a1" }];
const signedIn = (): Cookie[] => [...before(), { name: "galaxy_creator_session_id", value: "s1" }, { name: "x-user-id-creator.xiaohongshu.com", value: "5f1e" }];
const config = () => JSON.parse(site.files["config.json"] ?? "{}");
const picture = (n: number) => ({ picture: { url: `https://example.org/img/p${n}.jpg`, alt: `Picture ${n}` } });
const withPicture = { title: "On rivers", html: "", text: "The delta in spring.", blocks: [{ html: "<p>The delta in spring.</p>" }, picture(1)] };

function job(over: Partial<CopyJob> = {}): CopyJob {
  return { op: "publish", channel: "xiaohongshu", post: { url: PAGE, title: "On rivers" }, form: "long", article: withPicture, config: {}, ...over };
}

beforeEach(() => {
  filler.on = true;
  Object.assign(panel, { pages: [], on: {}, opened: [], waits: [], signing: false });
  Object.assign(site, { jar: signedIn, files: {}, tasks: [], fills: [], fill: (_f: Fill): Answer => ({ result: "filled", placed: 1, missing: [], url: panel.opened.at(-1)! }) });
});

afterEach(() => {
  vi.useRealTimers();
});

const LONG_EDITOR = { title: 'textarea[placeholder="输入标题"]', body: "div.tiptap.ProseMirror" };
const VIDEO_FIELD = 'input[type="file"][accept*="mp4"]';
const PICTURE_EDITOR = { upload: 'input[type="file"][accept*="jpg"]', title: "div.d-input input", body: 'div[role="textbox"][contenteditable="true"]' };
const P1 = { picture: { url: "https://example.org/img/p1.jpg", name: "p1.jpg", type: "image/jpeg", base64: "AQID" } };
const missing = (): Answer => ({ result: "no-editor", placed: 0, missing: [], url: panel.opened.at(-1)! });
const filled = (): Answer => ({ result: "filled", placed: 1, missing: [], url: panel.opened.at(-1)! });
/** An account without 写长文: the publish page opens on the video upload. */
const withoutLong = (f: Fill): Answer => (f.editor.body === LONG_EDITOR.body ? missing() : filled());

describe("publish_copy", () => {
  it("puts the whole article into the 长文 editor, its pictures in place", async () => {
    const sent = await publish_copy(job());
    expect(panel.opened).toEqual([LONG]);
    expect(site.fills).toEqual([
      {
        editor: { ...LONG_EDITOR, ready: `${LONG_EDITOR.body}, ${VIDEO_FIELD}` },
        rules: undefined,
        title: "On rivers",
        parts: [{ html: "<p>The delta in spring.</p>" }, P1],
      },
    ]);
    expect(panel.waits).toEqual(["check and publish the article in Red Note"]);
    expect(sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: LONG } } });
  });

  it("gives the 长文 editor a title of up to 64 characters and the text uncut", async () => {
    const text = "字".repeat(3000);
    await publish_copy(job({ article: { title: "河".repeat(80), html: "", text, blocks: [{ html: `<p>${text}</p>` }] } }));
    expect(Array.from(site.fills[0].title!)).toHaveLength(LONG_TITLE_MAX);
    expect(site.fills[0].parts).toEqual([{ html: `<p>${text}</p>` }]);
  });

  it("fills a picture note in the same panel where the account has no 写长文 tab", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    site.fill = withoutLong;
    const sent = await publish_copy(job({ article: { ...withPicture, title: "河流".repeat(15) } }));
    expect(panel.opened).toEqual([LONG, PUBLISH]);
    expect(site.fills.map((f) => f.editor.body)).toEqual([LONG_EDITOR.body, VIDEO_FIELD, PICTURE_EDITOR.body]);
    expect(site.fills[2]).toMatchObject({ editor: PICTURE_EDITOR, parts: [{ html: "<p>The delta in spring.</p>" }, P1] });
    expect(Array.from(site.fills[2].title!)).toHaveLength(20);
    expect(log.mock.calls).toEqual([["no long-form editor: a picture note instead"]]);
    expect(sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: PUBLISH } } });
  });

  it("shows the note to copy where there is no 写长文 tab and the article has no picture", async () => {
    site.fill = withoutLong;
    const sent = publish_copy(job({ article: { title: "On rivers", html: "<p>Words only.</p>", text: "Words only." } }));
    await new Promise((r) => setTimeout(r, 10));
    expect(site.fills.map((f) => f.editor.body)).toEqual([LONG_EDITOR.body, VIDEO_FIELD]);
    expect(panel.pages[0]).toContain("Words only.");
    panel.on["article-handoff:copied"]();
    expect(await sent).toEqual({ success: true, copy: { handoff: { text: "", open_url: PUBLISH } } });
  });

  it("signs in when the page shows neither editor and the panel has no session, then fills the 长文 editor", async () => {
    site.jar = before;
    panel.signing = true;
    let tries = 0;
    site.fill = (f) => (f.editor.body === VIDEO_FIELD ? missing() : { result: tries++ ? "filled" : "no-editor", placed: tries > 1 ? 1 : 0, missing: [], url: LOGIN });
    vi.useFakeTimers();
    const sent = publish_copy(job());
    await vi.advanceTimersByTimeAsync(2000);
    expect(panel.opened).toEqual([LONG, LOGIN]);
    site.jar = signedIn;
    await vi.advanceTimersByTimeAsync(2000);
    expect((await sent).success).toBe(true);
    expect(panel.opened).toEqual([LONG, LOGIN, LONG]);
    expect(site.fills.filter((f) => f.editor.body === LONG_EDITOR.body)).toHaveLength(2);
  });

  it("refuses a job that carries no article", async () => {
    expect(await publish_copy(job({ article: null }))).toMatchObject({ success: false, copy: { refused: { cause: "content" } } });
    expect(panel.opened).toEqual([]);
  });
});

describe("asNote", () => {
  it("cuts the title to 20 characters and the text to 1000, counting a Chinese character as one", () => {
    const note = asNote({ title: "河流".repeat(15), html: "", text: "字".repeat(1500), blocks: [picture(1)] });
    expect(Array.from(note.title)).toHaveLength(20);
    expect(note.title.endsWith("…")).toBe(true);
    expect(Array.from((note.blocks![0] as { html: string }).html.replace(/<\/?p>/g, ""))).toHaveLength(TEXT_MAX);
  });

  it("keeps at most 18 pictures, in reading order", () => {
    const note = asNote({ title: "t", html: "", text: "x", blocks: Array.from({ length: 20 }, (_, i) => picture(i + 1)) });
    const pictures = note.blocks!.slice(1);
    expect(pictures).toHaveLength(PICTURES_MAX);
    expect(pictures[0]).toEqual(picture(1));
  });

  it("writes the plain text as paragraphs, escaped, a single line break kept", () => {
    const note = asNote({ title: "t", html: "<p>ignored</p>", text: "See the map & more.\n\n1 < 2\nand 3", blocks: [picture(1)] });
    expect(note.blocks![0]).toEqual({ html: "<p>See the map &amp; more.</p><p>1 &lt; 2<br>and 3</p>" });
  });
});

describe("find_copy", () => {
  it("keeps the note waiting in the editor it was written in", async () => {
    expect(await find_copy(job({ op: "find" }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: LONG } } });
    expect(await find_copy(job({ op: "find", previous: { id: PUBLISH, url: PUBLISH } }))).toEqual({ success: true, copy: { handoff: { text: "", open_url: PUBLISH } } });
  });
});

describe("login", () => {
  it("opens the creator site's own sign-in page, and records the account once its session cookie is set", async () => {
    site.jar = before;
    panel.signing = true;
    vi.useFakeTimers();
    const done = login();
    await vi.advanceTimersByTimeAsync(2000);
    expect(panel.opened).toEqual([LOGIN]);
    expect(site.files).toEqual({});
    site.jar = signedIn;
    await vi.advanceTimersByTimeAsync(2000);
    expect((await done).success).toBe(true);
    expect(config()).toMatchObject({ boundUserHandle: "", boundUserId: "5f1e" });
    expect(config()).not.toHaveProperty("boundUserName");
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
    expect(await copy_account({ channel: "xiaohongshu", config: {} })).toEqual({ success: true, copy: { signed_out: true } });
  });

  it("ties copies to the account the session names", async () => {
    expect(await copy_account({ channel: "xiaohongshu", config: {} })).toEqual({ success: true, copy: { account: "5f1e" } });
  });
});

describe("logout", () => {
  it("signs out through the plugin's global, as moss calls it, and leaves the settings alone", async () => {
    site.files = { "config.json": JSON.stringify({ boundUserId: "5f1e", boundUserHandle: "" }) };
    expect(await XiaohongshuPlugin.logout()).toEqual({ success: true });
    expect(JSON.parse(site.files["config.json"])).toEqual({ boundUserId: "5f1e", boundUserHandle: "" });
  });
});
