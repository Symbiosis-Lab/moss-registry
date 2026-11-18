/**
 * LinkedIn channel: posts one copy per call, as moss's syndication contract
 * asks. moss decides what is due and shapes the text; this turns a job into a
 * post on the author's own member profile through LinkedIn's Posts API. The
 * author signs in once, on LinkedIn's own sign-in page in moss's panel.
 */

import { closeBrowser, getPluginCookie, getSecret, httpGet, onEvent, openBrowser, openBrowserWithHtml, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { listedByAddress, refusedContent, writeArticle, type Article } from "../../article-handoff";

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
    /** `copy_account`: the signed-in account's id. */
    account?: string;
    /** `copy_account`: the account as the person knows it. */
    name?: string;
    /** `copy_account`: LinkedIn's session was read and holds no sign-in. */
    signed_out?: boolean;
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

/** LinkedIn's API makes posts, not articles: an article goes through its own editor. */
const ARTICLES = { name: "LinkedIn", url: "https://www.linkedin.com/article/new/" };

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  if (job.form === "long") return writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask }, job.article, ARTICLES);
  let a: Account;
  let author: string;
  try {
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
  if (job.form === "teaser" && job.teaser) body.content = { article: { source: job.teaser.url, title: job.teaser.title, description: job.teaser.description } };
  try {
    const urn = (await call(a, "POST", "/rest/posts", body)).headers.get("x-restli-id");
    if (!urn) throw new Error("LinkedIn accepted the post but did not say its id");
    return { success: true, copy: { id: urn, url: address(urn), parts: [] } };
  } catch (e) {
    return refused(e);
  }
}

/** Edit the copy's text in place. Its card cannot change, since LinkedIn edits only a post's text. */
export async function update_copy(job: CopyJob): Promise<CopyResult> {
  const previous = job.previous;
  if (!previous) return { success: false, message: "no copy to edit", copy: { refused: { cause: "unknown", message: "no copy to edit" } } };
  if (listedByAddress(previous)) return refusedContent(`edit it on LinkedIn: ${previous.url}`);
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
const POLL_MS = 2000;

type Cookie = { name: string; value: string };
const cookie = (cookies: Cookie[], name: string) => cookies.find((c) => c.name === name)?.value || null;

/**
 * The member's id and public profile name, in one request with the panel's
 * session. LinkedIn restricts accounts it sees as automated, so this is the
 * only request sign-in makes, with no retry: a failure is reported, never
 * repeated.
 */
async function me(cookies: Cookie[]): Promise<{ id: string; handle: string }> {
  const session = cookie(cookies, "li_at")!;
  const jsession = cookie(cookies, "JSESSIONID");
  // LinkedIn takes the JSESSIONID value, unquoted, as the CSRF token.
  if (!jsession) throw new Error("LinkedIn's session has no JSESSIONID");
  const r = await httpGet(ME, {
    headers: { cookie: `li_at=${session}; JSESSIONID=${jsession}`, "csrf-token": jsession.replace(/^"|"$/g, ""), accept: "application/json", "x-restli-protocol-version": "2.0.0" },
  });
  if (!r.ok) throw new Error(`LinkedIn answered ${r.status}`);
  const d = JSON.parse(r.text());
  const id = d?.plainId ?? d?.miniProfile?.entityUrn;
  if (id == null || id === "") throw new Error("LinkedIn names no member");
  const handle = d.miniProfile?.publicIdentifier;
  return { id: String(id), handle: typeof handle === "string" && handle ? handle : String(id) };
}

/** Merged into config.json, where the settings row reads boundUserName, keeping every other key. */
async function bind(fields: Record<string, string>): Promise<void> {
  let current: Record<string, unknown> = {};
  try {
    current = JSON.parse(await readPluginFile("config.json"));
  } catch {
    // None yet.
  }
  await writePluginFile("config.json", JSON.stringify({ ...current, ...fields }, null, 2));
}

/** Polls the panel's cookies until a session appears, or the panel closes without one. */
async function signedIn(closed: Promise<unknown>): Promise<Cookie[] | null> {
  let shut = false;
  void closed.then(() => (shut = true));
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    // Read once more after a close, so a sign-in finished just before it counts.
    const cookies = await getPluginCookie();
    if (cookies && cookie(cookies, "li_at")) return cookies;
    if (shut || cookies === null) return null;
  }
}

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  const task = await startTask("Sign in to LinkedIn", { trigger: context.trigger ?? "settings_manual", hasProgress: false, cancellable: false });
  // Awaiting holds off the host's inactivity watchdog for as long as the person takes.
  await task.awaiting("Sign in to LinkedIn", "", "cancel");
  try {
    let cookies = await getPluginCookie();
    if (cookies === null) throw new Error("LinkedIn's cookies can be read only in the moss app");
    if (!cookie(cookies, "li_at")) {
      cookies = await signedIn((await openBrowser(SIGN_IN)).closed);
      if (!cookies) {
        await task.succeeded("Sign-in dismissed");
        return { success: true, message: "Sign-in dismissed" };
      }
      await closeBrowser().catch(() => {});
    }
    // li_at names no member, so without this read there is nothing to show or keep copies with.
    const { id, handle } = await me(cookies);
    await bind({ boundUserName: handle, boundUserId: id });
    await task.succeeded(`Signed in to LinkedIn as @${handle}`);
    return { success: true, message: `Signed in to LinkedIn as @${handle}` };
  } catch (e) {
    const message = `Sign-in to LinkedIn failed: ${e instanceof Error ? e.message : e}`;
    await task.failed(message, true);
    return { success: false, message };
  }
}

/**
 * The account moss keeps each copy with, from the panel's LinkedIn session
 * and the member recorded at sign-in. It is asked often, so it sends nothing
 * to LinkedIn.
 */
export async function copy_account(query: { channel: string; config: Record<string, unknown> }): Promise<CopyResult> {
  let cookies: Cookie[] | null = null;
  let unread = "LinkedIn's session can be read only in the moss app";
  try {
    cookies = await getPluginCookie();
  } catch (e) {
    unread = `LinkedIn's session could not be read: ${e instanceof Error ? e.message : e}`;
  }
  if (cookies && cookie(cookies, "li_at")) {
    const { boundUserId: id, boundUserName: name } = query.config;
    // Signed in, but no sign-in here has recorded which member: the copies are not tied to one.
    if (typeof id !== "string" || !id) return { success: true, copy: {} };
    return { success: true, copy: { account: id, ...(typeof name === "string" && name ? { name: `@${name}` } : {}) } };
  }
  // moss holds every copy of a channel signed out or unknown, and an access token posts without the panel's session, headless too.
  if (await getSecret("access_token").catch(() => null)) return { success: true, copy: {} };
  return cookies ? { success: true, copy: { signed_out: true } } : { success: false, message: unread };
}

// No find_copy: see `stated` above.
const LinkedinPlugin = { publish_copy, update_copy, delete_copy, copy_account, login };
(globalThis as unknown as { LinkedinPlugin: typeof LinkedinPlugin }).LinkedinPlugin = LinkedinPlugin;
export default LinkedinPlugin;
