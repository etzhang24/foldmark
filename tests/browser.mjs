import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";

const hosted = process.env.PAGES_URL;
const server = hosted
  ? null
  : spawn(process.execPath, ["server/main.ts"], {
      env: { ...process.env, PORT: "4408" },
    });
let browser;
try {
  if (server) await once(server.stdout, "data");
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(hosted ? 15000 : 5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  if (hosted === "build") {
    await p.route("https://app.example/site-move-kit/**", (route) => {
      const name = new URL(route.request().url()).pathname.slice(
        "/site-move-kit/".length,
      );
      return route.fulfill({ path: "pages-dist/" + (name || "index.html") });
    });
  }
  await p.goto(
    hosted === "build"
      ? "https://app.example/site-move-kit/"
      : hosted || "http://127.0.0.1:4408",
  );
  await p.getByText("Open saved draft").waitFor();
  assert.equal(
    await p
      .locator('a[href="https://www.columbiasoftwaresolutions.com/"]')
      .count(),
    2,
  );
  if (hosted) {
    await p.getByText("More options").click();
    await p.getByText("Saved webpage").click();
    const archive = [
      'Content-Type: multipart/related; boundary="demo"',
      "",
      "--demo",
      "Content-Type: text/html",
      "Content-Location: https://sample.example/",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      '<html><head><link rel=3D"stylesheet" href=3D"cid:theme"></head><body><main><h1>Arts Council</h1><p>Music =26 Art</p></main></body></html>',
      "--demo",
      "Content-Type: text/css",
      "Content-Location: cid:theme",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "h1{color:rgb(21, 42, 63)}" + ".test{margin:0}".repeat(40),
      "--demo--",
    ].join("\r\n");
    await p.locator("#archive").setInputFiles({
      name: "page.mhtml",
      mimeType: "multipart/related",
      buffer: Buffer.from(archive),
    });
    await p.getByText(/Single-page preview/).waitFor();
    await p.frameLocator("iframe").getByText("Music & Art").waitFor();
    assert.equal(
      await p
        .frameLocator("iframe")
        .locator("h1")
        .evaluate((el) => getComputedStyle(el).color),
      "rgb(21, 42, 63)",
    );
    await p.reload();
  }
  if (hosted) {
    await p.getByRole("button", { name: "Import full site" }).click();
    await p.getByRole("link", { name: "Open private importer" }).waitFor();
    await p.getByRole("button", { name: "Try a URL directly" }).click();
    const address = p.getByLabel("Website address");
    await p.route("https://blocked.example/**", (route) => route.abort());
    await address.fill("blocked.example");
    await clickPreview();
    await p.getByRole("link", { name: "Open private importer" }).waitFor();
    await p.route("https://allowed.example/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      return route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        contentType: path === "/robots.txt" ? "text/plain" : "text/html",
        body:
          path === "/robots.txt"
            ? "User-agent: *\nAllow: /"
            : path === "/sitemap.xml"
              ? "<urlset/>"
              : "<main><h1>Community Center</h1><p>Come join us</p></main>",
      });
    });
    await address.fill("allowed.example");
    await clickPreview();
    await p
      .frameLocator("iframe")
      .getByText("Community Center")
      .first()
      .waitFor();
    await p.reload();
    await p.locator('input[accept=".xml"]').setInputFiles({
      name: "pages.xml",
      mimeType: "text/xml",
      buffer: Buffer.from(
        "<rss><channel><link>https://community.example/</link><item><link>https://community.example/</link><title>Community garden</title><wp:status>publish</wp:status><wp:post_type>page</wp:post_type><content:encoded>Welcome to our garden</content:encoded></item></channel></rss>",
      ),
    });
    await p
      .frameLocator("iframe")
      .getByText("Community garden")
      .first()
      .waitFor();
    await p.reload();
    async function clickPreview() {
      await p.getByRole("button", { name: "Preview my site" }).click();
    }
    console.log(
      "Browser imports, WordPress XML and blocked-site guidance passed",
    );
  }
  await p.evaluate(() => document.fonts.ready);
  if (process.env.SCREEN) await p.screenshot({ path: "/tmp/move-screen.png" });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("Try a sample site");
  const frame = p.frameLocator("iframe");
  const heading = frame.locator("h1");
  await heading.fill("First revision");
  await heading.press("Enter");
  await click("Undo");
  await frame.getByText("Welcome to Harbor House").waitFor();
  await heading.fill("New home");
  await heading.press("Enter");
  await frame.locator("img").first().click();
  await p.getByLabel("Photo description").fill("Garden");
  await click("Done");
  await click("Browse");
  await frame.getByText("Our programs").click();
  await frame.locator("h1").filter({ hasText: "Our programs" }).waitFor();
  await p.locator(".picker").click();
  await p.locator(".row").first().click();
  await click("Edit");
  await click("Finish");
  await p.locator(".row").first().click();

  await p.getByText("Optional AI help").click();
  await click("Apply");
  await click("I’ve checked this page");
  let dl = p.waitForEvent("download");
  await click("Close");
  await click("Save draft");
  const file = await dl;
  await click("Finish");
  await click("Handoff");
  dl = p.waitForEvent("download");
  await click("Download sample site");
  const files = unzipSync(await readFile(await (await dl).path()));
  assert.match(
    new TextDecoder().decode(files["content/site.json"]),
    /New home/,
  );

  await p.reload();
  await p.getByText("More options").click();
  await p.locator('input[accept=".json"]').setInputFiles({
    name: "sample.move.json",
    mimeType: "application/json",
    buffer: await readFile(await file.path()),
  });
  await frame.getByText("New home", { exact: true }).waitFor();
  await p.reload();
  await p.setViewportSize({ width: 390, height: 844 });
  if (process.env.SCREEN) await p.screenshot({ path: "/tmp/move-phone.png" });
  await click("Try a sample site");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  assert.deepEqual(errors, []);
  console.log("Sample, edit, download, reopen and mobile smoke checks passed");
} finally {
  server?.kill();
  await browser?.close();
}
