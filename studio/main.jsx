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
import { plan, execute, syncEventBanners } from './planner.js'
import { api, local, teamHost, pilot, client } from './store.js'
import { PilotBar, PilotFeedback } from './Pilot.jsx'
import { Workspaces } from './Workspaces.jsx'
import { hostedWorkspace } from './workspace.js'
import { OriginalApp } from './Original.jsx'
import { ClientEntry, ClientBar } from './Client.jsx'
import { sampleTitle, exampleTitle, clientSection, matchesClient } from './pilot.js'
import css from './studio.css'
import chromeCss from './foldmark.css'
import mediumFace from '@fontsource/geist-sans/files/geist-sans-latin-500-normal.woff2'
import { Updates, updatesCss } from './Updates.jsx'
import { SharedPage, cloudCss } from './Cloud.jsx'
import modeCss from './mode.css'
import { Gallery, Tools, makeTools, selection } from './Arrange.jsx'
import { ElementPanel } from './ElementPanel.jsx'
import arrangeCss from './arrange.css'
import panelCss from './panel.css'
import { Welcome, Tour } from './Tour.jsx'
import { visualRun } from './visualAgent.js'
import { captureViews } from './visualCapture.jsx'
import { Views, Progress, VisualReview, visualCss, spacingReview } from './VisualReview.jsx'
import tourCss from './tour.css'
const demo =
  !document.getElementById('initial-site') &&
  (pilot || location.hostname.endsWith('.workers.dev') ||
    location.hostname.endsWith('.pages.dev') ||
    new URLSearchParams(location.search).has('demo'))
const sample = () => {
  const data = example()
  if (demo) {
    data.actions[2].url = '/team'
    data.pages.find((p) => p.path === '/give').sections[0].body =
      'This sample shows where a donation page could go. In your own project, link the Donate button to the service you already use.'
    const last = data.pages.find((p) => p.path === '/team')
    last.sections.unshift({
      ...last.sections[0],
      id: 'joinDemo',
      title: 'Join the garden',
      body: 'This is a practice site. On your own site, you can connect the Join us button to your volunteer form. No message or registration was sent.',
    })
    data.notes = [
      'Eastbank Garden is fictional. Its buttons lead to sample pages. This demo does not collect donations or sign-ups.',
    ]
  }
  return data
}

const label = { pages: 'Pages', content: 'Content', style: 'Theme' }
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
h.textContent =
  publicStyle + css + tourCss + panelCss + arrangeCss + updatesCss + modeCss + cloudCss + visualCss +
  chromeCss + `@font-face{font-family:Fold;src:url(${mediumFace});font-weight:500}`
if (hostedWorkspace) document.body.classList.add('fmHosted')
document.head.append(h)
function Studio({ initial, history, fresh }) {
  const [welcome, greet] = useState(demo && !pilot && location.hash !== '#editor'),
    [hasDraft, rememberDraft] = useState(!fresh || !welcome),
    [step, guide] = useState(0)
  const originalHeading = sampleTitle
  const [practicing, practice] = useState(!!client || (pilot && location.hash !== '#editor'))
  const [downloaded, downloadedSite] = useState(null)
  const [design, setDesign] = useState(false)
  const rootPanel = () => ({ id: design ? 'pages' : 'updates' })
  const [site, setSite] = useState(initial),
    [pid, pageTo] = useState(initial.pages[0].id),
    [nav, panel] = useState(rootPanel),
    [popup, dialog] = useState('')
  const [width, resize] = useState('desktop'),
    [preview, view] = useState(false),
    [date, onDate] = useState(''),
    [drawer, toggle] = useState(false)
  const [draft, propose] = useState(null),
    [prompt, write] = useState(''),
    [thinking, wait] = useState(false),
    [error, report] = useState(''),
    [cloud, enable] = useState(false),
    [code, team] = useState(''),
    [workspaceCode, setWorkspaceCode] = useState(''),
    [small, smallCanvas] = useState(narrow)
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
  const job = useRef()
  const [vision, setVision] = useState(true)
  const [trace, setTrace] = useState(null)
  const [inspect, setInspect] = useState(null)
  useEffect(() => setInspect(null), [site, page.id, nav.sid, nav.id])
  function cancelReview() {
    job.current?.abort()
    request.current++
    setTrace(null)
    setInspect(null)
    wait(false)
  }
  const visionCheck = <Check value={vision} set={setVision}>Review desktop and phone previews</Check>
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
    if (!pilot && (location.hostname === '127.0.0.1' || teamHost))
      api('status')
        .then(server)
        .catch(() => {})
  }, [])
  useEffect(() => {
    if (!hasDraft) return
    const n = ++auto.current
    stored('Saving…')
    local('project', site)
      .then(() => {
        if (auto.current === n) stored('Saved locally')
      })
      .catch(() => {
        if (auto.current === n) stored('Save failed · export a copy')
      })
  }, [site, hasDraft])
  useEffect(() => {
    document.title = client ? client.name + ' · Foldmark' : pilot && practicing ? 'Foldmark · Try a sample update' : welcome ? 'Foldmark · Try the website editor' : site.name + ' · Foldmark'
  }, [site.name, welcome, practicing])
  useEffect(() => {
    if (side.current) side.current.scrollTop = 0
  }, [nav.id, nav.sid, nav.cid, nav.iid, nav.aid, nav.eid, nav.task])
  useEffect(() => {
    const sheet = pad.current?.querySelector('.sheet')
    if (!sheet || !window.ResizeObserver) return
    const ro = new ResizeObserver(([entry]) => smallCanvas(entry.contentRect.width <= 640))
    ro.observe(sheet)
    return () => ro.disconnect()
  }, [welcome])
  function show(next) {
    view(false)
    panel(next)
    if (narrow()) toggle(true)
  }
  function switchMode(next) {
    setDesign(next)
    if (!next) guide(0)
    panel({ id: next ? 'pages' : 'updates' })
    toggle(false)
  }
  function fix(x) {
    if (x.migrationId) return dialog('review')
    if (x.pageId) go(x.pageId)
    if (x.collectionId && x.itemId) show({ id: 'item', cid: x.collectionId, iid: x.itemId })
    else if (x.actionId) show({ id: 'action', aid: x.actionId })
    else if (x.collectionId) show({ id: 'collection', cid: x.collectionId })
    else if (x.sectionId) {
      show(
        x.elementId
          ? { id: 'element', sid: x.sectionId, eid: x.elementId }
          : { id: 'section', sid: x.sectionId },
      )
      focus(x.sectionId)
    } else if (x.pageId && /no sections visible/i.test(x.message || '')) {
      const first = find(site.pages, x.pageId)?.sections[0]
      show(first ? { id: 'section', sid: first.id } : { id: 'insert' })
    } else if (x.pageId) show({ id: 'page' })
    else dialog('review')
  }
  function reset() {
    cancelReview()
    propose(null)
    report('')
    panel(rootPanel())
    toggle(false)
  }
  function go(id, stay = false) {
    pageTo(id)
    panel(rootPanel())
    toggle(false)
    if (!stay && pad.current) pad.current.scrollTop = 0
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
    syncEventBanners(site, next)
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
    view(false)
    guide(0)
    onDate('')
    resize('desktop')
    checkpoint('Previous project')
    connect(rev)
    reset()
    switchMode(false)
    write('')
    setSite(valid)
    if (valid.migration) notify('Draft ready. Select text to edit it, then choose Review to export.')
    pageTo(valid.pages[0].id)
    if (pad.current) pad.current.scrollTop = 0
    undo.current = []
    redo.current = []
    last.current = {}
  }
  function handoff(keepOpen = false) {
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
    saveFile(client ? 'Foldmark-' + client.slug + '.html' : 'Foldmark-editor.html', file, 'text/html')
    checkpoint('Editor handoff')
    if (keepOpen !== true) close()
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
      if (popup || welcome) return
      if (
        design &&
        nav.id === 'element' &&
        !preview &&
        !draft &&
        !thinking &&
        !e.target.closest('input,textarea,select,[contenteditable]')
      ) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault()
          visual.remove()
          return
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 'd') {
          e.preventDefault()
          visual.duplicate()
          return
        }
      }
      if (e.key === 'Escape') {
        if (draft || thinking) reset()
        else if (preview) view(false)
        else if (drawer) toggle(false)
        else panel(rootPanel())
      }
      if (!(e.metaKey || e.ctrlKey)) return
      if (e.key === 's') {
        e.preventDefault()
        if (client && guidedPilot) savePractice()
        else download()
      }
      if (
        e.key.toLowerCase() === 'z' &&
        !thinking &&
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
  const visual = makeTools(
    { site, page, nav, change, day, notify },
    pad,
    panel,
    toggle,
    dialog,
    small,
  )
  const edit = {
    design,
    eid: nav.eid,
    pick: (sid, eid) => {
      const s = find(page.sections, sid)
      const item = selection(site, s, eid)
      if (!design && item?.card && item.type !== 'text' && item.type !== 'image') {
        const c = find(site.collections, s.collection)
        const record = c?.items.find((row) => row.values === item.owner)
        if (record) return show({ id: 'item', sid, cid: c.id, iid: record.id })
      }
      if (!design && (item?.type === 'image' || item?.type === 'button'))
        return show({ id: 'element', sid, eid })
      visual.pick(sid, eid)
    },
    commit: visual.commit,
    boxText: visual.boxText,
    drag,
    drop: (i) => {
      if (drag.current !== null && i !== drag.current)
        change((d) => reorder(find(d.pages, page.id).sections, drag.current, i))
      drag.current = null
    },
    action: (aid) => show({ id: 'action', aid }),
    selected: nav.sid,
    select: (id) => {
      if (design) select(id)
      else panel(rootPanel())
    },
    theme: () => design && show({ id: 'style' }),
    name: (v) => change((d) => (d.name = v), 'inline-name'),
    patch: (id, props) =>
      change(
        (d) => Object.assign(find(find(d.pages, page.id).sections, id), props),
        'inline-' + id + '-' + Object.keys(props)[0],
      ),
    item: (sid, cid, iid, registration = false) =>
      show({ id: 'item', sid, cid, iid, registration }),
    value: (cid, iid, f, v) =>
      change(
        (d) => (find(find(d.collections, cid).items, iid).values[f] = v),
        'inline-' + cid + '-' + iid + '-' + f,
      ),
  }
  const ctx = {
    design,
    switchMode,
    dialog,
    build,
    openBuilder,
    fix,
    status,
    focus,
    workspaceCode,
    setWorkspaceCode,
    visual,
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
    demo,
    pilot,
    guided: step === 3,
    handoff: () => handoff(true),
    finish: () => {
      close()
      guide(0)
      view(false)
      toggle(false)
      go(site.pages[0].id)
      notify(
        step === 3
          ? 'Tour complete. Keep editing, or choose Guide to start again.'
          : 'Back in the editor. Changes save to this browser.',
      )
    },
  }
  function openBuilder() {
    show({ id: 'builder', sid: nav.sid, eid: nav.eid })
  }
  async function checkLayout() {
    if (thinking) return
    cancelReview()
    const token = request.current
    const control = job.current = new AbortController()
    wait(true)
    report('')
    setTrace({phase:'capture'})
    try {
      const views = await captureViews({site, pageId:page.id, sectionId:nav.sid, day, signal:control.signal})
      if (request.current === token) setInspect(views)
    } catch(e) {
      if (request.current === token) report(e.message)
    } finally {
      if (request.current === token) {
        wait(false)
        setTrace(null)
      }
    }
  }
  async function build(p, forceLocal = false, spacing = '') {
    if (!p.trim() || thinking) return
    if (step && (step !== 2 || p !== prompts[3])) guide(0)
    cancelReview()
    const token = request.current
    const {signal} = job.current = new AbortController()
    wait(true)
    report('')
    write(p)
    openBuilder()
    try {
      const context = {
        page: page.id,
        section: nav.sid,
        selectedElement: nav.eid,
        currentText: visual.item?.type !== 'image' ? visual.item?.value?.slice(0, 2500) : undefined,
        layout: visual.item ? visual.frame : section?.layout,
        today: day,
        pages: site.pages.map((x) => ({
          name: x.name,
          id: x.id,
          path: x.path,
          sections: x.sections.map(({ id, type, title, collection, boxes }) => ({
            boxes: boxes?.map((b) => ({ id: b.id, type: b.type, text: short(b.text || '') })),
            id,
            type,
            title: short(title),
            collection,
          })),
        })),
        collections: site.collections.map(({ id, name, fields }) => ({ id, name, fields })),
        buttons: site.actions.map(({ id, label }) => ({ id, label })),
      }
      const online = cloud && !forceLocal
      const result = (online && teamHost && vision) || spacing
        ? await visualRun({
            site, pageId: page.id, sectionId:nav.sid, elementId:nav.eid, day,
            prompt:p, signal, capture:captureViews,
            ask:spacing ? spacingReview(spacing) : (data,signal)=>api('plan', data, 'POST', code, signal),
            progress:next=>{if(token===request.current) setTrace(next)}
          })
        : online ? execute(
            site,
            page.id,
            nav.sid,
            (await api('plan', { prompt: p, context }, 'POST', code, signal)).ops,
            nav.eid,
          )
        : plan(site, page.id, nav.sid, p, nav.eid)
      result.online = online
      if (token !== request.current) return
      propose(result)
      if (result.elementId)
        requestAnimationFrame(() =>
          pad.current
            ?.querySelector(
              '[data-section="' + result.sectionId + '"] [data-frame="' + result.elementId + '"]',
            )
            ?.scrollIntoView({ block: 'nearest' }),
        )
      else if (result.sectionId) focus(result.sectionId)
      else pad.current.scrollTop = 0
    } catch (e) {
      if (token === request.current) {
        if (e.status === 401) {
          enable(false)
          team('')
        }
        report(e.message || 'Please try a smaller change.')
      }
    } finally {
      if (token === request.current) { wait(false); setTrace(null) }
    }
  }
  function apply() {
    update(draft.site)
    pageTo(draft.pageId)
    propose(null)
    write('')
    last.current = {}
    if (step === 2 && prompt === prompts[3]) {
      visit(draft.site)
      return
    }
    const sec = find(find(draft.site.pages, draft.pageId).sections, draft.sectionId)
    if (sec && draft.elementId) {
      visual.pick(sec.id, draft.elementId)
      requestAnimationFrame(() =>
        pad.current
          ?.querySelector('[data-section="' + sec.id + '"] [data-key="' + draft.elementId + '"]')
          ?.scrollIntoView({ block: 'nearest' }),
      )
    } else if (sec?.collection)
      show({ id: 'collection', cid: sec.collection, sid: sec.id, editFields: true })
    else if (sec) select(sec.id, true)
    else show(rootPanel())
    notify('Changes applied to your draft. Undo anytime.')
  }
  function openEditor() {
    if (location.hash !== '#editor') window.history.pushState(null, '', '#editor')
    rememberDraft(true)
    greet(false)
  }
  function showLanding() {
    reset()
    close()
    guide(0)
    view(false)
    onDate('')
    write('')
    team('')
    setWorkspaceCode('')
    enable(false)
    msg('')
    greet(true)
  }
  function backHome() {
    if (client) return window.location.assign(location.pathname + location.search)
    if (new URLSearchParams(location.search).has('studio')) return window.location.assign(location.pathname+'?import=1')
    if (pilot) return window.location.assign(location.pathname)
    window.history.pushState(null, '', location.pathname + location.search)
    showLanding()
  }
  useEffect(() => {
    if (!demo || pilot) return
    function navigate() {
      if (location.hash === '#editor') openEditor()
      else showLanding()
    }
    window.addEventListener('popstate', navigate)
    return () => window.removeEventListener('popstate', navigate)
  }, [])
  function startTour() {
    if (client) return
    practice(false)
    if (hasDraft) replace(sample())
    if (welcome) openEditor()
    switchMode(true)
    guide(1)
  }
  function openGuide() {
    dialog('guide')
  }
  function visit(data) {
    const target =
      data.pages.find((p) => p.path === '/programs') ||
      data.pages.find((p) => p.sections.some((s) => s.collection === programs?.id))
    if (!target) {
      guide(0)
      return
    }
    go(target.id)
    guide(3)
    view(true)
    onDate('')
  }
  function stop() {
    guide(0)
    if (draft) reset()
    view(false)
  }
  function trySearch() {
    const input = pad.current.querySelector('.lookup input')
    if (input) {
      input.value = 'stories'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.scrollIntoView({ block: 'nearest' })
    }
  }
  const programs = site.collections.find((c) => c.name === 'Programs')
  const home = site.pages[0],
    hero = client ? clientSection(site, client) : home.sections.find((s) => s.type === 'hero')
  const locked = thinking || !!draft
  // The exercise uses Studio's real canvas, undo stack, responsive preview
  // and handoff. Expanding the editor keeps the same isolated practice draft.
  const guidedPilot = practicing && !!hero && !locked && !step
  const TaskBar = client ? ClientBar : PilotBar
  function targetHeading() {
    const sections = pad.current?.querySelectorAll('[data-section]') || []
    return [...sections].find(el => el.dataset.section === hero?.id)?.querySelector('h1, h2')
  }
  useEffect(() => {
    if (!client || !guidedPilot) return
    let active = true
    const center = () => {
      if (active) targetHeading()?.scrollIntoView({ block: 'center' })
    }
    const frame = requestAnimationFrame(center)
    const images = Array.from(pad.current?.querySelectorAll('img') || []).filter(img => !img.complete)
    Promise.allSettled([document.fonts?.ready, ...images.map(img => img.decode?.())]).then(center)
    return () => { active = false; cancelAnimationFrame(frame) }
  }, [guidedPilot, preview, hero?.id, width, small])
  function practiceView(phone = false) {
    close()
    go(home.id)
    resize(phone ? 'phone' : 'desktop')
    view(phone)
    onDate('')
    switchMode(false)
    requestAnimationFrame(() => {
      if (!client) targetHeading()?.scrollIntoView({block:'nearest'})
    })
  }
  function explore() {
    practice(false)
    practiceView()
    window.history.replaceState(null, '', '#editor')
    notify('This practice draft stays in this browser. Choose Design to move text or photos.')
  }
  function savePractice() {
    handoff(true)
    downloadedSite(site)
    dialog('feedback')
  }
  function builder(big) {
    return (
      <div className={'command ' + (big ? 'expanded' : '')}>
        <div className="row">
          <I n="builder" size={17} />
          <b>Builder</b>
          {teamHost && (
            <button
              className={'engine ' + (cloud ? 'live' : '')}
              onClick={() => dialog('access')}
              title="Builder settings"
            >
              {cloud ? 'OpenAI on' : 'Team AI'}
            </button>
          )}
          {!big && <Btn i="right" label="Open builder" onClick={() => openBuilder()} />}
        </div>
        <textarea
          aria-label="Build request"
          value={prompt}
          rows={big ? 4 : 2}
          onChange={(e) => write(e.target.value)}
          placeholder={
            cloud
              ? nav.eid
                ? 'What should change here?'
                : 'Describe your change…'
              : nav.eid
                ? 'Try “Make this bigger”'
                : 'What would you like to change?'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              build(prompt)
            }
          }}
        />
        <div className="row between">
          <button className="linkbtn" onClick={() => openBuilder()}>
            {big ? (cloud ? 'OpenAI' : 'Local commands') : 'Try an example'}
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
  const tabs = ['updates', 'pages', 'content', 'style'].includes(nav.id)
  const tabLabels = design ? label : { updates: 'Tasks', pages: 'Pages', content: 'Content' }
  const modeSwitch = (
    <div className="modeSwitch" role="group" aria-label="Editor mode">
      <Btn i="edit" aria-pressed={!design} onClick={() => switchMode(false)}>
        Update
      </Btn>
      <Btn i="style" aria-pressed={design} onClick={() => switchMode(true)}>
        Design
      </Btn>
    </div>
  )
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
            {design && page.id === p.id && (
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
        {!pilot && <button className="listrow muted" onClick={() => dialog('import')}>
          <I n="upload" />
          Import site
        </button>}
        <button className="listrow muted" onClick={() => dialog('history')}>
          <I n="history" />
          History
        </button>
      </>
    )
  }
  if (welcome)
    return (
      <Welcome
        project={hasDraft ? site.name || 'Untitled' : ''}
        start={() => {
          if (!hasDraft) return startTour()
          openEditor()
          openGuide()
        }}
        skip={openEditor}
        create={() => {
          openEditor()
          dialog('new')
        }}
        bring={() => {
          openEditor()
          dialog('import')
        }}
      />
    )
  return (
    <div
      className={
        (step === 1 || guidedPilot ? 'guiding ' : '') +
        (guidedPilot ? 'pilotTask ' : '') +
        'studio ' +
        (design ? 'designMode ' : 'updateMode ') +
        (drawer ? 'drawer ' : '') +
        (preview ? 'preview' : '')
      }
    >
      {guidedPilot ? <TaskBar client={client}
        title={hero.title} atHome={page === home} preview={preview} width={width}
        edit={() => practiceView()} phone={() => practiceView(true)}
        pickTitle={() => {
          const heading = targetHeading()
          if (!heading) return
          heading.scrollIntoView({ block: 'center' })
          heading.focus()
          window.getSelection()?.selectAllChildren(heading)
        }}
        example={() => {
          edit.patch(hero.id, { title: exampleTitle })
          practiceView()
        }}
        canUndo={!!undo.current.length} undo={() => rewind()}
        save={savePractice} home={backHome} feedback={() => dialog('feedback')} explore={explore}
      /> : <header className="bar">
        <div className="row brand">
          {!preview && (
            <Btn
              i="menu"
              className="mobile"
              label="Toggle sidebar"
              onClick={() => toggle(!drawer)}
            />
          )}
          <button
            className={demo ? 'mark toLanding' : 'mark'}
            disabled={!demo && locked}
            onClick={demo ? backHome : () => dialog('project')}
            aria-label={demo ? 'Back to Foldmark home' : 'Project menu'}
            title={demo ? 'Back to Foldmark home' : 'Project menu'}
          >
            <Logo />
            <b>Foldmark</b>
            {demo && (
              <span>
                <I n="back" size={15} /> Home
              </span>
            )}
          </button>
          <span className="slash">/</span>
          <button
            className="projectName"
            aria-label={demo ? 'Project menu' : undefined}
            disabled={locked}
            onClick={() => dialog('project')}
          >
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
                if (!preview && small && width !== 'phone' && window.innerWidth > 640)
                  resize('phone')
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
              Review<span className="exportName"> &amp; export</span> <I n="arrow" size={15} />
            </Btn>
          )}
        </div>
      </header>}
      {step > 0 && (
        <Tour
          step={step}
          stop={stop}
          returnHome={
            !hero || page !== home || preview || locked
              ? () => {
                  reset()
                  view(false)
                  go(home.id)
                  if (!hero) {
                    guide(0)
                    openGuide()
                  }
                }
              : null
          }
          changed={!!hero?.title.trim() && hero.title.trim() !== originalHeading}
          example={() => {
            toggle(false)
            edit.patch(hero.id, { title: 'Grow with us in Brooklyn.' })
            go(home.id)
          }}
          next={() => {
            toggle(false)
            panel(rootPanel())
            guide(2)
          }}
          make={() => {
            if (programs?.search) visit(site)
            else {
              build(prompts[3], true)
              toggle(false)
            }
          }}
          proposing={!!draft}
          apply={apply}
          returnSearch={
            !preview ||
            !programs?.search ||
            !page.sections.some((s) => s.collection === programs.id)
              ? () => {
                  if (programs?.search) visit(site)
                  else {
                    guide(2)
                    view(false)
                  }
                }
              : null
          }
          trySearch={trySearch}
          finish={() => dialog('review')}
        />
      )}
      <div className="workspace">
        {!preview && !guidedPilot && (
          <>
            {drawer && (
              <button className="curtain" aria-label="Show canvas" onClick={() => toggle(false)} />
            )}
            <aside>
              {demo && !locked && (
                <Btn className="mobile full" i="folder" onClick={() => dialog('project')}>
                  Project options
                </Btn>
              )}
              {!locked && modeSwitch}
              {tabs && (
                <div className="tabs">
                  {Object.keys(tabLabels).map((k) => (
                    <button key={k} aria-pressed={nav.id === k} onClick={() => show({ id: k })}>
                      <I n={k === 'updates' ? 'check' : k === 'content' ? 'database' : k} />
                      {tabLabels[k]}
                    </button>
                  ))}
                </div>
              )}
              <div ref={side} className="panescroll">
                {nav.id === 'updates' ? (
                  <Updates key={nav.task} ctx={ctx} />
                ) : nav.id === 'pages' ? (
                  pageList()
                ) : nav.id === 'element' ? (
                  <ElementPanel key={nav.sid + nav.eid} ctx={ctx} />
                ) : nav.id === 'builder' ? (
                  <>
                    <div className="row panehead">
                      <Btn i="back" label="Back" onClick={reset} />
                      <h2>{draft ? 'Proposed changes' : 'Build a change'}</h2>
                    </div>
                    {draft ? (
                      <>
                        {draft.online && <small>Proposed by OpenAI · {status.model}</small>}
                        {!draft.online && draft.visual && <small>Local layout check</small>}
                        <p>{prompt}</p>
                        {draft.visual && <VisualReview result={draft.visual}/>}
                        <ol>
                          {draft.steps.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                        <p className="hint">
                          You’re seeing a preview. Your draft stays unchanged until you apply.
                        </p>
                        <Btn className="mobile border full" i="eye" onClick={() => toggle(false)}>
                          See proposed page
                        </Btn>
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
                      <Progress trace={trace} cancel={cancelReview}/>
                    ) : (
                      <>
                        {builder(true)}
                        {error && (
                          <p className="warn" role="alert">
                            {error}
                          </p>
                        )}
                        {error && /event|registration|shift|workshop|calendar/i.test(prompt) && (
                          <Btn
                            className="border full"
                            onClick={() => show({ id: 'updates', task: 'events' })}
                          >
                            Edit events directly
                          </Btn>
                        )}
                        {status.assistant && !teamHost && (
                          <Check value={cloud} set={enable}>
                            Send my request and page outline to {status.provider} for planning
                          </Check>
                        )}
                        {teamHost && cloud && visionCheck}
                        {teamHost && (
                          <p className="hint">
                            {cloud
                              ? vision ? 'OpenAI reviews the visible text and images on both layouts, then checks its work. Up to three passes.'
                                : 'OpenAI sees the request, selected text and site outline. Check facts before applying.'
                              : 'Local commands use built-in rules. Choose Team AI for natural-language requests.'}
                          </p>
                        )}
                        <div className="vcheck">
                          <Btn className="border full" i="eye" onClick={checkLayout}>Check layout</Btn>
                          <small>See both screen sizes on this device. Nothing is sent.</small>
                          {inspect && <>
                            <Views views={inspect}/>
                            <p>Try different spacing for the {section ? 'selected' : 'first visible'} section.</p>
                            <div className="vtabs">
                              <button onClick={()=>build('Use more compact spacing',true,'tight')}>Compact</button>
                              <button onClick={()=>build('Leave more space around the content',true,'airy')}>Roomy</button>
                            </div>
                            {cloud && <Btn className="primary full" onClick={()=>{
                              setVision(true)
                              write('Improve the layout on desktop and phone. Fix any text overlap and awkward spacing. Keep the wording and links intact.')
                              side.current.scrollTop=0
                            }}>Prepare a visual request</Btn>}
                          </>}
                        </div>
                        <h4>Try a change</h4>
                        {nav.eid && (
                          <button className="example" onClick={() => build('Make this bigger')}>
                            Make this bigger
                            <I n="arrow" />
                          </button>
                        )}
                        {prompts
                          .filter((x) => {
                            if (x === prompts[0])
                              return site.collections.some(
                                (c) =>
                                  /board/i.test(c.name) &&
                                  !c.fields.some((f) => f.label === 'Photo'),
                              )
                            if (x === prompts[1])
                              return !site.pages.some((p) => p.path === '/volunteer')
                            if (x === prompts[2])
                              return (
                                page.sections.some((s) => s.title === 'Events') &&
                                page.sections.some((s) => s.title === 'Programs')
                              )
                            if (x === prompts[3]) return programs && !programs.search
                            if (x === prompts[4])
                              return !site.collections.some((c) => c.name === 'Services')
                            return true
                          })
                          .map((p) => (
                            <button className="example" key={p} onClick={() => build(p)}>
                              {p}
                              <I n="arrow" />
                            </button>
                          ))}
                        <p className="hint">
                          You can change sections, lists, fields, buttons and schedules. Separate
                          steps with a semicolon. You can review the whole plan before applying it.
                        </p>
                      </>
                    )}
                  </>
                ) : (
                  <Inspector key={nav.id + nav.cid + nav.iid + nav.sid} ctx={ctx} />
                )}
              </div>
              {design && nav.id !== 'builder' && builder(false)}
            </aside>
          </>
        )}
        <div className="stage">
          {!guidedPilot && !preview &&
            !locked &&
            (design ? (
              <Tools ctx={ctx} open={() => show(nav)} openBuilder={openBuilder} />
            ) : (
              <div className="updateBar">
                <Btn i="check" className="mobile" onClick={() => show({ id: 'updates' })}>
                  Tasks
                </Btn>
                <span>Click text or a photo to edit. Use Design to move things.</span>
                <Btn className="mobile" i="style" onClick={() => switchMode(true)}>
                  Design
                </Btn>
                <Btn i="builder" className="builderQuick" label="Builder" onClick={openBuilder}>
                  Builder
                </Btn>
              </div>
            ))}
          <div className="subbar row between">
            <div className="row trail">
              <I n={displayed.path === '/' ? 'home' : 'file'} size={14} />
              {displayed.name}
              <span>{displayed.path}</span>
            </div>
            {design && nav.id === 'element' && !preview && !locked && (
              <button
                className="linkbtn reflow"
                title="Restore automatic layout for this section"
                onClick={visual.reflow}
              >
                Auto layout
              </button>
            )}
            {pilot && !guidedPilot && !locked && !step && !preview && (
              <button className="guideBtn" onClick={() => dialog('feedback')}>Feedback</button>
            )}
            {client && hero && !guidedPilot && !locked && !preview && (
              <button className="guideBtn" onClick={() => {practice(true); practiceView()}}>Guided edit</button>
            )}
            {demo && !client && !guidedPilot && !locked && !step && !preview && (
              <button className="guideBtn" onClick={openGuide}>
                Guide
              </button>
            )}
            {guidedPilot && preview ? <span>Phone preview · Nothing is live</span> : preview ? (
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
                    {!client && guidedPilot && saved === 'Saved locally' ? 'Sample · Saved locally' : saved}
                  </>
                )}
              </div>
            )}
          </div>
          <div
            className="scrollcanvas"
            ref={pad}
            onClick={(e) => {
              if (e.target === pad.current && !locked) panel(rootPanel())
            }}
          >
            <div className={'sheet ' + width}>
              <Site
                key={displayed.id + '-' + (preview || locked)}
                site={doc}
                proposal={locked}
                linksOff={!!client}
                page={displayed}
                day={day}
                edit={preview || locked || guidedPilot ? null : edit}
                practiceTitle={guidedPilot && !preview && page === home
                    ? {id: hero.id, set: title => edit.patch(hero.id, {title})} : null}
                go={locked ? () => {} : go}
              />
              {design && !preview && !locked && (
                <button className="addFoot" onClick={() => show({ id: 'insert' })}>
                  <I n="plus" />
                  Add section
                </button>
              )}
            </div>
          </div>
          {locked && !drawer && !step && (
            <button className="mobile reopen" onClick={() => toggle(true)}>
              Review changes
            </button>
          )}
        </div>
      </div>
      {(popup === 'image' || popup === 'replaceImage') && (
        <Gallery
          close={close}
          pick={(src, alt) => visual.imagePick(src, alt, popup === 'replaceImage')}
        />
      )}
      {pilot && popup === 'feedback' && (
        <PilotFeedback client={client} downloaded={downloaded === site} close={close}
          retry={savePractice} explore={explore} home={backHome} />
      )}
      {!pilot && popup === 'access' && (
        <Modal title="Team AI" close={close}>
          <p>
            Describe the result you want. Foldmark can try changes on a copy, review both
            screen sizes and refine the layout. You decide what to apply.
          </p>
          <div className="summary">
            <b>{status.model || 'OpenAI'} · Columbia Software Solutions</b>
            <p>
              OpenAI receives your request, selected text and site outline. Leave out confidential information.
            </p>
            {visionCheck}
            {vision && <p>Up to three requests include images of the draft page as visitors would see it,
              including visible photos, text and list entries. Turn this off for text-only planning.</p>}
          </div>
          {cloud ? (
            <Btn
              className="border full"
              onClick={() => {
                enable(false)
                team('')
                close()
              }}
            >
              Switch to local commands
            </Btn>
          ) : (
            <form
              className="access"
              onSubmit={(e) => {
                e.preventDefault()
                let v = e.currentTarget.elements.passcode.value.trim()
                if (v.length >= 8) {
                  team(v)
                  enable(true)
                  close()
                  openBuilder()
                }
              }}
            >
              <label className="field">
                <span>Team code</span>
                <input
                  autoComplete="off"
                  type="password"
                  name="passcode"
                  required
                  minLength={8}
                  maxLength={128}
                  placeholder="Enter the CSS team code"
                />
              </label>
              <small>
                The code is checked on your first request and stays in this tab until you reload.
              </small>
              <button className="btn primary full" type="submit">
                Use Team AI
              </button>
              <Btn className="full" onClick={close}>
                Continue with local commands
              </Btn>
            </form>
          )}
        </Modal>
      )}
      {popup === 'guide' && (
        <Modal title="Try the guided tour" close={close}>
          <p>
            Work through a sample nonprofit site. You’ll change a headline, add search to two pages,
            test it and save a copy.
          </p>
          <p>
            Starting the tour opens a fresh Eastbank Garden. Your current draft moves to History in
            this browser.
          </p>
          <Btn
            className="primary full"
            onClick={() => {
              close()
              startTour()
            }}
          >
            Start guided tour
          </Btn>
          <Btn className="border full" onClick={() => dialog('import')}>
            Open or import a site
          </Btn>
          <Btn className="full" onClick={close}>
            Keep editing
          </Btn>
        </Modal>
      )}
      {popup === 'review' && <Review ctx={ctx} close={close} />}
      {!pilot && popup === 'import' && <Imports close={close} replace={replace} status={status} api={api} />}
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
          {demo && (
            <>
              <Btn className="full" i="back" onClick={backHome}>
                Back to Foldmark home
              </Btn>
              {!client && <Btn className="full" i="builder" onClick={openGuide}>
                Guided tour
              </Btn>}
            </>
          )}
          {client ? <p>Your {client.name} draft stays in this browser. Nothing goes live.</p> : pilot ? <p>This is a separate practice draft. Go to Foldmark home to start or import your own site.</p> : <>
            <Btn className="full" i="plus" onClick={() => dialog('new')}>New site</Btn>
            <Btn className="full" i="folder" onClick={() => dialog('import')}>Open or import a site</Btn>
          </>}
          <Btn className="full" i="download" onClick={()=>dialog('review')}>
            Review and export website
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
          {!client && <Btn
            className="full"
            i="home"
            onClick={() => confirm('Reopen the garden example?', () => replace(sample()))}
          >
            Reopen sample
          </Btn>}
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
  const query = new URLSearchParams(location.search)
  if (!document.getElementById('initial-site') && (query.has('review') || query.has('live'))) {
    return createRoot(document.getElementById('root')).render(
      <SharedPage reviewToken={query.get('review')} liveToken={query.get('live')} />,
    )
  }
  if (hostedWorkspace) return createRoot(document.getElementById('root')).render(<Workspaces/>)
  const hosted = location.hostname.endsWith('.workers.dev') || location.hostname.endsWith('.pages.dev')
  const standalone = document.getElementById('foldmark-layout')
  const directImport = !query.has('studio') && !query.has('sections') && !query.has('demo') &&
    (client || (!query.has('site') && !pilot && location.hash !== '#editor' && (hosted || query.has('import'))))
  if (standalone || (!document.getElementById('initial-site') && directImport))
    return createRoot(document.getElementById('root')).render(<OriginalApp/>)
  let site, history
  try {
    site = schema.parse(await local('project'))
    history = await local('versions')
  } catch {}
  const seed = document.getElementById('initial-site')
  if (seed && !site) site = schema.parse(JSON.parse(seed.textContent))
  const root = createRoot(document.getElementById('root'))
  if (!seed && query.has('site')) {
    const saved = matchesClient(site, client) ? site : null
    const versions = (history || []).filter(v => matchesClient(v.site, client))
    return root.render(<ClientEntry client={client} saved={saved} history={versions}
      open={(data, versions) => root.render(<Studio initial={data} history={versions} fresh={false} />)}/>)
  }
  root.render(
    <Studio initial={site || sample()} history={history || []} fresh={demo && !site} />,
  )
}
init()
