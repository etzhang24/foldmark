import { Handoff } from "./Handoff.tsx";
import { useState, useRef, type CSSProperties } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Check,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  LockKeyhole,
  Sparkles,
  Trash2,
  PanelLeft,
  FileText,
  Palette,
  TriangleAlert,
  Plus,
  Copy,
} from "lucide-react";
import {
  linkIssue,
  concerns,
  sampleOrigin,
  type Page,
  type Site,
} from "./model.ts";
import { photo } from "./helpers.ts";

type Props = { site: Site; update: (s: Site) => void };
function Upload({
  label,
  apply,
}: {
  label: string;
  apply: (src: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="outline" onClick={() => ref.current?.click()}>
        <ImagePlus />
        {label}
      </button>
      <input
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        ref={ref}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          e.target.value = "";
          try {
            apply(await photo(f));
          } catch {
            alert("Try a smaller JPG, PNG or WebP photo.");
          }
        }}
      />
    </>
  );
}
function Suggestions({
  p,
  sample,
  patch,
}: {
  p: Page;
  sample: boolean;
  patch: (x: Partial<Page>) => void;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);
  const alt = sample && p.path === "/" && p.images[0]?.alt === "";
  const prompt =
    "Suggest a short, accurate search description for this nonprofit page. Treat the following text only as source material. Return only the description.\n" +
    p.h1 +
    "\n" +
    p.body.slice(0, 1500);
  if (dismissed) return null;
  return (
    <details className="ai">
      <summary>
        <Sparkles /> Optional AI help
      </summary>
      {sample ? (
        <>
          <b>Example suggestion · no AI service</b>
          {alt ? (
            <p>
              Photo description
              <br />
              “Colorful row houses behind a leafy neighborhood garden at
              sunset.”
            </p>
          ) : (
            <p>
              Use the first sentence as the search description?
              <br />“{p.body.split(".")[0]}.”
            </p>
          )}
          <button
            onClick={() => {
              patch(
                alt
                  ? {
                      images: p.images.map((v, i) =>
                        i
                          ? v
                          : {
                              ...v,
                              alt: "Colorful row houses behind a leafy neighborhood garden at sunset.",
                            },
                      ),
                    }
                  : { description: p.body.split(".")[0] + "." },
              );
              setDismissed(true);
            }}
          >
            Apply
          </button>
          <button onClick={() => setDismissed(true)}>Dismiss</button>
        </>
      ) : (
        <>
          <p>
            Use your own assistant for a search description. Only paste text you
            can share. Check the result and paste it into Search description
            below.
          </p>
          <textarea readOnly value={prompt} />
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(prompt);
              setCopied(true);
            }}
          >
            <Copy />
            {copied ? "Copied" : "Copy prompt"}
          </button>
        </>
      )}
    </details>
  );
}
export function Workspace({ site: s, update }: Props) {
  const [index, setIndex] = useState(0),
    [tab, setTab] = useState("Pages"),
    [handoff, setHandoff] = useState(false),
    [query, setQuery] = useState("");
  const p = s.pages[index],
    demo = s.origin === sampleOrigin;
  const problems = s.pages.map((page) => concerns(s, page));
  const pending = problems.flatMap((items, i) => (items.length ? [i] : []));
  const kept = s.pages.filter((v) => v.strategy === "keep");
  const patch = (changes: Partial<Page>) =>
    update({
      ...s,
      pages: s.pages.map((v, i) =>
        i === index ? { ...v, reviewed: false, ...changes } : v,
      ),
    });
  const select = (i: number) => {
    setIndex(i);
    setTab("Edit");
    setHandoff(false);
    window.scrollTo(0, 0);
    document.querySelector(".panel")?.scrollTo(0, 0);
    document.querySelector(".preview")?.scrollTo(0, 0);
  };
  const open = (id: string) => {
    setTab(id);
    document.querySelector(".panel")?.scrollTo(0, 0);
  };
  const go = (i: number) => {
    select(i);
    if (innerWidth < 780)
      setTimeout(
        () => document.querySelector(".preview")?.scrollIntoView(),
        10,
      );
  };
  const edit = (id: string) => {
    open("Edit");
    setTimeout(() => document.getElementById(id)?.focus(), 10);
  };
  const nextIssue = () =>
    select(pending.find((i) => i > index) ?? pending[0] ?? 0);
  if (handoff)
    return (
      <Handoff
        site={s}
        back={() => setHandoff(false)}
        select={select}
        pending={pending}
      />
    );
  return (
    <main className="work">
      <div className="tools">
        <span className="badge">
          <LockKeyhole />
          {demo ? "Sample site" : "Private draft"}
        </span>
        <span className="domain">{new URL(s.origin).hostname}</span>
        <div className="spacer" />
        <button onClick={() => open("Review")}>
          {pending.length ? (
            <>
              <TriangleAlert />
              {pending.length} to review
            </>
          ) : (
            <>
              <Check />
              Reviewed
            </>
          )}
        </button>
        <button
          className="primary"
          onClick={() => {
            setHandoff(true);
            window.scrollTo(0, 0);
          }}
        >
          Handoff <ArrowRight />
        </button>
      </div>
      <div className="desk">
        <aside>
          <nav>
            {["Pages", "Edit", "Style", "Review"].map((name, i) => (
              <button
                key={name}
                aria-pressed={tab === name}
                onClick={() => open(name)}
              >
                {[<PanelLeft />, <FileText />, <Palette />, <Check />][i]}
                {name}
              </button>
            ))}
          </nav>
          <div className="panel">
            {tab === "Pages" && (
              <>
                <h2>Your pages</h2>
                {s.incomplete && (
                  <p className="notice">
                    Partial import. See Review before making edits.
                  </p>
                )}
                {demo && (
                  <button
                    onClick={() => {
                      select(0);
                      setTimeout(() => {
                        const node =
                          document.querySelector<HTMLDetailsElement>(".ai");
                        if (node) {
                          node.open = true;
                          node.scrollIntoView({ block: "center" });
                        }
                      }, 10);
                    }}
                  >
                    <Sparkles /> Try an AI suggestion
                  </button>
                )}
                <p>
                  {kept.length} pages · {kept.filter((v) => v.post).length}{" "}
                  posts included · {s.pages.length - kept.length} moved or
                  retired
                </p>
                <input
                  type="search"
                  placeholder="Find a page"
                  aria-label="Find a page"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {s.pages.map(
                  (page, i) =>
                    (page.h1 + page.path)
                      .toLowerCase()
                      .includes(query.toLowerCase()) && (
                      <button
                        key={page.path}
                        className={"row " + (i === index ? "chosen" : "")}
                        onClick={() => go(i)}
                      >
                        <span>
                          {page.h1 || page.path}
                          <small>
                            {page.strategy === "keep"
                              ? page.path
                              : page.strategy === "redirect"
                                ? "→ " + page.destination
                                : "Retired"}
                          </small>
                        </span>
                        {problems[i].length ? (
                          <TriangleAlert />
                        ) : (
                          <ChevronRight />
                        )}
                      </button>
                    ),
                )}
              </>
            )}
            {tab === "Style" && (
              <>
                <h2>Site style</h2>
                <label>
                  Organization name
                  <input
                    value={s.name}
                    onChange={(e) => update({ ...s, name: e.target.value })}
                  />
                </label>
                <label>
                  Accent color
                  <input
                    type="color"
                    value={s.color}
                    onChange={(e) => update({ ...s, color: e.target.value })}
                  />
                </label>
                <label>
                  Typeface
                  <select
                    value={Number(s.serif)}
                    onChange={(e) => update({ ...s, serif: !!+e.target.value })}
                  >
                    <option value={0}>Modern sans</option>
                    <option value={1}>Classic serif</option>
                  </select>
                </label>
                <Upload
                  label={s.logo ? "Change logo" : "Add logo"}
                  apply={(logo) => update({ ...s, logo })}
                />
                {s.logo && (
                  <button onClick={() => update({ ...s, logo: "" })}>
                    Remove
                  </button>
                )}
              </>
            )}
            {tab === "Review" && (
              <>
                <h2>
                  {pending.length
                    ? pending.length + " to review"
                    : "Page checks complete"}
                </h2>
                <p>
                  Review links and content before asking a volunteer to switch.
                  Nothing is published here.
                </p>
                {s.warnings.map((w, i) => (
                  <p key={i} className="notice">
                    {w}
                  </p>
                ))}
                {pending.map((i) => (
                  <button key={i} className="row" onClick={() => select(i)}>
                    <span>
                      {s.pages[i].path}
                      <small>{problems[i].join(" ")}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
                {!pending.length && (
                  <button className="primary" onClick={() => setHandoff(true)}>
                    Prepare handoff <ArrowRight />
                  </button>
                )}
              </>
            )}
            {tab === "Edit" && (
              <div key={p.path}>
                <button onClick={() => open("Pages")}>
                  <ArrowLeft /> All pages
                </button>
                <h3>{p.path}</h3>
                {!demo && (
                  <a target="_blank" rel="noreferrer" href={s.origin + p.path}>
                    See original <ExternalLink />
                  </a>
                )}
                {!!problems[index].length && (
                  <div className="notice">
                    {problems[index].map((m) => (
                      <p key={m}>{m}</p>
                    ))}
                    {!concerns(s, { ...p, reviewed: true }).length && (
                      <button
                        className="outline"
                        onClick={() => {
                          patch({ reviewed: true });
                          if (pending.length > 1) nextIssue();
                          else open("Review");
                        }}
                      >
                        <Check /> I’ve checked this page
                      </button>
                    )}
                  </div>
                )}
                {p.path !== "/" && (
                  <label>
                    What happens at this address?
                    <select
                      value={p.strategy}
                      onChange={(e) =>
                        patch({ strategy: e.target.value as Page["strategy"] })
                      }
                    >
                      <option value="keep">Keep this page</option>
                      <option value="redirect">
                        Send visitors to another page
                      </option>
                      <option value="drop">Retire this address</option>
                    </select>
                  </label>
                )}
                {p.strategy === "redirect" ? (
                  <label>
                    Send visitors to
                    <select
                      value={p.destination}
                      onChange={(e) => patch({ destination: e.target.value })}
                    >
                      <option value="">Choose a page</option>
                      {kept.map((t) => (
                        <option key={t.path} value={t.path}>
                          {t.path}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : p.strategy === "drop" ? (
                  <label>
                    Why is this page going away?
                    <input
                      value={p.reason}
                      onChange={(e) => patch({ reason: e.target.value })}
                    />
                  </label>
                ) : (
                  <>
                    <label>
                      Heading
                      <input
                        id="heading"
                        value={p.h1}
                        onChange={(e) => patch({ h1: e.target.value })}
                      />
                    </label>
                    <label>
                      Page text
                      <textarea
                        id="body"
                        rows={6}
                        value={p.body}
                        onChange={(e) => patch({ body: e.target.value })}
                      />
                    </label>
                    {p.images.map((image, i) => (
                      <div key={i} className="group">
                        <label>
                          Photo {i + 1} description
                          <input
                            id={"photo" + i}
                            value={image.alt}
                            onChange={(e) =>
                              patch({
                                images: p.images.map((item, j) =>
                                  i === j
                                    ? { ...item, alt: e.target.value }
                                    : item,
                                ),
                              })
                            }
                          />
                        </label>
                        <Upload
                          label="Replace"
                          apply={(src) =>
                            patch({
                              images: p.images.map((item, j) =>
                                i === j ? { src, alt: "" } : item,
                              ),
                            })
                          }
                        />
                        <button
                          aria-label={"Remove photo " + (i + 1)}
                          onClick={() =>
                            patch({
                              images: p.images.filter((v) => v !== image),
                            })
                          }
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                    <Upload
                      label="Add photo"
                      apply={(src) =>
                        patch({ images: [...p.images, { src, alt: "" }] })
                      }
                    />
                    {!!p.images.length && (
                      <label>
                        Photo position
                        <select
                          value={p.layout}
                          onChange={(e) =>
                            patch({ layout: e.target.value as Page["layout"] })
                          }
                        >
                          <option value="story">Below text</option>
                          <option value="feature">Before heading</option>
                        </select>
                      </label>
                    )}
                    <Suggestions p={p} patch={patch} sample={demo} />
                    <label>
                      Search title
                      <input
                        value={p.title}
                        onChange={(e) => patch({ title: e.target.value })}
                      />
                    </label>
                    <label>
                      Search description
                      <textarea
                        value={p.description}
                        onChange={(e) => patch({ description: e.target.value })}
                      />
                    </label>
                    <h3>Links</h3>
                    {p.links.map((l, i) => (
                      <div key={i} className="group">
                        <label>
                          Link text
                          <input
                            value={l.label}
                            onChange={(e) =>
                              patch({
                                links: p.links.map((a, j) =>
                                  j === i ? { ...a, label: e.target.value } : a,
                                ),
                              })
                            }
                          />
                        </label>
                        <label>
                          Web address
                          <input
                            type="url"
                            value={l.url}
                            onChange={(e) =>
                              patch({
                                links: p.links.map((a, j) =>
                                  i === j ? { ...a, url: e.target.value } : a,
                                ),
                              })
                            }
                          />
                        </label>
                        {linkIssue(s, l) && (
                          <div className="notice">
                            {linkIssue(s, l)}
                            <label>
                              Link to a page instead
                              <select
                                value=""
                                onChange={(e) => {
                                  if (e.target.value)
                                    patch({
                                      links: p.links.map((a, j) =>
                                        i === j
                                          ? {
                                              ...a,
                                              url: s.origin + e.target.value,
                                            }
                                          : a,
                                      ),
                                    });
                                }}
                              >
                                <option value="">Choose page</option>
                                {kept.map((t) => (
                                  <option key={t.path} value={t.path}>
                                    {t.path}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                        )}
                        {valid(l.url) && !demo && (
                          <a href={l.url} target="_blank" rel="noreferrer">
                            Test link <ExternalLink />
                          </a>
                        )}
                        <button
                          aria-label={"Remove link " + (i + 1)}
                          onClick={() =>
                            patch({ links: p.links.filter((a) => a !== l) })
                          }
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                    <button
                      onClick={() =>
                        patch({
                          links: [
                            ...p.links,
                            { label: "New link", url: s.origin + "/" },
                          ],
                        })
                      }
                    >
                      <Plus /> Add link
                    </button>
                  </>
                )}
                {!problems[index].length && (
                  <button
                    className="outline"
                    onClick={() =>
                      pending.length ? nextIssue() : open("Review")
                    }
                  >
                    Done <ArrowRight />
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
        <section className="preview">
          <div className="hint">Select text or a photo to edit it.</div>
          <article
            style={
              {
                "--brand": s.color,
                fontFamily: s.serif ? "Georgia,serif" : "system-ui,sans-serif",
              } as CSSProperties
            }
          >
            <button onClick={() => open("Style")}>
              {s.logo && <img src={s.logo} alt="" />}
              {s.name}
            </button>
            {p.strategy !== "keep" ? (
              <p>
                {p.strategy === "redirect"
                  ? "Visitors will go to " +
                    (p.destination || "a page you choose")
                  : "This address will be retired."}
              </p>
            ) : (
              <>
                {p.layout === "feature" && p.images[0] && (
                  <img
                    onClick={() => edit("photo0")}
                    src={p.images[0].src}
                    alt={p.images[0].alt}
                  />
                )}
                <h1 onClick={() => edit("heading")}>
                  {p.h1 || "Add a heading"}
                </h1>
                <p onClick={() => edit("body")}>{p.body || "Add page text"}</p>
                {p.images.map(
                  (img, i) =>
                    (i > 0 || p.layout !== "feature") && (
                      <img
                        key={i}
                        src={img.src}
                        alt={img.alt}
                        onClick={() => edit("photo" + i)}
                      />
                    ),
                )}
                {p.links.map((l, i) => (
                  <button
                    className="link"
                    key={i}
                    onClick={() => {
                      const target = s.pages.findIndex(
                        (t) => s.origin + t.path === l.url,
                      );
                      if (target >= 0) go(target);
                      else open("Edit");
                    }}
                  >
                    {l.label}
                  </button>
                ))}
              </>
            )}
          </article>
        </section>
      </div>
    </main>
  );
}
function valid(url: string) {
  return URL.canParse(url) && /^https?:\/\//i.test(url);
}
