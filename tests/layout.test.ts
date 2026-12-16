import { test } from "node:test";
import assert from "node:assert/strict";
import { extract } from "../server/capture.ts";
import { render } from "../kit/render.ts";
import { project, concerns } from "../src/model.ts";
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
  assert.equal(output, render(p.template!, p, url.origin, url.href));
  assert.match(output, /New headline &lt;script&gt;/);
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
