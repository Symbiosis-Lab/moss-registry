/** The page in moss's panel that asks which Mastodon server, before the server's own sign-in opens. */

/** The page sends the typed or chosen server. */
export const PICKED = "mastodon:server";
/** The plugin answers a server it cannot use; the page shows why and stays. */
export const REFUSED = "mastodon:server-refused";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const people = (n: number) => (n >= 1000 ? `${Math.round(n / 1000).toLocaleString("en")}k` : String(n));

export function pickerPage(servers: { domain: string; description: string; users: number }[]): string {
  const list = servers
    .map(
      (s) => `<li><button type="button" class="server" data-domain="${escape(s.domain)}">
        <span class="domain">${escape(s.domain)}</span><span class="people">${people(s.users)} people</span>
        <span class="about">${escape(s.description)}</span></button></li>`,
    )
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Sign in to Mastodon</title>
<style>
  :root { color-scheme: light dark; --bg: #fff; --text: #1d1d1f; --muted: #6e6e73; --line: #d2d2d7; --field: #fff; --accent: #563acc; --danger: #c4314b; }
  @media (prefers-color-scheme: dark) { :root { --bg: #1c1c1e; --text: #f5f5f7; --muted: #a1a1a6; --line: #3a3a3c; --field: #2c2c2e; --accent: #8c8dff; --danger: #ff6b81; } }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px 24px; background: var(--bg); color: var(--text); font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  main { max-width: 480px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 16px; }
  form { display: flex; gap: 8px; }
  input { flex: 1; min-width: 0; padding: 9px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--field); color: var(--text); font: inherit; }
  input:focus-visible, button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .go { padding: 9px 16px; border: 0; border-radius: 8px; background: var(--accent); color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  .go[aria-busy="true"] { opacity: .6; cursor: progress; }
  .why { min-height: 20px; margin: 6px 0 0; color: var(--danger); }
  .join { color: var(--accent); }
  h2 { font-size: 13px; color: var(--muted); font-weight: 600; margin: 24px 0 4px; }
  ul { list-style: none; margin: 0; padding: 0; }
  .server { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; width: 100%; padding: 10px 0; border: 0; border-top: 1px solid var(--line); background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
  .server:hover .domain { color: var(--accent); }
  .domain { font-weight: 600; }
  .people { color: var(--muted); font-variant-numeric: tabular-nums; }
  .about { grid-column: 1 / -1; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  @media (prefers-reduced-motion: no-preference) { .server .domain { transition: color .15s; } }
</style>
</head>
<body>
<main>
  <h1>Your Mastodon server</h1>
  <form id="pick">
    <input id="server" name="server" aria-label="Server" aria-describedby="why" placeholder="mastodon.social" autocomplete="url" autocapitalize="off" spellcheck="false" autofocus required>
    <button class="go" type="submit">Continue</button>
  </form>
  <p class="why" id="why" role="alert"></p>
  ${servers.length ? `<a class="join" href="#servers">I don't have an account</a>
  <h2 id="servers">Servers</h2>
  <ul>${list}</ul>` : ""}
</main>
<script>
  const { event } = window.__TAURI__;
  const field = document.getElementById("server");
  const go = document.querySelector(".go");
  const why = document.getElementById("why");
  const send = (typed) => {
    why.textContent = "";
    go.setAttribute("aria-busy", "true");
    go.disabled = true;
    event.emit(${JSON.stringify(PICKED)}, { typed });
  };
  document.getElementById("pick").addEventListener("submit", (e) => { e.preventDefault(); send(field.value); });
  for (const b of document.querySelectorAll(".server")) b.addEventListener("click", () => { field.value = b.dataset.domain; send(b.dataset.domain); });
  event.listen(${JSON.stringify(REFUSED)}, (e) => {
    why.textContent = e.payload.message;
    go.removeAttribute("aria-busy");
    go.disabled = false;
    field.focus();
  });
</script>
</body>
</html>`;
}
