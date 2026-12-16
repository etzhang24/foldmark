import { access } from "./access.ts";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { tokenFor, verify } from "./ownership.ts";

import { extname } from "node:path";
import { schema, sampleOrigin } from "../src/model.ts";
import { capture, wordpress } from "./capture.ts";
import { bundle } from "./export.ts";
import { address } from "./network.ts";

const port = Number(process.env.PORT || 4173);
const { hosts, origin } = access(port);

let busy = false;
const mime: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".html": "text/html",
};
createServer(async (req, res) => {
  const url = req.url || "/";
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (!hosts.has(req.headers.host || "")) {
    res.writeHead(403).end();
    return;
  }
  if (req.method === "GET") {
    const path = url === "/" || url === "/?draft" ? "/index.html" : url;
    if (/^\/(assets\/)?[\w.-]+$/.test(path) && mime[extname(path)]) {
      try {
        const file = await readFile("dist" + path);
        res.writeHead(200, { "Content-Type": mime[extname(path)] }).end(file);
        return;
      } catch {}
    }
    res.writeHead(404).end();
    return;
  }
  if (
    req.headers.origin !== origin ||
    req.method !== "POST" ||
    req.headers["content-type"] !== "application/json"
  ) {
    res.writeHead(403).end();
    return;
  }
  const send = (data: unknown) => res.write(JSON.stringify(data) + "\n");
  res.setHeader("Content-Type", "application/x-ndjson");
  try {
    let size = 0;
    const chunks = [];
    for await (const c of req) {
      size += c.length;
      if (size > 55000000)
        throw Error("File over 55 MB. Try a smaller import.");
      chunks.push(c);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString());
    if (url === "/draft" && process.argv[2]?.endsWith(".move.json")) {
      const draft = await readFile(process.argv[2], "utf8");
      send({ site: schema.parse(JSON.parse(draft)) });
    } else if (url === "/capture") {
      if (busy) throw Error("An import is already running.");
      busy = true;
      try {
        const controller = new AbortController();
        res.on("close", () => controller.abort());
        const result = input.xml
          ? wordpress(input.xml)
          : await capture(
              input.url,
              controller.signal,
              (message) => send({ message }),
              [50, 250, 2000].includes(input.limit) ? input.limit : 50,
              undefined,
              (page, origin, styles) => send({ page, origin, styles }),
            );
        const parsed = schema.safeParse(result);
        if (!parsed.success || JSON.stringify(parsed.data).length > 52000000)
          throw Error(
            "The import is too large or has unsupported addresses. Try a smaller import.",
          );
        send({ site: parsed.data });
      } finally {
        busy = false;
      }
    } else if (url === "/challenge" || url === "/export") {
      const domain = address(input.origin).hostname;
      if (url === "/challenge") {
        send({ token: tokenFor(domain) });
      } else {
        const site = schema.parse(input);
        if (site.origin !== sampleOrigin) {
          await verify(domain, tokenFor(domain));
        }
        const data = bundle(site);
        res.writeHead(200, { "Content-Type": "application/zip" }).end(data);
        return;
      }
    } else throw Error("Unknown action.");
  } catch (error) {
    send({
      error:
        error instanceof Error
          ? error.message.slice(0, 320)
          : "Could not complete the request.",
    });
  }
  res.end();
}).listen(port, "127.0.0.1", () => {
  const url = origin;
  console.log("Site Move Kit · " + url);
  if (process.env.OPEN_BROWSER === "1" && process.platform === "darwin")
    execFile("open", [url]);
});
