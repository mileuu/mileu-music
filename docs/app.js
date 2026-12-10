{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const root = document.documentElement;
// On GitHub Pages the build sets window.MM = { static: true, base: "/mileu-music" }: read-only, no server.
const MM = window.MM || {};
const BASE = MM.base || "";
const RO = !!MM.static;
const u = (p) => BASE + p;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

let entries = [];
let query = "";
let showAllGenres = false;
let editing = null;      // slug being edited
let confirmDel = null;   // slug waiting for delete confirmation
let flash = null;        // slug to highlight once

// ---------- routing: /, /e/<slug>, /genre/<name> ----------
function route() {
  const path = location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : location.pathname;
  const p = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "e" && p[1]) return { slug: p[1] };
  if (p[0] === "genre" && p[1]) return { genre: p[1] };
  return {};
}
function go(path) { history.pushState(null, "", path); render(); window.scrollTo(0, 0); }
window.addEventListener("popstate", render);
document.addEventListener("click", (ev) => {
  const a = ev.target.closest("a[data-nav]");
  if (!a || ev.metaKey || ev.ctrlKey) return;
  ev.preventDefault(); go(a.getAttribute("href"));
});

// ---------- look ----------
const isNight = () => root.dataset.look === "night";
function syncOpts() {
  $("look").textContent = isNight() ? "Plain" : "Night";
  $("slim").setAttribute("aria-pressed", root.classList.contains("slim"));
}
$("look").addEventListener("click", () => { root.dataset.look = isNight() ? "plain" : "night"; store.set("theme", root.dataset.look); syncOpts(); render(); });
$("slim").addEventListener("click", () => { const on = root.classList.toggle("slim"); store.set("slim", on ? "1" : "0"); syncOpts(); render(); });
syncOpts();
document.querySelector(".site h1 a").setAttribute("href", u("/"));
if (RO) { $("add").hidden = true; $("msg").hidden = true; $("push").hidden = true; }
else $("push").addEventListener("click", async () => {
  const b = $("push"); b.disabled = true; b.textContent = "Pushing…"; say("");
  try { const r = await api("POST", "/api/push"); say(r.message); }
  catch (err) { say(err.message, true); }
  b.disabled = false; b.textContent = "Push to web";
});

function playerSrc(e) {
  const slim = root.classList.contains("slim");
  const bg = isNight() ? "333333" : "ffffff";
  const link = isNight() ? "d9a066" : "1a7fa8";
  const kind = e.type === "t" ? "track" : "album";
  return `https://bandcamp.com/EmbeddedPlayer/${kind}=${encodeURIComponent(e.id)}/size=${slim ? "small" : "large"}/bgcol=${bg}/linkcol=${link}/artwork=small/tracklist=false/transparent=true/`;
}

// ---------- render ----------
const fmtDate = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
const host = (u) => { try { return new URL(u).host; } catch { return "bandcamp"; } };
const paras = (t) => String(t || "").split(/\n\s*\n|\n/).map((s) => s.trim()).filter(Boolean).map((s) => `<p>${esc(s)}</p>`).join("");

function card(e) {
  const ed = editing === e.slug;
  return `<article class="entry${flash === e.slug ? " flash" : ""}" id="e-${esc(e.slug)}" data-slug="${esc(e.slug)}">
  <div class="meta"><span>${esc(fmtDate(e.added))}${e.released ? ` · released ${esc(e.released.slice(0, 4))}` : ""}</span>
    <span class="r"><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(host(e.url))} ↗</a>${ed || RO ? "" : `<button data-act="edit">edit</button>`}</span></div>
  <h2><a href="${u(`/e/${encodeURIComponent(e.slug)}`)}" data-nav>${esc(e.title)}</a><span>${esc(e.artist)}</span></h2>
  <div class="player"><iframe src="${esc(playerSrc(e))}" loading="lazy" title="${esc(e.title)} by ${esc(e.artist)}" seamless></iframe></div>
  <div class="tags">${(e.genres || []).map((g) => `<a href="${u(`/genre/${encodeURIComponent(g)}`)}" data-nav>${esc(g)}</a>`).join("")}</div>
  ${ed ? editor(e) : `<div class="note">${paras(e.note)}</div>`}
</article>`;
}

function editor(e) {
  const c = confirmDel === e.slug;
  return `<div class="edit">
  <textarea data-f="note" aria-label="Note" placeholder="A few lines about it…">${esc(e.note)}</textarea>
  <label for="g-${esc(e.slug)}">Genres (from Bandcamp, comma separated)</label>
  <input id="g-${esc(e.slug)}" data-f="genres" value="${esc((e.genres || []).join(", "))}">
  <div class="acts">
    <button class="btn" data-act="save">Save</button>
    <button class="btn q" data-act="cancel">Cancel</button>
    <button class="btn q" data-act="refresh" title="Fetch title, cover and genres again">Refresh from Bandcamp</button>
    <span class="sp"></span>
    ${c ? `<span style="font-size:12px">Delete for good?</span><button class="btn del" data-act="del-yes">Delete</button><button class="btn q" data-act="del-no">Keep</button>`
        : `<button class="btn del" data-act="del">Delete</button>`}
  </div></div>`;
}

function renderFilter(active) {
  const counts = {};
  entries.forEach((e) => (e.genres || []).forEach((g) => { counts[g] = (counts[g] || 0) + 1; }));
  const all = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = showAllGenres ? all : all.slice(0, 14);
  if (active && !shown.find(([g]) => g === active) && counts[active]) shown.push([active, counts[active]]);
  $("filter").innerHTML = (all.length ? `<a href="${u("/")}" data-nav${!active ? ' aria-current="page"' : ""}>all</a>` : "")
    + shown.map(([g, n]) => `<a href="${u(`/genre/${encodeURIComponent(g)}`)}" data-nav${g === active ? ' aria-current="page"' : ""}>${esc(g)} <span class="n">${n}</span></a>`).join("")
    + (all.length > 14 ? `<button id="moreg">${showAllGenres ? "fewer" : `+${all.length - 14} more`}</button>` : "");
  const m = $("moreg"); if (m) m.onclick = () => { showAllGenres = !showAllGenres; renderFilter(active); };
}

function render() {
  const r = route();
  renderFilter(r.genre);
  const feed = $("feed");
  if (r.slug) {
    const e = entries.find((x) => x.slug === r.slug);
    feed.innerHTML = `<a class="back" href="${u("/")}" data-nav>← all albums</a>` + (e ? card(e) : `<p class="empty">This album isn't in your notes.</p>`);
    $("foot").textContent = "";
  } else {
    const q = query.toLowerCase();
    const list = entries.filter((e) => (!r.genre || (e.genres || []).includes(r.genre))
      && (!q || [e.title, e.artist, e.note, ...(e.genres || [])].join(" ").toLowerCase().includes(q)));
    feed.innerHTML = list.length ? list.map(card).join("")
      : `<p class="empty">${entries.length ? "Nothing matches." : (RO ? "No albums yet." : "Nothing here yet. Paste a Bandcamp link above to add your first album.")}</p>`;
    $("foot").textContent = entries.length ? `${list.length === entries.length ? "" : `${list.length} of `}${entries.length} album${entries.length === 1 ? "" : "s"}.` : "";
  }
  if (flash) { const el = $(`e-${flash}`); flash = null; if (el) el.scrollIntoView({ block: "center" }); }
}

// ---------- API ----------
async function api(method, path, data) {
  const res = await fetch(path, { method, headers: data ? { "Content-Type": "application/json" } : {}, body: data ? JSON.stringify(data) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const err = new Error(out.error || `Error ${res.status}`); err.status = res.status; err.slug = out.slug; throw err; }
  return out;
}
const say = (t, err) => { $("msg").textContent = t || ""; $("msg").className = "msg" + (err ? " err" : ""); };

async function load() {
  try { entries = RO ? await (await fetch(u("/entries.json"), { cache: "no-store" })).json() : await api("GET", "/api/entries"); render(); }
  catch { say("Couldn't load your notes. Is the server running?", true); }
}

// ---------- add bar ----------
const looksLikeLink = (v) => /^https?:\/\/\S+\.\S+\/(album|track)\/\S+/i.test(v.trim());
let lookTimer = null, lookFor = "";
$("url").addEventListener("input", () => {
  const v = $("url").value.trim();
  clearTimeout(lookTimer); say("");
  if (!looksLikeLink(v)) { $("more").hidden = true; $("pub").disabled = true; lookFor = ""; return; }
  $("more").hidden = false; $("pub").disabled = false;
  $("pre").innerHTML = `<span>Looking it up…</span>`;
  lookTimer = setTimeout(async () => {
    lookFor = v;
    try {
      const m = await api("GET", `/api/lookup?url=${encodeURIComponent(v)}`);
      if (lookFor !== v) return;
      $("pre").innerHTML = `<b>${esc(m.title)}</b> <span>· ${esc(m.artist)}${m.genres.length ? ` · ${esc(m.genres.join(", "))}` : ""}</span>`;
    } catch (err) { if (lookFor === v) $("pre").innerHTML = `<span>${esc(err.message)}</span>`; }
  }, 350);
  $("txt").focus({ preventScroll: true });
});

$("add").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const url = $("url").value.trim();
  if (!looksLikeLink(url)) return;
  $("pub").disabled = true; say("Publishing…");
  try {
    const e = await api("POST", "/api/entries", { url, note: $("txt").value });
    entries.unshift(e);
    $("url").value = ""; $("txt").value = ""; $("more").hidden = true; say("");
    flash = e.slug; query = ""; $("q").value = "";
    history.pushState(null, "", u("/")); render();
  } catch (err) {
    if (err.status === 409 && err.slug) {
      say("That one is already in your notes, opened it for editing.");
      $("url").value = ""; $("more").hidden = true; editing = err.slug; go(u(`/e/${encodeURIComponent(err.slug)}`));
    } else { say(err.message, true); $("pub").disabled = false; }
  }
});
$("txt").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) $("add").requestSubmit(); });

$("q").addEventListener("input", () => { query = $("q").value; if (route().slug) history.replaceState(null, "", u("/")); render(); });

// ---------- edit / delete ----------
$("feed").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const art = b.closest(".entry"); const slug = art.dataset.slug;
  const i = entries.findIndex((e) => e.slug === slug);
  const act = b.dataset.act;
  if (act === "edit") { editing = slug; confirmDel = null; render(); art.ownerDocument.querySelector(`#e-${CSS.escape(slug)} textarea`)?.focus(); return; }
  if (act === "cancel") { editing = null; confirmDel = null; render(); return; }
  if (act === "del") { confirmDel = slug; render(); return; }
  if (act === "del-no") { confirmDel = null; render(); return; }
  try {
    if (act === "save" || act === "refresh") {
      const note = art.querySelector('[data-f="note"]').value;
      const genres = art.querySelector('[data-f="genres"]').value.split(",").map((s) => s.trim()).filter(Boolean);
      b.disabled = true;
      const e = await api("PATCH", `/api/entries/${encodeURIComponent(slug)}`, act === "refresh" ? { note, refresh: true } : { note, genres });
      entries[i] = e;
      if (act === "save") editing = null;
      render();
    }
    if (act === "del-yes") {
      await api("DELETE", `/api/entries/${encodeURIComponent(slug)}`);
      entries.splice(i, 1); editing = null; confirmDel = null;
      if (route().slug) go(u("/")); else render();
    }
  } catch (err) { say(err.message, true); b.disabled = false; }
});
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey) && ev.target.closest(".edit")) ev.target.closest(".entry").querySelector('[data-act="save"]').click();
  if (ev.key === "Escape" && editing) { editing = null; confirmDel = null; render(); }
});

load();
}
