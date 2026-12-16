import { chromium } from "playwright";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { unzipSync } from "fflate";
import { readFile } from "node:fs/promises";

const server = spawn(process.execPath, ["server/main.ts"], {
  env: { ...process.env, PORT: "4408" },
});
let browser;
try {
  await once(server.stdout, "data");
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("http://127.0.0.1:4408");
  await p.evaluate(() => document.fonts.ready);
  if (process.env.SCREEN) await p.screenshot({ path: "/tmp/move-screen.png" });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await click("Try a sample site");
  await click("1 to review");
  await p.locator(".row").first().click();
  await p.getByLabel("Heading", { exact: true }).fill("New home");
  await p.getByText("Optional AI help").click();
  await click("Apply");
  await click("I’ve checked this page");
  await click("Handoff");
  let dl = p.waitForEvent("download");
  await click("Download sample site");
  const files = unzipSync(await readFile(await (await dl).path()));
  assert.match(
    new TextDecoder().decode(files["content/site.json"]),
    /New home/,
  );
  dl = p.waitForEvent("download");
  await click("Save draft");
  const file = await dl;
  await p.reload();
  await p.getByText("More options").click();
  await p.locator('input[accept=".json"]').setInputFiles({
    name: "sample.move.json",
    mimeType: "application/json",
    buffer: await readFile(await file.path()),
  });
  await p.getByText("New home", { exact: true }).last().waitFor();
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
  server.kill();
  await browser?.close();
}
