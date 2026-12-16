// Shared by the sandboxed editor and the offline site builder. A saved draft is
// untrusted. Rebuild from inert tokens, never interpolate source HTML.
export type Token = {
  tag: string;
  attrs?: Record<string, string>;
  index?: number;
  closing?: boolean;
};
export type Layout = {
  css: string;
  bodyClass: string;
  bodyId?: string;
  htmlClass?: string;
  lang?: string;
  dir?: string;
  bodyStyle?: string;
  htmlStyle?: string;
  backgrounds?: Record<string, number>;
  tokens: Token[];
};
export type Content = {
  title: string;
  description: string;
  copy?: { text: string }[];
  images: { src: string; alt: string }[];
  links: { url: string; label: string }[];
};
const tags = new Set(
  "div span p main dl dt dd abbr cite mark center bdi q kbd samp var caption bdo s del ins ruby rt rp section article aside header footer nav ul ol li a button picture wix-dropdown-menu wow-image wix-image img figure figcaption h1 h2 h3 h4 h5 h6 br hr strong em b i u small sub sup blockquote address time label table thead tbody tr td th pre code details summary svg path g circle rect ellipse polygon polyline line defs clipPath linearGradient stop mask".split(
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
    .replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (full, hex, char) =>
      hex
        ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex, 16)))
        : /[:.\/\[\]%!#]/.test(char)
          ? full
          : char,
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
function checkImage(src: string, editing: boolean) {
  if (
    !(/^\/images\/[^?#\\]+$/.test(src) && !src.includes("..")) &&
    !(
      editing && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(src)
    )
  )
    throw Error("Unsupported image");
}

function theme(layout: Layout, p: Content, styles: string[], editing: boolean) {
  let size = 0;
  const seen = new Set<number>();
  const fonts = new Set<string>();
  function expand(css: string, depth = 0): string {
    if (depth > 4) throw Error("Too many nested stylesheets");
    size += css.length;
    if (size > 24000000) throw Error("Stylesheets are too large");
    return css.replace(/@move-sheet (\d+);/g, (_, key) => {
      const n = Number(key);
      if (seen.has(n) || !styles[n]) return "";
      seen.add(n);
      const resource = styles[n];
      if (
        /^@font-face\{font-family:"[\w .-]+";font-weight:(?:[1-9]00(?: [1-9]00)?|normal|bold);font-style:(?:normal|italic);font-display:swap;src:url\(data:font\/woff2;base64,d09GMg[\w+/]+=*\)\}$/.test(
          resource,
        )
      ) {
        fonts.add(resource);
        seen.delete(n);
        return "";
      }
      const result = expand(resource, depth + 1);
      seen.delete(n);
      return result;
    });
  }
  const css = localCss(expand(layout.css)).replaceAll("<", "\\3c ");
  const vars: string[] = [];
  const inline =
    layout.tokens.map((t) => t.attrs?.style || "").join(" ") +
    (layout.bodyStyle || "") +
    (layout.htmlStyle || "");
  for (let i = 0; i < p.images.length; i++) {
    if (
      !css.includes("--move-photo-" + i + ")") &&
      !inline.includes("--move-photo-" + i + ")") &&
      !Object.values(layout.backgrounds || {}).includes(i)
    )
      continue;
    const src = p.images[i].src;
    checkImage(src, editing);
    const uri = src.replace(
      /["'<>\s()]/g,
      (c) => "%" + c.charCodeAt(0).toString(16),
    );
    vars.push("--move-photo-" + i + ':url("' + uri + '")');
  }
  for (const [k, i] of Object.entries(layout.backgrounds || {})) {
    if (/^\d+$/.test(k) && Number.isSafeInteger(i))
      vars.push("--move-asset-" + k + ":var(--move-photo-" + i + ")");
  }
  return (
    [...fonts].join("") +
    css.replaceAll("@move-break;", "</style><style>") +
    "</style><style>:root{" +
    vars.join(";") +
    "}"
  );
}
export function render(
  layout: Layout,
  p: Content,
  origin: string,
  canonical: string,
  live = false,
  editing = false,
  styles: string[] = [],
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
      checkImage(src, editing);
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
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src data:; base-uri 'none'; form-action 'none'";
  return (
    '<!doctype html><html lang="' +
    esc(layout.lang || "en") +
    '" dir="' +
    esc(layout.dir || "auto") +
    '" class="' +
    esc(layout.htmlClass || "") +
    '" style="' +
    esc(localCss(layout.htmlStyle || "")) +
    '"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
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
    "body{font-family:Arial,sans-serif}" +
    theme(layout, p, styles, editing) +
    "body{overflow-x:hidden!important}.elementor-invisible,[data-aos],.preFade,.preScale,.preSlide,.wpb_animate_when_almost_visible,.sqs-image-shape-container-element img,.sqs-block-image img{visibility:visible!important;opacity:1!important;transform:none!important} [data-move-text]{overflow-wrap:anywhere}.move-watch{display:flex!important;align-items:center;justify-content:center;min-height:140px;height:100%;background:#22231e;color:white!important;text-decoration:none;font:18px Arial}.wixui-rich-text__text{letter-spacing:-.028em!important}.move-giving{display:flex!important;flex-direction:column;gap:20px;padding:32px;background:white;color:#222}.move-giving a{background:#222;color:white;font:18px Arial;padding:18px;text-align:center}.move-track{display:flex!important;overflow-x:auto!important;scroll-snap-type:x mandatory;transform:none!important}.move-track>*{position:relative!important;inset:auto!important;flex:0 0 100%!important;scroll-snap-align:start;visibility:visible!important;opacity:1!important;transform:none!important}.move-track:before{content:none!important}.move-menu{position:relative;overflow:visible;z-index:2000;color:white;font:18px Arial}.move-menu summary{color:inherit;cursor:pointer;display:block;list-style:none;white-space:nowrap;padding:0 5px;line-height:1.4}.move-menu summary::-webkit-details-marker{display:none}.move-menu summary[aria-label=Menu]{font:30px/1 Arial}.move-destinations{position:absolute;top:100%;right:0;min-width:170px;max-height:65vh;overflow:auto;background:white;color:#18191c;padding:10px;box-shadow:0 6px 32px #0003;text-align:left}.move-destinations a{display:block;padding:9px;font:16px/1.4 Arial;color:inherit;text-decoration:none}.move-destinations a:hover{background:#eee}.move-menu[open]{z-index:99999}nav:has(.move-menu[open]),nav:has(.move-menu[open]) *:has(.move-menu[open]){overflow:visible!important}wow-image img{filter:none!important}wow-image>img:not([style]){width:100%;height:100%;object-fit:contain}section:has(.move-embed),section div:has(.move-embed){height:auto!important;min-height:0!important;grid-template-rows:auto!important;grid-auto-rows:auto!important}section div:has(>.move-embed){display:flex!important;flex-direction:column!important;gap:20px}.move-embed{order:99;height:auto!important;padding:24px;display:block;background:#efeee9}.move-embed a{font:18px Arial;color:#182747;text-decoration:underline}*{animation:none!important;transition:none!important}" +
    adapters +
    '</style></head><body id="' +
    esc(layout.bodyId || "") +
    '" style="' +
    esc(localCss(layout.bodyStyle || "")) +
    '" class="' +
    esc(layout.bodyClass) +
    '">' +
    out.join("") +
    "</body></html>"
  );
}

const adapters = `
.elementor-widget-slides,.elementor-widget-slides .elementor-swiper,.elementor-slides-wrapper,.elementor-slides-wrapper .swiper-wrapper{width:100%!important;min-width:0!important;max-width:100vw!important}
.elementor-slides-wrapper .swiper-slide{position:relative!important;opacity:1!important;min-width:100%!important}
.elementor-slides-wrapper .swiper-slide-bg{position:absolute!important;inset:0!important;width:100%!important;height:100%!important}
.elementor-button-text{overflow-wrap:normal!important;white-space:nowrap}
@media(min-width:1025px){header .move-mobile:not(.elementor-menu-toggle){display:none!important}}
@media(max-width:1024px){
.edgtf-page-header:has(.edgtf-main-menu){display:none!important}
.edgtf-mobile-header{display:block!important}
.edgtf-mobile-header .move-mobile{position:absolute;left:16px;top:16px;color:#182747}
.edgtf-section-inner,.edgtf-grid{max-width:100%!important}
.move-video-section:has(.edgtf-video-wrap) .edgtf-section-inner{padding-inline:6vw;box-sizing:border-box}
}
@media(max-width:979px){body:has(wix-dropdown-menu) #site-root{zoom:calc(100vw / 980px)}}
.sqs-block-button-element,.sqs-block-button-element [data-move-text]{white-space:nowrap;overflow-wrap:normal}
.move-form:not(:has(a[href*=".invalid/"])) .move-field{display:none}
.move-form{display:grid!important;gap:12px;padding:1rem;max-width:100%;box-sizing:border-box}
.move-field,.move-search{display:block;border:1px solid currentColor;padding:.7em 1em;font:inherit;opacity:.8}
.move-form>a,.move-media>span{display:inline-block;background:#192637;color:white!important;padding:.7em 1.2em;border-radius:.35em;text-align:center;font:600 15px/1.4 system-ui,sans-serif}
.move-media{display:grid!important;position:relative;place-items:center;min-height:130px;background:#263037;color:white;aspect-ratio:16/9;overflow:hidden}
.move-media>img,.move-backdrop,.move-backdrop>.move-media{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;display:grid!important;object-fit:cover!important;max-width:none!important}
.move-media>span{position:relative;z-index:1}
.move-video-section{position:relative;isolation:isolate}
.move-backdrop{z-index:-1!important;background:#243334;overflow:hidden}
.move-backdrop .move-media>span{align-self:end;justify-self:end;margin:1rem}
.move-video-section>.container,.move-video-section>.edgtf-section-inner{position:relative;z-index:1}
.move-video-section:has(.bg-video) .move-media img{filter:brightness(.6)}
.move-folder,.move-folder>summary{font:inherit;letter-spacing:inherit;color:inherit}
.move-folder>summary{padding:0}
.move-mobile{cursor:pointer;color:inherit;line-height:1}
.move-mobile>summary{color:inherit}
.move-mobile[open]>.move-destinations{position:fixed!important;top:70px!important;left:12px!important;right:12px!important;max-height:75vh!important;overflow:auto!important;z-index:999999!important}
.move-menu .move-destinations a{display:block!important;color:#18191c!important;font:16px/1.4 Arial!important;text-align:left!important;letter-spacing:normal!important}
header:has(.move-menu[open]),header *:has(.move-menu[open]){overflow:visible!important;z-index:99999}
wix-dropdown-menu{display:block;visibility:visible!important}
wix-dropdown-menu nav>ul{display:flex!important;align-items:center;justify-content:center;gap:clamp(6px,1vw,20px)}
wix-dropdown-menu nav>ul>li{display:block!important;overflow:visible!important;width:auto!important;white-space:nowrap}
wix-dropdown-menu nav>ul>li>.move-folder{font:14px Arial;color:#333}
.edgtf-main-menu li:is(:hover,:focus-within)>.second,.elementor-nav-menu li:is(:hover,:focus-within)>.sub-menu,nav .menu-item-has-children:is(:hover,:focus-within)>.sub-menu{display:block!important;visibility:visible!important;opacity:1!important;height:auto!important;pointer-events:auto!important}
.swiper-wrapper{display:flex;overflow:auto;scroll-snap-type:x mandatory}
.swiper-slide{flex:0 0 100%;scroll-snap-align:start}
.swiper-slide-bg{background-position:center;background-size:cover}
@media(max-width:767px){.move-mobile.elementor-menu-toggle{display:block!important}}
`;
