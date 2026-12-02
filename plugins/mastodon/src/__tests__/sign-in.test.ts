import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** moss as the plugin sees it: secrets and the browser. */
const moss = vi.hoisted(() => ({
  secrets: new Map<string, string>(),
  opened: [] as string[],
  answer: (_url: URL): Record<string, string> | Error => ({}),
  /** The hidden secrets the manifest declares: the only keys moss lets this plugin keep. */
  declared: new Set<string>(),
}));

/** The key names moss refuses (a path separator, NUL, `..`, a Windows device name, over 128 bytes), and any key the manifest does not declare as a hidden secret. */
function keyName(k: string): true {
  if (!k || /[/\\\0]/.test(k) || k.includes("..") || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(k) || k.length > 128) throw new Error(`secrets: InvalidName (${k})`);
  if (!moss.declared.has(k)) throw new Error(`'set_plugin_secret' refused: plugin 'mastodon' does not declare '${k}' as a hidden \`secret\` setting`);
  return true;
}

vi.mock("@symbiosis-lab/moss-api", () => ({
  getSecret: vi.fn(async (k: string) => keyName(k) && (moss.secrets.get(k) ?? null)),
  setSecret: vi.fn(async (k: string, v: string) => keyName(k) && void (v ? moss.secrets.set(k, v) : moss.secrets.delete(k))),
  startBrowserSignIn: vi.fn(async () => ({
    redirectUri: "http://127.0.0.1:5123/callback",
    open: async (url: string) => {
      moss.opened.push(url);
      const answer = moss.answer(new URL(url));
      if (answer instanceof Error) throw answer;
      return new URLSearchParams(answer);
    },
  })),
}));

import { copy_account } from "../main";
import { login, logout, serverOf, SESSION } from "../sign-in";
import manifest from "../../assets/manifest.json";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** example.social, a Mastodon server; not-mastodon.example answers something else. */
function fakeServer() {
  const calls: { path: string; body: any }[] = [];
  /** Each app by client_id, with the scopes it registered. */
  const apps = new Map<string, string[]>();
  let registered = 0;
  let challenge = "";
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const form = init.headers?.["content-type"] === "application/x-www-form-urlencoded";
    const body = !init.body ? {} : form ? Object.fromEntries(new URLSearchParams(init.body)) : JSON.parse(init.body);
    calls.push({ path: `${u.host}${u.pathname}`, body });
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
    // RFC 7009: GoToSocial answers a JSON body with 400.
    if (u.pathname === "/oauth/revoke") return form ? reply(200, {}) : reply(400, { error: "invalid_request" });
    return reply(404, {});
  }));
  moss.answer = (url) => {
    challenge = url.searchParams.get("code_challenge") ?? "";
    return { code: "the-code", state: url.searchParams.get("state") ?? "" };
  };
  return { calls, apps, registrations: () => calls.filter((c) => c.path === "example.social/api/v1/apps").length };
}

beforeEach(() => {
  moss.declared = new Set(manifest.contributes.channel.setup.settings.filter((s) => s.type === "secret" && s.hidden).map((s) => s.key));
  moss.secrets.clear();
  moss.opened.length = 0;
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

/** What moss's sign-in row writes to the plugin's settings before `login` runs. */
const typed = (server: string) => ({ config: { server } });

/** The hosts moss lets this plugin reach with `config`: its declared hosts and each `setting_hosts` setting's host. */
function allowed(config: Record<string, string>): string[] {
  const settings = manifest.contributes.channel.setup.settings as { key: string; type: string; hidden?: boolean }[];
  const named = manifest.network.setting_hosts.filter((key) => settings.some((s) => s.key === key && s.type === "string" && !s.hidden));
  return [...manifest.network.hosts, ...named.map((key) => new URL(`https://${config[key].replace(/^@?[^@]*@/, "").replace(/^https?:\/\//, "")}`).host)];
}

describe("login", () => {
  it("signs in to the server the sign-in row names, on its own page with PKCE, and names the account as copy_account does", async () => {
    const server = fakeServer();
    const result = await login(typed("@guo@example.social"));
    expect(result).toEqual({ status: "completed", account: { id: "example.social/7", name: "@guo@example.social", host: "example.social" } });

    const app = server.calls.find((c) => c.path === "example.social/api/v1/apps")!;
    expect(app.body).toMatchObject({ client_name: "moss", redirect_uris: "http://127.0.0.1:5123/callback" });
    const opened = new URL(moss.opened[0]);
    expect(opened.origin + opened.pathname).toBe("https://example.social/oauth/authorize");
    expect(Object.fromEntries(opened.searchParams)).toMatchObject({ client_id: "cid-1", redirect_uri: "http://127.0.0.1:5123/callback", code_challenge_method: "S256" });
    expect(JSON.parse(moss.secrets.get(SESSION)!)).toEqual({ server: "https://example.social", token: "tok-1", app: { client_id: "cid-1", client_secret: "secret-cid-1" } });
    expect([...moss.secrets.keys()]).toEqual([SESSION]);

    expect((await copy_account({ channel: "mastodon", config: typed("@guo@example.social").config })).copy?.account).toBe("example.social/7");
  });

  it("reaches only hosts moss's host check allows: the server is a drawn setting that setting_hosts names", async () => {
    const server = fakeServer();
    const config = typed("example.social").config;
    expect((await login({ config })).status).toBe("completed");
    await copy_account({ channel: "mastodon", config });
    await logout({ config });
    const hosts = new Set(server.calls.map((c) => c.path.split("/")[0]));
    expect([...hosts].filter((h) => !allowed(config).includes(h))).toEqual([]);
    expect(manifest.contributes.channel.syndication.host_setting).toBe("server");
  });

  it("registers with the exact address moss listens on, at each sign-in", async () => {
    const server = fakeServer();
    await login(typed("example.social"));
    expect((await login(typed("example.social"))).status).toBe("completed");
    expect(server.registrations()).toBe(2);
    expect(new URL(moss.opened[1]).searchParams.get("client_id")).toBe("cid-2");
  });

  it("answers cancelled when the person denies moss on the server's page, and keeps no session", async () => {
    fakeServer();
    moss.answer = () => ({ error: "access_denied", error_description: "The resource owner denied the request." });
    expect(await login(typed("example.social"))).toEqual({ status: "cancelled" });
    expect(moss.secrets.has("session")).toBe(false);
  });

  it("answers cancelled when the person closes the sign-in", async () => {
    fakeServer();
    moss.answer = () => Object.assign(new Error("sign-in cancelled"), { name: "SignInCancelled" });
    expect(await login(typed("example.social"))).toEqual({ status: "cancelled" });
  });

  it("names what was typed when it is not a server, before anything opens", async () => {
    const server = fakeServer();
    expect(await login(typed("guo"))).toEqual({ status: "failed", message: "guo is not a server address" });
    expect(await login({ config: {} })).toEqual({ status: "failed", message: "That is not a server address" });
    expect(moss.opened).toEqual([]);
    expect(server.calls).toEqual([]);
  });

  it("names a server that is not Mastodon, and registers nothing there", async () => {
    const server = fakeServer();
    expect(await login(typed("not-mastodon.example"))).toEqual({ status: "failed", message: "not-mastodon.example is not a Mastodon server" });
    expect(moss.opened).toEqual([]);
    expect(server.registrations()).toBe(0);
  });

  it("refuses an answer to a different sign-in", async () => {
    fakeServer();
    moss.answer = () => ({ code: "the-code", state: "someone-elses" });
    expect(await login(typed("example.social"))).toEqual({ status: "failed", message: "example.social answered a different sign-in" });
    expect(moss.secrets.has("session")).toBe(false);
  });
});

describe("a session from another server", () => {
  it("is signed out once the setting names a different server, and nothing is sent to the old one", async () => {
    const server = fakeServer();
    await login(typed("example.social"));
    const before = server.calls.length;
    expect(await copy_account({ channel: "mastodon", config: typed("other.example").config })).toEqual({ success: true, copy: { signed_out: true } });
    expect(await logout(typed("other.example"))).toEqual({ success: true });
    expect(server.calls.length).toBe(before);
  });
});

describe("logout", () => {
  it("revokes the token with the app it was issued to", async () => {
    const server = fakeServer();
    await login(typed("example.social"));
    expect(await logout(typed("example.social"))).toEqual({ success: true });
    expect(server.calls.at(-1)).toEqual({ path: "example.social/oauth/revoke", body: { client_id: "cid-1", client_secret: "secret-cid-1", token: "tok-1" } });
  });
});
