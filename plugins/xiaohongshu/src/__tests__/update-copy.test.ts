import { beforeEach, describe, expect, it, vi } from "vitest";

const net = { fills: 0, opened: [] as string[], pages: 0 };
vi.mock("@symbiosis-lab/moss-api", () => ({
  fetchUrl: undefined,
  fillEditor: vi.fn(async () => { net.fills++; return { result: "filled", placed: 1, missing: [], url: "" }; }),
  openBrowser: vi.fn(async (url: string) => { net.opened.push(url); return { closed: Promise.resolve() }; }),
  openBrowserWithHtml: vi.fn(async () => { net.pages++; }),
  onEvent: vi.fn(async () => () => {}),
  startTask: vi.fn(async () => ({ awaiting: async () => {}, succeeded: async () => {}, cancelled: async () => {} })),
  closeBrowser: vi.fn(),
  getPluginCookie: vi.fn(),
  pluginFileExists: vi.fn(),
  readPluginFile: vi.fn(),
  writePluginFile: vi.fn(),
}));

import { update_copy, type CopyJob } from "../main";

const url = "https://creator.xiaohongshu.com/publish/publish?from=menu&target=image";
const job = (over: Partial<CopyJob> = {}): CopyJob => ({ op: "update", channel: "xiaohongshu", post: { url: "https://example.org/p/", title: "T" }, form: "long", article: { title: "T", html: "<p>a</p>", text: "a", blocks: [{ html: "<p>a</p>" }, { picture: { url: "https://example.org/a.jpg", alt: "" } }] }, previous: { id: url, url }, config: {}, ...over });

beforeEach(() => Object.assign(net, { fills: 0, opened: [], pages: 0 }));

describe("Red Note update_copy", () => {
  it("reopens the earlier note's page and answers the same hand-off: no fill, no new note, no copy page", async () => {
    expect(await update_copy(job())).toEqual({ success: true, copy: { handoff: { text: "", open_url: url, id: url } } });
    expect(net.opened).toEqual([url]);
    expect(net.fills).toBe(0);
    expect(net.pages).toBe(0);
  });

  it("never answers absent: a reopened page says nothing about whether the note was deleted", async () => {
    expect((await update_copy(job())).copy).not.toHaveProperty("absent");
  });

  it("is a failure when no note is recorded", async () => {
    const r = await update_copy(job({ previous: null }));
    expect(r.success).toBe(false);
    expect(net.opened).toEqual([]);
  });
});
