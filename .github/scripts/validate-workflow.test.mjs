// validate.yml's "generated directories" step, run as written on a made-up repository.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const yml = readFileSync(join(import.meta.dirname, "..", "workflows", "validate.yml"), "utf8");
const body = yml.split("- name: Refuse hand edits to generated plugins")[1].split("run: |\n")[1].split(/\n(?= {0,8}\S)/)[0]
  .replaceAll("${{ github.repository }}", "us/registry");

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));

/** The step's result for a pull request from `branch` that turns the files of `before` into `after`. */
function check(branch, before, after) {
  const dir = mkdtempSync(join(tmpdir(), "validate-workflow-"));
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = (files) => {
    rmSync(join(dir, "plugins"), { recursive: true, force: true });
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    git("add", "-A");
    git("commit", "-q", "-m", "c");
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q");
    const BASE_SHA = commit(before);
    const HEAD_SHA = commit(after);
    const r = spawnSync("bash", ["-e", "-c", body], { cwd: dir, encoding: "utf8", env: { ...env, BASE_SHA, HEAD_SHA, HEAD_REF: branch, HEAD_REPO: "us/registry" } });
    return { status: r.status, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const written = { "plugins/a/x.ts": "1" };
const copied = { "plugins/b/x.ts": "1", "plugins/b/.generated": "" };
const SYNC = "sync/first-party";

test("the sync may not replace a plugin that is written here, nor put the marker back on it", () => {
  const { status, out } = check(SYNC, { ...written, ...copied }, { "plugins/a/x.ts": "0", "plugins/a/.generated": "", ...copied, "plugins/b/x.ts": "2" });
  assert.equal(status, 1, out);
  assert.match(out, /plugins\/a is written in this repository/);
});

test("the sync updates a copied plugin and adds a new one", () => {
  assert.equal(check(SYNC, { ...written, ...copied }, { ...written, ...copied, "plugins/b/x.ts": "2" }).status, 0);
  assert.equal(check(SYNC, written, { ...written, ...copied }).status, 0);
});

test("a pull request edits a plugin that is written here, not a copied one", () => {
  assert.equal(check("fix", { ...written, ...copied }, { ...copied, "plugins/a/x.ts": "2" }).status, 0);
  assert.equal(check("fix", { ...written, ...copied }, { ...written, ...copied, "plugins/b/x.ts": "2" }).status, 1);
});
