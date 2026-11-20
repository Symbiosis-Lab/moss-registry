import type { CopyJob } from "./types";

/** The most characters a Threads text attachment holds. */
export const ARTICLE_LIMIT = 10000;

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The article's words as plain text, paragraphs and list items on their own lines; pictures and markup are dropped. */
export function articleText(article: CopyJob["article"]): string {
  if (!article) return "";
  const html = article.blocks ? article.blocks.map((b) => ("html" in b ? b.html : "")).join("") : article.html;
  return html
    .replace(/<(script|style|figure)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<\/(p|h[1-6]|li|blockquote|pre|div|ul|ol)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== "#") return entities[e.toLowerCase()] ?? m;
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(code);
    })
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
