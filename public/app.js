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
let addOpen = false;     // add bar open on the home page
let editing = null;      // slug of the album being edited
let confirmDel = null;   // slug of the album waiting for delete confirmation
let pageMode = "";       // "", "edit" or "delete" for the open page
let flash = null;        // album slug to highlight once

// ---------- routing: /, /p/<page>, /e/<album>, /unfiled ----------
function route() {
  const path = location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : location.pathname;
  const p = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "e" && p[1]) return { slug: p[1] };
  if (p[0] === "p" && p[1]) return { page: p[1] };
  if (p[0] === "unfiled") return { unfiled: true };
  return { home: true };
}
function go(path) {
  history.pushState(null, "", path);
  genre = ""; query = ""; pageMode = ""; editing = null; confirmDel = null; addOpen = false;
  render(); window.scrollTo(0, 0);
}
window.addEventListener("popstate", () => { genre = ""; query = ""; pageMode = ""; render(); });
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

if (RO) ["add", "msg", "push", "addAlbum", "newPageBtn", "newp"].forEach((id) => { $(id).hidden = true; });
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
const fmtDay = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };
const fmtTime = (s) => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "";
const host = (x) => { try { return new URL(x).host; } catch { return "bandcamp"; } };
const paras = (t) => String(t || "").split(/\n\s*\n|\n/).map((s) => s.trim()).filter(Boolean).map((s) => `<p>${esc(s)}</p>`).join("");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const pageOf = (slug) => pages.find((p) => p.slug === slug);
const inPage = (slug) => entries.filter((e) => e.page === slug);
const pageUrl = (p) => u(`/p/${encodeURIComponent(p.slug)}`);
const coverSize = (c, n) => String(c || "").replace(/_\d+\.(jpg|png)$/, `_${n}.$1`);

function pageOptions(selected, withPlaceholder) {
  return (withPlaceholder ? `<option value="" disabled${selected ? "" : " selected"}>Choose a page…</option>` : "")
    + pages.map((p) => `<option value="${esc(p.slug)}"${p.slug === selected ? " selected" : ""}>${esc(p.name)}</option>`).join("")
    + `<option value="__new">New page…</option>`;
}
function trackOptions(tracks, selected) {
  return (tracks || []).map((t) => `<option value="${t.id}"${t.id === selected ? " selected" : ""}>${t.num ? `${t.num}. ` : ""}${esc(t.title)}${t.dur ? ` (${fmtTime(t.dur)})` : ""}</option>`).join("");
}

// A page's picture: its newest album covers laid over a blurred wash of the newest one.
function collage(p) {
  const covers = inPage(p.slug).filter((e) => e.cover).slice(0, 3).map((e) => coverSize(e.cover, 16));
  if (!covers.length) return `<div class="collage"><span class="none">No albums yet</span></div>`;
  return `<div class="collage"><img class="bg" src="${esc(coverSize(covers[0], 2))}" alt="" loading="lazy">`
    + `<div class="row">${covers.map((c) => `<img src="${esc(c)}" alt="" loading="lazy">`).join("")}</div></div>`;
}
const kick = (p) => `<div class="kick"><b>${plural(inPage(p.slug).length, "album")}</b><span>·</span><span>${esc(fmtDay(p.created))}</span></div>`;

function pageCard(p) {
  return `<a class="card" href="${pageUrl(p)}" data-nav>${collage(p)}${kick(p)}<h3>${esc(p.name)}</h3>${p.description ? `<p>${esc(p.description)}</p>` : ""}</a>`;
}

// ---------- album card ----------
function card(e, showPage) {
  const ed = editing === e.slug;
  const p = pageOf(e.page);
  const when = fmtMonth(e.released);
  const pg = showPage && p ? `<a href="${pageUrl(p)}" data-nav>${esc(p.name)}</a>` : "";
  return `<article class="entry${flash === e.slug ? " flash" : ""}" id="e-${esc(e.slug)}" data-slug="${esc(e.slug)}">
  <div class="meta"><span>${esc(when)}${when && pg ? " · " : ""}${pg}</span>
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
    <label>Page <select data-f="page">${pageOptions(e.page, !e.page)}</select></label>
    <input data-f="newPage" placeholder="New page name" aria-label="New page name" maxlength="80" hidden>
    ${e.type === "a" ? `<label${tracks.length > 1 ? "" : " hidden"}>Track <select data-f="track">${trackOptions(tracks, e.track)}</select></label>` : ""}
    ${e.type === "a" && !tracks.length ? `<span data-loading>Loading tracks…</span>` : ""}
  </div>
  <label class="gl" for="g-${esc(e.slug)}">Genres (from Bandcamp, comma separated)</label>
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

// ---------- views ----------
function viewHome() {
  const unfiled = entries.filter((e) => !e.page).length;
  const note = !RO && unfiled ? `<div class="notice">${plural(unfiled, "album")} ${unfiled === 1 ? "isn't" : "aren't"} in a page yet. <a href="${u("/unfiled")}" data-nav>Put ${unfiled === 1 ? "it" : "them"} in a page</a></div>` : "";
  if (!pages.length) {
    return `<div class="home">${note}<p class="empty">${RO ? "Nothing published yet." : "<b>No pages yet.</b> Make your first one with <b>+ New page</b> at the top, then add albums to it."}</p></div>`;
  }
  const [f, ...rest] = pages;
  const latest = inPage(f.slug)[0];
  return `<div class="home">${note}
  <a class="feat" href="${pageUrl(f)}" data-nav>${collage(f)}
    <div>${kick(f)}<h2>${esc(f.name)}</h2>${f.description ? `<p>${esc(f.description)}</p>` : ""}
    ${latest ? `<div class="latest">Latest: ${esc(latest.artist)}, ${esc(latest.title)}</div>` : ""}</div></a>
  ${rest.length ? `<div class="grid">${rest.map(pageCard).join("")}</div>` : ""}
</div>`;
}

function morePages(exclude) {
  const others = pages.filter((p) => p.slug !== exclude).slice(0, 3);
  return others.length ? `<section class="more-pages"><h2>More pages</h2><div class="grid">${others.map(pageCard).join("")}</div></section>` : "";
}

function viewPage(p) {
  let side;
  if (pageMode === "edit" && !RO) {
    side = `<form class="pedit" id="pedit">
      <input id="peName" value="${esc(p.name)}" aria-label="Page name" maxlength="80">
      <textarea id="peDesc" placeholder="A line about this page (optional)" aria-label="Page description" maxlength="600">${esc(p.description || "")}</textarea>
      <div class="acts"><button class="btn" type="submit">Save</button><button class="btn q" type="button" data-pact="cancel">Cancel</button></div></form>`;
  } else {
    side = `${kick(p)}<h1>${esc(p.name)}</h1>${p.description ? `<p>${esc(p.description)}</p>` : ""}`
      + (RO ? "" : `<div class="pacts">${pageMode === "delete"
        ? `<span class="warn">Delete this page? Its albums stay, waiting to be put in another page.</span><button class="warn" data-pact="del-yes">Delete page</button><button data-pact="cancel">Keep</button>`
        : `<button data-pact="edit">edit page</button><button data-pact="delete">delete page</button>`}</div>`);
  }
  return `<div class="page"><a class="back" href="${u("/")}" data-nav>← all pages</a>
  <div class="phead">${collage(p)}<div>${side}</div></div></div>
  <div class="col"><div class="bar"><input id="q" type="search" placeholder="Search this page" aria-label="Search this page" value="${esc(query)}"><div class="filter" id="filter"></div></div>
  <div id="list"></div><div class="foot" id="foot"></div></div>
  ${morePages(p.slug)}`;
}

function viewUnfiled() {
  return `<div class="page"><a class="back" href="${u("/")}" data-nav>← all pages</a></div>
  <div class="col"><div class="bar"><b>Not in a page yet</b><div class="foot" style="padding:2px 0 0">Click edit on each album and choose a page.</div></div>
  <div id="list"></div><div class="foot" id="foot"></div></div>`;
}

function viewAlbum(e) {
  const p = e && pageOf(e.page);
  return `<div class="page"><a class="back" href="${p ? pageUrl(p) : u("/")}" data-nav>← ${p ? esc(p.name) : "all pages"}</a></div>
  <div class="col">${e ? card(e, true) : `<p class="empty">This album isn't in your notes.</p>`}</div>${morePages(p && p.slug)}`;
}

function scoped() {
  const r = route();
  if (r.page) return inPage(r.page);
  if (r.unfiled) return entries.filter((e) => !e.page);
  return [];
}

function renderList() {
  const list0 = scoped();
  const r = route();
  const box = $("list"); if (!box) return;
  // genre row
  if ($("filter")) {
    const counts = {};
    list0.forEach((e) => (e.genres || []).forEach((g) => { counts[g] = (counts[g] || 0) + 1; }));
    const all = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const shown = showAllGenres ? all : all.slice(0, 14);
    if (genre && !shown.find(([g]) => g === genre) && counts[genre]) shown.push([genre, counts[genre]]);
    const cur = (on) => (on ? ' aria-current="true"' : "");
    $("filter").innerHTML = (all.length ? `<a href="#" data-g=""${cur(!genre)}>all</a>` : "")
      + shown.map(([g, n]) => `<a href="#" data-g="${esc(g)}"${cur(g === genre)}>${esc(g)} <span class="n">${n}</span></a>`).join("")
      + (all.length > 14 ? `<button id="moreg">${showAllGenres ? "fewer" : `+${all.length - 14} more`}</button>` : "");
  }
  const q = query.toLowerCase();
  const list = list0.filter((e) => (!genre || (e.genres || []).includes(genre))
    && (!q || [e.title, e.artist, e.note, ...(e.genres || [])].join(" ").toLowerCase().includes(q)));
  box.innerHTML = list.length ? list.map((e) => card(e, false)).join("")
    : `<p class="empty">${list0.length ? "Nothing matches." : r.unfiled ? "Every album is in a page." : RO ? "Nothing on this page yet." : "Nothing on this page yet. Paste a Bandcamp link above to add the first album."}</p>`;
  $("foot").textContent = list0.length && list.length !== list0.length ? `${list.length} of ${plural(list0.length, "album")}.` : "";
}

function render() {
  const r = route();
  const v = $("view");
  if (r.page) {
    const p = pageOf(r.page);
    v.innerHTML = p ? viewPage(p) : `<div class="home"><p class="empty">This page doesn't exist. <a href="${u("/")}" data-nav>All pages</a></p></div>`;
    document.title = p ? `${p.name} · mileu-music` : "mileu-music";
  } else if (r.slug) {
    const e = entries.find((x) => x.slug === r.slug);
    v.innerHTML = viewAlbum(e);
    document.title = e ? `${e.title} · mileu-music` : "mileu-music";
  } else if (r.unfiled) { v.innerHTML = viewUnfiled(); document.title = "mileu-music"; }
  else { v.innerHTML = viewHome(); document.title = "mileu-music"; }
  renderList();
  if (!RO) {
    $("add").hidden = !(r.page || (r.home && addOpen) || (r.slug && addOpen)) || !(pages.length || addOpen);
    $("addAlbum").setAttribute("aria-pressed", !$("add").hidden);
    syncAddPage();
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
  try {
    if (RO) {
      const get = async (f) => { try { return await (await fetch(u(f), { cache: "no-store" })).json(); } catch { return []; } };
      [entries, pages] = await Promise.all([get("/entries.json"), get("/pages.json")]);
    } else [entries, pages] = await Promise.all([api("GET", "/api/entries"), api("GET", "/api/pages")]);
    render();
  } catch { say("Couldn't load your notes. Is the server running?", true); }
}

// ---------- new page ----------
function openNewPage() { $("newp").hidden = false; addOpen = false; render(); $("newpName").focus(); }
function closeNewPage() { $("newp").hidden = true; $("newpName").value = ""; $("newpDesc").value = ""; }
$("newPageBtn").addEventListener("click", () => ($("newp").hidden ? openNewPage() : closeNewPage()));
$("newpCancel").addEventListener("click", closeNewPage);
$("newp").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    const p = await api("POST", "/api/pages", { name: $("newpName").value, description: $("newpDesc").value });
    pages = await api("GET", "/api/pages");
    closeNewPage(); say("");
    go(pageUrl(p));
    $("url").focus();
  } catch (err) { say(err.message, true); }
});
$("addAlbum").addEventListener("click", () => {
  if (route().page) { $("url").focus(); return; }
  addOpen = !addOpen; closeNewPage(); render(); if (addOpen) $("url").focus();
});

// ---------- page actions ----------
$("view").addEventListener("submit", async (ev) => {
  if (ev.target.id !== "pedit") return;
  ev.preventDefault();
  const slug = route().page;
  try {
    const np = await api("PATCH", `/api/pages/${encodeURIComponent(slug)}`, { name: $("peName").value, description: $("peDesc").value });
    Object.assign(pageOf(slug), np); pageMode = ""; render();
  } catch (err) { say(err.message, true); }
});

// ---------- add bar ----------
function syncAddPage() {
  const r = route();
  const keep = $("addPage").value;
  const cur = r.page || (r.slug && (entries.find((e) => e.slug === r.slug) || {}).page) || "";
  const want = cur || (keep && keep !== "__new" ? keep : "") || (pageOf(store.get("lastPage")) ? store.get("lastPage") : "");
  $("addPage").innerHTML = pageOptions(keep === "__new" && !cur ? "" : want, true);
  if (keep === "__new" && !cur) $("addPage").value = "__new";
  if (!pages.length) $("addPage").value = "__new";
  $("addNewPage").hidden = $("addPage").value !== "__new";
}
$("addPage").addEventListener("change", () => { $("addNewPage").hidden = $("addPage").value !== "__new"; if (!$("addNewPage").hidden) $("addNewPage").focus(); });

const looksLikeLink = (v) => /^https?:\/\/\S+\.\S+\/(album|track)\/\S+/i.test(v.trim());
let lookTimer = null, lookFor = "";
$("url").addEventListener("input", () => {
  const v = $("url").value.trim();
  clearTimeout(lookTimer); say("");
  $("addTrackL").hidden = true;
  if (!looksLikeLink(v)) { $("more").hidden = true; $("pub").disabled = true; lookFor = ""; return; }
  $("more").hidden = false; $("pub").disabled = false;
  $("pre").innerHTML = `<span>Looking it up…</span>`;
  lookTimer = setTimeout(async () => {
    lookFor = v;
    try {
      const m = await api("GET", `/api/lookup?url=${encodeURIComponent(v)}`);
      if (lookFor !== v) return;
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
  else { say("Choose a page for this album.", true); $("addPage").focus(); return; }
  if (!$("addTrackL").hidden) data.track = Number($("addTrack").value);
  $("pub").disabled = true; say("Publishing…");
  try {
    const e = await api("POST", "/api/entries", data);
    if (data.newPage) pages = await api("GET", "/api/pages");
    entries.unshift(e);
    store.set("lastPage", e.page);
    $("url").value = ""; $("txt").value = ""; $("addNewPage").value = ""; $("more").hidden = true; say("");
    go(u(`/p/${encodeURIComponent(e.page)}`));
    const el = $(`e-${e.slug}`); if (el) { el.classList.add("flash"); el.scrollIntoView({ block: "center" }); }
  } catch (err) {
    if (err.status === 409 && err.slug) {
      $("url").value = ""; $("more").hidden = true;
      go(u(`/e/${encodeURIComponent(err.slug)}`)); openEditor(err.slug);
      say("That one is already in your notes, opened it for editing.");
    } else { say(err.message, true); $("pub").disabled = false; }
  }
});
$("txt").addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) $("add").requestSubmit(); });

// ---------- clicks inside the view ----------
$("view").addEventListener("input", (ev) => { if (ev.target.id === "q") { query = ev.target.value; renderList(); } });

$("view").addEventListener("change", (ev) => {
  if (ev.target.dataset.f !== "page") return;
  const n = ev.target.closest(".edit").querySelector('[data-f="newPage"]');
  n.hidden = ev.target.value !== "__new"; if (!n.hidden) n.focus();
});

$("view").addEventListener("click", async (ev) => {
  if (ev.target.id === "moreg") { showAllGenres = !showAllGenres; renderList(); return; }
  const g = ev.target.closest("[data-g]");
  if (g) {
    ev.preventDefault();
    genre = g.dataset.g === genre ? "" : g.dataset.g;
    const e = g.closest(".entry");
    if (e && !route().page) { const en = entries.find((x) => x.slug === e.dataset.slug); if (en && en.page) { const keepG = genre; go(u(`/p/${encodeURIComponent(en.page)}`)); genre = keepG; } }
    renderList(); return;
  }
  const pb = ev.target.closest("[data-pact]");
  if (pb) {
    const slug = route().page; const a = pb.dataset.pact;
    if (a === "edit") pageMode = "edit";
    else if (a === "delete") pageMode = "delete";
    else if (a === "cancel") pageMode = "";
    else if (a === "del-yes") {
      try {
        await api("DELETE", `/api/pages/${encodeURIComponent(slug)}`);
        pages = pages.filter((p) => p.slug !== slug);
        entries.forEach((e) => { if (e.page === slug) delete e.page; });
        go(u("/")); return;
      } catch (err) { say(err.message, true); }
    }
    render(); if (pageMode === "edit") $("peName")?.focus(); return;
  }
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
        else if (pg) data.page = pg;
        if (f("track") && f("track").value) data.track = Number(f("track").value);
        if (entries[i]._tracksLoaded) data.tracks = entries[i].tracks;
      } else data.refresh = true;
      b.disabled = true;
      const e = await api("PATCH", `/api/entries/${encodeURIComponent(slug)}`, data);
      if (data.newPage) pages = await api("GET", "/api/pages");
      entries[i] = e;
      if (act === "save") editing = null;
      say(""); render();
    }
    if (act === "del-yes") {
      await api("DELETE", `/api/entries/${encodeURIComponent(slug)}`);
      entries.splice(i, 1); editing = null; confirmDel = null;
      if (route().slug) go(u("/")); else render();
    }
  } catch (err) { say(err.message, true); b.disabled = false; }
});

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

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey) && ev.target.closest(".edit")) ev.target.closest(".entry").querySelector('[data-act="save"]').click();
  if (ev.key === "Escape") {
    if (editing) { editing = null; confirmDel = null; render(); }
    else if (pageMode) { pageMode = ""; render(); }
    else if (!$("newp").hidden) closeNewPage();
  }
});

load();
}
