import { strToU8, zipSync } from 'fflate'
import { schema } from './model.js'
import { isEvent, translationPending } from './events.js'
import { migrationIssues } from './Migration.js'
import { scheduledSnapshot } from './snapshot.js'
export { publicSnapshot } from './snapshot.js'

const builtins = new Set(['park', 'book', 'plants', 'tools'])
const raster = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i
const invisible = /[\s\u0000-\u001f\u007f\\<>"`]|%(?:0d|0a|00)/i
const device = /^(?:aux|prn|nul|con|com\d|lpt\d)(?:\.|$)/i

export function safeImage(value) {
  if (typeof value !== 'string' || value.length > 2400000) return ''
  return builtins.has(value) || raster.test(value) ? value : ''
}

function cleanPath(path) {
  return path === '/' ? path : path.replace(/\/$/, '').normalize('NFC')
}

function outputPath(path) {
  return path === '/' ? 'index.html' : cleanPath(path).slice(1) + '/index.html'
}

// Each live path becomes a directory with its own index.html. Dotted
// filenames are allowed as legacy redirect sources, never as directories.
function validPath(path, legacy = false) {
  if (path === '/') return true
  if (!path.startsWith('/') || path.length > 512 || path !== path.normalize('NFC')) return false
  const parts = cleanPath(path).slice(1).split('/')
  return parts.every((s, i) => {
    if (s.length > 100 || device.test(s) || (i === 0 && /^_redirects$/i.test(s))) return false
    return legacy
      ? /^[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*$/u.test(s)
      : /^[\p{L}\p{N}_-]+$/u.test(s)
  })
}

export function safeLink(value, site) {
  if (typeof value !== 'string') return ''
  const input = value.trim()
  if (!input || input.length > 4096 || invisible.test(input)) return ''
  if (input.startsWith('/')) {
    const path = input.split(/[?#]/)[0]
    if (!validPath(path)) return ''
    const match = site?.pages?.find((page) => cleanPath(page.path) === cleanPath(path))
    return match ? match.path + input.slice(path.length) : ''
  }
  if (/^mailto:[^@/?#]+@[^@/?#]+(?:\?[^#]*)?$/i.test(input)) return input
  if (/^tel:\+?\d[\d().-]*(?:;ext=\d+)?$/i.test(input)) return input
  if (!/^https?:\/\/[^/]/i.test(input)) return ''
  try {
    const url = new URL(input)
    return url.username || url.password ? '' : url.href
  } catch {
    return ''
  }
}

function badDate(value) {
  if (!value) return false
  const date = new Date(value)
  return (
    !/^\d{4}-\d\d-\d\d$/.test(value) ||
    !Number.isFinite(+date) ||
    date.toISOString().slice(0, 10) !== value
  )
}

function localDay() {
  const d = new Date()
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

function slugKey(path) {
  return cleanPath(path).toLowerCase()
}

function redirectTarget(value, site) {
  const url = safeLink(value, site)
  return url.startsWith('/') || url.startsWith('https://') ? url : ''
}

export function audit(site, today = localDay()) {
  const issues = []
  const error = (message, context) => issues.push({ level: 'error', message, ...context })
  const warn = (message, context) => issues.push({ level: 'warning', message, ...context })
  const checked = schema.safeParse(site)
  if (!checked.success) {
    const issue = checked.error.issues[0]
    const [pages, page, sections, , field] = issue.path
    if (pages === 'pages' && sections === 'sections' && ['boxes', 'frames'].includes(field)) {
      error(
        issue.code === 'custom' && field === 'boxes'
          ? issue.message
          : 'Check the size, position and formatting of the elements on this page.',
        { pageId: site.pages[page].id },
      )
    } else error('The project has missing or unsupported fields. Open a valid Foldmark project.')
    return issues
  }
  const migration = migrationIssues(site)
  issues.push(...migration)
  const pendingActions = new Set(migration.map((i) => i.actionId))
  const duplicateIds = (items, label, context) => {
    if (new Set(items.map((item) => item.id)).size !== items.length) {
      error(`Duplicate identifiers in ${label}. Make a new copy of the repeated item.`, context)
    }
  }
  if (site.logo && site.logo !== 'sprout' && !safeImage(site.logo))
    error('Replace the unsupported site logo.')
  if (!site.name.trim()) error('Give your site a name.')
  if (!site.pages.some((p) => p.path === '/')) error('Set one page address to / for your homepage.')
  duplicateIds(site.pages, 'pages')
  duplicateIds(site.collections, 'collections')
  duplicateIds(site.actions, 'actions')
  const paths = new Set()
  const actions = new Set(site.actions.map((a) => a.id))
  const collections = new Map(site.collections.map((c) => [c.id, c]))
  const usages = new Map()
  const linked = new Map()
  const link = (id, ctx) => {
    if (id && !linked.has(id)) linked.set(id, ctx)
  }
  link(site.navAction, {})
  if (site.navAction && !actions.has(site.navAction))
    error('Choose an existing action for the navigation.')

  for (const page of site.pages) {
    const ctx = { pageId: page.id }
    const label = page.name.trim() || page.path
    if (!page.name.trim()) error(`Give the page at ${page.path} a name.`, ctx)
    if (!validPath(page.path)) error(`Give “${label}” a path like /our-work.`, ctx)
    if (paths.has(slugKey(page.path))) error(`Another page uses ${page.path}.`, ctx)
    paths.add(slugKey(page.path))
    if (!page.description.trim()) warn(`Add a search description to “${label}”.`, ctx)
    duplicateIds(page.sections, `“${label}”`, ctx)
    if (
      !page.sections.some(
        (s) => !s.hidden && (!s.start || s.start <= today) && (!s.end || s.end >= today),
      )
    ) {
      warn(`“${label}” has no sections visible today.`, ctx)
    }
    for (const section of page.sections) {
      if (section.hidden) continue
      const ctx = { pageId: page.id, sectionId: section.id }
      const name = section.title.trim() || section.type
      const where = `“${name}” on ${label}`
      if (section.action && !section.frames?.action?.hidden) {
        if (!actions.has(section.action)) error(`Choose a working action for ${where}.`, ctx)
        link(section.action, { ...ctx, elementId: 'action' })
      }
      if (section.type === 'collection') {
        if (!collections.has(section.collection)) error(`Choose a collection for ${where}.`, ctx)
        if (!usages.has(section.collection)) usages.set(section.collection, ctx)
      }
      const imageCtx = { ...ctx, elementId: 'image' }
      if (section.image && !section.frames?.image?.hidden && !safeImage(section.image))
        error(`Replace the unsupported image in ${where}.`, imageCtx)
      for (const box of section.boxes || []) {
        if (section.type === 'faq' || section.frames?.[box.id]?.hidden) continue
        const boxCtx = { ...ctx, elementId: box.id }
        if (box.type === 'text' && /^type your text here\.?$/i.test(box.text?.trim()))
          warn(`Replace the sample text in ${where}.`, boxCtx)
        if (box.type === 'button') {
          if (!actions.has(box.action))
            error(`Connect the button in ${where} to a working action.`, boxCtx)
          link(box.action, boxCtx)
        }
        if (box.type === 'image') {
          if (!box.image) warn(`Choose a photo for the empty image box in ${where}.`, boxCtx)
          else if (!safeImage(box.image))
            error(`Replace the unsupported image in ${where}.`, boxCtx)
          else if (!box.alt?.trim()) warn(`Describe the added image in ${where}.`, boxCtx)
        }
      }
      if (
        badDate(section.start) ||
        badDate(section.end) ||
        (section.start && section.end && section.start > section.end)
      ) {
        error(`Check the start and end dates for ${where}.`, ctx)
      }
      if (
        section.type === 'links' &&
        !section.action &&
        !section.boxes?.some(
          (b) => b.type === 'button' && b.action && !section.frames?.[b.id]?.hidden,
        )
      )
        warn('Add a button to ' + where + ' so visitors know what to do next.', ctx)
      if (section.type === 'photo' && !section.image) warn(`Add a photo to ${where}.`, ctx)
      if (section.image && !section.frames?.image?.hidden && !section.alt.trim())
        warn(`Describe the image in ${where}.`, imageCtx)
      if (section.end && section.end < today)
        warn(`${where} expired on ${section.end} and is hidden.`, ctx)
    }
  }
  for (const c of site.collections) {
    if (!usages.has(c.id)) continue
    for (const item of c.items)
      link(item.action, { ...usages.get(c.id), collectionId: c.id, itemId: item.id })
  }
  for (const a of site.actions) {
    if (!linked.has(a.id)) continue
    const ctx = { ...linked.get(a.id), actionId: a.id }
    const name = a.label.trim() || 'Untitled action'
    if (!a.label.trim()) error('Name this action so visitors know where it goes.', ctx)
    if (badDate(a.until)) error(`Choose a valid closing date for “${name}”.`, ctx)
    const expired = a.until && a.until < today
    if (a.status !== 'closed' && expired)
      warn(`“${name}” closed on ${a.until}. Check the closing message.`, ctx)
    if ((a.status === 'closed' || a.until) && !a.fallback.trim())
      warn(`Add a closed message for “${name}”.`, ctx)
    if (a.status === 'closed') continue
    const url = safeLink(a.url, site)
    if (!url) error(`Connect “${name}” to a valid page or link, or close the action.`, ctx)
    else if (url.startsWith('/') && url.includes('#foldmark-') &&
      !site.pages.find(p=>p.path===url.split('#')[0])?.sections.some(s=>!s.hidden && 'foldmark-'+s.id===url.split('#')[1]))
      error(`Choose a visible section for “${name}”.`, ctx)
    else if (url === site.pages.find((p) => p.id === ctx.pageId)?.path)
      warn(`“${name}” returns to the same page. Check where visitors should go.`, ctx)
    else if (!url.startsWith('/') && !a.checked && !pendingActions.has(a.id))
      warn(`Open “${name}” and confirm the destination works before launch.`, ctx)
  }
  for (const c of site.collections) {
    if (!usages.has(c.id)) continue
    const ctx = { ...usages.get(c.id), collectionId: c.id }
    duplicateIds(c.fields, `${c.name} fields`, ctx)
    duplicateIds(c.items, `${c.name} entries`, ctx)
    const firstText = c.fields.find((f) => f.type === 'text')
    const firstDate = c.fields.find((f) => f.type === 'date')
    const gallery = c.fields.length === 1 && c.fields[0].type === 'image' && c.items.length > 1
    let missingDescriptions = 0
    const events = isEvent(c)
    if (!c.items.length)
      warn(
        `“${c.name}” is empty. Add the first ${events ? 'event' : 'entry'} or hide the section.`,
        ctx,
      )
    if (c.archive && !firstDate)
      warn(`Add a date field to “${c.name}” for automatic archiving.`, ctx)
    for (const [i, item] of c.items.entries()) {
      const row = { ...ctx, itemId: item.id }
      const title = firstText && item.values[firstText.id]?.trim()
      const label = title ? `“${title.slice(0, 65)}” in ${c.name}` : `${c.name} entry ${i + 1}`
      if (!c.fields.some((f) => item.values[f.id]?.trim())) {
        error(`Fill in or remove the empty ${label}.`, row)
        continue
      }
      if (firstText && !title)
        warn(`Add ${firstText.label || 'a name'} for ${label}.`, { ...row, fieldId: firstText.id })
      if (translationPending(c, item)) warn(`Review the translation for ${label}.`, row)
      if (
        events &&
        item.values[firstDate.id] >= today &&
        !item.action &&
        !c.fields.some((f) => f.type === 'link' && item.values[f.id])
      )
        warn(`Check whether ${label} needs a signup link.`, row)
      if (item.action && !actions.has(item.action))
        error(`Choose a working action for ${label}.`, row)
      for (const f of c.fields) {
        const ctx = { ...row, fieldId: f.id }
        const val = item.values[f.id]
        if (!val) {
          if ((c.archive || events) && firstDate === f)
            warn(`${label} has no date and will stay visible.`, ctx)
          continue
        }
        if (f.type === 'date' && badDate(val)) error(`Correct the date for ${label}.`, ctx)
        if (f.type === 'link' && !safeLink(val, site))
          error(`Fix the ${f.label} link for ${label}.`, ctx)
        if (f.type === 'image') {
          if (!safeImage(val)) error(`Replace the unsupported image for ${label}.`, ctx)
          else if (!item.values[f.id + 'Alt']?.trim() && !item.values[firstText?.id]?.trim()) {
            if (gallery) missingDescriptions++
            else warn(`Describe the ${f.label} image for ${label}.`, ctx)
          }
        }
      }
    }
    if (missingDescriptions)
      warn(
        `Review image descriptions in “${c.name}”. ${missingDescriptions} of ${c.items.length} are blank. Leave decorative photos blank.`,
        ctx,
      )
  }
  for (const { from, to } of site.redirects) {
    if (
      !validPath(from, true) ||
      from.trim() !== from ||
      /^\/route-map\.json\/?$/i.test(from) ||
      site.pages.some((p) => slugKey('/' + outputPath(p.path)) === slugKey(from))
    ) {
      error(`Replace “${from}” with an old address such as /classes.html.`)
    }
    if (paths.has(slugKey(from))) error(`The old address ${from} is already in use.`)
    paths.add(slugKey(from))
    if (!redirectTarget(to, site))
      error(`Choose a current page or an HTTPS destination for ${from}.`)
  }
  return issues
}

// A change detector, not a signature. No staff notes or signoff flags
// go into the public revision. Canonical keys survive a JSON round trip.
function digest(value) {
  let a = 2166136261
  let b = 5381
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i)
    a = Math.imul(a ^ ch, 16777619)
    b = (Math.imul(b, 33) ^ ch) >>> 0
  }
  return (a >>> 0).toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

export function releaseId(site) {
  const publicModel = scheduledSnapshot(site)
  return digest(
    JSON.stringify(publicModel, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    ),
  )
}

function stamp(version, page) {
  return `<meta name="foldmark-release" content="${version}-${digest(page.path)}">`
}

export function bundle(site, htmlForPage) {
  const blocker = audit(site).find((issue) => issue.level === 'error')
  if (blocker) throw new Error(blocker.message)
  const files = Object.create(null)
  if (typeof FOLDMARK_FONT_LICENSES === 'string')
    files['font-licenses.txt'] = strToU8(FOLDMARK_FONT_LICENSES)
  const version = releaseId(site)
  const routes = []
  const exported = scheduledSnapshot(site)
  for (const page of exported.pages) {
    const file = outputPath(page.path)
    const html = htmlForPage(exported, page)
    const tag = stamp(version, page)
    const marked = /<head(?:\s[^>]*)?>/i.test(html)
      ? html.replace(/<head(?:\s[^>]*)?>/i, '$&' + tag)
      : tag + html
    files[file] = strToU8(marked)
    routes.push({ path: page.path, file })
  }
  const redirects = site.redirects.map(({ from, to }) => ({ from, to: redirectTarget(to, site) }))
  files['_redirects'] = strToU8(redirects.map(({ from, to }) => `${from} ${to} 301\n`).join(''))
  files['route-map.json'] = strToU8(JSON.stringify({ version, routes, redirects }, null, 2))
  return zipSync(files, { level: 6 })
}

const result = (page, ok, message) => ({ path: page.path, ok, message })
const matchResult = (page, match) =>
  result(
    page,
    match,
    match ? 'Release marker matches.' : 'Release marker is missing or out of date.',
  )

export async function verifyFiles(site, files) {
  const version = releaseId(site)
  const found = new Set()
  for (const file of files) {
    const html = await file.slice(0, 8192).text()
    for (const token of html.matchAll(/<meta name="foldmark-release" content="[a-f0-9-]+">/g)) {
      found.add(token[0])
    }
  }
  return site.pages.map((page) => matchResult(page, found.has(stamp(version, page))))
}

// The marker is placed immediately after <head>. Stop downloading before
// inline fonts and full-size photographs on a long page.
async function readMarker(response, expected) {
  const reader = response.body.getReader()
  const prefix = new Uint8Array(8192)
  let offset = 0
  try {
    while (offset < prefix.length) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value.subarray(0, prefix.length - offset)
      prefix.set(chunk, offset)
      offset += chunk.length
    }
    return new TextDecoder().decode(prefix.subarray(0, offset)).includes(expected)
  } finally {
    await reader.cancel()
  }
}

export async function live(site, url, signal) {
  const base = URL.parse(url)
  if (
    !base ||
    base.protocol !== 'https:' ||
    base.username ||
    base.password ||
    base.port ||
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    !base.hostname.includes('.') ||
    /^[\d.]+$|\.(?:local|localhost|internal)\.?$/i.test(base.hostname)
  ) {
    throw new Error('Enter a public HTTPS origin such as https://example.org.')
  }
  const version = releaseId(site)
  const checks = []
  for (const page of site.pages) {
    signal?.throwIfAborted()
    if (!validPath(page.path)) {
      checks.push(result(page, false, 'Invalid page address.'))
      continue
    }
    try {
      const timeout = AbortSignal.timeout(10000)
      const response = await fetch(new URL(page.path, base), {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
      if (!response.ok) checks.push(result(page, false, `Server returned ${response.status}.`))
      else if (new URL(response.url).origin !== base.origin) {
        checks.push(result(page, false, 'The page redirected to another domain.'))
      } else {
        checks.push(matchResult(page, await readMarker(response, stamp(version, page))))
      }
    } catch {
      signal?.throwIfAborted()
      checks.push(
        result(
          page,
          false,
          'Could not read this page. Check the address or verify saved HTML files.',
        ),
      )
    }
  }
  return checks
}
