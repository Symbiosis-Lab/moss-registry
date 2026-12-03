/**
 * deployViaGitPush against real git: pushes land in a local bare repository,
 * and the site copy sits in moss's deploy folder, as moss hands it over.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";

let root = "";
let projectDir = "";
/** Every command the plugin ran, with what git said. */
let ran: { args: string[]; stderr: string }[] = [];

vi.mock("../utils", () => ({ showToast: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@symbiosis-lab/moss-api", () => ({
  listSiteFilesWithSizes: vi.fn().mockResolvedValue([]),
  executeBinary: vi.fn(async (o: { binaryPath: string; args: string[]; workingDir?: string; env?: Record<string, string>; stdin?: string; onStderr?: (line: string) => void }) => {
    const r = spawnSync(o.binaryPath, o.args, {
      cwd: o.workingDir && isAbsolute(o.workingDir) ? o.workingDir : join(projectDir, o.workingDir ?? "."),
      // get-url prints the address after insteadOf, so it must not see the test's redirect.
      env: { ...cleanEnv(), ...(o.args.includes("get-url") && { GIT_CONFIG_GLOBAL: "/dev/null" }), ...o.env },
      input: o.stdin,
      encoding: "utf8",
    });
    const stderr = r.stderr ?? "";
    ran.push({ args: o.args, stderr });
    stderr.split(/[\r\n]+/).forEach((line) => o.onStderr?.(line));
    return { success: r.status === 0, exitCode: r.status ?? -1, stdout: r.stdout ?? "", stderr };
  }),
}));

import { deployViaGitPush, getOriginOwnerRepo } from "../github-deploy";

const TOKEN = "tok-secret";
const OWNER = "o";
const REPO = "r";
const TARGET = `https://github.com/${OWNER}/${REPO}.git`;

/** The environment without GIT_*, which a git hook running this suite would leak in, and without this computer's git settings. */
function cleanEnv(): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => !k.startsWith("GIT_") && v !== undefined)) as Record<string, string>;
  return { ...env, GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
}

function git(cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, env: cleanEnv(), encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

/** Every file under `dir` with its content's hash. */
function bytes(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .sort()
      .map((f) => [f.slice(dir.length + 1), createHash("sha256").update(readFileSync(f)).digest("hex")]),
  );
}

describe("deployViaGitPush with real git", () => {
  let bare = "";
  let scratch = "";
  let siteDir = "";
  let indexFile = "";
  const SITE = { "index.html": "<h1>home</h1>", "css/site.css": "body{}", "notes/café [1].html": "<p>x</p>" };

  beforeEach(() => {
    ran = [];
    root = mkdtempSync(join(tmpdir(), "moss-gh-copy-"));
    projectDir = join(root, "project");
    bare = join(root, "remote.git");
    const local = `[url "file://${bare}"]\n\tinsteadOf = ${TARGET}\n\tinsteadOf = https://x-access-token:${TOKEN}@github.com/${OWNER}/${REPO}.git\n`;
    writeFileSync(join(root, "gitconfig"), `${local}[init]\n\tdefaultBranch = main\n`);
    git(root, "init", "-q", "--bare", bare);
    git(bare, "config", "uploadpack.allowFilter", "true"); // as github.com

    mkdirSync(projectDir);
    writeFileSync(join(projectDir, "index.md"), "# home\n");
    scratch = join(projectDir, ".moss", "build.nosync", "deploy");
    writeSiteCopy(SITE);
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** What moss does before each publish: an empty deploy folder with a fresh copy in it. */
  function writeSiteCopy(site: Record<string, string>) {
    rmSync(scratch, { recursive: true, force: true });
    siteDir = join(scratch, "gen-1");
    indexFile = join(scratch, "gen-1.index");
    for (const [path, body] of Object.entries(site)) {
      mkdirSync(join(siteDir, path, ".."), { recursive: true });
      writeFileSync(join(siteDir, path), body);
    }
  }

  const deploy = (site: Record<string, string> = SITE, more: { domain?: string; onProgress?: (percent: number, message: string) => void } = {}) =>
    deployViaGitPush({ owner: OWNER, repo: REPO, token: TOKEN, onProgress: () => {}, gitPath: "git", siteFiles: Object.keys(site), siteDir, indexFile, ...more });

  const remoteFiles = (ref: string) => git(bare, "ls-tree", "-r", "-z", "--name-only", ref).split("\0").filter(Boolean).sort();
  const remoteRefs = () => git(bare, "for-each-ref", "--format=%(refname)").split("\n").filter(Boolean);

  /** The person's own repository: five commits, pushed to the repository the site publishes to. */
  function personsRepository(origin = TARGET) {
    git(projectDir, "init", "-q");
    git(projectDir, "config", "user.email", "someone@example.com");
    git(projectDir, "config", "user.name", "Someone");
    git(projectDir, "remote", "add", "origin", origin);
    writeFileSync(join(projectDir, ".gitignore"), ".moss/\n");
    for (let i = 1; i <= 5; i++) commit(`note ${i}`);
    git(projectDir, "push", "-q", TARGET, "main");
  }
  function commit(text: string) {
    writeFileSync(join(projectDir, "index.md"), `# ${text}\n`);
    git(projectDir, "add", "-A");
    git(projectDir, "commit", "-q", "-m", text);
  }

  const personsFiles = () => Object.fromEntries(Object.entries(bytes(projectDir)).filter(([f]) => !f.startsWith(".moss/")));

  describe("the person's own repository is as it was after a publish", () => {
    const cases: [string, number, () => void][] = [
      ["five commits, all pushed", 5, () => {}],
      ["commits not pushed yet", 7, () => ["not pushed 1", "not pushed 2"].forEach(commit)],
      ["staged and unstaged work", 5, () => {
        writeFileSync(join(projectDir, "staged.md"), "staged\n");
        git(projectDir, "add", "staged.md");
        writeFileSync(join(projectDir, "index.md"), "# being written\n");
      }],
      ["a second branch and tags", 5, () => {
        git(projectDir, "tag", "light", "HEAD~2");
        git(projectDir, "tag", "-a", "annotated", "-m", "first version", "HEAD~3");
        git(projectDir, "switch", "-q", "-c", "draft");
        commit("on the second branch");
        git(projectDir, "push", "-q", TARGET, "draft", "--tags");
        git(projectDir, "switch", "-q", "main");
      }],
    ];
    it.each(cases)("%s", async (_name, commits, change) => {
      personsRepository();
      change();
      const status = git(projectDir, "status", "--porcelain");
      const before = personsFiles();

      await deploy();
      await deploy();

      expect(git(projectDir, "rev-list", "--count", "HEAD").trim()).toBe(String(commits));
      expect(personsFiles()).toEqual(before);
      expect(git(projectDir, "status", "--porcelain")).toBe(status);
      expect(remoteFiles("gh-pages")).toEqual([".nojekyll", ...Object.keys(SITE)].sort());
    });
  });
});
