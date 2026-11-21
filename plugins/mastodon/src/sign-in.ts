/**
 * Signing in to Mastodon the way Mastodon apps do. The person names their
 * server in a page moss shows, moss registers itself on that server once,
 * and the server's own sign-in page opens in their browser, where they sign
 * in or create an account, and hands back a code (OAuth 2 with PKCE).
 */

import { emitEvent, getSecret, onEvent, openBrowserWithHtml, setSecret, startBrowserSignIn } from "@symbiosis-lab/moss-api";
import { pickerPage, PICKED, REFUSED } from "./picker";

export const SCOPES = "read:accounts read:statuses write:statuses";

/** The hidden secret signing out removes: the server and the token it gave. */
export const SESSION = "session";

/** Where the server list joinmastodon.org shows comes from. */
export const SERVER_LIST = "https://api.joinmastodon.org/servers";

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

/** The account as moss binds it and as `copy_account` names it: an account id is unique only on its own server. */
/** A server address's host as the URL standard writes it: lowercase, punycode, port kept. */
const hostOf = (address: string) => new URL(address).host;

export function accountOf(server: string, me: { id: string; username?: string; acct?: string }) {
  const host = hostOf(server);
  return { id: `${host}/${me.id}`, name: `@${me.username ?? me.acct}@${host}`, host };
}

export interface Session {
  server: string;
  token: string;
}

/** What this computer is signed in with, or null. A token pasted under 0.1.x is not read: the person signs in again. */
export async function session(): Promise<Session | null> {
  const raw = await getSecret(SESSION);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    return typeof s?.server === "string" && typeof s?.token === "string" && serverOf(s.server) ? { server: serverOf(s.server)!, token: s.token } : null;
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

/** A loopback redirect without its port: Mastodon's Doorkeeper lets the port vary on loopback (RFC 8252 §7.3), so one app serves every sign-in. */
export const REDIRECT = "http://127.0.0.1/callback";

interface App {
  client_id: string;
  client_secret: string;
}

/** moss keeps a secret as a file named by its key, so the key holds no `/` and, for Windows, no `:`. */
export const appKey = (server: string) => `app-${hostOf(server).replace(/:/g, "_")}`;

async function storedApp(server: string): Promise<App | null> {
  try {
    const app = JSON.parse((await getSecret(appKey(server))) ?? "null");
    return app?.client_id && app?.client_secret ? app : null;
  } catch {
    return null;
  }
}

async function register(server: string): Promise<App> {
  const app = await postJson(`${server}/api/v1/apps`, { client_name: "moss", redirect_uris: REDIRECT, scopes: SCOPES, website: "https://mosspub.com" });
  await setSecret(appKey(server), JSON.stringify({ client_id: app.client_id, client_secret: app.client_secret }));
  return app;
}

/**
 * This computer's app on `server`: registered the first time, then reused,
 * kept outside the folder and through a sign-out. A server that forgot it
 * would refuse it on its own sign-in page, out of moss's sight, so it is
 * checked first and registered again once if refused.
 */
async function appOn(server: string): Promise<App> {
  const app = await storedApp(server);
  if (!app) return register(server);
  try {
    await postJson(`${server}/oauth/token`, { grant_type: "client_credentials", client_id: app.client_id, client_secret: app.client_secret, scope: SCOPES });
    return app;
  } catch (e) {
    if (e instanceof Refused && e.error === "invalid_client") return register(server);
    throw e;
  }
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

/** Servers to suggest, from joinmastodon.org. None when the list does not load in time: the field still works. */
async function suggestions(): Promise<{ domain: string; description: string; users: number }[]> {
  try {
    const r = await Promise.race([fetch(SERVER_LIST), new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 4000))]);
    if (!r.ok) return [];
    const list = await r.json();
    return Array.isArray(list)
      ? list.slice(0, 40).map((s: any) => ({ domain: String(s.domain), description: String(s.description ?? ""), users: Number(s.total_users) || 0 }))
      : [];
  } catch {
    return [];
  }
}

/** The person's server, asked in a page in the panel; null when they close it. */
async function pickServer(): Promise<string | null> {
  let answer!: (server: string | null) => void;
  let fail!: (e: unknown) => void;
  const picked = new Promise<string | null>((ok, no) => ((answer = ok), (fail = no)));
  const unlisten: (() => void)[] = [];
  try {
    unlisten.push(await onEvent("browser-closed", () => answer(null)));
    unlisten.push(
      await onEvent<{ typed: string }>(PICKED, async ({ typed }) => {
        try {
          const server = serverOf(typed);
          const why = server ? await speaksMastodon(server) : `${typed.trim() || "That"} is not a server address`;
          if (why) await emitEvent(REFUSED, { message: why });
          else answer(server);
        } catch (e) {
          fail(e);
        }
      }),
    );
    await openBrowserWithHtml(pickerPage(await suggestions()));
    return await picked;
  } finally {
    for (const stop of unlisten) stop();
  }
}

export type LoginResult = { status: "completed"; account: { id: string; name: string; host: string } } | { status: "cancelled" } | { status: "failed"; message: string };

const cancelled = (e: unknown) => e instanceof Error && e.name === "SignInCancelled";

export async function login(): Promise<LoginResult> {
  try {
    const server = await pickServer();
    if (!server) return { status: "cancelled" };
    const host = hostOf(server);
    const app = await appOn(server);
    const signIn = await startBrowserSignIn();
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
    await setSecret(SESSION, JSON.stringify({ server, token: token.access_token }));
    return { status: "completed", account: accountOf(server, me) };
  } catch (e) {
    if (cancelled(e)) return { status: "cancelled" };
    return { status: "failed", message: e instanceof Error ? e.message : String(e) };
  }
}

/** Revoke the token on its server; moss then removes the session and the folder's account. */
export async function logout(): Promise<{ success: boolean; message?: string }> {
  const s = await session();
  const app = s && (await storedApp(s.server));
  if (!s || !app) return { success: true };
  const r = await fetch(`${s.server}/oauth/revoke`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_id: app.client_id, client_secret: app.client_secret, token: s.token }) });
  return r.ok ? { success: true } : { success: false, message: `${hostOf(s.server)} did not revoke the sign-in (${r.status})` };
}
