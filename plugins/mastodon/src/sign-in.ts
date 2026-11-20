/**
 * Signing in to Mastodon the way Mastodon apps do: moss registers itself on
 * the person's server, then the server's own sign-in page opens in their
 * browser and hands back an authorization code (OAuth 2 with PKCE). Each
 * server is its own provider, so moss registers again at every sign-in, with
 * that sign-in's redirect address.
 */

import { setSecret, startBrowserSignIn } from "@symbiosis-lab/moss-api";

export const SCOPES = "read:accounts read:statuses write:statuses";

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

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** 64 hex characters: a PKCE verifier may be 43 to 128 unreserved characters. moss's runtime has `randomUUID`, not `getRandomValues`. */
const random = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

async function challengeOf(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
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
  if (!r.ok) throw new Error(data?.error_description ?? data?.error ?? `${new URL(url).host} answered ${r.status}`);
  return data;
}

export interface HookResult {
  success: boolean;
  message?: string;
}

export async function login(context: { config?: Record<string, unknown> }): Promise<HookResult> {
  const server = serverOf(String(context.config?.server ?? ""));
  if (!server) return { success: false, message: "Mastodon needs your server, such as mastodon.social" };
  const host = new URL(server).host;
  try {
    const signIn = await startBrowserSignIn();
    const app = await postJson(`${server}/api/v1/apps`, { client_name: "moss", redirect_uris: signIn.redirectUri, scopes: SCOPES, website: "https://mosspub.com" });
    const verifier = random();
    const state = random();
    const authorize = new URL(`${server}/oauth/authorize`);
    for (const [k, v] of Object.entries({ response_type: "code", client_id: app.client_id, redirect_uri: signIn.redirectUri, scope: SCOPES, state, code_challenge: await challengeOf(verifier), code_challenge_method: "S256" })) {
      authorize.searchParams.set(k, v);
    }
    const reply = await signIn.open(authorize.toString());
    if (reply.get("error")) return { success: false, message: reply.get("error_description") ?? `${host} did not sign you in` };
    if (reply.get("state") !== state || !reply.get("code")) return { success: false, message: `${host} answered a different sign-in` };
    const token = await postJson(`${server}/oauth/token`, {
      grant_type: "authorization_code",
      code: reply.get("code")!,
      client_id: app.client_id,
      client_secret: app.client_secret,
      redirect_uri: signIn.redirectUri,
      code_verifier: verifier,
      scope: SCOPES,
    });
    await setSecret("access_token", token.access_token);
    return { success: true };
  } catch (e) {
    return { success: false, message: e instanceof Error ? e.message : String(e) };
  }
}
