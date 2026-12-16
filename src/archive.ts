import { load } from "cheerio";
import { extract } from "../shared/capture.ts";
import { address, type Reply } from "../shared/reader.ts";
import { stylesheets } from "../shared/styles.ts";
import { missingImage, project, schema } from "./model.ts";
import { photo } from "./helpers.ts";

// Chromium's Webpage, Single File format. Only read its HTML and local
// resources. No archive URL is ever passed to fetch or inserted as raw DOM.
function parseArchive(raw: string) {
  const data = raw.replaceAll("\r\n", "\n");
  const boundary = data
    .slice(0, 4096)
    .match(/boundary="([^"\n]{1,160})"/i)?.[1];
  if (!boundary)
    throw Error(
      "Choose a Webpage, Single File (.mhtml) saved in Chrome or Edge.",
    );
  const parts = data.split("\n--" + boundary);
  if (parts.length > 3000) throw Error("This archive has too many files.");
  const files = new Map<string, Reply>();
  let page: URL | undefined;
  for (const part of parts.slice(1)) {
    const cut = part.indexOf("\n\n");
    if (cut < 0) continue;
    const headers = part.slice(0, cut).replace(/\n[ \t]+/g, " ");
    const value = (name: string) =>
      headers.match(new RegExp("^" + name + ": *(.+)", "im"))?.[1].trim() || "";
    const location = value("Content-Location");
    const type = value("Content-Type").split(";")[0].toLowerCase();
    if (
      !URL.canParse(location) ||
      !/^(text\/(html|css)|image\/[\w+.-]+|font\/woff2|application\/(octet-stream|font-woff2))$/.test(
        type,
      )
    )
      continue;
    const url = new URL(location);
    if (type === "text/html") {
      if (page || !/^https?:$/.test(url.protocol)) continue;
      page = address(url.href);
    }
    const body = part.slice(cut + 2).trim();
    const binary =
      value("Content-Transfer-Encoding") === "base64"
        ? atob(body)
        : body
            .replace(/=\n/g, "")
            .replace(/=([a-f0-9]{2})/gi, (_, pair) =>
              String.fromCharCode(parseInt(pair, 16)),
            );
    const item = {
      type,
      status: 200,
      data: Uint8Array.from(binary, (c) => c.charCodeAt(0)),
    };
    files.set(url.href, item);
    if (type.startsWith("image/")) {
      if (url.hostname === "static.wixstatic.com")
        files.set(url.href.split("/v1/")[0], item);
      if (url.hostname === "images.squarespace-cdn.com")
        files.set(url.origin + url.pathname, item);
    }
  }
  if (!page) throw Error("No saved public webpage was found in that file.");
  return { files, page };
}

export async function openArchive(
  file: File,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const { files, page } = parseArchive(await file.text());
  const read = async (url: URL) => {
    const item = files.get(url.href) ?? files.get(url.origin + url.pathname);
    if (!item) throw Error("Asset missing from saved page.");
    return { ...item, url };
  };
  const decoder = new TextDecoder();
  const $ = load(decoder.decode((await read(page)).data));
  // Blink turns inline CSS into cid resources and may freeze its animation states.
  $('link[rel~="stylesheet"][href^="cid:"]').each((_, el) => {
    const item = files.get($(el).attr("href")!);
    if (item?.type === "text/css")
      $(el).replaceWith(
        $("<style>").text(decoder.decode(item.data).replace(/<\/style/gi, "")),
      );
  });
  $("img").each((_, el) => {
    const img = $(el),
      src = img.attr("src");
    if (src && URL.canParse(src, page) && files.has(new URL(src, page).href)) {
      img
        .removeAttr(
          "data-src data-original data-lazy-src data-image srcset data-srcset",
        )
        .attr("data-src", src);
      img.closest("[data-image-info]").removeAttr("data-image-info");
    }
  });
  const { p, photos, sheets } = extract($.html(), page);
  const { attach, styles } = stylesheets(read, signal);
  await attach(p, sheets, photos, progress);
  const cached = new Map<string, string>();
  for (const [index, item] of photos.entries()) {
    signal.throwIfAborted();
    progress(
      "Opening photos · " + (p.images.length + 1) + " of " + photos.length,
    );
    let src = cached.get(item.url.href);
    if (!src && index >= 100) src = missingImage;
    if (!src) {
      try {
        const part = await read(item.url);
        if (!part.type.startsWith("image/")) throw Error();
        src = await photo(
          new Blob([new Uint8Array(part.data)], { type: part.type }),
        );
        cached.set(item.url.href, src);
      } catch {
        src = missingImage;
      }
    }
    p.images.push({ src, alt: item.alt });
  }
  const site = project(
    page.origin,
    p.path === "/" ? [p] : [{ ...p, path: "/" }],
  );
  site.incomplete = true;
  site.savedPage = p.path;
  site.styles = styles;
  site.warnings = [
    "Only this page was saved. Use the private importer to move the full site.",
  ];
  if (
    !schema.safeParse(site).success ||
    new Blob([JSON.stringify(site)]).size > 55000000
  )
    throw Error(
      "This saved page is too large or contains unsupported addresses.",
    );
  return site;
}
