import { z } from "zod";

const web = z
  .url({ protocol: /^https?$/ })
  .max(4096)
  .refine(
    (s) => URL.canParse(s) && !new URL(s).username && !new URL(s).password,
  );
const path = z
  .string()
  .max(2048)
  .regex(/^\/(?!\/)[^\s\\#]*$/)
  .refine((p) => {
    if (!URL.canParse(p, "https://site.example")) return false;
    const u = new URL(p, "https://site.example");
    return u.pathname + u.search === p;
  });
const text = z.string().max(250000);
const photo = z
  .string()
  .regex(/^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/)
  .max(3000000);
const page = z.object({
  path,
  status: z.number().int(),
  title: text,
  description: text,
  canonical: text,
  robots: text,
  ogTitle: text,
  ogImage: text,
  h1: text,
  post: z.boolean(),
  body: text,
  images: z.array(z.object({ src: photo, alt: text })).max(100),
  links: z.array(z.object({ label: text, url: web })),
  issues: z.array(text),
  strategy: z.enum(["keep", "redirect", "drop"]),
  destination: z.string(),
  reason: text,
  reviewed: z.boolean(),
  layout: z.enum(["story", "feature"]),
});
export const schema = z
  .object({
    version: z.literal(1),
    incomplete: z.boolean(),
    files: z.array(text),
    origin: web.refine(
      (s) => URL.canParse(s) && new URL(s).origin === s && !new URL(s).port,
    ),
    name: text,
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    serif: z.boolean(),
    logo: photo.or(z.literal("")),
    pages: z.array(page).min(1).max(4001),
    baseline: z
      .array(page.omit({ body: true, images: true, links: true, issues: true }))
      .max(4001),
    robots: text,
    maps: z.array(z.object({ url: web, xml: z.string(), count: z.number() })),
    warnings: z.array(text),
  })
  .refine(
    (s) =>
      s.pages.length === s.baseline.length &&
      s.pages.every((p, i) => p.path === s.baseline[i].path) &&
      new Set(s.pages.map((p) => p.path)).size === s.pages.length &&
      s.pages.some((p) => p.path === "/"),
    "The address list is incomplete.",
  );
export type Site = z.infer<typeof schema>;
export type Page = z.infer<typeof page>;
export const sampleOrigin = "https://harborhouse.example";
export function blank(path: string): Page {
  return {
    path,
    status: 200,
    title: "",
    description: "",
    canonical: "",
    robots: "",
    ogTitle: "",
    ogImage: "",
    h1: "",
    post: false,
    body: "",
    images: [],
    links: [],
    issues: [],
    strategy: "keep",
    destination: "",
    reason: "",
    reviewed: false,
    layout: "story",
  };
}
export function project(origin: string, pages: Page[]): Site {
  return {
    version: 1,
    incomplete: false,
    files: [],
    origin,
    name: new URL(origin).hostname,
    color: "#326bb1",
    serif: false,
    logo: "",
    pages,
    baseline: pages.map(({ body, images, links, issues, ...meta }) => meta),
    robots: "",
    maps: [],
    warnings: [],
  };
}
export function linkIssue(s: Site, l: Page["links"][number]) {
  if (!l.label.trim()) return "Add link text.";
  if (!web.safeParse(l.url).success)
    return "Enter a full address starting with https:// or http://.";
  const u = new URL(l.url);
  if (
    u.origin === s.origin &&
    !s.pages.some(
      (t) => t.path === u.pathname + u.search && t.strategy !== "drop",
    )
  )
    return "This address is missing from your new site. Replace the link or remove it.";
}
export function concerns(s: Site, p: Page) {
  if (p.strategy === "drop")
    return p.path === "/"
      ? ["Keep the homepage."]
      : p.reason.trim()
        ? []
        : ["Explain why this page is going away."];
  if (p.strategy === "redirect")
    return p.path !== "/" &&
      s.pages.some((t) => t.path === p.destination && t.strategy === "keep")
      ? []
      : ["Choose a page to send visitors to."];
  const errors = [];
  if (
    !p.h1.trim() ||
    !p.title.trim() ||
    (!p.body.trim() && !p.images.length && !p.links.length)
  )
    errors.push(
      "Add a heading, search title and content, or choose another destination.",
    );
  if (p.links.some((l) => linkIssue(s, l)))
    errors.push(
      "Check that each link has a label, a full web address and a working destination.",
    );
  if (!p.reviewed)
    errors.push(
      ...p.issues,
      ...(p.images.some((i) => !i.alt.trim())
        ? ["Check photos without descriptions."]
        : []),
      ...(p.links.some((l) =>
        /donat|give|contribut|payment|book|register|sign up/i.test(
          l.label + " " + l.url,
        ),
      )
        ? ["Test giving, booking or sign-up links before launch."]
        : []),
    );
  return errors;
}
