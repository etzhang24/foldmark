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
  Download,
  ChevronDown,
  LoaderCircle,
} from "lucide-react";
import { City, Clouds } from "./Scene.tsx";
import { call, sample, save } from "./helpers.ts";
import { schema, type Site } from "./model.ts";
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
function App() {
  const [site, setSite] = useState<Site>(),
    [modal, setModal] = useState(""),
    [url, setUrl] = useState(""),
    [limit, setLimit] = useState(50),
    [error, setError] = useState(""),
    [loading, setLoading] = useState("");
  const abort = useRef<AbortController | null>(null);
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
        );
        if (!controller.signal.aborted) setSite(r.site);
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
      <header className="bar">
        <button
          className="brand"
          onClick={() => (site ? setModal("leave") : setModal("about"))}
        >
          <img src="/van.svg" alt="" />
          Site Move Kit
        </button>
        <span className="credit">Columbia Software Solutions</span>
        <div className="spacer" />
        {site ? (
          <button onClick={() => save(site)}>
            <Download /> Save draft
          </button>
        ) : (
          <button onClick={() => setModal("about")}>How it works</button>
        )}
        <button className="outline" onClick={() => setModal("help")}>
          <CircleHelp /> Help
        </button>
      </header>
      {site ? (
        <Workspace site={site} update={setSite} />
      ) : (
        <main className="start">
          <Clouds />
          <section className="intro">
            <h1>
              Move your website.
              <br />
              <span>Keep your links.</span>
            </h1>
            <p>
              Bring your nonprofit’s website to a new home you own.
              <br className="wide" /> Start with a free, private preview.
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
                {error && <div role="alert">{error}</div>}
                <div className="privacy">
                  <LockKeyhole /> No sign-up. Your live site won’t change.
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
          <City />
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
                  setSite(undefined);
                  setModal("");
                }}
              >
                Save and leave
              </button>
              <button
                onClick={() => {
                  setSite(undefined);
                  setModal("");
                }}
              >
                Discard draft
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
                links go. Your draft stays on this computer.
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
