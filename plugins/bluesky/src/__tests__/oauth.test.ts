import { beforeEach, describe, expect, it, vi } from "vitest";

const { secrets, browser, env } = vi.hoisted(() => ({
  secrets: new Map<string, string>(),
  env: new Map<string, string>(),
  browser: { open: undefined as undefined | ((url: string) => Promise<URLSearchParams>) },
}));
vi.mock("@symbiosis-lab/moss-api", () => ({
  getSecret: vi.fn(async (k: string) => secrets.get(k) ?? null),
  getPluginEnvVar: vi.fn(async (k: string) => env.get(k) ?? null),
  setSecret: vi.fn(async (k: string, v: string) => void secrets.set(k, v)),
  startBrowserSignIn: vi.fn(async () => ({ redirectUri: "http://127.0.0.1:53682/callback", open: (url: string) => browser.open!(url) })),
}));

import { account, accountOf, CLIENT_ID, clientIdFor, ISSUER, issuerOf, login, logout, SignedOut } from "../oauth";
import manifest from "../../assets/manifest.json";

const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (t: string) => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))));

/** What https://mosspub.com/oauth/bluesky-client.json serves (public moss site/oauth/bluesky-client.json). */
const PUBLISHED_CLIENTS: Record<string, any> = {
  "https://mosspub.com/oauth/bluesky-client.json": {
    client_id: "https://mosspub.com/oauth/bluesky-client.json",
    application_type: "native",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    redirect_uris: ["http://127.0.0.1/callback"],
    scope: "atproto transition:generic",
    token_endpoint_auth_method: "none",
    dpop_bound_access_tokens: true,
  },
};

/** Why the server would refuse this PAR's client, as atproto's OAuth profile checks it; a loopback redirect may carry any port. */
function clientRefusal(par: Record<string, string>): string | null {
  const meta = PUBLISHED_CLIENTS[par.client_id];
  if (!meta || meta.client_id !== par.client_id) return `no client metadata at ${par.client_id}`;
  const redirect = new URL(par.redirect_uri);
  redirect.port = "";
  if (!meta.redirect_uris.includes(redirect.href)) return `${par.redirect_uri} is not a registered redirect`;
  const allowed = meta.scope.split(" ");
  if (!par.scope.split(" ").every((s: string) => allowed.includes(s))) return `scope ${par.scope} is beyond ${meta.scope}`;
  return null;
}

/**
 * bsky.social's authorization server, the account's PDS and the PLC directory,
 * as atproto's OAuth profile describes them: PAR and the token endpoint ask
 * for a nonce first, every proof is checked against its key, and the PDS
 * takes only a token bound to the key that proves it.
 */
function fakeNetwork(opts: { refreshRefused?: boolean; otherIssuer?: boolean } = {}) {
  const PDS = "https://morel.us-east.host.bsky.network";
  const pars = new Map<string, Record<string, string>>();
  const codes = new Map<string, { par: Record<string, string>; jkt: string }>();
  const tokens = new Map<string, string>(); // access token -> key thumbprint
  const seen = { proofs: 0, refreshed: 0, posted: 0, revoked: [] as Record<string, string>[], hosts: new Set<string>() };
  let nonce = "n1";
  const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
    ok: status < 400,
    status,
    headers: { get: (k: string) => ({ ...headers })[k.toLowerCase()] ?? null },
    text: async () => JSON.stringify(body),
  });

  /** The proof's key thumbprint when it is valid for this request, or why not. */
  async function checkProof(proof: string | undefined, method: string, url: string, access?: string): Promise<string> {
    if (!proof) throw "no proof";
    const [h, c, sig] = proof.split(".");
    const header = JSON.parse(new TextDecoder().decode(unb64(h)));
    const claims = JSON.parse(new TextDecoder().decode(unb64(c)));
    if (header.typ !== "dpop+jwt" || header.alg !== "ES256" || header.jwk.d) throw "bad header";
    const key = await crypto.subtle.importKey("jwk", header.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, unb64(sig), new TextEncoder().encode(`${h}.${c}`));
    if (!ok) throw "bad signature";
    const u = new URL(url);
    if (claims.htm !== method || claims.htu !== `${u.origin}${u.pathname}` || !claims.jti) throw "wrong request";
    if (access && claims.ath !== (await sha256(access))) throw "wrong ath";
    seen.proofs++;
    const { crv, kty, x, y } = header.jwk;
    return claims.nonce === nonce ? sha256(JSON.stringify({ crv, kty, x, y })) : Promise.reject("nonce");
  }
  const formOf = (body: string) => Object.fromEntries(new URLSearchParams(body));

  const fetchFn = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    seen.hosts.add(u.host);
    const method = init.method ?? "GET";
    const asError = (e: unknown) => (e === "nonce" ? reply(400, { error: "use_dpop_nonce" }, { "dpop-nonce": nonce }) : reply(400, { error: "invalid_dpop_proof", error_description: String(e) }));
    if (url === `${ISSUER}/.well-known/oauth-authorization-server`) {
      return reply(200, { issuer: ISSUER, pushed_authorization_request_endpoint: `${ISSUER}/oauth/par`, authorization_endpoint: `${ISSUER}/oauth/authorize`, token_endpoint: `${ISSUER}/oauth/token`, revocation_endpoint: `${ISSUER}/oauth/revoke` });
    }
    if (url === `${ISSUER}/oauth/par`) {
      try {
        await checkProof(init.headers?.dpop, method, url);
      } catch (e) {
        return asError(e);
      }
      const par = formOf(init.body);
      const refused = clientRefusal(par);
      if (refused) return reply(400, { error: "invalid_client_metadata", error_description: refused });
      const id = `urn:ietf:params:oauth:request_uri:${pars.size}`;
      pars.set(id, par);
      return reply(201, { request_uri: id, expires_in: 60 });
    }
    if (url === `${ISSUER}/oauth/token`) {
      let jkt: string;
      try {
        jkt = await checkProof(init.headers?.dpop, method, url);
      } catch (e) {
        return asError(e);
      }
      const f = formOf(init.body);
      if (f.grant_type === "authorization_code") {
        const granted = codes.get(f.code);
        if (!granted || granted.jkt !== jkt || f.client_id !== CLIENT_ID || f.redirect_uri !== granted.par.redirect_uri || (await sha256(f.code_verifier)) !== granted.par.code_challenge) {
          return reply(400, { error: "invalid_grant" });
        }
        tokens.set("at-1", jkt);
        return reply(200, { access_token: "at-1", refresh_token: "rt-1", token_type: "DPoP", scope: "atproto transition:generic", sub: "did:plc:alex" });
      }
      if (f.grant_type === "refresh_token") {
        if (opts.refreshRefused || f.refresh_token !== "rt-1") return reply(400, { error: "invalid_grant" });
        seen.refreshed++;
        tokens.set("at-2", jkt);
        return reply(200, { access_token: "at-2", refresh_token: "rt-2", token_type: "DPoP", scope: "atproto transition:generic", sub: "did:plc:alex" });
      }
    }
    if (url === `${ISSUER}/oauth/revoke`) {
      try {
        await checkProof(init.headers?.dpop, method, url);
      } catch (e) {
        return asError(e);
      }
      seen.revoked.push(formOf(init.body));
      return reply(200, {});
    }
    if (url === "https://plc.directory/did:plc:alex") {
      return reply(200, { id: "did:plc:alex", alsoKnownAs: ["at://alex.example.org"], service: [{ id: "#atproto_pds", type: "AtprotoPersonalDataServer", serviceEndpoint: PDS }] });
    }
    if (url === `${PDS}/.well-known/oauth-protected-resource`) {
      return reply(200, { resource: PDS, authorization_servers: [opts.otherIssuer ? "https://elsewhere.example" : ISSUER] });
    }
    if (u.origin === PDS && u.pathname.startsWith("/xrpc/")) {
      const access = String(init.headers?.authorization ?? "").replace(/^DPoP /, "");
      let jkt: string;
      try {
        jkt = await checkProof(init.headers?.dpop, method, url, access);
      } catch (e) {
        if (e === "nonce") return reply(401, { error: "use_dpop_nonce" }, { "dpop-nonce": nonce, "www-authenticate": 'DPoP error="use_dpop_nonce"' });
        return reply(401, { error: "invalid_dpop_proof", message: String(e) });
      }
      if (tokens.get(access) !== jkt) return reply(401, { error: "invalid_token", message: "expired" });
      seen.posted++;
      return reply(200, { uri: "at://did:plc:alex/app.bsky.feed.post/x", cid: "c" });
    }
    return reply(404, { error: "not found" });
  });
  vi.stubGlobal("fetch", fetchFn);

  /** The person signs in on bsky.social's page: the server answers the redirect address PAR named. */
  browser.open = async (address: string) => {
    const a = new URL(address);
    const par = pars.get(a.searchParams.get("request_uri")!)!;
    expect(a.origin + a.pathname).toBe(`${ISSUER}/oauth/authorize`);
    expect(a.searchParams.get("client_id")).toBe(CLIENT_ID);
    const code = `code-${codes.size}`;
    // The code is bound to the key that proved PAR: the last proof's key is the only one in play.
    const jkt = await sha256(JSON.stringify(await lastKey()));
    codes.set(code, { par, jkt });
    return new URLSearchParams({ code, state: par.state, iss: ISSUER });
  };
  async function lastKey() {
    const call = fetchFn.mock.calls.filter(([u]) => u === `${ISSUER}/oauth/par`).pop()!;
    const { crv, kty, x, y } = JSON.parse(new TextDecoder().decode(unb64(call[1].headers.dpop.split(".")[0]))).jwk;
    return { crv, kty, x, y };
  }
  return { seen, tokens, rotateNonce: () => (nonce = `n${Number(nonce.slice(1)) + 1}`), PDS };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  secrets.clear();
  env.clear();
});

describe("login", () => {
  it("signs in through bsky.social's page with PAR, PKCE and DPoP, and keeps the account and its key", async () => {
    fakeNetwork();
    expect(await login()).toEqual({ status: "completed", account: { id: "did:plc:alex", name: "@alex.example.org" } });
    const saved = JSON.parse(secrets.get("session")!);
    expect(saved).toMatchObject({ issuer: ISSUER, clientId: CLIENT_ID, pds: "https://morel.us-east.host.bsky.network", did: "did:plc:alex", handle: "alex.example.org", access: "at-1", refresh: "rt-1" });
    expect(saved.jwk.d).toBeUndefined();
    expect(Object.keys(saved.jwk).sort()).toEqual(["crv", "kty", "x", "y"]);
  });

  it("refuses an answer to another sign-in, and an account whose server signs in elsewhere", async () => {
    fakeNetwork();
    const real = browser.open!;
    browser.open = async (a) => {
      const r = await real(a);
      r.set("state", "forged");
      return r;
    };
    expect(await login()).toEqual({ status: "failed", message: "Bluesky answered a different sign-in" });

    fakeNetwork({ otherIssuer: true });
    expect((await login()).message).toContain("does not sign in through bsky.social");
    expect(secrets.has("session")).toBe(false);
  });

  it("is cancelled, keeping no session, when the person declines on Bluesky's page", async () => {
    fakeNetwork();
    browser.open = async () => new URLSearchParams({ error: "access_denied", error_description: "The user denied access" });
    expect(await login()).toEqual({ status: "cancelled" });
    expect(secrets.has("session")).toBe(false);
  });

  it("is cancelled when the person closes the sign-in", async () => {
    fakeNetwork();
    browser.open = async () => Promise.reject(Object.assign(new Error("sign-in cancelled"), { name: "SignInCancelled" }));
    expect(await login()).toEqual({ status: "cancelled" });
  });

  it("says what Bluesky said when it refuses the sign-in for another reason", async () => {
    fakeNetwork();
    browser.open = async () => new URLSearchParams({ error: "server_error", error_description: "Try again later" });
    expect(await login()).toEqual({ status: "failed", message: "Try again later" });
  });
});

describe("the sign-in server", () => {
  it("is bsky.social unless the setting names another, and plain http only on this computer", () => {
    expect(issuerOf(undefined)).toBe(ISSUER);
    expect(issuerOf(" ")).toBe(ISSUER);
    expect(issuerOf("pds.example.org")).toBe("https://pds.example.org");
    expect(issuerOf("http://localhost:2583/")).toBe("http://localhost:2583");
    expect(issuerOf("http://127.0.0.1:2583")).toBe("http://127.0.0.1:2583");
    expect(issuerOf("http://pds.example.org")).toBeNull();
    expect(issuerOf("https://")).toBeNull();
  });

  it("refuses a setting that names no server, before opening anything", async () => {
    expect(await login({ config: { issuer: "http://pds.example.org" } })).toEqual({ status: "failed", message: "http://pds.example.org is not a sign-in server" });
  });

  it("is told moss's published client, and only a server on this computer the development client", () => {
    const redirect = "http://127.0.0.1:53682/callback";
    expect(clientIdFor(ISSUER, redirect)).toBe(CLIENT_ID);
    expect(clientIdFor("https://pds.example.org", redirect)).toBe(CLIENT_ID);
    const dev = new URL(clientIdFor("http://localhost:2583", redirect));
    expect(dev.origin).toBe("http://localhost");
    expect(dev.searchParams.get("redirect_uri")).toBe(redirect);
    expect(dev.searchParams.get("scope")).toBe("atproto transition:generic");
  });

  it("finds an account in the directory moss names for a test network, else in plc.directory", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      const body = url.endsWith("/did:plc:alex")
        ? { id: "did:plc:alex", alsoKnownAs: ["at://alex.test"], service: [{ id: "#atproto_pds", serviceEndpoint: "http://localhost:2583" }] }
        : { authorization_servers: ["http://localhost:2583"] };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    env.set("MOSS_ATPROTO_PLC", "http://localhost:2582");
    expect(await accountOf("did:plc:alex", "http://localhost:2583")).toEqual({ pds: "http://localhost:2583", handle: "alex.test" });
    env.clear();
    await accountOf("did:plc:alex", "http://localhost:2583");
    expect(asked.filter((u) => u.endsWith("/did:plc:alex"))).toEqual(["http://localhost:2582/did:plc:alex", "https://plc.directory/did:plc:alex"]);
  });
});

describe("account", () => {
  it("posts with a token bound to the kept key, after a restart, and refreshes it once when it lapses", async () => {
    const net = fakeNetwork();
    await login();
    const a = await account();
    const post = () => a.fetch(`${net.PDS}/xrpc/com.atproto.repo.createRecord`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect((await post()).status).toBe(200);

    net.tokens.delete("at-1");
    net.rotateNonce();
    expect((await post()).status).toBe(200);
    expect(net.seen.refreshed).toBe(1);
    expect(JSON.parse(secrets.get("session")!)).toMatchObject({ access: "at-2", refresh: "rt-2" });
  });

  it("is signed out with no sign-in, and when Bluesky refuses the refresh", async () => {
    await expect(account()).rejects.toBeInstanceOf(SignedOut);
    const net = fakeNetwork({ refreshRefused: true });
    await login();
    net.tokens.clear();
    const a = await account();
    await expect(a.fetch(`${net.PDS}/xrpc/com.atproto.repo.createRecord`, { method: "POST", body: "{}" })).rejects.toBeInstanceOf(SignedOut);
  });
});

describe("logout", () => {
  it("revokes the sign-in's refresh token at Bluesky, with a proof by the kept key", async () => {
    const net = fakeNetwork();
    await login();
    net.rotateNonce();
    expect(await logout()).toEqual({ success: true });
    expect(net.seen.revoked).toEqual([{ token: "rt-1", token_type_hint: "refresh_token", client_id: CLIENT_ID }]);
  });

  it("has nothing to revoke when this computer is not signed in, and asks Bluesky nothing", async () => {
    const net = fakeNetwork();
    expect(await logout()).toEqual({ success: true });
    expect(net.seen.hosts.size).toBe(0);
  });
});

/** moss's host check: `*.example.com` matches any name below it, never the domain itself. */
const allows = (pattern: string, host: string) => (pattern.startsWith("*.") ? host.endsWith(pattern.slice(1)) : host === pattern);

describe("the hosts it reaches", () => {
  it("are all declared, for an account Bluesky hosts: signing in, posting, refreshing and signing out", async () => {
    const net = fakeNetwork();
    await login();
    const a = await account();
    net.tokens.delete("at-1");
    await a.fetch(`${net.PDS}/xrpc/com.atproto.repo.createRecord`, { method: "POST", body: "{}" });
    await logout();
    expect(net.seen.refreshed).toBe(1);
    expect(net.seen.revoked).toHaveLength(1);
    expect([...net.seen.hosts].filter((h) => !manifest.network.hosts.some((p) => allows(p, h)))).toEqual([]);
  });
});
