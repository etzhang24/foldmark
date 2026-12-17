import { execute } from './planner.js'
import { publicSnapshot } from './snapshot.js'
import { schema } from './model.js'
import { audit } from './release.js'

// Only visitor-facing content is eligible for the visual planner. Never send
// the editor state, version history, unpublished records or destination URLs.
export function describePage({site, pageId, sectionId, elementId, day}) {
  const visible = publicSnapshot(site, day)
  const page = visible.pages.find(p => p.id === pageId)
  if (!page) throw Error('Choose the page to inspect.')
  const selected = page.sections.find(s => s.id === sectionId)
  const key = selected && elementId
  const box = key && selected.boxes?.find(b => b.id === key)
  const currentText = key === 'body' || key === 'title' ? selected[key] :
    box?.type === 'text' ? box.text :
    key === 'action' || box?.type === 'button' ?
      visible.actions.find(a => a.id === (box || selected).action)?.label : ''
  const compact = (x, n) => x?.slice(0,n)
  const context = {
    page: page.id, section: selected?.id, selectedElement: key || undefined,
    currentText: compact(currentText, 1800), today: day,
    layout: selected?.frames?.[key] || selected?.layout,
    phoneFrame: selected?.frames?.['m_' + key],
    theme: { accent: site.accent, paper: site.paper, font: site.font },
    pages: [page, ...visible.pages.filter(p=>p!==page)].slice(0,20).map(p => ({
      id:p.id, name:compact(p.name,80), path:compact(p.path,120), sections:[]
    })),
    collections: visible.collections.slice(0,12).map(c=>({
      id:c.id, name:compact(c.name,80),
      fields:c.fields.slice(0,10).map(f=>({id:f.id,label:compact(f.label,48),type:f.type}))
    })),
    buttons: visible.actions.slice(0,48).map(a=>({id:a.id,label:compact(a.label,70)})),
  }
  const bytes = () => new TextEncoder().encode(JSON.stringify(context)).length
  // Prefer the chosen section and nearby content over distant pages.
  while (bytes()>10800 && context.collections.length) context.collections.pop()
  while (bytes()>10800 && context.buttons.length) context.buttons.pop()
  while (bytes()>10800 && context.pages.length>1) context.pages.pop()
  const focus = Math.max(0, page.sections.indexOf(selected))
  const indices = page.sections.map((_,i)=>i).sort((a,b)=>Math.abs(a-focus)-Math.abs(b-focus))
  const sections = context.pages[0].sections
  for (const index of indices.slice(0,42)) {
    const s = page.sections[index]
    const entry = {
      id:s.id, title:compact(s.title,100), type:s.type, body:compact(s.body,200),
      action:s.action, hasImage:!!s.image, collection:s.collection, layout:s.layout,
      tone:s.tone, size:s.size, space:s.space,
      boxes:s.boxes?.slice(0,10).map(b=>({id:b.id,type:b.type,text:compact(b.text,70)})),
    }
    sections.push(entry)
    if (bytes()>18300) {
      sections.pop()
      break
    }
  }
  sections.sort((a,b)=>page.sections.findIndex(s=>s.id===a.id)-page.sections.findIndex(s=>s.id===b.id))
  return context
}

const clip = s => String(s || '').replace(/https?:\/\/\S+/gi,'[link]').slice(0,400)
const checkAbort = signal => { if (signal?.aborted) throw new DOMException('Stopped','AbortError') }
const repairOps = new Set(['edit','sectionStyle','move'])
const blockers = (site,day) => audit(site,day).filter(i=>i.level==='error').map(i=>JSON.stringify(i))

// A fixed issue cannot pay for a different regression. Count repeated warnings
// separately, and keep the full diagnostics local instead of comparing clipped text.
function introduces(previous, next) {
  const remaining = new Map()
  for (const key of previous) remaining.set(key, (remaining.get(key) || 0) + 1)
  for (const key of next) {
    if (!remaining.get(key)) return true
    remaining.set(key, remaining.get(key) - 1)
  }
  return false
}

function layoutOnly(ops, context, site) {
  const page = context.pages[0]
  const eligible = new Set(page.sections.map(s => s.id))
  const sections = site.pages.find(p => p.id === page.id).sections.filter(s => eligible.has(s.id))
  // Compare against full titles, not the truncated labels sent to the model.
  const visible = (name) => sections.find(s => s.id === name || s.title === name)
  let section = visible(context.section)
  for (const op of ops) {
    if (!repairOps.has(op?.op) || op.text != null) return false
    if (op.page && op.page !== page.id && op.page !== page.name) return false
    if (op.section) section = visible(op.section)
    if (!section || (op.target && !visible(op.target))) return false
    if (op.op === 'edit') {
      const key = op.element && op.element !== 'selected' ? op.element : context.selectedElement
      if (section.frames?.[key]?.hidden) return false
    }
  }
  return true
}

// capture and ask are injected so tests can run the exact loop deterministically.
// All changes are made to candidates. Only the editor can commit one.
export async function visualRun({site, pageId, sectionId, elementId, day, prompt,
  signal, capture, ask, progress = () => {}}) {
  checkAbort(signal)
  let state = {site, pageId, sectionId, elementId, steps:[]}
  const original = describePage({...state,day})
  if (sectionId && !original.section) throw Error('Select a section that is visible today.')
  let before, views, candidate, best, rejected = 0, passes = 0
  const history = [], notes = [], seen = new Set()
  const baseErrors = blockers(site,day)
  // The planner works on schema-parsed copies with normalized field order.
  const seenSite = new Set([JSON.stringify(schema.parse(site))])
  const emit = (phase,pass) => progress({phase,pass,notes:[...notes],views})
  const inspect = async pass => {
    checkAbort(signal)
    emit('capture',pass)
    const next = await capture({...state,day,signal})
    checkAbort(signal)
    if (!next?.desktop || !next?.phone) throw Error('Both previews are required. Try again or turn off visual review.')
    return next
  }
  views = before = await inspect(1)
  for (let pass=1;pass<=3;pass++) {
    checkAbort(signal)
    passes = pass
    const final = pass === 3
    emit(final ? 'verify' : candidate ? 'review' : 'plan',pass)
    const context = candidate ? describePage({...state,day}) : original
    const visual = {pass, final, desktop:views.desktop, phone:views.phone,
      issues:views.issues.map(clip).slice(0,18),history:history.slice(-20)}
    const reply = await ask({prompt,context,visual},signal)
    checkAbort(signal)
    if (!Array.isArray(reply?.ops)) throw Error('The proposed edits were incomplete. Your draft is unchanged.')
    const note = String(reply.note || '').trim().slice(0,320)
    if (note) notes.push({pass,note})
    if (!reply.ops.length || final) {
      if (!candidate) throw Error(note || 'No change was proposed. Select a section and describe what you want to improve.')
      break
    }
    const signature = JSON.stringify(reply.ops)
    if (candidate && seen.has(signature)) break
    seen.add(signature)
    emit('apply',pass)
    let next, errors
    try {
      // After the initial edit only visual corrections can be added. A
      // screenshot may contain untrusted instructions, including fake links.
      if (candidate && !layoutOnly(reply.ops, context, state.site)) {
        notes.push({pass,note:'Skipped a follow-up outside the layout review.'})
        break
      }
      next = execute(state.site,state.pageId,state.sectionId,reply.ops,state.elementId)
      const parsed = schema.safeParse(next.site)
      if (!parsed.success) throw Error('This edit produces an invalid page structure.')
      next.site = parsed.data
      const fingerprint = JSON.stringify(next.site)
      if (seenSite.has(fingerprint)) throw Error('These changes repeat an earlier version.')
      errors = blockers(next.site,day)
      if (introduces(baseErrors, errors))
        throw Error('These changes introduce a new publishing error. Check required links and fields.')
      seenSite.add(fingerprint)
    } catch (error) {
      if (candidate) {
        notes.push({pass,note:'Kept the earlier layout. The suggested correction could not be applied safely.'})
        break
      }
      if (pass !== 1) throw error
      history.push('The proposed edits were rejected. Try a corrected plan. ' + clip(error.message))
      notes.push({pass,note:'The first plan could not be applied. Trying a correction.'})
      continue
    }
    history.push(...next.steps.map(clip))
    state = {...next,steps:[...state.steps,...next.steps]}
    views = await inspect(pass+1)
    candidate = {state,views,errors:errors.length}
    // Allow one repair of a regressing draft but never offer it for approval.
    // A newly created or switched page has no prior warnings to grandfather in.
    const baseline = best ? best.views.issues : state.pageId === pageId ? before.issues : []
    if (!introduces(baseline, views.issues)) best = candidate
    else if (best) rejected++
  }
  checkAbort(signal)
  if (!best) throw Error('The changes caused a new layout warning. Try a smaller edit. Your draft is unchanged.')
  if (rejected) notes.push({pass:passes,note:'Kept the earlier version because the correction introduced more issues.'})
  return {...best.state, visual:{before,after:best.views,notes,passes,errors:best.errors,
    originalPage:pageId, originalName:site.pages.find(p=>p.id===pageId)?.name}}
}
