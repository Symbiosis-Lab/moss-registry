/**
 * Matters.town plugin: posts copies of the site's posts to Matters through
 * moss's syndication contract (moments for short posts, published articles
 * for long posts), and brings back the comments left on those copies.
 * Requires authentication via webview (domain: matters.town)
 */

import type {
  ProcessContext,
  HookResult,
} from "./types";
import { reportError, setCurrentHookName, sleep } from "./utils";
import { startTask, showToast, getPluginEnvVar } from "@symbiosis-lab/moss-api";
import { fetchUserProfile, apiConfig, MattersAuthError } from "./api";
import {
  clearTokenCache,
  getSessionState,
  shouldNudgeSessionExpired,
  captureLogin,
  beginFreshLogin,
  bindStoredToken,
} from "./credential";
import { resolveAuthRoute, isUserPresent } from "./auth-route";
import { detectBoundUser } from "./pages";
import { syncComments } from "./comments";
import { getConfig, saveConfig } from "./config";
import {
  initializeDomain,
  getDomain,
  loginUrl,
} from "./domain";

// ============================================================================
// Browser Utilities (via SDK)
// ============================================================================

import {
  openBrowser,
  closeBrowser,
  returnToEditor,
  type BrowserHandle,
} from "@symbiosis-lab/moss-api";

// ============================================================================
// Authentication Helpers
// ============================================================================

/**
 * Build the locale-aware login-success toast message.
 *
 * Uses the Matters profile language stored in config (populated by
 * `affirmBindingFromProfile` → `saveConfig`) to match the moss shell's three
 * locales (en / zh-hans / zh-hant). The `language` field from the Matters API
 * uses underscore format ("zh_hans", "zh_hant"); we normalize to dash format.
 *
 * Mirrors the `matters.login_success` key added to ui-strings.ts for shell use.
 *
 * @param userName - Matters username (e.g. "@guo"), empty string if unknown
 * @param language - Matters profile language (e.g. "zh_hans"), may be undefined
 */
function mattersLoginSuccessMessage(userName: string, language?: string): string {
  const suffix = userName ? ` · @${userName}` : "";
  // Matters API uses underscore locales ("zh_hans"); normalize to dashes so
  // the startsWith checks below cover both forms.
  const lang = (language ?? "").toLowerCase().replace("_", "-");
  if (lang.startsWith("zh-hant")) {
    return `已連接 Matters${suffix}`;
  }
  if (lang.startsWith("zh")) {
    return `已连接 Matters${suffix}`;
  }
  return `Connected to Matters${suffix}`;
}

/**
 * Session-expired nudge. Always logs — every trigger gets the diagnostic
 * line — but the TOAST only surfaces when a user is actually present to
 * read it (`isUserPresent(trigger)`): a background rebuild's expired
 * session must not interrupt the user with a toast while they're not even
 * looking at Matters (moss#open-feedback-design, 2026-09-15). Throttled
 * once per expiry event via a nudgedAt stamp in auth.json (engine-
 * independent: module state may reset per build under the off-webview
 * runtime). Every suppressed occurrence still logs.
 */
async function notifySessionExpired(trigger: string | undefined): Promise<void> {
  console.warn("⚠️ Matters session expired; drafts and syndication paused until re-login");
  if (!isUserPresent(trigger)) return;
  if (await shouldNudgeSessionExpired()) {
    await showToast({
      message: "Matters session expired. Log in to resume drafts and syndication.",
      variant: "warning",
      persistent: true,
    });
  }
}

/**
 * Wait for access token by polling for cookie.
 *
 * Polls until the token is found OR the browser window is closed by the user.
 * There is NO wall-clock timeout — the user may take as long as they need.
 * The poll exits only on:
 *   - Token found (returns true)
 *   - Browser panel closed by user (returns false)
 *   - Plugin context lost (returns false)
 *
 * @param browserHandle - Handle from openBrowser() to detect window closure
 * @param initialDelayMs - Short pause before first poll (default: 1s). Gives
 *   the login page time to start loading before the first cookie check, without
 *   delaying a fast local login. The old 20 s default caused fast logins to be
 *   missed (Phase 2 B2 fix: reduced from 20000 to 1000).
 * @param pollIntervalMs - Time between checks (default: 2s)
 * @returns true if token found, false if window closed or context lost
 */
async function waitForToken(
  browserHandle: BrowserHandle,
  initialDelayMs = 1000,
  pollIntervalMs = 2000,
): Promise<boolean> {
  console.log(`⏳ Waiting ${initialDelayMs / 1000}s before first token check...`);
  await sleep(initialDelayMs);

  let windowClosed = false;

  // Listen for window close — this is the ONLY exit condition besides finding
  // the token. There is no maxWaitMs ceiling (Phase 2 B2: removed).
  browserHandle.closed.then(() => {
    windowClosed = true;
  });

  let pollCount = 0;
  while (true) {
    // Exit immediately if window was closed
    if (windowClosed) {
      console.log("🚪 Browser window closed by user");
      return false;
    }

    pollCount++;
    clearTokenCache();
    // During login flow, capture the freshly-set cookie (captureLogin checks the
    // global WebKit store) — it also persists the token to project storage.
    const token = await captureLogin();

    // Exit if context was lost (SDK returns undefined)
    if (token === undefined) {
      console.log("⚠️ Plugin context lost, stopping auth check");
      return false;
    }

    if (token) {
      console.info(`🔑 Token found after ${pollCount} poll(s)!`);
      return true;
    }

    // Throttled poll log: emit once every 30 s (~15 polls at 2 s interval)
    // instead of every 2 s to reduce log spam.
    if (pollCount % 15 === 0) {
      const elapsed = Math.round((pollCount * pollIntervalMs) / 1000);
      console.log(`⏳ Still waiting for token (${elapsed}s elapsed, poll #${pollCount})...`);
    }

    await sleep(pollIntervalMs);
  }
}

/**
 * Prompt user to login to Matters.town
 */
// ============================================================================
// Test-harness escape hatch
// ============================================================================
//
// `MOSS_MATTERS_TEST_PROFILE` lets the onboarding e2e harness bypass the
// real Matters auth flow entirely. When set, the plugin:
//
//  1. (API layer) flips `apiConfig.queryMode = "user"` and sets
//     `apiConfig.testUserName = <profile>`, switching all GraphQL traffic
//     through `graphqlQueryPublic` (no cookies, no token cache).
//
//  2. (UI layer) skips `promptLogin()` outright. The auth webview never
//     opens — without this, the harness still observes the matters.news/
//     login page load and can't run without a person signing in.
//
// Both flips are required for end-to-end harness coverage; an API-only
// flip leaves the auth webview visible. The env var is read via the
// allow-listed `get_plugin_env_var` Tauri command (the plugin runtime
// has no direct `process.env` access). Default test profile is `@guo`.
//
// Production behavior is unchanged when the env var is unset — every
// call site degrades to the legacy auth flow.

let testProfileCache: string | null | undefined;

/**
 * Resolve the Matters test profile. Memoized — env vars don't change
 * mid-session, so we read once at first call. Returns `null` (not
 * `undefined`) when explicitly unset so consumers can distinguish
 * "not configured" from "not yet checked".
 *
 * Strips a leading `@` if present so the harness can pass either
 * `@guo` or `guo` and get the same result. `apiConfig.testUserName`
 * stores the bare username.
 */
async function getMattersTestProfile(): Promise<string | null> {
  if (testProfileCache !== undefined) return testProfileCache;
  const raw = await getPluginEnvVar("MOSS_MATTERS_TEST_PROFILE");
  if (!raw) {
    testProfileCache = null;
    return null;
  }
  const trimmed = raw.startsWith("@") ? raw.slice(1) : raw;
  testProfileCache = trimmed;
  console.log(`🧪 Matters: MOSS_MATTERS_TEST_PROFILE=${raw} → public-fetch mode (@${trimmed})`);
  return trimmed;
}

/**
 * Apply the test-profile escape hatch to `apiConfig`. No-op when the env
 * var is unset, so safe to call unconditionally. Returns the profile
 * name if the escape hatch was applied, `null` otherwise — callers use
 * the return value to decide whether to skip auth UI.
 */
async function applyTestProfileEscapeHatch(): Promise<string | null> {
  const profile = await getMattersTestProfile();
  if (!profile) return null;
  apiConfig.queryMode = "user";
  apiConfig.testUserName = profile;
  return profile;
}

/**
 * Bind the current folder to the just-authenticated Matters account. Login is
 * the single authoritative binding event (per-folder isolation spec): this runs
 * on EVERY successful login, so all three promptLogin call sites re-bind without
 * touching the call sites. Best-effort — a profile-fetch failure must not fail
 * an otherwise-successful login.
 */
async function affirmBindingFromProfile(): Promise<void> {
  try {
    const profile = await fetchUserProfile();
    // A first login captured the token before anyone knew whose it was; now we
    // do, so it moves under the account's own key (credential.ts keys the
    // app-global store by account, not by folder).
    await bindStoredToken(profile.userName);
    const config = await getConfig();
    if (config.boundUserName !== profile.userName || config.userName !== profile.userName || config.signedOut) {
      // Persist the profile language too, so the login-success toast localizes
      // correctly on the FIRST login (before the process hook's Phase-5 save).
      await saveConfig({
        ...config,
        signedOut: undefined,
        boundUserName: profile.userName,
        userName: profile.userName,
        language: profile.language,
      });
      console.log(`🔗 Bound this folder to @${profile.userName} via login`);
    }
  } catch (e) {
    console.warn(`⚠️ Failed to affirm Matters binding after login: ${e}`);
  }
}

/**
 * A successful sign-in leaves its page open: after the `login` hook moss counts
 * down and closes it, and a process hook's caller closes it itself.
 */
async function promptLogin(): Promise<boolean> {
  // UI-layer escape hatch: when MOSS_MATTERS_TEST_PROFILE is set, skip
  // the login webview entirely and pretend authentication succeeded.
  // The API layer (apiConfig.queryMode = "user") already routes all
  // queries through the public path, so there is nothing to authenticate.
  const testProfile = await getMattersTestProfile();
  if (testProfile) {
    console.log(`🧪 Matters: skipping login UI (test profile @${testProfile})`);
    return true;
  }

  // Force-fresh login (per-folder isolation): clear THIS folder's stored token
  // AND the matters-domain cookies before opening the webview, so (a) the login
  // page shows a real credential screen (no lingering server session) and (b)
  // captureLogin can only capture a freshly-logged-in token — never a stale
  // auth.json token (it reads the stored token before the cookie).
  await beginFreshLogin();

  console.info(`🔐 Opening ${getDomain()} login page (${loginUrl()})...`);

  try {
    const browser = await openBrowser(loginUrl());

    console.info(`🌐 Browser opened. Please log in to ${getDomain()}.`);

    // Phase 2 B2: no maxWaitMs ceiling — poll until token found or user closes.
    // initialDelayMs reduced from 20 s to 1 s so a fast login is not missed.
    const authenticated = await waitForToken(browser);

    if (authenticated) {
      console.info("✅ Login successful, closing browser...");
      // Login is the authoritative binding event: bind THIS folder to the
      // account just authenticated (covers all three promptLogin call sites).
      await affirmBindingFromProfile();
      // Show a success toast so the user gets confirmation that login worked
      // and sync is about to start (Phase 2 B2: today there is NO feedback).
      // We use the Matters profile language stored by affirmBindingFromProfile
      // to pick the locale-appropriate message.
      try {
        const loginConfig = await getConfig();
        const loginUserName = loginConfig.userName ?? loginConfig.boundUserName ?? "";
        await showToast({
          message: mattersLoginSuccessMessage(loginUserName, loginConfig.language),
          variant: "success",
        });
      } catch {
        // Toast failure must not fail the login flow
      }
      return true;
    } else {
      console.warn("⏱️  Login timeout or window closed. Closing browser...");
      try {
        await closeBrowser();
      } catch {
        // Ignore close errors
      }
      return false;
    }
  } catch (error) {
    console.error(`❌ Login flow failed: ${error}`);
    try {
      await closeBrowser();
    } catch {
      // Ignore close errors
    }
    return false;
  }
}

// ============================================================================
// Hook Implementations
// ============================================================================

/**
 * Standalone login export — invoked by the `connect_account` Tauri command
 * outside any build hook.
 *
 * Creates its own PanelTask and immediately signals `task.awaiting()` so the
 * Rust inactivity watchdog is permanently suppressed for the lifetime of this
 * call (a human login can take arbitrarily long). The login attempt ends on:
 *   - Success (token captured) → task.succeeded + success toast
 *   - User closes the panel  → task.succeeded("dismissed") — no error badge
 *   - Unexpected error       → task.failed (logged, never silent)
 *
 * The underlying login flow (beginFreshLogin → openBrowser → waitForToken →
 * affirmBindingFromProfile → success toast) lives in `promptLogin()` and is
 * shared with the `process` hook's call sites — no duplication.
 *
 * Phase 4a (B1): "Extract login from the hook".
 * Design: docs/archive/2026-06-23-matters-login-lifecycle-and-minimal-browser-design.md §B1
 */
export async function login(context: ProcessContext): Promise<HookResult> {
  clearTokenCache();
  await initializeDomain();

  // Under the test-profile escape hatch, skip the real login entirely.
  const testProfile = await getMattersTestProfile();
  if (testProfile) {
    console.log(`🧪 Matters: skipping login UI (test profile @${testProfile})`);
    return { success: true, message: "Login skipped (test profile)" };
  }

  const task = await startTask("Connect to Matters", {
    trigger: context.trigger ?? "settings_manual",
    hasProgress: false,
    cancellable: false,
  });

  // Immediately signal Awaiting so the Rust inactivity watchdog is suppressed
  // for the entire duration of the login (a human login can take arbitrarily
  // long — the watchdog must never kill this hook). Phase 2 fix ensures the
  // watchdog checks the *executing* hook name ("login"), matching this signal.
  await task.awaiting("Connect to Matters", "", "cancel");

  try {
    console.info("🔐 Matters: standalone login started");
    const loginSuccess = await promptLogin();
    if (loginSuccess) {
      await task.succeeded("Connected to Matters");
      return { success: true, message: "Connected to Matters" };
    } else {
      // User closed the panel — not an error, just dismissed.
      await task.succeeded("Login dismissed");
      // Return to the editor so the user isn't left with an empty panel.
      void returnToEditor().catch(() => { /* best-effort */ });
      return { success: true, message: "Login dismissed by user" };
    }
  } catch (error) {
    const message = `Login failed: ${error}`;
    console.error(`❌ Matters: standalone login error: ${error}`);
    await task.failed(message, true);
    return { success: false, message };
  }
}

/**
 * process hook - Check authentication and sync articles from Matters
 *
 * This capability pre-processes content before generation.
 */
export async function process(context: ProcessContext): Promise<HookResult> {
  setCurrentHookName("process");

  clearTokenCache();
  await initializeDomain();

  // MOSS_MATTERS_TEST_PROFILE flips apiConfig to public-fetch mode before any
  // auth or binding logic, and promptLogin skips its UI under it, so the e2e
  // harness runs without a sign-in page. No-op in production.
  const testProfile = await applyTestProfileEscapeHatch();

  // moss stamps `context.trigger`: "onboarding_flow" after an install or a
  // sign-in, "background" for every build. Absent (older moss) is background.
  const task = await startTask("Matters comments", {
    trigger: context.trigger ?? "background",
    hasProgress: false,
    cancellable: false,
  });

  console.log("🔐 Matters: process hook started");

  try {
    // Binding guard: only sync if project is bound to a Matters account
    {
      const bindingConfig = await getConfig();
      // Under the test profile the folder is bound to the test user.
      if (testProfile) {
        if (bindingConfig.boundUserName !== testProfile) {
          await saveConfig({
            ...bindingConfig,
            boundUserName: testProfile,
            userName: testProfile,
          });
          console.log(`🧪 Matters: auto-bound to @${testProfile} (test profile)`);
        }
      } else if (!bindingConfig.boundUserName) {
        // A folder the person signed out is not bound from its pages.
        const detectedUser = bindingConfig.signedOut ? null : await detectBoundUser();
        if (detectedUser) {
          await saveConfig({ ...bindingConfig, boundUserName: detectedUser, userName: detectedUser });
          await bindStoredToken(detectedUser);
          console.log(`🔗 Auto-bound to @${detectedUser} from the folder's Matters copies`);
        } else {
          // Binding requires a sign-in, which only a present person can do:
          // a build never opens a sign-in window.
          if (!isUserPresent(context.trigger)) {
            console.log("🔗 Not bound and no user present; skipping quietly");
            await task.succeeded("No Matters account bound");
            return { success: true, message: "No Matters account bound." };
          }
          // task.awaiting suspends the 60 s inactivity watchdog while the
          // person signs in; the quiet label replaces the Awaiting tone.
          await task.awaiting("Connect to Matters", "", "cancel");
          await task.progress(undefined, "Connect to Matters");
          const loginSuccess = await promptLogin();
          if (loginSuccess) await closeBrowser().catch(() => { /* already closed */ });
          if (!loginSuccess) {
            await task.succeeded("No Matters account bound");
            void returnToEditor().catch(() => { /* best-effort */ });
            return { success: true, message: "No Matters account bound." };
          }
        }
      }
    }

    // Authentication: a build never opens a sign-in window.
    const sessionState = await getSessionState();
    const authConfig = await getConfig();
    // queryMode persists across hook runs in the webview runtime, and a
    // public fallback flips it: reset unless the test profile owns it.
    if (!testProfile) {
      apiConfig.queryMode = "viewer";
    }
    const route = testProfile
      ? "proceed"
      : resolveAuthRoute(sessionState, context.trigger, Boolean(authConfig.userName));

    switch (route) {
      case "proceed":
        console.log("✅ Matters: session usable, proceeding");
        break;

      case "public_fallback":
        // Comments on published articles are public.
        console.log(`🔓 Session ${sessionState}, reading public comments for @${authConfig.userName}`);
        apiConfig.queryMode = "user";
        apiConfig.testUserName = authConfig.userName!;
        if (sessionState === "expired") await notifySessionExpired(context.trigger);
        break;

      case "prompt_login": {
        console.log(`🔐 Session ${sessionState}, prompting login (trigger: ${context.trigger})...`);
        await task.awaiting("Connect to Matters", "", "cancel");
        await task.progress(undefined, "Connect to Matters");
        const loginSuccess = await promptLogin();
        if (loginSuccess) await closeBrowser().catch(() => { /* already closed */ });
        if (!loginSuccess) {
          await task.failed("Login failed or timeout", true);
          await reportError("Login failed or timeout", "authentication", true);
          void returnToEditor().catch(() => { /* best-effort */ });
          return { success: false, message: "Login failed or timeout. Please try again." };
        }
        console.log("✅ Matters: Authenticated");
        break;
      }

      case "soft_fail": {
        // Only reached when no person is present: a quiet success, so a
        // build shows no error badge. Settings carries the sign-in.
        if (sessionState === "expired") await notifySessionExpired(context.trigger);
        const receipt = sessionState === "expired" ? "Matters session expired" : "Matters not connected";
        await task.succeeded(receipt);
        return { success: true, message: receipt };
      }
    }

    const { lastSyncedAt } = await getConfig();
    const syncStart = new Date().toISOString();
    const newComments = await syncComments(lastSyncedAt);
    try {
      await saveConfig({ ...(await getConfig()), lastSyncedAt: syncStart });
    } catch (error) {
      console.warn(`Failed to save lastSyncedAt: ${error}`);
    }

    const receipt = newComments > 0 ? `${newComments} new comment${newComments === 1 ? "" : "s"}` : "No new comments";
    await task.succeeded(receipt);
    return { success: true, message: receipt };
  } catch (error) {
    if (error instanceof MattersAuthError) {
      // The server revoked the token mid-run; the next run routes through
      // the expired-session path.
      const message = "Matters session expired";
      await notifySessionExpired(context.trigger);
      await task.failed(message, true);
      console.error("❌ Matters: comment sync stopped, session rejected by server");
      return { success: false, message };
    }
    const cause = error instanceof Error ? error.message : String(error);
    // Recoverable: the task badge is the failure surface, not a toast.
    await task.failed(`Comment sync failed: ${cause}`, true);
    await reportError(`Comment sync failed: ${cause}`, "process", true);
    console.error(`❌ Matters: comment sync failed: ${cause}`);
    return { success: false, message: `Comment sync failed: ${cause}` };
  }
}

export { publish_copy, find_copy, update_copy, copy_account } from "./copies";
export { logout } from "./credential";
