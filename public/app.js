{
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const root = document.documentElement;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

// On GitHub Pages the build sets window.MM = { static: true, base: "/mileu-music" }: read-only, no server.
const MM = window.MM || {};
const BASE = MM.base || "";
const RO = !!MM.static;
const u = (p) => BASE + p;

let entries = [];
let pages = [];
let query = "";
let genre = "";
let showAllGenres = false;
let editing = null;      // slug of the album being edited
let confirmDel = null;   // slug of the album waiting for delete confirmation
let pageMode = "";       // "", "rename" or "delete" for the open page's header
let flash = null;        // slug to highlight once
let addMeta = null;      // lookup result for the link in the add bar

// ---------- routing: /, /p/<page>, /unfiled, /e/<album> ----------
function route() {
  const path = location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : location.pathname;
  const p = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "e" && p[1]) return { slug: p[1] };
  if (p[0] === "p" && p[1]) return { page: p[1] };
  if (p[0] === "unfiled") return { unfiled: true };
  return {};
}
function go(path) { history.pushState(null, "", path); genre = ""; pageMode = ""; render(); window.scrollTo(0, 0); }
window.addEventListener("popstate", () => { genre = ""; pageMode = ""; render(); });
document.addEventListener("click", (ev) => {
  const a = ev.target.closest("a[data-nav]");
  if (!a || ev.metaKey || ev.ctrlKey) return;
  ev.preventDefault(); go(a.getAttribute("href"));
});
$("home").setAttribute("href", u("/"));

// ---------- look ----------
const isNight = () => root.dataset.look === "night";
function syncOpts() {
  $("look").textContent = isNight() ? "Plain" : "Night";
  $("slim").setAttribute("aria-pressed", root.classList.contains("slim"));
}
$("look").addEventListener("click", () => { root.dataset.look = isNight() ? "plain" : "night"; store.set("theme", root.dataset.look); syncOpts(); render(); });
$("slim").addEventListener("click", () => { const on = root.classList.toggle("slim"); store.set("slim", on ? "1" : "0"); syncOpts(); render(); });
syncOpts();

if (RO) { $("add").hidden = true; $("msg").hidden = true; $("push").hidden = true; $("addp").hidden = true; }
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
  const track = e.type === "a" && e.track ? `track=${encodeURIComponent(e.track)}/` : "";
  return `https://bandcamp.com/EmbeddedPlayer/${kind}=${encodeURIComponent(e.id)}/size=${slim ? "small" : "large"}/bgcol=${bg}/linkcol=${link}/artwork=small/tracklist=false/transparent=true/${track}`;
}

// ---------- helpers ----------
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmtMonth = (d) => { const m = /^(\d{4})-(\d{2})/.exec(d || ""); return m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : ""; };
const fmtTime = (s) => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "";
const host = (x) => { try { return new URL(x).host; } catch { return "bandcamp"; } };
const paras = (t) => String(t || "").split(/\n\s*\n|\n/).map((s) => s.trim()).filter(Boolean).map((s) => `<p>${esc(s)}</p>`).join("");
const pageOf = (slug) => pages.find((p) => p.slug === slug);
const pageCount = (slug) => entries.filter((e) => e.page === slug).length;

function pageOptions(selected) {
  return `<option value="">No page</option>`
    + pages.map((p) => `<option value="${esc(p.slug)}"${p.slug === selected ? " selected" : ""}>${esc(p.name)}</option>`).join("")
    + `<option value="__new">New page…</option>`;
}
function trackOptions(tracks, selected) {
  return (tracks || []).map((t) => `<option value="${t.id}"${t.id === selected ? " selected" : ""}>${t.num ? `${t.num}. ` : ""}${esc(t.title)}${t.dur ? ` (${fmtTime(t.dur)})` : ""}</option>`).join("");
}

// ---------- render ----------
function card(e, scope) {
  const ed = editing === e.slug;
  const p = pageOf(e.page);
  const when = fmtMonth(e.released);
  const inPage = p && !scope.page ? `<a class="inpage" href="${u(`/p/${encodeURIComponent(p.slug)}`)}" data-nav>${esc(p.name)}</a>` : "";
  return `<article class="entry${flash === e.slug ? " flash" : ""}" id="e-${esc(e.slug)}" data-slug="${esc(e.slug)}">
  <div class="meta"><span>${esc(when)}${when && inPage ? " · " : ""}${inPage}</span>
    <span class="r"><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(host(e.url))} ↗</a>${ed || RO ? "" : `<button data-act="edit">edit</button>`}</span></div>
  <h2><a href="${u(`/e/${encodeURIComponent(e.slug)}`)}" data-nav>${esc(e.title)}</a><span>${esc(e.artist)}</span></h2>
  <div class="player"><iframe src="${esc(playerSrc(e))}" loading="lazy" title="${esc(e.title)} by ${esc(e.artist)}" seamless></iframe></div>
  <div class="tags">${(e.genres || []).map((g) => `<a href="#" data-g="${esc(g)}">${esc(g)}</a>`).join("")}</div>
  ${ed ? editor(e) : `<div class="note">${paras(e.note)}</div>`}
</article>`;
}

function editor(e) {
  const c = confirmDel === e.slug;
  const tracks = e.tracks || [];
  return `<div class="edit">
  <textarea data-f="note" aria-label="Note" placeholder="A few lines about it…">${esc(e.note)}</textarea>
  <div class="pick">
    <label>Page <select data-f="page">${pageOptions(e.page)}</select></label>
    <input data-f="newPage" placeholder="New page name" aria-label="New page name" maxlength="80" hidden>
    ${e.type === "a" ? `<label${tracks.length > 1 ? "" : " hidden"}>Track <select data-f="track">${trackOptions(tracks, e.track)}</select></label>` : ""}
    ${e.type === "a" && !tracks.length ? `<span data-loading>Loading tracks…</span>` : ""}
  </div>
  <label for="g-${esc(e.slug)}">Genres (from Bandcamp, comma separated)</label>
  <input id="g-${esc(e.slug)}" data-f="genres" value="${esc((e.genres || []).join(", "))}">
  <div class="acts">
    <button class="btn" data-act="save">Save</button>
    <button class="btn q" data-act="cancel">Cancel</button>
    <button class="btn q" data-act="refresh" title="Fetch title, genres and tracks again">Refresh from Bandcamp</button>
    <span class="sp"></span>
    ${c ? `<span style="font-size:12px">Delete for good?</span><button class="btn del" data-act="del-yes">Delete</button><button class="btn q" data-act="del-no">Keep</button>`
        : `<button class="btn del" data-act="del">Delete</button>`}
  </div></div>`;
}

function renderSide(r) {
  const unfiled = entries.filter((e) => !e.page).length;
  const cur = (on) => (on ? ' aria-current="page"' : "");
  $("pages").innerHTML =
    `<a href="${u("/")}" data-nav${cur(!r.page && !r.unfiled && !r.slug)}><span>All albums</span><span class="n">${entries.length}</span></a>`
    + (pages.length ? `<div class="sep"></div>` : "")
    + pages.map((p) => `<a href="${u(`/p/${encodeURIComponent(p.slug)}`)}" data-nav${cur(r.page === p.slug)}><span>${esc(p.name)}</span><span class="n">${pageCount(p.slug)}</span></a>`).join("")
    + (pages.length && unfiled ? `<a href="${u("/unfiled")}" data-nav${cur(r.unfiled)}><span>No page</span><span class="n">${unfiled}</span></a>` : "");
}

function renderHead(r) {
  const p = r.page && pageOf(r.page);
  if (!p) { $("phead").innerHTML = r.unfiled ? `<h2>No page</h2><div class="sub"><span>Albums not in any page</span></div>` : ""; return; }
  const n = pageCount(p.slug);
  const started = fmtMonth((p.created || "").slice(0, 7) + "-01");
  if (pageMode === "rename") {
    $("phead").innerHTML = `<form id="renameF"><input id="renameI" value="${esc(p.name)}" aria-label="Page name" maxlength="80"></form><div class="sub"><span>Enter to save, Esc to cancel</span></div>`;
    const i = $("renameI"); i.focus(); i.select();
    $("renameF").onsubmit = async (ev) => {
      ev.preventDefault();
      try { const np = await api("PATCH", `/api/pages/${encodeURIComponent(p.slug)}`, { name: i.value }); Object.assign(p, np); pageMode = ""; render(); }
      catch (err) { say(err.message, true); }
    };
    return;
  }
  $("phead").innerHTML = `<h2>${esc(p.name)}</h2><div class="sub"><span>${n} album${n === 1 ? "" : "s"}${started ? ` · started ${esc(started)}` : ""}</span>`
    + (RO ? "" : pageMode === "delete"
      ? `<span class="warn">Delete this page? The albums stay.</span><button data-pact="del-yes" class="warn">Delete</button><button data-pact="cancel">Keep</button>`
      : `<button data-pact="rename">rename</button><button data-pact="delete">delete page</button>`)
    + `</div>`;
}

function renderFilter(list) {
  const counts = {};
  list.forEach((e) => (e.genres || []).forEach((g) => { counts[g] = (counts[g] || 0) + 1; }));
  const all = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = showAllGenres ? all : all.slice(0, 14);
  if (genre && !shown.find(([g]) => g === genre) && counts[genre]) shown.push([genre, counts[genre]]);
  const cur = (on) => (on ? ' aria-current="true"' : "");
  $("filter").innerHTML = (all.length ? `<a href="#" data-g=""${cur(!genre)}>all</a>` : "")
    + shown.map(([g, n]) => `<a href="#" data-g="${esc(g)}"${cur(g === genre)}>${esc(g)} <span class="n">${n}</span></a>`).join("")
    + (all.length > 14 ? `<button id="moreg">${showAllGenres ? "fewer" : `+${all.length - 14} more`}</button>` : "");
  const m = $("moreg"); if (m) m.onclick = () => { showAllGenres = !showAllGenres; render(); };
}

function render() {
  const r = route();
  renderSide(r);
  renderHead(r);
  const feed = $("feed");
  if (r.slug) {
    const e = entries.find((x) => x.slug === r.slug);
    $("filter").innerHTML = "";
    feed.innerHTML = `<a class="back" href="${u("/")}" data-nav>← all albums</a>` + (e ? card(e, r) : `<p class="empty">This album isn't in your notes.</p>`);
    $("foot").textContent = "";
  } else {
    const scoped = entries.filter((e) => (r.page ? e.page === r.page : r.unfiled ? !e.page : true));
    renderFilter(scoped);
    const q = query.toLowerCase();
    const list = scoped.filter((e) => (!genre || (e.genres || []).includes(genre))
      && (!q || [e.title, e.artist, e.note, ...(e.genres || [])].join(" ").toLowerCase().includes(q)));
    const empty = r.page && !scoped.length ? (RO ? "Nothing on this page yet." : "Nothing on this page yet. Paste a Bandcamp link above to add the first album here.")
      : entries.length ? "Nothing matches."
      : RO ? "No albums yet." : "Nothing here yet. Paste a Bandcamp link above to add your first album.";
    feed.innerHTML = list.length ? list.map((e) => card(e, r)).join("") : `<p class="empty">${empty}</p>`;
    $("foot").textContent = scoped.length ? `${list.length === scoped.length ? "" : `${list.length} of `}${scoped.length} album${scoped.length === 1 ? "" : "s"}.` : "";
  }
  if (!RO) syncAddPage();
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
  try {
    if (RO) {
      const get = async (f) => { try { return await (await fetch(u(f), { cache: "no-store" })).json(); } catch { return []; } };
      [entries, pages] = await Promise.all([get("/entries.json"), get("/pages.json")]);
    } else [entries, pages] = await Promise.all([api("GET", "/api/entries"), api("GET", "/api/pages")]);
    render();
  } catch { say("Couldn't load your notes. Is the server running?", true); }
}

// ---------- sidebar: new page ----------
$("addp").addEventListener("click", () => { $("newp").hidden = false; $("addp").hidden = true; $("newpName").focus(); });
$("newpName").addEventListener("keydown", (ev) => { if (ev.key === "Escape") { $("newp").hidden = true; $("addp").hidden = false; $("newpName").value = ""; } });
$("newpName").addEventListener("blur", () => { if (!$("newpName").value.trim()) { $("newp").hidden = true; $("addp").hidden = RO; } });
$("newp").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    const p = await api("POST", "/api/pages", { name: $("newpName").value });
    if (!pageOf(p.slug)) pages.unshift(p);
    $("newpName").value = ""; $("newp").hidden = true; $("addp").hidden = false;
    store.set("lastPage", p.slug);
    go(u(`/p/${encodeURIComponent(p.slug)}`));
  } catch (err) { say(err.message, true); }
});

// ---------- page header actions ----------
$("phead").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-pact]"); if (!b) return;
  const slug = route().page;
  if (b.dataset.pact === "rename") pageMode = "rename";
  else if (b.dataset.pact === "delete") pageMode = "delete";
  else if (b.dataset.pact === "cancel") pageMode = "";
  else if (b.dataset.pact === "del-yes") {
    try {
      await api("DELETE", `/api/pages/${encodeURIComponent(slug)}`);
      pages = pages.filter((p) => p.slug !== slug);
      entries.forEach((e) => { if (e.page === slug) delete e.page; });
      go(u("/")); return;
    } catch (err) { say(err.message, true); }
  }
  render();
});
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && pageMode) { pageMode = ""; render(); } });

// ---------- add bar ----------
function syncAddPage() {
  const r = route();
  const keep = $("addPage").value;
  const want = r.page || (keep && keep !== "__new" ? keep : "") || (pageOf(store.get("lastPage")) ? store.get("lastPage") : "") || (pages[0] && pages[0].slug) || "";
  $("addPage").innerHTML = pageOptions(r.page ? r.page : (keep === "__new" ? "" : want));
  if (keep === "__new" && !r.page) $("addPage").value = "__new";
  $("addNewPage").hidden = $("addPage").value !== "__new";
}
$("addPage").addEventListener("change", () => { $("addNewPage").hidden = $("addPage").value !== "__new"; if (!$("addNewPage").hidden) $("addNewPage").focus(); });

const looksLikeLink = (v) => /^https?:\/\/\S+\.\S+\/(album|track)\/\S+/i.test(v.trim());
let lookTimer = null, lookFor = "";
$("url").addEventListener("input", () => {
  const v = $("url").value.trim();
  clearTimeout(lookTimer); say(""); addMeta = null;
  $("addTrackL").hidden = true;
  if (!looksLikeLink(v)) { $("more").hidden = true; $("pub").disabled = true; lookFor = ""; return; }
  $("more").hidden = false; $("pub").disabled = false;
  $("pre").innerHTML = `<span>Looking it up…</span>`;
  lookTimer = setTimeout(async () => {
    lookFor = v;
    try {
      const m = await api("GET", `/api/lookup?url=${encodeURIComponent(v)}`);
      if (lookFor !== v) return;
      addMeta = m;
      const when = fmtMonth(m.released);
      $("pre").innerHTML = `<b>${esc(m.title)}</b> <span>· ${esc(m.artist)}${when ? ` · ${esc(when)}` : ""}${m.genres.length ? ` · ${esc(m.genres.join(", "))}` : ""}</span>`;
      if (m.tracks.length > 1) { $("addTrack").innerHTML = trackOptions(m.tracks, m.featured); $("addTrackL").hidden = false; }
    } catch (err) { if (lookFor === v) $("pre").innerHTML = `<span>${esc(err.message)}</span>`; }
  }, 350);
  $("txt").focus({ preventScroll: true });
});

$("add").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const url = $("url").value.trim();
  if (!looksLikeLink(url)) return;
  const sel = $("addPage").value;
  const data = { url, note: $("txt").value };
  if (sel === "__new") { if (!$("addNewPage").value.trim()) { say("Give the new page a name.", true); $("addNewPage").focus(); return; } data.newPage = $("addNewPage").value; }
  else if (sel) data.page = sel;
  if (!$("addTrackL").hidden) data.track = Number($("addTrack").value);
  $("pub").disabled = true; say("Publishing…");
  try {
    const e = await api("POST", "/api/entries", data);
    if (data.newPage) pages = await api("GET", "/api/pages");
    entries.unshift(e);
    if (e.page) store.set("lastPage", e.page);
    $("url").value = ""; $("txt").value = ""; $("addNewPage").value = ""; $("more").hidden = true; addMeta = null; say("");
    flash = e.slug; query = ""; $("q").value = ""; genre = "";
    history.pushState(null, "", e.page ? u(`/p/${encodeURIComponent(e.page)}`) : u("/")); render();
  } catch (err) {
    if (err.status === 409 && err.slug) {
      say("That one is already in your notes, opened it for editing.");
      $("url").value = ""; $("more").hidden = true; editing = err.slug; go(u(`/e/${encodeURIComponent(err.slug)}`));
    } else { say(err.message, true); $("pub").disabled = false; }
  }
});
$("txt").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) $("add").requestSubmit(); });

$("q").addEventListener("input", () => { query = $("q").value; if (route().slug) history.replaceState(null, "", u("/")); render(); });

// ---------- genres (filter row and pills) ----------
document.addEventListener("click", (ev) => {
  const g = ev.target.closest("[data-g]"); if (!g) return;
  ev.preventDefault();
  genre = g.dataset.g === genre ? "" : g.dataset.g;
  if (route().slug) history.pushState(null, "", u("/"));
  render(); if (g.closest(".entry")) window.scrollTo({ top: 0, behavior: "smooth" });
});

// ---------- edit / delete albums ----------
async function openEditor(slug) {
  editing = slug; confirmDel = null; render();
  const art = $(`e-${slug}`); art?.querySelector("textarea")?.focus();
  const e = entries.find((x) => x.slug === slug);
  if (!e || e.type !== "a" || (e.tracks && e.tracks.length)) return;
  try {
    const m = await api("GET", `/api/lookup?url=${encodeURIComponent(e.url)}`);
    e.tracks = m.tracks; if (!e.track) e.track = m.featured; e._tracksLoaded = true;
    const box = $(`e-${slug}`); if (!box || editing !== slug) return;
    const sel = box.querySelector('[data-f="track"]');
    sel.innerHTML = trackOptions(e.tracks, e.track);
    sel.closest("label").hidden = e.tracks.length < 2;
    box.querySelector("[data-loading]")?.remove();
  } catch { $(`e-${slug}`)?.querySelector("[data-loading]")?.remove(); }
}

$("feed").addEventListener("change", (ev) => {
  if (ev.target.dataset.f !== "page") return;
  const n = ev.target.closest(".edit").querySelector('[data-f="newPage"]');
  n.hidden = ev.target.value !== "__new"; if (!n.hidden) n.focus();
});

$("feed").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const art = b.closest(".entry"); const slug = art.dataset.slug;
  const i = entries.findIndex((e) => e.slug === slug);
  const act = b.dataset.act;
  if (act === "edit") { openEditor(slug); return; }
  if (act === "cancel") { editing = null; confirmDel = null; render(); return; }
  if (act === "del") { confirmDel = slug; render(); return; }
  if (act === "del-no") { confirmDel = null; render(); return; }
  try {
    if (act === "save" || act === "refresh") {
      const f = (k) => art.querySelector(`[data-f="${k}"]`);
      const data = { note: f("note").value };
      if (act === "save") {
        data.genres = f("genres").value.split(",").map((s) => s.trim()).filter(Boolean);
        const pg = f("page").value;
        if (pg === "__new") { if (!f("newPage").value.trim()) { say("Give the new page a name.", true); f("newPage").focus(); return; } data.newPage = f("newPage").value; }
        else data.page = pg;
        if (f("track") && f("track").value) data.track = Number(f("track").value);
        if (entries[i]._tracksLoaded) data.tracks = entries[i].tracks;
      } else data.refresh = true;
      b.disabled = true;
      const e = await api("PATCH", `/api/entries/${encodeURIComponent(slug)}`, data);
      if (data.newPage) pages = await api("GET", "/api/pages");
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
