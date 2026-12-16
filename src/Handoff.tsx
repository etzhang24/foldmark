import { useState, useEffect } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Copy,
  Download,
  LockKeyhole,
  Printer,
} from "lucide-react";
import { concerns, sampleOrigin, type Site } from "./model.ts";
import { call, download } from "./helpers.ts";
export function Handoff({
  site: s,
  back,
  select,
  pending,
}: {
  site: Site;
  back: () => void;
  select: (i: number) => void;
  pending: number[];
}) {
  const [token, setToken] = useState(""),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const demo = s.origin === sampleOrigin;
  useEffect(() => {
    if (!demo && !pending.length && !s.incomplete)
      call("challenge", { origin: s.origin })
        .then((r) => setToken(r.token!))
        .catch((e) => setStatus(e.message));
  }, []);
  async function get() {
    setBusy(true);
    setStatus("");
    try {
      const r = await call("export", s);
      download(r.file!, "site-move-kit.zip");
      setStatus("Downloaded. Start with HANDOFF.md in the folder.");
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }
  const counts = ["keep", "redirect", "drop"].map(
    (k) => s.pages.filter((p) => p.strategy === k).length,
  );
  return (
    <main className="handoff">
      <button onClick={back}>
        <ArrowLeft /> Back to preview
      </button>
      <div>
        <h1>{s.name}</h1>
        <p>
          {s.origin} · {demo ? "Sample project" : "Private draft"}
        </p>
        <h2>
          {counts[0]} kept · {counts[1]} redirected · {counts[2]} retired
        </h2>
        <p>
          These are the addresses we found. A volunteer still needs to test the
          new site before you switch. Keep the old hosting active for rollback.
        </p>
        {s.warnings.map((v, i) => (
          <p className="notice" key={i}>
            {v}
          </p>
        ))}
        <h3>Staff review</h3>
        {pending.length ? (
          pending.map((i) => (
            <button className="row" key={i} onClick={() => select(i)}>
              <span>
                {s.pages[i].path}
                <small>{concerns(s, s.pages[i]).join(" ")}</small>
              </span>
              <ChevronRight />
            </button>
          ))
        ) : (
          <p>
            Page checks complete. Confirm every form and donation link works
            with your team.
          </p>
        )}
        <button className="outline" onClick={() => print()}>
          <Printer /> Print summary
        </button>
        <a
          href={
            "mailto:?subject=Website move&body=" +
            encodeURIComponent(
              "Could you help move " +
                s.origin +
                "? We found " +
                s.pages.length +
                " addresses and " +
                pending.length +
                " need review. I can share the saved Site Move Kit draft privately.",
            )
          }
        >
          Ask a volunteer ↗
        </a>
      </div>
      <div>
        <h2>{demo ? "Sample site files" : "For your domain owner"}</h2>
        {s.incomplete ? (
          <p className="notice">
            {s.savedPage
              ? "This preview contains one saved page. Import the whole website to unlock handoff."
              : "The import is incomplete. Keep the draft for review and finish importing before you switch."}
          </p>
        ) : !s.name.trim() ? (
          <p>Add an organization name under Style first.</p>
        ) : pending.length ? (
          <button className="primary" onClick={() => select(pending[0])}>
            Review {pending.length} {pending.length === 1 ? "page" : "pages"}{" "}
            <ArrowRight />
          </button>
        ) : (
          <>
            {demo ? (
              <p>
                This fictional project lets you try the download without a
                domain.
              </p>
            ) : (
              <>
                <p>
                  To unlock the files, ask the person who manages your web
                  address to add this TXT record in DNS. This proves ownership
                  without switching your site. Save your draft and reopen it on
                  {import.meta.env.MODE === "pages"
                    ? "this browser when the record is ready. Verification sends the record name to Cloudflare DNS."
                    : "the same computer or Codespace when the record is ready."}
                </p>
                <label>
                  Name
                  <input
                    readOnly
                    value={"_site-move." + new URL(s.origin).hostname}
                  />
                </label>
                <label>
                  TXT value
                  <input readOnly value={token} />
                </label>
                <button
                  onClick={() =>
                    navigator.clipboard
                      .writeText(token)
                      .then(() => setStatus("TXT value copied."))
                  }
                >
                  <Copy /> Copy value
                </button>
                <br />
              </>
            )}
            <button
              className="primary"
              disabled={busy || (!demo && !token)}
              onClick={get}
            >
              {demo ? <Download /> : <LockKeyhole />}
              {busy
                ? "Checking…"
                : demo
                  ? "Download sample site"
                  : "Verify and download"}
            </button>
            <p role="status">{status}</p>
          </>
        )}
        <p>
          The package contains editable files, old link checks and instructions
          for your volunteer. Your organization owns the accounts. Only your
          domain administrator switches the live site.
        </p>
      </div>
    </main>
  );
}
