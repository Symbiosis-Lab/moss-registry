/**
 * WeChat Official Account channel. The account's API publishes only from a
 * server on its IP whitelist, and only for verified organizations, so an
 * article goes through the console's own editor at mp.weixin.qq.com: moss
 * opens a new article in the panel and fills it, and the author checks,
 * saves and publishes. The author signs in once, by scanning the console's
 * own QR code in the same panel.
 *
 * The plugin only fills the editor: it calls none of the console's own
 * save or publish endpoints.
 */

import { closeBrowser, fetchUrl, fillEditor, getPluginCookie, httpGet, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { handoffResult, writeArticle, type Article, type Fill, type HandoffResult } from "../../article-handoff";
import { panelAccount, panelSignIn, panelSignOut, SessionEnded, type AccountAnswer, type Cookie } from "../../panel-sign-in";

export interface CopyJob {
  op: "publish" | "update" | "delete" | "find";
  channel: string;
  post: { url: string; title: string };
  form?: "long";
  article?: Article | null;
  config: Record<string, unknown>;
}

export type CopyResult = HandoffResult | { success: false; message: string; copy: { refused: { cause: "auth"; message: string } } };

const NAME = "WeChat";
const HOME = "https://mp.weixin.qq.com/";

const EDITOR = `${HOME}cgi-bin/appmsg?`;
/** A new article in the console's editor. Every console address carries the session's token. */
const newArticle = (token: string) => `${EDITOR}t=media/appmsg_edit_v2&action=edit&isNew=1&type=77&createType=0&token=${token}&lang=zh_CN`;

/** The console's editor. It drops a picture hosted elsewhere, and uploads one pasted as a file. */
const FILL = { editor: { title: "#title", body: ".rich_media_content .ProseMirror" }, summary: { field: "#js_description", max: 120 }, pictures: "files" as const };

interface Console {
  token: string;
  /** The account's raw id, `gh_…`. */
  id: string;
  /** The account's name as its readers see it. */
  name: string;
}

const field = (html: string, name: string, value: string) => new RegExp(`\\b${name}:\\s*["'](${value})["']`).exec(html)?.[1];

/** The signed-in console, read from the data its home page carries; null when signed out. */
export function consoleIn(html: string): Console | null {
  const token = field(html, "t", "\\d+");
  if (!token) return null;
  const id = field(html, "user_name", "[^\"']+") ?? "";
  return { token, id, name: field(html, "nick_name", "[^\"']+") || id };
}

/** One read of the console's home page with the panel's cookies. */
async function consoleOf(cookies: Cookie[]): Promise<Console | null> {
  const r = await httpGet(HOME, { headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; ") } });
  if (!r.ok) throw new Error(`${NAME} answered ${r.status}`);
  return consoleIn(r.text());
}

/** The page sets this one before anyone signs in. */
const BEFORE_SIGN_IN = new Set(["ua_id"]);

interface Session {
  key: string;
  cookies: Cookie[];
}

/**
 * Which cookie holds the console's session is not documented, so the home
 * page is the judge of a sign-in: any cookie beyond the page's first is a
 * session to ask it about, and a new cookie name is a new one.
 */
function session(cookies: Cookie[]): Session | null {
  const set = cookies.filter((c) => !BEFORE_SIGN_IN.has(c.name) && c.value);
  if (!set.length) return null;
  const key = set.find((c) => c.name === "slave_sid")?.value ?? set.map((c) => c.name).sort().join(" ");
  return { key, cookies };
}

/** The address written into a link's place: the console refuses to save a link that leaves WeChat. */
const WECHAT_LINK = /^https?:\/\/mp\.weixin\.qq\.com\//i;

/** An address without its place in the page; one spelling of a Chinese address. */
const pageOf = (address: string) => {
  const page = address.split("#")[0];
  try {
    return new URL(page).href;
  } catch {
    return page;
  }
};

function unlink(html: string, page: string): string {
  return html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs: string, inner: string) => {
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const address = href?.[1] ?? href?.[2] ?? "";
    if (WECHAT_LINK.test(address)) return whole;
    // A heading links to itself and a footnote within the article: only the words go.
    if (pageOf(address) === pageOf(page)) return inner;
    return /^https?:\/\//i.test(address) && !inner.includes(address) ? `${inner} (${address})` : inner;
  });
}

/** The article, published at `page`, with every link out of WeChat written as its text and address. */
export function withoutOutsideLinks(article: Article, page: string): Article {
  return { ...article, html: unlink(article.html, page), ...(article.blocks ? { blocks: article.blocks.map((b) => ("html" in b ? { html: unlink(b.html, page) } : b)) } : {}) };
}

const unset = (message: string): CopyResult => ({ success: false, message, copy: { refused: { cause: "auth", message } } });

async function signedIn(): Promise<Console | null> {
  const cookies = await getPluginCookie();
  return cookies && session(cookies) ? consoleOf(cookies) : null;
}

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  // The token belongs to the sign-in, so the sign-in comes before the editor's address.
  let at = await signedIn();
  if (!at) {
    await login({ trigger: "manual_one" });
    at = await signedIn();
  }
  if (!at) return unset("sign in to WeChat first");
  const fill = fillEditor && (async (f: Fill) => {
    const answer = await fillEditor(f);
    // Whether a real account's editor is at EDITOR has not been seen. The log may be sent to us, so it gets no address.
    if (answer.result === "filled" && f.parts.length) console.info(`editor address: ${answer.url.startsWith(EDITOR) ? "expected" : "other"}`);
    return answer;
  });
  const sent = await writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor: fill, fetchUrl }, job.article && withoutOutsideLinks(job.article, job.post.url), { name: NAME, url: newArticle(at.token), fill: FILL });
  // The editor's address holds the token, which is no part of the copy's record.
  return sent.copy.handoff ? handoffResult(HOME) : sent;
}

/** The copy waits in the console until the author lists its address under `syndicated:`. */
export async function find_copy(_job: CopyJob): Promise<CopyResult> {
  return handoffResult(HOME);
}

const SITE = { name: NAME, url: HOME, session, sessionBeforeSignIn: true };
const api = { startTask, getPluginCookie, openBrowser, closeBrowser, pluginFileExists, readPluginFile, writePluginFile };

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  return panelSignIn(
    api,
    {
      ...SITE,
      account: async (s) => {
        const at = await consoleOf(s.cookies);
        if (!at) throw new SessionEnded("the console shows its sign-in page");
        // An account has a name and no handle.
        return { boundUserName: at.name, boundUserHandle: "", boundUserId: at.id };
      },
    },
    context.trigger,
  );
}

export const copy_account = (query: { channel: string; config: Record<string, unknown> }): Promise<AccountAnswer> => panelAccount(api, SITE, query.config);

/** Nothing of its own to forget: moss clears the session, the secrets and the binding. */
export const logout = () => panelSignOut(api, []);

const WechatPlugin = { publish_copy, find_copy, copy_account, login, logout };
(globalThis as unknown as { WechatPlugin: typeof WechatPlugin }).WechatPlugin = WechatPlugin;
export default WechatPlugin;
