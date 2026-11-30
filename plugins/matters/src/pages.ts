/**
 * The site's pages that have a Matters article copy: a Matters article
 * address in their `syndicated:` list.
 */

import { listFiles, readFile } from "@symbiosis-lab/moss-api";
import { parseFrontmatter } from "./converter";
import { isMattersUrl, extractShortHash } from "./domain";

export interface PageWithCopy {
  shortHash: string;
  /** The copy's address, from `syndicated:`. */
  url: string;
  path: string;
  title: string;
  uid: string | null;
}

function skipped(file: string): boolean {
  return (
    file.startsWith("node_modules/") ||
    file.startsWith("_drafts/") ||
    file.startsWith(".") ||
    file === "index.md" ||
    file === "README.md"
  );
}

export async function scanLocalArticles(): Promise<PageWithCopy[]> {
  const pages: PageWithCopy[] = [];
  try {
    for (const file of (await listFiles()).filter((f) => f.endsWith(".md") && !skipped(f))) {
      try {
        const frontmatter = parseFrontmatter(await readFile(file))?.frontmatter;
        const syndicated = frontmatter?.syndicated;
        if (!Array.isArray(syndicated)) continue;
        for (const url of syndicated) {
          if (typeof url !== "string" || !isMattersUrl(url)) continue;
          // A collection or moment address has no article hash.
          const shortHash = extractShortHash(url);
          if (!shortHash) continue;
          pages.push({
            shortHash,
            url,
            path: file,
            title: (frontmatter?.title as string) || file,
            uid: typeof frontmatter?.uid === "string" ? frontmatter.uid : null,
          });
          break;
        }
      } catch {
        // An unreadable page has no copy to sync.
      }
    }
  } catch (error) {
    console.warn(`Failed to scan local pages: ${error}`);
  }
  return pages;
}

/** The Matters user named in the folder's copy addresses, or null. */
export async function detectBoundUser(): Promise<string | null> {
  for (const page of await scanLocalArticles()) {
    const user = page.url.match(/\/@([^/]+)\//)?.[1];
    if (user) return user;
  }
  return null;
}
