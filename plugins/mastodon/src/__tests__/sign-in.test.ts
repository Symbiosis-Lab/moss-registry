import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const moss = vi.hoisted(() => ({
  secrets: new Map<string, string>(),
  files: new Map<string, string>(),
  opened: [] as string[],
  answer: (_url: URL): Record<string, string> => ({}),
}));

vi.mock("@symbiosis-lab/moss-api", () => ({
  setSecret: vi.fn(async (k: string, v: string) => void moss.secrets.set(k, v)),
  readPluginFile: vi.fn(async (p: string) => {
    if (!moss.files.has(p)) throw new Error("not found");
    return moss.files.get(p)!;
  }),
  writePluginFile: vi.fn(async (p: string, v: string) => void moss.files.set(p, v)),
  startBrowserSignIn: vi.fn(async () => ({
    redirectUri: "http://127.0.0.1:5123/cb",
    open: async (url: string) => {
      moss.opened.push(url);
      return new URLSearchParams(moss.answer(new URL(url)));
    },
  })),
}));

import { login, serverOf } from "../sign-in";

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A Mastodon server's app registration and token exchange. */
function fakeServer() {
  const calls: { path: string; body: any }[] = [];
  let challenge = "";
  const reply = (status: number, body: unknown) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any) => {
    const u = new URL(url);
    const body = init?.body ? JSON.parse(init.body) : {};
    calls.push({ path: u.pathname, body });
    if (u.pathname === "/api/v1/apps") return reply(200, { client_id: "cid", client_secret: "csecret" });
    if (u.pathname === "/oauth/token") {
      const ok = body.code === "the-code" && body.client_secret === "csecret" && b64url(createHash("sha256").update(body.code_verifier).digest()) === challenge;
      return ok ? reply(200, { access_token: "tok-1", token_type: "Bearer" }) : reply(400, { error: "invalid_grant", error_description: "The provided authorization grant is invalid" });
    }
    return reply(404, {});
  }));
  // The browser: the person signs in and the server sends back its code.
  moss.answer = (url) => {
    challenge = url.searchParams.get("code_challenge") ?? "";
    return { code: "the-code", state: url.searchParams.get("state") ?? "" };
  };
  return calls;
}

beforeEach(() => {
  moss.secrets.clear();
  moss.files.clear();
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

describe("login", () => {
  it("registers moss on the server, signs in through the browser with PKCE, and keeps the token; the server stays in the settings moss wrote", async () => {
    const calls = fakeServer();
    moss.files.set("config.json", JSON.stringify({ kept: 1 }));
    expect(await login({ config: { server: "@guo@example.social" } })).toEqual({ success: true });

    expect(calls[0]).toEqual({ path: "/api/v1/apps", body: { client_name: "moss", redirect_uris: "http://127.0.0.1:5123/cb", scopes: "read:accounts read:statuses write:statuses", website: "https://mosspub.com" } });
    const opened = new URL(moss.opened[0]);
    expect(opened.origin + opened.pathname).toBe("https://example.social/oauth/authorize");
    expect(Object.fromEntries(opened.searchParams)).toMatchObject({ response_type: "code", client_id: "cid", redirect_uri: "http://127.0.0.1:5123/cb", code_challenge_method: "S256" });
    expect(calls[1].body).toMatchObject({ grant_type: "authorization_code", redirect_uri: "http://127.0.0.1:5123/cb" });
    expect(moss.secrets.get("access_token")).toBe("tok-1");
    expect(moss.files.get("config.json")).toBe(JSON.stringify({ kept: 1 }));
  });

  it("keeps nothing when the person refuses on the server's page", async () => {
    fakeServer();
    moss.answer = () => ({ error: "access_denied", error_description: "The resource owner denied the request." });
    expect(await login({ config: { server: "example.social" } })).toEqual({ success: false, message: "The resource owner denied the request." });
    expect(moss.secrets.size).toBe(0);
  });

  it("refuses an answer to a different sign-in", async () => {
    fakeServer();
    moss.answer = () => ({ code: "the-code", state: "someone-elses" });
    expect((await login({ config: { server: "example.social" } })).success).toBe(false);
    expect(moss.secrets.size).toBe(0);
  });

  it("asks for the server before opening anything", async () => {
    fakeServer();
    expect(await login({ config: {} })).toEqual({ success: false, message: "Mastodon needs your server, such as mastodon.social" });
    expect(moss.opened).toEqual([]);
  });
});
