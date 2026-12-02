/**
 * Writes the visitor's words into the manifest from the `WORDS` table of
 * moss-booking.js: one field per word, its default shown as the placeholder,
 * and the Chinese table as the field's translation.
 *
 *   node plugins/booking/words.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const asset = (name) => new URL(`assets/${name}`, import.meta.url);

/** The manifest's text with its words as moss-booking.js has them. */
export function withWords(manifest) {
  const source = readFileSync(asset("moss-booking.js"), "utf8");
  const from = source.indexOf("const WORDS = {");
  const words = new Function(`${source.slice(from, source.indexOf("\n};", from) + 3)} return WORDS;`)();
  const next = JSON.parse(manifest);
  const field = next.contributes.site_settings.settings.find((f) => f.key === "words");
  field.fields = Object.entries(words.en).map(([key, text]) => ({ key, type: "string", label: text, placeholder: text }));
  const zh = next.translations.zh;
  for (const [key, text] of Object.entries(words.en)) zh[text] ??= words.zh[key];
  return `${JSON.stringify(next, null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(asset("manifest.json"), withWords(readFileSync(asset("manifest.json"), "utf8")));
}
