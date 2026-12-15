/**
 * Red Note (小红书) channel. Red Note has no API a desktop app can post
 * through, so a page becomes a note on the creator site's own publish page:
 * moss opens it in the panel and fills it, and the author checks and
 * publishes. An article goes into the 长文 (long-form) editor whole; an
 * account without that editor gets a picture note instead, its title and
 * text cut to that tab's limits. The author signs in once, on the creator
 * site's own sign-in page in the same panel.
 *
 * The plugin only fills the page: it calls no endpoint of Red Note's and
 * never presses publish.
 */

import { closeBrowser, fetchUrl, fillEditor, getPluginCookie, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { handoffResult, updateArticle, writeArticle, type Article, type HandoffResult } from "../../article-handoff";
import { panelAccount, panelSignIn, panelSignOut, type AccountAnswer, type Cookie } from "../../panel-sign-in";

export interface CopyJob {
  op: "publish" | "update" | "delete" | "find";
  channel: string;
  post: { url: string; title: string };
  form?: "long";
  article?: (Article & { text?: string }) | null;
  /** The note an earlier send left. */
  previous?: { id: string; url: string } | null;
  config: Record<string, unknown>;
}

const NAME = "Red Note";
const CREATOR = "https://creator.xiaohongshu.com/";
/** The publish page's 写长文 tab. */
const LONG = `${CREATOR}publish/publish?from=menu&target=article`;
/** The picture-note tab of the publish page. */
const PUBLISH = `${CREATOR}publish/publish?from=menu&target=image`;

/** The 长文 editor's title limit; its body takes the whole article. */
export const LONG_TITLE_MAX = 64;

/** The picture tab's limits: a note is its pictures, a short title and a short text. */
export const TITLE_MAX = 20;
export const TEXT_MAX = 1000;
export const PICTURES_MAX = 18;

/**
 * The 长文 editor. The publish page opens on its first tab, the video upload,
 * where the account has no 写长文 tab: that field is the sign to fill a picture
 * note instead.
 */
const LONG_FILL = {
  editor: { title: 'textarea[placeholder="输入标题"]', body: "div.tiptap.ProseMirror" },
  pictures: "files" as const,
  absent: 'input[type="file"][accept*="mp4"]',
};

/**
 * The picture tab draws only its upload field; the title and the text appear
 * once a picture is in. The field is named by what it accepts, so the video
 * tab's field is never given pictures.
 */
const FILL = {
  editor: { upload: 'input[type="file"][accept*="jpg"]', title: "div.d-input input", body: 'div[role="textbox"][contenteditable="true"]' },
  pictures: "files" as const,
};

/** The creator site's session cookie. */
const SESSION = "galaxy_creator_session_id";
const USER_ID = "x-user-id-creator.xiaohongshu.com";

function session(cookies: Cookie[]): { key: string; id?: string } | null {
  const key = cookies.find((c) => c.name === SESSION)?.value;
  if (!key) return null;
  const id = cookies.find((c) => c.name === USER_ID)?.value;
  return id ? { key, id } : { key };
}

const SITE = { name: NAME, url: `${CREATOR}login`, session };
const api = { startTask, getPluginCookie, openBrowser, closeBrowser, pluginFileExists, readPluginFile, writePluginFile };
const panel = () => ({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl });

const cut = (s: string, max: number) => {
  const chars = Array.from(s.trim());
  return chars.length <= max ? chars.join("") : chars.slice(0, max - 1).join("") + "…";
};

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The article as a note: the title and the text cut to the page's limits,
 * one paragraph per paragraph of the page's plain text, then the pictures,
 * at most 18. The plain text has no links, which suits Red Note: it treats
 * an outside address as sending readers away.
 */
export function asNote(article: Article & { text?: string }): Article {
  const html = cut(article.text ?? "", TEXT_MAX)
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escape(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const pictures = (article.blocks ?? []).filter((b) => "picture" in b).slice(0, PICTURES_MAX);
  return { title: cut(article.title, TITLE_MAX), html, blocks: [{ html }, ...pictures] };
}

/** The article as the 长文 editor takes it: whole, the title cut to its limit. */
export const asLongNote = (article: Article): Article => ({ ...article, title: cut(article.title, LONG_TITLE_MAX) });

export async function publish_copy(job: CopyJob): Promise<HandoffResult> {
  if (!job.article) return writeArticle(panel(), null, { name: NAME, url: LONG });
  const note = asNote(job.article);
  // A note cannot be posted without a picture: the author is given the copy page instead.
  const picture = { name: NAME, url: PUBLISH, ...(note.blocks!.length > 1 ? { fill: FILL } : {}) };
  return writeArticle(panel(), asLongNote(job.article), { name: NAME, url: LONG, fill: LONG_FILL }, {
    signIn: async () => (await login({ trigger: "manual_one" })).success && !!session((await getPluginCookie()) ?? []),
    without: () => {
      // Which accounts have the 长文 editor is not known. The log may be sent to us, so it gets no address.
      console.info("no long-form editor: a picture note instead");
      return writeArticle(panel(), note, picture);
    },
  });
}

/**
 * The earlier note is reopened for the author, not filled again: the publish
 * page's address holds no note's id, so there is no way to tell that a note
 * was deleted, and a note that already holds its pictures would take them twice.
 */
export async function update_copy(job: CopyJob): Promise<HandoffResult> {
  return updateArticle(panel(), job.article, { name: NAME, url: LONG }, job.previous);
}

/** The note waits where it was written until the author lists its address under `syndicated:`. */
export async function find_copy(job: CopyJob): Promise<HandoffResult> {
  return handoffResult(job.previous?.url ?? LONG);
}

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  return panelSignIn(
    api,
    {
      ...SITE,
      // The name is drawn by the page's own scripts, which this plugin does not call, so none is stored.
      account: async (s) => ({ boundUserHandle: "", boundUserId: s.id ?? "" }),
    },
    context.trigger,
  );
}

export const copy_account = (query: { channel: string; config: Record<string, unknown> }): Promise<AccountAnswer> => panelAccount(api, SITE, query.config);

/** The sign-in fills no settings of its own; moss clears the session, the secrets and the binding. */
export const logout = () => panelSignOut(api, []);

const XiaohongshuPlugin = { publish_copy, update_copy, find_copy, copy_account, login, logout };
(globalThis as unknown as { XiaohongshuPlugin: typeof XiaohongshuPlugin }).XiaohongshuPlugin = XiaohongshuPlugin;
export default XiaohongshuPlugin;
