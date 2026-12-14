/**
 * An article handed to a network that has an editor and no posting API: moss
 * puts it into the network's own editor in the action panel, where the author
 * checks and publishes it. Where moss cannot fill the editor, the panel shows
 * the article with one button, which copies it as formatted text and opens
 * the editor for the author to paste.
 *
 * Shared by the channel plugins in this repository, so it takes moss-api's
 * calls as an argument (this file has no node_modules of its own). It moves
 * into moss-api when moss fills the editor itself or a plugin outside this
 * repository needs it.
 */
import type { openBrowser } from "@symbiosis-lab/moss-api";
import { sha256 } from "./browser-sign-in";

export type ArticleBlock = { html: string } | { picture: { url: string; alt: string } };

export interface Article {
  title: string;
  html: string;
  /** The page's own `description`, when it has one. */
  description?: string | null;
  /** `html` as an editor is given it, split at its pictures. */
  blocks?: ArticleBlock[];
  /** The page's cover picture, an absolute address. */
  cover?: string | null;
}

/** moss-api's `EditorFill` and its answer. */
export type FillPicture = { url: string; name: string; type: string; base64: string };
export type FillPart = { html: string } | { picture: FillPicture };
/** An editor's own control that takes one picture; each is a selector or `text:<words>`, a button's text or label. */
export interface EditorControl {
  open: string;
  field: string;
  confirm?: string;
  /** One more of these shows once the picture is in. */
  done: string;
}
export interface Fill {
  /** `picture`: the editor's control for a picture at the caret; each picture goes through it. */
  editor: { body: string; title?: string; ready?: string; rehosts?: boolean; at?: string[]; picture?: EditorControl };
  title?: string;
  parts: FillPart[];
  rules?: { headings?: "two-levels"; tables?: "rows"; code?: "paragraphs" };
  timeout_ms?: number;
  /** Set before the body is filled. */
  cover?: EditorControl & { picture: FillPicture };
  /** Another fill follows: the panel stays out of sight. */
  more?: boolean;
}
export interface FillAnswer {
  result: "filled" | "no-editor" | "refused";
  placed: number;
  missing: string[];
  url: string;
  /** Absent from a moss without the cover step. */
  cover?: "placed" | "missing";
  /** The draft already showed a cover, and it stayed. */
  cover_kept?: boolean;
  /** Why the editor refused, in moss's fixed words; "not-cleared": it kept the old article through moss's delete. */
  why?: "no-upload" | "no-body" | "no-change" | "not-cleared" | "repeated" | "differs" | "threw";
}

/** The answer for a copy that waits in an editor: moss records where, and nothing to paste by hand. */
export interface HandoffResult {
  success: boolean;
  message?: string;
  copy: {
    /** The published copy; its address is its id, since moss does not edit one. */
    id?: string;
    url?: string;
    handoff?: { text: string; open_url: string; id?: string; missing?: string[]; scheduled?: boolean };
    /** The network was asked for the draft by its id and called it one. */
    draft?: boolean;
    refused?: { cause: "content"; message: string };
    absent?: boolean;
  };
}

/** `id` is the draft's, when the network made one: the next send reopens it. `missing`: the addresses of the pictures the editor did not take. */
export const handoffResult = (url: string, id?: string, missing: string[] = []): HandoffResult => ({
  success: true,
  copy: { handoff: { text: "", open_url: url, ...(id ? { id } : {}), ...(missing.length ? { missing } : {}) } },
});

/** Where the network says an article stands that was asked for by its draft's id. */
export type Standing = "draft" | "scheduled" | "gone" | { url: string };

/** `find_copy`'s answer for the draft `at`. Only "draft" lets moss write into it; "gone" lets it make a new one. */
export function foundStanding(at: { id: string; url: string }, standing: Standing): HandoffResult {
  if (typeof standing === "object") return { success: true, copy: { id: standing.url, url: standing.url } };
  const { copy } = handoffResult(at.url, at.id);
  switch (standing) {
    case "gone": return { success: true, copy: { absent: true } };
    case "draft": return { success: true, copy: { ...copy, draft: true } };
    case "scheduled": return { success: true, copy: { handoff: { ...copy.handoff!, scheduled: true } } };
    default: return standing satisfies never;
  }
}

/** A copy the author listed by its address under `syndicated:`: moss keeps the address as its id, and no API takes one. */
export const listedByAddress = (previous: { id: string; url: string }) => previous.id === previous.url;

const draftId = (url: string) => new URL(url).pathname.split("/").filter(Boolean).pop() ?? url;

/** A refusal said before anything is sent. */
export const refusedContent = (message: string): HandoffResult => ({ success: false, message, copy: { refused: { cause: "content", message } } });

export interface Editor {
  /** The network's name, as the button says it. */
  name: string;
  /** The page where the author writes a new article. */
  url: string;
  /** How moss fills this editor; without it the panel shows the copy page. */
  fill?: EditorShape;
}

export interface EditorShape {
  editor: Fill["editor"];
  /** A recorded draft's page that shows no editor means the draft is gone; on a network without this it may be a passing fault. */
  noEditorIsGone?: boolean;
  rules?: Fill["rules"];
  /** "inline": pictures travel in the pasted HTML; "files": each is pasted as its own image file; a control: each file goes through the editor's own picture control, for an editor that only previews a pasted one. */
  pictures: "inline" | "files" | EditorControl;
  /** The editor makes its draft from the title and then moves to the draft's own address, which this matches; the body is filled there. */
  draftAddress?: RegExp;
  /** The network's page saying there is no such page, as it answers an account without this editor. */
  absent?: string;
  /** The picture types the editor takes; others are named to the author before the panel opens and left out. */
  takes?: string[];
  /** How the editor takes the article's cover; without it no cover is sent. */
  cover?: EditorControl & { takes: string[] };
  /** The editor's own field for the page's description, and the most characters it holds; a longer one is left out, never cut. */
  summary?: { field: string; max: number };
  /** The network takes a cover only as the draft is made (`Ways.draft`): a fill names it missing. */
  draftCover?: { takes: string[] };
}

export interface DraftFiles {
  pluginFileExists(path: string): Promise<boolean>;
  readPluginFile(path: string): Promise<string>;
  writePluginFile(path: string, content: string): Promise<void>;
}

const DRAFTS = "drafts.json";

/** What the plugin last put into each draft, by the draft's id; a file that cannot be read says nothing. */
export async function draftNotes<T>(files: DraftFiles): Promise<Record<string, T>> {
  try {
    return (await files.pluginFileExists(DRAFTS)) ? JSON.parse(await files.readPluginFile(DRAFTS)) : {};
  } catch {
    return {};
  }
}

export async function noteDraft<T>(files: DraftFiles, id: string, note: T): Promise<void> {
  const all = await draftNotes<T>(files);
  await files.writePluginFile(DRAFTS, JSON.stringify({ ...all, [id]: { ...all[id], ...note } }, null, 2));
}

/** Drops what was noted of a draft that is gone, so a later draft that reuses nothing of it starts clean. */
export async function forgetDraft(files: DraftFiles, id: string): Promise<void> {
  const all = await draftNotes(files);
  if (!(id in all)) return;
  delete all[id];
  await files.writePluginFile(DRAFTS, JSON.stringify(all, null, 2));
}

/** A draft made or written through the network's calls. `complete`: it already holds the whole article but for `missing`, so the panel only opens it. */
export interface Draft {
  id: string;
  url: string;
  complete?: boolean;
  coverPlaced?: boolean;
  missing?: string[];
}

/** What a channel adds to an article's hand-off. */
export interface Ways {
  /** The draft an earlier send left on the network: reopened, never filled twice. */
  previous?: { id: string; url: string } | null;
  /** Makes the draft before the panel opens, for a network whose API can; null when signed out. */
  draft?: () => Promise<Draft | null>;
  /** Runs the channel's sign-in; answers whether a session is there afterwards. */
  signIn?: () => Promise<boolean>;
  /** What the channel sends in the panel instead, where the network shows `absent` for the editor. */
  without?: () => Promise<HandoffResult>;
}

export interface PanelApi {
  /** moss-api's own, so a call's options are checked against the version the plugin bundles. */
  openBrowser: typeof openBrowser;
  openBrowserWithHtml(html: string): Promise<void>;
  onEvent<T>(name: string, handler: (payload: T) => void): Promise<() => void>;
  /** moss-api's `fillEditor`; absent where moss has none. */
  fillEditor?(fill: Fill): Promise<FillAnswer>;
  /** moss-api's `fetchUrl`, for the pictures an editor takes as files. */
  fetchUrl?(url: string): Promise<{ ok: boolean; contentType: string | null; body: Uint8Array }>;
  /** The plugin's own files, for what it remembers of its drafts. */
  files?: DraftFiles;
  showToast?(toast: { message: string; variant?: "warning"; persistent?: boolean }): Promise<void>;
  startTask(
    label: string,
    options: { hook: "syndicate"; trigger: "manual_one"; hasProgress: false; cancellable: false },
  ): Promise<{ awaiting(directive: string, venue: string): Promise<void>; succeeded(receipt: string): Promise<void>; cancelled(): Promise<void> }>;
}

/**
 * Waits while the author works in the panel. moss stops a hook that has said
 * nothing for a minute, unless it has said it is waiting for a person.
 * `work` answers whether the author got as far as the network's own page.
 * moss never learns whether the network then took the copy, so the task is
 * named, and ends, for what moss did: it opened the network's page. Answers
 * what `work` did.
 */
async function whileAuthor(api: Pick<PanelApi, "startTask">, does: string, network: string, work: () => Promise<boolean>): Promise<boolean> {
  const task = await api.startTask(`Open in ${network}`, { hook: "syndicate", trigger: "manual_one", hasProgress: false, cancellable: false });
  let reached = false;
  try {
    await task.awaiting(does, network);
    reached = await work();
  } finally {
    await (reached ? task.succeeded(`Opened in ${network}`) : task.cancelled());
  }
  return reached;
}

/** The page tells the plugin the article is on the clipboard. */
export const COPIED = "article-handoff:copied";

/** The article as moss shaped it for an editor (its head elements and a title repeated as h1 are gone), pictures in place. */
function blocksHtml(article: Article): string {
  if (!article.blocks) return article.html;
  return article.blocks.map((b) => ("html" in b ? b.html : figure(b.picture))).join("");
}

const figure = (p: { url: string; alt: string }) => `<figure><img src="${escape(p.url)}" alt="${escape(p.alt)}"></figure>`;

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The hand-off page. This page can call moss, so the article never becomes
 * part of it: its HTML travels as a JSON string, is parsed by `DOMParser`
 * (which runs no script and loads nothing) and is shown in a frame whose
 * sandbox allows nothing.
 */
export function handoffPage(article: Article, editor: Editor): string {
  const data = JSON.stringify({ title: article.title, html: blocksHtml(article), event: COPIED }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(editor.name)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; display: flex; flex-direction: column; height: 100vh; font: 15px/1.5 system-ui, sans-serif; }
  header { display: flex; gap: 12px; align-items: center; padding: 12px 16px; border-bottom: 1px solid color-mix(in srgb, currentColor 15%, transparent); }
  h1 { flex: 1; margin: 0; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  button { font: inherit; padding: 6px 14px; border-radius: 6px; border: 1px solid currentColor; background: none; color: inherit; cursor: pointer; white-space: nowrap; }
  button:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
  iframe { flex: 1; border: 0; width: 100%; background: Canvas; }
</style>
</head>
<body>
<header><h1>${escape(article.title)}</h1><button id="copy" type="button">Copy and open ${escape(editor.name)}</button></header>
<iframe id="article" sandbox="" title="${escape(article.title)}"></iframe>
<script>
(function () {
  var data = ${data};
  var body = new DOMParser().parseFromString(data.html, "text/html").body;
  var html = body.innerHTML;
  // For an editor that takes only plain text: one paragraph per block.
  var text = Array.from(body.children, function (e) { return e.textContent.trim(); }).filter(Boolean).join("\\n\\n");
  // The frame is for reading: its links go nowhere, and its look is not copied.
  document.getElementById("article").srcdoc = "<meta http-equiv=\\"Content-Security-Policy\\" content=\\"default-src 'none'; img-src https: data:; media-src https:; style-src 'unsafe-inline'\\"><style>:root{color-scheme:light dark}body{font:16px/1.6 system-ui,sans-serif;max-width:40em;margin:16px auto;padding:0 16px}img,video{max-width:100%;height:auto}a{pointer-events:none}</style>" + html;
  var button = document.getElementById("copy");
  button.addEventListener("click", function () {
    document.addEventListener("copy", function (e) {
      e.clipboardData.setData("text/html", html);
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
    }, { once: true });
    // WebKit copies only with something selected.
    var selection = getSelection();
    var range = document.createRange();
    range.selectNodeContents(button);
    selection.removeAllRanges();
    selection.addRange(range);
    var copied = document.execCommand("copy");
    selection.removeAllRanges();
    if (copied) window.mossApi.emit(data.event);
    else button.textContent = "Could not copy";
  });
})();
</script>
</body>
</html>`;
}

/**
 * The copy page: show the article, and once the author has copied it, open
 * the editor. `result` answers whether the author got as far as the editor,
 * once the panel closes, whichever page it was on.
 */
async function copyPage(api: PanelApi, article: Article, editor: Editor): Promise<{ result: () => Promise<boolean>; stop: () => void }> {
  let settle = (_copied: boolean) => {};
  const copied = new Promise<boolean>((resolve) => (settle = resolve));
  // A close heard before this page is up is the panel before it.
  let shown = false;
  const stops: (() => void)[] = [];
  const stop = () => stops.forEach((s) => s());
  try {
    stops.push(await api.onEvent(COPIED, () => settle(true)));
    stops.push(await api.onEvent("browser-closed", () => shown && settle(false)));
    await api.openBrowserWithHtml(handoffPage(article, editor));
  } catch (e) {
    stop();
    throw e;
  }
  shown = true;
  const result = async () => {
    if (!(await copied)) return false;
    await (await api.openBrowser(editor.url)).closed;
    return true;
  };
  return { result, stop };
}

export async function handOffArticle(api: PanelApi, article: Article, editor: Editor): Promise<boolean> {
  const page = await copyPage(api, article, editor);
  try {
    return await whileAuthor(api, "paste and publish the article", editor.name, page.result);
  } finally {
    page.stop();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };

export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const pictureName = (url: string) => decodeURIComponent(new URL(url).pathname.split("/").pop() || "picture");

/** The type a picture's name says; the editor's `takes` is judged on this, so both paths leave out the same pictures. */
const nameType = (name: string): string | undefined => TYPES[name.split(".").pop()!.toLowerCase()];

const taken = (takes: string[] | undefined, name: string) => !takes || takes.includes(nameType(name) ?? "image/jpeg");

export type Picture = { url: string; name: string; type: string; bytes?: Uint8Array };

/** One picture of the article, read from the site; no `bytes` when it cannot be read. */
export async function readPicture(api: Pick<PanelApi, "fetchUrl">, url: string): Promise<Picture> {
  const name = pictureName(url);
  let type = nameType(name) ?? "image/jpeg";
  try {
    const r = await api.fetchUrl!(url);
    if (!r.ok) {
      console.warn(`${url} not read: the site answered no picture`);
      return { url, name, type };
    }
    // A page answered in its place (a sign-in, a 404 page served as 200) is not the picture.
    if (r.contentType && !r.contentType.startsWith("image/")) {
      console.warn(`${url} not read: the site answered ${r.contentType.split(";")[0]}`);
      return { url, name, type };
    }
    if (r.contentType) type = r.contentType.split(";")[0];
    console.log(`${url} read: ${r.body.length} bytes, ${type}`);
    return { url, name, type, bytes: r.body };
  } catch (e) {
    console.warn(`${url} not read: ${e instanceof Error ? e.message : e}`);
    return { url, name, type };
  }
}

/** `work` over `items`, at most `width` at a time, answers in the items' order. The first failure stops the rest from starting. */
export async function pool<T, R>(items: T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  let failed = false;
  const lane = async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try {
        out[i] = await work(items[i]);
      } catch (e) {
        failed = true;
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane));
  return out;
}

/** The article's pictures, each once, in order of first use, split by whether the editor takes them. */
export function pictures(article: Article, takes?: string[]): { taken: string[]; refused: string[] } {
  const urls = [...new Set((article.blocks ?? []).flatMap((b) => ("picture" in b ? [b.picture.url] : [])))];
  const split = { taken: [] as string[], refused: [] as string[] };
  for (const u of urls) (taken(takes, pictureName(u)) ? split.taken : split.refused).push(u);
  return split;
}

/** The article's cover, when it is of a kind the editor takes. */
export const coverTaken = (article: Article, takes: string[]): string | null => (article.cover && taken(takes, pictureName(article.cover)) ? article.cover : null);

/** Names the pictures the editor does not take, before anything opens. */
async function nameRefused(api: PanelApi, article: Article, editor: Editor): Promise<void> {
  const takes = (editor.fill?.cover ?? editor.fill?.draftCover)?.takes;
  const cover = takes && article.cover && !coverTaken(article, takes) ? [article.cover] : [];
  const names = [...pictures(article, editor.fill?.takes).refused, ...cover].map(pictureName);
  if (!names.length) return;
  const kinds = [...new Set(names.map((n) => n.split(".").pop()!.toUpperCase()))].join(" or ");
  await api.showToast?.({ message: `${editor.name} takes no ${kinds} pictures: ${names.join(", ")}`, variant: "warning", persistent: true }).catch(() => {});
}

/**
 * The article in the parts the editor takes. A picture that cannot be fetched
 * goes with no bytes, so moss names it among the missing and places the rest;
 * one the editor does not take is left out, already named.
 */
export async function fillParts(api: Pick<PanelApi, "fetchUrl">, article: Article, shape: Pick<EditorShape, "pictures" | "takes">): Promise<FillPart[]> {
  const urls = shape.pictures === "inline" ? [] : pictures(article, shape.takes).taken;
  const read = new Map((await pool(urls, READ_WIDTH, (url) => readPicture(api, url))).map((p) => [p.url, p]));
  const parts: FillPart[] = [];
  for (const block of article.blocks ?? [{ html: article.html }]) {
    if ("html" in block) parts.push({ html: block.html });
    else if (shape.pictures === "inline") parts.push({ html: figure(block.picture) });
    else {
      const p = read.get(block.picture.url);
      if (p) parts.push({ picture: { url: p.url, name: p.name, type: p.type, base64: p.bytes ? base64(p.bytes) : "" } });
    }
  }
  return parts;
}

/** Pictures read from the site at once, for an editor that takes them as files. */
const READ_WIDTH = 4;

/**
 * Fill the editor the panel was just opened on. The panel may still be on the
 * page before, so the first fill that cannot reach the editor is tried once
 * more. `put` is told of each fill that went in.
 */
async function fillIn(api: PanelApi, shape: EditorShape, article: Article, put?: () => void): Promise<FillAnswer & { coverSum?: string }> {
  // The wait ends at the network's missing page too, not only at the editor.
  const control = typeof shape.pictures === "object" ? { picture: shape.pictures } : {};
  const editor = { ...shape.editor, ...control, ...(shape.absent && { ready: `${shape.editor.ready ?? shape.editor.body}, ${shape.absent}` }) };
  const fill = async (f: Omit<Fill, "editor" | "rules">, at = editor) => {
    const job = { editor: at, rules: shape.rules, ...f };
    const answer = await api.fillEditor!(job).catch(async () => {
      await sleep(1500);
      return api.fillEditor!(job);
    });
    if (answer.result === "filled") put?.();
    return answer;
  };
  const [parts, { cover, unread }] = await Promise.all([fillParts(api, article, shape), coverPicture(api, article, shape)]);
  // The cover is a picture the editor holds on the page until it saves, so it goes with the last fill, after any move.
  const withCover = async (f: Omit<Fill, "editor" | "rules">) => {
    const answer = await fill(cover ? { ...f, cover } : f);
    const left = cover && answer.cover !== "placed" ? cover.picture.url : unread;
    if (left) return answer.result === "filled" ? { ...answer, missing: [...answer.missing, left] } : answer;
    return cover ? { ...answer, coverSum: await sha256(cover.picture.base64) } : answer;
  };
  const summary = article.description?.trim();
  if (shape.summary && summary && [...summary].length <= shape.summary.max) {
    // moss writes a field through its title step. An editor without the field still gets the article.
    const summed = await fill({ title: summary, parts: [], more: true }, { ...editor, title: shape.summary.field });
    if (summed.result !== "filled") return summed;
  }
  if (!shape.draftAddress) return withCover({ title: article.title, parts });
  const titled = await fill({ title: article.title, parts: [], more: true });
  if (titled.result !== "filled") return titled;
  // Asked, not awaited: a network's page cannot send moss an event.
  for (let waited = 0; !shape.draftAddress.test((await look(api, "body"))?.url ?? "") && waited < 15000; waited += 250) await sleep(250);
  // The editor is built again at the draft's address.
  await sleep(1500);
  const body = await withCover({ parts });
  return { ...body, missing: [...titled.missing, ...body.missing] };
}

/** The cover as the editor's control takes it; none where the article or the editor has none, or of a kind it does not take (named before the panel opens). One that cannot be read is `unread`: the control is never opened with nothing to give it. */
async function coverPicture(api: Pick<PanelApi, "fetchUrl">, article: Article, shape: EditorShape): Promise<{ cover?: Fill["cover"]; unread?: string }> {
  if (!article.cover || !shape.cover || !api.fetchUrl) return {};
  const { takes, ...control } = shape.cover;
  if (!taken(takes, pictureName(article.cover))) return {};
  const p = await readPicture(api, article.cover);
  if (!p.bytes?.length) return { unread: p.url };
  return { cover: { ...control, picture: { url: p.url, name: p.name, type: p.type, base64: base64(p.bytes) } } };
}

/** The cover a fill cannot place and the draft does not hold. */
function coverLeft(article: Article, shape: EditorShape, draft: Draft | null): string[] {
  const cover = shape.draftCover && !draft?.coverPlaced && coverTaken(article, shape.draftCover.takes);
  return cover ? [cover] : [];
}

/**
 * Remembers the cover a fill placed, and names the page's cover once where the
 * draft kept another one: from then on it is the person's to put in. A cover
 * moss knows nothing of is the person's too.
 */
async function coverChanged(api: PanelApi, id: string | undefined, article: Article, { cover_kept: kept, coverSum }: { cover_kept?: boolean; coverSum?: string }): Promise<string[]> {
  if (!api.files || !id || !coverSum) return [];
  const was = kept && (await draftNotes<{ cover?: string }>(api.files))[id]?.cover;
  if (kept && (!was || was === coverSum)) return [];
  await noteDraft(api.files, id, { cover: coverSum }).catch((e) => console.warn(`cover not remembered: ${e instanceof Error ? e.message : e}`));
  return kept ? [article.cover!] : [];
}

/** A fill of nothing: "filled" where the panel's page shows `selector` now, with that page's address. Null while the page cannot answer. */
export async function look(api: Pick<PanelApi, "fillEditor">, selector: string): Promise<FillAnswer | null> {
  return api.fillEditor!({ editor: { body: selector }, parts: [], timeout_ms: 1 }).catch(() => null);
}

async function shows(api: PanelApi, selector: string | undefined): Promise<boolean> {
  return !!selector && (await look(api, selector))?.result === "filled";
}

/**
 * A channel's answer to an article: put into the network's editor, the copy
 * waits there. A job that says article and carries none is refused, so it
 * never reaches the channel's way of sending a post.
 */
export async function writeArticle(api: PanelApi, article: Article | null | undefined, editor: Editor, ways: Ways = {}): Promise<HandoffResult> {
  if (!article) return refusedContent("the copy has no article");
  const { previous } = ways;
  if (previous && !listedByAddress(previous)) {
    return reopen(api, editor.name, previous);
  }
  const shape = editor.fill;
  const nothing: HandoffResult = { success: false, message: `${editor.name}: nothing was put into the editor`, copy: {} };
  let reached = false;
  if (!shape || !api.fillEditor) {
    const failed = await notShown(editor.name, handOffArticle(api, article, editor).then((r) => (reached = r)));
    return failed ?? (reached ? handoffResult(editor.url) : nothing);
  }
  await nameRefused(api, article, editor);
  // Asked at most once a send: a dismissed sign-in is an answer.
  let asked: Promise<boolean> | null = null;
  const signIn = ways.signIn && (() => (asked ??= ways.signIn!()));
  let draft: Draft | null = null;
  // Making a draft takes seconds: the panel answers the press with moss's loading state meanwhile.
  // A panel that cannot open is reported by the editor's own open below.
  if (ways.draft) await api.openBrowser().catch(() => {});
  try {
    draft = (await ways.draft?.()) ?? null;
    if (ways.draft && !draft && (await signIn?.())) draft = await ways.draft();
  } catch (e) {
    // The editor's own new page makes the draft instead.
    console.warn(`${editor.name}: no draft made: ${e instanceof Error ? e.message : e}`);
  }
  if (draft?.complete) return reopen(api, editor.name, draft);
  const start = draft?.url ?? editor.url;
  let open = { url: start, id: draft?.id };
  let put = false;
  let instead: HandoffResult | null = null;
  let missing: string[] = [];
  const stops: (() => void)[] = [];
  const failed = await notShown(
    editor.name,
    whileAuthor(api, "check and publish the article", editor.name, async () => {
      // The author closing the panel cancels: nothing more is opened.
      let gone = false;
      stops.push(await api.onEvent("browser-closed", () => (gone = true)));
      let closed: Promise<unknown> | undefined;
      const attempt = async (at: string) => {
        gone = false;
        ({ closed } = await api.openBrowser(at, { reveal: "after-fill" }));
        // An app without moss's fill answers with an error: the copy page then.
        return fillIn(api, shape, article, () => (put = true)).catch((e) => {
          console.warn(`${editor.name}: not filled: ${e instanceof Error ? e.message : e}`);
          return null;
        });
      };
      let answer = await attempt(start);
      if (answer?.result === "no-editor" && !gone && ways.without && (await shows(api, shape.absent))) {
        instead = await ways.without();
        return true;
      }
      if (answer?.result === "no-editor" && !gone && signIn && (await signIn())) answer = await attempt(start);
      if (answer?.result === "filled") {
        // The draft's own address, once the editor has moved to it.
        // Its id is the address's last segment, never the address, which would read as one the author listed.
        if (!draft && answer.url !== editor.url) open = { url: answer.url, id: draftId(answer.url) };
        missing = [...answer.missing, ...coverLeft(article, shape, draft), ...(await coverChanged(api, open.id, article, answer))];
        await closed;
        return true;
      }
      if (gone) return false;
      const page = await copyPage(api, article, editor);
      try {
        return await page.result();
      } finally {
        page.stop();
      }
    })
      .then((r) => (reached = r))
      .finally(() => stops.forEach((stop) => stop())),
  );
  if (instead) return instead;
  // A draft already made is reopened by the next send, even after a cancel.
  if (open.id) return handoffResult(open.url, open.id, missing);
  if (failed) return failed;
  return reached || put ? handoffResult(open.url, undefined, missing) : nothing;
}

/**
 * One panel at a time: the next copy waits for this one to close. The panel
 * opens first, so a run without the app starts no task.
 */
export async function openAndWait(api: Pick<PanelApi, "openBrowser" | "startTask">, does: string, network: string, url: string): Promise<void> {
  const { closed } = await api.openBrowser(url);
  await whileAuthor(api, does, network, async () => {
    await closed;
    return true;
  });
}

/** A draft already on the network, opened for the author: it is there whether or not the panel shows it. */
async function reopen(api: PanelApi, network: string, draft: Draft): Promise<HandoffResult> {
  await notShown(network, openAndWait(api, "check and publish the article", network, draft.url));
  return handoffResult(draft.url, draft.id, draft.missing);
}

/**
 * The failure to answer when the panel could not show the network's page, or
 * null when it did. Nothing waits in an editor that never opened, so the copy
 * is never reported as saved there.
 */
export async function notShown(network: string, shown: Promise<unknown>): Promise<HandoffResult | null> {
  try {
    await shown;
    return null;
  } catch (e) {
    const cause = e instanceof Error ? e.message : String(e);
    console.warn(`${network}: not shown in the panel: ${cause}`);
    return { success: false, message: `${network}'s editor did not open: ${cause}`, copy: {} };
  }
}

/**
 * A channel's `update_copy` for an article it handed off: the draft the
 * earlier send left is filled again in place and keeps its id, and no second
 * draft is made. `gone` answers true only where the network clearly says the
 * draft no longer exists, which moss answers by making a new one; any other
 * answer, or a throw, is a failure and the draft is left alone. A draft with
 * no id of its own (one the author listed by its address) or an editor moss
 * cannot fill is only reopened. A draft whose editor keeps its old article
 * through moss's delete is left alone, and the article goes to a new draft.
 */
export async function updateArticle(
  api: PanelApi,
  article: Article | null | undefined,
  editor: Editor,
  previous: { id: string; url: string } | null | undefined,
  gone?: (previous: { id: string; url: string }) => Promise<boolean>,
  /**
   * Writes the whole article into the draft again through the network's calls;
   * the editor fill finishes a draft answered without `complete`. Null or a throw:
   * it may be published, so it is opened and nothing is put into it.
   */
  rewrite?: (previous: { id: string; url: string }) => Promise<Draft | null>,
): Promise<HandoffResult> {
  if (!article) return refusedContent("the copy has no article");
  if (!previous) return { success: false, message: `${editor.name}: no draft is recorded for this copy`, copy: {} };
  if (gone) {
    try {
      if (await gone(previous)) {
        if (api.files) await forgetDraft(api.files, previous.id).catch(() => {});
        return { success: true, copy: { absent: true } };
      }
    } catch (e) {
      return { success: false, message: `${editor.name}: could not tell whether the draft is still there: ${e instanceof Error ? e.message : e}`, copy: {} };
    }
  }
  const shape = editor.fill;
  if (listedByAddress(previous) || !shape || !api.fillEditor) {
    return reopen(api, editor.name, previous);
  }
  await nameRefused(api, article, editor);
  const asItWas: HandoffResult = { success: false, message: `${editor.name}: the draft could not be filled again and is as it was`, copy: {} };
  const draft = (await rewrite?.(previous).catch((e) => {
    console.warn(`${editor.name}: draft not written again: ${e instanceof Error ? e.message : e}`);
    return null;
  })) ?? null;
  if (rewrite && !draft) return (await notShown(editor.name, openAndWait(api, "check and publish the article", editor.name, previous.url))) ?? asItWas;
  if (draft?.complete) return reopen(api, editor.name, draft);
  let missing: string[] = [];
  // Typed by its initializer, so the read after the panel is not narrowed to null.
  let answer = null as FillAnswer | null;
  let shut = false;
  const stop = await api.onEvent("browser-closed", () => (shut = true));
  const failed = await notShown(
    editor.name,
    whileAuthor(api, "check and publish the article", editor.name, async () => {
      // The draft is already at its own address: no title-first step.
      const { closed } = await api.openBrowser(previous.url, { reveal: "after-fill" });
      answer = await fillIn(api, { ...shape, draftAddress: undefined }, article).catch((e) => {
        console.warn(`${editor.name}: draft not filled again: ${e instanceof Error ? e.message : e}`);
        return null;
      });
      if (answer?.result !== "filled") return false;
      missing = [...answer.missing, ...coverLeft(article, shape, draft), ...(await coverChanged(api, previous.id, article, answer))];
      await closed;
      return true;
    }),
  ).finally(stop);
  if (failed) return failed;
  const result = answer?.result;
  // A throw is no evidence the draft is gone; a page that shows no editor, unless the author shut it, may be.
  if (result === "no-editor" && !shut && shape.noEditorIsGone) {
    if (api.files) await forgetDraft(api.files, previous.id).catch((e) => console.warn(`${editor.name}: gone draft's note not dropped: ${e instanceof Error ? e.message : e}`));
    return { success: true, copy: { absent: true } };
  }
  if (answer?.why === "not-cleared") {
    // The editor kept the old article through moss's delete: that draft stays as it is, and the copy is a new one.
    console.warn(`${editor.name}: the draft at ${previous.url} would not empty; it stays there, and the article goes to a new draft`);
    if (api.files) await forgetDraft(api.files, previous.id).catch(() => {});
    return writeArticle(api, article, editor);
  }
  if (result !== "filled") return asItWas;
  return handoffResult(previous.url, previous.id, missing);
}
