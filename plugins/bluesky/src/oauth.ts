/**
 * Signing in to Bluesky with atproto OAuth, as Bluesky's own apps do: the
 * sign-in page of bsky.social opens in the person's browser, where they pick
 * or sign in to their account, and hands back a code that moss exchanges for
 * tokens bound to a key only this computer holds (DPoP). The request goes up
 * first by pushed authorization (PAR), with a PKCE challenge.
 */

import { getPluginEnvVar, getSecret, setSecret, startBrowserSignIn } from "@symbiosis-lab/moss-api";

export const ISSUER = "https://bsky.social";
export const SCOPE = "atproto transition:generic";

/**
 * Who moss is to the server: the client metadata moss publishes, whose
 * `scope` must equal SCOPE and whose loopback redirect, any port, is
 * http://127.0.0.1/callback (public moss site/oauth/bluesky-client.json).
 */
export const CLIENT_ID = "https://mosspub.com/oauth/bluesky-client.json";

const isLoopback = (url: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

/**
 * The sign-in server the `issuer` setting names, bsky.social when it is empty,
 * or null when it names no server. Plain http only on this computer.
 */
export function issuerOf(typed: unknown): string | null {
  const s = typeof typed === "string" ? typed.trim() : "";
  if (!s) return ISSUER;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback(url))) return null;
  return url.origin;
}

/**
 * Who moss is to `issuer`: the published client, or for a server on this
 * computer atproto's development client, which names its redirect and scope
 * in its own address and needs no published metadata.
 */
export function clientIdFor(issuer: string, redirectUri: string): string {
  if (!isLoopback(new URL(issuer))) return CLIENT_ID;
  return `http://localhost?redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(SCOPE)}`;
}

/** What a sign-in earns, kept as one hidden secret. */
export interface Saved {
  issuer: string;
  clientId: string;
  pds: string;
  did: string;
  handle: string;
  access: string;
  refresh: string;
  /** The DPoP key, PKCS#8 in base64url, and its public half. */
  key: string;
  jwk: JsonWebKey;
}

export class SignedOut extends Error {}

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** moss's runtime has `randomUUID`, not `getRandomValues`. */
const random = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
const sha256 = async (text: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text))));

/** Signs DPoP proofs with one key, and remembers each server's latest nonce. */
export class Dpop {
  private nonces = new Map<string, string>();
  constructor(
    private key: CryptoKey,
    readonly jwk: JsonWebKey,
  ) {}

  async proof(method: string, url: string, access?: string): Promise<string> {
    const u = new URL(url);
    const header = { typ: "dpop+jwt", alg: "ES256", jwk: this.jwk };
    const claims: Record<string, unknown> = { jti: random(), htm: method, htu: `${u.origin}${u.pathname}`, iat: Math.floor(Date.now() / 1000) };
    const nonce = this.nonces.get(u.origin);
    if (nonce) claims.nonce = nonce;
    if (access) claims.ath = await sha256(access);
    const body = `${b64url(enc.encode(JSON.stringify(header)))}.${b64url(enc.encode(JSON.stringify(claims)))}`;
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.key, enc.encode(body));
    return `${body}.${b64url(new Uint8Array(signature))}`;
  }

  /** `fetch` with a proof; once more when the server asks for a fresh nonce. */
  async fetch(url: string, init: { method: string; headers?: Record<string, string>; body?: string }, access?: string): Promise<Response> {
    const origin = new URL(url).origin;
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = { ...init.headers, dpop: await this.proof(init.method, url, access) };
      if (access) headers.authorization = `DPoP ${access}`;
      const r = await fetch(url, { ...init, headers });
      const nonce = r.headers.get("dpop-nonce");
      const stale = nonce && nonce !== this.nonces.get(origin);
      if (nonce) this.nonces.set(origin, nonce);
      if (attempt === 0 && stale && (r.status === 400 || r.status === 401)) continue;
      return r;
    }
  }
}

async function json(r: Response, what: string): Promise<any> {
  const text = await r.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!r.ok) throw Object.assign(new Error(data?.error_description ?? data?.message ?? `${what} answered ${r.status}`), { status: r.status, code: data?.error });
  return data;
}

const form = (fields: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: Object.entries(fields).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&"),
});

async function serverMetadata(issuer: string): Promise<{ par: string; authorize: string; token: string; revoke?: string }> {
  const m = await json(await fetch(`${issuer}/.well-known/oauth-authorization-server`), issuer);
  if (m.issuer !== issuer) throw new Error(`${issuer} names a different issuer`);
  return { par: m.pushed_authorization_request_endpoint, authorize: m.authorization_endpoint, token: m.token_endpoint, revoke: m.revocation_endpoint };
}

/** The account's server and handle, from its DID document; the server must name `issuer` as its sign-in. */
export async function accountOf(did: string, issuer: string): Promise<{ pds: string; handle: string }> {
  const plc = (await getPluginEnvVar("MOSS_ATPROTO_PLC")) || "https://plc.directory";
  const docUrl = did.startsWith("did:plc:") ? `${plc}/${did}` : did.startsWith("did:web:") ? `https://${did.slice(8)}/.well-known/did.json` : null;
  if (!docUrl) throw new Error(`Bluesky answered an account moss cannot look up: ${did}`);
  const doc = await json(await fetch(docUrl), "the account directory");
  const pds = (doc.service ?? []).find((s: any) => s.id === "#atproto_pds" || s.id === `${did}#atproto_pds`)?.serviceEndpoint;
  if (typeof pds !== "string") throw new Error("the account names no server");
  const resource = await json(await fetch(`${pds}/.well-known/oauth-protected-resource`), new URL(pds).host);
  if (!(resource.authorization_servers ?? []).includes(issuer)) throw new Error(`${new URL(pds).host} does not sign in through ${new URL(issuer).host}`);
  const handle = (doc.alsoKnownAs ?? []).find((a: string) => a.startsWith("at://"))?.slice(5) ?? did;
  return { pds, handle };
}

export interface HookResult {
  success: boolean;
  message?: string;
}

export type LoginResult = { status: "completed"; account: { id: string; name: string } } | { status: "cancelled" } | { status: "failed"; message: string };

const cancelled = (e: unknown) => e instanceof Error && e.name === "SignInCancelled";

/** The hook context moss passes: the plugin's settings. */
export interface HookContext {
  config?: Record<string, unknown>;
}

export async function login(ctx: HookContext = {}): Promise<LoginResult> {
  try {
    const issuer = issuerOf(ctx.config?.issuer);
    if (!issuer) return { status: "failed", message: `${String(ctx.config?.issuer).trim()} is not a sign-in server` };
    const signIn = await startBrowserSignIn();
    const clientId = clientIdFor(issuer, signIn.redirectUri);
    const as = await serverMetadata(issuer);
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const dpop = new Dpop(pair.privateKey, { kty, crv, x, y });
    const verifier = random();
    const state = random();
    const par = await json(
      await dpop.fetch(as.par, form({ client_id: clientId, response_type: "code", code_challenge: await sha256(verifier), code_challenge_method: "S256", state, redirect_uri: signIn.redirectUri, scope: SCOPE })),
      "Bluesky",
    );
    const reply = await signIn.open(`${as.authorize}?client_id=${encodeURIComponent(clientId)}&request_uri=${encodeURIComponent(par.request_uri)}`);
    if (reply.get("error") === "access_denied") return { status: "cancelled" };
    if (reply.get("error")) return { status: "failed", message: reply.get("error_description") ?? "Bluesky did not sign you in" };
    if (reply.get("state") !== state || reply.get("iss") !== issuer || !reply.get("code")) return { status: "failed", message: "Bluesky answered a different sign-in" };
    const token = await json(
      await dpop.fetch(as.token, form({ grant_type: "authorization_code", code: reply.get("code")!, redirect_uri: signIn.redirectUri, client_id: clientId, code_verifier: verifier })),
      "Bluesky",
    );
    if (!String(token.scope ?? "").split(" ").includes("atproto")) throw new Error("Bluesky did not grant posting");
    const { pds, handle } = await accountOf(token.sub, issuer);
    const key = b64url(new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey)));
    await save({ issuer, clientId, pds, did: token.sub, handle, access: token.access_token, refresh: token.refresh_token, key, jwk: dpop.jwk });
    return { status: "completed", account: { id: token.sub, name: `@${handle}` } };
  } catch (e) {
    if (cancelled(e)) return { status: "cancelled" };
    return { status: "failed", message: e instanceof Error ? e.message : String(e) };
  }
}

const save = (s: Saved) => setSecret("session", JSON.stringify(s));

/** A signed-in account and a `fetch` that carries its tokens, refreshing them once when they lapse. */
export interface Account {
  pds: string;
  did: string;
  handle: string;
  fetch(url: string, init: { method: string; headers?: Record<string, string>; body?: string }): Promise<Response>;
}

async function stored(): Promise<{ saved: Saved; dpop: Dpop } | null> {
  const raw = await getSecret("session");
  if (!raw) return null;
  const saved: Saved = JSON.parse(raw);
  const key = await crypto.subtle.importKey("pkcs8", unb64url(saved.key), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return { saved, dpop: new Dpop(key, saved.jwk) };
}

/** Revoke the sign-in at Bluesky; moss then forgets the session and the folder's account whatever this answers. */
export async function logout(): Promise<HookResult> {
  try {
    const kept = await stored();
    if (!kept) return { success: true };
    const { revoke } = await serverMetadata(kept.saved.issuer);
    if (!revoke) return { success: true };
    const r = await kept.dpop.fetch(revoke, form({ token: kept.saved.refresh, token_type_hint: "refresh_token", client_id: kept.saved.clientId }));
    return r.ok ? { success: true } : { success: false, message: `Bluesky did not revoke the sign-in (${r.status})` };
  } catch (e) {
    return { success: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function account(): Promise<Account> {
  const kept = await stored();
  if (!kept) throw new SignedOut("sign in to Bluesky first");
  let saved = kept.saved;
  const dpop = kept.dpop;
  const refresh = async () => {
    const as = await serverMetadata(saved.issuer);
    const r = await dpop.fetch(as.token, form({ grant_type: "refresh_token", refresh_token: saved.refresh, client_id: saved.clientId }));
    if (r.status === 400 || r.status === 401) throw new SignedOut("Bluesky signed moss out");
    const token = await json(r, "Bluesky");
    if (token.sub !== saved.did) throw new SignedOut("Bluesky answered for a different account");
    saved = { ...saved, access: token.access_token, refresh: token.refresh_token };
    await save(saved);
  };
  return {
    pds: saved.pds,
    did: saved.did,
    handle: saved.handle,
    async fetch(url, init) {
      const r = await dpop.fetch(url, init, saved.access);
      if (r.status !== 401) return r;
      await refresh();
      return dpop.fetch(url, init, saved.access);
    },
  };
}
