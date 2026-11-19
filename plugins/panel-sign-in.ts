/**
 * Sign-in to a network on its own sign-in page in moss's panel, for a channel
 * declaring `contributes.channel.login`. A session already in the panel's
 * cookies is only recorded; otherwise the page opens and the cookies are read
 * until the network's session appears or the person closes the panel. The
 * account is then read once and merged into config.json, where moss's
 * settings row shows `boundUserName`. `copy_account` answers from that record
 * and the cookies alone, with no request to the network.
 *
 * Shared by the channel plugins in this repository, so it takes moss-api's
 * calls as an argument, as article-handoff.ts does.
 */

export interface Cookie {
  name: string;
  value: string;
}

/** moss-api's TriggerContext: who started the sign-in. */
export type Trigger = "onboarding_flow" | "settings_manual" | "background" | "manual_one";

export interface SignInApi {
  startTask(
    label: string,
    options: { trigger: Trigger; hasProgress: false; cancellable: false },
  ): Promise<{ awaiting(directive: string, venue: string): Promise<void>; succeeded(message?: string): Promise<void>; failed(message: string, retryable: boolean): Promise<void> }>;
  getPluginCookie(): Promise<Cookie[] | null>;
  openBrowser(url: string): Promise<{ closed: Promise<unknown> }>;
  closeBrowser(): Promise<void>;
  pluginFileExists(path: string): Promise<boolean>;
  readPluginFile(path: string): Promise<string>;
  writePluginFile(path: string, content: string): Promise<void>;
}

export interface SignInSite<S extends { key: string }> {
  /** The network's name, as the task and messages say it. */
  name: string;
  /** The network's own sign-in page. */
  url: string;
  /** The session in the cookies, if any; `key` tells one sign-in from the next, `id` names the account where the cookies say it. */
  session(cookies: Cookie[]): S | null;
  /** Whether the session is complete enough to record. Default: always. */
  ready?(session: S): boolean;
  /** The one read of the account: config.json's fields, `boundUserName` among them. `kept` is a session found already signed in; `config` is config.json as it is. */
  account(session: S, kept: boolean, config: Record<string, unknown>): Promise<{ boundUserName: string } & Record<string, string>>;
}

/** Thrown by `account` for a kept session the network has ended: the sign-in page opens for a new one. */
export class SessionEnded extends Error {}

/** Thrown by `account` when the account cannot be used: its message is the whole answer. */
export class SignInRefused extends Error {}

const POLL_MS = 2000;
/** How often one cookie the network refused is tried again: signing in need not change it. */
const RETRY_MS = 10000;

/** config.json, or nothing before the first sign-in. One that cannot be read fails the sign-in, so its keys are never written over. */
async function savedConfig(api: SignInApi): Promise<Record<string, unknown>> {
  if (!(await api.pluginFileExists("config.json"))) return {};
  const config = JSON.parse(await api.readPluginFile("config.json"));
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("config.json holds no settings");
  return config;
}

/** Merged into config.json as it is now, keeping every other key. */
async function bind(api: SignInApi, fields: Record<string, string>): Promise<void> {
  await api.writePluginFile("config.json", JSON.stringify({ ...(await savedConfig(api)), ...fields }, null, 2));
}

/** The account as the person knows it: `@` and its handle, or the name alone where the sign-in recorded no handle (`boundUserHandle: ""`). */
const named = (fields: Record<string, unknown>) => (fields.boundUserHandle === "" ? `${fields.boundUserName}` : `@${fields.boundUserName}`);

/** Polls until a ready session appears, or the panel closes without one. */
async function signedIn<S extends { key: string }>(api: SignInApi, site: SignInSite<S>, closed: Promise<unknown>): Promise<S | null> {
  let shut = false;
  void closed.then(() => (shut = true));
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    // Read once more after a close, so a sign-in finished just before it counts.
    const cookies = await api.getPluginCookie();
    const s = cookies && site.session(cookies);
    if (s && (site.ready?.(s) ?? true)) return s;
    if (shut || cookies === null) return null;
  }
}

export async function panelSignIn<S extends { key: string }>(api: SignInApi, site: SignInSite<S>, trigger: Trigger = "settings_manual"): Promise<{ success: boolean; message?: string }> {
  const task = await api.startTask(`Sign in to ${site.name}`, { trigger, hasProgress: false, cancellable: false });
  // Awaiting holds off the host's inactivity watchdog for as long as the person takes. moss shows
  // no cancel for it and tells the plugin of none, so closing the panel is the only way out.
  await task.awaiting(`Sign in to ${site.name}`, "");
  const done = async (fields: { boundUserName: string } & Record<string, string>) => {
    await bind(api, fields);
    const message = `Signed in to ${site.name} as ${named(fields)}`;
    await task.succeeded(message);
    return { success: true, message };
  };
  try {
    // Read first, so a config.json that cannot be kept fails before anything is asked of the network.
    const config = await savedConfig(api);
    const cookies = await api.getPluginCookie();
    if (cookies === null) throw new Error(`${site.name}'s cookies can be read only in the moss app`);
    const kept = site.session(cookies);
    if (kept && (site.ready?.(kept) ?? true)) {
      try {
        return await done(await site.account(kept, true, config));
      } catch (e) {
        if (!(e instanceof SessionEnded)) throw e;
      }
    }
    const { closed } = await api.openBrowser(site.url);
    let shut = false;
    void closed.then(() => (shut = true));
    let refused = kept?.key;
    let refusedAt = Date.now();
    for (;;) {
      const s = await signedIn(api, site, closed);
      if (s && s.key === refused && !shut && Date.now() - refusedAt < RETRY_MS) continue;
      let fields: ({ boundUserName: string } & Record<string, string>) | null = null;
      try {
        if (s) fields = await site.account(s, false, config);
      } catch (e) {
        // A network may set its session cookie before anyone signs in: the panel stays open.
        if (!(e instanceof SessionEnded)) {
          await api.closeBrowser().catch(() => {});
          throw e;
        }
        refused = s!.key;
        refusedAt = Date.now();
        if (!shut) continue;
      }
      if (!fields) {
        await task.succeeded("Sign-in dismissed");
        return { success: true, message: "Sign-in dismissed" };
      }
      await api.closeBrowser().catch(() => {});
      return await done(fields);
    }
  } catch (e) {
    const message = e instanceof SignInRefused ? e.message : `Sign-in to ${site.name} failed: ${e instanceof Error ? e.message : e}`;
    await task.failed(message, true);
    return { success: false, message };
  }
}

/** `copy_account`'s answer: the account copies are tied to, none, or signed out. */
export interface AccountAnswer {
  success: boolean;
  message?: string;
  copy?: {
    /** The account's id, the same while it is that account. */
    account?: string;
    /** The account as the person knows it. */
    name?: string;
    /** The panel's session was read and holds no sign-in. */
    signed_out?: boolean;
  };
}

/**
 * The account each copy is tied to: the one the session names (`id`), else
 * the one the last sign-in recorded. It is asked often, so it sends nothing
 * to the network. `postsWithoutPanel` says copies are sent some other way, so
 * a missing session leaves them untied rather than signed out.
 */
export async function panelAccount<S extends { key: string; id?: string }>(
  api: Pick<SignInApi, "getPluginCookie">,
  site: Pick<SignInSite<S>, "name" | "session">,
  config: Record<string, unknown>,
  postsWithoutPanel?: () => Promise<boolean>,
): Promise<AccountAnswer> {
  let cookies: Cookie[] | null;
  try {
    cookies = await api.getPluginCookie();
  } catch (e) {
    return { success: false, message: `${site.name}'s session could not be read: ${e instanceof Error ? e.message : e}` };
  }
  const s = cookies && site.session(cookies);
  if (!s) {
    if (await postsWithoutPanel?.()) return { success: true, copy: {} };
    return cookies ? { success: true, copy: { signed_out: true } } : { success: false, message: `${site.name}'s session can be read only in the moss app` };
  }
  const { boundUserId: recorded, boundUserName: name } = config;
  const id = s.id || (typeof recorded === "string" ? recorded : "");
  if (!id) return { success: true, copy: {} };
  // The recorded name is another account's when the session names one the sign-in did not record.
  return { success: true, copy: { account: id, ...(id === recorded && typeof name === "string" && name ? { name: named(config) } : {}) } };
}
