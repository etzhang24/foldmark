import { blank, block, newAction, schema, uid } from './model.js'
import { safeImage, safeLink } from './release.js'
import { migrationIssues } from './Migration.js'
import { copyPublicPhotos, publicPhotoURL } from './publicPhotos.js'

// The browser reads the source once. Never mount its DOM, follow its links,
// evaluate scripts, or copy source styles or markup into the public site.
const local = 'https://foldmark.invalid/'
const maxHTML = 4_000_000
const maxBytes = 55_000_000
const text = (s) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
const content = (el) => text(el?.textContent)
const decode = (s) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
const hint = (site, note) => {
  if (!site.notes.includes(note)) site.notes.push(note)
}
const fail = (message) => {
  throw new Error(message)
}
const route = (s) =>
  decode(s)
    .split('/')
    .map((x) =>
      x
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}_-]+/gu, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 70),
    )
    .filter(Boolean)
    .join('/')
const urlOf = (href, base = local) => {
  try {
    return new URL(href, base || local)
  } catch {
    return null
  }
}
function clipped(src, length = 200000) {
  return text(src).slice(0, length)
}
function attachNotes(site) {
  hint(
    site,
    'Review the new layout, navigation and links against the original. Only the supplied pages were imported.',
  )
}
function parseHTML(html) {
  if (!html || typeof html !== 'string') fail('Choose a page with readable HTML.')
  if (html.length > maxHTML) fail('Choose an HTML page smaller than 4 MB.')
  // A template in an inactive document also prevents <img>, <iframe>, <link>
  // and custom elements from making requests while the input is parsed.
  const doc = document.implementation.createHTMLDocument('')
  const template = doc.createElement('template')
  template.innerHTML = html
  const root = template.content
  if (root.querySelectorAll('*').length > 30000)
    fail('This page is too complex. Import a smaller section.')
  return root
}

// Saved exports often have no path information beyond a local filename.
// A canonical address is used for links only. Never fetch it or its assets.
export function originalAddress(value) {
  if (!/^https:\/\//i.test(value || '')) return ''
  const url = urlOf(value)
  if (!url || url.username || url.password || url.port ||
      !url.hostname.includes('.') || /(^[\d.]+$|\.(local|internal|localhost|invalid|arpa|lan)$)/i.test(url.hostname))
    return ''
  return safeLink(url.origin+url.pathname)
}
function documentInfo(root, base, name = '') {
  const meta = (key) =>
    text(
      root
        .querySelector(`meta[name="${key}" i],meta[property="${key}" i]`)
        ?.getAttribute('content'),
    )
  // Animated headings often pair accessible text with a decorative duplicate.
  root.querySelectorAll('h1 [aria-hidden=true],h2 [aria-hidden=true]').forEach(el => el.remove())
  const title = content(root.querySelector('title'))
  const published = root.querySelector('link[rel=canonical]')?.getAttribute('href') || meta('og:url')
  const original = originalAddress(published)
  const site =
    meta('og:site_name') ||
    content(root.querySelector('[rel=home], .site-title, .brand')) ||
    title.split(/ [|–—-] /).pop()
  const heading = name || content(root.querySelector('h1')) || title.split(/ [|–—-] /)[0]
  const color =
    meta('theme-color') ||
    root
      .querySelector('style')
      ?.textContent.match(/--(?:accent|primary|brand)(?:-color)?\s*:\s*(#[0-9a-f]{6})\b/i)?.[1]
  return {
    root,
    base,
    original,
    site,
    name: heading,
    description: meta('description') || meta('og:description'),
    color,
  }
}

function prepareRoute(site, doc, paths) {
  const url = urlOf(doc.base)
  const source = url.pathname
  const slug = !site.pages.length
    ? ''
    : route(source.replace(/(?:^|\/)index\.html?$/i, '').replace(/\.html?$/i, '')) ||
      route(doc.name) ||
      'page'
  let path = '/' + slug
  for (let i = 2; site.pages.some((p) => p.path === path); i++) path = '/' + slug + '-' + i
  const page = {
    id: uid(),
    name: clipped(path === '/' ? 'Home' : doc.name || slug, 120),
    path,
    description: clipped(doc.description),
    sections: [],
  }
  site.pages.push(page)
  const aliases = [
    source,
    source.replace(/(?:^|\/)index\.html?$/i, ''),
    source.replace(/\.html?$/i, ''),
  ]
  for (const alias of aliases) paths.set(url.origin + alias.replace(/\/$/, '') + url.search, path)
  const same =
    source.replace(/(?:\/index\.html?|\/)$/i, '').toLowerCase() === path.replace(/\/$/, '')
  if (!same && source !== '/' && !/^\/index\.html?$/i.test(source) && /^\/[\w./-]+$/.test(source))
    site.redirects.push({ from: source, to: path })
  return page
}

const signup = /sign[ _-]?up|register|registration|volunteer|enroll|\bjoin|rsvp|\bbook(?:ing)?\b/i
const donation = /donat|give\b|giving|contribute|payment|checkout/i
const linkLabel = (el) => {
  const heading = el.querySelector('h2,h3,h4')
  const label = content(heading) || content(el) || el.getAttribute('aria-label') || el.querySelector('img')?.getAttribute('alt') || ''
  return text(label.replace(/[↗→»]+$/u,''))
}
const readable = (el) => {
  // Keep neighboring blocks and visual statistics separated without splitting words.
  const copy = el.cloneNode(true)
  for (const n of copy.querySelectorAll('br,p,div,li,span.block,address,dt,dd')) {
    n.before(' ')
    n.after(' ')
  }
  return content(copy)
}

// Take an inventory before simplifying the page. Compare elements by identity
// rather than URL so that dropping one of two placements remains detectable.
export function calendarSuggestion(input) {
  const calendar = urlOf(input)
  if (calendar?.origin!=='https://calendar.google.com' || calendar.pathname!=='/calendar/embed' ||
      calendar.username || calendar.password || calendar.hash || calendar.searchParams.getAll('src').length!==1) return ''
  const src = calendar.searchParams.get('src')
  if (!/^[a-z0-9_-]{10,160}@group\.calendar\.google\.com$/i.test(src)) return ''
  const link = new URL('https://calendar.google.com/calendar/embed')
  link.searchParams.set('src',src)
  const zone = calendar.searchParams.get('ctz')
  if (zone && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(zone)) link.searchParams.set('ctz',zone)
  return link.href
}

function inventory(site, doc, page) {
  const { root } = doc
  const url = urlOf(doc.base)
  const summary = {
    id: page.id,
    source: clipped((url.origin === urlOf(local).origin ? '' : url.origin) + url.pathname, 2048),
    title: clipped(doc.name || page.name, 180),
    copy: '',
    links: 0,
    photos: 0,
    keptLinks: 0,
    keptPhotos: 0,
  }
  site.migration.pages.push(summary)
  const pending = []
  const kept = new Map(),
    locations = new Map(),
    records = new Map()
  let heading = ''
  function add(el, kind, label, actionId) {
    if (site.migration.checks.length + pending.length >= 5000)
      fail('This import needs more than 5,000 checks. Try a smaller group of pages.')
    const item = { id: uid(), pageId: page.id, kind, label: clipped(label || kind, 180) }
    if (actionId) item.actionId = actionId
    if (kind==='Embed' && el.matches('iframe')) {
      const suggestion = calendarSuggestion(el.getAttribute('src'))
      if (suggestion) item.calendar = suggestion
    }
    pending.push({ item, el })
  }
  root
    .querySelectorAll(
      'title,meta,style,script,noscript,base,template,svg,[hidden],[aria-hidden="true"]',
    )
    .forEach((x) => x.remove())
  const widget = 'form,iframe,embed,object,audio,video,button'
  for (const el of root.querySelectorAll('h1,h2,h3,h4,h5,h6,img,a[href],' + widget)) {
    if (!root.contains(el)) continue
    if (el.matches('h1,h2,h3,h4,h5,h6')) {
      heading = clipped(content(el), 180)
      continue
    }
    locations.set(el, heading)
    if (!el.matches(widget)) continue
    const kind = el.matches('form') ? 'Form' : el.matches('button') ? 'Button' : 'Embed'
    const label =
      el.getAttribute('aria-label') ||
      el.getAttribute('title') ||
      content(el.querySelector('legend,h1,h2,h3,button')) ||
      (kind === 'Button' ? content(el) : '') ||
      heading ||
      kind
    // Exclude menu toggles and other visual controls that Foldmark replaces.
    if (
      kind !== 'Button' ||
      signup.test(label) ||
      donation.test(label) ||
      /contact|apply/i.test(label)
    )
      add(el, kind, label)
    el.remove()
  }
  root.querySelectorAll('input,textarea,select').forEach((el) => el.remove())
  // The header brand is a single design element, even when it uses separate
  // icon and wordmark files. Reuse one mark and the editable site name.
  const brand = [...root.querySelectorAll('header a[href]')].find(a =>
    ['/',doc.base].includes(a.getAttribute('href')) && a.querySelector('img'))
  if (brand) {
    const variants = [...brand.querySelectorAll('img')].filter(img=>
      !img.alt || /logo|wordmark|brand/i.test(img.getAttribute('src') || ''))
    const mark = variants.find(img=>/logo-mark|icon/i.test(img.getAttribute('src') || '')) || variants[0]
    for (const img of variants) if(img!==mark) img.remove()
  }
  const anchors = [...root.querySelectorAll('a[href]')]
  const images = [...root.querySelectorAll('img')]
  summary.links = anchors.length
  summary.photos = images.length
  const main = root.querySelector('main,[role=main]') || root
  summary.copy = clipped(content(main.querySelector('p')) || content(main), 420)
  return {
    kept,
    records,
    finish(sections) {
      const critical = new Set()
      for (const el of anchors) {
        const label = linkLabel(el)
        // Every published page has its own keyboard-accessible skip link.
        // The original is often outside both the main content and navigation.
        if (/^skip (?:directly )?to (?:the )?(?:main )?content$/i.test(label) &&
            el.getAttribute('href')?.startsWith('#') && main.matches?.('main,[role=main]')) {
          summary.keptLinks++
          continue
        }
        const id = kept.get(el)
        if (!id) {
          add(el, 'Link', label || locations.get(el) || 'Missing link')
          continue
        }
        summary.keptLinks++
        const a = site.actions.find((x) => x.id === id)
        if (!a || a.url.startsWith('/') || critical.has(id)) continue
        const purpose = label + ' ' + a.url.split(/[?#]/)[0]
        const kind = donation.test(purpose) ? 'Donation' : signup.test(purpose) ? 'Signup' : ''
        if (kind) {
          add(el, kind, label || a.label, id)
          critical.add(id)
        }
      }
      for (const el of images) {
        if (kept.has(el)) summary.keptPhotos++
        else add(el, 'Photo', el.getAttribute('alt') || locations.get(el) || 'Missing image')
      }
      for (const { el, item } of pending) {
        const record = records.get(el)
        const section =
          record?.section ||
          sections.find((s) => s.title && s.title === locations.get(el)) ||
          sections[0]
        if (section) item.sectionId = section.id
        if (record) item.recordId = record.id
        site.migration.checks.push(item)
      }
    },
  }
}

function toolsFor(site, doc, paths, photos, budget, page) {
  const report = inventory(site, doc, page)
  function action(label, href) {
    if (!href || href === '#') return ''
    if (/^tel:/i.test(href)) href = href.replace(/\s+/g, '')
    let url = urlOf(href, doc.base)
    const path = url && paths.get(url.origin + url.pathname.replace(/\/$/, '') + url.search)
    if (!path && doc.original && url?.origin===urlOf(local).origin && !href.startsWith('#')) {
      const resolved = urlOf(href, doc.original)
      if (resolved?.origin===urlOf(doc.original).origin) {
        url = resolved
        hint(site,'Links to pages outside this copy still use the original website at ' + url.origin + '.')
      }
    }
    // Resolve these after all pages have been built. Never paste untrusted
    // markup IDs into the editor DOM or make up links for missing targets.
    if (path && url.hash && !paths.fragments?.get(path)?.has(decode(url.hash.slice(1)))) return ''
    const dest =
      url && !url.username && !url.password && (path || !url.hostname.endsWith('.invalid'))
        ? safeLink(path ? path + url.hash : url.href, site)
        : ''
    if (!dest) {
      return ''
    }
    const name = clipped(label, 110) || url.hostname || dest
    let a = site.actions.find((a) => a.url === dest && a.label === name)
    if (!a) {
      a = newAction(name, dest)
      site.actions.push(a)
    }
    return a.id
  }
  function link(el) {
    if (report.kept.has(el)) return report.kept.get(el)
    const id = action(linkLabel(el), el.getAttribute('href')?.trim())
    if (id) {
      report.kept.set(el, id)
      const a = site.actions.find(x=>x.id===id)
      if (a.url.startsWith('/') && a.url.includes('#')) paths.pending.push({el, id, page, report})
    }
    return id
  }
  function picture(el) {
    const src = el?.getAttribute('src') || el?.getAttribute('data-src') || ''
    const name = decode(src.split(/[?#]/)[0].split('/').pop())
    // Public pages map the exact <img> node, so two staff photos named
    // portrait.jpg in different directories cannot replace each other.
    const image = safeImage(photos.get(el) || photos.get(name) || (/^data:/i.test(src) ? src : ''))
    budget.remaining -= image.length
    if (budget.remaining < 0)
      fail('This site contains too many copies of large photos. Try fewer or smaller images.')
    if (image && el) report.kept.set(el, true)
    return { image, alt: clipped(el?.getAttribute('alt')) }
  }
  return { action, link, picture, report }
}

const titleSelector = 'h1,h2,h3,h4,h5,h6,[itemprop=name],.name,.title,summary,strong,b'
function cardTitle(el) {
  if (!el || !el.matches('article,li,div,section,a,details,figure')) return null
  let title = el.querySelector(titleSelector)
  // Staff cards commonly use one paragraph for the name and one for the role.
  if (!title && el.matches('li,article') && el.querySelector('img') &&
      el.querySelectorAll(':scope > p').length >= 2) {
    const candidate = el.querySelector(':scope > p')
    if (content(candidate).length <= 90) title = candidate
  }
  if (!title || !content(title) || el.querySelectorAll('a[href]').length > 1) return null
  // Do not collapse entire independent chapters or a set of page sections.
  if (
    el.matches('section,div') &&
    title.matches('h1,h2') &&
    !/card|item|member|person|profile|event|program/i.test(el.className)
  )
    return null
  if (el.querySelectorAll('h1,h2,h3,h4,h5,h6').length > 1) return null
  return title
}
function cardData(el, kit) {
  const name = content(cardTitle(el))
  const anchor = el.matches('a') ? el : el.querySelector('a[href]')
  const img = el.querySelector('img')
  const { image, alt } = kit.picture(img)
  const time = el.querySelector('time[datetime],[itemprop=startDate]')
  const iso = time?.getAttribute('datetime') || time?.getAttribute('content') || ''
  const date = iso.match(/^\d{4}-\d\d-\d\d/)?.[0] || ''
  const clock = iso.match(/[T ](\d\d):(\d\d)(?::[\d.]+)?(Z|[+-]\d\d:?\d\d)?/)
  const location = date ? content(el.querySelector('[itemprop=location],.location')) : ''
  const visibleTime = content(time).match(/\b\d{1,2}(?::\d\d)? *[ap]\.?m\.?|\b\d{1,2}:\d\d/i)?.[0]
  let hour = visibleTime || ''
  if (clock) {
    const [, h, m, zone] = clock
    hour = (+h % 12 || 12) + ':' + m + (+h < 12 ? ' am' : ' pm')
    if (zone) hour += ' UTC' + (zone === 'Z' ? '' : zone)
  }
  const copy = el.cloneNode(true)
  cardTitle(copy)?.remove()
  if (date) copy.querySelector('time[datetime],[itemprop=startDate]')?.remove()
  if (location) copy.querySelector('[itemprop=location],.location')?.remove()
  copy.querySelector('a[href]')?.remove()
  const details =
    [...copy.querySelectorAll('p,li,dd')].map(content).filter(Boolean).join('\n') || content(copy)
  return { name, details, date, hour, location, image, alt, action: anchor ? kit.link(anchor) : '' }
}
function cards(site, els, kit, heading, body) {
  const rows = els.map((el) => cardData(el, kit))
  if (/^(blog|news|latest news|stories|articles)$/i.test(body?.trim()) &&
      els.every(el => el.matches('a[href],article'))) {
    heading = body.trim()
    body = ''
  }
  const kind = [
    heading,
    els[0].className,
    els[0].parentElement?.className,
    els[0].getAttribute('itemtype'),
  ].join(' ')
  const events = rows.some((r) => r.date)
  const people = /staff|team|member|director|person|people|board|leadership/i.test(kind)
  const name =
    heading ||
    (events
      ? 'Events'
      : people
        ? 'Team'
        : /program/i.test(kind)
          ? 'Programs'
          : els[0].matches('details')
            ? 'Questions'
            : 'Directory')
  const fields = [{ id: 'name', type: 'text', label: people ? 'Name' : 'Title' }]
  if (events) {
    fields.push({ id: 'date', type: 'date', label: 'Date' })
    if (rows.some((r) => r.hour)) fields.push({ id: 'time', type: 'text', label: 'Time' })
    if (rows.some((r) => r.location))
      fields.push({ id: 'location', type: 'text', label: 'Location' })
  }
  if (rows.some((r) => r.details))
    fields.push({
      id: 'details',
      type: 'text',
      label: people ? 'Role and biography' : events ? 'Details' : 'Description',
    })
  if (els.some((el) => el.querySelector('img')))
    fields.push({ id: 'photo', type: 'image', label: 'Photo' })
  const items = rows.map((r) => ({
    id: uid(),
    values: {
      name: r.name,
      details: r.details,
      date: r.date,
      time: r.hour,
      location: r.location,
      photo: r.image,
      photoAlt: r.alt,
    },
    action: r.action,
  }))
  const section = listSection(site, { name, fields, items, body }, events ? 'list' : 'grid')
  const list = site.collections.find((c) => c.id === section.collection)
  for (const [i, card] of els.entries()) {
    const record = { section, id: list.items[i].id }
    for (const el of [card, ...card.querySelectorAll('a[href],img')])
      kit.report.records.set(el, record)
  }
  return section
}

// A single link can wrap a whole gallery. Keep one destination on the
// section and one independently replaceable entry for each copied image.
export function photoGallery(site, pictures, name, body, action) {
  const items = pictures
    .filter(({ image }) => image)
    .map(({ image, alt }) => ({
      id: uid(),
      values: { photo: image, photoAlt: alt || '' },
      action: '',
    }))
  if (!items.length) return null
  const fields = [{ id: 'photo', type: 'image', label: 'Photo' }]
  const gallery = listSection(site, { name: name || 'Photos', fields, items, body }, 'grid')
  gallery.action = action
  return gallery
}

function listSection(site, { name, fields, items, body }, layout) {
  const prior = site.collections.find(
    (c) =>
      c.name === name &&
      c.items.length === items.length &&
      c.items.every(
        (it, i) =>
          it.action === items[i].action &&
          JSON.stringify(it.values) === JSON.stringify(items[i].values),
      ),
  )
  if (prior)
    hint(site, 'Matching lists share one collection. An edit to a record updates every copy.')
  const collection = prior || { id: uid(), name, fields, items, archive: false }
  if (!prior) site.collections.push(collection)
  return block('collection', {
    title: name,
    body,
    collection: collection.id,
    layout,
    tone: 'white',
  })
}

// Public directories and schedules often use a table rather than cards.
// Leave anything with merged cells or complex media to the ordinary reader.
function directory(site, table, kit, heading, body) {
  const [head, ...rows] = Array.from(table.rows || [])
  if (
    !head?.cells.length ||
    !rows.length ||
    !head.querySelector('th') ||
    table.querySelector('img, [colspan], [rowspan], table') ||
    rows.some(
      (r) => r.cells.length !== head.cells.length || r.querySelectorAll('a[href]').length > 1,
    )
  )
    return
  const name = heading || content(table.caption) || 'Directory'
  const fields = Array.from(head.cells, (th, i) => ({
    id: 'column' + i,
    label: content(th) || 'Column ' + (i + 1),
    type: rows.every((row) => /^\d{4}-\d\d-\d\d$/.test(content(row.cells[i]))) ? 'date' : 'text',
  }))
  const items = rows.map((row) => {
    const link = row.querySelector('a[href]')
    const values = Object.fromEntries(fields.map((f, i) => [f.id, content(row.cells[i])]))
    return { id: uid(), values, action: link ? kit.link(link) : '' }
  })
  return listSection(site, { name, fields, items, body }, 'list')
}

// Walk the content in reading order. A heading starts a section, a repeated
// sibling pattern becomes one editable collection, and a second CTA or image
// starts another block so the first is never overwritten.
function extract(site, doc, kit) {
  const root = doc.root
  const nav = [...root.querySelectorAll('nav a[href],header a[href],[role=navigation] a[href]')]
  const extras = new Set()
  const mark = root.querySelector('header a[href="/"] img')
  if (mark) {
    const {image} = kit.picture(mark)
    if (image && !site.logo) site.logo = image
    if (image && site.logo !== image) kit.report.kept.delete(mark)
  }
  for (const a of nav) {
    const id = kit.link(a)
    const action = site.actions.find((x) => x.id === id)
    if (!action) continue
    if (
      !site.navAction &&
      (signup.test(action.label) || donation.test(action.label) || /contact/i.test(action.label))
    )
      site.navAction = id
    // Imported pages already appear in Foldmark's navigation.
    else if (id !== site.navAction && (!action.url.startsWith('/') || action.url.includes('#'))) extras.add(id)
  }
  root.querySelectorAll('nav,[role=navigation]').forEach((x) => x.remove())
  const footers = [...root.querySelectorAll('footer,[role=contentinfo]')].filter(
    (f) => !f.parentElement?.closest('footer,[role=contentinfo]'),
  )
  footers.forEach((f) => f.remove())
  const sections = []
  let current = block('text')
  function flush() {
    if (current.title || current.body || current.action || current.image) {
      if (!sections.length && current.title) current.type = 'hero'
      else if (current.image && !current.title && !current.body) current.type = 'photo'
      else if (current.action && !current.body && !current.title) current.type = 'links'
      sections.push(current)
    }
    current = block('text')
  }
  function append(value) {
    if (!value) return
    const next = current.body ? current.body + '\n' + value : value
    if (next.length > 200000) fail('A text section is too long. Split it into smaller sections.')
    current.body = next
  }
  function addLink(a) {
    const id = kit.link(a)
    if (!id) return
    if (current.action === id) return
    if (current.action && !current.image && !current.body && current.type !== 'hero') {
      current.boxes ||= []
      if (!current.boxes.some(b=>b.action===id)) current.boxes.push({id:uid(),type:'button',action:id})
      return
    }
    if (current.action) flush()
    current.action = id
  }
  function visit(parent, depth = 0) {
    if (depth > 100) fail('This page is too deeply nested. Try a smaller section.')
    const nodes = [...parent.childNodes].filter(
      (n) => n.nodeType === 1 || (n.nodeType === 3 && content(n)),
    )
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i]
      if (el.nodeType === 3) {
        append(content(el))
        continue
      }
      if (el.matches('table')) {
        if (current.image || current.action || (current.type === 'hero' && current.body)) flush()
        const table = directory(site, el, kit, current.title, current.body)
        if (table) {
          sections.push(table)
          current = block('text')
          continue
        }
      }
      const title = cardTitle(el)
      if (title) {
        let j = i + 1
        while (
          nodes[j]?.nodeName === el.nodeName &&
          cardTitle(nodes[j])?.nodeName === title.nodeName
        )
          j++
        if (j > i + 1 || el.matches('details')) {
          if (current.image || current.action || (current.type === 'hero' && current.body)) flush()
          sections.push(cards(site, nodes.slice(i, j), kit, current.title, current.body))
          current = block('text')
          i = j - 1
          continue
        }
      }
      if (el.matches('h1,h2,h3,h4,h5,h6')) {
        if (!current.image || current.title || current.action || current.body) flush()
        current.title = content(el)
        if (el.matches('h1')) current.type = 'hero'
        const a = el.querySelector('a[href]')
        if (a) addLink(a)
      } else if (el.matches('img')) {
        const picture = kit.picture(el)
        if (picture.image) {
          if (current.image || (current.title && current.body && el.parentElement?.querySelector('h1,h2'))) flush()
          Object.assign(current, picture)
        }
      } else if (el.matches('a[href]') && !el.querySelector('h1,h2,h3,h4,h5,h6')) {
        const images = [...el.querySelectorAll('img')]
        if (images.length > 1) {
          const pictures = images.map(kit.picture)
          if (pictures.some((p) => p.image)) {
            if (current.image || current.action || current.type === 'hero') flush()
            const gallery = photoGallery(site, pictures, current.title, current.body, kit.link(el))
            sections.push(gallery)
            for (const img of images) kit.report.records.set(img, { section: gallery })
            kit.report.records.set(el, { section: gallery })
            current = block('text')
            continue
          }
        } else if (images.length) {
          const picture = kit.picture(images[0])
          if (picture.image) {
            if (current.image || current.action) flush()
            Object.assign(current, picture)
          }
        }
        addLink(el)
      } else if (
        el.matches('p,blockquote,address,figcaption,li,dt,dd,time') &&
        !el.querySelector('img,li,h1,h2,h3,h4')
      ) {
        if (content(el) !== content(el.querySelector('a'))) append(readable(el))
        for (const a of el.querySelectorAll('a[href]')) addLink(a)
      } else if (el.children.length) visit(el, depth + 1)
      else append(content(el))
    }
  }
  visit(root.querySelector('main,[role=main]') || root)
  flush()
  for (const f of footers) {
    visit(f)
    flush()
  }
  for (const section of sections) {
    extras.delete(section.action)
    for (const box of section.boxes || []) extras.delete(box.action)
  }
  if (extras.size) {
    const [action, ...others] = extras
    sections.push(
      block('links', {
        title: 'More links',
        action,
        boxes: others.map((id) => ({ id: uid(), type: 'button', action: id })),
      }),
    )
  }
  kit.report.finish(sections)
  if (sections.length > 500)
    fail('This page produced over 500 sections. Start with a shorter page.')
  return sections
}

function validated(site) {
  const r = schema.safeParse(site)
  if (!r.success)
    fail(
      'This project has invalid or missing fields. Open a Foldmark project or Site Move Kit draft.',
    )
  const project = r.data
  const checkIds = (rows) => {
    const ids = rows.map((x) => x.id)
    if (new Set(ids).size !== ids.length || ids.some((x) => Object.hasOwn(Object.prototype, x)))
      fail('This project has conflicting IDs. Open an earlier copy.')
  }
  checkIds(project.pages)
  checkIds(project.collections)
  checkIds(project.actions)
  if (project.logo && project.logo !== 'sprout') project.logo = safeImage(project.logo)
  for (const page of project.pages) {
    checkIds(page.sections)
    for (const section of page.sections) {
      section.image = safeImage(section.image)
      for (const box of section.boxes || []) box.image = safeImage(box.image)
    }
  }
  for (const col of project.collections) {
    checkIds(col.fields)
    checkIds(col.items)
    for (const f of col.fields.filter((f) => f.type === 'image'))
      for (const item of col.items)
        if (item.values[f.id]) item.values[f.id] = safeImage(item.values[f.id])
  }
  return project
}

function assemble(docs, photos = new Map(), name = '') {
  if (!docs.length) fail('No readable, public pages were found.')
  if (docs.length > 100) fail('Choose up to 100 pages at a time.')
  const site = blank(clipped(name || docs[0].site || docs[0].name || 'Imported site', 120))
  if (/^#[\da-f]{6}$/i.test(docs[0].color)) site.accent = docs[0].color
  site.pages = []
  site.migration = { pages: [], checks: [] }
  const paths = new Map()
  const pages = docs.map((doc) => prepareRoute(site, doc, paths))
  paths.pending = []
  paths.fragments = new Map()
  for (const [i, doc] of docs.entries()) {
    const targets = new Map()
    const main = doc.root.querySelector('main,[role=main]') || doc.root
    const candidates = [...main.querySelectorAll('[id]')]
    if (main.id) candidates.unshift(main)
    for (const el of candidates) {
      if (el.closest('[hidden],[aria-hidden=true],script,form,template,svg,button,iframe')) continue
      const heading = el.matches('h1,h2,h3,h4,h5,h6') ? el : el.querySelector('h1,h2,h3,h4,h5,h6')
      const title = content(heading)
      if (el===main) targets.set(el.id,{first:true})
      else if (title) targets.set(el.id,{title})
      // Interactive tabs may use a marker without a heading of its own.
      // Keep these pointing to the working original on a public import.
      else if (urlOf(doc.base)?.origin !== urlOf(local).origin)
        targets.set(el.id,{source:true})
    }
    paths.fragments.set(pages[i].path,targets)
  }
  let size = 0
  const budget = { remaining: maxBytes }
  for (const [i, doc] of docs.entries()) {
    pages[i].sections = extract(site, doc, toolsFor(site, doc, paths, photos, budget, pages[i]))
    if (!pages[i].sections.length)
      hint(site, 'A page had no readable HTML. Check blank pages and add missing content.')
    size += JSON.stringify(pages[i]).length
    if (size > maxBytes) fail('The site is too large. Try fewer images or fewer pages.')
  }
  const resolved = new Map()
  for (const {id,page} of paths.pending) {
    const action = site.actions.find(a=>a.id===id)
    if (!resolved.has(id)) {
      const [path, fragment] = action.url.split('#')
      const index = pages.findIndex(p=>p.path===path)
      const target = paths.fragments.get(path)?.get(decode(fragment))
      const destination = pages[index]
      const section = target?.first ? destination.sections[0] :
        destination?.sections.find(s=>s.title && s.title===target?.title)
      if (section) action.url = path + '#foldmark-' + section.id
      else if (destination && urlOf(docs[index].base)?.origin!==urlOf(local).origin) {
        action.url = safeLink(new URL('#'+fragment,docs[index].base).href, site)
        hint(site,'Some interactive sections still link to the original website. Keep that site available until you replace those links.')
      } else action.url = ''
      resolved.set(id,action.url)
    }
    if (!resolved.get(id)) {
      const summary = site.migration.pages.find(s=>s.id===page.id)
      summary.keptLinks--
      site.migration.checks.push({id:uid(),pageId:page.id,kind:'Link',label:action.label})
      action.status='closed'
    }
  }
  if (!pages.some((page) => page.sections.length))
    fail('There was no readable content. Try a saved HTML page or the full migration tool.')
  const used = new Set(pages.map((p) => p.path))
  site.redirects = site.redirects.filter((r) => {
    const key = r.from.replace(/\/$/, '').toLowerCase()
    if (used.has(key)) return false
    used.add(key)
    return true
  })
  attachNotes(site)
  return validated(site)
}

export async function importSource(html, baseURL = '') {
  if (baseURL && urlOf(baseURL)?.protocol !== 'https:')
    fail('Use a public HTTPS address as the base URL.')
  return assemble([documentInfo(parseHTML(html), baseURL || local)])
}

// Only suggest links in the original navigation. Merely seeing a link never
// starts a request. Reconfirm membership on the page we actually import.
function navigationChoices(doc) {
  const base = new URL(doc.base)
  const key = (path) => path.replace(/\/$/, '').replace(/\.html?$/i, '').toLowerCase()
  const seen = new Set(['', '/index', key(base.pathname)])
  const choices = []
  for (const link of doc.root.querySelectorAll('nav a[href],header a[href],[role=navigation] a[href]')) {
    if (
      link.closest('template,noscript,svg,[hidden],[aria-hidden="true"],form') ||
      link.hasAttribute('download')
    ) continue
    const raw = link.getAttribute('href').trim()
    if (!raw || /[?#%\\\x00-\x1f]/.test(raw) || raw.split('/').some((part) => part === '..')) continue
    const url = urlOf(raw, base)
    if (
      !url || url.origin !== base.origin || url.username || url.password ||
      !/^\/[a-z0-9][a-z0-9_-]{0,69}(?:\.html?)?\/?$/i.test(url.pathname)
    ) continue
    const id = key(url.pathname)
    const name = clipped(linkLabel(link), 100)
    if (
      !name || seen.has(id) ||
      /(?:^|[-_/])(?:privacy|cookies?|legal|terms|conditions|polic(?:y|ies)|disclaimer|accessibility|copyright|admin|administrator|dashboard|cms|manage|editor|edit|preview|login|logout|log-in|log-out|sign-in|sign-out|signin|signout|account|auth|password|portal|api|cart|checkout|search|sitemap|download|uploads?|assets?|scripts?|wp|404)(?:$|[-_])/i.test(id) ||
      /\b(?:privacy|cookies?|terms|legal|admin|log ?in|sign ?in|sign ?out|log ?out|download)\b/i.test(name)
    ) continue
    seen.add(id)
    choices.push({ url: url.href, name })
    if (choices.length === 40) break
  }
  return choices
}

async function publicSite(entries, options) {
  const docs = entries.map((entry) => entry.doc)
  if (!options.photos) return assemble(docs)
  const placements = new Map()
  const urls = new Set()
  const capacity = docs.length > 1 && !entries[0].relay ? 120 : 70
  // Preserve route order but give staff portraits priority over archive
  // thumbnails and repeated banners when the project reaches its limit.
  const isTeam = (doc) => /(?:^|[-_ /])(staff|team|people|leadership)(?:$|[-_ ./])/i.test(
    new URL(doc.base).pathname + ' ' + doc.name,
  )
  const priority = [...docs].sort((a, b) => Number(isTeam(b)) - Number(isTeam(a)))
  for (const { root, base } of priority) {
    for (const el of root.querySelectorAll('img')) {
      if (el.closest('form,nav,template,noscript,svg,[hidden],[aria-hidden="true"]')) continue
      const url =
        publicPhotoURL(el.getAttribute('data-src'), base) ||
        publicPhotoURL(el.getAttribute('src'), base)
      if (!url || (urls.size >= capacity && !urls.has(url))) continue
      urls.add(url)
      placements.set(el, url)
    }
  }
  const photos = new Map()
  if (urls.size) {
    const page = new URL(docs[0].base)
    page.search = page.hash = ''
    const files = await copyPublicPhotos([...urls], page.href, entries[0].relay, options.progress, placements.size)
    // Repeated placements consume shared project space, even when fetched once.
    let remaining = 4_600_000
    for (const [el, url] of placements) {
      const data = files.get(url)
      if (data && data.length <= remaining) {
        photos.set(el, data)
        remaining -= data.length
      }
    }
  }
  const site = assemble(docs, photos)
  if (site.migration.pages.some((p) => p.keptPhotos < p.photos))
    hint(site, 'Some photos need review. Add missing photos from your files or mark them to leave out.')
  return site
}

async function readPublicPage(input, api) {
  let address = text(input)
  if (!address) fail('Enter a public website address.')
  if (!address.includes('://')) address = 'https://' + address
  const url = urlOf(address)
  if (
    url?.protocol !== 'https:' ||
    url.password ||
    url.username ||
    url.port ||
    !url.hostname.includes('.') ||
    /^[\d.]+$|\.(?:local|internal|lan|localhost)\.?$/i.test(url.hostname)
  )
    fail('Enter a public HTTPS address without a username, password or port.')
  let response
  try {
    response = await fetch(url.href, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok || !response.body) throw new Error()
  } catch {
    // Only the CSS endpoint reads specifically approved hosts. Never relay
    // credentials, query strings or fragments to it. This is not an open proxy.
    if (api && !url.search) {
      let response
      try {
        response = await api('import', { url: url.origin + url.pathname })
      } catch (error) {
        if ([413,422,429].includes(error.status)) throw error
      }
      const canonical = response?.url && urlOf(response.url)
      if (
        canonical?.protocol === 'https:' &&
        !canonical.username &&
        !canonical.password &&
        !canonical.port &&
        response.html
      )
        return { doc: documentInfo(parseHTML(response.html), canonical.href), relay: api }
    }
    fail(
      'This page can’t be read directly. Save the public page as HTML, then use Choose files to open it with any local photos.',
    )
  }
  if (
    !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type') || '')
  )
    fail('This URL did not return an HTML page.')
  const reader = response.body.getReader(),
    decoder = new TextDecoder()
  let size = 0,
    html = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > maxHTML) {
      await reader.cancel()
      fail('This page is over 4 MB. Try a smaller HTML file.')
    }
    html += decoder.decode(value, { stream: true })
  }
  return { doc: documentInfo(parseHTML(html + decoder.decode()), url.href) }
}

export async function importUrl(input, api, options = {}) {
  const first = await readPublicPage(input, api)
  if (options.discover) options.discover(navigationChoices(first.doc))
  return publicSite([first], options)
}

export async function importPages(firstURL, selectedURLs, api, options = {}) {
  if (!Array.isArray(selectedURLs) || selectedURLs.length > 7)
    fail('Choose up to seven additional pages.')
  const first = await readPublicPage(firstURL, api)
  const choices = navigationChoices(first.doc)
  const selected = new Set(selectedURLs)
  const pages = choices.filter(({ url }) => selected.has(url))
  if (pages.length !== selected.size)
    fail('The navigation has changed. Open the first page again and choose pages from its menu.')

  // Only fetch the approved addresses. A failed page must not turn into
  // a local link to an empty route or prevent importing the other pages.
  const results = await Promise.all(pages.map(async ({ url, name }) => {
    try {
      const entry = await readPublicPage(url, api)
      if (entry.doc.base.replace(/\/$/, '') !== url.replace(/\/$/, '')) return null
      entry.doc.name = name
      return entry
    } catch {
      return null
    }
  }))
  const site = await publicSite([first, ...results.filter(Boolean)], options)
  const skipped = pages.filter((_, i) => !results[i]).map((p) => p.name)
  if (skipped.length)
    hint(site, 'Could not import ' + skipped.join(', ') + '. Check the original links or import saved HTML.')
  options.skipped?.(skipped)
  return site
}

function wordpress(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    fail('Choose a WordPress export without document declarations or external entities.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const channel = doc.querySelector('channel')
  if (!channel || doc.querySelector('parsererror'))
    fail('Choose a WordPress XML export with published posts or pages.')
  const child = (node, key) =>
    [...node.children].find((x) => x.localName === key)?.textContent || ''
  const base = child(channel, 'link') || local
  const docs = []
  for (const item of channel.querySelectorAll('item')) {
    if (
      child(item, 'status') !== 'publish' ||
      !['page', 'post'].includes(child(item, 'post_type')) ||
      child(item, 'post_password')
    )
      continue
    const body = child(item, 'encoded')
    if (!body.trim()) continue
    const name = child(item, 'title')
    const root = parseHTML(body)
    if (name && !root.querySelector('h1')) {
      const h = root.ownerDocument.createElement('h1')
      h.textContent = name
      root.prepend(h)
    }
    const url = urlOf(child(item, 'link') || '/' + route(name), base)
    docs.push(documentInfo(root, url?.href || local, name))
  }
  docs.sort(
    (a, b) => Number(urlOf(b.base).pathname === '/') - Number(urlOf(a.base).pathname === '/'),
  )
  const site = assemble(docs, new Map(), child(channel, 'title'))
  hint(
    site,
    'Only published WordPress pages and posts are included. Check media, shortcodes, permalinks and the homepage.',
  )
  return site
}

// Reconstruct only structural elements and inert text, never original CSS,
// scripts, raw attributes or linked resources from a Site Move Kit layout.
function oldDocument(page, origin, photos) {
  const root = parseHTML('<main></main>')
  const target = root.querySelector('main')
  const make = (tag, value = '') => {
    const e = target.ownerDocument.createElement(tag)
    e.textContent = value
    return e
  }
  const img = (index) => {
    const entry = page.images?.[index]
    const el = make('img')
    const key = uid()
    photos.set(key, entry?.src || '')
    el.setAttribute('src', key)
    el.setAttribute('alt', entry?.alt || '')
    return el
  }
  if (page.template?.tokens?.length && page.copy?.length) {
    const stack = [target]
    for (const { tag, index, closing, attrs } of page.template.tokens) {
      const parent = stack.at(-1)
      if (tag === 'text') parent.append(page.copy[index]?.text || '')
      else if (tag === 'space') parent.append(' ')
      else if (tag === 'img' && !closing) parent.append(img(index))
      else if (
        /^(?:p|div|ul|ol|li|main|h[1-6]|article|section|aside|header|nav|footer|a|span|strong|figure|details|summary|time)$/.test(
          tag,
        )
      ) {
        if (closing) {
          if (stack.length > 1 && parent.localName === tag) stack.pop()
        } else {
          const el = make(tag)
          if (attrs?.class) el.className = attrs.class
          if (tag === 'a') el.setAttribute('href', page.links?.[index]?.url || '')
          if (tag === 'time') el.setAttribute('datetime', attrs?.datetime || '')
          parent.append(el)
          stack.push(el)
        }
      }
    }
  } else {
    target.append(make('h1', page.h1 || page.title), make('p', page.body))
    for (const [i] of (page.images || []).entries()) target.append(img(i))
    for (const a of page.links || []) {
      const el = make('a', a.label)
      el.setAttribute('href', a.url)
      target.append(el)
    }
  }
  return {
    ...documentInfo(root, urlOf(page.path, origin)?.href || local, page.h1 || page.title),
    description: page.description,
  }
}
function migrate(old) {
  if (!Array.isArray(old.pages) || typeof old.origin !== 'string' || old.version !== 1)
    fail('Choose a Foldmark project or Site Move Kit draft.')
  const photos = new Map()
  const keep = old.pages
    .filter((p) => p?.strategy === 'keep')
    .sort((a, b) => Number(b.path === '/') - Number(a.path === '/'))
  const site = assemble(
    keep.map((p) => oldDocument(p, old.origin, photos)),
    photos,
    old.name,
  )
  if (/^#[\da-f]{6}$/i.test(old.color)) site.accent = old.color
  site.font = old.serif ? 'serif' : 'sans'
  for (const p of old.pages.filter((p) => p.strategy === 'redirect')) {
    const dest = site.pages[keep.findIndex((k) => k.path === p.destination)]?.path || p.destination
    site.redirects.push({ from: p.path, to: dest })
  }
  if (old.incomplete || old.savedPage)
    hint(site, 'This is a partial Site Move Kit capture. Check the page inventory before release.')
  hint(
    site,
    'The original layout has been converted to editable sections. Review any old redirects, forms and file links.',
  )
  return validated(site)
}

function readPhoto(file) {
  if (file.size > 1_790_000) return ''
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(safeImage(reader.result))
    reader.onerror = () => reject(Error('An image could not be opened.'))
    reader.readAsDataURL(file)
  })
}

export async function importFiles(input) {
  const files = Array.from(input || [])
  if (files.reduce((sum, f) => sum + f.size, 0) > maxBytes)
    fail('Choose less than 55 MB of files at a time.')
  if (files.length === 1 && /\.json$/i.test(files[0].name)) {
    let site
    try {
      site = JSON.parse(await files[0].text())
    } catch {
      fail('This file does not contain valid JSON. Choose a saved project.')
    }
    if (site?.origin) return migrate(site)
    return validated(site)
  }
  if (files.length === 1 && /\.xml$/i.test(files[0].name)) return wordpress(await files[0].text())
  const pages = files.filter((f) => /\.html?$/i.test(f.name))
  if (!pages.length)
    fail(
      'Choose a Foldmark or Site Move Kit JSON file, a WordPress XML export, or saved HTML pages.',
    )
  pages.sort(
    (a, b) => Number(/^index\.html?$/i.test(b.name)) - Number(/^index\.html?$/i.test(a.name)),
  )
  const photos = new Map(),
    docs = []
  for (const f of files.filter((f) => /\.(?:jpe?g|webp|png)$/i.test(f.name)))
    photos.set(f.name, await readPhoto(f))
  for (const f of pages) {
    const raw = await f.text()
    // A saved editor is a template with one inert JSON payload. Never execute the file.
    const start = raw
      .slice(0, 2048)
      .match(/<script id="initial-site" type="application\/json" data-key="[a-f0-9-]+">/i)
    if (start) {
      if (files.length !== 1) fail('Choose the editable Foldmark copy on its own.')
      const offset = start.index + start[0].length
      const end = raw.indexOf('</script>', offset)
      if (end < 0) fail('This editor copy is incomplete. Try another copy.')
      let project
      try {
        project = JSON.parse(raw.slice(offset, end))
      } catch {
        fail('This editor copy is damaged. Choose another saved copy.')
      }
      return validated(project)
    }
    const root = parseHTML(raw)
    docs.push(documentInfo(root, local + encodeURIComponent(f.name)))
  }
  return assemble(docs, photos)
}

// The reviewer chooses an exact page and confirms the public link themselves.
// No request is sent on their behalf, and no provider code is copied.
export function resolveImport(site, id, fix) {
  const item = site.migration?.checks.find((x) => x.id === id)
  const issue = migrationIssues(site).find((x) => x.migrationId === id)
  if (!item || !issue) fail('That item has already been reviewed.')
  const page = site.pages.find((p) => p.id === item.pageId)
  const owner = page.sections.find((s) => s.id === (fix.sectionId || item.sectionId) && !s.hidden)
  const section = owner || block('text')
  if (issue.actionId) {
    const action = site.actions.find((a) => a.id === issue.actionId)
    // Replacing a destination is explicit and applies to all uses of the same
    // action. Reject a stale review, an unverified link or a protocol downgrade.
    if (fix.replaceFrom !== undefined) {
      const updated = safeLink(fix.url, site)
      if (action.url!==fix.replaceFrom || !fix.verified || !updated.startsWith('https://'))
        fail('Enter and test the new HTTPS destination before replacing this link.')
      action.url = updated
      action.checked = true
      return
    }
    const dest = safeLink(action.url, site)
    if (
      !fix.verified ||
      !dest ||
      action.url !== fix.url ||
      dest.split(/[?#]/)[0] === page.path ||
      (item.kind === 'Form' && !dest.startsWith('https://'))
    )
      fail('Test the current public link before confirming it.')
    action.checked = true
    return
  }
  if (fix.omit) {
    item.omitted = true
    if (owner && typeof fix.body === 'string') owner.body = fix.body
    return
  }
  const collection = site.collections.find((c) => c.id === section.collection)
  const record = collection?.items.find((r) => r.id === item.recordId)
  if (item.kind === 'Photo') {
    const image = safeImage(fix.image)
    const alt = clipped(fix.alt, 240)
    if (!image || !alt) fail('Choose a photo and add a description.')
    if (
      record &&
      !record.values.photo &&
      collection.fields.some((f) => f.id === 'photo' && f.type === 'image')
    ) {
      record.values.photo = image
      record.values.photoAlt = alt
    } else if (collection?.fields.length === 1 && collection.fields[0].type === 'image') {
      const field = collection.fields[0].id
      collection.items.push({ id: uid(), values: { [field]: image, [field + 'Alt']: alt }, action: '' })
    } else if (!section.image && !section.frames?.image?.hidden && !section.collection) {
      section.image = image
      section.alt = alt
    } else {
      section.boxes ||= []
      section.boxes.push({ id: uid(), type: 'image', image, alt, text: '', action: '' })
    }
    site.migration.checks.splice(site.migration.checks.indexOf(item), 1)
  } else {
    const dest = safeLink(fix.url, site)
    const label = clipped(fix.label, 110)
    if (!dest || !label || !fix.verified || dest.split(/[?#]/)[0] === page.path)
      fail('Give this button a name, choose another page or a public link, and test it first.')
    if (item.kind === 'Form' && !dest.startsWith('https://'))
      fail('Use the HTTPS link your form provider gives visitors.')
    const action = newAction(label, dest)
    action.checked = true
    site.actions.push(action)
    item.actionId = action.id
    if (record && !record.action) record.action = action.id
    else if (!section.action && !section.frames?.action?.hidden && !section.collection)
      section.action = action.id
    else {
      section.boxes ||= []
      section.boxes.push({
        id: uid(),
        type: 'button',
        action: action.id,
        image: '',
        text: '',
        alt: '',
      })
    }
  }
  if (!owner) page.sections.push(section)
  item.sectionId = section.id
  if (typeof fix.body === 'string') section.body = fix.body
}
