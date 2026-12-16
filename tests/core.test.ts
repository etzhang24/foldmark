import { access } from "../server/access.ts";
import { tokenFor, verify } from "../server/ownership.ts";
import { once } from "node:events";
import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync } from "fflate";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { capture, extract, wordpress } from "../server/capture.ts";
import { reader, address, publicIP } from "../server/network.ts";
import { bundle } from "../server/export.ts";
import { blank, project, schema, concerns } from "../src/model.ts";

test("network only accepts public destinations on standard web ports", () => {
  for (const value of [
    "localhost",
    "127.0.0.1",
    "http://[::1]",
    "https://name@example.org",
    "https://example.org:8000",
    "http://2130706433",
  ])
    assert.throws(() => address(value));
  for (const ip of [
    "192.168.2.2",
    "127.1.2.3",
    "169.254.169.254",
    "100.64.1.1",
    "0.0.0.0",
    "::1",
  ])
    assert.equal(publicIP(ip), false);
  assert.ok(publicIP("1.1.1.1"));
});
test("extracts clean text and preserves external donation query values", () => {
  const { p, all } = extract(
    '<title>Club</title><nav><a href="/news">News</a></nav><main><h1>Hello</h1><p>Neighborhood</p><script>bad()</script><form></form><a href="https://give.example/a?ref=1&amp;v=2">Donate</a></main>',
    new URL("https://club.example"),
  );
  assert.ok(all.has("/news"));
  assert.equal(p.title, "Club");
  assert.equal(p.h1, "Hello");
  assert.doesNotMatch(p.body, /bad/);
  assert.equal(p.links[1].url, "https://give.example/a?ref=1&v=2");
  assert.ok(p.issues.length);
});
test("WXR skips drafts and maps old IDs", () => {
  const s = wordpress(
    "<rss><channel><title>Example</title><link>https://club.example</link>" +
      ["publish", "draft"]
        .map(
          (status) =>
            "<item><title>" +
            status +
            "</title><link>https://club.example/" +
            status +
            "</link><wp:status>" +
            status +
            "</wp:status><wp:post_type>post</wp:post_type><wp:post_id>42</wp:post_id><content:encoded><![CDATA[<p>Story</p>]]></content:encoded></item>",
        )
        .join("") +
      "</channel></rss>",
  );
  assert.equal(s.pages.length, 3);
  assert.equal(s.pages[1].body, "Story");
  assert.equal(s.pages[2].path, "/?p=42");
  assert.equal(s.pages[2].destination, "/publish");
});
const example = () =>
  project("https://test.example", [
    {
      ...blank("/"),
      h1: "Home",
      title: "Welcome",
      body: "<script>alert()</script>",
    },
    { ...blank("/?page_id=3"), strategy: "redirect", destination: "/" },
    { ...blank("/retired"), strategy: "drop", reason: "Expired event" },
  ]);
test("reject ambiguous routes, unsupported protocols and unresolved decisions", () => {
  const s = example();
  assert.ok(schema.safeParse(s).success);
  s.pages[0].links.push({ label: "Click", url: "javascript:alert(1)" });
  assert.ok(!schema.safeParse(s).success);
  assert.throws(() => bundle(s));
  s.pages[0].links[0].url = "https://test.example/retired";
  assert.ok(concerns(s, s.pages[0]).length);
  s.pages[1].destination = "/retired";
  assert.ok(concerns(s, s.pages[1]).length);
  s.pages[2].reason = "";
  assert.ok(concerns(s, s.pages[2]).length);
});
test("export builds offline, escapes markup, checks route parity, indexing, CMS and bad redirects", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "move-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const s = example();
  s.pages[0].title = "New title";
  for (const [key, bytes] of Object.entries(unzipSync(bundle(s)))) {
    const file = join(cwd, key);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["build.mjs", ...args], {
      cwd,
      encoding: "utf8",
    });
  const read = (file: string) => readFileSync(join(cwd, file), "utf8");
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.match(read("dist/_pages/1.html"), /&lt;script&gt;/);
  assert.match(read("dist/robots.txt"), /Disallow/);
  const report = JSON.parse(read("migration/verify-report.json"));
  assert.deepEqual(
    report.map((r: { status: number }) => r.status),
    [200, 301, 410],
  );
  assert.deepEqual(report[0].changed, ["title"]);
  assert.equal(run("--live").status, 0);
  assert.doesNotMatch(read("dist/robots.txt"), /Disallow/);
  const map = JSON.parse(read("migration/routes.json"));
  map.inventory[1].destination = "/bad";
  writeFileSync(join(cwd, "migration/routes.json"), JSON.stringify(map));
  assert.match(run().stderr, /Broken route/);
  writeFileSync(
    join(cwd, ".pages.yml"),
    read(".pages.yml").replace('"h1"', '"no_heading"'),
  );
  assert.match(run().stderr, /Missing editor field/);
});

test("ownership is stable per computer and checked under the exact hostname", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "domain-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const key = tokenFor("www.example.org", dir);
  assert.equal(key, tokenFor("www.example.org", dir));
  assert.notEqual(key, tokenFor("example.org", dir));
  await verify("www.example.org", key, async (name) => {
    assert.equal(name, "_site-move.www.example.org");
    return [[key]];
  });
  await assert.rejects(
    verify("www.example.org", key, async () => [["wrong"]]),
    /does not match/,
  );
});
test("redirected homepage resolves relative links, records documents and refuses partial export", async () => {
  const signal = new AbortController().signal;
  const client = reader(signal);
  client.read = async (u) => ({
    status: 200,
    type: "text/html",
    url: u.pathname === "/" ? new URL("/en/", u) : u,
    data: Buffer.from(
      u.pathname === "/"
        ? '<h1>Test</h1><a href="about">About</a><a href="book.pdf">PDF</a>'
        : u.pathname === "/sitemap.xml"
          ? "<urlset><url><loc>https://test.example/missing</loc></url></urlset>"
          : "<h1>Other</h1><p>content</p>",
    ),
  });
  const site = await capture("test.example", signal, () => {}, 2, client);
  assert.equal(site.pages[0].links[0].url, "https://test.example/en/about");
  assert.equal(site.pages[1].destination, "/");
  assert.deepEqual(site.files, ["/en/book.pdf"]);
  assert.equal(site.incomplete, true);
  assert.throws(() => bundle(site), /Incomplete/);
  const full = await capture("test.example", signal, () => {}, 50, client);
  assert.equal(full.incomplete, false);
  assert.equal(full.pages.length, 4);
});
test("draft validation handles an unfinished link without crashing", () => {
  const s = example();
  s.pages[0].links = [{ url: "https://", label: "test" }];
  assert.equal(schema.safeParse(s).success, false);
  assert.ok(concerns(s, s.pages[0]).length);
});

test("generated Worker serves a private local preview and blocks missing sitemap routes", async (t) => {
  const cwd = mkdtempSync(join(process.cwd(), ".test-export-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const s = example();
  s.maps.push({
    url: s.origin + "/sitemap.xml",
    count: 1,
    xml: "<urlset><url><loc>https://test.example/</loc></url></urlset>",
  });
  for (const [key, bytes] of Object.entries(unzipSync(bundle(s)))) {
    const file = join(cwd, key);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  const build = () =>
    spawnSync(process.execPath, ["build.mjs"], { cwd, encoding: "utf8" });
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  const preview = spawn(process.execPath, ["preview.mjs"], {
    cwd,
    env: { ...process.env, PORT: "4411" },
  });
  t.after(() => preview.kill());
  await once(preview.stdout, "data");
  const root = "http://127.0.0.1:4411";
  const response = await fetch(root + "/?page_id=3&utm=test", {
    redirect: "manual",
  });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("location"), root + "/");
  assert.match(await (await fetch(root)).text(), /<h1>Home<\/h1>/);
  assert.equal((await fetch(root + "/retired")).status, 410);
  assert.equal((await fetch(root + "/content/site.json")).status, 404);
  writeFileSync(
    join(cwd, "baseline/sitemaps/0.xml"),
    "<urlset><url><loc>https://test.example/uncaptured</loc></url></urlset>",
  );
  assert.match(build().stderr, /Unmapped sitemap address/);
});

test("only a configured Codespace enables its exact forwarded origin", () => {
  const local = access(4173, {});
  assert.deepEqual([...local.hosts], ["127.0.0.1:4173"]);
  assert.equal(local.origin, "http://127.0.0.1:4173");
  const hosted = access(4173, {
    CODESPACES: "true",
    CODESPACE_NAME: "private-test",
  });
  assert.equal(hosted.origin, "https://private-test-4173.app.github.dev");
  assert(hosted.hosts.has("private-test-4173.app.github.dev"));
  assert(!hosted.hosts.has("other-4173.app.github.dev"));
});
