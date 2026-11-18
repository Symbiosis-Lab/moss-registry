/**
 * Substack channel. Substack has no API for posting, so an article goes
 * through its own editor: moss shapes the article, the panel shows it with a
 * button that copies it and opens the editor, and the author pastes and
 * publishes. The copy is found afterwards in the publication's feed, by its
 * link back to the original. The author signs in once, on Substack's own
 * sign-in page in the same panel.
 */

import { closeBrowser, getPluginCookie, httpGet, onEvent, openBrowser, openBrowserWithHtml, readPluginFile, startTask, writePluginFile, type TriggerContext } from "@symbiosis-lab/moss-api";
import { handoffResult, writeArticle, type Article } from "../../article-handoff";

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
    return unset("set your Substack's address first");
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
  const home = new URL(url).origin;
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
const POLL_MS = 2000;

type Cookie = { name: string; value: string };
const sessionOf = (cookies: Cookie[]) => cookies.find((c) => c.name === "substack.sid")?.value || null;

/** The account's id and handle, from one read of Substack's profile with the panel's session. */
async function profile(sid: string): Promise<{ id: string; handle: string }> {
  const r = await httpGet(PROFILE, { headers: { cookie: `substack.sid=${sid}`, accept: "application/json" } });
  if (!r.ok) throw new Error(`Substack answered ${r.status}`);
  const p = JSON.parse(r.text());
  if (p?.id == null) throw new Error("Substack's profile names no account");
  const id = String(p.id);
  return { id, handle: typeof p.handle === "string" && p.handle ? p.handle : id };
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

/** Polls until a session appears, or the panel closes without one. */
async function signedIn(closed: Promise<unknown>): Promise<string | null> {
  let shut = false;
  void closed.then(() => (shut = true));
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    // Read once more after a close, so a sign-in finished just before it counts.
    const cookies = await getPluginCookie();
    const sid = cookies && sessionOf(cookies);
    if (sid) return sid;
    if (shut || cookies === null) return null;
  }
}

export async function login(context: { trigger?: TriggerContext } = {}): Promise<{ success: boolean; message?: string }> {
  const task = await startTask("Sign in to Substack", { trigger: context.trigger ?? "settings_manual", hasProgress: false, cancellable: false });
  // Awaiting holds off the host's inactivity watchdog for as long as the person takes.
  await task.awaiting("Sign in to Substack", "", "cancel");
  try {
    const cookies = await getPluginCookie();
    if (cookies === null) throw new Error("Substack's cookies can be read only in the moss app");
    let sid = sessionOf(cookies);
    if (!sid) {
      sid = await signedIn((await openBrowser(SIGN_IN)).closed);
      if (!sid) {
        await task.succeeded("Sign-in dismissed");
        return { success: true, message: "Sign-in dismissed" };
      }
      await closeBrowser().catch(() => {});
    }
    // The session cookie names no account, so without this read there is nothing to show or keep copies with.
    const { id, handle } = await profile(sid);
    await bind({ boundUserName: handle, boundUserId: id });
    await task.succeeded(`Signed in to Substack as @${handle}`);
    return { success: true, message: `Signed in to Substack as @${handle}` };
  } catch (e) {
    const message = `Sign-in to Substack failed: ${e instanceof Error ? e.message : e}`;
    await task.failed(message, true);
    return { success: false, message };
  }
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
