/**
 * Substack channel. Substack has no API for posting, so an article goes
 * through its own editor: moss shapes the article, the panel shows it with a
 * button that copies it and opens the editor, and the author pastes and
 * publishes. The copy is found afterwards in the publication's feed, by its
 * link back to the original. The author signs in once, on Substack's own
 * sign-in page in the same panel.
 */

import { closeBrowser, getPluginCookie, httpGet, onEvent, openBrowser, openBrowserWithHtml, pluginFileExists, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { handoffResult, writeArticle, type Article } from "../../article-handoff";
import { panelSignIn, SessionEnded, SignInRefused, type Cookie } from "../../panel-sign-in";

export interface CopyJob {
  op: "publish" | "update" | "delete" | "find";
  channel: string;
  post: { url: string; title: string };
  form?: "long";
  article?: Article | null;
  config: Record<string, unknown>;
}

export interface CopyResult {
  success: boolean;
  message?: string;
  copy?: {
    id?: string;
    url?: string;
    refused?: { cause: "auth" | "content" | "rate" | "network" | "unknown"; message?: string };
    handoff?: { text: string; open_url?: string };
    /** `copy_account`: the signed-in account's id. */
    account?: string;
    /** `copy_account`: the account as the person knows it. */
    name?: string;
    /** `copy_account`: Substack's session was read and holds no sign-in. */
    signed_out?: boolean;
  } | null;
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

export async function publish_copy(job: CopyJob): Promise<CopyResult> {
  const url = editor(job);
  return typeof url === "string" ? writeArticle({ openBrowser, openBrowserWithHtml, onEvent, startTask }, job.article, { name: "Substack", url }) : url;
}

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

/**
 * The published post whose body links back to the page. A feed that does not
 * list it says only that it is not among the latest posts, so the copy keeps
 * waiting; a feed that cannot be read says nothing, and that is thrown.
 */
export async function find_copy(job: CopyJob): Promise<CopyResult> {
  const url = editor(job);
  if (typeof url !== "string") return url;
  const home = feedHome(job.config, url);
  const r = await fetch(`${home}/feed`);
  if (!r.ok) throw new Error(`${home}/feed answered ${r.status}`);
  const feed = await r.text();
  if (!/<rss[\s>]/.test(feed)) throw new Error(`${home}/feed is not a feed`);
  const page = job.post.url.replace(/\/+$/, "");
  // Newest first in a feed: the copy is the oldest post that links back, and a later one only mentions it.
  let found: CopyResult = handoffResult(url);
  for (const [, item] of feed.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const body = decode(item.replace(/<!\[CDATA\[|\]\]>/g, ""));
    const linked = [...body.matchAll(/href="([^"]+)"/g)].some(([, href]) => href.replace(/\/+$/, "") === page);
    const link = /<link>([^<]+)<\/link>/.exec(item)?.[1].trim();
    if (linked && link) found = { success: true, copy: { id: link, url: link } };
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

/** Where the publication's feed is read: moss lets the plugin fetch only substack.com and its subdomains. */
function feedHome(config: Record<string, unknown>, editor: string): string {
  const address = config.substack_address;
  return typeof address === "string" && /^https:\/\/[a-z0-9-]+\.substack\.com$/i.test(address) ? address : new URL(editor).origin;
}

/**
 * The account's id and handle, and its publication's address, from one read
 * of Substack's profile with the panel's session. An address already set is
 * kept; the substack.com address is recorded only for that same publication.
 */
async function profile(sid: string, kept: boolean, config: Record<string, unknown>): Promise<{ boundUserName: string } & Record<string, string>> {
  const r = await httpGet(PROFILE, { headers: { cookie: `substack.sid=${sid}`, accept: "application/json" } });
  if (kept && (r.status === 401 || r.status === 403)) throw new SessionEnded(`Substack answered ${r.status}`);
  if (!r.ok) throw new Error(`Substack answered ${r.status}`);
  const p = JSON.parse(r.text());
  if (p?.id == null) throw new Error("Substack's profile names no account");
  const id = String(p.id);
  const fields: { boundUserName: string } & Record<string, string> = { boundUserName: typeof p.handle === "string" && p.handle ? p.handle : id, boundUserId: id };
  const pub = primary(p);
  const learned = pub && (custom(pub) ?? onSubstack(pub));
  const set = typeof config.publication === "string" && config.publication.trim() ? config.publication.trim().replace(/\/+$/, "") : null;
  if (!set && !learned) throw new SignInRefused("This Substack account has no publication yet.");
  if (!set) fields.publication = learned!;
  const address = pub && onSubstack(pub);
  if (address && [learned, address].includes(set ?? learned)) fields.substack_address = address;
  return fields;
}

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  const api = { startTask, getPluginCookie, openBrowser, closeBrowser, pluginFileExists, readPluginFile, writePluginFile };
  const session = (cookies: Cookie[]) => {
    const key = sessionOf(cookies);
    return key ? { key } : null;
  };
  // The session cookie names no account, so without this read there is nothing to show or keep copies with.
  return panelSignIn(api, { name: "Substack", url: SIGN_IN, session, account: (s, kept, config) => profile(s.key, kept, config) }, context.trigger);
}

/**
 * The account moss keeps each copy with, from the panel's Substack session
 * and the account recorded at sign-in. It is asked often, so it sends nothing
 * to Substack.
 */
export async function copy_account(query: { channel: string; config: Record<string, unknown> }): Promise<CopyResult> {
  let cookies;
  try {
    cookies = await getPluginCookie();
  } catch (e) {
    return { success: false, message: `Substack's session could not be read: ${e instanceof Error ? e.message : e}` };
  }
  if (cookies === null) return { success: false, message: "Substack's session can be read only in the moss app" };
  if (!sessionOf(cookies)) return { success: true, copy: { signed_out: true } };
  const { boundUserId: id, boundUserName: name } = query.config;
  // Signed in, but no sign-in here has recorded which account: the copies are not tied to one.
  if (typeof id !== "string" || !id) return { success: true, copy: {} };
  return { success: true, copy: { account: id, ...(typeof name === "string" && name ? { name: `@${name}` } : {}) } };
}

const SubstackPlugin = { publish_copy, find_copy, copy_account, login };
(globalThis as unknown as { SubstackPlugin: typeof SubstackPlugin }).SubstackPlugin = SubstackPlugin;
export default SubstackPlugin;
