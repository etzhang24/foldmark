import { strToU8, zipSync } from 'fflate'
import { saveFile } from './data.js'
import { assetCSS, publicAsset } from './preserve.js'

// Archive paths are compiled from safe segments. An imported URL is never a ZIP key.
function pageDirectory(url, n) {
  const parts = new URL(url).pathname.replace(/\/index\.html?$/i, '/').replace(/\.(html?|php|aspx?)$/i, '')
    .split('/').filter(Boolean).slice(0, 6)
    .map(segment => {
      let name = segment
      try { name = decodeURIComponent(segment) } catch {}
      name = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '')
      return /^(aux|prn|con|nul|lpt\d|com\d|assets)$/i.test(name) ? 'page-' + name : name
    }).filter(Boolean)
  return parts.join('/') || 'page-' + n
}

function relative(from, to) {
  const prefix = from.split('/').slice(0, -1)
  const path = to.split('/')
  while (prefix.length && prefix[0] === path[0]) {
    prefix.shift()
    path.shift()
  }
  return '../'.repeat(prefix.length) + path.join('/')
}

function routeKey(url) {
  // Campaign parameters do not change the imported destination. Other queries
  // may select a genuinely different page and must stay on the original site.
  const params = new URLSearchParams(url.search)
  for (const key of [...params.keys()]) {
    if (/^(?:utm_.+|fbclid|gclid)$/i.test(key)) params.delete(key)
  }
  return url.origin + url.pathname.replace(/\/index\.html?$/i, '/').replace(/\/$/, '') + (params.size ? '?' + params : '')
}

export function pageRoutes(pages) {
  const keys = new Map(), files = new Set()
  const paths = pages.map(({ url }, i) => {
    const dir = pageDirectory(url, i + 1)
    let path = i === 0 ? 'index.html' : dir + '/index.html'
    for (let k = 2; files.has(path); k++) path = dir + '-' + k + '/index.html'
    files.add(path)
    const key = routeKey(new URL(url))
    if (!keys.has(key)) keys.set(key, path)
    return path
  })
  return {
    paths,
    href(i, href) {
      if (!href || href.startsWith('#') || /^(mailto|tel):/i.test(href)) return href
      const resolved = publicAsset(href, pages[i].url)
      if (!resolved) return ''
      const url = new URL(resolved)
      const alias = new URL(resolved)
      alias.hostname = url.hostname.startsWith('www.') ? url.hostname.slice(4) : 'www.' + url.hostname
      const target = keys.get(routeKey(url)) || keys.get(routeKey(alias))
      if (!target) return resolved
      if (target === paths[i] && url.hash) return url.hash
      return relative(paths[i], target) + url.hash
    },
  }
}

const maxAsset = 3_000_000, maxTotal = 24_000_000, maxRequests = 150
function binaryExtension(bytes, mime) {
  const mark = String.fromCharCode(...bytes.subarray(0, 12))
  if (mime === 'image/png' && mark.startsWith('\x89PNG\r\n\x1a\n')) return 'png'
  if (mime === 'image/jpeg' && mark.startsWith('\xff\xd8\xff')) return 'jpg'
  if (mime === 'image/gif' && /^GIF8[79]a/.test(mark)) return 'gif'
  if (mime === 'image/webp' && /^RIFF....WEBP/s.test(mark)) return 'webp'
  if (mime === 'image/avif' && /^....ftypavi[fs]/s.test(mark)) return 'avif'
  if (!/^(?:font\/|application\/(?:font-|x-font-|octet-stream))/.test(mime)) return ''
  if (mark.startsWith('wOF2')) return 'woff2'
  if (mark.startsWith('wOFF')) return 'woff'
  if (mark.startsWith('OTTO')) return 'otf'
  if (mark.startsWith('\x00\x01\x00\x00')) return 'ttf'
  return ''
}

async function readAsset(job, signal, spend) {
  const res = await fetch(job.url, {
    mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal,
  })
  const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (!res.ok || !res.body || Number(res.headers.get('content-length')) > maxAsset ||
      (job.sheet ? mime !== 'text/css' : !/^(?:image\/(?:png|jpeg|gif|webp|avif)$|font\/|application\/(?:font-|x-font-|octet-stream))/.test(mime))) {
    await res.body?.cancel()
    return
  }
  const stream = res.body.getReader()
  let count = 0
  const parts = []
  for (;;) {
    const { value, done } = await stream.read()
    if (done) break
    count += value.length
    if (signal.aborted || count > maxAsset || !spend(value.length)) {
      await stream.cancel()
      return
    }
    parts.push(value)
  }
  if (!count) return
  const bytes = new Uint8Array(count)
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  if (job.sheet) {
    const css = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (!/^\s*</.test(css)) return { ext: 'css', css }
  } else {
    // Keep SVG references remote. An arbitrary SVG opened as a document could run scripts.
    const ext = binaryExtension(bytes, mime)
    if (ext) return { ext, bytes }
  }
}

// A stylesheet can pull in more sheets, background images and fonts. Resolve
// dependencies against their original parent *before* moving them into assets/.
export function archiveAssets() {
  const items = new Map(), sheets = [], images = []
  const key = (url, sheet) => (sheet ? 'sheet ' : 'media ') + url.split('#')[0]
  function discover(url, sheet = false, linkedOnly = false) {
    const safe = publicAsset(url, url)
    if (!safe) return ''
    const id = key(safe, sheet)
    if (!items.has(id) && items.size < 5000) {
      const job = { url: safe.split('#')[0], sheet, number: items.size + 1 }
      items.set(id, job)
      if (linkedOnly || (!sheet && /\.svg$/i.test(new URL(safe).pathname))) return safe
      const queue = sheet ? sheets : images
      queue.push(job)
    }
    return safe
  }
  function mapFrom(from) {
    return (url, sheet = false) => {
      const job = items.get(key(url, sheet))
      return job?.path ? relative(from, job.path) + new URL(url).hash : url
    }
  }
  async function collect(files, progress = () => {}) {
    const stop = new AbortController()
    const deadline = setTimeout(() => stop.abort(), 13_000)
    let remaining = maxTotal, requests = 0, local = 0
    const spend = size => (remaining -= size) >= 0
    async function run() {
      while (!stop.signal.aborted && remaining > 0 && requests < maxRequests) {
        const item = sheets.shift() || images.shift()
        if (!item) break
        requests++
        if (requests === 1 || requests % 5 === 0) progress('Checking images and styles · ' + requests + ' of ' + Math.min(items.size, maxRequests))
        try {
          const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(5000)])
          const result = await readAsset(item, signal, spend)
          if (!result || signal.aborted) continue
          if (item.sheet) {
            let expanded = 0
            item.css = assetCSS(result.css, item.url, (url, sheet) => {
              expanded += url.length
              if (expanded > maxAsset) throw Error('This stylesheet contains too many references.')
              return discover(url, sheet)
            })
            if (!item.css && result.css.trim()) continue
            if (!spend(Math.max(0, item.css.length - result.css.length))) continue
          }
          item.path = 'assets/' + item.number + '.' + result.ext
          if (!item.sheet) files[item.path] = [result.bytes, { level: 0 }]
          local++
        } catch {
          // CORS, offline, oversize or unavailable. Keep the original public reference.
        }
      }
    }
    try { await Promise.all(Array.from({ length: 5 }, run)) }
    finally { clearTimeout(deadline) }
    for (const item of items.values()) {
      if (!item.sheet || !item.path) continue
      files[item.path] = strToU8(assetCSS(item.css, item.url, mapFrom(item.path)))
    }
    return { local, external: items.size - local }
  }
  return { discover, mapFrom, collect }
}

function mapResources(doc, base, map) {
  function media(src) {
    if (!src || src.startsWith('#') || src.startsWith('data:')) return src
    const url = publicAsset(src, base)
    return url ? map(url, false) : ''
  }
  for (const el of doc.querySelectorAll('link[rel~="stylesheet"][href],link[rel~="icon"][href]')) {
    const url = publicAsset(el.getAttribute('href'), base)
    if (!url) el.remove()
    else {
      el.setAttribute('href', map(url, el.relList.contains('stylesheet')))
      // Source integrity hashes no longer describe rewritten CSS.
      el.removeAttribute('integrity')
    }
  }
  for (const [selector, attr] of [['img[src],picture source[src]', 'src'], ['video[poster]', 'poster'], ['image[href]', 'href'], ['[background]', 'background']]) {
    for (const el of doc.querySelectorAll(selector)) {
      const value = media(el.getAttribute(attr))
      if (value) el.setAttribute(attr, value)
      else el.removeAttribute(attr)
    }
  }
  for (const el of doc.querySelectorAll('img[srcset],picture source[srcset]')) {
    const result = []
    for (const candidate of el.getAttribute('srcset').split(/,\s+/)) {
      const [url, width] = candidate.trim().split(/\s+/)
      const value = media(url)
      if (value) result.push(value + (width ? ' ' + width : ''))
    }
    if (result.length) el.setAttribute('srcset', result.join(', '))
    else el.removeAttribute('srcset')
  }
  for (const el of doc.querySelectorAll('video[src],audio[src],video source[src],audio source[src]')) {
    const url = publicAsset(el.getAttribute('src'), base)
    if (url) map(url, false, true)
  }
  for (const el of doc.querySelectorAll('style')) el.textContent = assetCSS(el.textContent, base, map)
  for (const el of doc.querySelectorAll('[style]')) el.setAttribute('style', assetCSS(el.getAttribute('style'), base, map))
}

// The parent prepares fresh, sanitized HTML for each page, including reopened
// projects. These additional guards apply even when a ZIP is served standalone.
function staticDocument(page, i, routes) {
  const doc = new DOMParser().parseFromString(page.html, 'text/html')
  const prior = doc.head.querySelector('meta[http-equiv="content-security-policy" i]')?.content
  if (!prior || doc.querySelector('script,iframe,embed,object,base,template')) throw Error('Reimport this page before exporting.')
  for (const el of doc.querySelectorAll('meta[http-equiv],meta[charset],meta[name="referrer" i]')) el.remove()
  const policy = [
    "default-src 'none'", "script-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "object-src 'none'", "frame-src 'none'",
  ]
  for (const type of ['style', 'font', 'img', 'media']) {
    const previous = prior.split(';').find(rule => rule.trim().startsWith(type + '-src '))
    const sources = previous?.trim().split(/\s+/).slice(1).filter(v => v === 'https:' || /^https:\/\/[a-z0-9.*-]+$/i.test(v)) || []
    policy.push(type + "-src 'self' " + (type === 'style' ? "'unsafe-inline'" : 'data:') + ' ' + sources.join(' '))
  }
  const meta = doc.createElement('meta')
  meta.httpEquiv = 'Content-Security-Policy'
  meta.content = policy.join('; ')
  const referrer = doc.createElement('meta')
  referrer.name = 'referrer'
  referrer.content = 'no-referrer'
  const charset = doc.createElement('meta')
  charset.setAttribute('charset', 'utf-8')
  doc.head.prepend(charset, meta, referrer)
  for (const el of doc.querySelectorAll('form,input,select,textarea,button')) {
    el.removeAttribute('action')
    el.removeAttribute('formaction')
    if (el.tagName !== 'FORM') el.setAttribute('disabled', '')
  }
  for (const el of doc.querySelectorAll('a[href],area[href]')) {
    const next = routes.href(i, el.getAttribute('href'))
    if (next) el.setAttribute('href', next)
    else el.removeAttribute('href')
    if (!/^[a-z]+:/i.test(next)) el.removeAttribute('target')
    else el.setAttribute('rel', 'noopener noreferrer')
    el.removeAttribute('ping')
  }
  return doc
}

export async function buildArchive(pages, progress = () => {}) {
  if (!pages?.length || pages.length > 100 || pages.reduce((n, page) => n + page.html.length, 0) > 30_000_000)
    throw Error('Export a smaller group of pages at a time.')
  const files = Object.create(null)
  const routes = pageRoutes(pages)
  const assets = archiveAssets()
  progress('Preparing ' + pages.length + (pages.length === 1 ? ' page' : ' pages'))
  const docs = pages.map((page, i) => {
    const doc = staticDocument(page, i, routes)
    mapResources(doc, page.url, assets.discover)
    return doc
  })
  const counts = await assets.collect(files, progress)
  progress('Packing your website…')
  for (const [i, doc] of docs.entries()) {
    const path = routes.paths[i]
    mapResources(doc, pages[i].url, assets.mapFrom(path))
    files[path] = strToU8('<!doctype html>\n' + doc.documentElement.outerHTML)
  }
  files['README.txt'] = strToU8([
    'Foldmark static website',
    '',
    'Unzip the entire folder and open index.html. For best results preview it on a private static test host over HTTPS. Keep the folder structure intact.',
    '',
    'Pages included', ...routes.paths.map(path => '  ' + path),
    '',
    'Assets copied into this folder: ' + counts.local,
    'Assets left on other servers: ' + counts.external,
    'Some resources may require internet access. Remote styles can also load other resources. Embedded images stay in the HTML. Videos, external SVGs, inaccessible files and large assets can still depend on the original site.',
    '',
    'Before publishing',
    'Confirm you have permission to use the text, design, fonts, photos and other assets. Replace external dependencies with files you control. Check the desktop and mobile layouts and test every destination.',
    'Scripts, interactive embeds and submissions are disabled. Reconnect and verify forms, donations, search, menus, logins, analytics and other live services separately. Links to pages outside this download can still lead to live websites.',
    'Imported pages ask search engines to skip indexing. Remove the robots noindex meta tag only after launch approval. Use a private staging host to restrict who can see your preview.',
    'Keep the editable project separately. Publishing this folder does not update the original site.',
  ].join('\n'))
  return { bytes: zipSync(files, { level: 1 }), ...counts }
}

export async function downloadPages(pages, progress) {
  const { bytes, local, external } = await buildArchive(pages, progress)
  saveFile('Foldmark-site.zip', bytes, 'application/zip')
  return { local, external }
}
