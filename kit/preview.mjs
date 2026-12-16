// Run the same generated Worker with a local, read-only asset binding.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import worker from "./index.mjs";
const { origin } = JSON.parse(await readFile("migration/routes.json", "utf8"));
const host = new URL(origin).hostname;
const local = "127.0.0.1:" + (process.env.PORT || 4180);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".xml": "application/xml",
  ".txt": "text/plain",
};
const ASSETS = {
  async fetch(input) {
    const path = decodeURIComponent(new URL(input.url || input).pathname);
    if (
      !/^\/(?:_pages\/\d+\.html|images\/[\p{L}\p{N}_. \/-]+|sitemap\.xml|robots\.txt)$/u.test(
        path,
      )
    )
      return new Response("Not found", { status: 404 });
    if (path.includes("..")) return new Response("Not found", { status: 404 });
    const data = await readFile("dist" + path).catch(() => null);
    if (!data) return new Response("Not found", { status: 404 });
    const type = mime[extname(path)] || "application/octet-stream";
    // Keep internal preview navigation local while leaving external services untouched.
    const body = type.startsWith("text/html")
      ? data.toString().replaceAll('href="https://' + host + "/", 'href="/')
      : data;
    return new Response(body, { headers: { "Content-Type": type } });
  },
};
createServer(async (req, res) => {
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'",
  );
  if (
    req.method !== "GET" ||
    req.headers.host !== local ||
    !req.url.startsWith("/")
  )
    return res.writeHead(403).end();
  try {
    const result = await worker.fetch(
      new Request("https://" + host + req.url),
      { ASSETS },
    );
    const location = result.headers.get("location");
    if (location)
      res.setHeader(
        "Location",
        location.replace("https://" + host + "/", "http://" + local + "/"),
      );
    res
      .writeHead(result.status, {
        "Content-Type": result.headers.get("Content-Type") || "text/plain",
      })
      .end(Buffer.from(await result.arrayBuffer()));
  } catch {
    res.writeHead(500).end("Could not read preview. Run npm run build again.");
  }
}).listen(Number(process.env.PORT || 4180), "127.0.0.1", () =>
  console.log("Private preview: http://" + local),
);
