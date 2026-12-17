import React, { useState } from 'react'
import { Btn, Check, Field, I, Modal } from './ui.jsx'
import { saveFile, pathName } from './data.js'
import { live, audit, bundle, verifyFiles, releaseId } from './release.js'
import { htmlForPage } from './Public.jsx'
import { importFiles, importSource, importUrl } from './import.js'
import { ImportReport, MigrationReview } from './Migration.jsx'
import { CloudPanel } from './Cloud.jsx'
import { layouts, inferred, addPage, starter } from './templates.js'

// Use the same HTML reader as a visitor would use for their own page.
const samplePage = `<!doctype html>
<html lang="en"><head>
  <title>Orchard House</title>
  <meta name="description" content="Free orchard workshops and community harvests for neighbors of all ages.">
  <meta name="theme-color" content="#842c4d">
</head><body><main>
  <h1>Orchard House</h1>
  <p>Our neighbors turned a vacant lot into a small orchard. Come pick a pear or learn to care for a tree.</p>
  <section>
    <h2>Programs</h2>
    <article><h3>Saturday tree school</h3><p>Join us at the tool shed at 10 am. We supply gloves and tools.</p></article>
    <article><h3>Harvest crew</h3><p>Pick fruit with a neighbor and pack a box for the local food pantry.</p></article>
  </section>
</main></body></html>`

function count(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's')
}

export function Imports({ close, replace, api, status }) {
  const [value, set] = useState(''),
    [raw, paste] = useState(''),
    [photos, includePhotos] = useState(true),
    [progress, updateProgress] = useState(''),
    [busy, wait] = useState(false),
    [error, report] = useState(''),
    [site, choose] = useState(null),
    [rev, connect] = useState('')
  async function read(work) {
    report('')
    updateProgress('')
    wait(true)
    connect('')
    choose(null)
    try {
      choose(await work())
    } catch (e) {
      report(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="Import site" close={close}>
      {site ? (
        <>
          <div className="summary">
            <b>{site.name}</b>
            <p>
              {count(site.pages.length, 'page')} · {count(site.collections.length, 'list')} ·{' '}
              {count(site.actions.length, 'button')}
            </p>
          </div>
          <ImportReport site={site} setSite={choose} />
          {site.notes.slice(0, 4).map((x, i) => (
            <p className="hint" key={i}>
              {x}
            </p>
          ))}
          <p>Your current draft will move to History on this device.</p>
          <div className="row end">
            <Btn onClick={() => choose(null)}>Back</Btn>
            <Btn
              className="primary"
              onClick={() => {
                replace(site, rev)
                close()
              }}
            >
              Open project
            </Btn>
          </div>
        </>
      ) : (
        <>
          <p>
            Bring in a site you own or have permission to edit. Imported pages take on a new layout.
            Review photos and reconnect forms before launch.
          </p>
          <fieldset disabled={busy}>
            <Btn
              className="border full"
              i="file"
              onClick={() => read(() => importSource(samplePage))}
            >
              Try a sample import
            </Btn>
            <label className="drop">
              <I n="upload" size={24} />
              <b>Choose files</b>
              <span>
                An editable Foldmark copy, project JSON, WordPress XML, or HTML pages with local
                images
              </span>
              <input
                aria-label="Import files"
                type="file"
                multiple
                accept=".json,.html,.htm,.xml,.png,.jpg,.jpeg,.webp"
                onChange={(e) => {
                  const files = [...e.target.files]
                  e.target.value = ''
                  if (files.length) read(() => importFiles(files))
                }}
              />
            </label>
            {status.project && (
              <Btn
                className="border full"
                i="folder"
                onClick={() =>
                  read(async () => {
                    const p = await api('project')
                    connect(p.revision)
                    return p.site
                  })
                }
              >
                Open connected project
              </Btn>
            )}
            <Field label="Import one public page" placeholder="https://…" value={value} set={set} />
            <Check value={photos} set={includePhotos}>Copy photos from this website</Check>
            <div className="row">
              <small>
                Use a public HTTPS page. CSS can read approved sites when the browser can’t.
                {photos && ' Foldmark tries up to 70 JPG, PNG or WebP files on the same domain.'}
              </small>
              <Btn
                className="border"
                disabled={!value.trim()}
                onClick={() =>
                  read(() =>
                    importUrl(value, status.cloud ? api : undefined, {
                      photos,
                      progress: (done, total) => updateProgress('Checking photos · ' + done + ' of ' + total),
                    }),
                  )
                }
              >
                Read URL
              </Btn>
            </div>
            <details>
              <summary>Paste HTML</summary>
              <Field label="Page source" value={raw} set={paste} type="area" />
              <Btn
                className="border"
                disabled={!raw.trim()}
                onClick={() => read(() => importSource(raw))}
              >
                Read HTML
              </Btn>
            </details>
          </fieldset>
          {busy && <p role="status">{progress || 'Reading your site…'}</p>}
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </Modal>
  )
}

export function NewPage({ ctx, close, newSite }) {
  const { change, replace, go, site } = ctx
  const [name, set] = useState('')
  const [template, choose] = useState(newSite ? 'plain' : 'auto')
  const [error, report] = useState('')
  const path = pathName(name)
  const invalid = !newSite && site.pages.some((p) => p.path === path)
  function create() {
    if (!name.trim() || invalid) return
    try {
      if (newSite) replace(starter(name.trim(), template))
      else {
        let page
        change((d) => {
          page = addPage(d, name.trim(), template)
        })
        go(page.id)
        const cid = page.sections.find((s) => s.collection)?.collection
        if (cid) ctx.show({ id: 'collection', cid })
      }
      close()
    } catch (e) {
      report(e.message)
    }
  }
  return (
    <Modal title={newSite ? 'New site' : 'New page'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          create()
        }}
      >
        <Field label={newSite ? 'Site name' : 'Page name'} value={name} set={set} autoFocus />
        <Field
          label={newSite ? 'Starting layout' : 'Page layout'}
          options={
            newSite
              ? [
                  ['plain', 'Blank site'],
                  ['nonprofit', 'Nonprofit · Events, Volunteer, Give'],
                  ['business', 'Small business · Services, booking, hours'],
                ]
              : layouts
          }
          value={template}
          set={choose}
        />
        {template === 'auto' && name.trim() && inferred(name) !== 'plain' && (
          <p className="templateHint">
            Includes {layouts.find(([id]) => id === inferred(name))[1].toLowerCase()}.
          </p>
        )}
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
        {newSite ? (
          <p>Your current project will move to History on this device.</p>
        ) : (
          <p>{invalid ? 'Choose a unique name for this page.' : 'Page address · ' + path}</p>
        )}
        <div className="row end">
          <Btn onClick={close}>Cancel</Btn>
          <button className="btn primary" disabled={!name.trim() || invalid}>
            {newSite ? 'Create site' : 'Add page'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function Review({ ctx, close }) {
  const { site, change, checkpoint, notify, demo } = ctx
  const [url, set] = useState(''),
    [results, update] = useState([]),
    [busy, wait] = useState(false),
    [error, report] = useState(''),
    [editorCopy, setEditorCopy] = useState(null),
    [siteCopy, setSiteCopy] = useState(null)
  const issues = audit(site),
    errors = issues.filter((x) => x.level === 'error').length
  function downloadEditor() {
    report('')
    try {
      ctx.handoff()
      setEditorCopy(site)
    } catch {
      report(
        'Could not prepare the editor copy. Save a project file from the Foldmark menu instead.',
      )
    }
  }
  function build() {
    report('')
    try {
      const zip = bundle(site, htmlForPage)
      saveFile((pathName(site.name).slice(1) || 'site') + '.zip', zip, 'application/zip')
      checkpoint('Exported ' + releaseId(site))
      if (demo) setSiteCopy(site)
      else notify('Site ZIP prepared. Upload it to your host, then verify the live site.')
    } catch (e) {
      report(e.message)
    }
  }
  async function verify(work) {
    wait(true)
    report('')
    update([])
    try {
      update(await work())
    } catch (e) {
      report(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title={ctx.guided ? '4 of 4 · Review and save' : demo ? 'Review and save' : 'Review site'}
      close={close}
    >
      <div className="summary">
        <b>{site.name}</b>
        <p>
          {count(site.pages.length, 'page')} ·{' '}
          {demo
            ? 'Changes stay in this draft until you publish.'
            : count(site.redirects.length, 'redirect') + ' · Revision ' + releaseId(site)}
        </p>
        {demo && !issues.length && (
          <p>Local checks passed. Test signups and donations with the provider before sharing.</p>
        )}
        {errors > 0 && <p>Fix {count(errors, 'issue')} before sharing or exporting.</p>}
      </div>
      {!demo && issues.length === 0 && (
        <p>Local checks passed. Test outside services before switching your domain.</p>
      )}
      <MigrationReview site={site} change={change} />
      {issues
        .filter((x) => !x.migrationId)
        .map((x, i) => (
          <div key={i} className={'issue ' + x.level}>
            <I n="warning" />
            <div>{x.message}</div>
            {(x.pageId || x.actionId || x.collectionId) && (
              <Btn
                className="border"
                onClick={() => {
                  close()
                  ctx.fix(x)
                }}
              >
                Edit
              </Btn>
            )}
          </div>
        ))}
      {demo && !ctx.guided && <CloudPanel ctx={ctx} blocked={errors > 0} close={close} />}
      {demo && <h4>Download a copy</h4>}
      {demo && (
        <>
          <p>
            Download an editable copy to open in any browser. It includes notes and hidden sections,
            so only share it with your team.
          </p>
          <Btn
            i="download"
            className={ctx.guided ? 'primary full' : 'border full'}
            onClick={downloadEditor}
          >
            Download editable copy
          </Btn>
          {editorCopy === site && (
            <div className="summary" role="status">
              <b>
                <I n="check" /> Your editor copy is ready.
              </b>
              <p>You can reopen Foldmark-editor.html here with Import site → Choose files.</p>
            </div>
          )}
        </>
      )}
      {demo && (
        <>
          <p>
            Need files for your website host? The ZIP includes scheduled and expired content. Keep
            private information out.
          </p>
          <Btn i="download" className="border full" disabled={errors > 0} onClick={build}>
            Download site
          </Btn>
          {siteCopy === site && (
            <div className="summary" role="status">
              <b>
                <I n="check" /> Your site ZIP is ready.
              </b>
              <p>Keep the ZIP for your website host. Use the editable copy to make changes.</p>
            </div>
          )}
          <div className="row end">
            <Btn
              className={editorCopy === site || siteCopy === site ? 'primary' : 'border'}
              onClick={() => ctx.finish()}
            >
              Finish
            </Btn>
          </div>
        </>
      )}
      {!!site.notes.length && (
        <details>
          <summary>Project notes ({site.notes.length})</summary>
          {site.notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
        </details>
      )}
      <details>
        <summary>Redirect old addresses ({site.redirects.length})</summary>
        <p>
          Set a permanent redirect on hosts that read a _redirects file. Use the included route map
          elsewhere.
        </p>
        {site.redirects.map((r, i) => (
          <div className="row compact" key={i}>
            <input
              aria-label="Old path"
              placeholder="/old"
              value={r.from}
              onChange={(e) => change((d) => (d.redirects[i].from = e.target.value), 'from' + i)}
            />
            <I n="arrow" />
            <input
              aria-label="New path"
              value={r.to}
              onChange={(e) => change((d) => (d.redirects[i].to = e.target.value), 'to' + i)}
            />
            <Btn
              i="trash"
              label="Delete redirect"
              onClick={() => change((d) => d.redirects.splice(i, 1))}
            />
          </div>
        ))}
        <Btn
          i="plus"
          className="border"
          onClick={() => change((d) => d.redirects.push({ from: '', to: '/' }))}
        >
          Add redirect
        </Btn>
      </details>
      {!demo && (
        <>
          <p>
            Upload the unzipped site to the root of your host. Scheduled and expired content stays
            in public HTML. Keep private information out.
          </p>
          <Btn i="download" className="primary full" disabled={errors > 0} onClick={build}>
            Download site
          </Btn>
        </>
      )}
      <details>
        <summary>Verify published pages</summary>
        <p>
          Compare the revision on each page with this draft. Test donations and forms separately.
        </p>
        <Field label="Public site" value={url} set={set} placeholder="https://…" />
        <Btn
          className="border"
          disabled={!url || busy}
          onClick={() => verify(() => live(site, url, AbortSignal.timeout(60000)))}
        >
          Check website
        </Btn>
        <p>
          Sites that block cross-site reads can be checked using HTML files saved from the live
          site.
        </p>
        <input
          aria-label="Published HTML"
          type="file"
          accept=".html,.htm"
          multiple
          onChange={(e) => {
            let f = [...e.target.files]
            if (f.length) verify(() => verifyFiles(site, f))
          }}
        />
        {busy && <p>Checking…</p>}
        {results.map((r, i) => (
          <p key={i} className={r.ok ? '' : 'warn'}>
            {r.path} · {r.message}
          </p>
        ))}
      </details>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
    </Modal>
  )
}
