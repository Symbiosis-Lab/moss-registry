import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSecret } from "@symbiosis-lab/moss-api";
import { refuseUnlisted } from "../../../manifest-hosts";
import manifest from "../../assets/manifest.json";
import { APP_ID, BROKER, login } from "../sign-in";

const LOOPBACK = "http://127.0.0.1:5123/callback";
const moss = vi.hoisted(() => ({
  secrets: new Map<string, string>(),
  /** What the browser brings back to the loopback, given the authorize URL. */
  browser: null as null | ((authorize: URL) => Promise<URLSearchParams>),
}));

vi.mock("@symbiosis-lab/moss-api", () => ({
  setSecret: vi.fn(async (k: string, v: string) => void moss.secrets.set(k, v)),
  startBrowserSignIn: vi.fn(async () => ({ redirectUri: "http://127.0.0.1:5123/callback", open: (url: string) => moss.browser!(new URL(url)) })),
}));

const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const b64url = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decodeState = (raw: string) => JSON.parse(new TextDecoder().decode(fromB64url(raw))) as { s: string; r: string; c: string };

/** seta's broker as the plugin sees it: a pickup claimable once, by the verifier whose hash came in state. */
function broker(opts: { username?: string | null } = {}) {
  const held = new Map<string, string>();
  const seen = { authorize: null as URL | null, claims: [] as { pickup: string; v: string }[] };
  moss.browser = async (authorize) => {
    seen.authorize = authorize;
    const st = decodeState(authorize.searchParams.get("state")!);
    held.set("pickup-1", st.c);
    return new URLSearchParams({ state: st.s, pickup: "pickup-1" });
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    refuseUnlisted(manifest, url);
    if (url === `${BROKER}/claim`) {
      const body = JSON.parse(String(init!.body));
      seen.claims.push(body);
      const c = held.get(body.pickup);
      held.delete(body.pickup);
      const hash = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.v)));
      return c && c === hash ? Response.json({ access_token: "th-long", user_id: "42", expires_in: 5183944 }) : new Response("{}", { status: 404 });
    }
    if (url === "https://graph.threads.net/v1.0/me?fields=id,username") {
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer th-long");
      return Response.json(opts.username === null ? { id: "42" } : { id: "42", username: opts.username ?? "ada" });
    }
    throw new Error(`unexpected fetch ${url}`);
  }));
  return seen;
}

beforeEach(() => {
  vi.clearAllMocks();
  moss.secrets.clear();
});

describe("login", () => {
  it("signs in on Threads' page through moss's server and keeps the token", async () => {
    const seen = broker();
    expect(await login()).toEqual({ status: "completed", account: { id: "42", name: "@ada", host: "threads.net" } });
    const a = seen.authorize!;
    expect(`${a.origin}${a.pathname}`).toBe("https://threads.net/oauth/authorize");
    expect(a.searchParams.get("client_id")).toBe(APP_ID);
    expect(a.searchParams.get("redirect_uri")).toBe(`${BROKER}/callback`);
    expect(a.searchParams.get("response_type")).toBe("code");
    expect(decodeState(a.searchParams.get("state")!).r).toBe(LOOPBACK);
    expect(moss.secrets.get("access_token")).toBe("th-long");
  });

  it("claims with a verifier of at least 32 random bytes, in a state that fits the server's cap", async () => {
    const seen = broker();
    await login();
    // 96 hex characters from three UUIDs: 366 random bits.
    expect(seen.claims[0].v).toMatch(/^[0-9a-f]{96}$/);
    expect(seen.authorize!.searchParams.get("state")!.length).toBeLessThanOrEqual(500);
  });

  it("leaves the name out when Threads gives no username", async () => {
    broker({ username: null });
    expect(await login()).toEqual({ status: "completed", account: { id: "42", host: "threads.net" } });
  });

  it("refuses an answer to another sign-in, without claiming", async () => {
    const seen = broker();
    moss.browser = async () => new URLSearchParams({ state: "someone-else", pickup: "pickup-1" });
    expect(await login()).toEqual({ status: "failed", message: "Threads answered a different sign-in" });
    expect(seen.claims).toEqual([]);
    expect(setSecret).not.toHaveBeenCalled();
  });

  it("is cancelled when the person declines on Threads", async () => {
    broker();
    moss.browser = async (a) => new URLSearchParams({ state: decodeState(a.searchParams.get("state")!).s, error: "access_denied" });
    expect(await login()).toEqual({ status: "cancelled" });
  });

  it("fails plainly when moss's server could not exchange the code", async () => {
    broker();
    moss.browser = async (a) => new URLSearchParams({ state: decodeState(a.searchParams.get("state")!).s, error: "exchange_failed" });
    expect(await login()).toEqual({ status: "failed", message: "Threads did not sign you in" });
    expect(setSecret).not.toHaveBeenCalled();
  });

  it("keeps nothing when the server refuses the claim", async () => {
    broker();
    const real = moss.browser!;
    moss.browser = async (a) => {
      const r = await real(a);
      r.set("pickup", "not-held");
      return r;
    };
    expect(await login()).toEqual({ status: "failed", message: "moss's server could not finish the sign-in (404)" });
    expect(setSecret).not.toHaveBeenCalled();
  });

  it("is cancelled when the person closes the sign-in", async () => {
    broker();
    moss.browser = async () => {
      const e = new Error("cancelled");
      e.name = "SignInCancelled";
      throw e;
    };
    expect(await login()).toEqual({ status: "cancelled" });
  });
});
