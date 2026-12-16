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
const cssHome = "https://www.columbiasoftwaresolutions.com/";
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
        Sign in to GitHub and enter your address when Site Move Kit opens. Usage
        beyond your GitHub allowance may cost money. Stop the workspace when you
        finish.
      </small>
    </div>
  );
}
function App() {
  const [direct, setDirect] = useState(!pages);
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
      if (file && /\.mhtml?$/i.test(file.name)) {
        const { openArchive } = await import("./archive.ts");
        const archive = await openArchive(file, controller.signal, setLoading);
        if (!controller.signal.aborted) setSite(archive);
      } else if (file?.name.endsWith(".json")) {
        const parsed = schema.safeParse(JSON.parse(await file.text()));
        if (!parsed.success) throw Error("Choose a saved .move.json project.");
        if (!controller.signal.aborted) setSite(parsed.data);
      } else {
        const r = await call(
          "capture",
          { url, limit, xml: await file?.text() },
          setLoading,
          controller.signal,
          (page, origin, styles) => {
            if (controller.signal.aborted) return;
            setSite((current) => {
              if (!current) {
                const partial = project(origin, [page]);
                partial.incomplete = true;
                partial.styles = styles;
                partial.warnings = [
                  "Import was interrupted. Retry before moving.",
                ];
                return partial;
              }
              return {
                ...current,
                styles: [...(current.styles || []), ...(styles || [])],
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
      if (!controller.signal.aborted) {
        const message =
          e instanceof Error ? e.message : "Unable to open this site.";
        setError(message);
        setSite((current) =>
          current
            ? {
                ...current,
                incomplete: true,
                warnings: ["Import stopped. " + message],
              }
            : current,
        );
      }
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
          <a
            className="credit"
            href={cssHome}
            target="_blank"
            rel="noopener noreferrer"
          >
            Columbia Software Solutions
          </a>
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
          stop={() => {
            abort.current?.abort();
            setLoading("");
            setSite((current) =>
              current
                ? {
                    ...current,
                    incomplete: true,
                    warnings: [
                      "You stopped the import. Save this draft or start again for the full site.",
                    ],
                  }
                : current,
            );
          }}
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
                {!direct ? (
                  <div className="importChoices">
                    <button
                      className="primary"
                      onClick={() => setModal("private")}
                    >
                      Import full site <ArrowRight />
                    </button>
                    <button
                      className="outline"
                      onClick={() => setModal("archive")}
                    >
                      <FileUp /> Preview one page
                    </button>
                  </div>
                ) : (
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
                )}
                {error && (
                  <div role="alert">
                    {error}
                    {pages && error.includes("private importer") && (
                      <>
                        <PrivateImporter />
                        <button
                          className="outline"
                          onClick={() => setModal("archive")}
                        >
                          Preview one saved page
                        </button>
                      </>
                    )}
                  </div>
                )}
                <div className="privacy">
                  <LockKeyhole />{" "}
                  {pages
                    ? "Full imports use GitHub. Your live site stays untouched."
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
                      <button onClick={() => setModal("archive")}>
                        <FileUp /> Saved webpage
                      </button>
                      {pages && (
                        <button
                          onClick={(e) => {
                            e.currentTarget
                              .closest("details")
                              ?.removeAttribute("open");
                            setDirect(!direct);
                            setError("");
                          }}
                        >
                          <Globe2 />
                          {direct ? "Import options" : "Try a URL directly"}
                        </button>
                      )}
                      {direct && (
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
                      )}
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
            <a
              className="builtBy"
              href={cssHome}
              target="_blank"
              rel="noopener noreferrer"
            >
              Built for nonprofits by Columbia Software Solutions
            </a>
            <a href={repo} target="_blank" rel="noopener noreferrer">
              Free &amp; open source ↗
            </a>
          </footer>
        </main>
      )}
      {modal && (
        <Modal close={() => setModal("")}>
          {modal === "archive" ? (
            <>
              <h2>Preview a saved webpage</h2>
              <p>
                Open a public page in Chrome or Edge. Scroll down to load the
                photos, then choose Save Page As and select Webpage, Single File
                (.mhtml).
              </p>
              <p>
                This reads only the saved file on your device. You can edit and
                save a draft. Use the full importer for the rest of the site.
              </p>
              <button
                className="primary"
                onClick={() => document.getElementById("archive")?.click()}
              >
                Choose saved page <FileUp />
              </button>
              <input
                hidden
                type="file"
                id="archive"
                accept=".mhtml,.mht"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setModal("");
                    start(f);
                  }
                }}
              />
            </>
          ) : modal === "leave" ? (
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
                Most sites block a browser from copying their pages. GitHub can
                run the importer in a private workspace called a Codespace.
              </p>
              <PrivateImporter />
              <p>
                Choose Create codespace. If the app doesn’t open, select Ports,
                then open Site Move Kit (4173) in your browser. Keep the port
                private.
              </p>
              <button
                onClick={() => {
                  setDirect(true);
                  setModal("");
                  setError("");
                }}
              >
                Try a URL directly <ArrowRight />
              </button>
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
