/**
 * Signing in to Mastodon the way Mastodon apps do. The person types their
 * server in moss's sign-in row (the `server` setting), moss registers itself
 * on that server, and the server's own sign-in page opens in their browser,
 * where they sign in or create an account, and hands back a code (OAuth 2
 * with PKCE).
 */

import { getSecret, setSecret, startBrowserSignIn } from "@symbiosis-lab/moss-api";

export const SCOPES = "read:accounts read:statuses write:statuses";

/** The hidden secret signing out removes: the server and the token it gave. */
export const SESSION = "session";

/**
 * The server's origin from what the person typed: a server name, an address,
 * or a whole account (`@guo@mastodon.social`). Plain http only for a server
 * on this computer.
 */
export function serverOf(typed: string): string | null {
  let s = typed.trim();
  const account = /^@?[^@\s/]+@([^@\s/]+)$/.exec(s);
  if (account) s = account[1];
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (!url.hostname.includes(".") && !local) return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  return url.origin;
}

/** A server address's host as the URL standard writes it: lowercase, punycode, port kept. */
const hostOf = (address: string) => new URL(address).host;

/** The account as moss binds it and as `copy_account` names it: an account id is unique only on its own server. */
export function accountOf(server: string, me: { id: string; username?: string; acct?: string }) {
  const host = hostOf(server);
  return { id: `${host}/${me.id}`, name: `@${me.username ?? me.acct}@${host}`, host };
}

export interface Session {
  server: string;
  token: string;
  /** The app the token was issued to, which revoking it needs. Absent in a session from before 0.2.1. */
  app?: App;
}

/** The server the `server` setting names, or null. */
export function configuredServer(config: Record<string, unknown> | undefined): string | null {
  const typed = config?.server;
  return typeof typed === "string" ? serverOf(typed) : null;
}

/**
 * What this computer is signed in with on the server `config` names, or null.
 * A session another server issued is signed out: moss lets requests reach
 * only the server the setting names. A token pasted under 0.1.x is not read.
 */
export async function session(config: Record<string, unknown> | undefined): Promise<Session | null> {
  const raw = await getSecret(SESSION);
  const server = configuredServer(config);
  if (!raw || !server) return null;
  try {
    const s = JSON.parse(raw);
    if (typeof s?.server !== "string" || typeof s?.token !== "string" || serverOf(s.server) !== server) return null;
    return { server, token: s.token, app: s.app?.client_id && s.app?.client_secret ? { client_id: s.app.client_id, client_secret: s.app.client_secret } : undefined };
  } catch {
    return null;
  }
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** 64 hex characters: a PKCE verifier may be 43 to 128 unreserved characters. moss's runtime has `randomUUID`, not `getRandomValues`. */
const random = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

async function challengeOf(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly error: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

async function postJson(url: string, body: Record<string, string>): Promise<any> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await r.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!r.ok) throw new Refused(r.status, data?.error, data?.error_description ?? data?.error ?? `${hostOf(url)} answered ${r.status}`);
  return data;
}

interface App {
  client_id: string;
  client_secret: string;
}

/**
 * moss's app on `server`, registered for this one sign-in with the exact
 * loopback address moss listens on. Its credentials live in the session
 * beside the token: moss lets a channel keep only the secrets its manifest
 * declares, and an app per server can't be declared.
 */
async function register(server: string, redirectUri: string): Promise<App> {
  return postJson(`${server}/api/v1/apps`, { client_name: "moss", redirect_uris: redirectUri, scopes: SCOPES, website: "https://mosspub.com" });
}

/** Whether `server` answers as a Mastodon server; the reason in words if not. */
async function speaksMastodon(server: string): Promise<string | null> {
  const host = hostOf(server);
  try {
    const r = await fetch(`${server}/api/v1/instance`);
    const data = r.ok ? await r.json() : null;
    return typeof data?.version === "string" ? null : `${host} is not a Mastodon server`;
  } catch {
    return `${host} cannot be reached`;
  }
}

export type LoginResult = { status: "completed"; account: { id: string; name: string; host: string } } | { status: "cancelled" } | { status: "failed"; message: string };

const cancelled = (e: unknown) => e instanceof Error && e.name === "SignInCancelled";

/** The hook context moss passes: the plugin's settings, the sign-in row's answer among them. */
export interface HookContext {
  config?: Record<string, unknown>;
}

export async function login(ctx: HookContext = {}): Promise<LoginResult> {
  try {
    const typed = typeof ctx.config?.server === "string" ? ctx.config.server.trim() : "";
    const server = configuredServer(ctx.config);
    if (!server) return { status: "failed", message: `${typed || "That"} is not a server address` };
    const why = await speaksMastodon(server);
    if (why) return { status: "failed", message: why };
    const host = hostOf(server);
    const signIn = await startBrowserSignIn();
    const app = await register(server, signIn.redirectUri);
    const verifier = random();
    const state = random();
    const authorize = new URL(`${server}/oauth/authorize`);
    for (const [k, v] of Object.entries({ response_type: "code", client_id: app.client_id, redirect_uri: signIn.redirectUri, scope: SCOPES, state, code_challenge: await challengeOf(verifier), code_challenge_method: "S256" })) {
      authorize.searchParams.set(k, v);
    }
    const reply = await signIn.open(authorize.toString());
    if (reply.get("error") === "access_denied") return { status: "cancelled" };
    if (reply.get("error")) return { status: "failed", message: reply.get("error_description") ?? `${host} did not sign you in` };
    if (reply.get("state") !== state || !reply.get("code")) return { status: "failed", message: `${host} answered a different sign-in` };
    const token = await postJson(`${server}/oauth/token`, {
      grant_type: "authorization_code",
      code: reply.get("code")!,
      client_id: app.client_id,
      client_secret: app.client_secret,
      redirect_uri: signIn.redirectUri,
      code_verifier: verifier,
      scope: SCOPES,
    });
    const me = await fetch(`${server}/api/v1/accounts/verify_credentials`, { headers: { authorization: `Bearer ${token.access_token}` } }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${host} did not say who signed in`))));
    await setSecret(SESSION, JSON.stringify({ server, token: token.access_token, app: { client_id: app.client_id, client_secret: app.client_secret } }));
    return { status: "completed", account: accountOf(server, me) };
  } catch (e) {
    if (cancelled(e)) return { status: "cancelled" };
    return { status: "failed", message: e instanceof Error ? e.message : String(e) };
  }
}

/** Revoke the token on its server; moss then removes the session and the folder's account. */
export async function logout(ctx: HookContext = {}): Promise<{ success: boolean; message?: string }> {
  const s = await session(ctx.config);
  const app = s?.app;
  if (!s || !app) return { success: true };
  const r = await fetch(`${s.server}/oauth/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: app.client_id, client_secret: app.client_secret, token: s.token }).toString() });
  return r.ok ? { success: true } : { success: false, message: `${hostOf(s.server)} did not revoke the sign-in (${r.status})` };
}
