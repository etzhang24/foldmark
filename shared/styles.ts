import type { CheerioAPI } from "cheerio";
import { localCss } from "../kit/render.ts";
import type { Layout } from "../kit/render.ts";
import type { Page } from "../src/model.ts";
import { address, type createReader } from "./reader.ts";

export type Photo = { url: URL; alt: string };
export type Sheet = { url: URL; font?: string };

// Capture the rules in cascade order. Resolve relative URLs against the file
// that declared them. Keep asset URLs out of CSS in untrusted drafts.
export function collectStyles($: CheerioAPI, base: URL, links: Sheet[]) {
  const allCss = $("style")
    .text()
    .replace(/@font-face\s*\{[^}]+}/gi, "");
  return $('style,link[rel~="stylesheet"][href]')
    .toArray()
    .map((node) => {
      const el = $(node);
      if (el.is("[disabled]") || el.is("[rel~=alternate]")) return "";
      const media = el.attr("media")?.trim();
      let rules = el.text().replace(/@move-sheet[^;]*;/gi, "");
      rules = rules.replace(/@font-face\s*\{([^}]+)}/gi, (_, body: string) => {
        const family = body
          .match(/font-family:\s*["']?([\w .-]+)/i)?.[1]
          ?.trim();
        const src = body.match(
          /url\(\s*["']?([^"'\s)]+\.woff2(?:\?[^"'\s)]*)?)["']?\s*\)/i,
        )?.[1];
        if (!family || !src || !URL.canParse(src, base)) return "";
        const url = new URL(src, base);
        // Avoid entire font catalogs that aren't used by the current page.
        if (url.hostname === "file.squarespace-cdn.com") {
          if (!url.pathname.endsWith("/latin.woff2")) return "";
        } else if (!allCss.includes(family)) return "";
        const style = /font-style:\s*italic/i.test(body) ? "italic" : "normal";
        const weight =
          body.match(
            /font-weight:\s*([1-9]00(?: [1-9]00)?|bold|normal)/,
          )?.[1] || "400";
        const font =
          'font-family:"' +
          family +
          '";font-weight:' +
          weight +
          ";font-style:" +
          style +
          ";font-display:swap;";
        const marker = "@move-sheet " + links.length + ";";
        links.push({ url, font });
        return marker;
      });
      if (el.is("link")) {
        const href = el.attr("href")!;
        if (!URL.canParse(href, base)) return "";
        rules = "@move-sheet " + links.length + ";";
        links.push({ url: new URL(href, base) });
      }
      return media && media !== "all" && !/[{};]/.test(media)
        ? "@media " + media + "{" + rules + "}"
        : rules;
    })
    .join("\n@move-break;\n");
}

function artwork(
  css: string,
  base: URL,
  register: (url: URL, offset: number) => string,
) {
  return css.replace(
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi,
    (match, a, b, c, offset) => {
      const src = (a ?? b ?? c).trim();
      if (/assets\.squarespace\.com\/universal\/images/.test(src)) return match;
      if (!src || src.startsWith("#") || !URL.canParse(src, base)) return match;
      const url = new URL(src, base);
      if (
        !/^https?:$/.test(url.protocol) ||
        !(
          /\.(png|jpe?g|webp|avif|gif|svg)$/i.test(url.pathname) ||
          url.hostname === "images.squarespace-cdn.com"
        )
      )
        return match;
      return register(url, offset);
    },
  );
}
export function layoutNames(layout: Layout) {
  const names = new Set(layout.bodyClass.split(/\s+/).map((n) => "." + n));
  for (const t of layout.tokens) {
    if (t.attrs?.id) names.add("#" + t.attrs.id);
    for (const name of t.attrs?.class?.split(/\s+/) ?? [])
      names.add("." + name);
  }
  if (layout.bodyId) names.add("#" + layout.bodyId);
  return names;
}
function selectorAt(raw: string, offset: number) {
  const open = raw.lastIndexOf("{", offset);
  return raw.slice(
    Math.max(
      open - 1000,
      raw.lastIndexOf(";", open) + 1,
      raw.lastIndexOf("}", open) + 1,
      raw.lastIndexOf("{", open - 1) + 1,
    ),
    open,
  );
}
export function inlineArt(
  css: string,
  base: URL,
  photos: Photo[],
  names?: Set<string>,
) {
  return localCss(
    artwork(css, base, (url, offset) => {
      if (names && !referenced(selectorAt(css, offset), names)) return "none";
      let index = photos.findIndex((item) => item.url.href === url.href);
      if (index < 0) index = photos.push({ url, alt: "Background image" }) - 1;
      return "var(--move-photo-" + index + ")";
    }),
  );
}

type Asset = { key: number; url: URL; selector: string };
function referenced(selector: string, names: Set<string>) {
  // Ignore icons belonging to editing tools or plugin components absent
  // from this page. Never evaluate selectors from an untrusted stylesheet.
  return selector.split(",").some((group) => {
    const classes = group
      .replace(/:not\([^)]*\)/g, "")
      .match(/[.#][a-zA-Z_][\w-]*/g);
    return !classes || classes.every((key) => names.has(key));
  });
}

type Resource = { index: number; assets: Asset[]; partial: boolean };
export function stylesheets(
  read: ReturnType<typeof createReader>["read"],
  signal: AbortSignal,
) {
  const cache = new Map<string, Resource | null>();
  const styles: string[] = [];
  let bytes = 0,
    assetKey = 0;
  async function fetchSheet(url: URL, depth = 0): Promise<Resource | null> {
    if (cache.has(url.href)) return cache.get(url.href) ?? null;
    if (depth > 3 || cache.size >= 104 || bytes >= 12000000) return null;
    cache.set(url.href, null);
    try {
      const r = await read(address(url.href));
      if (
        r.status !== 200 ||
        !/^text\/css\b/i.test(r.type) ||
        bytes + r.data.length > 12000000
      )
        return null;
      bytes += r.data.length;
      // SVG files in icon fonts are glyph collections, not pictures.
      const raw = new TextDecoder()
        .decode(r.data)
        .replace(/@font-face\s*\{[^}]*}/gi, "")
        .replace(/@move-sheet[^;]*;/gi, "");
      const assets: Asset[] = [];
      let partial = false;
      const css = artwork(raw, r.url, (url, offset) => {
        if (assets.length >= 256) {
          partial = true;
          return "none";
        }
        const key = assetKey++;
        const selector = selectorAt(raw, offset);
        assets.push({ key, url, selector });
        return "var(--move-asset-" + key + ")";
      });
      let resolved = "",
        last = 0;
      for (const m of css.matchAll(
        /@import\s+(?:url\(\s*)?["']?([^\s'");]+)["']?\s*\)?\s*([^;{}]*);/gi,
      )) {
        resolved += css.slice(last, m.index);
        last = m.index + m[0].length;
        const child = URL.canParse(m[1], r.url)
          ? await fetchSheet(new URL(m[1], r.url), depth + 1)
          : null;
        if (!child) {
          partial = true;
          continue;
        }
        partial ||= child.partial;
        assets.push(...child.assets);
        const nested = "@move-sheet " + child.index + ";";
        resolved += m[2] ? "@media " + m[2] + "{" + nested + "}" : nested;
      }
      const index = styles.push(localCss(resolved + css.slice(last))) - 1;
      const resource = { index, assets, partial };
      cache.set(url.href, resource);
      return resource;
    } catch {
      signal.throwIfAborted();
      return null;
    }
  }
  const fonts = new Map<string, number | null>();
  async function fontFace({ url, font }: Sheet) {
    const key = url.href + font;
    if (fonts.has(key)) return fonts.get(key);
    if (fonts.size >= 16 || styles.length >= 120) return null;
    fonts.set(key, null);
    try {
      const r = await read(address(url.href));
      if (
        r.status !== 200 ||
        r.data.length > 350000 ||
        String.fromCharCode(...r.data.slice(0, 4)) !== "wOF2"
      )
        return null;
      let binary = "";
      for (let i = 0; i < r.data.length; i += 8192)
        binary += String.fromCharCode(...r.data.subarray(i, i + 8192));
      const index =
        styles.push(
          "@font-face{" +
            font +
            "src:url(data:font/woff2;base64," +
            btoa(binary) +
            ")}",
        ) - 1;
      fonts.set(key, index);
      return index;
    } catch {
      signal.throwIfAborted();
      return null;
    }
  }
  async function attach(
    p: Page,
    links: Sheet[],
    photos: Photo[],
    progress: (msg: string) => void,
  ) {
    if (!p.template || !links.length) return;
    const names = layoutNames(p.template);
    const mappings: string[] = [];
    let skipped = 0,
      unavailableFonts = false;
    for (const [i, link] of links.entries()) {
      if (!cache.has(link.url.href))
        progress("Restoring the design · " + (i + 1) + " of " + links.length);
      if (link.font) {
        const index = await fontFace(link);
        if (index == null) unavailableFonts = true;
        mappings.push(index == null ? "" : "@move-sheet " + index + ";");
        continue;
      }
      const sheet = await fetchSheet(link.url);
      if (!sheet || sheet.partial) skipped++;
      mappings.push(sheet ? "@move-sheet " + sheet.index + ";" : "");
      for (const { key, url, selector } of sheet?.assets ?? []) {
        if (!referenced(selector, names)) continue;
        let n = photos.findIndex((item) => item.url.href === url.href);
        if (n < 0 && photos.length >= 200) {
          skipped++;
          continue;
        }
        if (n < 0) n = photos.push({ url, alt: "Background image" }) - 1;
        (p.template.backgrounds ??= {})[key] = n;
      }
    }
    p.template.css = p.template.css.replace(
      /@move-sheet (\d+);/g,
      (_, i) => mappings[i] ?? "",
    );
    if (unavailableFonts)
      p.issues.push(
        "Some fonts use substitutes. Check line breaks and spacing.",
      );
    if (skipped)
      p.issues.push(
        "Some styling was unavailable. Compare the spacing, colors and images with the original.",
      );
  }
  function truncate(keep: number) {
    styles.length = keep;
    for (const [key, resource] of cache)
      if (resource && resource.index >= keep) cache.delete(key);
    for (const [key, index] of fonts)
      if (index !== null && index >= keep) fonts.delete(key);
  }
  return { styles, attach, truncate };
}
