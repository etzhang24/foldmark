import { z } from "zod";
import { address, createReader, type Reply } from "../shared/reader.ts";
import { photo } from "./helpers.ts";
import { schema, sampleOrigin, type Page, type Site } from "./model.ts";

function tokenFor(domain: string) {
  const key = "site-move-kit:txt:" + domain;
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const token = "site-move=" + crypto.randomUUID();
  localStorage.setItem(key, token);
  return token;
}

async function verify(domain: string) {
  const query = new URL("https://cloudflare-dns.com/dns-query");
  query.searchParams.set("name", "_site-move." + domain);
  query.searchParams.set("type", "TXT");
  const response = await fetch(query, {
    headers: { accept: "application/dns-json" },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("Could not check DNS. Try again later.");
  const result = await response.json();
  const token = tokenFor(domain);
  const records = (result.Answer ?? []).filter(
    (r: { type: number }) => r.type === 16,
  );
  if (!records.length)
    throw Error(
      "Record not found yet. Check the name and try again after DNS updates.",
    );
  if (
    !records.some(
      (r: { data: string }) =>
        r.data === JSON.stringify(token) || r.data === token,
    )
  )
    throw Error(
      "The TXT value does not match. Copy the full value from this browser.",
    );
}

// Never follow redirects or send cookies. Browser requests must pass CORS,
// including the site's crawl rules. Other sites need the private importer.
async function request(url: URL, signal: AbortSignal): Promise<Reply> {
  if (
    url.protocol !== "https:" ||
    /\.(?:local|localhost|internal|lan|home\.arpa)$/i.test(url.hostname)
  )
    throw Error("Enter a public HTTPS website address.");
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    mode: "cors",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  }).catch(() => {
    throw Error(
      "Your browser couldn’t read this site directly. Check the address or use the private importer.",
    );
  });
  const type = response.headers.get("content-type") || "";
  const max = type.startsWith("image/") ? 12000000 : 6000000;
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw Error("File too large");
    }
    chunks.push(value);
  }
  return {
    type,
    status: response.status,
    data: new Uint8Array(await new Blob(chunks).arrayBuffer()),
  };
}

export async function hosted(
  path: string,
  data: unknown,
  progress = (_s: string) => {},
  signal = new AbortController().signal,
  onPage?: (p: Page, origin: string, styles?: string[]) => void,
): Promise<{ site?: Site; token?: string; file?: Blob }> {
  if (path === "capture") {
    const { wordpress, crawl } = await import("../shared/capture.ts");
    const { xml, url, limit } = z
      .object({
        xml: z.string().optional(),
        url: z.string(),
        limit: z.number(),
      })
      .parse(data);
    const origin = xml === undefined ? address(url.trim()).origin : "";
    const client = createReader(signal, (u, s) => {
      if (
        u.origin !== origin &&
        !/^https:\/\/(?:static\.wixstatic\.com|(?:images|file)\.squarespace-cdn\.com|(?:static\d*|assets)\.squarespace\.com|definitions\.sqspcdn\.com|i[0-3]\.wp\.com)$/.test(
          u.origin,
        )
      )
        throw Error("External photo needs review.");
      return request(u, s);
    });
    const raw =
      xml !== undefined
        ? wordpress(xml)
        : await crawl(
            origin,
            signal,
            progress,
            limit,
            client,
            (bytes, type) => photo(new Blob([new Uint8Array(bytes)], { type })),
            onPage,
          );
    const result = schema.safeParse(raw);
    if (!result.success || JSON.stringify(result.data).length > 52000000)
      throw Error(
        "This import is too large or has unsupported addresses. Try a smaller import.",
      );
    return { site: result.data };
  }
  const domain = address(
    z.object({ origin: z.string() }).parse(data).origin,
  ).hostname;
  if (path === "challenge") return { token: tokenFor(domain) };
  if (path !== "export") throw Error("Unknown action.");
  const site = schema.parse(data);
  if (site.origin !== sampleOrigin) await verify(domain);
  const { bundle } = await import("../shared/bundle.ts");
  const templates = import.meta.glob<string>("../kit/*.{mjs,ts}", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const scripts = Object.fromEntries(
    Object.entries(templates).map(([key, value]) => [
      key.split("/").pop()!,
      value,
    ]),
  );
  const zip = bundle(site, scripts);
  return { file: new Blob([new Uint8Array(zip)], { type: "application/zip" }) };
}
