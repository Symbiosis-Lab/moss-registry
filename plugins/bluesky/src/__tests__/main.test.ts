import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@symbiosis-lab/moss-api", () => ({ getSecret: vi.fn(), setSecret: vi.fn(), startBrowserSignIn: vi.fn() }));
// The signed-in account; oauth.test.ts covers how it is earned and kept.
const { account } = vi.hoisted(() => ({ account: vi.fn() }));
vi.mock("../oauth", async (actual) => ({ ...(await actual<typeof import("../oauth")>()), account }));
import { SignedOut } from "../oauth";
const signedIn = () =>
  account.mockResolvedValue({ pds: "http://pds.test", did: "did:plc:alex", handle: "alex.example.org", fetch: (url: string, init: any) => fetch(url, init) });

import { copy_account, delete_copy, find_copy, linkFacets, publish_copy, type CopyJob } from "../main";
import { recordKey } from "../atproto";

/** An in-memory data server: one repo, the calls the plugin makes. */
function fakePds(opts: { maxText?: number } = {}) {
  signedIn();
  const records = new Map<string, any>();
  const calls: string[] = [];
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  const fetchFn = vi.fn(async (url: string, init: any) => {
    const u = new URL(url);
    const method = u.pathname.replace("/xrpc/", "");
    calls.push(method);
    const body = init?.body ? JSON.parse(init.body) : {};
    switch (method) {
      case "com.atproto.repo.createRecord": {
        if (records.has(body.rkey)) return reply(400, { error: "InvalidRequest", message: "Record already exists" });
        if ((body.record.text as string).length > (opts.maxText ?? 300)) return reply(400, { error: "InvalidRecord", message: "Record/text must not be longer than 300 graphemes" });
        records.set(body.rkey, body.record);
        return reply(200, { uri: `at://did:plc:alex/app.bsky.feed.post/${body.rkey}`, cid: `cid-${body.rkey}` });
      }
      case "com.atproto.repo.getRecord": {
        const rkey = u.searchParams.get("rkey")!;
        if (!records.has(rkey)) return reply(400, { error: "RecordNotFound", message: "Could not locate record" });
        return reply(200, { uri: `at://did:plc:alex/app.bsky.feed.post/${rkey}`, cid: `cid-${rkey}`, value: records.get(rkey) });
      }
      case "com.atproto.repo.deleteRecord":
        records.delete(body.rkey);
        return reply(200, {});
    }
    return reply(404, { error: "MethodNotImplemented" });
  });
  vi.stubGlobal("fetch", fetchFn);
  return { records, calls };
}

function job(over: Partial<CopyJob> = {}): CopyJob {
  return {
    op: "publish",
    channel: "bluesky",
    idempotency_key: "0123456789abcdef0123456789abcdef",
    post: { url: "https://notes.example.org/notes/a/", source_path: "notes/a.md", title: "", lang: "en", date: "2026-11-06T14:32:00Z" },
    form: "short",
    parts: [{ text: "Autumn's first hotpot https://example.org", links: ["https://example.org"] }],
    config: {},
    ...over,
  };
}

beforeEach(() => vi.unstubAllGlobals());

describe("publish_copy", () => {
  it("posts the text with its link marked up and returns the copy's address", async () => {
    const pds = fakePds();
    const r = await publish_copy(job());
    expect(r.success).toBe(true);
    expect(r.copy?.url).toMatch(/^https:\/\/bsky\.app\/profile\/alex\.example\.org\/post\/[2-7a-z]{13}$/);
    const [record] = [...pds.records.values()];
    expect(record.text).toBe("Autumn's first hotpot https://example.org");
    expect(record.langs).toEqual(["en"]);
    expect(record.facets[0].features[0].uri).toBe("https://example.org");
  });

  it("posts a thread as replies, each to the one before and all to the first", async () => {
    const pds = fakePds();
    const r = await publish_copy(job({ form: "thread", parts: [{ text: "One.", links: [] }, { text: "Two.", links: [] }, { text: "Three.", links: [] }] }));
    expect(r.copy?.parts).toHaveLength(2);
    const [first, second, third] = [...pds.records.values()];
    expect(first.reply).toBeUndefined();
    expect(second.reply.root.uri).toBe(r.copy?.id);
    expect(third.reply.parent.uri).toBe(r.copy?.parts?.[0].id);
    expect(third.reply.root.uri).toBe(r.copy?.id);
  });

  it("is safe to retry: a second send lands on the records the first made", async () => {
    const pds = fakePds();
    const first = await publish_copy(job({ form: "thread", parts: [{ text: "One.", links: [] }, { text: "Two.", links: [] }] }));
    const again = await publish_copy(job({ form: "thread", parts: [{ text: "One.", links: [] }, { text: "Two.", links: [] }] }));
    expect(again.copy?.id).toBe(first.copy?.id);
    expect(pds.records.size).toBe(2);
  });

  it("attaches a link card to a teaser", async () => {
    const pds = fakePds();
    await publish_copy(job({ form: "teaser", teaser: { title: "Autumn", description: "About the season.", url: "https://notes.example.org/a/" } }));
    const [record] = [...pds.records.values()];
    expect(record.embed.external).toEqual({ uri: "https://notes.example.org/a/", title: "Autumn", description: "About the season." });
  });

  it("names the kind of refusal: no sign-in is auth, a text the server will not take is content", async () => {
    fakePds();
    account.mockRejectedValue(new SignedOut("sign in to Bluesky first"));
    expect((await publish_copy(job())).copy?.refused?.cause).toBe("auth");
    fakePds({ maxText: 5 });
    const r = await publish_copy(job());
    expect(r.success).toBe(false);
    expect(r.copy?.refused).toEqual({ cause: "content", message: "Record/text must not be longer than 300 graphemes" });
  });
});

describe("copy_account", () => {
  it("names the account by its DID and handle, says signed out without a sign-in, and fails on anything else", async () => {
    fakePds();
    expect(await copy_account()).toEqual({ success: true, copy: { account: "did:plc:alex", name: "@alex.example.org" } });
    account.mockRejectedValue(new SignedOut("Bluesky signed moss out"));
    expect(await copy_account()).toEqual({ success: true, copy: { signed_out: true } });
    account.mockRejectedValue(new Error("network down"));
    expect((await copy_account()).success).toBe(false);
  });
});

describe("find_copy and delete_copy", () => {
  it("finds a copy an interrupted send made, and reports none when there is none", async () => {
    fakePds();
    expect((await find_copy(job({ op: "find" }))).copy).toEqual({ absent: true });
    const posted = await publish_copy(job());
    expect((await find_copy(job({ op: "find" }))).copy?.id).toBe(posted.copy?.id);
  });

  it("lands a retry on the first send's records though the post's date changed in between", async () => {
    const pds = fakePds();
    const parts = [{ text: "One.", links: [] }, { text: "Two.", links: [] }];
    const first = await publish_copy(job({ form: "thread", parts }));
    const again = await publish_copy(job({ form: "thread", parts, post: { ...job().post, date: "2027-01-02T09:00:00Z" } }));
    expect(pds.records.size).toBe(2);
    expect(again.copy).toEqual(first.copy);
  });

  it("finds every part of a thread an interrupted send made, so a later delete can remove them all", async () => {
    fakePds();
    const parts = [{ text: "One.", links: [] }, { text: "Two.", links: [] }, { text: "Three.", links: [] }];
    const posted = await publish_copy(job({ form: "thread", parts }));
    const found = await find_copy(job({ op: "find", form: "thread", parts, post: { ...job().post, date: "2027-01-02T09:00:00Z" } }));
    expect(found.copy).toEqual(posted.copy);
  });

  it("returns a thread's earlier parts when a retry's post was shortened, so none is left untracked", async () => {
    const pds = fakePds();
    const parts = [{ text: "One.", links: [] }, { text: "Two.", links: [] }, { text: "Three.", links: [] }];
    const first = await publish_copy(job({ form: "thread", parts }));
    const again = await publish_copy(job({ form: "short", parts: parts.slice(0, 1) }));
    expect(pds.records.size).toBe(3);
    expect(again.copy).toEqual(first.copy);
  });

  it("returns every earlier part however long the thread was", async () => {
    const pds = fakePds();
    const parts = Array.from({ length: 101 }, (_, i) => ({ text: `Part ${i + 1}.`, links: [] }));
    await publish_copy(job({ form: "thread", parts }));
    const again = await publish_copy(job({ form: "thread", parts: parts.slice(0, 100) }));
    expect(pds.records.size).toBe(101);
    expect(again.copy?.parts).toHaveLength(100);
  });

  it("removes every part of a thread", async () => {
    const pds = fakePds();
    const posted = await publish_copy(job({ form: "thread", parts: [{ text: "One.", links: [] }, { text: "Two.", links: [] }] }));
    const r = await delete_copy(job({ op: "delete", previous: { id: posted.copy!.id!, url: posted.copy!.url!, parts: posted.copy!.parts! } }));
    expect(r.success).toBe(true);
    expect(pds.records.size).toBe(0);
  });

  it("removes a copy whose record lists no parts", async () => {
    const pds = fakePds();
    const posted = await publish_copy(job());
    const r = await delete_copy(job({ op: "delete", previous: { id: posted.copy!.id!, url: posted.copy!.url! } }));
    expect(r.success).toBe(true);
    expect(pds.records.size).toBe(0);
  });
});

describe("record keys and facets", () => {
  it("a record key is a 13-character TID, the same for a part on every send and different per part", () => {
    const a = recordKey("0123456789abcdef0123456789abcdef", 0);
    expect(a).toMatch(/^[2-7a-z]{13}$/);
    expect(recordKey("0123456789abcdef0123456789abcdef", 0)).toBe(a);
    expect(recordKey("0123456789abcdef0123456789abcdef", 1)).not.toBe(a);
    expect(recordKey("fedcba9876543210fedcba9876543210", 0)).not.toBe(a);
  });

  it("a record key is different for every part of a long thread", () => {
    const keys = new Set(Array.from({ length: 2048 }, (_, i) => recordKey("0123456789abcdef0123456789abcdef", i)));
    expect(keys.size).toBe(2048);
  });

  it("facet offsets count UTF-8 bytes, so a link after Chinese text is marked where it is", () => {
    const text = "秋天 https://example.org";
    const [facet] = linkFacets(text, ["https://example.org"]) as any[];
    expect(facet.index).toEqual({ byteStart: 7, byteEnd: 7 + "https://example.org".length });
  });
});

describe("the bundle global", () => {
  it("names every hook moss calls", async () => {
    const plugin: Record<string, unknown> = await import("../main");
    for (const hook of ["login", "publish_copy", "find_copy", "delete_copy", "copy_account"]) expect(typeof plugin[hook], hook).toBe("function");
  });
});
