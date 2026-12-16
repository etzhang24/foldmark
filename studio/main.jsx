import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  example,
  localDay,
  find,
  clone,
  formats,
  reorder,
  saveFile,
  inactive,
  firstText,
} from './data.js'
import { schema } from './model.js'
import { I, Btn, Field, Logo, Modal, Check } from './ui.jsx'
import { Site, publicStyle } from './Public.jsx'
import { Inspector } from './Inspector.jsx'
import { Imports, NewPage, Review } from './Dialogs.jsx'
import { plan, execute } from './planner.js'
import { api, local } from './store.js'
import css from './studio.css'
import { releaseId } from './release.js'
const label = { pages: 'Pages', content: 'Content', style: 'Design' }
const short = (v) => (v.length > 55 ? v.slice(0, 54) + '…' : v)
const narrow = () => window.matchMedia('(max-width:760px)').matches
const prompts = [
  'Add photos to board members',
  'Create a volunteer page',
  'Move Events above Programs',
  'Make Programs searchable',
  'Add a Services collection with Price and Description',
  'Add a banner saying Registration is open until ' + (new Date().getFullYear() + 1) + '-06-30',
]
const h = document.createElement('style')
h.textContent = publicStyle + css
document.head.append(h)
function Studio({ initial, history }) {
  const [site, setSite] = useState(initial),
    [pid, pageTo] = useState(initial.pages[0].id),
    [nav, panel] = useState({ id: 'pages' }),
    [popup, dialog] = useState('')
  const [width, resize] = useState('desktop'),
    [preview, view] = useState(false),
    [date, onDate] = useState(''),
    [drawer, toggle] = useState(false)
  const [draft, propose] = useState(null),
    [prompt, write] = useState(''),
    [thinking, wait] = useState(false),
    [error, report] = useState(''),
    [cloud, enable] = useState(false)
  const [versions, saveVersions] = useState(history),
    [status, server] = useState({}),
    [revision, connect] = useState(''),
    [saved, stored] = useState('Saving…'),
    [toast, msg] = useState('')
  const undo = useRef([]),
    redo = useRef([]),
    last = useRef({}),
    drag = useRef(null),
    pad = useRef(),
    side = useRef(),
    timer = useRef(),
    check = useRef(),
    request = useRef(0),
    auto = useRef(0)
  const page = find(site.pages, pid) || site.pages[0],
    doc = draft?.site || site,
    displayed = find(doc.pages, draft?.pageId) || page,
    day = (preview && date) || localDay()
  const section = find(page.sections, nav.sid)
  function notify(message) {
    clearTimeout(timer.current)
    msg(message)
    timer.current = setTimeout(() => msg(''), 4600)
  }
  function confirm(title, task) {
    check.current = { title, task }
    dialog('confirm')
  }
  const close = () => dialog('')
  useEffect(() => {
    if (location.hostname === '127.0.0.1')
      api('status')
        .then(server)
        .catch(() => {})
  }, [])
  useEffect(() => {
    const n = ++auto.current
    stored('Saving…')
    local('project', site)
      .then(() => {
        if (auto.current === n) stored('Saved locally')
      })
      .catch(() => {
        if (auto.current === n) stored('Save failed · export a copy')
      })
  }, [site])
  useEffect(() => {
    document.title = site.name + ' · Foldmark'
  }, [site.name])
  useEffect(() => {
    if (side.current) side.current.scrollTop = 0
  }, [nav.id, nav.sid, nav.cid, nav.iid, nav.aid])
  function show(next) {
    panel(next)
    if (narrow()) toggle(true)
  }
  function reset() {
    request.current++
    wait(false)
    propose(null)
    report('')
    panel({ id: 'pages' })
    toggle(false)
  }
  function go(id) {
    pageTo(id)
    panel({ id: 'pages' })
    toggle(false)
    if (pad.current) pad.current.scrollTop = 0
  }
  function focus(id) {
    requestAnimationFrame(() => {
      const el = pad.current?.querySelector('[data-section="' + id + '"]')
      if (el) el.scrollIntoView({ block: 'nearest' })
    })
  }
  function select(id, scroll = false) {
    show({ id: 'section', sid: id })
    if (scroll) focus(id)
  }
  function update(next, group = '') {
    if (!group || group !== last.current.group || Date.now() - last.current.at > 800)
      undo.current = [...undo.current.slice(-29), site]
    last.current = { group, at: Date.now() }
    redo.current = []
    setSite(next)
  }
  function change(f, group) {
    const data = clone(site)
    f(data)
    update(data, group)
  }
  function rewind(isUndo = true) {
    const a = isUndo ? undo : redo,
      b = isUndo ? redo : undo
    if (!a.current.length) return
    b.current.push(site)
    last.current = {}
    setSite(a.current.pop())
    reset()
  }
  function checkpoint(label = 'Saved version') {
    const v = { site, label, time: new Date().toISOString() }
    const items = [v, ...versions.slice(0, 9)]
    saveVersions(items)
    local('versions', items).catch(() =>
      notify('Could not store history. Download a project copy.'),
    )
  }
  function replace(next, rev = '') {
    const valid = schema.parse(next)
    checkpoint('Previous project')
    connect(rev)
    reset()
    write('')
    setSite(valid)
    pageTo(valid.pages[0].id)
    pad.current.scrollTop = 0
    undo.current = []
    redo.current = []
    last.current = {}
  }
  function handoff() {
    // Only include the selected project. Never copy the surrounding editor DOM or history.
    const project = JSON.stringify(schema.parse(site)).replaceAll('<', '\\u003c')
    const source = document.getElementById('foldmark-code').textContent
    const notices = document.getElementById('licenses').outerHTML
    const file =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Foldmark</title></head><body style="margin:0"><div id="root"></div><script id="initial-site" type="application/json" data-key="' +
      crypto.randomUUID() +
      '">' +
      project +
      '</script>' +
      notices +
      '<script id="foldmark-code">' +
      source +
      '</script></body></html>'
    saveFile('Foldmark-editor.html', file, 'text/html')
    checkpoint('Editor handoff')
    close()
  }
  function download() {
    saveFile('Foldmark-project.json', JSON.stringify(site, null, 2))
    close()
  }
  async function sync() {
    try {
      const data = await api('project', { site, revision }, 'PUT')
      connect(data.revision)
      checkpoint('Written to project')
      notify('Updated the connected file. No public site changed.')
      close()
    } catch (e) {
      notify(e.message)
      close()
    }
  }
  useEffect(() => {
    const keys = (e) => {
      if (popup) return
      if (e.key === 'Escape') {
        if (draft || thinking) reset()
        else if (preview) view(false)
        else if (drawer) toggle(false)
        else panel({ id: 'pages' })
      }
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key === 's') {
        e.preventDefault()
        download()
      }
      if (
        e.key.toLowerCase() === 'z' &&
        !draft &&
        !preview &&
        !e.target.closest('input,textarea,[contenteditable]')
      ) {
        e.preventDefault()
        rewind(!e.shiftKey)
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  const edit = {
    drag,
    drop: (i) => {
      if (drag.current !== null && i !== drag.current)
        change((d) => reorder(find(d.pages, page.id).sections, drag.current, i))
      drag.current = null
    },
    action: (aid) => show({ id: 'action', aid }),
    selected: nav.sid,
    select,
    theme: () => show({ id: 'style' }),
    name: (v) => change((d) => (d.name = v)),
    patch: (id, props) =>
      change((d) => Object.assign(find(find(d.pages, page.id).sections, id), props)),
    item: (sid, cid, iid) => show({ id: 'item', sid, cid, iid }),
    value: (cid, iid, f, v) =>
      change((d) => (find(find(d.collections, cid).items, iid).values[f] = v)),
  }
  const ctx = {
    site,
    page,
    nav,
    day,
    go,
    notify,
    confirm,
    show,
    change,
    replace,
    select,
    checkpoint,
  }
  async function build(p) {
    if (!p.trim() || thinking) return
    const token = ++request.current
    wait(true)
    report('')
    write(p)
    show({ id: 'builder', sid: nav.sid })
    try {
      const context = {
        page: page.id,
        section: nav.sid,
        today: day,
        pages: site.pages.map((x) => ({
          name: x.name,
          id: x.id,
          sections: x.sections.map(({ id, type, title, collection }) => ({
            id,
            type,
            title: short(title),
            collection,
          })),
        })),
        collections: site.collections.map(({ id, name, fields }) => ({ id, name, fields })),
        buttons: site.actions.map(({ id, label }) => ({ id, label })),
      }
      const result = cloud
        ? execute(site, page.id, nav.sid, (await api('plan', { prompt: p, context })).ops)
        : plan(site, page.id, nav.sid, p)
      if (token !== request.current) return
      propose(result)
      if (result.sectionId) focus(result.sectionId)
      else pad.current.scrollTop = 0
    } catch (e) {
      if (token === request.current) report(e.message)
    } finally {
      if (token === request.current) wait(false)
    }
  }
  function apply() {
    update(draft.site)
    pageTo(draft.pageId)
    propose(null)
    write('')
    last.current = {}
    const sec = find(find(draft.site.pages, draft.pageId).sections, draft.sectionId)
    if (sec?.collection) show({ id: 'collection', cid: sec.collection, sid: sec.id })
    else if (sec) select(sec.id, true)
    else show({ id: 'pages' })
    notify('Changes applied to your draft. Undo anytime.')
  }
  const locked = thinking || !!draft
  function builder(big) {
    return (
      <div className={'command ' + (big ? 'expanded' : '')}>
        <div className="row">
          <I n="builder" size={17} />
          <b>Builder</b>
          {!big && (
            <Btn
              i="right"
              label="Open builder"
              onClick={() => show({ id: 'builder', sid: nav.sid })}
            />
          )}
        </div>
        <textarea
          aria-label="Build request"
          value={prompt}
          rows={big ? 4 : 2}
          onChange={(e) => write(e.target.value)}
          placeholder={big ? 'Describe the change…' : 'What would you like to change?'}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              build(prompt)
            }
          }}
        />
        <div className="row between">
          <button className="linkbtn" onClick={() => show({ id: 'builder', sid: nav.sid })}>
            {big ? (cloud ? 'Connected model' : 'Local commands') : 'Try an example'}
          </button>
          <Btn
            className="primary"
            disabled={!prompt.trim() || thinking}
            label="Preview changes"
            i="send"
            onClick={() => build(prompt)}
          />
        </div>
      </div>
    )
  }
  const tabs = ['pages', 'content', 'style'].includes(nav.id)
  function pageList() {
    return (
      <>
        <div className="grouphead">
          <h4>Site pages</h4>
          <Btn i="plus" label="New page" onClick={() => dialog('page')} />
        </div>
        {site.pages.map((p) => (
          <div key={p.id}>
            <div className={'pageline ' + (page.id === p.id ? 'current' : '')}>
              <button className="listrow" onClick={() => go(p.id)}>
                <I n={p.path === '/' ? 'home' : 'file'} />
                <span>{p.name || 'Untitled'}</span>
              </button>
              {page.id === p.id && (
                <Btn i="settings" label="Page settings" onClick={() => show({ id: 'page' })} />
              )}
            </div>
            {page.id === p.id && (
              <div className="layers">
                {p.sections.map((s, i) => (
                  <button
                    key={s.id}
                    className="listrow layer"
                    draggable
                    onDragStart={(e) => {
                      drag.current = i
                      e.dataTransfer.setData('text/plain', s.id)
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.currentTarget.classList.add('dropbar')
                    }}
                    onDragLeave={(e) => e.currentTarget.classList.remove('dropbar')}
                    onDragEnd={() => {
                      drag.current = null
                      document
                        .querySelectorAll('.dropbar')
                        .forEach((el) => el.classList.remove('dropbar'))
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.currentTarget.classList.remove('dropbar')
                      if (drag.current !== null && drag.current !== i)
                        change((d) => reorder(find(d.pages, p.id).sections, drag.current, i))
                    }}
                    onClick={() => select(s.id, true)}
                  >
                    <I n={s.type} size={15} />
                    <span>{s.type === 'hero' ? 'Hero' : s.title || formats[s.type]}</span>
                    <I n={inactive(s, day) ? 'history' : 'grip'} size={14} />
                  </button>
                ))}
                <button className="listrow plus" onClick={() => show({ id: 'insert' })}>
                  <I n="plus" />
                  Add section
                </button>
              </div>
            )}
          </div>
        ))}
        <div className="rule" />
        <button className="listrow muted" onClick={() => dialog('import')}>
          <I n="upload" />
          Import site
        </button>
        <button className="listrow muted" onClick={() => dialog('history')}>
          <I n="history" />
          History
        </button>
      </>
    )
  }
  return (
    <div className={'studio ' + (drawer ? 'drawer ' : '') + (preview ? 'preview' : '')}>
      <header className="bar">
        <div className="row brand">
          <Btn i="menu" className="mobile" label="Toggle sidebar" onClick={() => toggle(!drawer)} />
          <button
            className="mark"
            disabled={locked}
            onClick={() => dialog('project')}
            aria-label="Project menu"
          >
            <Logo />
            <b>Foldmark</b>
          </button>
          <span className="slash">/</span>
          <button className="projectName" disabled={locked} onClick={() => dialog('project')}>
            <span>{site.name}</span>
            <I n="down" size={13} />
          </button>
        </div>
        <div className="devices row">
          {['desktop', 'tablet', 'phone'].map((v) => (
            <Btn
              key={v}
              i={v}
              label={v[0].toUpperCase() + v.slice(1)}
              aria-pressed={width === v}
              onClick={() => resize(v)}
            />
          ))}
        </div>
        <div className="row topactions">
          {!preview && !locked && (
            <>
              <Btn i="undo" label="Undo" disabled={!undo.current.length} onClick={() => rewind()} />
              <Btn
                i="redo"
                label="Redo"
                disabled={!redo.current.length}
                onClick={() => rewind(false)}
              />
              <span className="divider" />
            </>
          )}
          {!locked && (
            <Btn
              i={preview ? 'edit' : 'eye'}
              className="look"
              label={preview ? 'Back to editor' : 'Preview'}
              onClick={() => {
                view(!preview)
                toggle(false)
              }}
            >
              <span>{preview ? 'Edit' : 'Preview'}</span>
            </Btn>
          )}
          {locked ? (
            <Btn className="border" onClick={reset}>
              Discard
            </Btn>
          ) : (
            <Btn className="primary" label="Review" onClick={() => dialog('review')}>
              Review <I n="arrow" size={15} />
            </Btn>
          )}
        </div>
      </header>
      <div className="workspace">
        {!preview && (
          <>
            {drawer && (
              <button className="curtain" aria-label="Show canvas" onClick={() => toggle(false)} />
            )}
            <aside>
              {tabs && (
                <div className="tabs">
                  {Object.keys(label).map((k) => (
                    <button key={k} aria-pressed={nav.id === k} onClick={() => show({ id: k })}>
                      <I n={k} />
                      {label[k]}
                    </button>
                  ))}
                </div>
              )}
              <div ref={side} className="panescroll">
                {nav.id === 'pages' ? (
                  pageList()
                ) : nav.id === 'builder' ? (
                  <>
                    <div className="row panehead">
                      <Btn i="back" label="Back" onClick={reset} />
                      <h2>{draft ? 'Proposed changes' : 'Build a change'}</h2>
                    </div>
                    {draft ? (
                      <>
                        <p>{prompt}</p>
                        <ol>
                          {draft.steps.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                        <p className="hint">
                          The canvas shows the proposed version. Your draft stays unchanged until
                          you apply.
                        </p>
                        <Btn className="primary full" i="check" onClick={apply}>
                          Apply changes
                        </Btn>
                        <Btn className="border full" onClick={() => propose(null)}>
                          Revise request
                        </Btn>
                        <Btn className="full" onClick={reset}>
                          Discard
                        </Btn>
                      </>
                    ) : thinking ? (
                      <p>Preparing a preview…</p>
                    ) : (
                      <>
                        {builder(true)}
                        {error && (
                          <p className="warn" role="alert">
                            {error}
                          </p>
                        )}
                        {status.assistant && (
                          <Check value={cloud} set={enable}>
                            Send my request and page outline to {status.provider} for planning
                          </Check>
                        )}
                        <h4>Try a change</h4>
                        {prompts
                          .filter(
                            (x) =>
                              !x.includes('board members') ||
                              site.collections.some((c) => /board/i.test(c.name)),
                          )
                          .map((p) => (
                            <button className="example" key={p} onClick={() => build(p)}>
                              {p}
                              <I n="arrow" />
                            </button>
                          ))}
                        <p className="hint">
                          Local commands understand sections, lists, fields, buttons and scheduling.
                          Separate steps with a semicolon. You can review the whole plan before
                          applying it.
                        </p>
                      </>
                    )}
                  </>
                ) : (
                  <Inspector key={nav.id + nav.cid + nav.iid + nav.sid} ctx={ctx} />
                )}
              </div>
              {nav.id !== 'builder' && builder(false)}
            </aside>
          </>
        )}
        <div className="stage">
          <div className="subbar row between">
            <div className="row trail">
              <I n={displayed.path === '/' ? 'home' : 'file'} size={14} />
              {displayed.name}
              <span>{displayed.path}</span>
            </div>
            {preview ? (
              <div className="row dated">
                <label>
                  View on{' '}
                  <input
                    aria-label="Preview date"
                    value={day}
                    type="date"
                    onChange={(e) => onDate(e.target.value)}
                  />
                </label>
                {date && <Btn onClick={() => onDate('')}>Today</Btn>}
              </div>
            ) : (
              <div className="row savestate">
                {draft ? (
                  'Preview only'
                ) : (
                  <>
                    <I n={saved.startsWith('Save failed') ? 'warning' : 'check'} size={14} />
                    {saved}
                  </>
                )}
              </div>
            )}
          </div>
          <div
            className="scrollcanvas"
            ref={pad}
            onClick={(e) => {
              if (e.target === pad.current && !locked) panel({ id: 'pages' })
            }}
          >
            <div className={'sheet ' + width}>
              <Site
                key={displayed.id + '-' + (preview || locked)}
                site={doc}
                proposal={locked}
                page={displayed}
                day={day}
                edit={preview || locked ? null : edit}
                go={locked ? () => {} : go}
              />
              {!preview && !locked && (
                <button className="addFoot" onClick={() => show({ id: 'insert' })}>
                  <I n="plus" />
                  Add section
                </button>
              )}
            </div>
          </div>
          {locked && !drawer && (
            <button className="mobile reopen" onClick={() => toggle(true)}>
              Review changes
            </button>
          )}
        </div>
      </div>
      {popup === 'review' && <Review ctx={ctx} close={close} />}
      {popup === 'import' && <Imports close={close} replace={replace} status={status} api={api} />}
      {['page', 'new'].includes(popup) && (
        <NewPage close={close} ctx={ctx} newSite={popup === 'new'} />
      )}
      {popup === 'project' && (
        <Modal title="Your project" close={close}>
          <div className="summary">
            <b>{site.name}</b>
            <p>
              {saved} · {site.pages.length} pages
            </p>
          </div>
          <Btn className="full" i="plus" onClick={() => dialog('new')}>
            New site
          </Btn>
          <Btn className="full" i="folder" onClick={() => dialog('import')}>
            Open or import a site
          </Btn>
          <Btn className="full" i="download" onClick={download}>
            Save project file
          </Btn>
          <Btn className="full" i="copy" onClick={() => dialog('handoff')}>
            Make a handoff copy
          </Btn>
          {revision && (
            <Btn className="full" i="check" onClick={sync}>
              Save to connected project
            </Btn>
          )}
          <Btn className="full" i="history" onClick={() => dialog('history')}>
            Version history
          </Btn>
          <Btn
            className="full"
            i="home"
            onClick={() => confirm('Reopen the garden example?', () => replace(example()))}
          >
            Reopen sample
          </Btn>
          <p>
            Changes are saved in this browser. Keep a project file to continue editing elsewhere.
            Review prepares the public website separately.
          </p>
        </Modal>
      )}
      {popup === 'handoff' && (
        <Modal title="Hand off this editor" close={close}>
          <p>
            Give a teammate a working copy with {site.name} already open. It runs in a browser
            without an account.
          </p>
          <p>
            The file includes this entire draft, including hidden sections, notes and unpublished
            changes. Share it privately. Their edits stay in their copy.
          </p>
          <Btn i="download" className="primary full" onClick={handoff}>
            Download editor copy
          </Btn>
        </Modal>
      )}
      {popup === 'history' && (
        <Modal title="History" close={close}>
          <p>
            Up to ten snapshots stay in this browser. Restoring one keeps your current draft in
            history.
          </p>
          <Btn i="plus" className="border" onClick={() => checkpoint()}>
            Save snapshot
          </Btn>
          {versions.map((v, i) => (
            <div key={i} className="row between history">
              <div>
                <b>{v.site.name}</b>
                <small>
                  {v.label} · {new Date(v.time).toLocaleString()}
                </small>
              </div>
              <Btn
                className="border"
                onClick={() => {
                  replace(v.site)
                  close()
                }}
              >
                Restore
              </Btn>
            </div>
          ))}
        </Modal>
      )}
      {popup === 'confirm' && (
        <Modal title={check.current.title} close={close}>
          <div className="row end">
            <Btn onClick={close}>Cancel</Btn>
            <Btn
              className="primary"
              onClick={() => {
                check.current.task()
                close()
              }}
            >
              Continue
            </Btn>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
async function init() {
  let site, history
  try {
    site = schema.parse(await local('project'))
    history = await local('versions')
  } catch {}
  const seed = document.getElementById('initial-site')
  if (seed && !site) site = schema.parse(JSON.parse(seed.textContent))
  createRoot(document.getElementById('root')).render(
    <Studio initial={site || example()} history={history || []} />,
  )
}
init()
