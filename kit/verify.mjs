import { readFileSync, writeFileSync } from "node:fs";
import { load } from "cheerio";
const { origin: original, inventory } = JSON.parse(
  readFileSync("migration/routes.json"),
);
const origin = "https://" + new URL(original).hostname;
const { pages } = JSON.parse(readFileSync("content/site.json"));
const report = [];
async function get(path) {
  await new Promise((r) => setTimeout(r, 520));
  return fetch(origin + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
}
for (const r of inventory) {
  try {
    let res = await get(r.path);
    const status = res.status;
    if (r.strategy === "redirect") {
      if (
        status !== 301 ||
        new URL(res.headers.get("location"), origin).href !==
          origin + r.destination
      )
        throw Error("Wrong redirect");
      res = await get(r.destination);
    }
    if (r.strategy === "drop" ? status !== 410 : res.status !== 200)
      throw Error("Unexpected status " + res.status);
    if (r.strategy !== "drop") {
      const $ = load(await res.text()),
        p = pages.find(
          (p) =>
            p.path ===
            (r.destination && r.strategy === "redirect"
              ? r.destination
              : r.path),
        );
      if (
        $("title").text() !== p.title ||
        ($("meta[name=description]").attr("content") || "") !== p.description ||
        /noindex/i.test($("meta[name=robots]").attr("content") || "")
      )
        throw Error("Check title, description or indexing");
    }
    report.push({ path: r.path, status, ok: true });
  } catch (e) {
    report.push({ path: r.path, ok: false, error: e.message });
  }
}
for (const path of ["/robots.txt", "/sitemap.xml"]) {
  const res = await get(path),
    body = await res.text();
  report.push({
    path,
    ok:
      res.ok &&
      (path.endsWith("txt")
        ? !/Disallow:\s*\//i.test(body)
        : body.includes("<urlset")),
  });
}
writeFileSync("migration/live-report.json", JSON.stringify(report, null, 2));
if (report.some((r) => !r.ok))
  throw Error(
    "Check migration/live-report.json before retiring your old host.",
  );
