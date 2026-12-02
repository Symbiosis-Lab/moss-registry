#!/usr/bin/env node
// Refuse a plugin whose min_moss_version is above the newest released moss:
// the catalog would list it, and no moss anyone has could install it. A pull
// request labelled waiting-on-release (WAITING_ON_RELEASE=true) is let through,
// for a plugin written against a moss that is about to ship.
//
//   node .github/scripts/release-floor.mjs plugins/<id> [plugins/<id> ...]
//
// The newest release is the highest v* tag of the public moss repository, or
// MOSS_NEWEST_RELEASE when it is set.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { MOSS_VERSION_RE, cmpSemver } from "./registry-rules.mjs";

const MOSS_REPO = "https://github.com/Symbiosis-Lab/moss";

/** The highest release version among `git ls-remote --tags` output lines. */
export function newestRelease(lsRemote) {
  let newest = null;
  for (const line of lsRemote.split("\n")) {
    const m = line.match(/refs\/tags\/v(\d+\.\d+\.\d+)$/);
    if (m && (newest === null || cmpSemver(m[1], newest) > 0)) newest = m[1];
  }
  return newest;
}

/** One line per plugin whose floor no released moss meets. */
export function floorProblems(plugins, newest) {
  return plugins
    .filter(({ floor }) => floor !== undefined && MOSS_VERSION_RE.test(String(floor)) && cmpSemver(floor, newest) > 0)
    .map(({ dir, floor }) => `${dir}: min_moss_version ${floor} is above the newest released moss, ${newest}`);
}

function main(dirs) {
  const newest =
    process.env.MOSS_NEWEST_RELEASE ||
    newestRelease(execFileSync("git", ["ls-remote", "--tags", "--refs", MOSS_REPO, "v*"], { encoding: "utf8" }));
  if (!newest) throw new Error(`no release tag found at ${MOSS_REPO}`);
  const plugins = dirs.map((dir) => {
    let floor;
    try {
      floor = JSON.parse(readFileSync(join(dir, "assets", "manifest.json"), "utf8")).min_moss_version;
    } catch {} // an unreadable manifest is the validator's to report
    return { dir, floor };
  });
  const problems = floorProblems(plugins, newest);
  if (problems.length === 0) return 0;
  const waiting = process.env.WAITING_ON_RELEASE === "true";
  for (const p of problems) console.error(waiting ? `note: ${p} (waiting-on-release)` : p);
  if (waiting) return 0;
  console.error("Label the pull request waiting-on-release to hold it until that moss ships (WAITING_ON_RELEASE=true locally).");
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
