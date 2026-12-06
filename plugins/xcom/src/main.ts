/**
 * X channel: hands each copy to X's own composer or article editor in moss's
 * panel, where the author presses Post, signed in through X's own sign-in
 * page in the same panel. moss decides what is due and shapes the text.
 */

import { closeBrowser, fetchUrl, fillEditor, getPluginCookie, httpGet, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, showToast, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { foundStanding, handoffResult, listedByAddress, look, notShown, openAndWait, refusedContent, updateArticle, writeArticle, type Article, type HandoffResult } from "../../article-handoff";
import { makeDraft, standing, TAKES, webHeaders } from "./web-draft";
import { panelAccount, panelSignIn, panelSignOut, SessionEnded, type AccountAnswer, type Cookie } from "../../panel-sign-in";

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
  /** The draft an earlier send left. */
  previous?: { id: string; url: string } | null;
  config: Record<string, unknown>;
}

export interface CopyResult {
  success: boolean;
  message?: string;
  copy?: {
    refused?: { cause: "content"; message?: string };
    handoff?: { text: string; open_url?: string };
    id?: string;
    url?: string;
    draft?: boolean;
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

/**
 * X's article editor (Premium), filled where X refuses web-draft.ts's calls.
 * Its paste keeps two heading levels and no code block or table, and drops
 * pictures from pasted HTML, so each picture goes as its own file. Selectors
 * as JimLiu/baoyu-skills' x-article.ts uses them.
 */
const ARTICLES = {
  name: "X",
  url: "https://x.com/compose/articles?action=create",
  fill: {
    editor: { at: ["https://x.com/compose/articles"], title: 'textarea[placeholder="Add a title"], textarea[name="Article Title"]', body: '.DraftEditor-editorContainer [contenteditable="true"]' },
    rules: { headings: "two-levels" as const, tables: "rows" as const, code: "paragraphs" as const },
    pictures: "files" as const,
    takes: TAKES,
    draftCover: { takes: TAKES },
    // What X shows for the editor's address to an account without Articles.
    absent: '[data-testid="error-detail"]',
  },
};

/** X's weighted length: every link counts 23, and characters outside its light ranges (CJK, emoji) count two. */
export function weightedLength(text: string): number {
  let n = 0;
  for (const piece of text.split(/(https?:\/\/\S+)/)) {
    if (/^https?:\/\//.test(piece)) { n += 23; continue; }
    for (const ch of piece) {
      const c = ch.codePointAt(0)!;
      n += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2;
    }
  }
  return n;
}

/**
 * Without Articles the article goes as a post in X's composer: its title, its
 * own description and its address. A description that does not fit whole is
 * left out, never cut, as moss shapes a link post.
 */
async function linkPost(job: CopyJob): Promise<HandoffResult> {
  const title = (job.article?.title || job.post.title).trim();
  const compose = (desc: string) => [title, desc, job.post.url].filter(Boolean).join("\n\n");
  const described = compose(job.article?.description?.trim() ?? "");
  const text = weightedLength(described) <= 280 ? described : compose("");
  const open_url = `${COMPOSER}?text=${encodeURIComponent(text)}`;
  await (await openBrowser(open_url)).closed;
  return handoffResult(open_url);
}

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form === "long") return writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl, showToast }, job.article, ARTICLES, { previous: job.previous, draft: async () => makeDraft(webSession(await getPluginCookie()), job.article!), signIn, without: () => linkPost(job) });
  if (!job.parts?.length) return refusedContent("the copy has no text");
  const result = handoff(job);
  // notShown's failure is dropped on purpose: the composer address and the record carry the text, so the hand-off stands without the panel.
  await notShown("X", openAndWait({ openBrowser, startTask }, "post", "X", result.copy!.handoff!.open_url!));
  return result;
}

/** An article is asked for by its draft's id. A post keeps waiting in the composer until the author lists its address. */
export async function find_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form !== "long") return handoff(job);
  const draft = job.previous;
  if (!draft) return handoffResult(ARTICLES.url);
  const s = listedByAddress(draft) ? null : webSession(await getPluginCookie());
  return s ? foundStanding(draft, await standing(s, draft.id)) : handoffResult(draft.url, draft.id);
}

/**
 * An article's draft in X's editor is filled again in place. X shows its
 * missing-page marker for an account without Articles and for any error, so
 * it is no evidence that a draft was deleted: a draft that cannot be filled
 * is a failure, never absent.
 *
 * X edits a post only within 30 minutes of posting it, and each edit makes a
 * new post, so a post has no update_copy: moss reports it as one that cannot
 * be edited.
 */
export async function update_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form !== "long") return { success: false, message: "X edits only an article's draft" };
  return updateArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl, showToast }, job.article, ARTICLES, job.previous, undefined, async (p) => makeDraft(webSession(await getPluginCookie()), job.article!, p.id));
}

const LOGIN = "https://x.com/i/flow/login";
const SETTINGS = "https://api.x.com/1.1/account/settings.json";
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

/** The session X's write calls need: its CSRF token too. */
function webSession(cookies: Cookie[] | null) {
  const s = cookies && session(cookies);
  return s?.csrf ? { authToken: s.authToken, csrf: s.csrf } : null;
}

class NameRefused extends Error {
  constructor(readonly status: number) {
    super(`X answered ${status}`);
  }
}

/** Between reads of the name: x.com's own script replaces `ct0` just after sign-in, and X answers a stale one with 403. */
const NAME_RETRY_MS = 1500;
const NAME_READS = 3;
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const X_ORIGIN = "https://x.com";

/** The account's screen name, from the same call x.com makes for its own settings page. */
async function screenName(s: Session): Promise<string> {
  const r = await httpGet(SETTINGS, { headers: webHeaders(s) });
  // 401: X has ended the session. A 403 can also be a refused token on a live one.
  if (r.status === 401) throw new SessionEnded("X answered 401");
  if (!r.ok) throw new NameRefused(r.status);
  const name = JSON.parse(r.text())?.screen_name;
  if (typeof name !== "string" || !HANDLE.test(name)) throw new Error("X's settings carry no screen name");
  return name;
}

const HANDLE_WAIT_MS = 15000;

function handleAt(address?: string): string | undefined {
  if (!address) return undefined;
  try {
    const url = new URL(address);
    const handle = url.pathname.replace(/^\/|\/$/g, "");
    return url.origin === X_ORIGIN && HANDLE.test(handle) ? handle : undefined;
  } catch {
    return undefined;
  }
}

function profileLink(handle: string): string {
  const paths = [`/${handle}`, `${X_ORIGIN}/${handle}`];
  return paths.flatMap((path) => [path, `${path}/`].flatMap((href) =>
    [`[href="${href}" i]`, `[href^="${href}?" i]`, `[href^="${href}#" i]`],
  )).map((href) => `[data-testid="AppTabBar_Profile_Link"]${href}`).join(", ");
}

/** A read can finish after the person has switched accounts or signed out. */
async function currentSession(s: Session): Promise<Session | undefined> {
  const now = session((await getPluginCookie().catch(() => null)) ?? []);
  return now?.key === s.key && now.id === s.id ? now : undefined;
}

/**
 * The handle, from the page X sends the signed-in person to: x.com/i/user/<id>
 * lands on /<handle>. The address is only a candidate; it counts once the page's
 * own profile link, in the tab bar only a signed-in page has, points at it.
 */
async function handleFromPage(s: Session): Promise<string | undefined> {
  if (!fillEditor || !s.id) return undefined;
  let opened = false;
  try {
    await openBrowser(`${X_ORIGIN}/i/user/${s.id}`);
    opened = true;
    for (let waited = 0; waited < HANDLE_WAIT_MS; waited += 500) {
      await new Promise((r) => setTimeout(r, 500));
      const handle = handleAt((await look({ fillEditor }, "body"))?.url);
      if (!handle) continue;
      const link = await look({ fillEditor }, profileLink(handle));
      if (link?.result === "filled" && handleAt(link.url)?.toLowerCase() === handle.toLowerCase()) {
        return (await currentSession(s)) ? handle : undefined;
      }
    }
  } catch {
    // No name rather than a wrong one.
  } finally {
    if (opened) await closeBrowser().catch(() => {});
  }
  return undefined;
}

/** The name the settings row shows, or why X would not say it; copy_account asks again later. A refused session the panel already held is thrown. */
async function nameOf(s: Session, kept: boolean, pressed: boolean): Promise<{ name: string } | { error: string }> {
  const changed = { error: "the session changed during the read" };
  for (let read = 1; ; read++) {
    try {
      const name = await screenName(s);
      return (await currentSession(s)) ? { name } : changed;
    } catch (e) {
      if (kept && e instanceof SessionEnded) throw e;
      const error = e instanceof Error ? e.message : String(e);
      if (e instanceof NameRefused && e.status === 403 && read < NAME_READS) {
        await new Promise((r) => setTimeout(r, NAME_RETRY_MS));
        const now = await currentSession(s);
        if (!now) return changed;
        if (!pressed && now.csrf === s.csrf) return { error };
        s = now;
        continue;
      }
      if (!pressed) return { error };
      console.warn(`X: the settings call gave no screen name (${error}); reading it from the page`);
      // A window opens only for a sign-in a person pressed.
      const name = await handleFromPage(s);
      return name ? { name } : { error: `${error}; the page showed no handle` };
    }
  }
}

/** The name, or undefined with X's reason in the log: the settings row shows no name, and the log says why. */
function named(read: { name: string } | { error: string }): string | undefined {
  if ("name" in read) return read.name;
  console.warn(`X: no account name (${read.error})`);
  return undefined;
}

/** Signed in once X has named the account (`twid`) and set the CSRF token its API requires (`ct0`). */
const SITE = { name: "X", url: LOGIN, session, ready: (s: Session) => !!s.id && !!s.csrf, readName: async (s: Session) => named(await nameOf(s, false, false)) ?? null };
const api = { startTask, getPluginCookie, openBrowser, closeBrowser, pluginFileExists, readPluginFile, writePluginFile };

/** Signs in in the panel; answers whether X's session is there afterwards. */
async function signIn(): Promise<boolean> {
  await login({ trigger: "manual_one" });
  const cookies = await getPluginCookie();
  const s = cookies && session(cookies);
  return !!(s && SITE.ready(s));
}

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  return panelSignIn(api, { ...SITE, account: async (s, _config, kept) => {
        const name = named(await nameOf(s, kept, context.trigger !== "background"));
        return { boundUserId: s.id!, ...(name ? { boundUserName: name } : {}) };
      } }, context.trigger);
}

export const copy_account = (query: { channel: string; config: Record<string, unknown> }): Promise<AccountAnswer> => panelAccount(api, SITE, query.config);

/** Nothing of its own to forget: moss clears the session, the secrets and the binding. */
export const logout = () => panelSignOut(api, []);

const XcomPlugin = { publish_copy, update_copy, find_copy, copy_account, login, logout };
(globalThis as unknown as { XcomPlugin: typeof XcomPlugin }).XcomPlugin = XcomPlugin;
export default XcomPlugin;
