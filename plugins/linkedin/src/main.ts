/**
 * LinkedIn channel: posts one copy per call, as moss's syndication contract
 * asks. moss decides what is due and shapes the text; with an access token
 * this posts it on the author's member profile through LinkedIn's Posts API,
 * and without one hands it to LinkedIn's composer in moss's panel. The
 * author signs in once, on LinkedIn's own sign-in page in the panel.
 */

import { closeBrowser, fetchUrl, fillEditor, getPluginCookie, getSecret, httpGet, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, showToast, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { notShown, listedByAddress, openAndWait, refusedContent, updateArticle, writeArticle, type Article } from "../../article-handoff";
import { panelAccount, panelSignIn, panelSignOut, SessionEnded, type AccountAnswer, type Cookie } from "../../panel-sign-in";

export interface Part {
  text: string;
  links: string[];
}

export interface CopyJob {
  op: "publish" | "update" | "delete" | "find";
  channel: string;
  idempotency_key: string;
  post: { url: string; source_path: string; title: string; lang?: string | null; date?: string | null };
  form?: "short" | "thread" | "teaser" | "long";
  parts?: Part[];
  article?: Article | null;
  teaser?: { title: string; description: string; url: string; cover?: string | null } | null;
  previous?: { id: string; url: string; parts?: { id: string; url: string }[] } | null;
  config: Record<string, unknown>;
}

type Cause = "auth" | "content" | "rate" | "network" | "unknown";

export interface CopyResult {
  success: boolean;
  message?: string;
  copy?: {
    id?: string;
    url?: string;
    parts?: { id: string; url: string }[];
    refused?: { cause: Cause; message?: string };
    handoff?: { text: string; open_url?: string };
  } | null;
}

/**
 * The API version every call names. LinkedIn retires each version a year
 * after its release, so this moves with each plugin release.
 */
export const VERSION = "202610";

/** An answer the API gave, with the HTTP status that says what kind it was. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Account {
  api: string;
  token: string;
}

interface Answer {
  data: any;
  headers: { get(name: string): string | null };
}

const API = "https://api.linkedin.com";

/** The `api` setting is there so tests can use a local stand-in; it never sends the token anywhere else. */
const allowed = (api: string) => api === API || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(api);

async function account(job: CopyJob): Promise<Account> {
  const api = String(job.config.api ?? "").replace(/\/+$/, "");
  if (!allowed(api)) throw new ApiError(401, `the api setting may name only ${API} or a local test server, not ${api}`);
  const token = await getSecret("access_token");
  if (!token) throw new ApiError(401, "moss has no LinkedIn access token to post with");
  return { api, token };
}

async function call(a: Account, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
  const r = await fetch(`${a.api}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${a.token}`,
      "Linkedin-Version": VERSION,
      "X-Restli-Protocol-Version": "2.0.0",
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!r.ok) throw new ApiError(r.status, data?.message ?? `${method} ${path} answered ${r.status}`);
  return { data, headers: r.headers };
}

/** LinkedIn's "little text" reads these characters as markup, unless each is escaped. */
export const littleText = (s: string) => s.replace(/[|{}@[\]()<>#\\*_~]/g, (c) => `\\${c}`);

const address = (urn: string) => `https://www.linkedin.com/feed/update/${urn}/`;
const postPath = (urn: string) => `/rest/posts/${encodeURIComponent(urn)}`;

/**
 * A refusal the API stated: nothing was posted, so moss may send again. Any
 * other failure leaves it unknown whether a post exists, so it is thrown;
 * LinkedIn lets an app list a member's posts only with a permission it grants
 * to approved partners, so moss leaves such a copy for the author to confirm.
 */
const stated = (e: unknown): e is ApiError => e instanceof ApiError && [400, 401, 403, 422, 429].includes(e.status);

function refused(e: unknown): CopyResult {
  if (stated(e)) {
    const cause: Cause = e.status === 401 || e.status === 403 ? "auth" : e.status === 429 ? "rate" : "content";
    return { success: false, message: e.message, copy: { refused: { cause, message: e.message } } };
  }
  throw e;
}

/** What a missed fill looks for, by role, label and placeholder; the answer holds no content. */
const PROBE = [
  "#article-editor-headline__textarea", 'textarea[placeholder="Title"]', "textarea", 'input[placeholder="Title"]', '[aria-label*="title" i]',
  "[data-test-article-editor-content-textbox]", '[contenteditable="true"]', '[role="textbox"]', '[contenteditable="true"][role="textbox"]',
  '[aria-placeholder^="Write here"]', '[data-placeholder^="Write here"]', '[placeholder^="Write here"]', ".ProseMirror", ".ql-editor", ".DraftEditor-root",
  '[aria-label*="article" i]', '[aria-multiline="true"]', "iframe", '[data-testid]', "main",
];

/**
 * LinkedIn's API makes posts, not articles: an article goes into its own
 * editor. The editor makes the draft from the title and moves to the draft's
 * address, where it is built again, so the body is filled there.
 */
const ARTICLES = {
  name: "LinkedIn",
  url: "https://www.linkedin.com/article/new/",
  fill: {
    // The editor is ProseMirror; the older ids and placeholders stay for accounts still on the previous editor.
    editor: {
      title: '#article-editor-headline__textarea, textarea[placeholder="Title"]',
      body: '.ProseMirror[contenteditable="true"], [data-test-article-editor-content-textbox], [contenteditable="true"][aria-placeholder^="Write here"], [contenteditable="true"][data-placeholder^="Write here"]',
    },
    rules: { tables: "rows" as const },
    // LinkedIn takes a pasted <img> and copies it from the site to its own storage; a pasted image file it ignores.
    pictures: "inline" as const,
    draftAddress: /^https:\/\/www\.linkedin\.com\/article\/edit\/\d+/,
    // Its "Upload from computer" opens a dialog with the file field; the remove button shows once the cover is set.
    cover: {
      open: "text:Upload from computer",
      field: "#media-editor-file-selector__file-input",
      confirm: "text:Next",
      done: '[aria-label="Click to remove the cover image of article"]',
      takes: ["image/jpeg", "image/png", "image/webp"],
    },
    probe: PROBE,
  },
};

/** The missed fill's answer, beside the plugin's settings, for whoever fixes the editor's selectors. */
async function missed(found: string[], url: string): Promise<void> {
  await writePluginFile("editor-probe.json", JSON.stringify({ at: new Date().toISOString(), url: url.split("?")[0], found, looked: PROBE }, null, 2));
}

/** LinkedIn's own composer, filled with `text`; LinkedIn does not document these two parameters. */
const COMPOSER = "https://www.linkedin.com/feed/?shareActive=true&text=";

/**
 * Without an access token, the copy goes to LinkedIn's composer in the
 * panel, where the author presses Post. The text comes back too, to paste
 * should the composer open empty; a link post's text ends with the page's
 * address, from which the composer makes the card.
 */
async function toComposer(job: CopyJob): Promise<CopyResult> {
  const text = job.parts?.[0]?.text;
  if (!text) return refusedContent("the copy has no text");
  const open_url = `${COMPOSER}${encodeURIComponent(text)}`;
  // notShown's failure is dropped on purpose: the composer address and the record carry the text, so the hand-off stands without the panel.
  await notShown("LinkedIn", openAndWait({ openBrowser, startTask }, "post", "LinkedIn", open_url));
  return { success: true, copy: { handoff: { text, open_url } } };
}

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form === "long") return writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl, showToast }, job.article, ARTICLES, { previous: job.previous, signIn, missed });
  let a: Account;
  let author: string;
  try {
    if (!(await getSecret("access_token"))) return toComposer(job);
    a = await account(job);
    // The member's id, from the sign-in scopes `openid profile`.
    author = `urn:li:person:${(await call(a, "GET", "/v2/userinfo")).data.sub}`;
  } catch (e) {
    // Nothing is posted yet, so any failure here may be sent again.
    if (stated(e)) return refused(e);
    return { success: false, message: String(e), copy: { refused: { cause: "network", message: String(e) } } };
  }
  const body: Record<string, unknown> = {
    author,
    commentary: littleText(job.parts?.[0]?.text ?? ""),
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };
  // LinkedIn makes no card from a link in the text; an article card is sent whole.
  if (job.form === "teaser" && job.teaser) {
    const { url: source, title, description } = job.teaser;
    body.content = { article: { source, title, ...(description ? { description } : {}) } };
  }
  try {
    const urn = (await call(a, "POST", "/rest/posts", body)).headers.get("x-restli-id");
    if (!urn) throw new Error("LinkedIn accepted the post but did not say its id");
    return { success: true, copy: { id: urn, url: address(urn), parts: [] } };
  } catch (e) {
    return refused(e);
  }
}

/**
 * Fill an article's draft again, or edit a post's text in place. A post's card
 * cannot change, since LinkedIn edits only a post's text. No `gone` for a
 * draft: the editor does not say one was deleted, so a draft that cannot be
 * filled is a failure.
 */
export async function update_copy(job: CopyJob): Promise<CopyResult> {
  const previous = job.previous;
  if (!previous) return { success: false, message: "no copy to edit", copy: { refused: { cause: "unknown", message: "no copy to edit" } } };
  if (listedByAddress(previous)) return refusedContent(`edit it on LinkedIn: ${previous.url}`);
  if (job.form === "long") return updateArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl }, job.article, ARTICLES, previous);
  try {
    const a = await account(job);
    await call(a, "POST", postPath(previous.id), { patch: { $set: { commentary: littleText(job.parts?.[0]?.text ?? "") } } }, { "X-RestLi-Method": "PARTIAL_UPDATE" });
    return { success: true, copy: { id: previous.id, url: previous.url, parts: [] } };
  } catch (e) {
    return refused(e);
  }
}

export async function delete_copy(job: CopyJob): Promise<CopyResult> {
  try {
    const previous = job.previous;
    if (!previous) return { success: true };
    if (listedByAddress(previous)) return refusedContent(`remove it on LinkedIn: ${previous.url}`);
    const a = await account(job);
    // LinkedIn answers a post already deleted as it answers one it deletes.
    await call(a, "DELETE", postPath(previous.id), undefined, { "X-RestLi-Method": "DELETE" });
    return { success: true };
  } catch (e) {
    return refused(e);
  }
}

const SIGN_IN = "https://www.linkedin.com/login";
/** The signed-in member, as linkedin.com's own pages read it (OpenCLI's LinkedIn sign-in check reads it the same way). */
const ME = "https://www.linkedin.com/voyager/api/me";
const cookie = (cookies: Cookie[], name: string) => cookies.find((c) => c.name === name)?.value || null;

/**
 * The member's id and public profile name (else their name, else no name),
 * in one request with the panel's session. LinkedIn restricts accounts it
 * sees as automated, so a failure is never repeated: a refused li_at keeps the
 * panel open for the new one signing in issues, and any other failure is reported.
 */
async function me(cookies: Cookie[]): Promise<{ boundUserName?: string; boundUserId: string; boundUserHandle: string }> {
  const session = cookie(cookies, "li_at")!;
  const jsession = cookie(cookies, "JSESSIONID");
  // LinkedIn takes the JSESSIONID value, unquoted, as the CSRF token.
  if (!jsession) throw new Error("LinkedIn's session has no JSESSIONID");
  const r = await httpGet(ME, {
    headers: { cookie: `li_at=${session}; JSESSIONID=${jsession}`, "csrf-token": jsession.replace(/^"|"$/g, ""), accept: "application/json", "x-restli-protocol-version": "2.0.0" },
  });
  if (r.status === 401 || r.status === 403) throw new SessionEnded(`LinkedIn answered ${r.status}`);
  if (!r.ok) throw new Error(`LinkedIn answered ${r.status}`);
  const d = JSON.parse(r.text());
  const id = d?.plainId ?? d?.miniProfile?.entityUrn;
  if (id == null || id === "") throw new Error("LinkedIn names no member");
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const p = d.miniProfile ?? {};
  const handle = text(p.publicIdentifier);
  // Written empty too, so a later sign-in without a public profile name drops the "@".
  const name = handle || [text(p.firstName), text(p.lastName)].filter(Boolean).join(" ");
  return { ...(name && { boundUserName: name }), boundUserId: String(id), boundUserHandle: handle };
}

const SITE = {
  name: "LinkedIn",
  url: SIGN_IN,
  session: (cookies: Cookie[]) => {
    const key = cookie(cookies, "li_at");
    return key ? { key, cookies } : null;
  },
};
const api = { startTask, getPluginCookie, openBrowser, closeBrowser, pluginFileExists, readPluginFile, writePluginFile };

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  // li_at names no member, so without this read there is nothing to show or tie copies to.
  return panelSignIn(api, { ...SITE, account: (s) => me(s.cookies) }, context.trigger);
}

/** Signs in in the panel; answers whether LinkedIn's session is there afterwards. */
async function signIn(): Promise<boolean> {
  await login({ trigger: "manual_one" });
  const cookies = await getPluginCookie();
  return !!(cookies && SITE.session(cookies));
}

/** An access token posts without the panel's session, headless too, so then a missing session leaves copies untied. */
export const copy_account = (query: { channel: string; config: Record<string, unknown> }): Promise<AccountAnswer> =>
  panelAccount(api, SITE, query.config, async () => !!(await getSecret("access_token").catch(() => null)));

// No find_copy: see `stated` above.
/** Nothing of its own to forget: moss clears the session, the secrets and the binding. */
export const logout = () => panelSignOut(api, []);

const LinkedinPlugin = { publish_copy, update_copy, delete_copy, copy_account, login, logout };
(globalThis as unknown as { LinkedinPlugin: typeof LinkedinPlugin }).LinkedinPlugin = LinkedinPlugin;
export default LinkedinPlugin;
