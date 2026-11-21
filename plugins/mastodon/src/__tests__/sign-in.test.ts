import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** moss as the plugin sees it: secrets, the panel and the browser. `picks` are what the person types in the panel, in turn; `null` closes it. */
const moss = vi.hoisted(() => ({
  secrets: new Map<string, string>(),
  pages: [] as string[],
  refusals: [] as string[],
  picks: [] as (string | null)[],
  opened: [] as string[],
  handlers: new Map<string, (payload: any) => void>(),
  answer: (_url: URL): Record<string, string> | Error => ({}),
}));

/** The key names moss refuses: a path separator, NUL, `..`, a Windows device name, over 128 bytes. */
function keyName(k: string): true {
  if (!k || /[/\\\0]/.test(k) || k.includes("..") || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(k) || k.length > 128) throw new Error(`secrets: InvalidName (${k})`);
  return true;
}

vi.mock("@symbiosis-lab/moss-api", () => {
  const next = () =>
    queueMicrotask(() => {
      const typed = moss.picks.shift();
      if (typed === null || typed === undefined) moss.handlers.get("browser-closed")?.({});
      else moss.handlers.get("mastodon:server")?.({ typed });
    });
  return {
    getSecret: vi.fn(async (k: string) => keyName(k) && (moss.secrets.get(k) ?? null)),
    setSecret: vi.fn(async (k: string, v: string) => keyName(k) && void (v ? moss.secrets.set(k, v) : moss.secrets.delete(k))),
    onEvent: vi.fn(async (name: string, handler: (p: any) => void) => {
      moss.handlers.set(name, handler);
      return () => moss.handlers.delete(name);
    }),
    emitEvent: vi.fn(async (name: string, payload: any) => {
      if (name === "mastodon:server-refused") {
        moss.refusals.push(payload.message);
        next();
      }
    }),
    openBrowserWithHtml: vi.fn(async (html: string) => {
      moss.pages.push(html);
      next();
    }),
    startBrowserSignIn: vi.fn(async () => ({
      redirectUri: "http://127.0.0.1:5123/callback",
      open: async (url: string) => {
        moss.opened.push(url);
        const answer = moss.answer(new URL(url));
        if (answer instanceof Error) throw answer;
        return new URLSearchParams(answer);
      },
    })),
  };
});

import { copy_account } from "../main";
import { appKey, login, logout, serverOf } from "../sign-in";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** example.social, a Mastodon server; not-mastodon.example answers something else. */
function fakeServer(opts: { listFails?: boolean } = {}) {
  const calls: { path: string; body: any }[] = [];
  /** Each app by client_id, with the scopes it registered. */
  const apps = new Map<string, string[]>();
  let registered = 0;
  let challenge = "";
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : {};
    calls.push({ path: `${u.host}${u.pathname}`, body });
    if (u.host === "api.joinmastodon.org") return opts.listFails ? reply(503, {}) : reply(200, [{ domain: "example.social", description: "A server", total_users: "12000" }]);
    if (u.host !== "example.social") return reply(200, { title: "a blog" });
    if (u.pathname === "/api/v1/instance") return reply(200, { version: "4.3.0" });
    if (u.pathname === "/api/v1/apps") {
      const id = `cid-${++registered}`;
      apps.set(id, String(body.scopes).split(" "));
      return reply(200, { client_id: id, client_secret: `secret-${id}` });
    }
    if (u.pathname === "/oauth/token") {
      if (!apps.has(body.client_id) || body.client_secret !== `secret-${body.client_id}`) return reply(401, { error: "invalid_client", error_description: "Client authentication failed" });
      if (!String(body.scope ?? "").split(" ").every((s) => apps.get(body.client_id)!.includes(s))) return reply(400, { error: "invalid_scope" });
      if (body.grant_type === "client_credentials") return reply(200, { access_token: "app-token" });
      const ok = body.code === "the-code" && b64url(createHash("sha256").update(body.code_verifier).digest()) === challenge;
      return ok ? reply(200, { access_token: "tok-1" }) : reply(400, { error: "invalid_grant" });
    }
    if (u.pathname === "/api/v1/accounts/verify_credentials") return init.headers?.authorization === "Bearer tok-1" ? reply(200, { id: "7", username: "guo" }) : reply(401, {});
    if (u.pathname === "/oauth/revoke") return reply(200, {});
    return reply(404, {});
  }));
  moss.answer = (url) => {
    challenge = url.searchParams.get("code_challenge") ?? "";
    return { code: "the-code", state: url.searchParams.get("state") ?? "" };
  };
  return { calls, apps, registrations: () => calls.filter((c) => c.path === "example.social/api/v1/apps").length };
}

beforeEach(() => {
  moss.secrets.clear();
  moss.pages.length = 0;
  moss.refusals.length = 0;
  moss.picks = [];
  moss.opened.length = 0;
  moss.handlers.clear();
});

describe("serverOf", () => {
  it("takes a server name, an address or a whole account", () => {
    expect(serverOf("mastodon.social")).toBe("https://mastodon.social");
    expect(serverOf(" https://mastodon.social/ ")).toBe("https://mastodon.social");
    expect(serverOf("@guo@mastodon.social")).toBe("https://mastodon.social");
    expect(serverOf("guo@hachyderm.io")).toBe("https://hachyderm.io");
    expect(serverOf("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
  });

  it("refuses what is not a server", () => {
    for (const typed of ["", "guo", "http://mastodon.social", "javascript:alert(1)", "@guo"]) expect(serverOf(typed), typed).toBeNull();
  });
});

describe("appKey", () => {
  it("keys a server by its host as the URL standard writes it, a name moss can keep", () => {
    expect(appKey("https://Example.Social:8443")).toBe("app-example.social_8443");
    expect(appKey("https://bücher.social")).toBe("app-xn--bcher-kva.social");
  });
});

describe("login", () => {
  it("asks the server in the panel, signs in on its own page with PKCE, and names the account as copy_account does", async () => {
    const server = fakeServer();
    moss.picks = ["@guo@example.social"];
    const result = await login();
    expect(result).toEqual({ status: "completed", account: { id: "example.social/7", name: "@guo@example.social", host: "example.social" } });

    const app = server.calls.find((c) => c.path === "example.social/api/v1/apps")!;
    expect(app.body).toMatchObject({ client_name: "moss", redirect_uris: "http://127.0.0.1/callback" });
    const opened = new URL(moss.opened[0]);
    expect(opened.origin + opened.pathname).toBe("https://example.social/oauth/authorize");
    expect(Object.fromEntries(opened.searchParams)).toMatchObject({ client_id: "cid-1", redirect_uri: "http://127.0.0.1:5123/callback", code_challenge_method: "S256" });
    expect(JSON.parse(moss.secrets.get("session")!)).toEqual({ server: "https://example.social", token: "tok-1" });
    expect(moss.pages[0]).toContain('data-domain="example.social"');

    expect((await copy_account({ channel: "mastodon", config: {} })).copy?.account).toBe("example.social/7");
  });

  it("registers on a server once and reuses the app at every later sign-in", async () => {
    const server = fakeServer();
    moss.picks = ["example.social"];
    await login();
    moss.picks = ["example.social"];
    expect((await login()).status).toBe("completed");
    expect(server.registrations()).toBe(1);
  });

  it("registers again, once, when the server has forgotten the stored app", async () => {
    const server = fakeServer();
    moss.picks = ["example.social"];
    await login();
    server.apps.clear();
    moss.picks = ["example.social"];
    expect((await login()).status).toBe("completed");
    expect(server.registrations()).toBe(2);
    expect(new URL(moss.opened[1]).searchParams.get("client_id")).toBe("cid-2");
  });

  it("answers cancelled when the person denies moss on the server's page, and keeps no session", async () => {
    fakeServer();
    moss.picks = ["example.social"];
    moss.answer = () => ({ error: "access_denied", error_description: "The resource owner denied the request." });
    expect(await login()).toEqual({ status: "cancelled" });
    expect(moss.secrets.has("session")).toBe(false);
  });

  it("answers cancelled when the person closes the sign-in panel", async () => {
    fakeServer();
    moss.picks = ["example.social"];
    moss.answer = () => Object.assign(new Error("sign-in cancelled"), { name: "SignInCancelled" });
    expect(await login()).toEqual({ status: "cancelled" });
  });

  it("answers cancelled when the person closes the picker, before anything opens", async () => {
    const server = fakeServer();
    moss.picks = [null];
    expect(await login()).toEqual({ status: "cancelled" });
    expect(moss.opened).toEqual([]);
    expect(server.registrations()).toBe(0);
  });

  it("keeps the person in the picker when the server is not Mastodon, then signs in to the next", async () => {
    fakeServer();
    moss.picks = ["not-mastodon.example", "guo", "example.social"];
    expect((await login()).status).toBe("completed");
    expect(moss.refusals).toEqual(["not-mastodon.example is not a Mastodon server", "guo is not a server address"]);
    expect(moss.pages).toHaveLength(1);
  });

  it("still asks for the server when the server list does not load", async () => {
    fakeServer({ listFails: true });
    moss.picks = ["example.social"];
    expect((await login()).status).toBe("completed");
    expect(moss.pages[0]).toContain('id="server"');
    expect(moss.pages[0]).not.toContain("data-domain");
  });

  it("fails, rather than waits, when the picker cannot open", async () => {
    fakeServer();
    const { openBrowserWithHtml } = await import("@symbiosis-lab/moss-api");
    vi.mocked(openBrowserWithHtml).mockRejectedValueOnce(new Error("the panel did not open"));
    expect(await login()).toEqual({ status: "failed", message: "the panel did not open" });
  });

  it("fails, rather than waits, when the picker cannot show why a server was refused", async () => {
    fakeServer();
    moss.picks = ["guo"];
    const { emitEvent } = await import("@symbiosis-lab/moss-api");
    vi.mocked(emitEvent).mockRejectedValueOnce(new Error("the panel is gone"));
    expect(await login()).toEqual({ status: "failed", message: "the panel is gone" });
  });

  it("refuses an answer to a different sign-in", async () => {
    fakeServer();
    moss.picks = ["example.social"];
    moss.answer = () => ({ code: "the-code", state: "someone-elses" });
    expect(await login()).toEqual({ status: "failed", message: "example.social answered a different sign-in" });
    expect(moss.secrets.has("session")).toBe(false);
  });
});

describe("logout", () => {
  it("revokes the token on its server and keeps the app for the next sign-in", async () => {
    const server = fakeServer();
    moss.picks = ["example.social"];
    await login();
    expect(await logout()).toEqual({ success: true });
    expect(server.calls.at(-1)).toEqual({ path: "example.social/oauth/revoke", body: { client_id: "cid-1", client_secret: "secret-cid-1", token: "tok-1" } });
    expect(moss.secrets.has("app-example.social")).toBe(true);
  });
});
