import { staticWidgets } from "./widgets.ts";
import { collectStyles, inlineArt, layoutNames, type Sheet } from "./styles.ts";
import type { CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";
import { type Layout } from "../kit/render.ts";
import type { Page } from "../src/model.ts";

export function imageSource($: CheerioAPI, node: AnyNode) {
  const img = $(node);
  const candidates = (
    img.attr("data-srcset") ||
    img.attr("srcset") ||
    img.closest("picture").find("source[srcset]").first().attr("srcset") ||
    ""
  )
    .split(",")
    .map((item) => item.trim().split(/\s+/))
    .filter(([u]) => u && !u.startsWith("data:"))
    .sort((a, b) => parseFloat(b[1]) - parseFloat(a[1]));
  const source =
    img.attr("data-lazy-src") ||
    img.attr("data-original") ||
    img.attr("data-src") ||
    img.attr("data-image") ||
    candidates[0]?.[0] ||
    img.attr("src");
  const raw = img.closest("[data-image-info]").attr("data-image-info");
  if (raw) {
    try {
      const { imageData } = JSON.parse(raw);
      if (
        typeof imageData.uri === "string" &&
        /^[\w.~-]+$/.test(imageData.uri)
      ) {
        const focal = imageData.focalPoint;
        if (focal && Number.isFinite(focal.x) && Number.isFinite(focal.y))
          img.css("object-position", focal.x + "% " + focal.y + "%");
        return "https://static.wixstatic.com/media/" + imageData.uri;
      }
    } catch {
      /* Fall back to the image URL for older Wix pages. */
    }
  }
  return source?.replace(
    /^(https:\/\/static\.wixstatic\.com\/media\/[^/?]+)\/v1\/.*$/,
    "$1",
  );
}
export function preserve(
  $: CheerioAPI,
  url: URL,
  p: Page,
  sheets: Sheet[] = [],
) {
  const layout: Layout = {
    bodyClass: $("body").attr("class") || "",
    css: "",
    bodyId: $("body").attr("id"),
    htmlClass: $("html").attr("class"),
    lang: $("html").attr("lang"),
    dir: $("html").attr("dir"),
    tokens: [],
  };
  adaptWidgets($, p);
  restoreNavigation($);
  staticWidgets($, p, url);
  const images: { url: URL; alt: string }[] = [];
  p.links = [];
  p.copy = [];
  const copy = p.copy;
  function walk(node: AnyNode, depth: number) {
    if (depth > 150) return;
    if (node.type === "text") {
      if (!node.data.trim()) {
        if (node.data) layout.tokens.push({ tag: "space" });
        return;
      }
      const index =
        copy.push({ text: node.data.replace(/^[\r\n]+|[\r\n\u2028]+$/g, "") }) -
        1;
      layout.tokens.push({ tag: "text", index });
      return;
    }
    if (node.type !== "tag") return;
    const el = $(node);
    const tag = node.name;
    if (
      /^(script|style|template|iframe|noscript|object|embed|foreignObject|title|canvas|source|video|audio|form|textarea|select|input)$/i.test(
        tag,
      )
    )
      return;
    let index: number | undefined;

    if (tag === "img") {
      const src = imageSource($, node);
      if (src && URL.canParse(src, url)) {
        const u = new URL(src, url);
        if (/^https?:$/.test(u.protocol))
          index = images.push({ url: u, alt: el.attr("alt") || "" }) - 1;
      }
      if (index === undefined) p.issues.push("A photo needs a replacement.");
    }
    if (tag === "a") {
      const href = el.attr("href");
      if (href && URL.canParse(href, url)) {
        const u = new URL(href, url);

        if (u.protocol === "tel:" || u.protocol === "mailto:") {
          const clean = u.href.replace(
            /\s/g,
            u.protocol === "tel:" ? "" : "%20",
          );
          if (clean.split(":").slice(1).join("").length) u.href = clean;
          else {
            u.href = "https://contact.invalid/" + p.links.length;
            p.issues.push("Restore the missing contact address.");
          }
        }
        if (
          /^(https?|tel|mailto):$/.test(u.protocol) &&
          !u.username &&
          !u.password
        ) {
          index = p.links.findIndex((l) => l.url === u.href);
          if (index < 0)
            index =
              p.links.push({
                label:
                  el.text().replace(/\s+/g, " ").trim() ||
                  el.attr("aria-label") ||
                  u.hostname ||
                  u.protocol,
                url: u.href,
              }) - 1;
        }
      }
    }
    const attrs = Object.fromEntries(
      Object.entries(node.attribs).filter(
        ([k, v]) =>
          ![
            "data-image-info",
            "data-mesh-id-override",
            "data-video-info",
          ].includes(k) &&
          !/^on/i.test(k) &&
          !["src", "href", "srcset"].includes(k) &&
          v.length < 50000,
      ),
    );

    layout.tokens.push({ tag, attrs, index });
    for (const child of node.children) walk(child, depth + 1);
    if (!["img", "br", "hr"].includes(tag))
      layout.tokens.push({ tag, closing: true });
  }
  for (const child of $("body").contents().toArray()) walk(child, 0);
  // Allocate every actual image slot before decorative backgrounds, even
  // when a background occurs earlier in document order.
  for (const { attrs } of layout.tokens)
    if (attrs?.style) attrs.style = inlineArt(attrs.style, url, images);
  layout.css = inlineArt(
    collectStyles($, url, sheets),
    url,
    images,
    layoutNames(layout),
  );
  layout.bodyStyle = inlineArt($("body").attr("style") || "", url, images);
  layout.htmlStyle = inlineArt($("html").attr("style") || "", url, images);
  p.template = layout;
  if (
    $("input,form,iframe,video,audio,[data-hook*=donation],[class*=donation i]")
      .length
  )
    p.issues.push(
      "Check interactive content. Connect forms and media to a working service before launch.",
    );
  return images;
}

// A source site's JS is never carried across. Native disclosure controls keep
// nested navigation accessible by touch and keyboard without the Wix runtime.
function restoreNavigation($: CheerioAPI) {
  const nav = $("nav.wixui-horizontal-menu").first();
  if (!nav.length) return;
  function menu(source: ReturnType<CheerioAPI>) {
    const list = $('<div class="move-destinations"></div>'),
      seen = new Set();
    source.find("a[href]").each((_, el) => {
      const a = $(el),
        href = a.attr("href"),
        label = a.text().trim();
      if (!href || !label || seen.has(href)) return;
      seen.add(href);
      list.append($("<a>").attr("href", href).text(label));
    });
    return list;
  }
  const mobile = menu(nav);
  $(".wixui-hamburger-open-button").each((_, el) => {
    const details = $(
      '<details class="move-menu"><summary aria-label="Menu">☰</summary></details>',
    );
    details.append(mobile.clone());
    $(el).replaceWith(details);
  });
  nav.find('[data-part="dropdown-button"]').each((_, el) => {
    const li = $(el).closest("li"),
      label = li.find("[data-part=label]").first().text();
    const list = menu(li);
    if (!label || !list.children().length) return;
    const details = $(
      '<details class="move-menu"><summary></summary></details>',
    );
    details.find("summary").text(label + " ⌄");
    details.append(list);
    li.empty().append(details);
  });
}

// Remove disconnected controls, keeping the records Wix actually returned.
// Giving widgets require an explicit, reviewed processor address.
function adaptWidgets($: CheerioAPI, p: Page) {
  let updates: Record<string, { src?: string }>[] = [];
  try {
    const fields = JSON.parse($("#wix-warmup-data").text()).platform
      ?.ssrPropsUpdates;
    if (fields && typeof fields === "object") updates = Object.values(fields);
  } catch {
    /* Static pages need no metadata. */
  }
  $("[class^=VideoPlayer]").each((_, el) => {
    const id = $(el).attr("id") || "";
    const src = updates
      .map((record) => record?.[id]?.src)
      .find((value) => typeof value === "string" && /^https:\/\//.test(value));
    const section = $(el).closest("section");
    const fallback = section
      .find("a[href]")
      .toArray()
      .map((a) => $(a).attr("href"))
      .find(
        (href) =>
          href &&
          /^https:\/\/(www\.)?(youtube\.com\/watch|youtu\.be\/|vimeo\.com\/)/.test(
            href,
          ),
      );
    if (src || fallback) {
      $(el)
        .empty()
        .append(
          $('<a class="move-watch">▶  Watch video</a>').attr(
            "href",
            src || fallback!,
          ),
        );
    } else {
      $(el)
        .empty()
        .append(
          $('<a class="move-watch">▶ Watch video</a>').attr(
            "href",
            "https://media.invalid/video-" + encodeURIComponent(id),
          ),
        );
      p.issues.push("Add the address for this video.");
    }
  });
  // Wix HTML embeds can be empty until a scroll triggers the runtime.
  $("div.O5G82F:empty").each((i, el) => {
    $(el)
      .removeAttr("id")
      .removeAttr("class")
      .addClass("move-embed")
      .append(
        $("<a>Open embedded content ↗</a>").attr(
          "href",
          "https://embed.invalid/" + i,
        ),
      );
    p.issues.push("Connect a direct link for embedded content.");
  });
  const gift = $('button[aria-label^="Donate " i]').filter(
    (_, el) => $(el).closest('[class*="custom-css-"]').find("input").length > 0,
  );
  gift.each((_, el) => {
    const box = $(el).closest('[class*="custom-css-"]');
    const heading = box.find("h1,h2,h3").first().clone();
    const intro = box.find("p").first().clone();
    box
      .empty()
      .addClass("move-giving")
      .append(
        heading,
        intro,
        $('<a href="https://giving.invalid/">Donate</a>'),
      );
  });
  if (gift.length)
    p.issues.push(
      "Confirm the replacement giving link with your finance team.",
    );
  const paging = $("button[aria-label=First]").filter(
    (_, el) =>
      $(el).parent().parent().find("button[aria-label=Last]").length > 0,
  );
  if (paging.length) {
    p.issues.push(
      "This list used search or pagination. Check for missing entries before switching.",
    );
    paging.each((_, el) => {
      $(el).parent().parent().remove();
    });
    $("button[aria-label=Search]").each((_, el) => {
      $(el).parent().remove();
    });
  }
  $('button[class*="SlideshowButton"]').each((_, el) => {
    const section = $(el).closest("section");
    const items = section.find("[role=list]").first();
    if (items.children().length < 2) return;
    items.addClass("move-track");
    $(el).remove();
  });
}
