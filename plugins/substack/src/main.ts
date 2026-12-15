/**
 * Substack channel. Substack has no API for posting, so an article goes
 * through its own editor: moss makes a draft with the article's title, fills
 * its body in the panel, and the author checks and publishes. The copy is found afterwards among the publication's latest
 * posts, by its link back to the original. The author signs in once, on
 * Substack's own sign-in page in the same panel.
 */

import { closeBrowser, fetchUrl, fillEditor, getPluginCookie, httpGet, httpPost, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, showToast, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { base64, coverTaken, draftNotes, foundStanding, handoffResult, listedByAddress, noteDraft, readPicture, updateArticle, writeArticle, type Article, type Draft, type HandoffResult, type Standing } from "../../article-handoff";
import { panelAccount, panelSignIn, panelSignOut, SessionEnded, SignInRefused, type AccountAnswer, type Cookie } from "../../panel-sign-in";

export interface CopyJob {
  op: "publish" | "update" | "delete" | "find";
  channel: string;
  post: { url: string; title: string };
  form?: "long";
  article?: Article | null;
  /** The draft an earlier send left. */
  previous?: { id: string; url: string } | null;
  config: Record<string, unknown>;
}

export interface CopyResult {
  success: boolean;
  message?: string;
  copy?: (Omit<HandoffResult["copy"], "refused"> & { refused?: { cause: "auth" | "content" | "rate" | "network" | "locked" | "unknown"; message?: string } }) | null;
}

const unset = (message: string): CopyResult => ({ success: false, message, copy: { refused: { cause: "auth", message } } });

/** The publication's editor, or why there is none to open. */
function editor(job: CopyJob): string | CopyResult {
  const address = String(job.config.publication ?? "").trim();
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return unset("sign in to Substack first");
  }
  return url.protocol === "https:" ? `${url.origin}/publish/post` : unset(`your Substack's address must start with https://, not ${address}`);
}

/** Substack's editor: its body takes pasted pictures and copies them to Substack's own storage. */
const FILL = { editor: { title: "[data-testid=post-title]", body: "[data-testid=editor]" }, rules: { tables: "rows" as const }, pictures: "inline" as const, draftCover: { takes: ["image/jpeg", "image/png", "image/webp", "image/gif"] } };

function articleEditor(config: Record<string, unknown>, url: string) {
  const at = [...new Set([new URL(url).origin, substackHome(config, url)])].map((origin) => `${origin}/publish/`);
  return { name: "Substack", url, fill: { ...FILL, editor: { ...FILL.editor, at } } };
}

/** A draft's subtitle and cover as Substack has them: null or empty where there is none. */
interface Dress {
  draft_subtitle?: string | null;
  cover_image?: string | null;
}

const files = { pluginFileExists, readPluginFile, writePluginFile };

/** Whether a draft's field is moss's to write: still as moss left it, or not known to be moss's and empty. */
function ours(key: keyof Dress, now: HeldDraft, was: Dress): boolean {
  if (now[key] === undefined) return false;
  if (was[key]) return now[key] === was[key];
  if (!now[key]) return true;
  // Substack takes a picture of the text as the cover where none is chosen.
  const file = now[key].split(/\/|%2F/i).pop();
  return key === "cover_image" && !!file && String(now.draft_body).includes(file);
}

async function uploaded(home: string, headers: Record<string, string>, cover: string): Promise<string> {
  const picture = await readPicture({ fetchUrl }, cover);
  if (!picture.bytes) throw new Error("the picture could not be read");
  const r = await httpPost(`${home}/api/v1/image`, { image: `data:${picture.type};base64,${base64(picture.bytes)}` }, { headers });
  const url = r.ok && JSON.parse(r.text()).url;
  if (typeof url !== "string") throw new Error(`Substack answered ${r.status}`);
  return url;
}

/**
 * Makes the draft's subtitle and cover the page's, but for one the person has
 * changed or emptied on Substack. Answers false only for a cover Substack did
 * not take: the text is filled either way.
 */
async function dress(article: Article, home: string, sid: string, now: HeldDraft & { id: string }): Promise<boolean> {
  const headers = { cookie: `substack.sid=${sid}`, "content-type": "application/json", accept: "application/json" };
  const was = (await draftNotes<Dress>(files))[now.id] ?? {};
  const set: Dress = {};
  let coverPlaced = true;
  const mine = (key: keyof Dress) => {
    const own = ours(key, now, was);
    if (now[key] === undefined) console.log(`Substack's answer has no ${key}, so it is left alone`);
    else if (!own) console.log(`the draft's ${key} was changed on Substack and stays`);
    return own;
  };
  // A page that has lost its description or cover takes away only what moss wrote.
  const subtitle = article.description?.trim() ?? "";
  if ((subtitle || was.draft_subtitle) && (subtitle === now.draft_subtitle || mine("draft_subtitle"))) set.draft_subtitle = subtitle;
  const cover = coverTaken(article, FILL.draftCover.takes);
  if (cover ? mine("cover_image") : !article.cover && was.cover_image && mine("cover_image")) {
    try {
      set.cover_image = cover && (await uploaded(home, headers, cover));
    } catch (e) {
      coverPlaced = false;
      console.warn(`cover not placed: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (!Object.keys(set).length) return coverPlaced;
  try {
    const r = await fetch(`${home}/api/v1/drafts/${encodeURIComponent(now.id)}`, { method: "PUT", headers, body: JSON.stringify(set) });
    if (!r.ok) throw new Error(`Substack answered ${r.status}`);
    const answer = (await r.json()) as Dress;
    const kept = Object.fromEntries(Object.entries(set).map(([key, sent]) => [key, answer[key as keyof Dress] === undefined ? sent : answer[key as keyof Dress]]));
    await noteDraft(files, now.id, kept);
    const refused = Object.keys(set).filter((key) => set[key as keyof Dress] && !kept[key]);
    console.log(`the draft took ${Object.keys(set).length - refused.length} of ${Object.keys(set).join(" and ")}`);
    if (refused.length) console.warn(`Substack left out the draft's ${refused.join(" and ")}`);
    return coverPlaced && !refused.includes("cover_image");
  } catch (e) {
    console.warn(`subtitle and cover not written: ${e instanceof Error ? e.message : e}`);
    return coverPlaced && !set.cover_image;
  }
}

/**
 * A draft holding the title, the subtitle and the cover, made with the panel's
 * session; null when signed out. Substack refuses a draft without its byline.
 * The last two go in by a call of their own, so neither can cost the draft.
 */
export async function makeDraft(job: CopyJob, url: string): Promise<Draft | null> {
  const cookies = await getPluginCookie();
  const sid = cookies && sessionOf(cookies);
  if (!sid) return null;
  const home = substackHome(job.config, url);
  const cookie = `substack.sid=${sid}`;
  let user = job.config.boundUserId;
  if (typeof user !== "string" || !user) {
    const p = await httpGet(PROFILE, { headers: { cookie, accept: "application/json" } });
    if (p.status === 401 || p.status === 403) return null;
    user = String(JSON.parse(p.text()).id);
  }
  const body = { draft_title: job.article!.title, draft_bylines: [{ id: Number(user), is_guest: false }], type: "newsletter", audience: "everyone" };
  const r = await httpPost(`${home}/api/v1/drafts`, body, { headers: { cookie, "content-type": "application/json", accept: "application/json" } });
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw new Error(`Substack answered ${r.status}`);
  const id = String(JSON.parse(r.text()).id);
  return { id, url: `${home}/publish/post/${id}`, coverPlaced: await dress(job.article!, home, sid, { id, draft_subtitle: null, cover_image: null }) };
}

async function signIn(): Promise<boolean> {
  await login({ trigger: "manual_one" });
  const cookies = await getPluginCookie();
  return !!(cookies && sessionOf(cookies));
}

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  const url = editor(job);
  if (typeof url !== "string") return url;
  return writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl, showToast }, job.article, articleEditor(job.config, url), { previous: job.previous, draft: () => makeDraft(job, url), signIn });
}

/**
 * Fill the draft an earlier send left again. A post known by its address is
 * published, and moss does not edit it; one Substack does not call a draft is
 * opened with nothing put into it. No `gone`: Substack's answer for a deleted
 * draft is not known, so a draft that cannot be filled is a failure.
 */
export async function update_copy(job: CopyJob): Promise<CopyResult> {
  const url = editor(job);
  if (typeof url !== "string") return url;
  if (job.previous && listedByAddress(job.previous)) return { success: false, copy: { refused: { cause: "locked" } } };
  return updateArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask, fillEditor, fetchUrl, showToast }, job.article, articleEditor(job.config, url), job.previous, undefined, async (p) => {
    const held = await heldDraft(job, url, p.id);
    if ((await standing(job, url, p.id, held)) !== "draft") return null;
    const sid = sessionOf((await getPluginCookie()) ?? [])!;
    return { ...p, coverPlaced: await dress(job.article!, substackHome(job.config, url), sid, { ...(held as HeldDraft), id: p.id }) };
  });
}

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

/**
 * The post under a draft's id, which a published post keeps: its address, or
 * "unpublished", or "none" when Substack has no post under it. Any other answer
 * is thrown.
 */
async function publishedAt(job: CopyJob, url: string, id: string): Promise<{ url: string } | "unpublished" | "none"> {
  const at = `${substackHome(job.config, url)}/api/v1/posts/by-id/${encodeURIComponent(id)}`;
  const r = await fetch(at);
  if (r.status === 404) return "none";
  const post: { is_published?: unknown; canonical_url?: unknown } | undefined = r.ok ? (await r.json().catch(() => null))?.post : undefined;
  if (typeof post?.canonical_url !== "string") throw new Error(`${at} answered ${r.status} with no post`);
  return post.is_published === false ? "unpublished" : { url: post.canonical_url };
}

interface HeldDraft extends Dress {
  id?: unknown;
  draft_body?: unknown;
  is_published?: unknown;
  post_date?: unknown;
  email_sent_at?: unknown;
  postSchedules?: unknown;
}

/** The draft by the dashboard's own call, with the panel's session; else why there is none. */
async function heldDraft(job: CopyJob, url: string, id: string): Promise<HeldDraft | string> {
  const cookies = await getPluginCookie();
  const sid = cookies && sessionOf(cookies);
  const r = sid ? await httpGet(`${substackHome(job.config, url)}/api/v1/drafts/${encodeURIComponent(id)}`, { headers: { cookie: `substack.sid=${sid}`, accept: "application/json" } }) : null;
  if (!r) return "signed out";
  return r.ok ? JSON.parse(r.text()) : String(r.status);
}

/**
 * Where the post with this draft's id stands: by the dashboard's draft, and by
 * the public post for one that is out. A scheduled post is unpublished too, so
 * a draft needs its list of schedules, empty. A dashboard 404 with no post
 * under the id is a deleted draft. Anything else is thrown.
 */
async function standing(job: CopyJob, url: string, id: string, d: HeldDraft | string): Promise<Standing> {
  if (typeof d !== "string" && String(d.id) === id && d.is_published === false) {
    if (Array.isArray(d.postSchedules)) {
      if (d.postSchedules.length) return "scheduled";
      if (d.post_date == null && d.email_sent_at == null) return "draft";
    }
  } else {
    const live = await publishedAt(job, url, id);
    if (typeof live === "object") return live;
    if (live === "none" && d === "404") return "gone";
  }
  throw new Error(`Substack does not say where the draft stands (${typeof d === "string" ? d : "an answer moss does not know"})`);
}

/** How many of the latest posts are read: the copy is looked for soon after it is published. */
const LATEST = 20;

/**
 * Where the draft stands, by its id and nothing else: another post may link to
 * the page too. A copy with no draft is the post whose body links back. Posts
 * that do not include it say only that it is not among the latest, so the copy
 * keeps waiting; posts that cannot be read say nothing, and that is thrown.
 */
export async function find_copy(job: CopyJob): Promise<CopyResult> {
  const url = editor(job);
  if (typeof url !== "string") return url;
  if (job.previous && !listedByAddress(job.previous)) return foundStanding(job.previous, await standing(job, url, job.previous.id, await heldDraft(job, url, job.previous.id)));
  // The posts API answers on the substack.com address; its /feed redirects to a custom domain moss will not fetch.
  const latest = `${substackHome(job.config, url)}/api/v1/posts?limit=${LATEST}`;
  const r = await fetch(latest);
  if (!r.ok) throw new Error(`${latest} answered ${r.status}`);
  const posts: { canonical_url?: unknown; body_html?: unknown }[] | undefined = (await r.json().catch(() => null))?.posts;
  if (!Array.isArray(posts)) throw new Error(`${latest} lists no posts`);
  const page = job.post.url.replace(/\/+$/, "");
  // Newest first: the copy is the oldest post that links back, and a later one only mentions it.
  let found: CopyResult = handoffResult(url);
  for (const { canonical_url: link, body_html: body } of posts) {
    if (typeof link !== "string" || typeof body !== "string") continue;
    if ([...body.matchAll(/href="([^"]+)"/g)].some(([, href]) => decode(href).replace(/\/+$/, "") === page)) found = { success: true, copy: { id: link, url: link } };
  }
  return found;
}

const SIGN_IN = "https://substack.com/sign-in";
/** The signed-in reader's own profile, as python-substack's get_user_profile reads it. */
const PROFILE = "https://substack.com/api/v1/user/profile/self";
const sessionOf = (cookies: Cookie[]) => cookies.find((c) => c.name === "substack.sid")?.value || null;

interface Publication {
  subdomain?: string;
  custom_domain?: string | null;
}

/**
 * The account's primary publication, found as python-substack's
 * get_user_primary_publication finds it: `primaryPublication`, else the
 * `publicationUsers` entry marked `is_primary`, else the first.
 */
function primary(p: { primaryPublication?: Publication | null; publicationUsers?: { is_primary?: boolean; publication?: Publication }[] | null }): Publication | null {
  if (p.primaryPublication) return p.primaryPublication;
  const users = p.publicationUsers ?? [];
  return (users.find((u) => u.is_primary) ?? users[0])?.publication ?? null;
}

const custom = (pub: Publication) => (typeof pub.custom_domain === "string" && pub.custom_domain ? `https://${pub.custom_domain}` : null);
const onSubstack = (pub: Publication) => (typeof pub.subdomain === "string" && /^[a-z0-9-]+$/i.test(pub.subdomain) ? `https://${pub.subdomain}.substack.com` : null);

/** Where the publication's posts are read: moss lets the plugin fetch only substack.com and its subdomains. */
function substackHome(config: Record<string, unknown>, editor: string): string {
  const address = config.substack_address;
  return typeof address === "string" && /^https:\/\/[a-z0-9-]+\.substack\.com$/i.test(address) ? address : new URL(editor).origin;
}

/**
 * The account's id and handle, and its publication's address, from one read
 * of Substack's profile with the panel's session. An address already set is
 * kept; the substack.com address is recorded only for that same publication.
 */
async function profile(sid: string, config: Record<string, unknown>): Promise<Record<string, string>> {
  const r = await httpGet(PROFILE, { headers: { cookie: `substack.sid=${sid}`, accept: "application/json" } });
  if (r.status === 401 || r.status === 403) throw new SessionEnded(`Substack answered ${r.status}`);
  if (!r.ok) throw new Error(`Substack answered ${r.status}`);
  const p = JSON.parse(r.text());
  if (p?.id == null) throw new Error("Substack's profile names no account");
  const id = String(p.id);
  const fields: Record<string, string> = { ...(typeof p.handle === "string" && p.handle && { boundUserName: p.handle }), boundUserId: id };
  const pub = primary(p);
  const learned = pub && (custom(pub) ?? onSubstack(pub));
  const set = typeof config.publication === "string" && config.publication.trim() ? config.publication.trim().replace(/\/+$/, "") : null;
  if (!set && !learned) throw new SignInRefused("This Substack account has no publication yet.");
  if (!set) fields.publication = learned!;
  const address = pub && onSubstack(pub);
  if (address && [learned, address].includes(set ?? learned)) fields.substack_address = address;
  return fields;
}

const SITE = {
  name: "Substack",
  url: SIGN_IN,
  session: (cookies: Cookie[]) => {
    const key = sessionOf(cookies);
    return key ? { key } : null;
  },
  // Substack sets substack.sid before anyone signs in, and signing in keeps it.
  sessionBeforeSignIn: true,
};
const api = { startTask, getPluginCookie, openBrowser, closeBrowser, ...files };

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  // The session cookie names no account, so without this read there is nothing to show or tie copies to.
  return panelSignIn(api, { ...SITE, account: (s, config) => profile(s.key, config) }, context.trigger);
}

export const copy_account = (query: { channel: string; config: Record<string, unknown> }): Promise<AccountAnswer> => panelAccount(api, SITE, query.config);

/** The publication is the signed-in account's; the next account's sign-in finds its own. */
export const logout = () => panelSignOut(api, ["publication", "substack_address"]);

const SubstackPlugin = { publish_copy, update_copy, find_copy, copy_account, login, logout };
(globalThis as unknown as { SubstackPlugin: typeof SubstackPlugin }).SubstackPlugin = SubstackPlugin;
export default SubstackPlugin;
