// Builds the read-only public site into docs/ (served by GitHub Pages from the main branch).
// Run on its own with `npm run build`; the "Push to web" button also runs it.
const fs = require("fs");
const path = require("path");

const BASE = "/mileu-music"; // GitHub Pages path: https://<user>.github.io/mileu-music
const ROOT = __dirname;
const OUT = path.join(ROOT, "docs");

function build(entries, pages = []) {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const pub = (f) => fs.readFileSync(path.join(ROOT, "public", f), "utf8");

  const v = Date.now(); // new file names each push, so browsers never show a stale copy
  const html = pub("index.html")
    .replace('href="/style.css"', `href="${BASE}/style.css?v=${v}"`)
    .replace('src="/app.js"', `src="${BASE}/app.js?v=${v}"`)
    .replace("<title>", `<meta name="robots" content="noindex">\n<script>window.MM={static:true,base:${JSON.stringify(BASE)}}</script>\n<title>`);

  fs.writeFileSync(path.join(OUT, "index.html"), html);
  fs.writeFileSync(path.join(OUT, "404.html"), html); // lets /e/<album> and /genre/<name> links open directly
  fs.writeFileSync(path.join(OUT, "app.js"), pub("app.js"));
  fs.writeFileSync(path.join(OUT, "style.css"), pub("style.css"));
  const covers = path.join(ROOT, "public", "covers"); // finished cover pictures (a page's "image")
  if (fs.existsSync(covers)) fs.cpSync(covers, path.join(OUT, "covers"), { recursive: true });
  fs.writeFileSync(path.join(OUT, "entries.json"), JSON.stringify(entries, null, 1));
  fs.writeFileSync(path.join(OUT, "pages.json"), JSON.stringify(pages, null, 1));
  fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
  return entries.length;
}

module.exports = { build, BASE };

if (require.main === module) {
  const { readAll, readPages } = require("./server.js");
  console.log(`Built docs/ with ${build(readAll(), readPages())} albums.`);
  process.exit(0);
}
