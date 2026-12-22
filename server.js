// mileu-music: a private feed of Bandcamp albums with short notes, grouped into pages.
// No dependencies. Run with `npm start` (or `node server.js`), then open http://localhost:4321
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const PORT = Number(process.env.PORT) || 4321;
const ROOT = __dirname;
const ENTRIES = path.join(ROOT, "entries");
const PAGES = path.join(ROOT, "pages.json");
const PUBLIC = path.join(ROOT, "public");
fs.mkdirSync(ENTRIES, { recursive: true });

// ---------- storage: one Markdown file per album ----------
// Frontmatter lines are `key: <JSON value>`, the note follows the second `---`.
const FIELDS = ["url", "type", "id", "title", "artist", "cover", "released", "genres", "page", "track", "tracks", "added", "updated"];

function serialize(e) {
  const head = FIELDS.filter((k) => e[k] !== undefined && e[k] !== null && e[k] !== "").map((k) => `${k}: ${JSON.stringify(e[k])}`);
  return `---\n${head.join("\n")}\n---\n${(e.note || "").trim()}\n`;
}

function parse(slug, text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const e = { slug };
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i < 1) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    try { e[k] = JSON.parse(v); } catch { e[k] = v; }
  }
  e.note = m[2].trim();
  if (!Array.isArray(e.genres)) e.genres = [];
  return e;
}

function readAll() {
  return fs.readdirSync(ENTRIES)
    .filter((f) => f.endsWith(".md"))
    .map((f) => parse(f.slice(0, -3), fs.readFileSync(path.join(ENTRIES, f), "utf8")))
    .filter(Boolean)
    .sort((a, b) => String(b.added).localeCompare(String(a.added)));
}

const fileOf = (slug) => path.join(ENTRIES, `${slug}.md`);
const validSlug = (s) => /^[a-z0-9-]{1,120}$/.test(s);
const write = (e) => { const { slug, ...rest } = e; fs.writeFileSync(fileOf(slug), serialize(rest)); };
const readEntry = (slug) => parse(slug, fs.readFileSync(fileOf(slug), "utf8"));

function slugify(s) {
  return String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "item";
}

function uniqueSlug(base, taken) {
  let s = base, n = 2;
  while (taken(s)) s = `${base}-${n++}`;
  return s;
}

// ---------- pages (pages.json): [{ slug, name, created }] ----------
// The first page is the highlight on the home page. Until you move pages they go newest first;
// after that "pos" keeps your order, and new pages come in right after the highlight.
function readPages() {
  let all;
  try { all = JSON.parse(fs.readFileSync(PAGES, "utf8")); } catch { return []; }
  const placed = all.filter((p) => Number.isInteger(p.pos)).sort((a, b) => a.pos - b.pos);
  const fresh = all.filter((p) => !Number.isInteger(p.pos)).sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return [...placed.slice(0, 1), ...fresh, ...placed.slice(1)];
}
function orderPages(slugs) {
  const pages = readPages();
  const rank = (p) => { const i = slugs.indexOf(p.slug); return i < 0 ? slugs.length + pages.indexOf(p) : i; };
  const sorted = [...pages].sort((a, b) => rank(a) - rank(b));
  sorted.forEach((p, i) => { p.pos = i; });
  writePages(sorted);
  return sorted;
}
const writePages = (p) => fs.writeFileSync(PAGES, JSON.stringify(p, null, 2) + "\n");

function createPage(name, description) {
  name = String(name || "").trim().slice(0, 80);
  description = String(description || "").trim().slice(0, 600);
  if (!name) throw new Error("Give the page a name.");
  const pages = readPages();
  const found = pages.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (found) return found;
  const page = { slug: uniqueSlug(slugify(name), (s) => pages.some((p) => p.slug === s)), name, description, created: new Date().toISOString() };
  pages.push(page); writePages(pages);
  return page;
}

// Albums inside a page keep the order you set; new ones go to the top.
function placeFirst(pageSlugValue, entrySlug) {
  const pages = readPages();
  for (const p of pages) if (Array.isArray(p.order)) p.order = p.order.filter((s) => s !== entrySlug);
  const p = pages.find((x) => x.slug === pageSlugValue);
  if (p && Array.isArray(p.order)) p.order.unshift(entrySlug);
  writePages(pages);
}
function dropFromOrders(entrySlug) {
  const pages = readPages();
  for (const p of pages) if (Array.isArray(p.order)) p.order = p.order.filter((s) => s !== entrySlug);
  writePages(pages);
}
const COVERS = ["stack", "mosaic", "strips", "duotone", "scatter", "pixel", "type", "halftone", "mirror", "glitch", "poster", "behind", "overlay", "split", "band", "outline", "photo"];

// ---------- Bandcamp lookup ----------
const unescapeHtml = (s) => s
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function normalizeUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  u.protocol = "https:";
  u.search = ""; u.hash = "";
  return u.toString().replace(/\/$/, "");
}

function toDate(s) {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d) ? "" : d.toISOString().slice(0, 10);
}

async function lookup(raw) {
  const url = normalizeUrl(raw);
  if (!url) throw new Error("That doesn't look like a link.");
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (Macintosh) mileu-music" }, redirect: "follow" });
  if (!res.ok) throw new Error(`Bandcamp answered ${res.status}.`);
  const html = await res.text();

  const props = html.match(/name="bc-page-properties"\s+content="([^"]+)"/);
  if (!props) throw new Error("Couldn't find a Bandcamp album or track on that page.");
  const p = JSON.parse(unescapeHtml(props[1]));
  if (!["a", "t"].includes(p.item_type)) throw new Error("That link is a Bandcamp page, but not an album or track.");

  let ld = {};
  const ldm = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  if (ldm) { try { ld = JSON.parse(ldm[1]); } catch {} }

  let tr = {};
  const trm = html.match(/data-tralbum="([^"]*)"/);
  if (trm) { try { tr = JSON.parse(unescapeHtml(trm[1])); } catch {} }

  const og = (k) => { const m = html.match(new RegExp(`property="og:${k}"\\s+content="([^"]*)"`)); return m ? unescapeHtml(m[1]) : ""; };
  let title = ld.name || "", artist = (ld.byArtist && ld.byArtist.name) || "";
  if (!title || !artist) {
    const t = og("title"); const i = t.lastIndexOf(", by ");
    if (i > 0) { title = title || t.slice(0, i); artist = artist || t.slice(i + 5); } else title = title || t;
  }

  // Genres: the album's own Bandcamp tags, minus the artist's location tag.
  let tags = Array.isArray(ld.keywords) ? ld.keywords
    : typeof ld.keywords === "string" ? ld.keywords.split(",") : [];
  if (!tags.length) tags = [...html.matchAll(/class="tag"[^>]*>([^<]+)</g)].map((m) => unescapeHtml(m[1]));
  const place = String((ld.byArtist && ld.byArtist.foundingLocation && ld.byArtist.foundingLocation.name)
    || (ld.publisher && ld.publisher.foundingLocation && ld.publisher.foundingLocation.name) || "").toLowerCase();
  const genres = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))]
    .filter((t) => !(place && place.split(",")[0].trim() === t));

  // Tracks the player can start on (only ones Bandcamp lets you stream).
  const tracks = (Array.isArray(tr.trackinfo) ? tr.trackinfo : [])
    .filter((t) => t.track_id)
    .map((t) => ({ id: t.track_id, num: t.track_num || null, title: String(t.title || ""), dur: Math.round(t.duration || 0), play: !!t.file }));

  return {
    url: normalizeUrl(res.url) || url,
    type: p.item_type,
    id: p.item_id,
    title: title.trim(),
    artist: artist.trim(),
    cover: (ld.image && String(ld.image)) || og("image"),
    released: toDate(tr.album_release_date) || toDate(tr.current && tr.current.release_date) || toDate(ld.datePublished),
    genres,
    tracks: p.item_type === "a" ? tracks : [],
    featured: p.item_type === "a" ? (tr.featured_track_id || ((tracks.find((t) => t.play) || tracks[0] || {}).id) || null) : null,
  };
}

// ---------- publishing to GitHub ----------
function git(args) {
  return new Promise((resolve, reject) => execFile("git", args, { cwd: ROOT }, (err, out, errOut) =>
    err ? reject(new Error((errOut || err.message).trim().split("\n").pop())) : resolve(out)));
}

async function pushToWeb() {
  delete require.cache[require.resolve("./build.js")];
  const { build } = require("./build.js");
  const n = build(readAll(), readPages());
  await git(["add", "-A"]);
  if ((await git(["status", "--porcelain"])).trim()) await git(["commit", "-m", `Update notes (${n} albums)`]);
  await git(["push"]);
  return `Pushed ${n} album${n === 1 ? "" : "s"}. The web page updates in a minute or two.`;
}

// ---------- HTTP ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".jpg": "image/jpeg" };

function send(res, code, body, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function body(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error("Bad request.")); } });
  });
}

function serveStatic(res, file) {
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return send(res, 404, { error: "Not found" });
  res.writeHead(200, { "Content-Type": TYPES[path.extname(full)] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(full).pipe(res);
}

const pageSlug = (b) => {
  if (b.newPage) return createPage(b.newPage, b.newPageDescription).slug;
  if (b.page && readPages().some((p) => p.slug === b.page)) return b.page;
  return undefined;
};

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const parts = u.pathname.split("/").filter(Boolean);
  try {
    if (parts[0] === "api") {
      if (parts[1] === "lookup" && req.method === "GET") return send(res, 200, await lookup(u.searchParams.get("url")));
      if (parts[1] === "push" && req.method === "POST") return send(res, 200, { message: await pushToWeb() });

      if (parts[1] === "pages" && !parts[2]) {
        if (req.method === "GET") return send(res, 200, readPages());
        if (req.method === "POST") { const b = await body(req); return send(res, 201, createPage(b.name, b.description)); }
        if (req.method === "PATCH") { const b = await body(req); if (!Array.isArray(b.order)) throw new Error("No order given."); return send(res, 200, orderPages(b.order.map(String))); }
      }
      if (parts[1] === "pages" && parts[2]) {
        const pages = readPages();
        const page = pages.find((p) => p.slug === parts[2]);
        if (!page) return send(res, 404, { error: "Not found" });
        if (req.method === "PATCH") {
          const b = await body(req);
          if ("name" in b) {
            const name = String(b.name || "").trim().slice(0, 80);
            if (!name) throw new Error("Give the page a name.");
            page.name = name;
          }
          if ("description" in b) page.description = String(b.description || "").trim().slice(0, 600);
          if ("cover" in b && COVERS.includes(b.cover)) page.cover = b.cover;
          if (Array.isArray(b.order)) page.order = b.order.map(String).filter(validSlug).slice(0, 5000);
          writePages(pages); return send(res, 200, page);
        }
        if (req.method === "DELETE") {
          // The albums stay; they just stop belonging to this page.
          for (const e of readAll()) if (e.page === page.slug) { delete e.page; write(e); }
          writePages(pages.filter((p) => p !== page));
          return send(res, 200, { ok: true });
        }
      }

      if (parts[1] === "entries" && !parts[2]) {
        if (req.method === "GET") return send(res, 200, readAll());
        if (req.method === "POST") {
          const b = await body(req);
          const clean = normalizeUrl(b.url);
          const all = readAll();
          const existing = clean && all.find((e) => e.url === clean);
          if (existing) return send(res, 409, { error: "Already in your notes.", slug: existing.slug });
          const page = pageSlug(b);
          if (!page) throw new Error("Choose a page for this album.");
          const meta = await lookup(b.url);
          const dupe = all.find((e) => e.id === meta.id && e.type === meta.type);
          if (dupe) return send(res, 409, { error: "Already in your notes.", slug: dupe.slug });
          const { featured, ...rest } = meta;
          const track = meta.tracks.some((t) => t.id === Number(b.track)) ? Number(b.track) : featured;
          const e = {
            slug: uniqueSlug(slugify(`${meta.artist} ${meta.title}`), (s) => fs.existsSync(fileOf(s))),
            ...rest, track, page, added: new Date().toISOString(), note: String(b.note || ""),
          };
          write(e);
          placeFirst(page, e.slug);
          return send(res, 201, e);
        }
      }
      if (parts[1] === "entries" && parts[2] && validSlug(parts[2])) {
        const slug = parts[2];
        if (!fs.existsSync(fileOf(slug))) return send(res, 404, { error: "Not found" });
        const e = readEntry(slug);
        if (req.method === "GET") return send(res, 200, e);
        if (req.method === "PATCH") {
          const b = await body(req);
          if (b.refresh) { const { featured, ...m } = await lookup(e.url); Object.assign(e, m); if (!e.track) e.track = featured; }
          if (typeof b.note === "string") e.note = b.note;
          if (Array.isArray(b.genres)) e.genres = b.genres.map((g) => String(g).trim().toLowerCase()).filter(Boolean);
          if (Array.isArray(b.tracks)) e.tracks = b.tracks.filter((t) => t && Number(t.id))
            .map((t) => ({ id: Number(t.id), num: t.num || null, title: String(t.title || ""), dur: Math.round(Number(t.dur) || 0), play: t.play !== false }));
          if ("track" in b) e.track = (e.tracks || []).some((t) => t.id === Number(b.track)) ? Number(b.track) : e.track;
          if ("page" in b || "newPage" in b) { const p = pageSlug(b); if (p && p !== e.page) { e.page = p; placeFirst(p, e.slug); } }
          e.updated = new Date().toISOString();
          write(e);
          return send(res, 200, e);
        }
        if (req.method === "DELETE") { fs.unlinkSync(fileOf(slug)); dropFromOrders(slug); return send(res, 200, { ok: true }); }
      }
      return send(res, 404, { error: "Not found" });
    }
    if (parts.length === 0 || ["e", "p", "unfiled"].includes(parts[0])) return serveStatic(res, "index.html");
    return serveStatic(res, parts.join("/"));
  } catch (err) {
    return send(res, 400, { error: err.message || "Something went wrong." });
  }
});

module.exports = { readAll, readPages };
if (require.main === module) server.listen(PORT, "127.0.0.1", () => console.log(`mileu-music is running at http://localhost:${PORT}`));
