import { useState, useEffect, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Globe2,
  LockKeyhole,
  FileUp,
  ArrowUpRight,
  FolderOpen,
  CircleHelp,
  X,
  ChevronDown,
  LoaderCircle,
} from "lucide-react";

import { call, sample, save } from "./helpers.ts";
import { schema, project, type Site } from "./model.ts";
import { Workspace } from "./Workspace.tsx";
import "@fontsource-variable/geist";
import "./style.css";

function Modal({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label="Site Move Kit help">
      <button aria-label="Close" className="close" onClick={close}>
        <X />
      </button>
      {children}
    </dialog>
  );
}
const pages = import.meta.env.MODE === "pages";
const repo = "https://github.com/columbiasoftwaresolutions/site-move-kit";
function PrivateImporter() {
  return (
    <div className="privateImporter">
      <a
        href="https://codespaces.new/columbiasoftwaresolutions/site-move-kit?quickstart=1"
        target="_blank"
        rel="noopener noreferrer"
      >
        Open private importer <ArrowUpRight />
      </a>
      <small>
        Sign in to GitHub and enter the address again when Site Move Kit opens.
        Uses your Codespaces quota. Stop the workspace when you finish.
      </small>
    </div>
  );
}
function App() {
  const [site, setSite] = useState<Site>(),
    [modal, setModal] = useState(""),
    [url, setUrl] = useState(""),
    [limit, setLimit] = useState(50),
    [error, setError] = useState(""),
    [loading, setLoading] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    if (pages || location.search !== "?draft") return;
    const controller = new AbortController();
    abort.current = controller;
    setLoading("Opening local draft…");
    call("draft", {}, undefined, controller.signal)
      .then((r) => {
        if (!controller.signal.aborted) setSite(r.site);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Reopen your saved file under More options.");
      })
      .finally(() => setLoading(""));
  }, []);
  useEffect(() => {
    if (!site) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [!!site]);
  async function start(file?: File) {
    const controller = new AbortController();
    abort.current = controller;
    setError("");
    setLoading(file ? "Opening your file…" : "Reading your homepage…");
    try {
      if (file && file.size > 55000000)
        throw Error("Please select a file smaller than 55 MB.");
      if (file?.name.endsWith(".json")) {
        const parsed = schema.safeParse(JSON.parse(await file.text()));
        if (!parsed.success) throw Error("Choose a saved .move.json project.");
        if (!controller.signal.aborted) setSite(parsed.data);
      } else {
        const r = await call(
          "capture",
          { url, limit, xml: await file?.text() },
          setLoading,
          controller.signal,
          (page, origin) => {
            if (controller.signal.aborted) return;
            setSite((current) => {
              if (!current) {
                const partial = project(origin, [page]);
                partial.incomplete = true;
                partial.warnings = [
                  "Import was interrupted. Retry before moving.",
                ];
                return partial;
              }
              return {
                ...current,
                pages: [...current.pages, page],
                baseline: [
                  ...current.baseline,
                  ...project(origin, [page]).baseline,
                ],
              };
            });
          },
        );
        if (!controller.signal.aborted && r.site) {
          const complete = r.site;
          setSite((current) =>
            current
              ? {
                  ...complete,
                  pages: [
                    ...current.pages,
                    ...complete.pages.filter(
                      (v) => !current.pages.some((t) => t.path === v.path),
                    ),
                  ],
                  baseline: [
                    ...current.baseline,
                    ...complete.baseline.filter(
                      (v) => !current.pages.some((t) => t.path === v.path),
                    ),
                  ],
                }
              : complete,
          );
        }
      }
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Unable to open this site.");
    } finally {
      if (abort.current === controller) setLoading("");
    }
  }
  return (
    <>
      {!site && (
        <header className="bar">
          <button
            className="brand"
            onClick={() => (site ? setModal("leave") : setModal("about"))}
          >
            <img src={import.meta.env.BASE_URL + "van.svg"} alt="" />
            Site Move Kit
          </button>
          <span className="credit">Columbia Software Solutions</span>
          <div className="spacer" />
          <button
            onClick={() => document.getElementById("Saved draft")?.click()}
            disabled={!!loading}
          >
            <FolderOpen /> Open saved draft
          </button>
          <button
            aria-label="Help"
            className="outline"
            onClick={() => setModal("help")}
          >
            <CircleHelp /> <span>Help</span>
          </button>
        </header>
      )}
      {site ? (
        <Workspace
          site={site}
          update={setSite}
          leave={() => setModal("leave")}
          progress={loading}
        />
      ) : (
        <main className="start">
          <section className="intro">
            <h1>
              Move your
              <br />
              <em>nonprofit’s site.</em>
            </h1>
            <p>
              Bring your pages, photos and links from Wix, Squarespace or
              WordPress. Check a private copy before you switch.
            </p>
            {loading ? (
              <div className="entry">
                <LoaderCircle className="spin" />
                <span role="status">{loading}</span>
                <button
                  onClick={() => {
                    abort.current?.abort();
                    setLoading("");
                  }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <form
                  className="entry"
                  onSubmit={(e) => {
                    e.preventDefault();
                    start();
                  }}
                >
                  <Globe2 />
                  <input
                    type="text"
                    aria-label="Website address"
                    inputMode="url"
                    autoCapitalize="none"
                    autoComplete="url"
                    placeholder="yourwebsite.org"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                  <button className="primary">
                    Preview my site <ArrowRight />
                  </button>
                </form>
                {error && (
                  <div role="alert">
                    {error}
                    {pages && error.includes("private importer") && (
                      <PrivateImporter />
                    )}
                  </div>
                )}
                <div className="privacy">
                  <LockKeyhole />{" "}
                  {pages
                    ? "Your live site won’t change. Some sites need GitHub to import."
                    : "Your live site won’t change."}
                </div>
                <div className="choices">
                  <button onClick={() => setSite(sample())}>
                    Try a sample site <ArrowUpRight />
                  </button>
                  <span />
                  <details>
                    <summary>
                      More options <ChevronDown />
                    </summary>
                    <div className="menu">
                      {["WordPress XML", "Saved draft"].map((name, i) => (
                        <button
                          key={name}
                          onClick={() => document.getElementById(name)?.click()}
                        >
                          {i ? <FolderOpen /> : <FileUp />}
                          {name}
                          <input
                            hidden
                            id={name}
                            type="file"
                            accept={i ? ".json" : ".xml"}
                            onChange={(e) => {
                              const f = e.currentTarget.files?.[0];
                              if (f) start(f);
                              e.currentTarget.value = "";
                            }}
                          />
                        </button>
                      ))}
                      {pages && (
                        <button onClick={() => setModal("private")}>
                          Private importer <ArrowUpRight />
                        </button>
                      )}
                      <label>
                        Page limit
                        <select
                          value={limit}
                          onChange={(e) => setLimit(+e.target.value)}
                        >
                          {[50, 250, 2000].map((n) => (
                            <option key={n}>{n}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </details>
                </div>
              </>
            )}
          </section>
          <img
            className="parcel"
            src={import.meta.env.BASE_URL + "parcel.svg"}
            alt="An open moving box packed with website pages"
          />
          <footer className="signature">
            <span>Built for nonprofits by Columbia Software Solutions</span>
            <a href={repo} target="_blank" rel="noopener noreferrer">
              Free &amp; open source ↗
            </a>
          </footer>
        </main>
      )}
      {modal && (
        <Modal close={() => setModal("")}>
          {modal === "leave" ? (
            <>
              <h2>Leave this draft?</h2>
              <p>
                Save a copy to reopen later from More options. Unsaved edits
                will be lost.
              </p>
              <button
                className="primary"
                onClick={() => {
                  if (site && !save(site)) return;
                  abort.current?.abort();
                  setLoading("");
                  history.replaceState(null, "", import.meta.env.BASE_URL);
                  setSite(undefined);
                  setModal("");
                }}
              >
                Save and leave
              </button>
              <button
                onClick={() => {
                  abort.current?.abort();
                  setLoading("");
                  history.replaceState(null, "", import.meta.env.BASE_URL);
                  setSite(undefined);
                  setModal("");
                }}
              >
                Discard draft
              </button>
            </>
          ) : modal === "private" ? (
            <>
              <h2>Import through GitHub</h2>
              <p>
                Use a private GitHub Codespace for websites that block browser
                imports. Keep the forwarded port private.
              </p>
              <PrivateImporter />
            </>
          ) : modal === "about" ? (
            <>
              <h2>How it works</h2>
              <h3>1. Enter your web address</h3>
              <p>
                We read public pages from the homepage, including WordPress, Wix
                and Squarespace sites with readable HTML. Large sites can take
                several minutes.
              </p>
              <h3>2. Review your copy</h3>
              <p>
                Check the new layout, fix text and photos, and choose where old
                links go. Save a draft to your device before closing the tab.
              </p>
              <h3>3. Get ready to move</h3>
              <p>
                Save a summary for your team. A domain owner can unlock the site
                files. A volunteer connects your accounts and helps you switch
                when you approve.
              </p>
            </>
          ) : (
            <>
              <h2>Need a hand?</h2>
              <button onClick={() => setModal("about")}>
                How it works <ArrowRight />
              </button>
              {pages && (
                <>
                  <h3>Can’t import from a web address?</h3>
                  <PrivateImporter />
                </>
              )}
              <h3>Missing pages?</h3>
              <p>
                Open More options to raise the 50-page limit or import a
                WordPress XML export. Pages that need a login or load their text
                with scripts may need manual copying.
              </p>
              <h3>What does it cost?</h3>
              <p>
                The kit is free and open source. Keep your domain registration.
                Check your hosting plan before switching. AI examples run
                locally at no cost.
              </p>
              <h3>Talk to a volunteer</h3>
              <a href="mailto:cusoftwaresolutions@gmail.com?subject=Site%20Move%20Kit">
                Email Columbia Software Solutions ↗
              </a>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
