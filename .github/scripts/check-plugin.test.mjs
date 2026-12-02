import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../scripts/check-plugin", import.meta.url));
// NODE_TEST_CONTEXT would make the plugin's own `node --test` report here instead of failing.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "NODE_TEST_CONTEXT" && !k.startsWith("GIT_")));
const json = (value) => JSON.stringify(value, null, 2);
const declared = { name: "demo-plugin", version: "0.1.0", network: { hosts: [] }, contributes: { public_data: { keys: ["a"] } } };

/** Runs check-plugin on plugins/demo-plugin holding `files`. */
function check(t, files) {
  const root = mkdtempSync(join(tmpdir(), "check-plugin-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, body] of Object.entries(files)) {
    const file = join(root, "plugins/demo-plugin", path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, body);
  }
  const r = spawnSync("bash", [script, "plugins/demo-plugin"], { cwd: root, env, encoding: "utf8" });
  return { status: r.status, output: r.stdout + r.stderr };
}

test("an invalid manifest is refused with the validator's reason", (t) => {
  const r = check(t, { "assets/manifest.json": json({ ...declared, version: "not-a-version" }) });
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /manifest.version "not-a-version" is not valid semver/);
});

test("a plugin without a manifest is built and refused by the validator", (t) => {
  const pkg = { name: "demo-plugin", version: "0.1.0" };
  const r = check(t, {
    "package.json": json({ ...pkg, scripts: { build: "true" } }),
    "package-lock.json": json({ ...pkg, lockfileVersion: 3, packages: { "": pkg } }),
  });
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /missing assets\/manifest.json/);
});

test("a declared plugin's unit tests run and refuse it", (t) => {
  const r = check(t, {
    "assets/manifest.json": json(declared),
    "test/demo.test.mjs": 'import assert from "node:assert"; assert.equal(1, 2, "declared test ran");\n',
  });
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /declared test ran/);
});
