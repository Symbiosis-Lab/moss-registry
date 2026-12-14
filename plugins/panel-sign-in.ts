/**
 * Sign-in to a network on its own sign-in page in moss's panel, for a channel
 * declaring `contributes.channel.login`. A session already in the panel's
 * cookies is only recorded; otherwise the page opens and the cookies are read
 * until the network's session appears or the person closes the panel. The
 * account is read once per new session (a network with `sessionBeforeSignIn`
 * every 10 s) and merged into config.json, where moss's settings row shows
 * `boundUserName`, stored only once the network has said it. `copy_account`
 * answers from that record and the cookies alone, except to read a name the
 * sign-in could not (see `panelAccount`).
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
  /** The network sets its session cookie before anyone signs in, and signing in need not change it, so a refused one is read again every 10 s. Otherwise it is read once, and the next read waits for a new one. */
  sessionBeforeSignIn?: boolean;
  /** The read of the account: config.json's fields, `boundUserId` among them and `boundUserName` when the network said it; `config` is config.json as it is; `kept` says the session was there before the panel opened. Throws SessionEnded when the network refuses the session. */
  account(session: S, config: Record<string, unknown>, kept: boolean): Promise<Record<string, string | undefined>>;
  /** The account's name alone, or null when the network will not say it: `copy_account` reads it later for a sign-in that recorded none. */
  readName?(session: S): Promise<string | null>;
}

/** Thrown by `account` for a session the network refuses: not signed in, or no longer. */
export class SessionEnded extends Error {}

/** Thrown by `account` when the account cannot be used: its message is the whole answer. */
export class SignInRefused extends Error {}

const POLL_MS = 2000;
/** How often a `sessionBeforeSignIn` network's refused cookie is tried again. */
const RETRY_MS = 10000;

/** config.json, or nothing before the first sign-in. One that cannot be read fails the sign-in, so its keys are never written over. */
async function savedConfig(api: ConfigFiles): Promise<Record<string, unknown>> {
  if (!(await api.pluginFileExists("config.json"))) return {};
  const config = JSON.parse(await api.readPluginFile("config.json"));
  if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("config.json holds no settings");
  return config;
}

type ConfigFiles = Pick<SignInApi, "pluginFileExists" | "readPluginFile" | "writePluginFile">;

/** Merged into config.json as it is now, keeping every other key; a key set to undefined is removed. */
async function bind(api: ConfigFiles, fields: Record<string, string | undefined>): Promise<void> {
  await api.writePluginFile("config.json", JSON.stringify({ ...(await savedConfig(api)), ...fields }, null, 2));
}

/** The recorded name, or undefined when none was read. A name equal to the id only appears in rows stored by earlier versions, which wrote the id for "unread". */
const nameIn = (config: Record<string, unknown>): string | undefined => {
  const name = config.boundUserName;
  return typeof name === "string" && name && name !== config.boundUserId ? name : undefined;
};

/**
 * `logout` for a channel whose sign-in fills settings of its own (`learned`):
 * forget them, so the next account's sign-in fills them again rather than
 * posting to the last one's. moss clears the session, the secrets and the binding.
 */
export async function panelSignOut(api: ConfigFiles, learned: readonly string[]): Promise<{ success: boolean; message?: string }> {
  try {
    const config = await savedConfig(api);
    if (!learned.some((key) => key in config)) return { success: true };
    for (const key of learned) delete config[key];
    await api.writePluginFile("config.json", JSON.stringify(config, null, 2));
    return { success: true };
  } catch (e) {
    return { success: false, message: `config.json could not be cleared: ${e instanceof Error ? e.message : e}` };
  }
}

/** The account as the person knows it: `@` and its handle, or the name alone where the sign-in recorded no handle (`boundUserHandle: ""`). */
const named = (fields: Record<string, unknown>): string => {
  const name = nameIn(fields);
  if (name) return fields.boundUserHandle === "" ? name : `@${name}`;
  return typeof fields.boundUserHandle === "string" && fields.boundUserHandle ? `@${fields.boundUserHandle}` : String(fields.boundUserId ?? "");
};

/**
 * `ended`: the network's own page showed no sign-in, so the session in the jar
 * is dead whatever a read of it says: the panel opens and waits for a new one.
 */
export async function panelSignIn<S extends { key: string }>(api: SignInApi, site: SignInSite<S>, trigger: Trigger = "settings_manual", ended = false): Promise<{ success: boolean; message?: string }> {
  const task = await api.startTask(`Sign in to ${site.name}`, { trigger, hasProgress: false, cancellable: false });
  // Awaiting holds off the host's inactivity watchdog for as long as the person takes. moss shows
  // no cancel for it and tells the plugin of none, so closing the panel is the only way out.
  await task.awaiting(`Sign in to ${site.name}`, "");
  const done = async (fields: Record<string, string | undefined>) => {
    // A new sign-in whose name went unread must not keep the last account's.
    await bind(api, { boundUserName: undefined, nameTriedAt: undefined, sessionUserId: undefined, sessionUserName: undefined, ...fields });
    const who = named(fields);
    const message = who ? `Signed in to ${site.name} as ${who}` : `Signed in to ${site.name}`;
    await task.succeeded(message);
    return { success: true, message };
  };
  try {
    // Read first, so a config.json that cannot be kept fails before anything is asked of the network.
    const config = await savedConfig(api);
    const cookies = await api.getPluginCookie();
    if (cookies === null) throw new Error(`${site.name}'s cookies can be read only in the moss app`);
    const ready = (x: S | null): x is S => !!x && (site.ready?.(x) ?? true);
    // A refused session means not signed in yet: the panel stays open for the next one.
    const kept = site.session(cookies);
    let refused: { key: string; at: number } | undefined = ended && kept ? { key: kept.key, at: Date.now() } : undefined;
    const read = async (s: S) => {
      try {
        return await site.account(s, config, s.key === kept?.key);
      } catch (e) {
        if (!(e instanceof SessionEnded)) throw e;
        refused = { key: s.key, at: Date.now() };
        return null;
      }
    };
    const due = (s: S) => s.key !== refused?.key || (!!site.sessionBeforeSignIn && Date.now() - refused.at >= RETRY_MS);
    if (!ended && ready(kept)) {
      const fields = await read(kept);
      if (fields) return await done(fields);
    }
    const { closed } = await api.openBrowser(site.url);
    let shut = false;
    void closed.then(() => (shut = true));
    try {
      for (;;) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        const jar = await api.getPluginCookie();
        // Read once more after a close, so a sign-in finished just before it counts.
        const last = shut || jar === null;
        const s = jar && site.session(jar);
        if (ready(s) && (last || due(s))) {
          const fields = await read(s);
          if (fields) return await done(fields);
        }
        if (last) {
          await task.succeeded("Sign-in dismissed");
          return { success: true, message: "Sign-in dismissed" };
        }
      }
    } finally {
      await api.closeBrowser().catch(() => {});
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
  api: Pick<SignInApi, "getPluginCookie"> & ConfigFiles,
  site: Pick<SignInSite<S>, "name" | "session" | "readName">,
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
  const recorded = config.boundUserId;
  const id = s.id || (typeof recorded === "string" ? recorded : "");
  if (!id) return { success: true, copy: {} };
  const later = async (other?: string) => (site.readName ? readLater(api, site.name, () => site.readName!(s), other) : undefined);
  // The recorded name is another account's when the session names one the sign-in did not record.
  if (id !== recorded) {
    const kept = config.sessionUserId === id && typeof config.sessionUserName === "string" ? config.sessionUserName : undefined;
    const name = kept ?? (await later(id));
    return { success: true, copy: { account: id, ...(name && { name: `@${name}` }) } };
  }
  const name = nameIn(config) ?? (await later());
  return { success: true, copy: { account: id, name: named({ ...config, boundUserName: name }) } };
}

/** How long a name the network would not say waits before `copy_account` asks again. */
export const NAME_RETRY_MS = 10 * 60 * 1000;
const nameReads = new Map<string, Promise<string | undefined>>();

/**
 * The name a sign-in could not read, asked once more and kept. One read at a
 * time per channel, and none within NAME_RETRY_MS of the last: the stamp is
 * written before the network is asked. The name of an account `other` than the
 * recorded one is kept apart: the copies stay tied to the recorded one.
 */
function readLater(api: ConfigFiles, channel: string, read: () => Promise<string | null>, other?: string): Promise<string | undefined> {
  const asking = `${channel} ${other ?? ""}`;
  const running = nameReads.get(asking);
  if (running) return running;
  const reading = (async () => {
    try {
      const config = await savedConfig(api);
      const tried = typeof config.nameTriedAt === "string" ? Date.parse(config.nameTriedAt) : NaN;
      if (Date.now() - tried < NAME_RETRY_MS && config.sessionUserId === other) return undefined;
      // Clears a name equal to the id that an earlier version stored.
      await bind(api, { nameTriedAt: new Date().toISOString(), sessionUserId: other, sessionUserName: undefined, ...(nameIn(config) ? {} : { boundUserName: undefined }) });
      const name = await read().catch(() => null);
      if (name) await bind(api, { [other ? "sessionUserName" : "boundUserName"]: name, nameTriedAt: undefined });
      return name ?? undefined;
    } catch {
      return undefined;
    } finally {
      nameReads.delete(asking);
    }
  })();
  nameReads.set(asking, reading);
  return reading;
}
