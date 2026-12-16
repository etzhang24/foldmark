import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { concerns, type Site } from "../src/model.ts";

function field(name: string, type = "string", fields?: unknown[]) {
  return { name, type, ...(fields ? { list: true, fields } : {}) };
}
const editor = {
  media: { input: "public/images", output: "/images" },
  content: [
    {
      name: "website",
      label: "Website",
      type: "file",
      path: "content/site.json",
      fields: [
        field("name"),
        field("color"),
        field("serif", "boolean"),
        field("logo", "image"),
        field("pages", "object", [
          field("path"),
          field("title"),
          field("description", "text"),
          field("h1"),
          field("body", "text"),
          field("post", "boolean"),
          field("feature", "boolean"),
          field("images", "object", [field("src", "image"), field("alt")]),
          field("links", "object", [field("label"), field("url")]),
        ]),
      ],
    },
  ],
};

export function bundle(s: Site) {
  if (s.incomplete)
    throw Error("Incomplete import. Read all pages before exporting.");
  if (!s.name.trim() || s.pages.some((p) => concerns(s, p).length))
    throw Error("Resolve outstanding page checks first.");
  const files: Record<string, Uint8Array> = {};
  function write(path: string, data: unknown) {
    files[path] = strToU8(
      typeof data === "string" ? data : JSON.stringify(data, null, 2),
    );
  }
  let index = 0;
  function image(src: string) {
    if (!src) return "";
    const path = "/images/photo-" + ++index + "." + src.split(";")[0].slice(11);
    files["public" + path] = Buffer.from(src.split(",")[1], "base64");
    return path;
  }
  const pages = s.pages
    .filter((p) => p.strategy === "keep")
    .map(
      ({
        path,
        title,
        description,
        h1,
        body,
        images,
        links,
        post,
        layout,
      }) => ({
        path,
        title,
        description,
        h1,
        body,
        images: images.map((i) => ({ ...i, src: image(i.src) })),
        links,
        post,
        feature: layout === "feature",
      }),
    );
  write("content/site.json", {
    name: s.name,
    color: s.color,
    serif: s.serif,
    logo: image(s.logo),
    pages,
  });
  write("baseline/pages.json", s.baseline);
  write("baseline/robots.txt", s.robots);
  s.maps.forEach(({ xml }, i) => write("baseline/sitemaps/" + i + ".xml", xml));
  write(
    "baseline/sitemaps.json",
    s.maps.map(({ url, count }) => ({ url, count })),
  );
  write("migration/routes.json", {
    origin: s.origin,
    warnings: s.warnings,
    inventory: s.pages.map(({ path, strategy, destination, reason }) => ({
      path,
      strategy,
      destination,
      reason,
    })),
  });
  write(".pages.yml", editor);
  write(".gitignore", "node_modules/\ndist/\n.wrangler/\n.env*\nindex.mjs\n");

  for (const script of ["worker", "build", "verify", "preview"])
    files[script + ".mjs"] = readFileSync(
      new URL("../kit/" + script + ".mjs", import.meta.url),
    );
  write("package.json", {
    private: true,
    type: "module",
    scripts: {
      build: "node build.mjs",
      preview: "node preview.mjs",
      live: "node build.mjs --live",
      verify: "node verify.mjs",
    },
    dependencies: { cheerio: "1.2.0" },
    overrides: { "css-what": "8.1.0" },
  });
  write("wrangler.json", {
    name:
      "site-move-" +
      new URL(s.origin).hostname.replaceAll(".", "-").slice(0, 40),
    main: "index.mjs",
    compatibility_date: "2026-01-01",
    workers_dev: false,
    preview_urls: false,
    assets: {
      directory: "./dist",
      binding: "ASSETS",
      run_worker_first: true,
      html_handling: "none",
    },
  });
  write(
    "HANDOFF.md",
    `# ${s.name} · ${s.origin}

${s.warnings.join("\n")}

## File review
${s.files.length ? "Move or replace these linked files and test each old address. The kit does not automatically copy attachments.\n" + s.files.map((path) => "- " + path).join("\n") : "No linked file addresses were detected."}

## Before switching
1. Record two organization admins, registrar, old DNS values, hosting plan, renewal dates and recovery contacts in your private records. Keep the old service paid and backed up. Domain fees still apply.
2. In the organization's private GitHub repository, commit the unzipped project. Connect Pages CMS to that repository, invite staff and test an edit. Never publish the project folder as a static site.
3. In Node 24 run npm install and npm run build. Run npm run preview, open http://127.0.0.1:4180 and test navigation. External links lead to real services. Review migration/verify-report.json and compare baseline against the old sitemap. Test donations, forms, mobile layout, images, accessibility and analytics separately. Resolve every warning before launch.
4. In the organization's Cloudflare account, use a zone already managed there. Run npm run live then npx wrangler deploy. Attach ONLY ${new URL(s.origin).hostname} in Workers & Pages → Settings → Domains & Routes → Custom Domain when the owner approves. Avoid changing mail records. If another provider manages DNS, have its administrator plan the zone transfer first. Check current provider limits and billing before deployment.
5. Run npm run verify against the live domain. On failure remove the Worker domain, restore prior DNS and test the old site. After success, submit /sitemap.xml and monitor traffic before cancelling the old host.
6. Connect Workers Builds to the private repo with npm run live and npx wrangler deploy for subsequent edits. Test a staff edit. Transfer admin roles and revoke volunteer access before people leave. Back up the repository regularly.
`,
  );
  write(
    "EDITING.md",
    `# Editing ${s.name}

Open your Pages CMS invitation, choose Website and expand Pages. Edit Heading (h1), Body or Images. Add a link using a full web address. Keep existing paths unchanged. To add a post, add a page with a unique path like /news/spring, a title, heading and body, enable Post and link it from the homepage. Save, wait for the connected build and check your page. Ask an administrator to revert the last commit if needed.`,
  );
  return zipSync(files, { level: 2 });
}
