/**
 * GitHub Deployment Module
 *
 * Deploys the built site to GitHub Pages via git push. The folder's own
 * files are never staged or pushed.
 *
 * @module github-deploy
 */

import { GITHUB_API_BASE, GITHUB_API_HEADERS } from "./github-api";
import { executeBinary, listSiteFilesWithSizes, type ExecuteOptions, type ExecuteResult } from "@symbiosis-lab/moss-api";
import { parseGitHubUrl, isSameGitHubRepo } from "./git";

// ============================================================================
// Types
// ============================================================================

/**
 * Progress callback: (percent 0-100, message).
 * Percent reflects weighted phase position, not linear file count.
 */
export type OnProgress = (percent: number, message: string) => void;

/**
 * Result of a deployViaGitPush call.
 */
export interface DeployResult {
  /** Full SHA of the orphan commit pushed to gh-pages */
  orphanSha: string;
  /** Whether the gh-pages tree actually changed from the previous deployment */
  treeChanged: boolean;
}

// ============================================================================
// Internal Helpers
// ============================================================================

/**
 * Parse an error response body for a human-readable message.
 */
async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    return body.message || `GitHub API error: ${response.status}`;
  } catch {
    return `GitHub API error: ${response.status}`;
  }
}


// ============================================================================
// API Functions
// ============================================================================

/**
 * Verify that a repository exists on GitHub.
 *
 * Call this early in the deploy flow to fail fast with a clear error message
 * instead of getting a cryptic "Not Found" from blob/tree/commit endpoints.
 *
 * @param owner - Repository owner
 * @param repo - Repository name
 * @param token - GitHub access token
 * @throws {RepoNotFoundError} if the repository is definitively not found (404)
 * @throws {Error} if the token is invalid (401), access is denied (403), or another API error occurs
 */
export async function verifyRepoExists(
  owner: string,
  repo: string,
  token: string
): Promise<void> {
  const headers = {
    ...GITHUB_API_HEADERS,
    Authorization: `Bearer ${token}`,
  };

  const response = await fetch(
    `${GITHUB_API_BASE}/repos/${owner}/${repo}`,
    { headers }
  );

  if (response.status === 404) {
    // Disambiguate: check if the owner exists (unauthenticated, works for public profiles)
    const ownerResp = await fetch(`${GITHUB_API_BASE}/users/${owner}`, {
      headers: { ...GITHUB_API_HEADERS },
    });

    if (ownerResp.status === 404) {
      throw new Error(
        `GitHub user or organization "${owner}" not found. ` +
        `Check for typos in the repository owner name.`
      );
    }

    throw new Error(
      `Repository "${owner}/${repo}" not found on GitHub. ` +
      `The repository may not exist, or your token may not have access to it.`
    );
  }

  if (response.status === 401) {
    throw new Error(
      `GitHub token is invalid or expired. Please re-authenticate.`
    );
  }

  if (response.status === 403) {
    throw new Error(
      `Access denied to "${owner}/${repo}". ` +
      `Your token may lack the required "repo" scope.`
    );
  }

  if (!response.ok) {
    const msg = await parseErrorMessage(response);
    throw new Error(msg);
  }
}

// ============================================================================
// Git Origin Helpers
// ============================================================================

/**
 * Read the deploy target from the project's .git origin remote.
 * Returns null if no .git, no origin, or origin is not a GitHub URL.
 */
export async function getOriginOwnerRepo(gitPath: string = "git"): Promise<{ owner: string; repo: string } | null> {
  const result = await executeBinary({
    binaryPath: gitPath,
    args: ["remote", "get-url", "origin"],
    workingDir: ".",
    timeoutMs: 5_000,
    env: { GIT_TERMINAL_PROMPT: "0" },
  });

  if (!result.success) return null;

  return parseGitHubUrl(result.stdout.trim());
}

// ============================================================================
// Constants
// ============================================================================

/** GitHub's per-file size limit: 100 MB */
const MAX_FILE_SIZE = 100 * 1024 * 1024;

// ============================================================================
// Git Push Deploy
// ============================================================================

/**
 * Options for deploying via git push.
 */
export interface DeployViaGitPushOptions {
  owner: string;
  repo: string;
  token: string;
  onProgress: OnProgress;
  gitPath: string;
  /** Custom domain to include as CNAME file in gh-pages branch */
  domain?: string;
  /** The files to publish, relative to `siteDir`: DeployContext.site_files, which leaves out drafts. */
  siteFiles: readonly string[];
  /** DeployContext.site_dir: moss's read-only copy holding exactly `siteFiles`. */
  siteDir: string;
  /** DeployContext.index_file: the index to stage `siteDir` into. The publish's git directory goes beside it, where moss deletes it afterwards. */
  indexFile: string;
}

/**
 * Replace all occurrences of the token in text with "***".
 * Prevents leaking credentials in error messages.
 */
function sanitize(text: string, token: string): string {
  return text.replaceAll(token, "***");
}

/** What to do when the folder's repository does not name the publish target as its origin: the plugin reads that repository and never changes it. */
function describeOriginMismatch(currentOrigin: string | null, targetUrl: string): string {
  return currentOrigin === null
    ? `This folder's git repository has no "origin" remote, where moss looks up the repository to publish to. Run "git remote add origin ${targetUrl}" and publish again.`
    : `This folder's git repository has ${currentOrigin} as its "origin" remote, where moss looks up the repository to publish to. Run "git remote set-url origin ${targetUrl}" and publish again.`;
}

/**
 * Format a byte count as a human-readable string (e.g., "105.3 MB").
 */
function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

/**
 * Parse git push progress from stderr and map to a progress range.
 *
 * Git push outputs lines like:
 *   "Writing objects:  79% (234/295), 1.84 MiB | 1.20 MiB/s"
 *
 * @param line - stderr line from git push
 * @param rangeStart - Start of the progress range (e.g., 20)
 * @param rangeEnd - End of the progress range (e.g., 40)
 * @param onProgress - Callback to report progress
 * @param token - Token to sanitize from output
 */
function parsePushProgress(
  line: string,
  rangeStart: number,
  rangeEnd: number,
  onProgress: OnProgress,
  token: string,
): void {
  const match = line.match(/Writing objects:\s+(\d+)%/);
  if (match) {
    const gitPercent = parseInt(match[1], 10);
    const mapped = Math.round(rangeStart + (gitPercent / 100) * (rangeEnd - rangeStart));
    onProgress(mapped, sanitize(line.trim(), token));
  }
}

/**
 * The paths in `staged` that `expected` lacks, and those of `expected` that
 * `staged` lacks, compared in NFC: git on macOS precomposes the names it reads.
 */
export function diffFileSets(staged: readonly string[], expected: readonly string[]): { extra: string[]; missing: string[] } {
  const want = new Set(expected.map((f) => f.normalize("NFC")));
  const got = new Set(staged.map((f) => f.normalize("NFC")));
  return {
    extra: [...got].filter((f) => !want.has(f)),
    missing: [...want].filter((f) => !got.has(f)),
  };
}

/**
 * Deploy site to GitHub Pages via git push.
 *
 * Works in a git directory of its own, new for each publish, and pushes
 * moss's deploy copy (`siteDir`) to gh-pages, the only ref it writes. The
 * folder's repository is read for its origin and nothing else; a folder
 * without one gets an empty repository whose origin records the target.
 *
 * @param options - Deploy options
 * @returns DeployResult with orphanSha (full SHA on gh-pages)
 */
export async function deployViaGitPush(options: DeployViaGitPushOptions): Promise<DeployResult> {
  const { owner, repo, token, onProgress } = options;
  const repoUrl = `https://github.com/${owner}/${repo}.git`;
  const gitDir = `${options.indexFile}.git`;
  // On the command line only, so the token is never in a git config on disk.
  // pushInsteadOf too: git asks it first, and the person's own may send GitHub's addresses over SSH.
  const signedIn = ["insteadOf", "pushInsteadOf"].flatMap((rule) => ["-c", `url.https://x-access-token:${token}@github.com/${owner}/${repo}.git.${rule}=${repoUrl}`]);

  const run = (args: string[], more: Partial<ExecuteOptions> = {}) =>
    executeBinary({
      binaryPath: options.gitPath,
      args,
      workingDir: ".",
      timeoutMs: 600_000,  // 10 min — first push of large repos can be slow
      env: { GIT_TERMINAL_PROMPT: "0" },
      ...more,
    });
  /** git in the publish's own directory, with the site copy as its work tree. */
  const siteGit = (args: string[], more: Partial<ExecuteOptions> = {}) =>
    run([`--git-dir=${gitDir}`, "--work-tree=.", ...args], {
      workingDir: options.siteDir,
      env: { GIT_TERMINAL_PROMPT: "0", GIT_INDEX_FILE: options.indexFile },
      ...more,
    });
  async function must(what: string, result: Promise<ExecuteResult>): Promise<string> {
    const r = await result;
    if (!r.success) throw new Error(`${what}: ${sanitize(r.stderr, token)}`);
    return r.stdout;
  }

  // ── Pre-flight: Check site files for 100MB limit ──────────────────────
  onProgress(0, "Preparing deploy...");

  const siteFiles = await listSiteFilesWithSizes();
  const oversizedSiteFiles = siteFiles.filter((f) => f.size > MAX_FILE_SIZE);
  if (oversizedSiteFiles.length > 0) {
    const fileList = oversizedSiteFiles
      .map((f) => `  ${f.path} (${formatSize(f.size)})`)
      .join("\n");
    throw new Error(
      `Site files exceed GitHub's 100 MB per-file limit:\n${fileList}\n\n` +
      `Remove or reduce these files before deploying.`
    );
  }

  // ── 1. The folder's origin names the target; the folder is not touched again ──
  if ((await run(["rev-parse", "--git-dir"])).success) {
    const origin = await run(["remote", "get-url", "origin"]);
    const currentOrigin = origin.success ? origin.stdout.trim() : null;
    if (currentOrigin === null || !isSameGitHubRepo(currentOrigin, repoUrl)) {
      throw new Error(describeOriginMismatch(currentOrigin, repoUrl));
    }
  } else {
    await must("Failed to create the folder's git repository", run(["init"]));
    await must("Failed to record the publish target", run(["remote", "add", "origin", repoUrl]));
  }

  // ── 2. The publish's own git directory, with what is live now ────────
  // GitHub speaks SHA-1 whatever this git would choose for a new repository.
  await must("Failed to prepare the publish", run(["-c", "init.defaultObjectFormat=sha1", "init", "--bare", gitDir]));
  await must("Failed to prepare the publish", siteGit(["remote", "add", "origin", repoUrl]));
  // The live commit's file list without its files: enough for the push to
  // send only what changed. Non-fatal: before the first publish there is none.
  const fetched = await siteGit([
    ...signedIn, "fetch", "--depth=1", "--filter=blob:none", "origin", "+refs/heads/gh-pages:refs/remotes/origin/gh-pages",
  ]);
  if (!fetched.success) console.log("   No live site to compare with (first deploy)");

  // ── 3. Stage moss's deploy copy ──────────────────────────────────────
  // siteDir holds exactly siteFiles (drafts left out); -f because the
  // user's global excludes still apply to a work tree outside the project.
  onProgress(5, "Staging site files...");
  await must("Failed to stage the built site", siteGit(["add", "-A", "-f"]));

  // A copy that lost files since moss made it (a purge of its root) must
  // not publish a site with holes: what is staged is exactly siteFiles.
  const listed = await must("Failed to list the staged site", siteGit(["ls-files", "-z"]));
  const { extra, missing } = diffFileSets(listed.split("\0").filter(Boolean), options.siteFiles);
  if (extra.length > 0 || missing.length > 0) {
    throw new Error(
      `The site copy changed during the publish, so nothing was pushed (missing: ${missing.slice(0, 5).join(", ") || "none"}; ` +
      `unexpected: ${extra.slice(0, 5).join(", ") || "none"}). Publish again.`
    );
  }

  // ── 4. The tree to publish ───────────────────────────────────────────
  // Without .nojekyll, GitHub runs Jekyll, which may skip files starting
  // with underscores or fail to trigger the Pages pipeline. Without CNAME,
  // each push removes the custom domain setting. The site's own files of
  // those names are left out.
  onProgress(10, "Preparing gh-pages...");
  let treeSha = (await must("Failed to write site tree", siteGit(["write-tree"]))).trim();
  const blob = (stdin: string) => siteGit(["hash-object", "-w", "--stdin"], { stdin });
  const nojekyll = await blob("");
  const siteTree = nojekyll.success ? await siteGit(["ls-tree", treeSha]) : nojekyll;
  if (siteTree.success) {
    const entries = siteTree.stdout.split("\n").filter((line) => line && !line.endsWith("\t.nojekyll") && !line.endsWith("\tCNAME"));
    entries.push(`100644 blob ${nojekyll.stdout.trim()}\t.nojekyll`);
    if (options.domain) {
      const cname = await blob(options.domain + "\n");
      if (cname.success) entries.push(`100644 blob ${cname.stdout.trim()}\tCNAME`);
    }
    const mktree = await siteGit(["mktree"], { stdin: entries.join("\n") + "\n" });
    if (mktree.success) treeSha = mktree.stdout.trim();
  }

  // ── 5. A child of the live commit, if there is one ───────────────────
  const live = await siteGit(["rev-parse", "refs/remotes/origin/gh-pages", "refs/remotes/origin/gh-pages^{tree}"]);
  const [liveCommit, liveTree] = live.success ? live.stdout.trim().split("\n") : [];
  const orphanSha = (await must("Failed to create gh-pages commit", siteGit([
    "-c", "user.name=moss", "-c", "user.email=moss@symbiosis-lab.com",
    "commit-tree", "--no-gpg-sign", treeSha, ...(liveCommit ? ["-p", liveCommit] : []), "-m", "Deploy site\n\nGenerated by moss",
  ]))).trim();

  // ── 6. Push gh-pages ─────────────────────────────────────────────────
  // --no-thin: a thin pack is built against the live files, which git would
  // first download.
  onProgress(25, "Pushing to GitHub...");
  await must("git push failed", siteGit(
    [...signedIn, "push", "--force", "--no-thin", "--progress", "origin", `${orphanSha}:refs/heads/gh-pages`],
    { onStderr: (line) => parsePushProgress(line, 25, 95, onProgress, token) },
  ));

  onProgress(100, "Deployed!");
  return { orphanSha, treeChanged: liveTree !== treeSha };
}
