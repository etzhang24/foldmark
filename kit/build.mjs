import { render } from "./render.ts";
// Rebuild with Node 24. Only dist/ is public. Never serve the project root.
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  existsSync,
  rmSync,
} from "node:fs";
import { serve } from "./worker.mjs";
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const site = json("content/site.json"),
  map = json("migration/routes.json");
const baseline = json("baseline/pages.json");
const layouts = json("migration/layouts.json");
const styles = existsSync("migration/styles.json")
  ? json("migration/styles.json")
  : [];
const cms = json(".pages.yml");
const live = process.argv.includes("--live");
const host = new URL(map.origin).hostname;
map.origin = "https://" + host;
const check = (value, fields) => {
  for (const [name, v] of Object.entries(value)) {
    const f = fields.find((field) => field.name === name);
    if (!f) throw Error("Missing editor field: " + name);
    if (f.type === "object" && f.list && Array.isArray(v))
      v.forEach((item) => check(item, f.fields));
    else if (
      f.type === "boolean"
        ? typeof v !== "boolean"
        : typeof v !== "string" || !["image", "string", "text"].includes(f.type)
    )
      throw Error("Wrong field type: " + name);
  }
};
check(site, cms.content[0].fields);
const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function picture(src, alt) {
  if (
    !src.startsWith("/images/") ||
    src.includes("..") ||
    !existsSync("public" + src)
  )
    throw Error("Missing photo: " + src);
  return '<img src="' + esc(src) + '" alt="' + esc(alt) + '">';
}
if (!/^#[0-9a-f]{6}$/i.test(site.color)) throw Error("Invalid brand color");
const routes = {},
  pages = new Map();
for (const p of site.pages) {
  p.images ??= [];
  p.links ??= [];
  p.description ??= "";
  p.body ??= "";
  const u = new URL(p.path, map.origin);
  if (
    u.origin !== map.origin ||
    u.pathname + u.search !== p.path ||
    !p.path.startsWith("/") ||
    p.path.startsWith("//") ||
    pages.has(p.path) ||
    !p.title.trim() ||
    !p.h1.trim()
  )
    throw Error("Check page: " + p.path);
  pages.set(p.path, p);
  routes[p.path] = { file: "/_pages/" + pages.size + ".html" };
}
for (const r of map.inventory) {
  if (r.strategy === "keep") {
    if (!pages.has(r.path)) throw Error("Missing " + r.path);
    continue;
  }
  if (pages.has(r.path)) throw Error("Duplicate route: " + r.path);
  if (r.strategy === "redirect" && pages.has(r.destination))
    routes[r.path] = { to: r.destination };
  else if (r.strategy === "drop" && r.reason.trim())
    routes[r.path] = { removed: true };
  else throw Error("Broken route: " + r.path);
}
// Independently check the archived XML. The capture manifest alone can miss pages.
for (const [i, entry] of json("baseline/sitemaps.json").entries()) {
  const { load } = await import("cheerio");
  const $ = load(readFileSync("baseline/sitemaps/" + i + ".xml", "utf8"), {
    xml: true,
  });
  $("url > loc").each((_, node) => {
    const u = new URL($(node).text().trim(), entry.url);
    if (u.hostname === host && !routes[u.pathname + u.search])
      throw Error("Unmapped sitemap address: " + u.href);
  });
}
function link(url, label) {
  const u = new URL(url, map.origin);
  if (u.hostname === host && u.protocol === "http:") u.protocol = "https:";
  if (
    u.hostname.endsWith(".invalid") ||
    !/^https?:$/.test(u.protocol) ||
    u.username ||
    u.password
  )
    throw Error("Check link: " + url);
  if (
    u.origin === map.origin &&
    (!routes[u.pathname + u.search] || routes[u.pathname + u.search].removed)
  )
    throw Error("Missing destination: " + url);
  return '<a href="' + esc(u.href) + '">' + esc(label) + "</a>";
}
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist/_pages", { recursive: true });
if (existsSync("public/images"))
  cpSync("public/images", "dist/images", { recursive: true });
for (const p of pages.values()) {
  const images = p.images.map((i) => picture(i.src, i.alt));
  if (layouts[p.path]) {
    for (const [key, count] of Object.entries(layouts[p.path].counts)) {
      const items = p[key] ?? [];
      if (
        items.length !== count ||
        items.some((item, i) => item.slot !== String(i))
      ) {
        throw Error(
          "Restore the original " + key + " order and count on " + p.path,
        );
      }
    }
    for (const item of p.links)
      if (!/^(?:mailto|tel):/i.test(item.url)) link(item.url, item.label);
    const html = render(
      layouts[p.path],
      p,
      map.origin,
      map.origin + p.path,
      live,
      false,
      styles,
    );
    writeFileSync("dist" + routes[p.path].file, html);
    continue;
  }
  const hero = p.feature ? images.shift() : "";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title><meta name="description" content="${esc(p.description)}"><link rel="canonical" href="${esc(map.origin + p.path)}">
<meta property="og:title" content="${esc(p.title)}">${p.images[0] ? '<meta property="og:image" content="' + esc(map.origin + p.images[0].src) + '">' : ""}
<meta name="robots" content="${live ? "index,follow" : "noindex,nofollow"}">
<style>body{margin:0 auto;max-width:940px;padding:5vw;color:#192635;font:18px/1.6 ${site.serif ? "Georgia,serif" : "system-ui,sans-serif"};border-top:9px solid ${site.color};overflow-wrap:anywhere}header{display:flex;align-items:center;gap:16px;font-weight:bold;margin-bottom:4rem}header img{max-height:60px;width:auto}img{max-width:100%;max-height:620px;object-fit:cover;border-radius:12px}h1{font-size:clamp(36px,6vw,68px);line-height:1.1;letter-spacing:-.04em}a{color:inherit;text-decoration:underline 3px ${site.color};text-underline-offset:5px}nav{display:flex;gap:18px;flex-wrap:wrap;margin:2rem 0}p{max-width:68ch;white-space:pre-line}</style>
<header>${site.logo ? picture(site.logo, "") : ""}${link("/", site.name)}</header><main>${hero || ""}<h1>${esc(p.h1)}</h1><p>${esc(p.body)}</p>${images.join("")}
<nav>${p.links.map((l) => link(l.url, l.label)).join("")}</nav></main></html>`;
  writeFileSync("dist" + routes[p.path].file, html);
}
writeFileSync(
  "dist/robots.txt",
  live
    ? "User-agent: *\nAllow: /\nSitemap: " + map.origin + "/sitemap.xml"
    : "User-agent: *\nDisallow: /",
);
writeFileSync(
  "dist/sitemap.xml",
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    [...pages.keys()]
      .map((path) => "<url><loc>" + esc(map.origin + path) + "</loc></url>")
      .join("") +
    "</urlset>",
);
const config = { host, routes };
writeFileSync(
  "index.mjs",
  'import {serve} from "./worker.mjs";\nconst config=' +
    JSON.stringify(config) +
    ";\nexport default {fetch:(request,env)=>serve(request,env,config)};",
);
const env = {
  ASSETS: { fetch: (url) => new Response(readFileSync("dist" + url.pathname)) },
};
const report = [];
for (const b of baseline) {
  const r = map.inventory.find((r) => r.path === b.path);
  const response = serve(new Request(map.origin + b.path), env, config);
  const dest = response.headers.get("location");
  const ok =
    r?.strategy === "keep"
      ? response.status === 200
      : r?.strategy === "drop"
        ? response.status === 410
        : response.status === 301 &&
          dest === map.origin + r?.destination &&
          serve(new Request(dest), env, config).status === 200;
  const p = pages.get(b.path);
  report.push({
    path: b.path,
    status: response.status,
    dest,
    ok,
    changed: p ? ["title", "description"].filter((k) => p[k] !== b[k]) : [],
  });
}
writeFileSync("migration/verify-report.json", JSON.stringify(report, null, 2));
if (report.some((r) => !r.ok))
  throw Error("Check migration/verify-report.json");
console.log(
  "Checked",
  report.length,
  "addresses against generated files.",
  live ? "Indexing on." : "Indexing off.",
);
