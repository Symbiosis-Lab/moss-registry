// Prints those of the given plugin directories whose channel signs in, one per
// line. A manifest that will not parse is the validator's to report.
//
//   node .github/scripts/signs-in.mjs plugins/*

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { signsIn } from "./registry-rules.mjs";

for (const dir of process.argv.slice(2)) {
  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync(join(dir, "assets", "manifest.json"), "utf8"));
  } catch {}
  if (signsIn(manifest)) console.log(dir);
}
