import { afterEach, describe, expect, it, vi } from "vitest";
import { panelAccount, panelSignIn, SessionEnded, type Cookie, type SignInApi } from "../../../panel-sign-in";

function fakeApi(jar: () => Cookie[] | null) {
  const seen = { opened: [] as string[], tasks: [] as string[], files: {} as Record<string, string> };
  const api: SignInApi = {
    startTask: async () => ({
      awaiting: async () => {},
      succeeded: async (m?: string) => { seen.tasks.push(`succeeded: ${m}`); },
      failed: async (m: string) => { seen.tasks.push(`failed: ${m}`); },
    }),
    getPluginCookie: async () => jar(),
    openBrowser: async (url) => { seen.opened.push(url); return { closed: new Promise(() => {}) }; },
    closeBrowser: async () => { throw new Error("already closed"); },
    pluginFileExists: async (path) => path in seen.files,
    readPluginFile: async (path) => { if (!(path in seen.files)) throw new Error("not found"); return seen.files[path]; },
    writePluginFile: async (path, content) => { seen.files[path] = content; },
  };
  return { api, seen };
}

const site = (account = vi.fn(async (s: { key: string; id?: string }) => ({ boundUserName: s.id! }))) => ({
  name: "Net",
  url: "https://net.example/sign-in",
  session: (cookies: Cookie[]) => {
    const key = cookies.find((c) => c.name === "sid")?.value;
    return key ? { key, id: cookies.find((c) => c.name === "uid")?.value } : null;
  },
  ready: (s: { id?: string }) => !!s.id,
  account,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("panelSignIn", () => {
  it("fails outside the app, opening nothing", async () => {
    const { api, seen } = fakeApi(() => null);
    expect(await panelSignIn(api, site())).toEqual({ success: false, message: "Sign-in to Net failed: Net's cookies can be read only in the moss app" });
    expect(seen.opened).toEqual([]);
  });

  it("waits past a session not yet ready, and a panel that fails to close is no failure", async () => {
    let jar: Cookie[] = [{ name: "sid", value: "a" }];
    const { api, seen } = fakeApi(() => jar);
    const account = vi.fn(async (s: { key: string; id?: string }) => ({ boundUserName: s.id! }));
    vi.useFakeTimers();
    const done = panelSignIn(api, site(account));
    await vi.advanceTimersByTimeAsync(2000);
    expect(seen.opened).toEqual(["https://net.example/sign-in"]);
    jar = [{ name: "sid", value: "b" }];
    await vi.advanceTimersByTimeAsync(2000);
    expect(account).not.toHaveBeenCalled();
    jar = [{ name: "sid", value: "b" }, { name: "uid", value: "9" }];
    await vi.advanceTimersByTimeAsync(2000);
    expect(await done).toEqual({ success: true, message: "Signed in to Net as @9" });
    expect(JSON.parse(seen.files["config.json"])).toEqual({ boundUserName: "9" });
  });

  it("keeps the panel open while the network says the session cookie is not signed in", async () => {
    let jar: Cookie[] = [];
    const { api, seen } = fakeApi(() => jar);
    let closes = 0;
    api.closeBrowser = async () => { closes++; };
    let signedIn = false;
    const account = vi.fn(async (s: { key: string; id?: string }) => {
      if (!signedIn) throw new SessionEnded("Net answered 401");
      return { boundUserName: s.id! };
    });
    vi.useFakeTimers();
    const done = panelSignIn(api, { ...site(account), sessionBeforeSignIn: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.opened).toEqual(["https://net.example/sign-in"]);
    jar = [{ name: "sid", value: "a" }, { name: "uid", value: "9" }];
    await vi.advanceTimersByTimeAsync(4000);
    expect(account).toHaveBeenCalledTimes(1);
    expect(closes).toBe(0);
    signedIn = true;
    await vi.advanceTimersByTimeAsync(10000);
    expect(await done).toEqual({ success: true, message: "Signed in to Net as @9" });
    expect(closes).toBe(1);
  });

  it("tries a refused cookie again every 10 seconds where the network sets it before sign-in", async () => {
    const jar: Cookie[] = [{ name: "sid", value: "a" }, { name: "uid", value: "9" }];
    const { api } = fakeApi(() => jar);
    let signedIn = false;
    const account = vi.fn(async (s: { key: string; id?: string }) => {
      if (!signedIn) throw new SessionEnded("Net answered 401");
      return { boundUserName: s.id! };
    });
    vi.useFakeTimers();
    let answer: unknown = "waiting";
    void panelSignIn(api, { ...site(account), sessionBeforeSignIn: true }).then((r) => (answer = r));
    await vi.advanceTimersByTimeAsync(8000);
    expect(account).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(account).toHaveBeenCalledTimes(2);
    signedIn = true;
    await vi.advanceTimersByTimeAsync(10000);
    expect(answer).toEqual({ success: true, message: "Signed in to Net as @9" });
    expect(account).toHaveBeenCalledTimes(3);
  });

  it("reads a refused cookie once elsewhere, and waits for the new one a sign-in sets", async () => {
    let jar: Cookie[] = [{ name: "sid", value: "a" }, { name: "uid", value: "9" }];
    const { api } = fakeApi(() => jar);
    const account = vi.fn(async (s: { key: string; id?: string }) => {
      if (s.key === "a") throw new SessionEnded("Net answered 401");
      return { boundUserName: s.id! };
    });
    vi.useFakeTimers();
    let answer: unknown = "waiting";
    void panelSignIn(api, site(account)).then((r) => (answer = r));
    await vi.advanceTimersByTimeAsync(60000);
    expect(account).toHaveBeenCalledTimes(1);
    expect(account.mock.calls[0][2]).toBe(true);
    jar = [{ name: "sid", value: "b" }, { name: "uid", value: "9" }];
    await vi.advanceTimersByTimeAsync(2000);
    expect(answer).toEqual({ success: true, message: "Signed in to Net as @9" });
    expect(account).toHaveBeenCalledTimes(2);
    expect(account.mock.calls[1][2]).toBe(false);
  });

  it("closes the panel and fails when the account read fails for another reason", async () => {
    let jar: Cookie[] = [];
    const { api, seen } = fakeApi(() => jar);
    let closes = 0;
    api.closeBrowser = async () => { closes++; };
    const account = vi.fn(async () => { throw new Error("Net answered 503"); });
    vi.useFakeTimers();
    let answer: unknown = "waiting";
    void panelSignIn(api, site(account)).then((r) => (answer = r));
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.opened).toEqual(["https://net.example/sign-in"]);
    jar = [{ name: "sid", value: "a" }, { name: "uid", value: "9" }];
    await vi.advanceTimersByTimeAsync(2000);
    expect(answer).toEqual({ success: false, message: "Sign-in to Net failed: Net answered 503" });
    expect(closes).toBe(1);
  });

  it("stops waiting, as dismissed, once the cookies can no longer be read", async () => {
    let jar: Cookie[] | null = [];
    const { api, seen } = fakeApi(() => jar);
    vi.useFakeTimers();
    let answer: unknown = "waiting";
    void panelSignIn(api, site()).then((r) => (answer = r));
    await vi.advanceTimersByTimeAsync(2000);
    expect(seen.opened).toEqual(["https://net.example/sign-in"]);
    jar = null;
    await vi.advanceTimersByTimeAsync(2000);
    expect(answer).toEqual({ success: true, message: "Sign-in dismissed" });
    expect(seen.files["config.json"]).toBeUndefined();
  });

  it("fails on a config.json it cannot read, before asking the network, and leaves the file as it was", async () => {
    const { api, seen } = fakeApi(() => [{ name: "sid", value: "a" }, { name: "uid", value: "9" }]);
    seen.files["config.json"] = '{"publication": "https://ada.substack.com",';
    const account = vi.fn(async (s: { key: string; id?: string }) => ({ boundUserName: s.id! }));
    const r = await panelSignIn(api, site(account));
    expect(r.success).toBe(false);
    expect(account).not.toHaveBeenCalled();
    expect(seen.files["config.json"]).toBe('{"publication": "https://ada.substack.com",');
  });

  it("keeps every other key in config.json", async () => {
    const { api, seen } = fakeApi(() => [{ name: "sid", value: "a" }, { name: "uid", value: "9" }]);
    seen.files["config.json"] = '{"publication": "https://ada.substack.com"}';
    expect((await panelSignIn(api, site())).success).toBe(true);
    expect(JSON.parse(seen.files["config.json"])).toMatchObject({ publication: "https://ada.substack.com", boundUserName: "9" });
  });
});

describe("panelAccount", () => {
  const signedIn = (sid: string) => () => [{ name: "sid", value: sid }, { name: "uid", value: "9" }];
  const bound = async (sid: string) => {
    const { api, seen } = fakeApi(signedIn(sid));
    await panelSignIn(api, site(vi.fn(async () => ({ boundUserName: "ada", boundUserId: "9" }))));
    return JSON.parse(seen.files["config.json"]);
  };

  it("names the account the panel's session was recorded with", async () => {
    const config = await bound("a");
    expect(await panelAccount(fakeApi(signedIn("a")).api, site(), config)).toEqual({ success: true, copy: { account: "9", name: "@ada" } });
  });

  it("answers the account the session names, else the one recorded, and none when neither says", async () => {
    expect(await panelAccount(fakeApi(signedIn("b")).api, site(), { boundUserId: "8", boundUserName: "bo" })).toEqual({ success: true, copy: { account: "9" } });
    const unnamed = fakeApi(() => [{ name: "sid", value: "a" }]).api;
    expect(await panelAccount(unnamed, site(), { boundUserId: "8", boundUserName: "bo", boundUserHandle: "" })).toEqual({ success: true, copy: { account: "8", name: "bo" } });
    expect(await panelAccount(unnamed, site(), {})).toEqual({ success: true, copy: {} });
  });

  it("is signed out only when the cookies were read and hold no session", async () => {
    expect(await panelAccount(fakeApi(() => []).api, site(), {})).toEqual({ success: true, copy: { signed_out: true } });
    expect(await panelAccount(fakeApi(() => null).api, site(), {})).toEqual({ success: false, message: "Net's session can be read only in the moss app" });
    const { api } = fakeApi(() => []);
    api.getPluginCookie = async () => { throw new Error("gone"); };
    expect(await panelAccount(api, site(), {}, async () => true)).toEqual({ success: false, message: "Net's session could not be read: gone" });
  });

  it("leaves copies untied without a session when they are sent some other way", async () => {
    expect(await panelAccount(fakeApi(() => []).api, site(), {}, async () => true)).toEqual({ success: true, copy: {} });
    expect(await panelAccount(fakeApi(() => null).api, site(), {}, async () => true)).toEqual({ success: true, copy: {} });
  });
});
