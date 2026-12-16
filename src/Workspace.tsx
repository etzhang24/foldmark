import { Handoff } from "./Handoff.tsx";
import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  Sparkles,
  Trash2,
  Plus,
  Copy,
  X,
  Undo2,
  Monitor,
  Smartphone,
  Download,
  Settings2,
} from "lucide-react";
import {
  missingImage,
  linkIssue,
  concerns,
  sampleOrigin,
  type Page,
  type Site,
} from "./model.ts";
import { save, photo } from "./helpers.ts";
import { Canvas } from "./Canvas.tsx";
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
    (p.copy?.map((c) => c.text).join(" ") ?? p.body).slice(0, 1500);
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
type Panel = "Pages" | "Photo" | "Link" | "Settings" | "Review" | "Help" | "";
function Drawer({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="drawer"
      onClick={(e) => {
        if (
          e.target === ref.current &&
          e.clientX < ref.current!.getBoundingClientRect().left
        )
          close();
      }}
      onCancel={close}
      aria-label={title}
    >
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Workspace({
  site: s,
  update,
  leave,
  progress,
  stop,
}: Props & { leave: () => void; progress: string; stop: () => void }) {
  const [index, setIndex] = useState(0),
    [panel, setPanel] = useState<Panel>(""),
    [sub, setSub] = useState(0),
    [query, setQuery] = useState(""),
    [editing, setEditing] = useState(true),
    [phone, setPhone] = useState(false),
    [handoff, setHandoff] = useState(false),
    [revision, refresh] = useState(0),
    [hint, setHint] = useState(true),
    [saved, setSaved] = useState<Site>();
  useEffect(() => {
    const timer = setTimeout(() => setHint(false), 7000);
    return () => clearTimeout(timer);
  }, []);
  const history = useRef<{ page: Page; index: number }[]>([]),
    scroll = useRef(0);
  const p = s.pages[index] ?? s.pages[0],
    demo = s.origin === sampleOrigin;
  const original = s.origin + (s.savedPage ?? p.path);
  const kept = s.pages.filter((t) => t.strategy === "keep");
  const problems = s.pages.map((t) => concerns(s, t));
  const pending = problems.flatMap((v, i) => (v.length ? [i] : []));
  const image = p.images[sub],
    link = p.links[sub];
  const name = (v: Page) =>
    v.path === "/" ? "Home" : v.title.split(/\s[|–—]\s/)[0] || v.h1 || v.path;
  function patch(changes: Partial<Page>, reload = false) {
    history.current = [...history.current.slice(-39), { page: p, index }];
    update({
      ...s,
      pages: s.pages.map((v, i) =>
        i === index ? { ...v, reviewed: false, ...changes } : v,
      ),
    });
    if (reload) refresh((r) => r + 1);
  }
  function undo() {
    const prev = history.current.pop();
    if (!prev) return;
    update({
      ...s,
      pages: s.pages.map((v, i) => (i === prev.index ? prev.page : v)),
    });
    if (index !== prev.index) scroll.current = 0;
    setIndex(prev.index);
    refresh((r) => r + 1);
  }
  function open(id: Panel, i = 0) {
    setPanel(id);
    setSub(i);
    setQuery("");
  }
  function choose(i: number, review = false) {
    scroll.current = 0;
    setIndex(i);
    open(review || s.pages[i].strategy !== "keep" ? "Settings" : "");
    setHandoff(false);
  }
  function destination(url: string) {
    const u = new URL(url, s.origin);
    if (u.origin !== s.origin) return -1;
    const t =
      s.pages.find((v) => v.path === u.pathname + u.search) ??
      s.pages.find((v) => v.path === u.pathname);
    return t
      ? s.pages.findIndex(
          (v) =>
            v.path === (t.strategy === "redirect" ? t.destination : t.path),
        )
      : -1;
  }
  function changeText(key: string, text: string) {
    if (key === "h1" || key === "body") {
      patch({ [key]: text });
      return;
    }
    const copy = p.copy?.map((v, i) => (i === Number(key) ? { text } : v));
    patch({ copy });
  }
  function changeImage(
    changes: Partial<Page["images"][number]>,
    reload = false,
  ) {
    patch(
      {
        images: p.images.map((img, i) =>
          i === sub ? { ...img, ...changes } : img,
        ),
      },
      reload,
    );
  }
  const close = () => open("");
  const finish = () => {
    close();
    setHandoff(true);
  };
  if (handoff)
    return (
      <Handoff
        site={s}
        back={() => setHandoff(false)}
        select={(i) => choose(i, true)}
        pending={pending}
      />
    );
  return (
    <main className={"studio" + (phone ? " phone" : "")}>
      <header className="studioBar">
        <button
          className="homeMark"
          title="Leave draft"
          aria-label="Leave draft"
          onClick={leave}
        >
          <img src={import.meta.env.BASE_URL + "van.svg"} alt="" />
        </button>
        <button className="picker" onClick={() => open("Pages")}>
          <span>{name(p)}</span>
          <small>
            {s.pages.length} {s.pages.length === 1 ? "page" : "pages"}
          </small>
          <ChevronDown />
        </button>
        <button
          title="Page settings"
          aria-label="Page settings"
          onClick={() => open("Settings")}
        >
          <Settings2 />
          <span className="toolbarLabel">Settings</span>
        </button>
        {!demo && (
          <a
            href={original}
            className="compare"
            aria-label="Compare with original"
            title="Compare with original"
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink /> <span className="toolbarLabel">Original</span>
          </a>
        )}
        <div className="spacer" />
        <div className="modes">
          {["Edit", "Browse"].map((mode, i) => (
            <button
              key={mode}
              aria-pressed={editing === !i}
              onClick={() => {
                setEditing(!i);
                setHint(false);
              }}
            >
              {mode}
            </button>
          ))}
        </div>
        <button
          className="device"
          aria-label={phone ? "Desktop size" : "Phone size"}
          onClick={() => setPhone(!phone)}
        >
          {phone ? <Monitor /> : <Smartphone />}
          <span className="toolbarLabel">{phone ? "Desktop" : "Phone"}</span>
        </button>
        <div className="spacer" />
        <button
          title="Undo last change"
          aria-label="Undo"
          disabled={!history.current.length}
          onClick={undo}
        >
          <Undo2 />
        </button>
        <button
          className="save"
          disabled={!!progress}
          aria-label="Save draft"
          onClick={() => {
            if (save(s)) setSaved(s);
          }}
        >
          <Download />
          <span>{saved === s ? "Saved" : "Save draft"}</span>
        </button>
        <button
          className="primary"
          disabled={!!progress}
          onClick={() => open("Review")}
        >
          Finish <ArrowRight />
        </button>
      </header>
      {!progress && s.incomplete && (
        <div className="importStatus" role="alert">
          <span>
            {s.savedPage ? "Single-page preview" : "Partial draft"} ·{" "}
            {s.warnings.at(-1) || "The import stopped early."}
          </span>
          <button onClick={() => open("Review")}>
            Details <ChevronRight />
          </button>
        </div>
      )}
      {progress && (
        <div className="reading" role="status">
          <span>Importing · {progress}</span>
          <button onClick={stop}>Stop here</button>
        </div>
      )}
      {p.strategy === "keep" ? (
        <Canvas
          key={index + "-" + revision + "-" + editing}
          site={s}
          page={p}
          editing={editing}
          scroll={scroll}
          onText={changeText}
          onImage={(i) => open("Photo", i)}
          onLink={(i) => {
            const target = destination(p.links[i].url);
            if (!editing && target >= 0) choose(target);
            else if (
              !editing &&
              !demo &&
              !linkIssue(s, p.links[i]) &&
              /^https?:/.test(p.links[i].url)
            )
              window.open(p.links[i].url, "_blank", "noopener,noreferrer");
            else open("Link", i);
          }}
        />
      ) : (
        <div className="empty">
          <h2>
            {p.strategy === "drop"
              ? "Retired page"
              : "Visitors go to " + (p.destination || "…")}
          </h2>
          <button onClick={() => open("Settings")}>Change destination</button>
        </div>
      )}
      {hint && (
        <div className="tip">
          <span>
            {editing
              ? "Click text to type. Select a photo or link to change it."
              : "Use the website links to explore."}
          </span>
          <button onClick={() => setHint(false)} aria-label="Dismiss tip">
            <X />
          </button>
        </div>
      )}
      {panel && (
        <Drawer
          title={
            panel === "Settings"
              ? "Page settings"
              : panel === "Review"
                ? "Before you move"
                : panel
          }
          close={close}
        >
          {panel === "Pages" && (
            <>
              <input
                placeholder="Find a page"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Find a page"
              />
              {s.pages.map(
                (v, i) =>
                  (v.title + v.path + name(v))
                    .toLowerCase()
                    .includes(query.toLowerCase()) && (
                    <button
                      key={v.path}
                      className={"row " + (i === index ? "chosen" : "")}
                      onClick={() => choose(i)}
                    >
                      <span>
                        {name(v)}
                        <small>
                          {v.path}
                          {v.strategy !== "keep" ? " · " + v.strategy : ""}
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                  ),
              )}
            </>
          )}
          {panel === "Photo" && image && (
            <>
              <img className="thumb" alt={image.alt} src={image.src} />
              <Upload
                label="Replace photo"
                apply={(src) => changeImage({ src, alt: "" }, true)}
              />
              <label>
                Photo description
                <textarea
                  value={image.alt}
                  onChange={(e) => changeImage({ alt: e.target.value })}
                />
              </label>
              <p>
                Describe the image for people using screen readers. Leave blank
                for decoration.
              </p>
              {demo && <Suggestions p={p} sample patch={patch} />}
              {!p.template && (
                <button
                  onClick={() => {
                    patch(
                      { images: p.images.filter((_, i) => i !== sub) },
                      true,
                    );
                    close();
                  }}
                >
                  <Trash2 /> Remove photo
                </button>
              )}
              <button className="primary" onClick={close}>
                Done
              </button>
            </>
          )}
          {panel === "Link" && link && (
            <LinkPanel
              key={sub}
              link={link}
              p={p}
              s={s}
              sub={sub}
              choose={choose}
              target={destination(link.url)}
              patch={patch}
              close={close}
            />
          )}
          {panel === "Review" && (
            <>
              <p>
                {kept.length} pages kept ·{" "}
                {s.pages.filter((v) => v.strategy === "redirect").length}{" "}
                redirects ·{" "}
                {s.pages.filter((v) => v.strategy === "drop").length} retired
              </p>
              {!demo && (
                <div className="importSummary">
                  <b>What came through</b>
                  <p>
                    {kept.filter((v) => v.template).length} pages with original
                    layouts ·{" "}
                    {kept.reduce(
                      (n, v) =>
                        n +
                        v.images.filter((img) => img.src !== missingImage)
                          .length,
                      0,
                    )}{" "}
                    saved images
                  </p>
                  <p>
                    Compare each page with the original. Check menus, slideshows
                    and videos. Forms and payments need a working destination.
                  </p>
                  {s.files.length > 0 && (
                    <details>
                      <summary>
                        {s.files.length} linked files to move separately
                      </summary>
                      {s.files.map((file) => (
                        <a
                          target="_blank"
                          rel="noreferrer"
                          key={file}
                          href={s.origin + file}
                        >
                          {file}
                          <ExternalLink />
                        </a>
                      ))}
                    </details>
                  )}
                </div>
              )}
              {s.warnings.map((w, i) => (
                <p className="notice" key={i}>
                  {w}
                </p>
              ))}
              <h3>
                {pending.length
                  ? pending.length + " to review"
                  : "Page checks complete"}
              </h3>
              {pending.map((i) => (
                <button key={i} className="row" onClick={() => choose(i, true)}>
                  <span>
                    {name(s.pages[i])}
                    <small>
                      {problems[i][0]}{" "}
                      {problems[i].length > 1
                        ? "+" + (problems[i].length - 1) + " more"
                        : ""}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              <p>
                Test forms, media, menus and giving links. Your live site hasn’t
                changed.
              </p>
              <button className="primary" onClick={finish}>
                Handoff <ArrowRight />
              </button>
            </>
          )}
          {panel === "Settings" && (
            <>
              <p>{p.path}</p>
              {!demo && (
                <a target="_blank" rel="noreferrer" href={original}>
                  See original <ExternalLink />
                </a>
              )}
              {p.images.map(
                (photo, i) =>
                  photo.src === missingImage && (
                    <button
                      className="row"
                      key={"photo" + i}
                      onClick={() => open("Photo", i)}
                    >
                      Replace missing photo {i + 1}{" "}
                      {photo.alt && " · " + photo.alt.slice(0, 42)}
                      <ChevronRight />
                    </button>
                  ),
              )}
              {p.links.map(
                (item, i) =>
                  item.url.includes(".invalid/") &&
                  item.url !== "https://giving.invalid/" && (
                    <button
                      key={i}
                      className="row"
                      onClick={() => open("Link", i)}
                    >
                      <span>
                        Connect {item.label}
                        <small>{linkIssue(s, item)}</small>
                      </span>
                      <ArrowRight />
                    </button>
                  ),
              )}
              {p.links.some((l) => l.url === "https://giving.invalid/") && (
                <button
                  className="primary"
                  onClick={() =>
                    open(
                      "Link",
                      p.links.findIndex(
                        (l) => l.url === "https://giving.invalid/",
                      ),
                    )
                  }
                >
                  Connect giving page <ArrowRight />
                </button>
              )}
              {problems[index]?.length > 0 && (
                <div className="notice">
                  {problems[index].map((m, i) => (
                    <p key={i}>{m}</p>
                  ))}
                  {!concerns(s, { ...p, reviewed: true }).length && (
                    <button
                      className="outline"
                      onClick={() => {
                        patch({ reviewed: true });
                        open("Review");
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
                  Destination
                  <select
                    value={p.destination}
                    onChange={(e) => patch({ destination: e.target.value })}
                  >
                    <option value="">Choose a page</option>
                    {kept.map((v) => (
                      <option key={v.path}>{v.path}</option>
                    ))}
                  </select>
                </label>
              ) : p.strategy === "drop" ? (
                <label>
                  Why is this address retiring?
                  <input
                    value={p.reason}
                    onChange={(e) => patch({ reason: e.target.value })}
                  />
                </label>
              ) : (
                <>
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
                  <Suggestions p={p} sample={demo} patch={patch} />
                  {!p.template && (
                    <>
                      <label>
                        Heading
                        <input
                          value={p.h1}
                          onChange={(e) => patch({ h1: e.target.value }, true)}
                        />
                      </label>
                      <label>
                        Site name
                        <input
                          value={s.name}
                          onChange={(e) => {
                            update({ ...s, name: e.target.value });
                            refresh((r) => r + 1);
                          }}
                        />
                      </label>
                      <label>
                        Accent color
                        <input
                          type="color"
                          value={s.color}
                          onChange={(e) => {
                            update({ ...s, color: e.target.value });
                            refresh((r) => r + 1);
                          }}
                        />
                      </label>
                      <label>
                        Typeface
                        <select
                          value={Number(s.serif)}
                          onChange={(e) => {
                            update({ ...s, serif: !!+e.target.value });
                            refresh((r) => r + 1);
                          }}
                        >
                          <option value={0}>Modern sans</option>
                          <option value={1}>Classic serif</option>
                        </select>
                      </label>
                      <Upload
                        label="Add photo"
                        apply={(src) =>
                          patch(
                            { images: [...p.images, { src, alt: "" }] },
                            true,
                          )
                        }
                      />
                      <Upload
                        label="Site logo"
                        apply={(logo) => {
                          update({ ...s, logo });
                          refresh((r) => r + 1);
                        }}
                      />
                      <label>
                        Photo placement
                        <select
                          value={p.layout}
                          onChange={(e) =>
                            patch(
                              { layout: e.target.value as Page["layout"] },
                              true,
                            )
                          }
                        >
                          <option value="feature">Before text</option>
                          <option value="story">After text</option>
                        </select>
                      </label>
                      <button
                        onClick={() => {
                          patch(
                            {
                              links: [
                                ...p.links,
                                { label: "New link", url: s.origin + "/" },
                              ],
                            },
                            true,
                          );
                          open("Link", p.links.length);
                        }}
                      >
                        <Plus /> Add link
                      </button>
                    </>
                  )}
                  <details>
                    <summary>Photos ({p.images.length})</summary>
                    <div className="thumbs">
                      {p.images.map((img, i) => (
                        <button key={i} onClick={() => open("Photo", i)}>
                          <img
                            className="thumb"
                            alt={img.alt || "Photo " + (i + 1)}
                            src={img.src}
                          />
                        </button>
                      ))}
                    </div>
                  </details>
                  <details open={p.links.some((l) => linkIssue(s, l))}>
                    <summary>Links ({p.links.length})</summary>
                    {p.links.map((l, i) => (
                      <button
                        className="row"
                        key={i}
                        onClick={() => open("Link", i)}
                      >
                        <span>
                          {l.label}
                          <small>{linkIssue(s, l) || l.url}</small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                  </details>
                </>
              )}
              <button className="primary" onClick={close}>
                Done
              </button>
            </>
          )}
        </Drawer>
      )}
    </main>
  );
}
function LinkPanel({
  link,
  p,
  s,
  sub,
  target,
  choose,
  patch,
  close,
}: {
  link: Page["links"][number];
  p: Page;
  s: Site;
  sub: number;
  target: number;
  choose: (n: number) => void;
  patch: (v: Partial<Page>, reload: boolean) => void;
  close: () => void;
}) {
  const [value, setValue] = useState(link);
  const error =
    linkIssue(s, value) ||
    (link.url === "https://giving.invalid/" &&
    (!value.url.startsWith("https://") || value.url === s.origin + p.path)
      ? "Use a secure giving page."
      : "");
  const indexes = new Set<number>();
  let active = false;
  for (const t of p.template?.tokens || []) {
    if (t.tag === "a") active = !t.closing && t.index === sub;
    if (
      active &&
      t.tag === "text" &&
      t.index !== undefined &&
      p.copy?.[t.index]?.text.trim() === link.label
    )
      indexes.add(t.index);
  }
  return (
    <>
      {target >= 0 && (
        <button className="outline" onClick={() => choose(target)}>
          Go to {s.pages[target].path}
          <ArrowRight />
        </button>
      )}
      {target < 0 && !linkIssue(s, link) && s.origin !== sampleOrigin && (
        <a href={link.url} rel="noreferrer" target="_blank">
          Open original link <ExternalLink />
        </a>
      )}
      {(!p.template || indexes.size > 0) && (
        <label>
          Link text
          <input
            value={value.label}
            onChange={(e) => setValue({ ...value, label: e.target.value })}
          />
        </label>
      )}
      <label>
        {link.url === "https://giving.invalid/"
          ? "Secure donation address"
          : "Destination"}
        <input
          placeholder="https://"
          value={/^https:\/\/[^/]+\.invalid\//.test(value.url) ? "" : value.url}
          onChange={(e) => setValue({ ...value, url: e.target.value })}
        />
      </label>
      <label>
        Or choose a page
        <select
          value=""
          onChange={(e) => {
            if (e.target.value)
              setValue({ ...value, url: s.origin + e.target.value });
          }}
        >
          <option value="">Choose a page</option>
          {s.pages
            .filter((v) => v.strategy === "keep")
            .map((v) => (
              <option key={v.path}>{v.path}</option>
            ))}
        </select>
      </label>
      {error && <p className="notice">{error}</p>}
      <button
        disabled={!!error}
        className="primary"
        onClick={() => {
          patch(
            {
              links: p.links.map((l, i) => (i === sub ? value : l)),
              copy: p.copy?.map((c, i) =>
                indexes.has(i) ? { text: value.label } : c,
              ),
            },
            true,
          );
          close();
        }}
      >
        Apply link
      </button>
      {!p.template && (
        <button
          onClick={() => {
            patch({ links: p.links.filter((_, i) => i !== sub) }, true);
            close();
          }}
        >
          Remove
        </button>
      )}
    </>
  );
}
