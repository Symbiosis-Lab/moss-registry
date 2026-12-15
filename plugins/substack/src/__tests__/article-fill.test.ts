import { describe, expect, it, vi } from "vitest";
import { COPIED, fillParts, updateArticle, writeArticle, type Editor, type Fill, type FillAnswer, type PanelApi } from "../../../article-handoff";

const tick = () => new Promise((r) => setTimeout(r, 5));
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 600; i++, await tick()) if (ok()) return;
  throw new Error("never happened");
};

const shape = { editor: { title: "#title", body: "#body" }, pictures: "files" as const };
const editor: Editor = { name: "Net", url: "https://net.example/new", fill: shape };
const article = { title: "T", html: "<p>a</p>", blocks: [{ html: "<p>a</p>" }, { picture: { url: "https://site.example/p/cat.png", alt: "cat" } }, { html: "<p>b</p>" }] };
const filled = (url = "https://net.example/new", missing: string[] = []): FillAnswer => ({ result: "filled", placed: 1, missing, url });

/** A panel whose editor answers each fill from `answers` in turn. */
function panel(answers: (FillAnswer | Error)[]) {
  const log: string[] = [];
  const fills: Fill[] = [];
  const on: Record<string, (p?: unknown) => void> = {};
  let close = () => {};
  const api: PanelApi = {
    openBrowserWithHtml: async () => { log.push("copy page"); },
    openBrowser: async (url) => { log.push(`open ${url}`); return { closed: new Promise<void>((r) => (close = r)) }; },
    onEvent: async (name, handler) => { on[name] = handler as (p?: unknown) => void; return () => {}; },
    startTask: async () => ({ awaiting: async () => {}, succeeded: async (receipt: string) => { log.push(`done: ${receipt}`); }, cancelled: async () => { log.push("left"); } }),
    fillEditor: async (f) => { fills.push(f); const a = answers.shift() ?? filled(); if (a instanceof Error) throw a; return a; },
    fetchUrl: async (url) => ({ ok: !url.includes("gone"), contentType: "image/png", body: new Uint8Array([1, 2, 3]) }),
  };
  const closePanel = () => { on["browser-closed"]?.(); close(); };
  return { api, log, fills, on, closePanel };
}

describe("fillParts", () => {
  it("sends pictures as their bytes in their places, or in the HTML for an editor that takes them there", async () => {
    const api = { fetchUrl: async () => ({ ok: true, contentType: "image/webp; q=1", body: new Uint8Array([104, 105]) }) };
    expect(await fillParts(api, article, { pictures: "files" })).toEqual([{ html: "<p>a</p>" }, { picture: { url: "https://site.example/p/cat.png", name: "cat.png", type: "image/webp", base64: "aGk=" } }, { html: "<p>b</p>" }]);
    expect((await fillParts(api, article, { pictures: "inline" }))[1]).toEqual({ html: '<figure><img src="https://site.example/p/cat.png" alt="cat"></figure>' });
  });

  it("sends a picture that cannot be fetched with no bytes, for moss to name, and the rest as they are", async () => {
    const api = { fetchUrl: async () => { throw new Error("offline"); } };
    expect((await fillParts(api, article, { pictures: "files" }))[1]).toEqual({ picture: { url: "https://site.example/p/cat.png", name: "cat.png", type: "image/png", base64: "" } });
  });

  it("takes the whole html as one run from a moss that sends no blocks", async () => {
    expect(await fillParts({}, { title: "T", html: "<p>x</p>" }, { pictures: "files" })).toEqual([{ html: "<p>x</p>" }]);
  });
});

describe("writeArticle into the editor", () => {
  it("fills the editor and records the draft's address the editor moved to; no copy page, and a closed panel ends as opened, not published", async () => {
    const p = panel([filled("https://net.example/edit/9")]);
    const run = writeArticle(p.api, article, editor);
    await until(() => p.fills.length === 1);
    expect(p.fills[0]).toMatchObject({ editor: shape.editor, title: "T" });
    expect(p.fills[0].parts).toHaveLength(3);
    p.closePanel();
    expect(await run).toEqual({ success: true, copy: { handoff: { text: "", open_url: "https://net.example/edit/9", id: "9" } } });
    expect(p.log).toEqual(["open https://net.example/new", "done: Opened in Net"]);
  });

  it("reopens the draft the editor moved to on the next send, with no second draft", async () => {
    const first = panel([filled("https://net.example/edit/9")]);
    const run = writeArticle(first.api, article, editor);
    await until(() => first.fills.length === 1);
    first.closePanel();
    const { open_url, id } = (await run).copy.handoff!;
    const again = panel([]);
    const second = writeArticle(again.api, article, editor, { previous: { id: id!, url: open_url } });
    await until(() => again.log.length === 1);
    again.closePanel();
    expect(again.log[0]).toBe("open https://net.example/edit/9");
    expect(again.fills).toEqual([]);
    expect((await second).copy.handoff).toEqual({ text: "", open_url: "https://net.example/edit/9", id: "9" });
  });

  it("makes the draft first where the network's API can, opens it, and records its id", async () => {
    const p = panel([filled("https://pub.example/publish/post/7")]);
    const run = writeArticle(p.api, article, editor, { draft: async () => ({ id: "7", url: "https://pub.example/publish/post/7" }) });
    await until(() => p.fills.length === 1);
    p.closePanel();
    expect((await run).copy.handoff).toEqual({ text: "", open_url: "https://pub.example/publish/post/7", id: "7" });
    expect(p.log.slice(0, 2)).toEqual(["open undefined", "open https://pub.example/publish/post/7"]);
  });

  it("opens the panel in its loading state on the press, while X's draft is still being made", async () => {
    const p = panel([]);
    let made: (d: { id: string; url: string }) => void = () => {};
    const run = writeArticle(p.api, article, editor, { draft: () => new Promise((r) => (made = r)) });
    await until(() => p.log.length === 1);
    expect(p.log).toEqual(["open undefined"]);
    made({ id: "9", url: "https://x.example/compose/articles/edit/9" });
    await until(() => p.fills.length === 1);
    p.closePanel();
    await run;
    expect(p.log[1]).toBe("open https://x.example/compose/articles/edit/9");
  });

  it("reopens a draft an earlier send left, and fills nothing", async () => {
    const p = panel([]);
    const run = writeArticle(p.api, article, editor, { previous: { id: "7", url: "https://net.example/edit/7" } });
    await until(() => p.log.length === 1);
    p.closePanel();
    expect((await run).copy.handoff).toEqual({ text: "", open_url: "https://net.example/edit/7", id: "7" });
    expect(p.fills).toEqual([]);
  });

  it("signs in once when the editor does not appear, then fills again", async () => {
    const p = panel([{ result: "no-editor", placed: 0, missing: [], url: "https://net.example/login" }, filled()]);
    const signIn = vi.fn(async () => true);
    const run = writeArticle(p.api, article, editor, { signIn });
    await until(() => p.fills.length === 2);
    p.closePanel();
    await run;
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(p.log).toEqual(["open https://net.example/new", "open https://net.example/new", "done: Opened in Net"]);
  });

  it("asks for sign-in once a send: a draft refused as signed out, then a dismissed sign-in, goes to the copy page", async () => {
    const p = panel([{ result: "no-editor", placed: 0, missing: [], url: "https://net.example/login" }]);
    const signIn = vi.fn(async () => false);
    const run = writeArticle(p.api, article, editor, { draft: async () => null, signIn });
    await until(() => p.log.includes("copy page"));
    expect(signIn).toHaveBeenCalledTimes(1);
    p.on[COPIED]();
    await until(() => p.log.length === 3);
    p.closePanel();
    expect((await run).copy.handoff).toEqual({ text: "", open_url: "https://net.example/new" });
  });

  it("sends the channel's own post, with no sign-in and no copy page, where the network shows its missing page for the editor", async () => {
    const absent = { ...editor, fill: { ...shape, absent: "#missing" } };
    const missing = { result: "no-editor" as const, placed: 0, missing: [], url: "https://net.example/new" };
    const p = panel([missing, filled()]);
    const signIn = vi.fn(async () => true);
    const without = vi.fn(async () => ({ success: true, copy: { handoff: { text: "", open_url: "https://net.example/post" } } }));
    const run = writeArticle(p.api, article, absent, { signIn, without });
    expect(await run).toEqual({ success: true, copy: { handoff: { text: "", open_url: "https://net.example/post" } } });
    expect(p.fills[0].editor.ready).toBe("#body, #missing");
    expect(p.fills[1]).toEqual({ editor: { body: "#missing" }, parts: [], timeout_ms: 1 });
    expect(without).toHaveBeenCalledTimes(1);
    expect(signIn).not.toHaveBeenCalled();
    expect(p.log).not.toContain("copy page");
  });

  it("signs in as before where the editor does not appear and the missing page is not shown", async () => {
    const absent = { ...editor, fill: { ...shape, absent: "#missing" } };
    const none = { result: "no-editor" as const, placed: 0, missing: [], url: "https://net.example/login" };
    const p = panel([none, none, filled()]);
    const without = vi.fn();
    const run = writeArticle(p.api, article, absent, { signIn: async () => true, without });
    await until(() => p.fills.length === 3);
    p.closePanel();
    await run;
    expect(without).not.toHaveBeenCalled();
  });

  it("shows the copy page when the editor refuses the paste", async () => {
    const p = panel([{ result: "refused", placed: 0, missing: [], url: "https://net.example/new" }]);
    const run = writeArticle(p.api, article, editor);
    await until(() => p.log.includes("copy page"));
    p.on[COPIED]();
    await until(() => p.log.length === 3);
    expect(p.log).toEqual(["open https://net.example/new", "copy page", "open https://net.example/new"]);
    p.closePanel();
    await run;
  });

  it("shows the copy page in an app without moss's fill", async () => {
    const p = panel([new Error("unknown command fill_browser_panel"), new Error("unknown command fill_browser_panel")]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const run = writeArticle(p.api, article, editor);
    await until(() => p.log.includes("copy page"));
    p.closePanel();
    await run;
    expect(p.fills).toHaveLength(2);
    expect(p.log).toEqual(["open https://net.example/new", "copy page", "left"]);
  });

  it("opens nothing more when the author closes the panel halfway, and keeps the draft already made", async () => {
    const p = panel([]);
    let answer!: (a: FillAnswer) => void;
    p.api.fillEditor = () => new Promise((r) => (answer = r));
    const run = writeArticle(p.api, article, editor, { draft: async () => ({ id: "7", url: "https://pub.example/publish/post/7" }) });
    await until(() => !!answer);
    p.closePanel();
    answer({ result: "no-editor", placed: 0, missing: [], url: "about:blank" });
    expect((await run).copy.handoff).toEqual({ text: "", open_url: "https://pub.example/publish/post/7", id: "7" });
    expect(p.log).toEqual(["open undefined", "open https://pub.example/publish/post/7", "left"]);
  });

  describe("with nothing put in", () => {
    const none = { result: "no-editor" as const, placed: 0, missing: [], url: "about:blank" };
    const nothing = { success: false, message: "Net: nothing was put into the editor", copy: {} };

    it("fails when the panel is shut before a fill", async () => {
      const p = panel([]);
      let answer!: (a: FillAnswer) => void;
      p.api.fillEditor = () => new Promise((r) => (answer = r));
      const run = writeArticle(p.api, article, editor);
      await until(() => !!answer);
      p.closePanel();
      answer(none);
      expect(await run).toEqual(nothing);
      expect(p.log).toEqual(["open https://net.example/new", "left"]);
    });

    it("fails with the cause when moss refuses the editor's page, and shows no copy page", async () => {
      const p = panel([]);
      p.api.openBrowser = async () => { throw new Error("stopped"); };
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const run = writeArticle(p.api, article, editor);
      await until(() => p.log.length > 0);
      p.closePanel();
      expect(await run).toEqual({ success: false, message: "Net's editor did not open: stopped", copy: {} });
      expect(p.log).toEqual(["left"]);
    });

    it.each([["after a fill that missed", editor], ["for a network moss cannot fill", { ...editor, fill: undefined }]])("fails when the copy page is shut with nothing copied, %s", async (_, at) => {
      const p = panel([none]);
      const run = writeArticle(p.api, article, at);
      await until(() => p.log.includes("copy page"));
      await tick();
      p.closePanel();
      expect(await run).toEqual(nothing);
    });
  });

  it("stays a hand-off when the panel is shut after the title went in", async () => {
    const p = panel([filled()]);
    const twoStep = { ...editor, fill: { ...shape, draftAddress: /\/edit\/\d+/ } };
    const fill = p.api.fillEditor!;
    p.api.fillEditor = async (f) => {
      if (!p.fills.length) return fill(f);
      if (p.fills.length === 1) p.closePanel();
      p.fills.push(f);
      return { result: "no-editor", placed: 0, missing: [], url: "https://net.example/edit/5" };
    };
    expect((await writeArticle(p.api, article, twoStep)).copy.handoff).toEqual({ text: "", open_url: "https://net.example/new" });
  }, 10000);

  it("fills the title first where the editor makes its draft from it, then the body at the draft's address", async () => {
    const p = panel([filled("https://net.example/new"), filled("https://net.example/new"), filled("https://net.example/edit/5"), filled("https://net.example/edit/5")]);
    const twoStep = { ...editor, fill: { ...shape, draftAddress: /\/edit\/\d+/ } };
    const run = writeArticle(p.api, article, twoStep);
    await until(() => p.fills.length >= 1);
    expect(p.fills[0]).toMatchObject({ title: "T", parts: [] });
    // The address is asked for until the editor has moved, with no event from the page.
    await new Promise((r) => setTimeout(r, 2200));
    await until(() => p.fills.length === 4);
    expect(p.fills.slice(1, 3).map((f) => f.parts)).toEqual([[], []]);
    expect(p.fills[3].title).toBeUndefined();
    expect(p.fills[3].parts).toHaveLength(3);
    p.closePanel();
    expect((await run).copy.handoff?.open_url).toBe("https://net.example/edit/5");
  }, 10000);
});

describe("updateArticle", () => {
  it("fails with the cause when moss refuses the draft's page", async () => {
    const p = panel([]);
    p.api.openBrowser = async () => { throw new Error("stopped"); };
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await updateArticle(p.api, article, editor, { id: "7", url: "https://net.example/edit/7" })).toEqual({ success: false, message: "Net's editor did not open: stopped", copy: {} });
    expect(p.fills).toEqual([]);
  });

  it("leaves a draft whose editor will not empty, and writes the article into a new one, on every network", async () => {
    const p = panel([{ result: "refused", why: "not-cleared", placed: 0, missing: [], url: "https://net.example/edit/7" }, filled("https://net.example/edit/8")]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const run = updateArticle(p.api, article, editor, { id: "7", url: "https://net.example/edit/7" });
    await until(() => p.fills.length === 2);
    p.closePanel();
    expect((await run).copy.handoff?.open_url).toBe("https://net.example/edit/8");
    expect(p.log.filter((l) => l.startsWith("open "))).toEqual(["open https://net.example/edit/7", "open https://net.example/new"]);
  }, 10000);
});
