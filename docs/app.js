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
  const n = isNight();
  $("look").innerHTML = n
    ? `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>`
    : `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/></svg>`;
  $("look").setAttribute("aria-label", n ? "Switch to light" : "Switch to night");
  $("look").title = n ? "Light" : "Night";
}
$("look").addEventListener("click", () => { root.dataset.look = isNight() ? "plain" : "night"; store.set("theme", root.dataset.look); syncOpts(); render(); });
syncOpts();

if (RO) ["add", "msg", "push", "addAlbum", "newPageBtn", "newp", "pubLink"].forEach((id) => { $(id).hidden = true; });
else $("push").addEventListener("click", async () => {
  const b = $("push"); b.disabled = true; b.textContent = "Pushing…"; say("");
  try { const r = await api("POST", "/api/push"); say(r.message); }
  catch (err) { say(err.message, true); }
  b.disabled = false; b.textContent = "Push to web";
});

function playerSrc(e) {
  const bg = isNight() ? "333333" : "ffffff";
  const link = isNight() ? "d9a066" : "1a7fa8";
  const kind = e.type === "t" ? "track" : "album";
  const track = e.type === "a" && e.track ? `track=${encodeURIComponent(e.track)}/` : "";
  return `https://bandcamp.com/EmbeddedPlayer/${kind}=${encodeURIComponent(e.id)}/size=large/bgcol=${bg}/linkcol=${link}/artwork=none/tracklist=false/transparent=true/${track}`;
}

// ---------- helpers ----------
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmtMonth = (d) => { const m = /^(\d{4})-(\d{2})/.exec(d || ""); return m ? `${MONTHS[+m[2] - 1]} ${m[1]}` : ""; };
const fmtDay = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`; };
const fmtTime = (s) => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "";
const host = (x) => { try { return new URL(x).host; } catch { return "bandcamp"; } };
// Writing: [words](https://link) becomes a link, *words* becomes italic. links:false for text inside a clickable card.
function rich(t, links = true) {
  return esc(String(t || "").replace(/\r/g, "").trim())
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, w, h) => links ? `<a href="${h}" target="_blank" rel="noopener">${w}</a>` : w)
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g, "$1<i>$2</i>");
}
const paras = (t, links = true) => { const s = String(t || "").trim(); return s ? `<p class="txt">${rich(s, links)}</p>` : ""; };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const pageOf = (slug) => pages.find((p) => p.slug === slug);
function inPage(slug) {
  const list = entries.filter((e) => e.page === slug);
  const order = (pageOf(slug) || {}).order;
  if (!Array.isArray(order)) return list;
  const pos = new Map(order.map((s, i) => [s, i]));
  // Albums not in the saved order yet (new ones) go first, newest first; the rest follow your order.
  return list.map((e, i) => [e, pos.has(e.slug) ? pos.get(e.slug) : -1e9 + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
}
const pageUrl = (p) => u(`/p/${encodeURIComponent(p.slug)}`);
const coverSize = (c, n) => String(c || "").replace(/_\d+\.(jpg|png)$/, `_${n}.$1`);

function pageOptions(selected, withPlaceholder) {
  return (withPlaceholder ? `<option value="" disabled${selected ? "" : " selected"}>Choose a page…</option>` : "")
    + pages.map((p) => `<option value="${esc(p.slug)}"${p.slug === selected ? " selected" : ""}>${esc(p.name)}</option>`).join("")
    + `<option value="__new">New page…</option>`;
}
function trackOptions(tracks, selected) {
  return (tracks || []).map((t) => `<option value="${t.id}"${t.id === selected ? " selected" : ""}${t.play === false ? " disabled" : ""}>${t.num ? `${t.num}. ` : ""}${esc(t.title)}${t.dur ? ` (${fmtTime(t.dur)})` : ""}${t.play === false ? " · not playable" : ""}</option>`).join("");
}

// A page's picture, made from its album covers (first ones in the page's order). Style is chosen per page.
const COVER_STYLES = [["stack", "Stack"], ["mosaic", "Mosaic"], ["strips", "Strips"], ["duotone", "Duotone"], ["scatter", "Scatter"], ["pixel", "Pixel"], ["type", "Type"], ["halftone", "Halftone"], ["mirror", "Mirror"], ["glitch", "Glitch"],
  ["poster", "Poster"], ["behind", "Behind"], ["overlay", "Overlay"], ["split", "Split"], ["band", "Band"], ["outline", "Outline"]];
const PAL = [["#ff4f2b", "#1b1464"], ["#ffd400", "#0b3d2e"], ["#1d3cff", "#ffb3d1"], ["#00a86b", "#1a1a1a"], ["#ff7ab8", "#22075e"], ["#e9e4d8", "#c2141b"], ["#00c2d1", "#3b0a45"], ["#111111", "#f2f2f2"]];
function seeded(str) { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); let x = (h >>> 0) || 1; return () => ((x = (x * 16807) % 2147483647) / 2147483647); }
const fill = (arr, n) => { const out = []; for (let i = 0; arr.length && out.length < n; i++) out.push(arr[i % arr.length]); return out; };
function collage(p, style) {
  style = style || p.cover || "stack";
  const all = inPage(p.slug).filter((e) => e.cover).map((e) => e.cover);
  const rnd = seeded(p.slug);
  const [ca, cb] = PAL[Math.floor(seeded(p.name)() * PAL.length)];
  const img = (c, size, attrs = "") => `<img src="${esc(coverSize(c, size))}" alt="" loading="lazy"${attrs}>`;
  // A finished picture with the title already in it: "image" on the page, a file in public/covers/.
  if (style === "photo" && p.image) return `<div class="collage c-photo"><img src="${esc(u(`/covers/${p.image}`))}" alt="${esc(p.name)}"></div>`;
  if (style === "photo") style = "stack";
  if (style === "type") {
    return `<div class="collage c-type" style="--a:${ca};--b:${cb}"><span class="nm">${esc(p.name)}</span>`
      + `<div class="mini">${all.slice(0, 6).map((c) => img(c, 7)).join("")}</div></div>`;
  }
  // Type + Stack mixes: the page name set large together with the tilted covers.
  const nm = `<span class="nm">${esc(p.name)}</span>`;
  const row = all.length ? `<div class="row">${all.slice(0, 3).map((c) => img(c, 16)).join("")}</div>` : "";
  const blur = all.length ? img(all[0], 2, ' class="bg"') : "";
  if (style === "poster") return `<div class="collage c-poster" style="--a:${ca};--b:${cb}">${nm}${row}</div>`;
  if (style === "behind") return `<div class="collage c-behind" style="--a:${ca};--b:${cb}">${nm}${row}</div>`;
  if (style === "overlay") return `<div class="collage c-overlay">${blur}${row}${nm}</div>`;
  if (style === "split") return `<div class="collage c-split" style="--a:${ca};--b:${cb}"><div class="l">${nm}</div><div class="r">${blur}${row}</div></div>`;
  if (style === "band") return `<div class="collage c-band" style="--a:${ca};--b:${cb}"><div class="r">${blur}${row}</div><div class="l">${nm}</div></div>`;
  if (style === "outline") return `<div class="collage c-outline">${blur}${row}${nm}</div>`;
  if (!all.length) return `<div class="collage"><span class="none">No albums yet</span></div>`;
  if (style === "mosaic") return `<div class="collage c-mosaic">${fill(all.slice(0, 6), 6).map((c) => img(c, 16)).join("")}</div>`;
  if (style === "strips") {
    return `<div class="collage c-strips">${fill(all.slice(0, 7), 7).map((c) => img(c, 16, ` style="object-position:${Math.round(rnd() * 100)}% 50%"`)).join("")}</div>`;
  }
  if (style === "duotone") return `<div class="collage c-duo" style="--a:${ca};--b:${cb}">${img(all[0], 10)}</div>`;
  if (style === "scatter") {
    const n = Math.max(7, Math.min(all.length, 11));
    return `<div class="collage c-scatter" style="--a:${ca}">${fill(all, n).map((c, i) => {
      const w = 16 + rnd() * 12, x = rnd() * (100 - w), y = rnd() * 70 - 5, r = (rnd() - 0.5) * 30;
      return img(c, 7, ` style="width:${w.toFixed(1)}%;left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;transform:rotate(${r.toFixed(1)}deg);z-index:${i}"`);
    }).join("")}</div>`;
  }
  if (style === "halftone") return `<div class="collage c-half" style="--a:${ca};--b:${cb}">${img(all[0], 10)}</div>`;
  if (style === "mirror") {
    return `<div class="collage c-mirror">${[0, 1, 2, 3].map((k) => img(all[0], 16, ` class="m${k}"`)).join("")}</div>`;
  }
  if (style === "glitch") {
    const bands = 9;
    return `<div class="collage c-glitch">${Array.from({ length: bands }, (_, k) => {
      const c = rnd() < 0.22 && all.length > 1 ? all[1 + Math.floor(rnd() * (all.length - 1))] : all[0];
      const dx = rnd() < 0.5 ? 0 : (rnd() - 0.5) * 18;
      return `<div class="band" style="top:${(k * 100 / bands).toFixed(3)}%;height:${(100 / bands).toFixed(3)}%">${img(c, 16, ` style="height:${bands * 100}%;top:-${k * 100}%;transform:translateX(${dx.toFixed(1)}%)"`)}</div>`;
    }).join("")}</div>`;
  }
  if (style === "pixel") return `<div class="collage c-pixel">${fill(all.slice(0, 3), Math.min(all.length, 3)).map((c) => img(c, 42)).join("")}</div>`;
  const covers = all.slice(0, 3).map((c) => coverSize(c, 16));
  return `<div class="collage">${img(all[0], 2, ' class="bg"')}`
    + `<div class="row">${covers.map((c) => `<img src="${esc(c)}" alt="" loading="lazy">`).join("")}</div></div>`;
}
const kick = (p) => `<div class="kick"><b>${plural(inPage(p.slug).length, "album")}</b><span>·</span><span>${esc(fmtDay(p.created))}</span></div>`;

function pageCard(p) {
  return `<a class="card" href="${pageUrl(p)}" data-nav>${collage(p)}${kick(p)}<h3>${esc(p.name)}</h3>${paras(p.description, false)}</a>`;
}

// ---------- album card ----------
function card(e, showPage, pos) {
  const ed = editing === e.slug;
  const mv = !RO && pos && !ed ? `<button class="grip" data-drag title="Drag to move" aria-label="Drag to move">⠿ move</button><button data-act="up" title="Move up"${pos.i === 0 ? " disabled" : ""}>↑</button><button data-act="down" title="Move down"${pos.i === pos.n - 1 ? " disabled" : ""}>↓</button>` : "";
  const p = pageOf(e.page);
  const when = fmtMonth(e.released);
  const pg = showPage && p ? `<a href="${pageUrl(p)}" data-nav>${esc(p.name)}</a>` : "";
  return `<article class="entry${flash === e.slug ? " flash" : ""}" id="e-${esc(e.slug)}" data-slug="${esc(e.slug)}">
  <div class="meta"><span>${esc(when)}${when && pg ? " · " : ""}${pg}</span>
    <span class="r"><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(host(e.url))} ↗</a>${mv}${ed || RO ? "" : `<button data-act="edit">edit</button>`}</span></div>
  <h2><a href="${u(`/e/${encodeURIComponent(e.slug)}`)}" data-nav>${esc(e.title)}</a><span>${esc(e.artist)}</span></h2>
  <div class="player">${e.cover ? `<a class="art" href="${esc(e.url)}" target="_blank" rel="noopener" tabindex="-1"><img src="${esc(coverSize(e.cover, 16))}" alt="" loading="lazy"></a>` : ""}<iframe src="${esc(playerSrc(e))}" loading="lazy" title="${esc(e.title)} by ${esc(e.artist)}" seamless></iframe></div>
  <div class="tags">${(e.genres || []).map((g) => `<span>${esc(g)}</span>`).join("")}</div>
  ${ed ? editor(e) : `<div class="note">${paras(e.note)}</div>`}
</article>`;
}

function editor(e) {
  const tracks = e.tracks || [];
  return `<div class="edit">
  <textarea data-f="note" aria-label="Note" placeholder="A few lines about it…">${esc(e.note)}</textarea>
  <div class="pick">
    <label>Page <select data-f="page">${pageOptions(e.page, !e.page)}</select></label>
    <input data-f="newPage" placeholder="New page name" aria-label="New page name" maxlength="80" hidden>
    ${e.type === "a" ? `<label${tracks.length > 1 ? "" : " hidden"}>Track <select data-f="track">${trackOptions(tracks, e.track)}</select></label>` : ""}
    ${e.type === "a" && !tracks.length ? `<span data-loading>Loading tracks…</span>` : ""}
  </div>
  <div class="gl">Tags</div>
  <div class="chips" data-f="genres">${(e.genres || []).map(chip).join("")}<input class="chipadd" placeholder="add tag" aria-label="Add a tag" size="8"></div>
  ${actsHtml(e)}</div>`;
}
function actsHtml(e) {
  const c = confirmDel === e.slug;
  return `<div class="acts">
    <button class="btn" data-act="save">Save</button>
    <button class="btn q" data-act="cancel">Cancel</button>
    <button class="btn q" data-act="refresh" title="Fetch title, genres and tracks again">Refresh from Bandcamp</button>
    <span class="sp"></span>
    ${c ? `<span style="font-size:12px">Delete for good?</span><button class="btn del" data-act="del-yes">Delete</button><button class="btn q" data-act="del-no">Keep</button>`
        : `<button class="btn del" data-act="del">Delete</button>`}
  </div>`;
}

function chip(g) {
  return `<span class="chip" data-v="${esc(g)}"><span class="t" title="Click to rename, drag to move">${esc(g)}</span><button type="button" data-chipdel aria-label="Remove ${esc(g)}">×</button></span>`;
}
function chipValue(c) { const i = c.querySelector("input"); return (i ? i.value : c.dataset.v).trim().toLowerCase(); }
const readChips = (box) => [...new Set([...box.querySelectorAll(".chip")].map(chipValue).filter(Boolean)
  .concat(box.querySelector(".chipadd").value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)))];
function renameChip(c) {
  if (c.querySelector("input")) return;
  const v = c.dataset.v;
  c.querySelector(".t").outerHTML = `<input value="${esc(v)}" aria-label="Rename tag" size="${Math.max(2, v.length)}" data-chip>`;
  const i = c.querySelector("input"); i.focus(); i.select();
  const done = () => { const nv = i.value.trim().toLowerCase(); if (!nv) { c.remove(); return; } c.dataset.v = nv; i.outerHTML = `<span class="t" title="Click to rename, drag to move">${esc(nv)}</span>`; };
  i.addEventListener("blur", done, { once: true });
  i.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === "Escape") { ev.preventDefault(); if (ev.key === "Escape") i.value = v; i.blur(); } });
}

// ---------- views ----------
function viewHome() {
  const unfiled = entries.filter((e) => !e.page).length;
  const note = !RO && unfiled ? `<div class="notice">${plural(unfiled, "album")} ${unfiled === 1 ? "isn't" : "aren't"} in a page yet. <a href="${u("/unfiled")}" data-nav>Put ${unfiled === 1 ? "it" : "them"} in a page</a></div>` : "";
  if (!pages.length) {
    return `<div class="home">${note}<p class="empty">${RO ? "Nothing published yet." : "<b>No pages yet.</b> Make your first one with <b>+ New page</b> at the top, then add albums to it."}</p></div>`;
  }
  const [f, ...rest] = pages;
  return `<div class="home">${note}
  <div class="pcell" data-page="${esc(f.slug)}"><a class="feat" href="${pageUrl(f)}" data-nav>${collage(f)}
    <div>${kick(f)}<h2>${esc(f.name)}</h2>${paras(f.description, false)}</div></a>${pageTools(true)}</div>
  ${rest.length ? `<div class="grid">${rest.map((p) => `<div class="pcell" data-page="${esc(p.slug)}">${pageCard(p)}${pageTools(false)}</div>`).join("")}</div>` : ""}
</div>`;
}
// Under each page on the home page: drag it to another spot, or send it straight to the big one.
function pageTools(first) {
  if (RO || pages.length < 2) return "";
  return `<div class="ptools"><button type="button" class="grip" data-pdrag title="Drag onto another page's spot">⠿ move</button>${first ? `<span>highlight</span>` : `<button type="button" data-phl>make highlight</button>`}</div>`;
}
async function movePage(slug, to) {
  const list = pages.map((p) => p.slug).filter((s) => s !== slug);
  list.splice(to, 0, slug);
  const before = pages;
  pages = list.map((s) => before.find((p) => p.slug === s)); render();
  try { pages = await api("PATCH", "/api/pages", { order: list }); say(""); }
  catch (err) { pages = before; render(); say(err.message, true); }
}

function morePages(exclude) {
  const others = pages.filter((p) => p.slug !== exclude).slice(0, 3);
  return others.length ? `<section class="more-pages"><h2>More pages</h2><div class="grid">${others.map(pageCard).join("")}</div></section>` : "";
}

function viewPage(p) {
  return `${pageHead(p)}
  <div class="col"><div class="bar"><input id="q" type="search" placeholder="Search this page" aria-label="Search this page" value="${esc(query)}"></div>
  <div id="list"></div><div class="foot" id="foot"></div></div>
  ${morePages(p.slug)}`;
}
function renderHead() {
  const p = pageOf(route().page); const w = $("pwrap");
  if (p && w) w.outerHTML = pageHead(p);
}
function pageHead(p) {
  let side;
  if (pageMode === "edit" && !RO) {
    side = `<form class="pedit" id="pedit">
      <input id="peName" value="${esc(p.name)}" aria-label="Page name" maxlength="80">
      <textarea id="peDesc" placeholder="A line about this page (optional)" aria-label="Page description" maxlength="600">${esc(p.description || "")}</textarea>
      <input type="hidden" id="peCover" value="${esc(p.cover || "stack")}">
      <div class="acts"><button class="btn" type="submit">Save</button><button class="btn q" type="button" data-pact="cancel">Cancel</button></div></form>`;
  } else {
    side = `${kick(p)}<h1>${esc(p.name)}</h1>${paras(p.description)}`
      + (RO ? "" : `<div class="pacts">${pageMode === "delete"
        ? `<span class="warn">Delete this page? Its albums stay, waiting to be put in another page.</span><button class="warn" data-pact="del-yes">Delete page</button><button data-pact="cancel">Keep</button>`
        : `<button data-pact="edit">edit page</button><button data-pact="delete">delete page</button>`}</div>`);
  }
  return `<div class="page" id="pwrap"><a class="back" href="${u("/")}" data-nav>← all pages</a>
  <div class="phead">${collage(p)}<div>${side}</div></div>
  ${pageMode === "edit" && !RO ? `<div class="picker"><div class="gl">Cover style</div><div class="styles">${[...(p.image ? [["photo", "Photo"]] : []), ...COVER_STYLES].map(([k, label]) =>
    `<button type="button" class="sty${(p.cover || "stack") === k ? " on" : ""}" data-cover="${k}" aria-pressed="${(p.cover || "stack") === k}">${collage(p, k)}<span>${label}</span></button>`).join("")}</div></div>` : ""}</div>`;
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

let moveSlugs = null;    // album order on screen when moving is allowed
function renderFilter() {
  const list0 = scoped();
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
}
function visible() {
  const list0 = scoped();
  const q = query.toLowerCase();
  return [list0, list0.filter((e) => (!genre || (e.genres || []).includes(genre))
    && (!q || [e.title, e.artist, e.note, ...(e.genres || [])].join(" ").toLowerCase().includes(q)))];
}
function posFor(slug) {
  if (!moveSlugs) return null;
  const i = moveSlugs.indexOf(slug);
  return i < 0 ? null : { i, n: moveSlugs.length };
}
function renderList() {
  const r = route();
  const box = $("list"); if (!box) return;
  renderFilter();
  const [list0] = visible();
  const q = query.toLowerCase();
  const list = list0.filter((e) => (!genre || (e.genres || []).includes(genre))
    && (!q || [e.title, e.artist, e.note, ...(e.genres || [])].join(" ").toLowerCase().includes(q)));
  const canMove = r.page && list.length === list0.length && list.length > 1;
  moveSlugs = canMove ? list.map((e) => e.slug) : null;
  box.innerHTML = list.length ? list.map((e) => card(e, false, posFor(e.slug))).join("")
    : `<p class="empty">${list0.length ? "Nothing matches." : r.unfiled ? "Every album is in a page." : RO ? "Nothing on this page yet." : "Nothing on this page yet. Paste a Bandcamp link above to add the first album."}</p>`;
  renderFoot();
}
function renderFoot() {
  const [list0, list] = visible();
  if ($("foot")) $("foot").textContent = list0.length && list.length !== list0.length ? `${list.length} of ${plural(list0.length, "album")}.` : "";
}

// ---------- updating one album without touching the other players ----------
// Redrawing a card would reload its Bandcamp player (and stop the music), so only the parts that changed are swapped.
function refreshEntry(slug, withPlayer) {
  const el = $(`e-${slug}`); const e = entries.find((x) => x.slug === slug);
  if (!el || !e) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = card(e, !!route().slug, posFor(slug));
  const fresh = [...tmp.firstElementChild.children];
  [...el.children].forEach((old, k) => { if (fresh[k] && (withPlayer || !old.classList.contains("player"))) old.replaceWith(fresh[k]); });
}
function refreshMetas() {
  (moveSlugs || []).forEach((s) => {
    const el = $(`e-${s}`); const e = entries.find((x) => x.slug === s); if (!el || !e) return;
    const tmp = document.createElement("div"); tmp.innerHTML = card(e, false, posFor(s));
    el.querySelector(".meta").replaceWith(tmp.firstElementChild.querySelector(".meta"));
  });
}
// The player you last clicked is probably the one playing; keep it in place when reordering.
let lastPlayer = null;
window.addEventListener("blur", () => setTimeout(() => { const a = document.activeElement; if (a && a.tagName === "IFRAME") lastPlayer = a; }, 0));
function applyOrder(slugs) {
  const box = $("list"); if (!box) return;
  const nodes = slugs.map((s) => $(`e-${s}`)).filter(Boolean);
  if (typeof box.moveBefore === "function") {
    // Newer browsers can move an iframe without reloading it.
    try { nodes.forEach((n) => box.moveBefore(n, null)); return; } catch {}
  }
  let k = nodes.findIndex((n) => lastPlayer && n.contains(lastPlayer));
  if (k < 0) k = 0;
  for (let i = k - 1; i >= 0; i--) box.insertBefore(nodes[i], nodes[i + 1]);
  for (let i = k + 1; i < nodes.length; i++) nodes[i - 1].after(nodes[i]);
}
async function saveOrder(slugs) {
  const pslug = route().page; const p = pageOf(pslug); if (!p) return;
  p.order = slugs; moveSlugs = slugs.slice();
  applyOrder(slugs); refreshMetas();
  try { await api("PATCH", `/api/pages/${encodeURIComponent(pslug)}`, { order: slugs }); } catch (err) { say(err.message, true); }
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
    const np = await api("PATCH", `/api/pages/${encodeURIComponent(slug)}`, { name: $("peName").value, description: $("peDesc").value, cover: $("peCover").value });
    Object.assign(pageOf(slug), np); pageMode = ""; renderHead();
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
    const pg = pageOf(e.page);
    if (pg && Array.isArray(pg.order)) pg.order.unshift(e.slug);
    if (route().page === e.page && $("list") && !query && !genre) {
      $("list").querySelector(".empty")?.remove();
      moveSlugs = inPage(e.page).length > 1 ? inPage(e.page).map((x) => x.slug) : null;
      $("list").insertAdjacentHTML("afterbegin", card(e, false, posFor(e.slug)));
      refreshMetas(); renderFilter(); renderHead();
    } else go(u(`/p/${encodeURIComponent(e.page)}`));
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
$("view").addEventListener("input", (ev) => {
  if (ev.target.id === "q") { query = ev.target.value; renderList(); }
  if (ev.target.matches("[data-chip], .chipadd")) ev.target.size = Math.max(ev.target.classList.contains("chipadd") ? 8 : 2, ev.target.value.length);
});
$("view").addEventListener("keydown", (ev) => {
  const t = ev.target;
  if (t.classList.contains("chipadd")) {
    if ((ev.key === "Enter" || ev.key === ",") && t.value.trim()) {
      ev.preventDefault();
      for (const v of t.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) t.insertAdjacentHTML("beforebegin", chip(v));
      t.value = ""; t.size = 8;
    } else if (ev.key === "Backspace" && !t.value) { const prev = t.previousElementSibling; if (prev && prev.classList.contains("chip")) prev.remove(); }
    else if (ev.key === "Enter") ev.preventDefault();
  }
});

$("view").addEventListener("change", (ev) => {
  if (ev.target.dataset.f !== "page") return;
  const n = ev.target.closest(".edit").querySelector('[data-f="newPage"]');
  n.hidden = ev.target.value !== "__new"; if (!n.hidden) n.focus();
});

$("view").addEventListener("click", async (ev) => {
  const sty = ev.target.closest("[data-cover]");
  if (sty) {
    const p = pageOf(route().page); if (!p) return;
    $("peCover").value = sty.dataset.cover;
    document.querySelectorAll(".sty").forEach((b) => { const on = b === sty; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    document.querySelector(".phead > .collage").outerHTML = collage(p, sty.dataset.cover);
    return;
  }
  const hl = ev.target.closest("[data-phl]");
  if (hl) { await movePage(hl.closest(".pcell").dataset.page, 0); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  const cd = ev.target.closest("[data-chipdel]");
  if (cd) { const box = cd.closest(".chips"); cd.parentElement.remove(); box.querySelector(".chipadd").focus(); return; }
  if (ev.target.classList.contains("chips")) { ev.target.querySelector(".chipadd").focus(); return; }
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
    renderHead(); if (pageMode === "edit") $("peName")?.focus(); return;
  }
  const b = ev.target.closest("[data-act]"); if (!b) return;
  const art = b.closest(".entry"); const slug = art.dataset.slug;
  const i = entries.findIndex((e) => e.slug === slug);
  const act = b.dataset.act;
  if (act === "edit") { openEditor(slug); return; }
  if (act === "cancel") { editing = null; confirmDel = null; refreshEntry(slug); return; }
  if (act === "del") { confirmDel = slug; art.querySelector(".acts").outerHTML = actsHtml(entries[i]); return; }
  if (act === "del-no") { confirmDel = null; art.querySelector(".acts").outerHTML = actsHtml(entries[i]); return; }
  if (act === "up" || act === "down") {
    const list = (moveSlugs || []).slice();
    const k = list.indexOf(slug), j = act === "up" ? k - 1 : k + 1;
    if (k < 0 || j < 0 || j >= list.length) return;
    [list[k], list[j]] = [list[j], list[k]];
    await saveOrder(list);
    const moved = $(`e-${slug}`); if (moved) { moved.scrollIntoView({ block: "nearest" }); moved.querySelector(`[data-act="${act}"]`)?.focus(); }
    return;
  }
  try {
    if (act === "save" || act === "refresh") {
      const f = (k) => art.querySelector(`[data-f="${k}"]`);
      const data = { note: f("note").value };
      if (act === "save") {
        data.genres = readChips(f("genres"));
        const pg = f("page").value;
        if (pg === "__new") { if (!f("newPage").value.trim()) { say("Give the new page a name.", true); f("newPage").focus(); return; } data.newPage = f("newPage").value; }
        else if (pg) data.page = pg;
        if (f("track") && f("track").value) data.track = Number(f("track").value);
        if (entries[i]._tracksLoaded) data.tracks = entries[i].tracks;
      } else data.refresh = true;
      b.disabled = true;
      const before = entries[i];
      const e = await api("PATCH", `/api/entries/${encodeURIComponent(slug)}`, data);
      if (data.newPage) pages = await api("GET", "/api/pages");
      entries[i] = e;
      if (act === "save") editing = null;
      say("");
      const r = route();
      if (r.page && e.page !== r.page) {
        // Moved to another page: take it off this one.
        art.remove(); if (moveSlugs) moveSlugs = moveSlugs.filter((x) => x !== slug);
        refreshMetas(); renderFilter(); renderFoot(); renderHead();
        say(`Moved to ${pageOf(e.page) ? pageOf(e.page).name : "another page"}.`);
      } else {
        // Reload this album's player only if what it plays changed.
        refreshEntry(slug, e.track !== before.track || e.id !== before.id || e.type !== before.type);
        renderFilter();
      }
    }
    if (act === "del-yes") {
      await api("DELETE", `/api/entries/${encodeURIComponent(slug)}`);
      entries.splice(i, 1); editing = null; confirmDel = null;
      pages.forEach((p) => { if (Array.isArray(p.order)) p.order = p.order.filter((x) => x !== slug); });
      if (route().slug) { go(u("/")); return; }
      art.remove(); if (moveSlugs) moveSlugs = moveSlugs.filter((x) => x !== slug);
      refreshMetas(); renderFilter(); renderFoot(); if (route().page) renderHead();
      if (!$("list").children.length) renderList();
    }
  } catch (err) { say(err.message, true); b.disabled = false; }
});

async function openEditor(slug) {
  const prev = editing;
  editing = slug; confirmDel = null;
  if (prev && prev !== slug) refreshEntry(prev);
  refreshEntry(slug);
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
    if (editing) { const s0 = editing; editing = null; confirmDel = null; refreshEntry(s0); }
    else if (pageMode) { pageMode = ""; renderHead(); }
    else if (!$("newp").hidden) closeNewPage();
  }
});

// ---------- drag to reorder: albums (by the ⠿ handle) and tags ----------
let drag = null;
$("view").addEventListener("pointerdown", (ev) => {
  if (RO || ev.button !== 0) return;
  const pgrip = ev.target.closest("[data-pdrag]");
  if (pgrip) {
    ev.preventDefault();
    drag = { kind: "page", item: pgrip.closest(".pcell"), start: ev.target, x: ev.clientX, y: ev.clientY, moved: false, target: null, cy: ev.clientY };
    try { pgrip.setPointerCapture(ev.pointerId); } catch {}
    return;
  }
  const grip = ev.target.closest("[data-drag]");
  const chipEl = !grip && ev.target.closest(".chip");
  if (chipEl && ev.target.closest("button, input")) return;
  if (!grip && !chipEl) return;
  ev.preventDefault();
  drag = { kind: grip ? "entry" : "chip", item: grip ? grip.closest(".entry") : chipEl, start: ev.target, x: ev.clientX, y: ev.clientY, moved: false, target: null, after: false, cy: ev.clientY };
  try { (grip || chipEl).setPointerCapture(ev.pointerId); } catch {}
});
function clearDrop() { document.querySelectorAll(".drop-before, .drop-after, .drop-here").forEach((n) => n.classList.remove("drop-before", "drop-after", "drop-here")); }
function dragOver(cx, cy) {
  const under = document.elementFromPoint(cx, cy);
  if (drag.kind === "chip") {
    const t = under && under.closest(".chip");
    if (t && t !== drag.item && t.parentElement === drag.item.parentElement) {
      const r = t.getBoundingClientRect();
      if (cx > r.left + r.width / 2) t.after(drag.item); else t.before(drag.item);
    }
    return;
  }
  clearDrop(); drag.target = null;
  if (drag.kind === "page") {
    const c = under && under.closest(".pcell");
    if (c && c !== drag.item) { drag.target = c; c.classList.add("drop-here"); }
    return;
  }
  const t = under && under.closest("#list .entry");
  if (t && t !== drag.item) {
    const r = t.getBoundingClientRect();
    drag.after = cy > r.top + r.height / 2; drag.target = t;
    t.classList.add(drag.after ? "drop-after" : "drop-before");
  }
}
function autoScroll() {
  if (!drag || drag.kind === "chip" || !drag.moved) return;
  const edge = 80, y = drag.cy;
  const dy = y < edge ? -Math.ceil((edge - y) / 5) : y > innerHeight - edge ? Math.ceil((y - innerHeight + edge) / 5) : 0;
  if (dy) { window.scrollBy(0, dy); dragOver(drag.cx, drag.cy); }
  requestAnimationFrame(autoScroll);
}
document.addEventListener("pointermove", (ev) => {
  if (!drag) return;
  if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 5) return;
  drag.cx = ev.clientX; drag.cy = ev.clientY;
  if (!drag.moved) { drag.moved = true; drag.item.classList.add("dragging"); document.body.classList.add("is-dragging"); requestAnimationFrame(autoScroll); }
  dragOver(ev.clientX, ev.clientY);
});
function endDrag(ok) {
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove("is-dragging"); d.item.classList.remove("dragging"); clearDrop();
  if (!ok) return;
  if (!d.moved) { if (d.kind === "chip" && d.start.closest(".t")) renameChip(d.item); return; }
  if (d.kind === "page" && d.target) { movePage(d.item.dataset.page, pages.findIndex((p) => p.slug === d.target.dataset.page)); return; }
  if (d.kind === "entry" && d.target && moveSlugs) {
    const me = d.item.dataset.slug;
    const list = moveSlugs.filter((x) => x !== me);
    let k = list.indexOf(d.target.dataset.slug); if (d.after) k++;
    list.splice(k, 0, me);
    saveOrder(list);
  }
}
document.addEventListener("pointerup", () => endDrag(true));
document.addEventListener("pointercancel", () => endDrag(false));

// ---------- links while writing ----------
// Select words, then paste a link (or press Cmd+K / click "link") to turn them into [words](link).
function wrapLink(ta, href) {
  const a = ta.selectionStart, b = ta.selectionEnd;
  const words = ta.value.slice(a, b).replace(/^\s+|\s+$/g, "") || href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  const out = `[${words}](${href})`;
  ta.focus(); ta.setSelectionRange(a, b);
  if (!document.execCommand("insertText", false, out)) ta.setRangeText(out, a, b, "end");
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
const isUrl = (v) => /^https?:\/\/\S+$/i.test(v.trim());
document.addEventListener("paste", (ev) => {
  const ta = ev.target;
  if (!(ta instanceof HTMLTextAreaElement) || ta.selectionStart === ta.selectionEnd) return;
  const v = (ev.clipboardData && ev.clipboardData.getData("text")) || "";
  if (!isUrl(v)) return;
  ev.preventDefault(); wrapLink(ta, v.trim());
});
function askLink(ta) {
  document.querySelector(".linkbar")?.remove();
  const a = ta.selectionStart, b = ta.selectionEnd;
  const bar = document.createElement("div");
  bar.className = "linkbar";
  bar.innerHTML = `<span>Link${a !== b ? ` for “${esc(ta.value.slice(a, b).slice(0, 40))}”` : ""}</span><input type="url" placeholder="https://…" aria-label="Link address"><button type="button" class="btn">Add</button><button type="button" class="btn q">Cancel</button>`;
  ta.after(bar);
  const inp = bar.querySelector("input"); inp.focus();
  const done = (ok) => { const h = inp.value.trim(); bar.remove(); ta.focus(); ta.setSelectionRange(a, b); if (ok && h) wrapLink(ta, /^https?:\/\//i.test(h) ? h : "https://" + h); };
  bar.querySelector(".btn").onclick = () => done(true);
  bar.querySelector(".q").onclick = () => done(false);
  inp.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); done(true); } if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); done(false); } });
}
// Select words and press Cmd+I (or the "italic" button): *words*. Again on the same words removes it.
function toggleItalic(ta) {
  let a = ta.selectionStart, b = ta.selectionEnd;
  const v = ta.value;
  while (a < b && /\s/.test(v[a])) a++;
  while (b > a && /\s/.test(v[b - 1])) b--;
  ta.focus();
  if (a === b) { ta.setSelectionRange(a, a); document.execCommand("insertText", false, "**") || ta.setRangeText("**", a, a, "end"); ta.setSelectionRange(a + 1, a + 1); return; }
  const inner = v.slice(a, b);
  let out, start = a;
  if (v[a - 1] === "*" && v[b] === "*") { ta.setSelectionRange(a - 1, b + 1); out = inner; start = a - 1; }
  else if (inner.length > 1 && inner.startsWith("*") && inner.endsWith("*")) { ta.setSelectionRange(a, b); out = inner.slice(1, -1); }
  else { ta.setSelectionRange(a, b); out = `*${inner}*`; }
  if (!document.execCommand("insertText", false, out)) ta.setRangeText(out, ta.selectionStart, ta.selectionEnd, "end");
  ta.setSelectionRange(start + (out.startsWith("*") && out !== inner ? 1 : 0), start + (out.startsWith("*") && out !== inner ? out.length - 1 : out.length));
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}
document.addEventListener("keydown", (ev) => {
  if (!(ev.target instanceof HTMLTextAreaElement) || !(ev.metaKey || ev.ctrlKey)) return;
  const k = ev.key.toLowerCase();
  if (k === "k") { ev.preventDefault(); askLink(ev.target); }
  if (k === "i") { ev.preventDefault(); toggleItalic(ev.target); }
}, true);
// a small "link" helper under each text box
function addLinkHelp(root0) {
  (root0 || document).querySelectorAll("textarea:not([data-lh])").forEach((ta) => {
    ta.dataset.lh = "1";
    const h = document.createElement("div");
    h.className = "linkhelp";
    h.innerHTML = `<button type="button" data-linkbtn>link</button><button type="button" data-italbtn><i>italic</i></button> <span>select words, then paste a link (⌘K) or make them italic (⌘I)</span>`;
    ta.after(h);
  });
}
document.addEventListener("mousedown", (ev) => { if (ev.target.closest("[data-linkbtn], [data-italbtn]")) ev.preventDefault(); });
document.addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-linkbtn], [data-italbtn]"); if (!b) return;
  const ta = b.parentElement.previousElementSibling;
  if (!(ta instanceof HTMLTextAreaElement)) return;
  if (b.hasAttribute("data-italbtn")) toggleItalic(ta); else askLink(ta);
});
new MutationObserver(() => addLinkHelp()).observe(document.body, { childList: true, subtree: true });
addLinkHelp();

load();
}
