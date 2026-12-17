import React, { useState } from 'react'
import { Btn, Check, Field, I, Modal } from './ui.jsx'
import { saveFile, pathName } from './data.js'
import { live, audit, bundle, verifyFiles, releaseId } from './release.js'
import { htmlForPage } from './Public.jsx'
import { importFiles, importSource, importUrl, importPages } from './import.js'
import { reviewTasks } from './Migration.js'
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
    [choices, discover] = useState([]),
    [selected, select] = useState([]),
    [missed, skipped] = useState([]),
    [raw, paste] = useState(''),
    [photos, includePhotos] = useState(true),
    [progress, updateProgress] = useState(''),
    [busy, wait] = useState(false),
    [error, report] = useState(''),
    [site, choose] = useState(null),
    [rev, connect] = useState('')
  const settings = {
    photos, discover, skipped,
    progress:(done,total)=>updateProgress('Copying photos · ' + done + ' of ' + total),
  }
  async function read(work) {
    report('')
    discover([])
    skipped([])
    select([])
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
          {choices.length>0 && <section className="vcheck">
            <b>Bring over more pages?</b>
            <p>Only the page you entered is in this draft. Choose up to seven more from its menu.
              Other links will still open the original website.</p>
            {choices.length<=7 && <Check value={selected.length===choices.length} set={yes=>select(yes?choices.map(x=>x.url):[])}>
              Include all {choices.length} available {choices.length===1?'page':'pages'}
            </Check>}
            <div className="pageChoices">
              {choices.map(({url,name})=>(
                <Check key={url} value={selected.includes(url)}
                  set={yes=>select(yes?[...selected,url].slice(0,7):selected.filter(x=>x!==url))}>
                  {name}
                </Check>
              ))}
            </div>
            <Btn className="border full" disabled={!selected.length}
              onClick={()=>read(()=>importPages(value,selected,api,settings))}>
              Add selected pages
            </Btn>
            {selected.length>0 && <small>{selected.length} selected. Adding pages re-reads the original before your edits.</small>}
          </section>}
          {missed.length>0 && <p role="alert" className="warn">Couldn’t read {missed.join(', ')}. Their links still point to the original.</p>}
          {site.pages.length>1 && <p>{site.pages.map(p=>p.name).join(' · ')}</p>}
          {site.migration && <small>Open the project to edit text and pictures. You can save an editable copy at any time.</small>}
          <ImportReport site={site} setSite={choices.length ? undefined : choose} />
          {site.notes.slice(0, 4).map((x, i) => (
            <p className="hint" key={i}>
              {x}
            </p>
          ))}
          <p>Your current draft will move to Version history on this device. The original website stays live and unchanged.</p>
          <div className="row end">
            <Btn onClick={() => choose(null)}>Back</Btn>
            <Btn
              className="primary"
              disabled={selected.length>0}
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
            This editor converts public content into new sections. To change a page in place, import its original layout.
          </p>
          <Btn className="primary full" onClick={()=>location.assign(location.pathname+'?import=1')}>Import original layout</Btn>
          <fieldset disabled={busy}>
            <form onSubmit={e=>{
              e.preventDefault()
              if(value.trim() && !busy) read(()=>importUrl(value,api,settings))
            }}>
              <Field label="Website address" placeholder="yourwebsite.org" value={value} set={set}
                autoCapitalize="none" autoCorrect="off" inputMode="url"/>
              <Check value={photos} set={includePhotos}>Copy photos from this website</Check>
              <button type="submit" disabled={!value.trim()} className="btn primary full">Read website</button>
              <p className="hint">Choose other pages after we read this one. We can copy up to 70 images, or 120 on supported multi-page sites.</p>
            </form>
            {busy && <p role="status">{progress || 'Reading pages…'}</p>}
            {error && <p className="warn" role="alert">{error}</p>}
            <h4>Or open a saved copy</h4>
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
            <details>
              <summary>Paste HTML</summary>
              <Field label="Page source" value={raw} set={paste} type="area" />
              <Btn
                className="border"
                disabled={!raw.trim()}
                onClick={() => read(() => importSource(raw, value.trim() ? (value.includes('://') ? value.trim() : 'https://'+value.trim()) : ''))}
              >
                Read HTML
              </Btn>
            </details>
          </fieldset>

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
  const issues = reviewTasks(audit(site)),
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
          {ctx.pilot ? 'Practice draft on this device. Nothing goes live.' : demo
            ? 'Changes stay in this draft until you publish.'
            : count(site.redirects.length, 'redirect') + ' · Revision ' + releaseId(site)}
        </p>
        {demo && !issues.length && (
          <p>Local checks passed. Test signups and donations with the provider before sharing.</p>
        )}
        {errors > 0 && <p>Fix {count(errors, 'issue')} before sharing or exporting a public ZIP.</p>}
      </div>
      {!demo && issues.length === 0 && (
        <p>Local checks passed. Test outside services before switching your domain.</p>
      )}
      {demo && <h4>Save or export</h4>}
      {demo && (
        <>
          <p>
            Keep editing later with a single HTML file. It includes team notes and hidden sections. Keep it private.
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
            Use the site ZIP for your website host. It includes scheduled and expired content. Keep private information out.
          </p>
          <Btn i="download" className="border full" disabled={errors > 0} onClick={build} aria-label="Download site">
            Download site ZIP
          </Btn>
          {siteCopy === site && (
            <div className="summary" role="status">
              <b>
                <I n="check" /> Your site ZIP is ready.
              </b>
              <p>Keep the ZIP for your website host. Use the editable copy to make changes.</p>
            </div>
          )}
          {errors>0 && <p className="hint">You can save the editable file now. Resolve the checks below to download the public ZIP.</p>}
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
      <MigrationReview site={site} change={change} />
      {['error','warning'].map(level=>{
        const rows=issues.filter(x=>!x.migrationId && x.level===level)
        if(!rows.length) return null
        const content=rows.map((x,i)=>( 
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
        ))
        return level==='warning' ?
          <details key={level}><summary>Optional checks ({rows.length})</summary>
            <p>Review these suggestions before launch. They do not block a download.</p>{content}</details>
          : <div key={level}>{content}</div>
      })}
      {demo && !ctx.pilot && !ctx.guided && <CloudPanel ctx={ctx} blocked={errors > 0} close={close} />}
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
