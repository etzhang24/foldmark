import { blank, block, newAction, schema, uid } from './model.js'
import { safeImage, safeLink } from './release.js'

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

function documentInfo(root, base, name = '') {
  const meta = (key) =>
    text(
      root
        .querySelector(`meta[name="${key}" i],meta[property="${key}" i]`)
        ?.getAttribute('content'),
    )
  const title = content(root.querySelector('title'))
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

function toolsFor(site, doc, paths, photos, budget) {
  function action(label, href) {
    if (!href || href.startsWith('#')) return ''
    const url = urlOf(href, doc.base)
    const path = url && paths.get(url.origin + url.pathname.replace(/\/$/, '') + url.search)
    const dest =
      url && !url.username && !url.password && (path || !url.hostname.endsWith('.invalid'))
        ? safeLink(path || url.href, site)
        : ''
    if (!dest) {
      hint(
        site,
        'Some links could not be imported. Reconnect missing files, registrations and other destinations.',
      )
      return ''
    }
    let a = site.actions.find((a) => a.url === dest)
    if (!a) {
      a = newAction(clipped(label, 110) || url.hostname, dest)
      site.actions.push(a)
    }
    return a.id
  }
  function link(el) {
    return action(
      content(el) || el.getAttribute('aria-label') || el.querySelector('img')?.getAttribute('alt'),
      el.getAttribute('href')?.trim(),
    )
  }
  function picture(el) {
    const src = el?.getAttribute('src') || el?.getAttribute('data-src') || ''
    const name = decode(src.split(/[?#]/)[0].split('/').pop())
    const image = safeImage(photos.get(name) || (/^data:/i.test(src) ? src : ''))
    budget.remaining -= image.length
    if (budget.remaining < 0)
      fail('This site contains too many copies of large photos. Try fewer or smaller images.')
    if (!image && el)
      hint(
        site,
        'Remote and unsupported images were skipped. Choose local JPEG, WebP or PNG files alongside the HTML or replace images in the editor.',
      )
    return { image, alt: clipped(el?.getAttribute('alt')) }
  }
  return { action, link, picture }
}

const titleSelector = 'h1,h2,h3,h4,h5,h6,[itemprop=name],.name,.title,summary,strong,b'
function cardTitle(el) {
  if (!el || !el.matches('article,li,div,section,a,details,figure')) return null
  const title = el.querySelector(titleSelector)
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
  const date =
    (time?.getAttribute('datetime') || time?.getAttribute('content') || '').match(
      /^\d{4}-\d\d-\d\d/,
    )?.[0] || ''
  const copy = el.cloneNode(true)
  copy.querySelector(titleSelector)?.remove()
  if (date) copy.querySelector('time[datetime],[itemprop=startDate]')?.remove()
  copy.querySelector('a[href]')?.remove()
  const details =
    [...copy.querySelectorAll('p,li,dd')].map(content).filter(Boolean).join('\n') || content(copy)
  return { name, details, date, image, alt, action: anchor ? kit.link(anchor) : '' }
}
function cards(site, els, kit, heading, body) {
  const rows = els.map((el) => cardData(el, kit))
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
  if (rows.some((r) => r.details))
    fields.push({
      id: 'details',
      type: 'text',
      label: people ? 'Role and biography' : 'Description',
    })
  if (events) fields.push({ id: 'date', type: 'date', label: 'Date' })
  if (els.some((el) => el.querySelector('img')))
    fields.push({ id: 'photo', type: 'image', label: 'Photo' })
  const items = rows.map((r) => ({
    id: uid(),
    values: { name: r.name, details: r.details, date: r.date, photo: r.image, photoAlt: r.alt },
    action: r.action,
  }))
  return listSection(site, { name, fields, items, body }, events ? 'list' : 'grid')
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
  if (root.querySelector('form,iframe,embed,video,audio,object'))
    hint(
      site,
      'Forms, video, maps and embeds need new links. Check their destinations before release.',
    )
  root
    .querySelectorAll(
      'title,meta,style,script,noscript,base,template,svg,iframe,embed,object,audio,video,form,button,[hidden],[aria-hidden="true"]',
    )
    .forEach((x) => x.remove())
  const nav = [...root.querySelectorAll('nav a[href],header a[href]')]
  for (const a of nav) {
    if (
      !site.navAction &&
      /donat|give|volunteer|book|enroll|join|register|sign.up|contact/i.test(content(a))
    )
      site.navAction = kit.link(a)
  }
  root.querySelectorAll('nav,[role=navigation]').forEach((x) => x.remove())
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
        flush()
        current.title = content(el)
        if (el.matches('h1')) current.type = 'hero'
        const a = el.querySelector('a[href]')
        if (a) addLink(a)
      } else if (el.matches('img')) {
        const picture = kit.picture(el)
        if (picture.image) {
          if (current.image) flush()
          Object.assign(current, picture)
        }
      } else if (el.matches('a[href]') && !el.querySelector('h1,h2,h3,h4,h5,h6')) {
        if (el.querySelector('img')) Object.assign(current, kit.picture(el.querySelector('img')))
        addLink(el)
      } else if (
        el.matches('p,blockquote,address,figcaption,li,dt,dd,time') &&
        !el.querySelector('img,li,h1,h2,h3,h4')
      ) {
        if (content(el) !== content(el.querySelector('a'))) append(content(el))
        for (const a of el.querySelectorAll('a[href]')) addLink(a)
      } else if (el.children.length) visit(el, depth + 1)
      else append(content(el))
    }
  }
  visit(root.querySelector('main,[role=main]') || root)
  flush()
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
  const paths = new Map()
  const pages = docs.map((doc) => prepareRoute(site, doc, paths))
  let size = 0
  const budget = { remaining: maxBytes }
  for (const [i, doc] of docs.entries()) {
    pages[i].sections = extract(site, doc, toolsFor(site, doc, paths, photos, budget))
    if (!pages[i].sections.length)
      hint(site, 'A page had no readable HTML. Check blank pages and add missing content.')
    size += JSON.stringify(pages[i]).length
    if (size > maxBytes) fail('The site is too large. Try fewer images or fewer pages.')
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

export async function importUrl(input) {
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
    /(^\d+(?:\.\d+){3}$|\.local$|\.internal$|\.localhost$)/.test(url.hostname)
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
    fail(
      'This site blocked the request, redirected or did not respond. Try the final address or save the page as HTML and import the file.',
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
  return importSource(html + decoder.decode(), url.href)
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
