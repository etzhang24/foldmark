import { test } from "node:test";
import assert from "node:assert/strict";
import { reader } from "../server/network.ts";
import { capture, extract } from "../server/capture.ts";
import { render } from "../kit/render.ts";
import { project, concerns, schema } from "../src/model.ts";
import { bundle } from "../server/export.ts";
import { unzipSync } from "fflate";
import { tmpdir } from "node:os";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";

const url = new URL("https://community.example/");
const source = `<meta name="generator" content="Wix.com Website Builder"><title>Foundation</title>
<style>@import "https://tracker.example";.hero{background:url(https://tracker.example/a);color:navy}</style>
<main><section class="hero"><wow-image data-image-info='{"imageData":{"uri":"photo.png","focalPoint":{"x":49,"y":55}}}'><img src="https://static.wixstatic.com/media/photo.png/v1/fill/w_100,blur_3/photo.png" alt="City" onerror="alert(1)"></wow-image>
<p>First line\u2028<br>\nSecond line</p></section><section><h1>Our work</h1><p>Visit our <a href="https://other.example/test?a=2&amp;b=3">partners</a>.</p></section></main>
<script>alert(1)</script><svg><path d="M1 2"/><foreignObject><script>bad()</script></foreignObject></svg>`;
test("preserved layout uses real artwork and keeps section order without source scripts", () => {
  const { p, photos } = extract(source, url);
  assert.equal(
    photos[0].url.href,
    "https://static.wixstatic.com/media/photo.png",
  );
  assert.equal(p.copy?.[0].text, "First line");
  assert.equal(p.copy?.[1].text, "Second line");
  p.images.push({ src: "/images/hero.webp", alt: "City" });
  p.template!.tokens.push({ tag: "script", attrs: { onload: "bad()" } });
  const html = render(p.template!, p, url.origin, url.href);
  assert.match(
    html,
    /class="hero".*hero.webp.*First line.*Second line.*Our work.*partners/s,
  );
  assert.match(html, /color:navy/);
  assert.doesNotMatch(
    html,
    /tracker.example|onerror|onload|<script|foreignObject|blur_3/i,
  );
});
test("saved copy and exported project use the same responsive layout after edits", (t) => {
  const { p } = extract(source, url);
  p.copy![2].text = "New headline <script>";
  const s = project(url.origin, [p]);
  assert.throws(() => bundle(s), /outstanding/);
  p.images.push({
    src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFQAAAABJRU5ErkJggg==",
    alt: "City",
  });
  s.styles = [".hero{display:grid}"];
  p.template!.css += "@move-sheet 0;";
  const cwd = mkdtempSync(join(tmpdir(), "move-layout-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [name, bytes] of Object.entries(unzipSync(bundle(s)))) {
    const file = join(cwd, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  const result = spawnSync(process.execPath, ["build.mjs"], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const output = readFileSync(join(cwd, "dist/_pages/1.html"), "utf8");
  assert.equal(
    output,
    render(
      p.template!,
      { ...p, images: [{ src: "/images/photo-1.png", alt: "City" }] },
      url.origin,
      url.href,
      false,
      false,
      s.styles,
    ),
  );
  assert.match(output, /hero\{display:grid/);
  assert.match(output, /New headline &lt;script&gt;/);
  rmSync(join(cwd, "migration/styles.json"));
  const legacy = spawnSync(process.execPath, ["build.mjs"], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(legacy.status, 0, legacy.stderr);
  const path = join(cwd, "content/site.json");
  const saved = JSON.parse(readFileSync(path, "utf8"));
  saved.pages[0].copy.shift();
  writeFileSync(path, JSON.stringify(saved));
  assert.match(
    spawnSync(process.execPath, ["build.mjs"], { cwd, encoding: "utf8" })
      .stderr,
    /Restore the original copy/,
  );
});
test("embedded giving requires a replacement, even if review is acknowledged", () => {
  const { p } = extract(
    source +
      '<div class="custom-css-gift"><h2>Support</h2><input><button aria-label="Donate $50">Pay</button></div>',
    url,
  );
  p.reviewed = true;
  const s = project(url.origin, [p]);
  assert.ok(concerns(s, p).length);
  assert.throws(() => bundle(s));
});
test("CSS escape sequences cannot restore remote resources", () => {
  const { p } = extract(source, url);
  p.template!.css = String.raw`@\69mport "https://tracking.example";div{background:\75 rl(https://tracking.example/photo);mask:image-set("https://tracking.example/other" 1x)}`;
  assert.doesNotMatch(
    render(p.template!, p, url.origin, url.href),
    /tracking\.example/,
  );
});

test("WordPress preserves linked themes, nested assets, posters and formatted telephone links across pages", async () => {
  const signal = new AbortController().signal,
    client = reader(signal);
  const calls: string[] = [];
  client.read = async (u) => {
    calls.push(u.pathname);
    const css = u.pathname.endsWith(".css");
    const img = u.pathname.endsWith(".svg");
    return {
      url: u,
      status: 200,
      type: css ? "text/css" : img ? "image/svg+xml" : "text/html",
      data: Buffer.from(
        u.pathname === "/sitemap.xml"
          ? "<urlset/>"
          : u.pathname === "/css/theme.css"
            ? '@import "colors.css";.hero{background-image:url(../scene.svg)}.unused{background:url(nope.jpg)}.lg\\:block{display:block}'
            : css
              ? ".hero{color:navy}"
              : img
                ? '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="red"/></svg>'
                : '<html lang="es" class="theme"><head><link rel="stylesheet" href="/css/theme.css" media="screen"><style>.hero{color:teal}</style></head><body id="page"><div id="load" class="spinner-loader">Waiting</div><div class="hero"><h1>Visit</h1><a href="/about">More</a><a href="tel:(123) 456-7890">Call</a><p>Community arts</p><video poster="/scene.svg" src="https://media.example/intro.mp4"></video><iframe src="https://www.youtube.com/embed/mock"></iframe></div></body></html>',
      ),
    };
  };
  const site = schema.parse(
    await capture(url.href, signal, () => {}, 3, client),
  );
  assert.equal(site.pages.length, 2);
  assert.equal(calls.filter((c) => c === "/css/theme.css").length, 1);
  assert.equal(calls.filter((c) => c === "/scene.svg").length, 1);
  assert(!calls.includes("/css/nope.jpg"));
  const p = site.pages[1];
  const html = render(
    p.template!,
    p,
    site.origin,
    site.origin + p.path,
    false,
    true,
    site.styles,
  );
  assert.match(html, /lang="es".*class="theme"/);
  assert.match(html, /body id="page"/);
  assert.match(html, /tel:\(123\)456-7890/);
  assert.match(html, /youtube.com\/watch\?v=mock/);
  assert.match(html, /--move-photo-0:url\("data:image\/webp/);
  assert.match(html, /\.lg\\:block/);
  assert(html.indexOf("color:navy") < html.indexOf("color:teal"));
  assert.doesNotMatch(
    html,
    /<iframe|<video|spinner-loader|@move-sheet|@import/,
  );
});

test("Squarespace menus work without scripts and an unconnected form keeps its place and blocks publishing", () => {
  const { p } = extract(
    '<link rel="stylesheet" href="site.css"><body id="collection-123"><header><button class="header-burger-btn"></button><nav class="header-nav-list"><a href="/">Start</a></nav></header><h1>Hello</h1><form action="/collector"><h2>Sign up</h2><input type="hidden" value="secret"><input placeholder="Email"><button>Join us</button></form>',
    url,
  );
  const html = render(p.template!, p, url.origin, url.href);
  assert.match(html, /details class="move-menu move-mobile"/);
  assert.match(html, /Sign up.*Email.*Join us/s);
  assert.doesNotMatch(html, /<form|secret|collector/);
  p.reviewed = true;
  assert.throws(() => bundle(project(url.origin, [p])), /outstanding/);
});
test("unavailable Wix video retains a visible slot and cannot silently pass review", () => {
  const { p } = extract(
    source + '<div class="VideoPlayer" id="movie"></div>',
    url,
  );
  assert(p.links.some((link) => link.url.startsWith("https://media.invalid/")));
  assert.match(render(p.template!, p, url.origin, url.href), /Watch video/);
});

test("decorative backgrounds never displace photos and overflow slots stay replaceable", async () => {
  const signal = new AbortController().signal,
    client = reader(signal);
  const inline = '<div style="background:url(/cover.jpg)"></div>';
  const pictures = Array.from(
    { length: 101 },
    (_, i) => '<img src="/' + i + '.jpg" alt="Picture ' + i + '">',
  ).join("");
  const html =
    '<meta name="generator" content="Wix"><title>Gallery</title><main><h1>Gallery</h1><p>Community</p>' +
    inline +
    pictures +
    "</main>";
  const { photos } = extract(html, url);
  assert.equal(photos[0].url.pathname, "/0.jpg");
  assert.equal(photos.at(-1)?.url.pathname, "/cover.jpg");
  client.read = async (u) => ({
    url: u,
    status: 200,
    type: u.pathname.endsWith(".jpg") ? "image/jpeg" : "text/html",
    data: Buffer.from(u.pathname === "/" ? html : "<urlset/>"),
  });
  const { crawl } = await import("../shared/capture.ts");
  const data = "data:image/webp;base64,V0VCUA==";
  const site = schema.parse(
    await crawl(
      url.href,
      signal,
      () => {},
      2,
      client,
      async () => data,
    ),
  );
  const p = site.pages[0];
  assert.equal(p.images.length, 102);
  assert.equal(p.images[99].src, data);
  assert.notEqual(p.images[100].src, data);
  assert.equal(site.incomplete, false);
  p.reviewed = true;
  assert.throws(() => bundle(site), /outstanding/);
  p.images[100].src = p.images[101].src = data;
  assert.doesNotThrow(() => bundle(site));
});
