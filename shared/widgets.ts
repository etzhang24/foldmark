import type { CheerioAPI } from "cheerio";
import type { Page } from "../src/model.ts";

export function staticWidgets($: CheerioAPI, p: Page, base: URL) {
  $(
    "#load.spinner-loader,.elementor-loading,.page-preloader,.edgtf-smooth-transition-loader,.preloader-wrapper",
  ).remove();
  // No copied form can collect or submit information. Leave the title, copy,
  // field names and call to action where staff expect to find them.
  $("form").each((i, node) => {
    const el = $(node);
    if (
      el.is('[class*="search" i],[role=search]') ||
      el.find("input[type=search]").length
    ) {
      el.remove();
      p.issues.push("Site search needs a new search service.");
      return;
    }
    const action = el
      .find("button[type=submit],input[type=submit],button")
      .last();
    const label = action.text().trim() || action.attr("value") || "Open form";
    const box = $("<div>")
      .addClass(el.attr("class") || "")
      .addClass("move-form");
    const heading = el.find("h1,h2,h3,h4").first().text().trim();
    const fields = new Set<string>();
    el.find("label,input[placeholder],textarea[placeholder]").each((_, n) => {
      const field = ($(n).attr("placeholder") || $(n).text())
        .trim()
        .replace(/\s+/g, " ");
      if (field && field.length < 80) fields.add(field);
    });
    if (heading) box.append($("<h3>").text(heading));
    el.find("p")
      .filter((_, n) => !$(n).find("input,select,textarea,button,label").length)
      .each((_, n) => {
        box.append($(n).clone());
      });
    for (const field of fields)
      box.append($("<div class='move-field'>").text(field));
    box.append(
      $("<a>")
        .attr("href", "https://form.invalid/" + i)
        .text(label),
    );
    el.replaceWith(box);
    p.issues.push(
      "Connect the “" +
        label +
        "” form to a working service. The copied fields are a preview.",
    );
  });
  $("iframe,video,audio,.sqs-native-video,.sqs-video-wrapper").each(
    (i, node) => {
      const el = $(node);
      const source =
        el.attr("src") ||
        el.attr("data-src") ||
        el.find("source").first().attr("src");
      let url =
        source && URL.canParse(source, base) ? new URL(source, base) : null;
      if (
        !url ||
        !/^https?:$/.test(url.protocol) ||
        url.username ||
        url.password
      )
        url = null;
      const youtube =
        url?.hostname.match(/(^|\.)youtube(?:-nocookie)?\.com$/i) &&
        url.pathname.match(/^\/embed\/([\w-]+)$/);
      if (youtube)
        url = new URL("https://www.youtube.com/watch?v=" + youtube[1]);
      if (
        url?.hostname === "player.vimeo.com" &&
        /^\/video\/\d+$/.test(url.pathname)
      )
        url = new URL("https://vimeo.com/" + url.pathname.split("/")[2]);
      const video =
        youtube ||
        el.is("video,.sqs-native-video,.sqs-video-wrapper") ||
        url?.hostname === "vimeo.com";
      const bg = el
        .parent()
        .is(
          ".bg-video,.edgtf-video-wrap,.elementor-background-video-container",
        );
      const poster =
        el.attr("poster") ||
        el.find("img").first().attr("src") ||
        (bg ? p.ogImage : "");
      const a = $("<a>")
        .addClass("move-media")
        .attr("href", url?.href || "https://media.invalid/" + i);
      if (poster)
        a.append(
          $("<img>")
            .attr("src", poster)
            .attr("alt", el.attr("title") || "Video cover"),
        );
      a.append(
        $("<span>").text(
          video
            ? "▶ Watch video"
            : el.is("audio")
              ? "Listen to audio"
              : el.attr("title") || "Open embedded content",
        ),
      );
      if (bg) {
        el.parent().addClass("move-backdrop");
        el.parent().parent().addClass("move-video-section");
        if (!el.attr("poster"))
          p.issues.push(
            "The background video uses a still image. Check the cover photo.",
          );
      }
      el.replaceWith(a);
      p.issues.push(
        url
          ? "Media opens through a direct link. Test playback before switching."
          : "Add a destination for embedded media.",
      );
    },
  );
  $(".sqs-search-ui-text-input").each((i, node) => {
    $(node).replaceWith(
      $('<a class="move-search">Search</a>').attr(
        "href",
        "https://search.invalid/" + i,
      ),
    );
    p.issues.push("Connect a search service to the Search link.");
  });
  // Preserve the order and wording of navigation in a native disclosure.
  function menu(nodes: ReturnType<CheerioAPI>, label: string) {
    const details = $(
      '<details class="move-menu"><summary></summary><div class="move-destinations"></div></details>',
    );
    details.find("summary").text(label);
    if (label === "☰") details.find("summary").attr("aria-label", "Menu");
    const seen = new Set<string>();
    nodes.find("a[href]").each((_, n) => {
      const a = $(n),
        href = a.attr("href"),
        name = a.text().replace(/\s+/g, " ").trim();
      if (!href || !name || seen.has(href) || /^javascript:/i.test(href))
        return;
      seen.add(href);
      details
        .find(".move-destinations")
        .append($("<a>").attr("href", href).text(name));
    });
    return details;
  }
  const navs = [
    [".header-burger-btn", ".header-nav-list"],
    [".edgtf-mobile-menu-opener", "nav.edgtf-mobile-nav"],
    [".elementor-menu-toggle", "nav.elementor-nav-menu--dropdown"],
    [".btn-menu", "nav.menu"],
    ["#mobileMenuLink,#mobileNavToggle", "nav.mobileNav"],
    [
      "button.menu-toggle,button.wp-block-navigation__responsive-container-open",
      "header nav",
    ],
  ];
  for (const [toggle, source] of navs) {
    $(toggle).each((_, node) => {
      const el = $(node),
        sibling = el.parent().find(source);
      const nav = sibling.length ? sibling : $(source).first();
      if (!nav.find("a[href]").length) return;
      const details = menu(nav, "☰").addClass("move-mobile");
      if (el.hasClass("elementor-menu-toggle"))
        details.addClass("elementor-menu-toggle");
      el.replaceWith(details);
    });
  }
  $(".header-nav-folder-title,[data-drop-opener]").each((_, node) => {
    const el = $(node),
      container = el.parent();
    if (!container.find("a[href]").length) return;
    const details = menu(container, el.text().trim()).addClass("move-folder");
    container.empty().append(details);
  });
  $("wix-dropdown-menu").each((_, node) => {
    const el = $(node);
    el.removeClass("hidden-during-prewarmup");
    el.find("nav>ul>li").each((_, item) => {
      const li = $(item);
      if (li.text().trim() === "More") {
        li.remove();
        return;
      }
      if (!li.find("ul").length) return;
      const label = li.find("p").first().text().trim();
      if (label) {
        const details = menu(li, label).addClass("move-folder");
        li.empty().append(details);
      }
    });
  });
}
