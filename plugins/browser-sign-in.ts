/**
 * The parts of an OAuth sign-in in the person's browser that do not depend on
 * the network, shared by the channel plugins in this repository.
 */
export type LoginResult = { status: "completed"; account: { id: string; name?: string; host?: string } } | { status: "cancelled" } | { status: "failed"; message: string };

export const failed = (message: string): LoginResult => ({ status: "failed", message });

/** `signIn`'s answer. Closing moss's sign-in cancels it, as refusing on the network's page does; whatever else it throws is the failure's message. */
export async function browserSignIn(signIn: () => Promise<LoginResult>): Promise<LoginResult> {
  try {
    return await signIn();
  } catch (e) {
    if (e instanceof Error && e.name === "SignInCancelled") return { status: "cancelled" };
    return failed(e instanceof Error ? e.message : String(e));
  }
}

export const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** n UUIDs as hex, 122·n random bits, for a state or a PKCE verifier. moss's runtime has `randomUUID`, not `getRandomValues`. */
export const random = (n = 2) => Array.from({ length: n }, () => crypto.randomUUID().replace(/-/g, "")).join("");

/** SHA-256 in base64url, as a PKCE challenge is written. */
export const sha256 = async (text: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));

/** The token endpoints that take no JSON, the revoke ones among them, take this. */
export const form = (fields: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: Object.entries(fields).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&"),
});
