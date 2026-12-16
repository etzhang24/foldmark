// Shared by the sandboxed editor and the offline site builder. A saved draft is
// untrusted. Rebuild from inert tokens, never interpolate source HTML.
export type Token = {
  tag: string;
  attrs?: Record<string, string>;
  index?: number;
  closing?: boolean;
};
export type Layout = { css: string; bodyClass: string; tokens: Token[] };
export type Content = {
  title: string;
  description: string;
  copy?: { text: string }[];
  images: { src: string; alt: string }[];
  links: { url: string; label: string }[];
};
const tags = new Set(
  "div span p main section article aside header footer nav ul ol li a button picture wow-image wix-image img figure figcaption h1 h2 h3 h4 h5 h6 br hr strong em b i u small sub sup blockquote address time label table thead tbody tr td th pre code details summary svg path g circle rect ellipse polygon polyline line defs clipPath linearGradient stop mask".split(
    " ",
  ),
);
const attributes =
  /^(?:class|id|role|aria-[\w-]+|data-(?!move-)[\w-]+|style|lang|dir|title|width|height|viewBox|viewbox|d|x|y|x1|y1|x2|y2|rx|ry|r|cx|cy|points|fill|fill-rule|clip-rule|clip-path|stroke|stroke-width|stroke-linecap|stroke-linejoin|transform|opacity|preserveAspectRatio|offset|stop-color|colspan|rowspan)$/;
export function esc(value: unknown) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export function localCss(css: string) {
  return css
    .replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, hex, char) =>
      hex ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex, 16))) : char,
    )
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(?:-webkit-)?image-set\s*\([^;{}]*\)|src\s*\([^;{}]*\)/gi, "none")
    .replace(/\borig_[a-z0-9_-]+/gi, "Arial,sans-serif")
    .replace(/@import[^;]+;|@font-face\s*\{[^}]*\}/gi, "")
    .replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi, (v) =>
      /^url\(#[\w-]+\)$/.test(v) ? v : "none",
    )
    .replace(/<\/style/gi, "");
}
export function render(
  layout: Layout,
  p: Content,
  origin: string,
  canonical: string,
  live = false,
  editing = false,
) {
  const out: string[] = [];
  for (const t of layout.tokens) {
    const { tag, attrs = {}, index = -1 } = t;
    if (tag === "text") {
      const value = p.copy?.[index]?.text ?? "";
      out.push(
        '<span data-move-text="' +
          Number(index) +
          '">' +
          esc(value) +
          "</span>",
      );
      continue;
    }
    if (tag === "space") {
      out.push(" ");
      continue;
    }
    if (!tags.has(tag)) continue;
    if (t.closing) {
      out.push("</" + tag + ">");
      continue;
    }
    out.push("<" + tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (attributes.test(key))
        out.push(
          " " +
            key +
            '="' +
            esc(key === "style" ? localCss(value) : value) +
            '"',
        );
    }
    if (tag === "a" && p.links[index]) {
      const u = new URL(p.links[index].url, origin);
      if (
        !["https:", "http:", "mailto:", "tel:"].includes(u.protocol) ||
        u.username ||
        u.password
      )
        throw Error("Check link " + p.links[index].label);
      if (u.hostname === new URL(origin).hostname && u.protocol === "http:")
        u.protocol = "https:";
      out.push(
        ' href="' +
          esc(u.href) +
          '" rel="noreferrer noopener" data-move-link="' +
          Number(index) +
          '"',
      );
    }
    if (tag === "img" && p.images[index]) {
      const { src, alt } = p.images[index];
      if (
        !(
          src.startsWith("/images/") &&
          !src.includes("..") &&
          !/[?#\\]/.test(src)
        ) &&
        !(editing && /^data:image\/(png|jpeg|webp);base64,/.test(src))
      )
        throw Error("Unsupported image");
      out.push(
        ' src="' +
          esc(src) +
          '" alt="' +
          esc(alt) +
          '" data-move-image="' +
          Number(index) +
          '"',
      );
    }
    out.push(">");
  }
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'";
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    esc(p.title) +
    '</title><meta name="description" content="' +
    esc(p.description) +
    '"><meta name="robots" content="' +
    (live ? "index,follow" : "noindex,nofollow") +
    '"><link rel="canonical" href="' +
    esc(canonical) +
    '"><style>' +
    localCss(layout.css).replaceAll("<", "\\3c ") +
    "body{font-family:Arial,sans-serif;overflow-x:hidden!important} [data-move-text]{overflow-wrap:anywhere}.move-watch{display:flex!important;align-items:center;justify-content:center;min-height:140px;height:100%;background:#22231e;color:white!important;text-decoration:none;font:18px Arial}.wixui-rich-text__text{letter-spacing:-.028em!important}.move-giving{display:flex!important;flex-direction:column;gap:20px;padding:32px;background:white;color:#222}.move-giving a{background:#222;color:white;font:18px Arial;padding:18px;text-align:center}.move-track{display:flex!important;overflow-x:auto!important;scroll-snap-type:x mandatory;transform:none!important}.move-track>*{position:relative!important;inset:auto!important;flex:0 0 100%!important;scroll-snap-align:start;visibility:visible!important;opacity:1!important;transform:none!important}.move-track:before{content:none!important}.move-menu{position:relative;overflow:visible;z-index:2000;color:white;font:18px Arial}.move-menu summary{color:inherit;cursor:pointer;display:block;list-style:none;white-space:nowrap;padding:0 5px;line-height:1.4}.move-menu summary::-webkit-details-marker{display:none}.move-menu summary[aria-label=Menu]{font:30px/1 Arial}.move-destinations{position:absolute;top:100%;right:0;min-width:170px;max-height:65vh;overflow:auto;background:white;color:#18191c;padding:10px;box-shadow:0 6px 32px #0003;text-align:left}.move-destinations a{display:block;padding:9px;font:16px/1.4 Arial;color:inherit;text-decoration:none}.move-destinations a:hover{background:#eee}.move-menu[open]{z-index:99999}nav:has(.move-menu[open]),nav:has(.move-menu[open]) *:has(.move-menu[open]){overflow:visible!important}wow-image img{filter:none!important}wow-image>img:not([style]){width:100%;height:100%;object-fit:contain}section:has(.move-embed),section div:has(.move-embed){height:auto!important;min-height:0!important;grid-template-rows:auto!important;grid-auto-rows:auto!important}section div:has(>.move-embed){display:flex!important;flex-direction:column!important;gap:20px}.move-embed{order:99;height:auto!important;padding:24px;display:block;background:#efeee9}.move-embed a{font:18px Arial;color:#182747;text-decoration:underline}*{animation:none!important;transition:none!important}" +
    '</style></head><body class="' +
    esc(layout.bodyClass) +
    '">' +
    out.join("") +
    "</body></html>"
  );
}
