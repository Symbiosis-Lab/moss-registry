import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { newestRelease, floorProblems } from "./release-floor.mjs";

const script = fileURLToPath(new URL("./release-floor.mjs", import.meta.url));

test("the newest release is the highest version tag, not the last listed", () => {
  const out = ["a\trefs/tags/v0.15.9", "b\trefs/tags/v0.15.30", "c\trefs/tags/v0.15.4", "d\trefs/tags/v0.16.0-beta.1", "e\trefs/tags/nightly"].join("\n");
  assert.equal(newestRelease(out), "0.15.30");
  assert.equal(newestRelease(""), null);
});

test("a floor above the newest release is refused; at or below it, or absent, passes", () => {
  const plugins = [
    { dir: "plugins/above", floor: "0.15.31" },
    { dir: "plugins/next-minor", floor: "0.16.0" },
    { dir: "plugins/equal", floor: "0.15.30" },
    { dir: "plugins/below", floor: "0.15.4" },
    { dir: "plugins/none", floor: undefined },
    { dir: "plugins/unreadable", floor: "whenever" },
  ];
  assert.deepEqual(
    floorProblems(plugins, "0.15.30").map((p) => p.split(":")[0]),
    ["plugins/above", "plugins/next-minor"],
  );
});

test("the waiting-on-release label lets a plugin ahead of the release through", () => {
  const root = mkdtempSync(join(tmpdir(), "release-floor-"));
  try {
    const dir = join(root, "p");
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "manifest.json"), JSON.stringify({ name: "p", min_moss_version: "0.16.0" }));
    const run = (env) => spawnSync("node", [script, dir], { encoding: "utf8", env: { ...process.env, MOSS_NEWEST_RELEASE: "0.15.30", WAITING_ON_RELEASE: "", ...env } });
    const refused = run({});
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /min_moss_version 0\.16\.0 is above the newest released moss, 0\.15\.30/);
    assert.equal(run({ WAITING_ON_RELEASE: "true" }).status, 0);
    assert.equal(run({ MOSS_NEWEST_RELEASE: "0.16.0" }).status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
