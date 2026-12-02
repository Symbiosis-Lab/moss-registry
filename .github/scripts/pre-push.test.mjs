import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const hook = fileURLToPath(new URL("../../.githooks/pre-push", import.meta.url));
// Under a git hook these point git at the repository being pushed.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
const zero = "0".repeat(40);

/** A repository whose scripts/check-plugin refuses plugins/bad. */
function repo(t) {
  const dir = mkdtempSync(join(tmpdir(), "pre-push-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", ...args], { cwd: dir, env, encoding: "utf8" }).trim();
  const commit = (path) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), `${Math.random()}`);
    git("add", "-A");
    git("commit", "-qm", path);
    return git("rev-parse", "HEAD");
  };
  mkdirSync(join(dir, "scripts"));
  writeFileSync(join(dir, "scripts/check-plugin"), '#!/bin/sh\n[ "$1" != plugins/bad ]\n');
  chmodSync(join(dir, "scripts/check-plugin"), 0o755);
  copyFileSync(hook, join(dir, "pre-push"));
  git("init", "-qb", "main");
  git("update-ref", "refs/remotes/origin/main", commit("README.md"));
  const push = (local, remote) => {
    const r = spawnSync("bash", ["pre-push"], { cwd: dir, env, input: `refs/heads/b ${local} refs/heads/b ${remote}\n`, encoding: "utf8" });
    return { status: r.status, checked: r.stdout.match(/(?<=checking )\S+/g) ?? [] };
  };
  return { git, commit, push };
}

test("a push checks the plugins the branch changes and refuses on a failure", (t) => {
  const { commit, push } = repo(t);
  assert.deepEqual(push(commit("plugins/good/a"), zero), { status: 0, checked: ["plugins/good"] });
  assert.deepEqual(push(commit("plugins/bad/a"), zero), { status: 1, checked: ["plugins/bad", "plugins/good"] });
});

test("a push that touches no plugin checks nothing", (t) => {
  const { commit, push } = repo(t);
  assert.deepEqual(push(commit("docs/plugins/a"), zero), { status: 0, checked: [] });
});

test("a push leaves out what the branch merged in from main", (t) => {
  const { git, commit, push } = repo(t);
  git("checkout", "-qb", "b");
  const pushed = commit("plugins/good/a");
  git("checkout", "-q", "main");
  git("update-ref", "refs/remotes/origin/main", commit("plugins/bad/a"));
  git("checkout", "-q", "b");
  git("merge", "-q", "--no-edit", "main");
  assert.deepEqual(push(git("rev-parse", "HEAD"), pushed), { status: 0, checked: ["plugins/good"] });
});

test("a plugin main also changed is still checked when the branch changes it", (t) => {
  const { git, commit, push } = repo(t);
  git("checkout", "-qb", "b");
  const pushed = commit("plugins/bad/mine");
  git("checkout", "-q", "main");
  git("update-ref", "refs/remotes/origin/main", commit("plugins/bad/theirs"));
  git("checkout", "-q", "b");
  git("merge", "-q", "--no-edit", "main");
  assert.deepEqual(push(git("rev-parse", "HEAD"), pushed), { status: 1, checked: ["plugins/bad"] });
});

test("a push is refused when there is no origin/main to compare with", (t) => {
  const { git, commit, push } = repo(t);
  git("update-ref", "-d", "refs/remotes/origin/main");
  assert.equal(push(commit("plugins/good/a"), zero).status, 1);
});
