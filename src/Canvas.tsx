import { useRef, useState } from "react";
import { esc, render } from "../kit/render.ts";
import type { Site, Page } from "./model.ts";

type Props = {
  site: Site;
  page: Page;
  editing: boolean;
  onText: (key: string, text: string) => void;
  onImage: (index: number) => void;
  onLink: (index: number) => void;
  scroll: { current: number };
};
function simple(site: Site, p: Page) {
  const link = (label: string, i: number) =>
    '<a href="#" data-move-link="' + i + '">' + esc(label) + "</a>";
  const images = p.images.map(
    (v, i) =>
      '<img data-move-image="' +
      i +
      '" src="' +
      esc(v.src) +
      '" alt="' +
      esc(v.alt) +
      '">',
  );
  const hero = p.layout === "feature" ? images.shift() : "";
  return `<!doctype html><meta charset=utf-8><style>body{color:#192635;font:18px/1.6 ${site.serif ? "Georgia, serif" : "system-ui,sans-serif"};max-width:960px;margin:0 auto;border-top:9px solid ${site.color};padding:4vw 6vw;overflow-wrap:anywhere}header{display:flex;gap:16px;align-items:center;margin-bottom:3rem;font-size:22px;font-weight:bold}header img{width:auto;max-height:64px}img{width:100%;border-radius:12px}h1{font-size:clamp(36px,6vw,68px);letter-spacing:-.045em;line-height:1.06;margin-bottom:20px}p{white-space:pre-line;max-width:68ch}nav{display:flex;flex-wrap:wrap;gap:18px;margin:25px 0}a{color:inherit;text-decoration:underline 3px ${site.color};text-underline-offset:5px}</style><header>${site.logo ? '<img src="' + esc(site.logo) + '">' : ""}${esc(site.name)}</header>${hero || ""}<h1 data-move-text="h1">${esc(p.h1)}</h1><p data-move-text="body">${esc(p.body)}</p>${images.join("")}<nav>${p.links.map((l, i) => link(l.label, i)).join("")}</nav>`;
}

// Keep the document mounted while typing. Only page changes, undo, or a
// committed visual edit should replace the frame and restore its scroll.
export function Canvas(props: Props) {
  const latest = useRef(props);
  latest.current = props;
  const { site, page } = props;
  const [html] = useState(() =>
    page.template
      ? render(
          page.template,
          page,
          site.origin,
          site.origin + page.path,
          false,
          true,
          site.styles,
        )
      : simple(site, page),
  );
  return (
    <iframe
      className="canvas"
      title="Your website"
      sandbox="allow-same-origin"
      srcDoc={html}
      onLoad={(e) => {
        const doc = e.currentTarget.contentDocument;
        if (!doc?.body || doc.URL === "about:blank") return;
        const style = doc.createElement("style");
        style.textContent = latest.current.editing
          ? `
 [data-move-hover],[data-move-image]:hover,a[data-move-link]:hover{outline:2px solid #387be4!important;outline-offset:3px;cursor:pointer!important}
 [data-move-text]:focus{outline:2px solid #3067d3!important;outline-offset:3px;background:#88b8ff40;cursor:text!important}
 [data-move-text][contenteditable]:empty::after{content:"Add text";opacity:.55}
 [data-move-text][contenteditable]:hover{cursor:text!important}
 `
          : "";
        doc.head.append(style);
        const win = doc.defaultView!;
        if (latest.current.editing) {
          const tag = doc.createElement("div");
          tag.style.cssText =
            "display:none;position:fixed;z-index:2147483647;pointer-events:none;background:#1649bd;color:white;font:12px/1.5 system-ui;padding:3px 8px;border-radius:4px";
          doc.body.append(tag);
          let last: Element | null = null;
          function clear() {
            tag.style.display = "none";
            last?.removeAttribute("data-move-hover");
            last = null;
          }
          doc.addEventListener("mousemove", (e) => {
            const node = e.target as HTMLElement;
            const hit =
              node.closest(
                "[data-move-image],a[data-move-link], [contenteditable]",
              ) ??
              (!node.closest("button,summary,details")
                ? node
                    .closest("section")
                    ?.querySelector(".bgImage img[data-move-image]")
                : null);
            if (!hit || hit === doc.activeElement || hit === doc.body) {
              clear();
              return;
            }
            if (hit === last) return;
            clear();
            last = hit;
            const rect = hit.getBoundingClientRect();
            hit.setAttribute("data-move-hover", "");
            tag.textContent =
              hit.tagName === "IMG"
                ? "Replace photo"
                : hit.tagName === "A"
                  ? "Change link"
                  : "Edit text";
            tag.style.left =
              Math.max(4, Math.min(rect.left, win.innerWidth - 112)) + "px";
            tag.style.top = Math.max(4, rect.top - 28) + "px";
            tag.style.display = "block";
          });
          doc.addEventListener("mouseleave", clear);
          doc.addEventListener("mousedown", clear);
          doc.addEventListener("scroll", clear);
        }
        win.scrollTo(0, latest.current.scroll.current);
        win.addEventListener("scroll", () => {
          latest.current.scroll.current = win.scrollY;
        });
        doc.addEventListener("submit", (event) => event.preventDefault());
        doc.addEventListener("auxclick", (event) => event.preventDefault());
        doc.addEventListener("dragstart", (event) => event.preventDefault());
        if (latest.current.editing)
          doc
            .querySelectorAll<HTMLElement>("[data-move-text]")
            .forEach((el) => {
              if (el.closest("a,button,summary")) return;
              el.contentEditable = "plaintext-only";
              el.spellcheck = false;
              el.addEventListener("blur", () => {
                const value = el.innerText;
                if (value !== el.dataset.original)
                  latest.current.onText(el.dataset.moveText!, value);
              });
              el.addEventListener("focus", () => {
                el.dataset.original = el.innerText;
              });
              el.addEventListener("keydown", (e) => {
                if (e.key === "Escape") {
                  el.textContent = el.dataset.original || "";
                  el.blur();
                } else if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  el.blur();
                }
              });
            });
        doc.addEventListener("click", (e) => {
          const target = e.target as HTMLElement;
          const anchor = target.closest("a"),
            image = target.closest("[data-move-image]");
          if (anchor) e.preventDefault();
          if (anchor && !latest.current.editing && page.template) {
            const u = new URL(anchor.href, site.origin);
            if (
              u.origin === site.origin &&
              u.pathname + u.search === page.path &&
              u.hash
            ) {
              const section = doc.getElementById(u.hash.slice(1));
              if (section) {
                anchor.closest("details")?.removeAttribute("open");
                section.scrollIntoView();
                return;
              }
            }
          }
          if (target.closest("summary")) return;
          if (latest.current.editing) {
            if (image) {
              latest.current.onImage(
                Number(image.getAttribute("data-move-image")),
              );
              return;
            }
            // Hero images often sit behind a transparent grid that receives every click.
            if (!anchor && !target.closest("[data-move-text],button")) {
              const photo =
                doc
                  .elementsFromPoint(e.clientX, e.clientY)
                  .find((el) => el.hasAttribute("data-move-image")) ??
                target
                  .closest("section")
                  ?.querySelector(".bgImage img[data-move-image]");
              if (!photo) {
                for (const el of doc.elementsFromPoint(e.clientX, e.clientY)) {
                  const bg = win.getComputedStyle(el).backgroundImage;
                  if (!bg.includes("data:image/")) continue;
                  const i = latest.current.page.images.findIndex((item) =>
                    bg.includes(item.src),
                  );
                  if (i >= 0) {
                    latest.current.onImage(i);
                    return;
                  }
                }
              }
              if (photo) {
                latest.current.onImage(
                  Number(photo.getAttribute("data-move-image")),
                );
                return;
              }
            }
          }
          if (anchor?.hasAttribute("data-move-link"))
            latest.current.onLink(
              Number(anchor.getAttribute("data-move-link")),
            );
        });
      }}
    />
  );
}
