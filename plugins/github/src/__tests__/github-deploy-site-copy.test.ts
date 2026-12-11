/**
 * deployViaGitPush against real git: pushes land in a local bare repository,
 * and the site copy sits in moss's deploy folder, as moss hands it over.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { text } from "node:stream/consumers";

let root = "";
let projectDir = "";
/** Every command the plugin ran, with what git said. */
let ran: { args: string[]; workingDir?: string; stderr: string }[] = [];

vi.mock("../utils", () => ({ showToast: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@symbiosis-lab/moss-api", () => ({
  listSiteFilesWithSizes: vi.fn().mockResolvedValue([]),
  executeBinary: vi.fn(async (o: { binaryPath: string; args: string[]; workingDir?: string; env?: Record<string, string>; stdin?: string; onStderr?: (line: string) => void }) => {
    const child = spawn(o.binaryPath, o.args, {
      cwd: o.workingDir && isAbsolute(o.workingDir) ? o.workingDir : join(projectDir, o.workingDir ?? "."),
      // get-url prints the address after insteadOf, so it must not see the test's redirect.
      env: { ...cleanEnv(), ...(o.args.includes("get-url") && { GIT_CONFIG_GLOBAL: "/dev/null" }), ...o.env },
    });
    child.stdin.on("error", () => {}); // a git that reads no input may be gone already
    child.stdin.end(o.stdin ?? "");
    const [stdout, stderr, [exitCode]] = await Promise.all([text(child.stdout), text(child.stderr), once(child, "close")]);
    ran.push({ args: o.args, workingDir: o.workingDir, stderr });
    stderr.split(/[\r\n]+/).forEach((line) => o.onStderr?.(line));
    return { success: exitCode === 0, exitCode, stdout, stderr };
  }),
}));

import { deployViaGitPush, getOriginOwnerRepo } from "../github-deploy";

const TOKEN = "tok-secret";
const OWNER = "o";
const REPO = "r";
const TARGET = `https://github.com/${OWNER}/${REPO}.git`;

/** The environment without GIT_*, which a git hook running this suite would leak in, without this computer's git settings, and unable to reach a network. */
function cleanEnv(): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => !k.startsWith("GIT_") && v !== undefined)) as Record<string, string>;
  return { ...env, GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" };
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

describe("deployViaGitPush with real git", { timeout: 60_000 }, () => {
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
    const local = `[url "file://${bare}"]\n\tinsteadOf = ${TARGET}\n\tpushInsteadOf = ${TARGET}\n\tinsteadOf = https://x-access-token:${TOKEN}@github.com/${OWNER}/${REPO}.git\n`;
    writeFileSync(join(root, "gitconfig"), `${local}[init]\n\tdefaultBranch = main\n`);
    git(root, "init", "-q", "--bare", bare);
    git(bare, "config", "uploadpack.allowFilter", "true"); // as github.com

    mkdirSync(projectDir);
    writeFileSync(join(projectDir, "index.md"), "# home\n");
    scratch = join(projectDir, ".moss", "build.nosync", "deploy");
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

  const publish = (site: Record<string, string> = SITE, more: Parameters<typeof deploy>[1] = {}) => {
    writeSiteCopy(site);
    return deploy(site, more);
  };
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
    cases.push(["all of it at once", 7, () => [1, 3, 2].forEach((i) => cases[i][2]())]);
    it.each(cases)("%s", async (_name, commits, change) => {
      personsRepository();
      change();
      const status = git(projectDir, "status", "--porcelain");
      const before = personsFiles();

      await publish();
      await publish({ ...SITE, "index.html": "<h1>changed</h1>" });

      expect(git(projectDir, "rev-list", "--count", "HEAD").trim()).toBe(String(commits));
      expect(personsFiles()).toEqual(before);
      expect(git(projectDir, "status", "--porcelain")).toBe(status);
      expect(remoteFiles("gh-pages")).toEqual([".nojekyll", ...Object.keys(SITE)].sort());
    });
  });

  it("takes the person's origin under its SSH address", async () => {
    personsRepository(`git@github.com:${OWNER.toUpperCase()}/${REPO}.git`);
    const before = personsFiles();
    await publish();
    expect(personsFiles()).toEqual(before);
    expect(remoteRefs()).toContain("refs/heads/gh-pages");
  });

  it.each([
    ["another origin", "git@gitlab.com:someone/notes.git", /has git@gitlab\.com:someone\/notes\.git as its "origin".*git remote set-url origin https:\/\/github\.com\/o\/r\.git/],
    ["no origin", null, /has no "origin" remote.*git remote add origin https:\/\/github\.com\/o\/r\.git/],
  ])("stops at a repository with %s, says what to run and changes nothing", async (_name, origin, message) => {
    personsRepository(origin ?? TARGET);
    if (!origin) git(projectDir, "remote", "remove", "origin");
    const before = personsFiles();
    await expect(publish()).rejects.toThrow(message);
    expect(personsFiles()).toEqual(before);
    expect(remoteRefs()).toEqual(["refs/heads/main"]);
  });

  it("gives a folder without a repository an empty one that remembers the target", async () => {
    await publish();

    expect(await getOriginOwnerRepo()).toEqual({ owner: OWNER, repo: REPO });
    expect(git(projectDir, "count-objects", "-v")).toMatch(/^count: 0$[\s\S]*^in-pack: 0$/m);
    expect(git(projectDir, "for-each-ref")).toBe("");
    expect(git(projectDir, "ls-files")).toBe("");
    const before = personsFiles();
    await publish();
    expect(personsFiles()).toEqual(before);
  });

  it("pushes only the built site, with .nojekyll, and no branch but gh-pages", async () => {
    const progress: [number, string][] = [];
    const { orphanSha, treeChanged } = await publish(SITE, { onProgress: (...p) => progress.push(p) });

    expect(remoteRefs()).toEqual(["refs/heads/gh-pages"]);
    expect(remoteFiles("gh-pages")).toEqual([".nojekyll", ...Object.keys(SITE)].sort());
    expect(git(bare, "show", "gh-pages:index.html")).toBe(SITE["index.html"]);
    expect(git(bare, "log", "--format=%H %an <%ae>", "gh-pages")).toBe(`${orphanSha} moss <moss@symbiosis-lab.com>\n`);
    expect(treeChanged).toBe(true);
    expect(progress.map(([percent]) => percent)).toEqual([...progress.map(([percent]) => percent)].sort((a, b) => a - b));
    expect(progress).toContainEqual([95, expect.stringContaining("Writing objects: 100%")]);
    expect(progress.at(-1)).toEqual([100, "Deployed!"]);
  });

  it("writes the custom domain as CNAME", async () => {
    await publish(SITE, { domain: "example.com" });
    expect(git(bare, "show", "gh-pages:CNAME")).toBe("example.com\n");
    expect(remoteFiles("gh-pages")).toContain(".nojekyll");
  });

  it("sends only what changed, without downloading the live files", async () => {
    const big = { ...SITE, ...Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`notes/${i}.html`, `<p>note ${i}</p>`])) };
    const first = await publish(big);
    const second = await publish({ ...big, "notes/7.html": "<p>changed</p>" });

    // The commit, the root, notes/ and the page.
    expect(ran.at(-1)!.stderr).toMatch(/Total 4 /);
    const ownDir = `${indexFile}.git`;
    const missing = git(ownDir, "rev-list", "--objects", "--missing=print", first.orphanSha).split("\n").filter((l) => l.startsWith("?"));
    expect(missing).toHaveLength(1); // the old notes/7.html; every other file is in the new copy
    expect(second.treeChanged).toBe(true);
    expect((await publish({ ...big, "notes/7.html": "<p>changed</p>" })).treeChanged).toBe(false);
  });

  it("leaves a page taken off the site in no commit gh-pages reaches", async () => {
    const words = "a page I took off my site";
    await publish({ ...SITE, "notes/private.html": `<p>${words}</p>` });
    await publish();
    await publish({ ...SITE, "index.html": "<h1>changed</h1>" });

    const reached = git(bare, "rev-list", "gh-pages").split("\n").filter(Boolean);
    expect(reached).toHaveLength(1);
    expect(spawnSync("git", ["grep", "-l", words, ...reached], { cwd: bare, env: cleanEnv(), encoding: "utf8" }).stdout).toBe("");
    expect(remoteFiles("gh-pages")).toEqual([".nojekyll", ...Object.keys(SITE)].sort());
  });

  it("says what to change on GitHub when a rule forbids replacing gh-pages", async () => {
    await publish();
    // What GitHub answers a force push under a ruleset that blocks it.
    writeFileSync(join(bare, "hooks", "pre-receive"), "#!/bin/sh\necho 'error: GH013: Repository rule violations found for refs/heads/gh-pages.' >&2\necho '- Cannot force-push to this branch' >&2\nexit 1\n", { mode: 0o755 });
    await expect(publish({ ...SITE, "index.html": "<h1>changed</h1>" })).rejects.toThrow(/rule on o\/r forbids force pushes to gh-pages.*allow force pushes to gh-pages/);
  });

  it("starts again without the old commits when gh-pages was deleted on GitHub", async () => {
    personsRepository();
    await publish();
    await publish({ ...SITE, "index.html": "<h1>changed</h1>" });
    git(bare, "update-ref", "-d", "refs/heads/gh-pages");
    await publish();
    expect(git(bare, "rev-list", "--count", "gh-pages").trim()).toBe("1");
  });

  it("runs every command where moss allows it, and writes the token to no file", async () => {
    await publish();
    await publish();
    expect(new Set(ran.map((r) => r.workingDir))).toEqual(new Set([".", siteDir]));
    const files = readdirSync(projectDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
    expect(files.some((f) => f.startsWith(`${indexFile}.git`))).toBe(true);
    expect(files.filter((f) => readFileSync(f).includes(TOKEN))).toEqual([]);
  });

  it("pushes with the token when the person's git sends GitHub's addresses over SSH", async () => {
    writeFileSync(join(root, "gitconfig"), `[url "git@github.com:"]\n\tinsteadOf = https://github.com/\n\tpushInsteadOf = https://github.com/\n`);
    // Only local files may be reached here, so git names the transport it was about to use.
    await expect(publish()).rejects.toThrow(/^git push failed: .*transport 'https' not allowed/);
  });

  it("keeps the token out of git's error", async () => {
    writeFileSync(join(root, "gitconfig"), `[url "file:///nowhere/${TOKEN}"]\n\tpushInsteadOf = ${TARGET}\n`);
    await expect(publish()).rejects.toThrow(/^git push failed: (?![\s\S]*tok-secret)[\s\S]*\/nowhere\/\*\*\*/);
  });

  it("pushes nothing when a listed file has gone from the copy", async () => {
    writeSiteCopy(SITE);
    rmSync(join(siteDir, "css/site.css"));
    await expect(deploy()).rejects.toThrow(/nothing was pushed \(missing: css\/site\.css/);
    expect(remoteRefs()).toEqual([]);
  });

  it("pushes nothing when git cannot stage the copy", async () => {
    writeSiteCopy(SITE);
    writeFileSync(`${indexFile}.lock`, "");
    await expect(deploy()).rejects.toThrow(/Failed to stage the built site.*index\.lock/);
    expect(remoteRefs()).toEqual([]);
  });
});
