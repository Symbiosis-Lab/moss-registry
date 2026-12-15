import { beforeEach, describe, expect, it, vi } from "vitest";

const net = { fills: [] as { title?: string }[], opened: [] as string[], fill: "filled" as "filled" | "no-editor", missing: [] as string[] };
vi.mock("@symbiosis-lab/moss-api", () => ({
  fetchUrl: undefined,
  fillEditor: vi.fn(async (f: { title?: string }) => { net.fills.push(f); return { result: net.fill, placed: 1, missing: net.missing, url: "https://x.com/compose/articles/edit/55" }; }),
  openBrowser: vi.fn(async (url: string) => { net.opened.push(url); return { closed: Promise.resolve() }; }),
  openBrowserWithHtml: vi.fn(),
  onEvent: vi.fn(async () => () => {}),
  startTask: vi.fn(async () => ({ awaiting: async () => {}, succeeded: async () => {}, cancelled: async () => {} })),
  closeBrowser: vi.fn(),
  showToast: vi.fn(async () => {}),
  getPluginCookie: vi.fn(),
  httpGet: vi.fn(),
  pluginFileExists: vi.fn(),
  readPluginFile: vi.fn(),
  writePluginFile: vi.fn(),
}));

// X answers that the draft is unpublished, and takes none of it through its calls.
vi.mock("../web-draft", async (original) => ({ ...(await original<typeof import("../web-draft")>()), makeDraft: vi.fn(async () => previous) }));

import { startTask } from "@symbiosis-lab/moss-api";
import { update_copy, type CopyJob } from "../main";
import { makeDraft } from "../web-draft";

const previous = { id: "55", url: "https://x.com/compose/articles/edit/55" };
const job = (over: Partial<CopyJob> = {}): CopyJob => ({ op: "update", channel: "x", idempotency_key: "k", post: { url: "https://example.org/p/", source_path: "p.md", title: "On rivers" }, form: "long", article: { title: "On rivers", html: "<p>New.</p>" }, previous, config: {}, ...over });

beforeEach(() => Object.assign(net, { fills: [], opened: [], fill: "filled", missing: [] }));

describe("X update_copy", () => {
  it("fills the existing article draft again and answers the same draft, opening no new editor", async () => {
    expect(await update_copy(job())).toEqual({ success: true, copy: { handoff: { text: "", open_url: previous.url, id: "55" } } });
    expect(net.opened).toEqual([previous.url]);
    expect(net.fills[0]).toMatchObject({ title: "On rivers" });
  });

  it("answers a failure, never absent, when the editor is not there to fill: X's error page does not say the draft was deleted", async () => {
    net.fill = "no-editor";
    const r = await update_copy(job());
    expect(r.success).toBe(false);
    expect(r.copy).not.toHaveProperty("absent");
  });

  it("fails with the panel's own words when the draft cannot be shown, and leaves it as it was", async () => {
    vi.mocked(startTask).mockRejectedValueOnce(new Error("another task holds the panel"));
    expect(await update_copy(job())).toEqual({ success: false, message: "X's editor did not open: another task holds the panel", copy: {} });
    expect(net.fills).toEqual([]);
  });

  it("only opens the draft when there is no session to ask X whether it is published", async () => {
    vi.mocked(makeDraft).mockResolvedValueOnce(null);
    expect((await update_copy(job())).success).toBe(false);
    expect(net.fills).toEqual([]);
    expect(net.opened).toEqual([previous.url]);
  });

  it("names the pictures the refilled draft did not take", async () => {
    net.missing = ["https://example.org/river.png"];
    expect((await update_copy(job())).copy?.handoff?.missing).toEqual(["https://example.org/river.png"]);
  });

  it("is a failure for a post, which X cannot edit", async () => {
    expect((await update_copy(job({ form: "short" }))).success).toBe(false);
    expect(net.opened).toEqual([]);
  });
});
