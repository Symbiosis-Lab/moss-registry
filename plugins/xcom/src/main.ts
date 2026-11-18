/**
 * X channel: hands each copy to X's own composer or article editor in moss's
 * panel, where the author presses Post, signed in through X's own sign-in
 * page in the same panel. moss decides what is due and shapes the text.
 */

import { closeBrowser, getPluginCookie, httpGet, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { handoffResult, ifPanel, openAndWait, refusedContent, writeArticle, type Article } from "../../article-handoff";
import { panelSignIn, SessionEnded, type Cookie } from "../../panel-sign-in";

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
interface Session {
  /** The auth_token, which tells one sign-in from the next. */
  key: string;
  authToken: string;
  csrf?: string;
  /** The numeric account id. */
  id?: string;
}

function session(cookies: Cookie[]): Session | null {
  const get = (name: string) => cookies.find((c) => c.name === name)?.value;
  const authToken = get("auth_token");
  if (!authToken) return null;
  // `twid` is `u=<id>`, percent-encoded and sometimes quoted.
  const id = /u=(\d+)/.exec(decodeURIComponent(get("twid") ?? "").replace(/"/g, ""))?.[1];
  return { key: authToken, authToken, csrf: get("ct0"), id };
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
  // 401: X has ended the session. A 403 can also be a refused token on a live one.
  if (r.status === 401) throw new SessionEnded("X answered 401");
  if (!r.ok) throw new Error(`X answered ${r.status}`);
  const name = JSON.parse(r.text())?.screen_name;
  if (typeof name !== "string" || !name) throw new Error("X's settings carry no screen name");
  return name;
}

/** The name the settings row shows; the account id when X will not say it. With `ended`, an ended session is thrown instead. */
async function nameOf(s: Session, ended = false): Promise<string> {
  try {
    return await screenName(s);
  } catch (e) {
    if (ended && e instanceof SessionEnded) throw e;
    console.warn(`X: signed in, but the screen name could not be read (${e instanceof Error ? e.message : e}); showing the account id`);
    return s.id!;
  }
}

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  const api = { startTask, getPluginCookie, openBrowser, closeBrowser, pluginFileExists, readPluginFile, writePluginFile };
  return panelSignIn(api, { name: "X", url: LOGIN, session, ready: (s) => !!s.id, account: async (s, kept) => ({ boundUserName: await nameOf(s, kept) }) }, context.trigger);
}

/**
 * The account moss keeps each copy with, from the panel's X session and the
 * name recorded at sign-in. It is asked often, so it sends nothing to X; a
 * session X has ended shows as X's sign-in page when a copy is handed off.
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
  const bound = query.config.boundUserName;
  return { success: true, copy: { account: s.id, ...(typeof bound === "string" && bound ? { name: `@${bound}` } : {}) } };
}

const XcomPlugin = { publish_copy, find_copy, copy_account, login };
(globalThis as unknown as { XcomPlugin: typeof XcomPlugin }).XcomPlugin = XcomPlugin;
export default XcomPlugin;
