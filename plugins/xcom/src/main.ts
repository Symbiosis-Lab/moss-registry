/**
 * X channel: hands each copy to X's own composer or article editor in moss's
 * panel, where the author presses Post, signed in through X's own sign-in
 * page in the same panel. moss decides what is due and shapes the text.
 */

import { closeBrowser, getPluginCookie, httpGet, onEvent, openBrowser, openBrowserWithHtml, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { handoffResult, ifPanel, openAndWait, refusedContent, writeArticle, type Article } from "../../article-handoff";

export interface Part {
  text: string;
  links: string[];
}

export interface CopyJob {
  op: "publish" | "update" | "find";
  channel: string;
  idempotency_key: string;
  post: { url: string; source_path: string; title: string; lang?: string | null; date?: string | null };
  form?: "short" | "thread" | "teaser" | "long";
  parts?: Part[];
  article?: Article | null;
  teaser?: { title: string; description: string; url: string; cover?: string | null } | null;
  config: Record<string, unknown>;
}

export interface CopyResult {
  success: boolean;
  message?: string;
  copy?: {
    id?: string;
    url?: string;
    refused?: { cause: "content"; message?: string };
    handoff?: { text: string; open_url?: string };
    /** `copy_account`: the signed-in account's id. */
    account?: string;
    /** `copy_account`: the account as the person knows it. */
    name?: string;
    /** `copy_account`: X's session was read and holds no sign-in. */
    signed_out?: boolean;
  } | null;
}

const COMPOSER = "https://x.com/intent/post";

/**
 * X's composer takes one post, so a thread's later parts come back as text
 * to add as replies. The copy waits until its address is listed under
 * syndicated:.
 */
function handoff(job: CopyJob): CopyResult {
  const [first, ...rest] = job.parts ?? [];
  if (!first) return { success: false, message: "the copy's text is no longer known, so it cannot be looked up" };
  return { success: true, copy: { handoff: { text: rest.map((p) => p.text).join("\n\n"), open_url: `${COMPOSER}?text=${encodeURIComponent(first.text)}` } } };
}

const ARTICLES = { name: "X", url: "https://x.com/compose/articles" };

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form === "long") return writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask }, job.article, ARTICLES);
  if (!job.parts?.length) return refusedContent("the copy has no text");
  const result = handoff(job);
  await ifPanel("X", openAndWait({ openBrowser, startTask }, "post", "X", result.copy!.handoff!.open_url!));
  return result;
}

/** A handed-off copy keeps waiting in the composer until the author lists its address. */
export async function find_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form === "long") return handoffResult(ARTICLES.url);
  return handoff(job);
}

// X edits a post only within 30 minutes of posting it, and each edit makes a
// new post, so there is no update_copy: moss reports such a copy as one that
// cannot be edited.

const LOGIN = "https://x.com/i/flow/login";
const SETTINGS = "https://api.x.com/1.1/account/settings.json";
/** The x.com web app's own bearer token, public in its script: with the session's cookies, X answers as the signed-in person. */
const WEB_BEARER = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";
const POLL_MS = 2000;

interface Session {
  authToken: string;
  csrf?: string;
  /** The numeric account id. */
  id?: string;
}

function session(cookies: { name: string; value: string }[]): Session | null {
  const get = (name: string) => cookies.find((c) => c.name === name)?.value;
  const authToken = get("auth_token");
  if (!authToken) return null;
  // `twid` is `u=<id>`, percent-encoded and sometimes quoted.
  const id = /u=(\d+)/.exec(decodeURIComponent(get("twid") ?? "").replace(/"/g, ""))?.[1];
  return { authToken, csrf: get("ct0"), id };
}

class SignedOut extends Error {
  constructor(readonly status: number) {
    super(`X answered ${status}`);
  }
}

/** The account's screen name, from the same call x.com makes for its own settings page. */
async function screenName(s: Session): Promise<string> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${WEB_BEARER}`,
    cookie: `auth_token=${s.authToken}${s.csrf ? `; ct0=${s.csrf}` : ""}`,
    "x-twitter-auth-type": "OAuth2Session",
    "x-twitter-active-user": "yes",
  };
  if (s.csrf) headers["x-csrf-token"] = s.csrf;
  const r = await httpGet(SETTINGS, { headers });
  if (r.status === 401 || r.status === 403) throw new SignedOut(r.status);
  if (!r.ok) throw new Error(`X answered ${r.status}`);
  const name = JSON.parse(r.text())?.screen_name;
  if (typeof name !== "string" || !name) throw new Error("X's settings carry no screen name");
  return name;
}

/** Merged into config.json, where the settings row reads it, keeping every other key. */
async function bind(name: string): Promise<void> {
  let current: Record<string, unknown> = {};
  try {
    current = JSON.parse(await readPluginFile("config.json"));
  } catch {
    // None yet.
  }
  await writePluginFile("config.json", JSON.stringify({ ...current, boundUserName: name }, null, 2));
}

/** Polls until a session other than `stale` appears, or the panel closes without one. */
async function signedIn(closed: Promise<unknown>, stale?: string): Promise<Session | null> {
  let shut = false;
  void closed.then(() => (shut = true));
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    // Read once more after a close, so a sign-in finished just before it counts.
    const cookies = await getPluginCookie();
    const s = cookies && session(cookies);
    if (s?.id && s.authToken !== stale) return s;
    if (shut || cookies === null) return null;
  }
}

/**
 * The name the settings row shows; the account id when X will not say it.
 * With `dead`, a 401 is thrown instead: X's answer for a session it has
 * ended, where a 403 can also be a refused token on a live one.
 */
async function nameOf(s: Session, dead = false): Promise<string> {
  try {
    return await screenName(s);
  } catch (e) {
    if (dead && e instanceof SignedOut && e.status === 401) throw e;
    console.warn(`X: signed in, but the screen name could not be read (${e instanceof Error ? e.message : e}); showing the account id`);
    return s.id!;
  }
}

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  const task = await startTask("Sign in to X", { trigger: context.trigger ?? "settings_manual", hasProgress: false, cancellable: false });
  // Awaiting holds off the host's inactivity watchdog for as long as the person takes.
  await task.awaiting("Sign in to X", "", "cancel");
  const done = async (name: string) => {
    await bind(name);
    await task.succeeded(`Signed in to X as @${name}`);
    return { success: true, message: `Signed in to X as @${name}` };
  };
  try {
    const cookies = await getPluginCookie();
    if (cookies === null) throw new Error("X's cookies can be read only in the moss app");
    const kept = session(cookies);
    if (kept?.id) {
      try {
        return await done(await nameOf(kept, true));
      } catch (e) {
        if (!(e instanceof SignedOut)) throw e;
      }
    }
    const { closed } = await openBrowser(LOGIN);
    // A session X refused stays in the jar until the new sign-in replaces it.
    const s = await signedIn(closed, kept?.authToken);
    if (!s) {
      await task.succeeded("Sign-in dismissed");
      return { success: true, message: "Sign-in dismissed" };
    }
    const name = await nameOf(s);
    await closeBrowser().catch(() => {});
    return await done(name);
  } catch (e) {
    const message = `Sign-in to X failed: ${e instanceof Error ? e.message : e}`;
    await task.failed(message, true);
    return { success: false, message };
  }
}

/**
 * The account moss keeps each copy with, from the panel's X session. A copy
 * from another account is left alone while this one is signed in.
 */
export async function copy_account(query: { channel: string; config: Record<string, unknown> }): Promise<CopyResult> {
  let cookies;
  try {
    cookies = await getPluginCookie();
  } catch (e) {
    return { success: false, message: `X's session could not be read: ${e instanceof Error ? e.message : e}` };
  }
  if (cookies === null) return { success: false, message: "X's session can be read only in the moss app" };
  const s = session(cookies);
  if (!s) return { success: true, copy: { signed_out: true } };
  if (!s.id) return { success: false, message: "X's session names no account" };
  let name: string | undefined;
  try {
    name = `@${await screenName(s)}`;
  } catch (e) {
    if (e instanceof SignedOut) return { success: true, copy: { signed_out: true } };
    const bound = query.config.boundUserName;
    if (typeof bound === "string" && bound) name = `@${bound}`;
  }
  return { success: true, copy: { account: s.id, ...(name ? { name } : {}) } };
}

const XcomPlugin = { publish_copy, find_copy, copy_account, login };
(globalThis as unknown as { XcomPlugin: typeof XcomPlugin }).XcomPlugin = XcomPlugin;
export default XcomPlugin;
