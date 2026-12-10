// mileu-music: a private feed of Bandcamp albums with short notes.
// No dependencies. Run with `npm start` (or `node server.js`), then open http://localhost:4321
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const PORT = Number(process.env.PORT) || 4321;
const ROOT = __dirname;
const ENTRIES = path.join(ROOT, "entries");
const PUBLIC = path.join(ROOT, "public");
fs.mkdirSync(ENTRIES, { recursive: true });

// ---------- storage: one Markdown file per album ----------
// Frontmatter lines are `key: <JSON value>`, the note follows the second `---`.
const FIELDS = ["url", "type", "id", "title", "artist", "cover", "released", "genres", "added", "updated"];

function serialize(e) {
  const head = FIELDS.filter((k) => e[k] !== undefined).map((k) => `${k}: ${JSON.stringify(e[k])}`);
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

function slugify(s) {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "album";
}

function uniqueSlug(base) {
  let s = base, n = 2;
  while (fs.existsSync(fileOf(s))) s = `${base}-${n++}`;
  return s;
}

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

  const og = (k) => { const m = html.match(new RegExp(`property="og:${k}"\\s+content="([^"]*)"`)); return m ? unescapeHtml(m[1]) : ""; };
  let title = ld.name || "", artist = (ld.byArtist && ld.byArtist.name) || "";
  if (!title || !artist) {
    const t = og("title"); const i = t.lastIndexOf(", by ");
    if (i > 0) { title = title || t.slice(0, i); artist = artist || t.slice(i + 5); } else title = title || t;
  }

  // Genres: the album's own Bandcamp tags. Drop the artist's location tag.
  let tags = Array.isArray(ld.keywords) ? ld.keywords
    : typeof ld.keywords === "string" ? ld.keywords.split(",") : [];
  if (!tags.length) tags = [...html.matchAll(/class="tag"[^>]*>([^<]+)</g)].map((m) => unescapeHtml(m[1]));
  const place = String((ld.byArtist && ld.byArtist.foundingLocation && ld.byArtist.foundingLocation.name)
    || (ld.publisher && ld.publisher.foundingLocation && ld.publisher.foundingLocation.name) || "").toLowerCase();
  const genres = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))]
    .filter((t) => !(place && place.split(",")[0].trim() === t));

  let released = "";
  if (ld.datePublished) { const d = new Date(ld.datePublished); if (!isNaN(d)) released = d.toISOString().slice(0, 10); }

  return {
    url: normalizeUrl(res.url) || url,
    type: p.item_type,
    id: p.item_id,
    title: title.trim(),
    artist: artist.trim(),
    cover: (ld.image && String(ld.image)) || og("image"),
    released,
    genres,
  };
}

// ---------- publishing to GitHub ----------
function git(args) {
  return new Promise((resolve, reject) => execFile("git", args, { cwd: ROOT }, (err, out, errOut) =>
    err ? reject(new Error((errOut || err.message).trim().split("\n").pop())) : resolve(out)));
}

async function pushToWeb() {
  const { build } = require("./build.js");
  const n = build(readAll());
  await git(["add", "-A"]);
  if ((await git(["status", "--porcelain"])).trim()) await git(["commit", "-m", `Update notes (${n} albums)`]);
  await git(["push"]);
  return `Pushed ${n} album${n === 1 ? "" : "s"}. The web page updates in a minute or two.`;
}

// ---------- HTTP ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };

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

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const parts = u.pathname.split("/").filter(Boolean);
  try {
    if (parts[0] === "api") {
      if (parts[1] === "lookup" && req.method === "GET") {
        return send(res, 200, await lookup(u.searchParams.get("url")));
      }
      if (parts[1] === "push" && req.method === "POST") return send(res, 200, { message: await pushToWeb() });
      if (parts[1] === "entries" && !parts[2]) {
        if (req.method === "GET") return send(res, 200, readAll());
        if (req.method === "POST") {
          const { url, note } = await body(req);
          const clean = normalizeUrl(url);
          const existing = clean && readAll().find((e) => e.url === clean);
          if (existing) return send(res, 409, { error: "Already in your notes.", slug: existing.slug });
          const meta = await lookup(url);
          const dupe = readAll().find((e) => e.id === meta.id && e.type === meta.type);
          if (dupe) return send(res, 409, { error: "Already in your notes.", slug: dupe.slug });
          const now = new Date().toISOString();
          const e = { slug: uniqueSlug(slugify(`${meta.artist} ${meta.title}`)), ...meta, added: now, note: String(note || "") };
          write(e);
          return send(res, 201, e);
        }
      }
      if (parts[1] === "entries" && parts[2] && validSlug(parts[2])) {
        const slug = parts[2];
        if (!fs.existsSync(fileOf(slug))) return send(res, 404, { error: "Not found" });
        const e = parse(slug, fs.readFileSync(fileOf(slug), "utf8"));
        if (req.method === "GET") return send(res, 200, e);
        if (req.method === "PATCH") {
          const b = await body(req);
          if (typeof b.note === "string") e.note = b.note;
          if (Array.isArray(b.genres)) e.genres = b.genres.map((g) => String(g).trim().toLowerCase()).filter(Boolean);
          if (b.refresh) { const m = await lookup(e.url); Object.assign(e, { ...m, genres: m.genres }); }
          e.updated = new Date().toISOString();
          write(e);
          return send(res, 200, e);
        }
        if (req.method === "DELETE") { fs.unlinkSync(fileOf(slug)); return send(res, 200, { ok: true }); }
      }
      return send(res, 404, { error: "Not found" });
    }
    if (parts.length === 0 || parts[0] === "e" || parts[0] === "genre") return serveStatic(res, "index.html");
    return serveStatic(res, parts.join("/"));
  } catch (err) {
    return send(res, 400, { error: err.message || "Something went wrong." });
  }
});

module.exports = { readAll };
if (require.main === module) server.listen(PORT, "127.0.0.1", () => console.log(`mileu-music is running at http://localhost:${PORT}`));
