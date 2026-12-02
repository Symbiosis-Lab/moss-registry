/**
 * X's article draft made before the panel opens, through the calls x.com's own
 * editor makes with the author's signed-in session: every picture uploaded,
 * then the draft created, titled and given the whole body, pictures in place.
 * The panel then opens the finished draft. Any answer in a shape moss does not
 * expect is a refusal: it is written to `web-draft-probe.json` and the editor
 * fill takes over (design: agent-memory notes/2026-11-25-x-web-draft/design.md).
 */

import { fetchUrl, httpPostMultipart, writePluginFile } from "@symbiosis-lab/moss-api";
import { base64, coverTaken, pictures, pool, readPicture, type Article, type Draft, type Picture } from "../../article-handoff";

export const TAKES = ["image/jpeg", "image/png", "image/webp"];

/**
 * Relay persisted ids, read from X's public bundle of 2026-11-25 (`C9k5HXwl.js`
 * for `cover` and `read`, `CcdxCDEp.js` for the rest). X has answered `create`,
 * `title` and `content` (2026-12-02); `cover` and `read` are from the bundle
 * alone. They change when X edits a query: an old one is refused, the fill takes over, and a plugin release
 * carries the new id.
 */
export const OPS = {
  create: { name: "articleComposerCreateDraftMutation", id: "8iSjPnFfMhHi9sz7g6SbYQ", field: "articleentity_create_draft" },
  title: { name: "articleComposerUpdateTitleMutation", id: "KlPEixJDuJj8JAFJD15Mcw", field: "articleentity_update_title" },
  content: { name: "articleComposerUpdateContentMutation", id: "KLHFs_8K7jv6SlDGb3R6Aw", field: "articleentity_update_content_state" },
  cover: { name: "articleComposerUpdateCoverMutation", id: "1tKzCCYuFyCkJ4BS56HhPg", field: "articleentity_update_cover_media" },
  read: { name: "articleComposerQuery", id: "PUZDS6I5qlWeOqaNfAhO_w", field: "article_result_by_rest_id" },
};

const UPLOAD = "https://upload.x.com/i/media/upload.json";
const GRAPHQL = "https://api.x.com/graphql";
export const draftAddress = (id: string) => `https://x.com/compose/articles/edit/${id}`;
/** X's upload takes a picture in segments of at most this. */
const SEGMENT = 4 * 1024 * 1024;
/** At once, for the site's pictures and X's uploads. */
const WIDTH = 4;

export interface WebSession {
  authToken: string;
  csrf: string;
}

/** The x.com web app's own bearer token, public in its script: with the session's cookies, X answers as the signed-in person. */
export const WEB_BEARER = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

export function webHeaders(s: { authToken: string; csrf?: string }): Record<string, string> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${WEB_BEARER}`,
    cookie: `auth_token=${s.authToken}${s.csrf ? `; ct0=${s.csrf}` : ""}`,
    "x-twitter-auth-type": "OAuth2Session",
    "x-twitter-active-user": "yes",
  };
  if (s.csrf) headers["x-csrf-token"] = s.csrf;
  return headers;
}

/** X answered a call in a shape moss does not expect. */
export class WebDraftRefused extends Error {
  constructor(readonly op: string, readonly status: number, readonly body: string) {
    super(`X refused ${op} (${status})`);
  }
}

/** The session ended: sign in again. */
export class WebSessionEnded extends Error {}

async function call(op: string, url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<unknown> {
  const r = await fetch(url, init);
  const text = await r.text();
  if (r.status === 401) throw new WebSessionEnded(`X answered 401 to ${op}`);
  if (!r.ok) throw new WebDraftRefused(op, r.status, text);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new WebDraftRefused(op, r.status, text);
  }
}

const at = (url: string, query: Record<string, string>) => `${url}?${new URLSearchParams(query)}`;

/** One picture to X's upload: its media id. */
async function upload(s: WebSession, p: Picture & { bytes: Uint8Array }): Promise<string> {
  const headers = { ...webHeaders(s), referer: "https://x.com/", origin: "https://x.com" };
  const init = (await call("INIT", at(UPLOAD, { command: "INIT", total_bytes: String(p.bytes.length), media_type: p.type, media_category: "tweet_image" }), { method: "POST", headers, body: "" })) as { media_id_string?: unknown } | null;
  const id = init?.media_id_string;
  if (typeof id !== "string" || !id) throw new WebDraftRefused("INIT", 200, JSON.stringify(init));
  for (let i = 0, segment = 0; i < p.bytes.length; i += SEGMENT, segment++) {
    const part = p.bytes.subarray(i, i + SEGMENT);
    const r = await httpPostMultipart(at(UPLOAD, { command: "APPEND", media_id: id, segment_index: String(segment) }), { files: [{ field: "media", filename: p.name, contentType: p.type, contentBase64: base64(part) }] }, { headers });
    if (r.status === 401) throw new WebSessionEnded("X answered 401 to APPEND");
    if (!r.ok) throw new WebDraftRefused("APPEND", r.status, r.text());
  }
  let state = ((await call("FINALIZE", at(UPLOAD, { command: "FINALIZE", media_id: id }), { method: "POST", headers, body: "" })) as { processing_info?: { state?: string; check_after_secs?: number } } | null)?.processing_info;
  let waited = 0;
  while (state && state.state !== "succeeded") {
    if (state.state === "failed" || waited > 30) throw new WebDraftRefused("STATUS", 200, JSON.stringify(state));
    const wait = Math.max(1, state.check_after_secs ?? 1);
    await new Promise((r) => setTimeout(r, wait * 1000));
    waited += wait;
    state = ((await call("STATUS", at(UPLOAD, { command: "STATUS", media_id: id }), { method: "GET", headers })) as { processing_info?: typeof state } | null)?.processing_info;
  }
  return id;
}

async function mutate(s: WebSession, op: (typeof OPS)[keyof typeof OPS], variables: Record<string, unknown>): Promise<Record<string, unknown>> {
  const headers = { ...webHeaders(s), "content-type": "application/json", referer: "https://x.com/compose/articles", origin: "https://x.com" };
  const answer = (await call(op.name, `${GRAPHQL}/${op.id}/${op.name}`, { method: "POST", headers, body: JSON.stringify({ queryId: op.id, variables }) })) as { data?: Record<string, unknown>; errors?: unknown } | null;
  const value = answer?.data?.[op.field];
  if (answer?.errors || !value || typeof value !== "object") throw new WebDraftRefused(op.name, 200, JSON.stringify(answer));
  return value as Record<string, unknown>;
}

type Range = { offset: number; length: number };
type XBlock = { key: string; text: string; type: string; entity_ranges: (Range & { key: number })[]; inline_style_ranges: (Range & { style: string })[] };
type XEntity = { key: string; value: { type: string; mutability: string; data: Record<string, unknown> } };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()] ?? m));
/** X refuses the whole body for a style outside its three; code and underline have none. */
const STYLE: Record<string, string> = { strong: "Bold", b: "Bold", em: "Italic", i: "Italic", s: "Strikethrough", del: "Strikethrough" };
/** X's editor has two heading levels. */
const HEADING: Record<string, string> = { h1: "header-one", h2: "header-one", h3: "header-two", h4: "header-two", h5: "header-two", h6: "header-two" };
const length = (s: string) => [...s].length;

/** `type` "code" and "divider" are atomic in X's editor: code is its own Markdown block. */
type XText = { type: string; text: string; styles: (Range & { style: string })[]; links: (Range & { url: string })[] };

/** Blocks of moss's article HTML as X's editor holds them; links in `links` until entities are numbered. */
export function htmlBlocks(html: string): XText[] {
  const out: XText[] = [];
  const lists: string[] = [];
  const styles: { style: string; at: number }[] = [];
  const links: { url: string; at: number }[] = [];
  let quote = 0;
  let pre = false;
  const cur: { block: XText | null } = { block: null };
  const here = () => length(cur.block?.text ?? "");
  const close = () => {
    const b = cur.block;
    cur.block = null;
    if (!b) return;
    const text = pre ? b.text.replace(/\n$/, "") : b.text.trim();
    if (!text) return;
    const shift = pre ? 0 : length(b.text.slice(0, b.text.length - b.text.trimStart().length));
    const end = length(text);
    const fit = <R extends Range>(r: R) => {
      const offset = Math.max(0, r.offset - shift);
      return { ...r, offset, length: Math.min(r.length, end - offset) };
    };
    out.push({ ...b, text, styles: b.styles.map(fit).filter((r) => r.length > 0), links: b.links.map(fit).filter((r) => r.length > 0) });
  };
  const open = (type: string) => {
    close();
    return (cur.block = { type: quote && type === "unstyled" ? "blockquote" : type, text: "", styles: [], links: [] });
  };
  const put = (raw: string) => {
    let text = decode(raw);
    if (!pre) {
      text = text.replace(/\s+/g, " ");
      if (!cur.block && !text.trim()) return;
      if (cur.block?.text.endsWith(" ")) text = text.replace(/^ /, "");
    }
    (cur.block ?? open("unstyled")).text += text;
  };
  for (const [, end, rawTag, attrs, text] of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) {
      put(text);
      continue;
    }
    const tag = rawTag.toLowerCase();
    if (!end) {
      if (tag in HEADING) open(HEADING[tag]);
      else if (tag === "p" || tag === "tr" || tag === "figcaption") open("unstyled");
      else if (tag === "li") open(lists.at(-1) === "ol" ? "ordered-list-item" : "unordered-list-item");
      else if (tag === "ul" || tag === "ol") (close(), lists.push(tag));
      else if (tag === "blockquote") (close(), quote++);
      else if (tag === "pre") (open("code"), (pre = true));
      else if (tag === "hr") (close(), out.push({ type: "divider", text: " ", styles: [], links: [] }));
      else if (tag === "br") { if (cur.block) cur.block.text += "\n"; }
      else if ((tag === "td" || tag === "th") && cur.block?.text.trim()) put(" | ");
      else if (tag in STYLE && !pre) styles.push({ style: STYLE[tag], at: here() });
      else if (tag === "a") links.push({ url: decode(/href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? ""), at: here() });
      continue;
    }
    if (tag in STYLE && !pre) {
      const i = styles.map((s) => s.style).lastIndexOf(STYLE[tag]);
      if (i < 0) continue;
      cur.block?.styles.push({ style: styles[i].style, offset: styles[i].at, length: here() - styles[i].at });
      styles.splice(i, 1);
    } else if (tag === "a") {
      const l = links.pop();
      if (l && /^https?:/.test(l.url)) cur.block?.links.push({ url: l.url, offset: l.at, length: here() - l.at });
    } else if (tag === "pre") (close(), (pre = false));
    else if (tag === "ul" || tag === "ol") (close(), lists.pop());
    else if (tag === "blockquote") (close(), (quote = Math.max(0, quote - 1)));
    else if (tag in HEADING || ["p", "li", "tr", "figcaption"].includes(tag)) close();
  }
  close();
  return out;
}

const key = (i: number) => `m${i.toString(36)}`;

/** A fence longer than any run of backticks in the code. */
const fence = (code: string) => "`".repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));

/** The article as X's `content_state`, each picture its media id in place. */
export function contentState(article: Article, media: Map<string, string>): { blocks: XBlock[]; entity_map: XEntity[] } {
  const blocks: XBlock[] = [];
  const entity_map: XEntity[] = [];
  const atomic = (type: string, data: Record<string, unknown>) => blocks.push({ key: key(blocks.length), text: " ", type: "atomic", entity_ranges: [{ key: entity(type, "Immutable", data), offset: 0, length: 1 }], inline_style_ranges: [] });
  const entity = (type: string, mutability: string, data: Record<string, unknown>) => (entity_map.push({ key: String(entity_map.length), value: { type, mutability, data } }), entity_map.length - 1);
  for (const b of article.blocks ?? [{ html: article.html }]) {
    if ("picture" in b) {
      const id = media.get(b.picture.url);
      if (!id) continue;
      atomic("MEDIA", { media_items: [{ media_id: id, media_category: "DraftTweetImage" }] });
      continue;
    }
    for (const h of htmlBlocks(b.html)) {
      if (h.type === "divider") { atomic("DIVIDER", {}); continue; }
      if (h.type === "code") { atomic("MARKDOWN", { markdown: `${fence(h.text)}\n${h.text}\n${fence(h.text)}` }); continue; }
      const entity_ranges = h.links.map((l) => ({ key: entity("LINK", "Mutable", { url: l.url }), offset: l.offset, length: l.length }));
      blocks.push({ key: key(blocks.length), text: h.text, type: h.type, entity_ranges, inline_style_ranges: h.styles });
    }
  }
  return { blocks, entity_map };
}

async function probe(e: unknown, made?: string): Promise<void> {
  const answer = e instanceof WebDraftRefused ? { op: e.op, status: e.status, answer: e.body.slice(0, 2048) } : { error: e instanceof Error ? e.message : String(e) };
  const ids = Object.fromEntries(Object.values(OPS).map((o) => [o.name, o.id]));
  await writePluginFile("web-draft-probe.json", JSON.stringify({ at: new Date().toISOString(), ...answer, draft: made ?? null, ids }, null, 2)).catch(() => {});
}

/** Throws unless X answers that it holds this article as a draft, in its bundle's own word (`CcdxCDEp.js`). */
async function isDraft(s: WebSession, id: string): Promise<void> {
  const { result } = (await mutate(s, OPS.read, { articleEntityId: id, includeReader: false })) as { result?: { rest_id?: unknown; lifecycle_state?: { lifecycle?: unknown } } };
  if (result?.rest_id !== id || result.lifecycle_state?.lifecycle !== "Draft") throw new WebDraftRefused(OPS.read.name, 200, JSON.stringify(result ?? null));
}

/**
 * The whole draft, made before the panel opens: `complete` when it holds the
 * article, less the pictures it names `missing`. `existing` is a draft an
 * earlier send made, written again in place. A draft X made but would not fill
 * comes back without `complete`, for the editor fill to finish in place. Null
 * when the session has ended; a refusal before the draft exists throws, and so
 * does an `existing` one X does not answer is still a draft.
 */
export async function makeDraft(s: WebSession | null, article: Article, existing?: string): Promise<Draft | null> {
  if (!s) return null;
  let made: string | undefined;
  let coverPlaced = false;
  try {
    if (existing) {
      await isDraft(s, existing);
      made = existing;
    }
    const cover = coverTaken(article, TAKES);
    const read = await pool(pictures(article, TAKES).taken, WIDTH, (url) => readPicture({ fetchUrl }, url));
    const coverRead = cover ? await readPicture({ fetchUrl }, cover) : null;
    const ready = read.filter((p): p is Picture & { bytes: Uint8Array } => !!p.bytes);
    const missing = read.filter((p) => !p.bytes).map((p) => p.url);
    const ids = await pool(ready, WIDTH, (p) => upload(s, p));
    const media = new Map(ready.map((p, i) => [p.url, ids[i]]));
    let id = existing;
    if (!id) {
      const created = await mutate(s, OPS.create, { content_state: { blocks: [], entity_map: [] }, title: "" });
      const answered = (created.article_entity_results as { result?: { rest_id?: unknown } } | undefined)?.result?.rest_id;
      if (typeof answered !== "string" || !answered) throw new WebDraftRefused(OPS.create.name, 200, JSON.stringify(created));
      id = answered;
    }
    made = id;
    await mutate(s, OPS.title, { articleEntityId: id, title: article.title });
    if (coverRead) coverPlaced = await setCover(s, id, coverRead);
    if (cover && !coverPlaced) missing.push(cover);
    await mutate(s, OPS.content, { article_entity: id, content_state: contentState(article, media) });
    return { id, url: draftAddress(id), complete: true, coverPlaced, missing: [...new Set(missing)] };
  } catch (e) {
    if (e instanceof WebSessionEnded && !made) return null;
    console.warn(`X: draft not ${existing ? "written again" : "made"} through X's web calls: ${e instanceof Error ? e.message : e}`);
    await probe(e, made ?? existing);
    if (made) return { id: made, url: draftAddress(made), coverPlaced };
    throw e;
  }
}

/** Whether X took the cover; a refused one leaves the rest of the draft to be made. */
async function setCover(s: WebSession, id: string, p: Picture): Promise<boolean> {
  if (!p.bytes) return false;
  try {
    const media_id = await upload(s, { ...p, bytes: p.bytes });
    await mutate(s, OPS.cover, { articleEntityId: id, coverMedia: { media_id, media_category: "DraftTweetImage" } });
    return true;
  } catch (e) {
    if (e instanceof WebSessionEnded) throw e;
    console.warn(`X: cover not set: ${e instanceof Error ? e.message : e}`);
    await probe(e, id);
    return false;
  }
}
