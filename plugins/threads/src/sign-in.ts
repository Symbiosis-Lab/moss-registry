/**
 * Sign in to Threads with Threads' own page in the person's browser.
 *
 * Meta redirects only to a registered https address and its code exchange
 * needs moss's app secret, so the redirect goes to moss's server. The server
 * exchanges the code, keeps the token for five minutes under a one-time
 * pickup, and sends the browser on to moss's loopback with that pickup. The
 * plugin claims the token with a verifier whose SHA-256 it sent in `state`,
 * so a pickup seen in transit is of no use to anyone else.
 */
import { setSecret, startBrowserSignIn } from "@symbiosis-lab/moss-api";
import { browserSignIn, b64url, failed, random, sha256, type LoginResult } from "../../browser-sign-in";
import { API } from "./api";

/** moss's Meta app; public, like any OAuth client id. */
export const APP_ID = "1005231322656795";
export const BROKER = "https://api.mosspub.com/connect/threads";
export const SCOPES = "threads_basic,threads_content_publish";
export const TOKEN = "access_token";

export function login(): Promise<LoginResult> {
  return browserSignIn(async () => {
    const signIn = await startBrowserSignIn();
    const verifier = random(3);
    const own = random();
    const state = b64url(new TextEncoder().encode(JSON.stringify({ s: own, r: signIn.redirectUri, c: await sha256(verifier) })));
    const authorize = new URL("https://threads.net/oauth/authorize");
    for (const [k, v] of Object.entries({ client_id: APP_ID, redirect_uri: `${BROKER}/callback`, scope: SCOPES, response_type: "code", state })) {
      authorize.searchParams.set(k, v);
    }
    const reply = await signIn.open(authorize.toString());
    if (reply.get("state") !== own) return failed("Threads answered a different sign-in");
    if (reply.get("error") === "access_denied") return { status: "cancelled" };
    if (reply.get("error") || !reply.get("pickup")) return failed("Threads did not sign you in");
    const r = await fetch(`${BROKER}/claim`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pickup: reply.get("pickup"), v: verifier }) });
    if (!r.ok) return failed(`moss's server could not finish the sign-in (${r.status})`);
    const { access_token: token } = (await r.json()) as { access_token?: string };
    if (!token) return failed("moss's server sent no Threads sign-in");
    const me = await fetch(`${API}/v1.0/me?fields=id,username`, { headers: { authorization: `Bearer ${token}` } });
    if (!me.ok) return failed(`Threads answered ${me.status}`);
    const { id, username } = (await me.json()) as { id?: string; username?: string };
    if (!id) return failed("Threads names no account");
    await setSecret(TOKEN, token);
    return { status: "completed", account: { id: String(id), ...(username && { name: `@${username}` }), host: "threads.net" } };
  });
}

/** Threads has no revoke for a user token; moss removes it and the folder's account. */
export async function logout(): Promise<{ success: boolean }> {
  return { success: true };
}
