/**
 * Douban channel. Douban's API takes no new keys, and its terms (clause
 * 10.4) ask that the service be used through Douban's own pages, so a copy
 * goes to Douban's own page in moss's panel and the author posts it: a short
 * post to the share form Douban offers other sites, a long one to the note
 * editor. The author signs in once, on Douban's sign-in page in the same panel.
 *
 * The plugin only opens and fills Douban's pages: it calls none of the
 * endpoints those pages post to.
 */

import { closeBrowser, fetchUrl, fillEditor, getPluginCookie, httpGet, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { handoffResult, notShown, openAndWait, refusedContent, writeArticle, type Article, type HandoffResult } from "../../article-handoff";
import { panelAccount, panelSignIn, panelSignOut, SessionEnded, type AccountAnswer, type Cookie } from "../../panel-sign-in";

export interface Part {
  text: string;
  links: string[];
}

export interface CopyJob {
  op: "publish" | "update" | "find";
  channel: string;
  post: { url: string; title: string };
  form?: "short" | "long";
  parts?: Part[];
  article?: Article | null;
  config: Record<string, unknown>;
}

export type CopyResult = HandoffResult | { success: false; message: string };

const NAME = "Douban";

/** Douban's "推荐到豆瓣" form for other sites (www.douban.com/service/sharebutton). */
const SHARE = "https://www.douban.com/share/service";

/**
 * The note (日记) editor. No dated source gives its elements, so the panel
 * shows the article with one button that copies it and opens the editor.
 */
const NOTES = { name: NAME, url: "https://www.douban.com/topic/create?subtype=note" };

/**
 * Douban's share form, prefilled. The form recommends `href` under the title
 * `name`, so neither is written a second time in the text.
 */
export function shareUrl(job: CopyJob): string | null {
  const first = job.parts?.[0];
  if (!first) return null;
  const page = job.post.url;
  const title = job.post.title.trim();
  let text = first.text.trim();
  if (text.endsWith(page)) text = text.slice(0, -page.length).trimEnd();
  if (title && text.startsWith(`${title}\n`)) text = text.slice(title.length).trimStart();
  const q = new URLSearchParams({ href: page });
  if (title) q.set("name", title);
  q.set("text", text);
  return `${SHARE}?${q}`;
}

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form === "long") return writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl }, job.article, NOTES);
  const url = shareUrl(job);
  if (!url) return refusedContent("the copy has no text");
  // notShown's failure is dropped on purpose: the form's address carries the text, so the hand-off stands without the panel.
  await notShown(NAME, openAndWait({ openBrowser, startTask }, "post", NAME, url));
  return handoffResult(url);
}

/** A handed-off copy waits until the author lists its address under `syndicated:`. */
export async function find_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form === "long") return handoffResult(NOTES.url);
  const url = shareUrl(job);
  return url ? handoffResult(url) : { success: false, message: "the copy's text is no longer known, so it cannot be looked up" };
}

const LOGIN = "https://accounts.douban.com/passport/login";
/** Answers a signed-in person with their own page, and anyone else with 403. */
const MINE = "https://www.douban.com/mine/";

/** The sign-in page sets these before anyone signs in. */
const BEFORE_SIGN_IN = new Set(["bid", "ll"]);

interface Session {
  key: string;
  cookies: Cookie[];
  /** The account's numeric id, from `dbcl2` (`"<id>:<secret>"`). */
  id?: string;
}

/**
 * The session is held in `dbcl2`, by every account of it we found, though no
 * source of Douban's says so; so any cookie beyond the sign-in page's own is a
 * session to ask `/mine/` about.
 */
function session(cookies: Cookie[]): Session | null {
  const set = cookies.filter((c) => !BEFORE_SIGN_IN.has(c.name) && c.value);
  if (!set.length) return null;
  const dbcl2 = set.find((c) => c.name === "dbcl2")?.value;
  const id = dbcl2 && /^"?(\d+):/.exec(dbcl2)?.[1];
  return { key: dbcl2 ?? set.map((c) => c.name).sort().join(" "), cookies, ...(id ? { id } : {}) };
}

/** The titles of the page Douban shows a signed-out request, and of its sign-in page. */
const REFUSED = new Set(["没有访问权限", "登录豆瓣"]);

/** The account's name and id, read from the person's own page; null when Douban shows its refusal page. */
export function personIn(html: string): { name: string; id?: string } | null {
  const title = /<title>\s*([^<]*?)\s*<\/title>/i.exec(html)?.[1] ?? "";
  if (!title || REFUSED.has(title)) return null;
  const id = /douban\.com\/people\/([^/"'?#]+)\//.exec(html)?.[1];
  return { name: title, ...(id ? { id } : {}) };
}

async function account(s: Session): Promise<{ boundUserName: string; boundUserHandle: string; boundUserId: string }> {
  const r = await httpGet(MINE, { headers: { cookie: s.cookies.map((c) => `${c.name}=${c.value}`).join("; ") } });
  if (r.status === 403) throw new SessionEnded("Douban answered 403");
  if (!r.ok) throw new Error(`Douban answered ${r.status}`);
  const person = personIn(r.text());
  if (!person) throw new SessionEnded("Douban shows its sign-in page");
  // The id in the cookie is the one copy_account checks the record against.
  const id = s.id ?? person.id ?? "";
  // An account has a name and no handle.
  return { boundUserName: person.name, boundUserHandle: "", boundUserId: id };
}

const SITE = { name: NAME, url: LOGIN, session, sessionBeforeSignIn: true };
const api = { startTask, getPluginCookie, openBrowser, closeBrowser, pluginFileExists, readPluginFile, writePluginFile };

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  return panelSignIn(api, { ...SITE, account }, context.trigger);
}

export const copy_account = (query: { channel: string; config: Record<string, unknown> }): Promise<AccountAnswer> => panelAccount(api, SITE, query.config);

/** Douban learns no settings at sign-in; moss itself clears the session and the binding. */
export const logout = () => panelSignOut(api, []);

const DoubanPlugin = { publish_copy, find_copy, copy_account, login, logout };
(globalThis as unknown as { DoubanPlugin: typeof DoubanPlugin }).DoubanPlugin = DoubanPlugin;
export default DoubanPlugin;
