// X: a local stand-in for the calls x.com's own article editor makes with the
// signed-in session: picture upload (upload.x.com) and the article draft
// mutations (api.x.com/graphql, Relay persisted ids). The answers are written
// from X's web client code; replace them with live ones where they differ.
// WEB_BEARER and TAKES are copied from web-draft.ts on purpose: the stand-in
// is an independent oracle.
//
// X's article route runs only in the app's panel (it needs the panel's cookie
// jar), so run.mjs skips this file; plugins/xcom's own tests start it. Every
// request goes to http://127.0.0.1:<port>/<host><path>, as `local(url)` rewrites.

import http from "node:http";

export const SESSION = { auth_token: "harness-auth-token", ct0: "harness-ct0", twid: "u%3D1500000000000000001" };
export const WEB_BEARER = "AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA";

/** The ids web-draft.ts ships. */
export const IDS = {
  articleComposerCreateDraftMutation: "8iSjPnFfMhHi9sz7g6SbYQ",
  articleComposerUpdateTitleMutation: "KlPEixJDuJj8JAFJD15Mcw",
  articleComposerUpdateContentMutation: "KLHFs_8K7jv6SlDGb3R6Aw",
  articleComposerDeleteMutation: "L42P7cWvBM2zkmN8GHKaDg",
};

/** The article editor's picker: `.jpg,.jpeg,.png,.webp`. */
const TAKES = new Set(["image/jpeg", "image/png", "image/webp"]);
const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };

/**
 * Starts the stand-in. `ids`: the operation ids X answers to (a changed id is
 * one the plugin did not ship, as after X edits a query). `answers`: a field's answer replaced, as X
 * changing its shape. `hold`: INITs held until this many are open at once, so
 * a test sees whether uploads run in parallel (released after `holdMs`).
 */
export async function start({ ids = IDS, answers = {}, hold = 0, holdMs = 1500, pictures = {} } = {}) {
  const media = new Map();
  const state = { inits: [], appends: [], finalizes: [], graphql: [], drafts: new Map(), media, open: 0, mostOpen: 0, refused: [] };
  let nextMedia = 1900000000000000000n;
  let nextDraft = 1990000000000000000n;
  let held = [];
  const release = () => { held.forEach((r) => r()); held = []; };

  const server = http.createServer(async (req, res) => {
    const [, host, ...rest] = req.url.split("/");
    const url = new URL(`https://${host}/${rest.join("/")}`);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const send = (status, data, type = "application/json") => {
      res.writeHead(status, { "content-type": type });
      res.end(typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data));
    };
    const refuse = (status, data) => (state.refused.push({ host, path: url.pathname, status }), send(status, data));

    if (host === "site.example") {
      const bytes = pictures[url.pathname];
      if (!bytes) return send(404, "not found", "text/plain");
      return send(200, bytes, TYPES[url.pathname.split(".").pop()] ?? "application/octet-stream");
    }
    // Everything below is the signed-in session's.
    const h = req.headers;
    const cookie = h.cookie ?? "";
    if (!cookie.includes(`auth_token=${SESSION.auth_token}`) || h.authorization !== `Bearer ${WEB_BEARER}`) return refuse(401, { errors: [{ code: 32, message: "Could not authenticate you." }] });
    // X refuses a stale or missing ct0 on a live session with 403, not 401.
    if (!cookie.includes(`ct0=${SESSION.ct0}`) || h["x-csrf-token"] !== SESSION.ct0) return refuse(403, { errors: [{ code: 353, message: "This request requires a matching csrf cookie and header." }] });

    if (host === "upload.x.com" && url.pathname === "/i/media/upload.json") {
      const q = Object.fromEntries(url.searchParams);
      if (q.command === "INIT") {
        state.inits.push(q);
        if (q.media_category !== "tweet_image" || !TAKES.has(q.media_type)) return refuse(400, { errors: [{ code: 324, message: "Invalid media type." }] });
        state.open++;
        state.mostOpen = Math.max(state.mostOpen, state.open);
        if (hold) {
          if (state.open >= hold) release();
          else await new Promise((r) => { held.push(r); setTimeout(r, holdMs); });
        }
        state.open--;
        const id = String(nextMedia++);
        media.set(id, { type: q.media_type, total: Number(q.total_bytes), got: 0, done: false });
        return send(202, { media_id: Number(id), media_id_string: id, media_key: `3_${id}`, expires_after_secs: 86399 });
      }
      const m = media.get(q.media_id);
      if (!m) return refuse(400, { errors: [{ code: 324, message: "Invalid media_id." }] });
      if (q.command === "APPEND") {
        const type = h["content-type"] ?? "";
        if (req.method !== "POST" || !type.startsWith("multipart/form-data") || !/name="media"/.test(body.toString("latin1"))) return refuse(400, { errors: [{ code: 38, message: "media parameter is missing." }] });
        const boundary = /boundary=(.+)$/.exec(type)[1];
        const part = body.toString("latin1").split(`--${boundary}`).find((p) => /name="media"/.test(p));
        m.got += Buffer.byteLength(part.slice(part.indexOf("\r\n\r\n") + 4).replace(/\r\n$/, ""), "latin1");
        state.appends.push({ media_id: q.media_id, segment_index: q.segment_index });
        return send(204, "");
      }
      if (q.command === "FINALIZE") {
        state.finalizes.push(q.media_id);
        if (m.got !== m.total) return refuse(400, { errors: [{ code: 324, message: "Segments do not add up to provided total file size." }] });
        m.done = true;
        return send(201, { media_id: Number(q.media_id), media_id_string: q.media_id, size: m.total, expires_after_secs: 86400, image: { image_type: m.type, w: 640, h: 480 } });
      }
      return refuse(400, { errors: [{ code: 214, message: "Bad request." }] });
    }

    const op = /^\/graphql\/([A-Za-z0-9_-]+)\/(\w+)$/.exec(url.pathname);
    if (host === "api.x.com" && op && req.method === "POST") {
      const [, id, name] = op;
      const { queryId, variables } = JSON.parse(body.toString("utf8") || "{}");
      state.graphql.push({ id, name, variables, transaction: h["x-client-transaction-id"] ?? null });
      // Modelled: how X answers an id it no longer holds is unrecorded.
      if (ids[name] !== id || queryId !== id) return refuse(404, { errors: [{ message: "PersistedQueryNotFound" }] });
      const article = (rest_id) => ({ article_entity_results: { result: { rest_id, id: Buffer.from(`ArticleEntity:${rest_id}`).toString("base64") } } });
      const answer = (field, value) => send(200, { data: { [field]: field in answers ? answers[field] : value } });
      if (name === "articleComposerCreateDraftMutation") {
        const rest_id = String(nextDraft++);
        state.drafts.set(rest_id, { title: variables.title, content_state: variables.content_state });
        return answer("articleentity_create_draft", article(rest_id));
      }
      const draft = state.drafts.get(variables.articleEntityId ?? variables.article_entity);
      if (!draft) return refuse(200, { errors: [{ message: "ArticleEntity not found", path: [name] }] });
      if (name === "articleComposerUpdateTitleMutation") {
        draft.title = variables.title;
        return answer("articleentity_update_title", article(variables.articleEntityId));
      }
      if (name === "articleComposerUpdateContentMutation") {
        const { blocks = [], entity_map = [] } = variables.content_state ?? {};
        const entities = new Map(entity_map.map((e) => [String(e.key), e.value]));
        for (const b of blocks.filter((b) => b.type === "atomic")) {
          const e = entities.get(String(b.entity_ranges?.[0]?.key));
          const ok = e?.type === "MEDIA" && e.data?.media_items?.every((i) => media.get(i.media_id)?.done && i.media_category === "DraftTweetImage");
          if (!ok) return refuse(200, { errors: [{ message: "Invalid media in content_state", path: [name] }] });
        }
        draft.content_state = variables.content_state;
        return answer("articleentity_update_content_state", article(variables.article_entity));
      }
      if (name === "articleComposerDeleteMutation") {
        state.drafts.delete(variables.articleEntityId);
        return answer("articleentity_delete", "Done");
      }
    }
    return refuse(404, { errors: [{ code: 34, message: "Sorry, that page does not exist." }] });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    state,
    /** An https address X's client would call, as this stand-in serves it. */
    local: (address) => { const u = new URL(address); return `${origin}/${u.host}${u.pathname}${u.search}`; },
    stop: () => new Promise((r) => { release(); server.close(r); }),
  };
}
