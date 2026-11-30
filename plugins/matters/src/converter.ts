/** Reads a page's frontmatter. */

import type { ParsedFrontmatter } from "./types";

// ============================================================================
// Frontmatter Handling
// ============================================================================

/**
 * Parse frontmatter from markdown content
 */
export function parseFrontmatter(content: string): ParsedFrontmatter | null {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    return null;
  }

  const frontmatterStr = match[1];
  const body = match[2];

  const frontmatter: Record<string, unknown> = {};
  const lines = frontmatterStr.split("\n");
  let currentKey = "";
  let currentArray: string[] = [];

  // Strip a surrounding quote pair. Double-quoted per the plugin's own
  // emission; single-quoted per serde_yaml's normalized form (moss's uid
  // stamping and editor round-trips rewrite every synced file with it, and it
  // single-quotes any scalar that would otherwise read as number/bool). YAML
  // escapes ' as '' inside single-quoted style, so unescape those.
  const unquote = (raw: string): string => {
    const dq = raw.match(/^"(.*)"$/);
    if (dq) return dq[1];
    const sq = raw.match(/^'(.*)'$/);
    if (sq) return sq[1].replace(/''/g, "'");
    return raw;
  };

  for (const line of lines) {
    // Accept both the plugin's `  - "item"` and serde_yaml's `- item` forms.
    const listItem = line.match(/^( {2})?- (.*)$/);
    if (listItem) {
      currentArray.push(unquote(listItem[2].trim()));
    } else if (line.includes(":")) {
      // Save previous array if any
      if (currentKey && currentArray.length > 0) {
        frontmatter[currentKey] = currentArray;
        currentArray = [];
      }

      const colonIndex = line.indexOf(":");
      const key = line.substring(0, colonIndex);
      const rest = line.substring(colonIndex + 1).trim();

      if (rest === "") {
        // Array or object key (e.g., "tags:")
        currentKey = key;
        currentArray = [];
      } else {
        // Simple key-value pair
        currentKey = "";
        frontmatter[key] = unquote(rest);
      }
    }
  }

  // Save last array if any
  if (currentKey && currentArray.length > 0) {
    frontmatter[currentKey] = currentArray;
  }

  return { frontmatter, body };
}
