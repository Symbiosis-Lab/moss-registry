// publish.yml's shell steps, run as written with `gh` and friends stubbed.
// The sign job deliberately runs no code from this repository, so the steps
// stay inline in the workflow and are tested by reading them out of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const yml = readFileSync(join(import.meta.dirname, "..", "workflows", "publish.yml"), "utf8").split("\n");

/** The lines of a job or step: everything indented deeper than its header. */
function block(lines, start, indent) {
  let end = start + 1;
  while (end < lines.length && (lines[end] === "" || lines[end].search(/\S/) > indent)) end++;
  return lines.slice(start + 1, end);
}

function job(name) {
  const start = yml.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `no job ${name}`);
  return block(yml, start, 2);
}

function step(jobName, name) {
  const lines = job(jobName);
  const start = lines.indexOf(`      - name: ${name}`);
  assert.notEqual(start, -1, `no step ${name}`);
  return block(lines, start, 6);
}

/** A step's `run: |` script, with the YAML indent removed. */
function script(jobName, name) {
  const lines = step(jobName, name);
  const start = lines.indexOf("        run: |");
  assert.notEqual(start, -1, `${name} has no run block`);
  return block(lines, start, 8).map((l) => l.slice(10)).join("\n");
}

/** Runs `body` as Actions would, with the named commands stubbed on PATH. */
function runStep(body, stubs, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "publish-workflow-"));
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    for (const [name, text] of Object.entries(stubs)) {
      writeFileSync(join(bin, name), `#!/bin/bash\necho "${name} $*" >> "$CALLS"\n${text}\n`);
      chmodSync(join(bin, name), 0o755);
    }
    mkdirSync(join(dir, "public"));
    for (const f of ["index.json", "revoked.json"]) writeFileSync(join(dir, "public", f), "{}\n");
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    const out = spawnSync("bash", ["-e", "-c", body], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CALLS: calls, ...env },
    });
    return {
      status: out.status,
      stdout: out.stdout + out.stderr,
      calls: readFileSync(calls, "utf8").split("\n").filter(Boolean),
      signed: ["index.json.minisig", "revoked.json.minisig"].filter((f) => existsSync(join(dir, "public", f))),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SIGN = "Sign index.json and revoked.json";
const signStubs = {
  minisign: 'while [ $# -gt 0 ]; do [ "$1" = -m ] && touch "$2.minisig"; shift; done',
};

test("an empty signing key stops the sign step before anything is signed", () => {
  const r = runStep(script("sign", SIGN), signStubs, { SIGNING_KEY: "", SERIAL: "7" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /::error::MOSS_REGISTRY_SIGNING_KEY/);
  assert.deepEqual(r.calls, []);
  assert.deepEqual(r.signed, []);
});

test("with a signing key both documents are signed", () => {
  const r = runStep(script("sign", SIGN), signStubs, { SIGNING_KEY: "not a real key", SERIAL: "7" });
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(r.signed, ["index.json.minisig", "revoked.json.minisig"]);
});

test("minisign is installed in a step of its own, before the sign step", () => {
  const lines = job("sign");
  const install = lines.indexOf("      - name: Install minisign");
  assert.ok(install !== -1 && install < lines.indexOf(`      - name: ${SIGN}`));
  assert.doesNotMatch(script("sign", SIGN), /apt-get|sudo/);
  assert.equal(lines.filter((l) => l.includes("secrets.")).length, 1);
});

test("the deploy job runs only after a successful sign, and checks signatures before Pages", () => {
  const lines = job("deploy");
  assert.ok(lines.includes("    needs: sign"));
  assert.ok(lines.includes("    if: always() && needs.sign.result == 'success'"));
  const check = lines.indexOf("      - name: Check the signatures against the pinned keys");
  const pages = lines.indexOf("        uses: actions/deploy-pages@v4");
  assert.ok(check !== -1 && pages !== -1 && check < pages);
});

/** The deploy job's steps that use `action`, each as its lines. */
function deploySteps(action) {
  const lines = job("deploy");
  const starts = lines.flatMap((l, i) => (l.startsWith("      - ") ? [i] : []));
  return starts.map((s) => [lines[s], ...block(lines, s, 6)].map((l) => l.trim().replace(/^- /, ""))).filter((s) => s.some((l) => l.startsWith(`uses: ${action}@`)));
}

test("a re-run deploys its own artifact, not one of two with the same name", () => {
  const [upload] = deploySteps("actions/upload-pages-artifact");
  const name = upload.find((l) => l.startsWith("name: "))?.slice("name: ".length);
  assert.match(name ?? "", /\$\{\{ github\.run_attempt \}\}/);
  for (const deploy of deploySteps("actions/deploy-pages")) assert.ok(deploy.includes(`artifact_name: ${name}`));
});

test("a deploy that fails is tried once more, and a second failure fails the job", () => {
  const [first, second, ...more] = deploySteps("actions/deploy-pages");
  assert.ok(first.includes("id: deploy") && first.includes("continue-on-error: true"));
  assert.ok(second?.includes("if: steps.deploy.outcome == 'failure'"));
  assert.ok(!second.some((l) => l.startsWith("continue-on-error")));
  assert.deepEqual(more, []);
});

test("a scheduled run cuts no releases, so a plugin that will not build cannot stop the re-signing", () => {
  for (const name of ["release", "starters", "native-plan"]) {
    assert.ok(job(name).includes("    if: github.event_name != 'schedule'"), name);
  }
  // A skipped job's result is "skipped", which these comparisons let through.
  assert.match(job("index").find((l) => l.startsWith("    if:")), /needs\.release\.result != 'failure'/);
});

const PRUNE = "Delete index releases past the newest five";
const TAGS = ["index-60", "index-59-2", "index-59", "index-58", "index-57", "index-56", "index-55", "pdf-ocr-v1.0.0", "index-v1.0.0"];
const list = `if [ "$2" = list ]; then printf '%s\\n' ${TAGS.join(" ")}; exit 0; fi`;
const pruneEnv = { GH_TOKEN: "t", GITHUB_REPOSITORY: "acme/registry" };

test("pruning deletes only old index releases and never asks to delete a tag", () => {
  const r = runStep(script("deploy", PRUNE), { gh: `${list}\n[[ "$*" != *--cleanup-tag* ]] || { echo "HTTP 422: Cannot delete this tag" >&2; exit 1; }` }, pruneEnv);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(r.calls.filter((c) => c.startsWith("gh release delete")).map((c) => c.split(" ")[3]), ["index-56", "index-55"]);
  assert.doesNotMatch(r.stdout, /::warning::/);
});

test("a release that cannot be deleted is warned about, and the rest are still tried", () => {
  const r = runStep(script("deploy", PRUNE), { gh: `${list}\necho "HTTP 422: Repository rule violations found" >&2; exit 1` }, pruneEnv);
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.calls.filter((c) => c.startsWith("gh release delete")).length, 2);
  assert.match(r.stdout, /::warning::could not delete release index-56/);
});

test("pruning cannot fail the job, so verify always runs after a deploy", () => {
  assert.ok(step("deploy", PRUNE).includes("        continue-on-error: true"));
  assert.doesNotMatch(script("deploy", "Publish the same files as the Latest release"), /release delete/);
  const verify = job("verify");
  assert.ok(verify.includes("    needs: deploy"));
  assert.ok(verify.includes("    if: always() && needs.deploy.result == 'success'"));
});

const CHECK_URLS = "Check the signatures at both addresses";

test("a signature check that fails is retried until it passes, at each address", () => {
  const r = runStep(script("verify", CHECK_URLS), { node: '[ "$(grep -cF "node $*" "$CALLS")" -ge 3 ]', sleep: "exit 0" });
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.calls.filter((c) => c.startsWith("node ")).length, 6);
  assert.equal(r.calls.filter((c) => c.startsWith("sleep ")).length, 4);
});

test("a signature check that never passes fails after five tries", () => {
  const r = runStep(script("verify", CHECK_URLS), { node: "exit 1", sleep: "exit 0" });
  assert.equal(r.status, 1);
  assert.equal(r.calls.filter((c) => c.startsWith("node ")).length, 5);
});

test("native-plan picks the native plugin and leaves a declared one to the plugins job", () => {
  const scripts = join(import.meta.dirname);
  const setup = [
    `mkdir -p .github plugins/declared/assets plugins/program/assets plugins/bundle/assets`,
    `ln -s "${scripts}" .github/scripts`,
    `echo '{"name":"declared","version":"1.0.0","contributes":{"blocks":{}}}' > plugins/declared/assets/manifest.json`,
    `echo '{"name":"program","version":"1.0.0","contributes":{"derivations":{"p":{"run":{"artifact":[{"kind":"download","platform":"linux-x64"}]}}}}}' > plugins/program/assets/manifest.json`,
    `echo '{"name":"bundle","version":"1.0.0","entry":"main.js"}' > plugins/bundle/assets/manifest.json`,
  ].join("\n");
  // This step opens with `- id: plan`, so `script` cannot find it by name.
  const lines = job("native-plan");
  const run = lines.indexOf("        run: |", lines.indexOf("        name: List native plugins whose release tag is missing"));
  const plan = block(lines, run, 8).map((l) => l.slice(10)).join("\n");
  const r = runStep(`${setup}\n${plan}\ncat "$GITHUB_OUTPUT"`, { gh: "exit 1" }, { GITHUB_OUTPUT: "out", GITHUB_REPOSITORY: "o/r" });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^plugins=plugins\/program$/m);
});

test("a declared plugin is released from assets/ with no install or build", () => {
  const setup = [
    `export GITHUB_WORKSPACE="$PWD"`,
    `mkdir -p .github plugins/declared/assets`,
    `ln -s "${import.meta.dirname}" .github/scripts`,
    `echo '{"name":"declared","version":"1.0.0","contributes":{"blocks":{}}}' > plugins/declared/assets/manifest.json`,
    `echo '<svg/>' > plugins/declared/assets/icon.svg`,
  ].join("\n");
  const stubs = { gh: '[ "$1 $2" = "release view" ] && exit 1; exit 0', npm: "exit 0" };
  const r = runStep(`${setup}\n${script("release", "Build and release every plugin whose tag is missing")}\nunzip -l declared-1.0.0.zip`, stubs, { GITHUB_REPOSITORY: "o/r", GITHUB_SHA: "abc" });
  assert.equal(r.status, 0, r.stdout);
  assert.ok(r.calls.some((c) => c.startsWith("gh release create declared-v1.0.0 declared-1.0.0.zip declared-1.0.0-icon.svg")), r.calls.join("\n"));
  assert.ok(!r.calls.some((c) => c.startsWith("npm")), "a declared plugin is not built");
  assert.match(r.stdout, /\bmanifest\.json\n/);
});
