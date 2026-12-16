import { stylesheets, type Sheet } from "./styles.ts";
import { preserve } from "./layout.ts";
import { load } from "cheerio";

import {
  missingImage,
  blank,
  project,
  type Page,
  type Site,
} from "../src/model.ts";
import { address, type createReader } from "./reader.ts";

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
function resolveUrl(raw: string | undefined, base: URL) {
  if (!raw || raw.startsWith("#")) return;
  try {
    return address(new URL(raw, base).href);
  } catch {
    return;
  }
}
function route(u: URL) {
  return u.pathname + u.search;
}
const isFile =
  /\.(?:pdf|zip|png|jpe?g|mp[34]|gif|svg|webp|xlsx?|docx?|css|js|xml|ico|woff2?)$/i;
export function extract(html: string, url: URL) {
  const $ = load(html);
  const meta = (name: string) =>
    $('meta[name="' + name + '"],meta[property="' + name + '"]')
      .first()
      .attr("content") || "";
  const p = blank(route(url));
  p.title = clean($("title").first().text());
  p.description = meta("description");
  p.canonical = $("link[rel=canonical]").attr("href") || "";
  p.robots = meta("robots");
  p.ogImage = meta("og:image");
  p.ogTitle = meta("og:title");
  p.post = meta("og:type") === "article" || $("body.single-post").length > 0;
  p.h1 = clean($("h1").first().text()) || p.title;
  p.title ||= p.h1;
  const brand = {
    name: meta("og:site_name"),
    logo: resolveUrl(
      $("header img, img.custom-logo").first().attr("src") ||
        $("link[rel=icon]").first().attr("href"),
      url,
    ),
    color:
      meta("theme-color") ||
      $("style")
        .text()
        .match(
          /(?:--(?:primary|brand)[^:]*|background-color):\s*(#[\da-f]{6})\b/i,
        )?.[1],
    serif: /font-family:[^;}]*\b(georgia|times new roman|,\s*serif)/i.test(
      $("style").text(),
    ),
  };
  const sheets: Sheet[] = [];
  const styled =
    $('link[rel~="stylesheet"][href]').length > 0 ||
    $("meta[name=generator]").attr("content")?.includes("Wix") ||
    $("style").text().length > 500;
  const original = styled ? preserve($, url, p, sheets) : null;
  $("script,style,template,noscript,[hidden],svg").remove();
  const all = new Set<string>();
  const files = new Set<string>();
  if ($("form,iframe,video,audio,object").length)
    p.issues.push("Forms or embedded media need a replacement link.");
  if (!original && $('[href^="mailto:"],[href^="tel:"]').length)
    p.issues.push("Copy email and phone details into the page text.");
  $("a[href]").each((_, a) => {
    const u = resolveUrl($(a).attr("href"), url);
    if (!u) return;
    u.hash = "";
    if (u.origin === url.origin && isFile.test(u.pathname)) files.add(route(u));
    if (
      u.origin === url.origin &&
      !isFile.test(u.pathname) &&
      (!u.search || /^\?(?:p|page_id)=\d+$/.test(u.search))
    )
      all.add(route(u));
  });
  if (p.path !== "/") $("nav,body>header,body>footer").remove();
  $("a[href]").each((_, a) => {
    const u = resolveUrl($(a).attr("href"), url);
    if (
      original ||
      !u ||
      u.href === url.href ||
      p.links.some((l) => l.url === u.href)
    )
      return;
    p.links.push({
      label: clean($(a).text()) || $(a).attr("aria-label") || u.hostname,
      url: u.href,
    });
  });
  $("nav,body>header,body>footer,form").remove();
  const root = $("main,[role=main]").first().length
    ? $("main,[role=main]").first()
    : $("body");
  const photos: { url: URL; alt: string }[] = [];
  if (!original)
    root.find("img").each((_, a) => {
      const u = resolveUrl($(a).attr("data-src") || $(a).attr("src"), url);
      if (u) photos.push({ url: u, alt: $(a).attr("alt") || "" });
      else p.issues.push("Add the missing photo manually.");
    });
  root.find("h1").first().remove();
  root.find("br").replaceWith("\n");
  root.find("p,div,li,h1,h2,h3,h4,h5,section,blockquote,tr").each((_, a) => {
    $(a).before("\n\n").after("\n\n");
  });
  p.body = root.text().split(/\n+/).map(clean).filter(Boolean).join("\n\n");
  if (!p.body)
    p.issues.push("No readable text found. This page may need a manual copy.");
  return { p, all, photos: original ?? photos, brand, files, sheets };
}
export function wordpress(xml: string) {
  const $ = load(xml, { xml: true });
  const channel = $("channel").first();
  const origin = address(channel.children("link").first().text()).origin;
  const pages = new Map<string, Page>();
  const media = new Set<string>();
  channel.children("item").each((_, item) => {
    const field = (name: string) =>
      $(item).children(name.replace(":", "\\:")).first().text();
    const kind = field("wp:post_type");
    if (!["page", "post"].includes(kind) || field("wp:status") !== "publish")
      return;
    const u = resolveUrl(field("link"), new URL(origin));
    if (!u || u.origin !== origin) return;
    const { p, photos, files } = extract(field("content:encoded"), u);
    files.forEach((file) => media.add(file));
    if (p.h1 && p.h1 !== field("title")) p.body = p.h1 + "\n\n" + p.body;
    p.h1 = p.title = field("title");
    p.post = kind === "post";
    if (photos.length)
      p.issues.push("Add photos from the WordPress media library.");
    pages.set(p.path, p);
    const id = field("wp:post_id");
    if (/^\d+$/.test(id) && !u.search)
      pages.set("/?" + (p.post ? "p" : "page_id") + "=" + id, {
        ...blank("/?" + (p.post ? "p" : "page_id") + "=" + id),
        strategy: "redirect",
        destination: p.path,
      });
  });
  if (!pages.size)
    throw Error("No published pages or posts found in the WordPress XML.");
  const home = pages.get("/") || blank("/");
  pages.delete("/");
  const site = project(origin, [home, ...pages.values()]);
  site.files = [...media];
  site.name = channel.children("title").first().text() || site.name;
  site.warnings.push(
    "WordPress XML includes published text only. Check the homepage, shortcodes, photos and any missing addresses.",
  );
  return site;
}
export async function crawl(
  value: string,
  signal: AbortSignal,
  progress: (msg: string) => void,
  limit: number,
  client: ReturnType<typeof createReader>,
  convert: (data: Uint8Array, type: string) => Promise<string>,
  onPage?: (page: Page, origin: string, styles?: string[]) => void,
) {
  const { read, files, rules } = client;
  const { styles, attach, truncate } = stylesheets(read, signal);
  let sent = 0;
  let draftBytes = 0;
  const encoded = (data: unknown) =>
    new TextEncoder().encode(JSON.stringify(data)).length;
  const media = new Set<string>();
  let incomplete = false;
  const root = await read(new URL("/", address(value.trim())));
  if (root.status !== 200 || !root.type.includes("html"))
    throw Error(
      "Cannot read the homepage. Check the address or try a WordPress export.",
    );
  const origin = root.url.origin;
  const pages = new Map<string, Page>(),
    queue = new Set(["/"]);
  const warnings: string[] = [],
    maps: Site["maps"] = [];
  let budget = 20000000;
  const cached = new Map<string, string>();
  async function photo(u: URL) {
    const existing = cached.get(u.href);
    if (existing) return existing;
    if (budget <= 0) throw Error("Image limit reached");
    const r = await read(u);
    if (
      r.status !== 200 ||
      !/^image\/(?:jpeg|png|webp|gif|avif|svg\+xml)/i.test(r.type)
    )
      throw Error("Unsupported photo");
    const result = await convert(r.data, r.type);
    const size = Math.ceil(result.split(",")[1].length * 0.75);
    if (size > 1800000) throw Error("Photo too large");
    budget -= size;
    cached.set(u.href, result);
    return result;
  }
  const first = extract(new TextDecoder().decode(root.data), root.url);
  const landing = first.p.path;
  first.p.path = "/";
  const brand = first.brand;
  const logo =
    brand.logo && !first.p.template
      ? await photo(brand.logo).catch(() => "")
      : "";
  async function add(item: ReturnType<typeof extract>) {
    const { p, photos, all } = item;
    await attach(p, item.sheets, photos, progress);
    item.files.forEach((file) => media.add(file));
    for (const path of all)
      if (queue.size < 10000) queue.add(path);
      else incomplete = true;
    const extra = photos.length > 100;
    if (extra)
      p.issues.push(
        "The first 100 photos were imported automatically. Replace any missing photos below.",
      );
    for (const [i, img] of photos.entries()) {
      signal.throwIfAborted();
      if (i >= 100 && !cached.has(img.url.href)) {
        p.images.push({ src: missingImage, alt: img.alt });
        continue;
      }
      if (!cached.has(img.url.href))
        progress(
          "Restoring photos · " +
            (p.images.length + 1) +
            " of " +
            photos.length +
            " · " +
            p.path,
        );
      try {
        p.images.push({ src: await photo(img.url), alt: img.alt });
      } catch {
        if (p.template)
          p.images.push({
            src: missingImage,
            alt: img.alt,
          });
        p.issues.push("A photo could not be imported. Check the original.");
      }
    }
    p.issues = [...new Set(p.issues)];
    const bytes = encoded(p) + encoded(styles.slice(sent));
    // Stop at a page boundary with room for baseline, sitemaps and metadata.
    // A partial draft must still be downloadable and reopenable.
    if (pages.size > 0 && draftBytes + bytes > 41000000) {
      truncate(sent);
      budget = 0;
      incomplete = true;
      return;
    }
    draftBytes += bytes;
    pages.set(p.path, p);
    onPage?.(p, origin, styles.slice(sent));
    sent = styles.length;
    budget -= JSON.stringify(p.body).length + JSON.stringify(p.links).length;
  }
  await add(first);
  if (landing !== "/") {
    queue.add(landing);
    pages.set(landing, {
      ...blank(landing),
      strategy: "redirect",
      destination: "/",
    });
  }
  progress("Reading the list of pages…");
  const sitemapUrls = new Set(rules.get(origin)?.getSitemaps() || []);
  if (!sitemapUrls.size) sitemapUrls.add(origin + "/sitemap.xml");
  let xmlSize = 0;
  for (const entry of sitemapUrls) {
    if (maps.length >= 30 || xmlSize > 6000000) {
      incomplete = true;
      warnings.push("Some sitemap files were skipped.");
      break;
    }
    const u = resolveUrl(entry, new URL(origin));
    if (!u || u.origin !== origin) {
      warnings.push("A sitemap on another domain was skipped.");
      continue;
    }
    try {
      const r = await read(u);
      if (r.status !== 200) throw Error();
      const xml = new TextDecoder().decode(r.data),
        $ = load(xml, { xml: true });
      if (!$("urlset,sitemapindex").length) throw Error();
      const locs = $("url > loc,sitemap > loc");
      maps.push({ xml, url: u.href, count: locs.length });
      xmlSize += xml.length;
      if (locs.length >= 10000)
        warnings.push("A sitemap may be capped at 10,000 addresses.");
      locs.each((_, el) => {
        const loc = resolveUrl($(el).text().trim(), u);
        if (!loc || loc.origin !== origin) return;
        if ($(el).parent().is("sitemap")) {
          if (sitemapUrls.size < 100) sitemapUrls.add(loc.href);
          else incomplete = true;
        } else if (queue.size < 10000) queue.add(route(loc));
        else incomplete = true;
      });
    } catch {
      if (rules.get(origin)?.getSitemaps().length || maps.length)
        incomplete = true;
      warnings.push(
        "Could not read " + u.pathname + ". Followed page links instead.",
      );
    }
  }
  for (const path of queue) {
    if (pages.has(path)) continue;
    if (pages.size >= limit || budget <= 0) break;
    signal.throwIfAborted();
    progress(
      "Reading page " +
        (pages.size + 1) +
        " of " +
        Math.min(queue.size, limit) +
        " · " +
        path,
    );
    let status = 0;
    try {
      const r = await read(new URL(path, origin));
      status = r.status;
      if (r.url.origin !== origin || status !== 200 || !r.type.includes("html"))
        throw Error();
      if (route(r.url) !== path) {
        queue.add(route(r.url));
        pages.set(path, {
          ...blank(path),
          status: 301,
          strategy: "redirect",
          destination: route(r.url) === landing ? "/" : route(r.url),
        });
        continue;
      }
      await add(extract(new TextDecoder().decode(r.data), r.url));
    } catch {
      pages.set(path, {
        ...blank(path),
        status,
        issues: [
          "Could not read this page. Restore its content or choose another destination.",
        ],
      });
    }
  }
  signal.throwIfAborted();
  const site = project(origin, [...pages.values()]);
  site.styles = styles;
  site.robots = files.get(origin) || "";
  site.maps = maps;
  site.warnings = warnings;
  site.logo = logo;
  site.serif = brand.serif;
  if (brand.color && /^#[a-f0-9]{6}$/i.test(brand.color))
    site.color = brand.color;
  if (brand.name) site.name = brand.name;
  site.files = [...media];
  if (styles.some((item) => item.startsWith("@font-face{")))
    warnings.push(
      "Fonts were copied for preview. Confirm permission to host them before publishing.",
    );
  if (
    pages.size &&
    Array.from(pages.values()).some(
      (p) => p.status !== 200 && p.strategy === "keep",
    )
  )
    warnings.push(
      "Some pages could not be read. Check each flagged address before switching.",
    );
  site.incomplete = incomplete || queue.size > pages.size;
  if (queue.size > pages.size)
    warnings.push(
      "Partial import. Read " +
        pages.size +
        " of at least " +
        queue.size +
        " addresses. " +
        (budget <= 0
          ? "The draft reached its size limit. Save what came through and ask a volunteer to move the remaining content."
          : "Repeat with a higher limit before switching."),
    );
  return site;
}
