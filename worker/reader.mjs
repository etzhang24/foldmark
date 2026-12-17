import {publicFetch,userAgent} from './publicFetch.mjs'
// Internal page reader for the authenticated workspace Worker. Do not expose this endpoint through a local
// development server. It relies on deployed Workers' global fetch() checking
// the resolved IP at connection time, including after DNS changes.
// https://developers.cloudflare.com/workers/runtime-apis/fetch/#outbound-fetch-ip-protections
const studio = 'https://foldmark.columbia-software-solutions.workers.dev'
const maxHTML = 4_000_000
const encoder = new TextEncoder()
const redirects = new Set([301, 302, 303, 307, 308])

class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function invalid() {
  throw new Problem(400, 'Enter the public website address without login details or private links.')
}
function tooBig() {
  throw new Problem(413, 'This page is over 4 MB. Try a smaller page on the site.')
}
function unreadable() {
  throw new Problem(422, 'We couldn’t read this public page. Try its final address or a saved HTML file.')
}
function busy() {
  throw new Problem(429, 'Too many pages requested. Try again in a minute.')
}

// Isolate counters contain no URLs or content. For cross-isolate enforcement
// at each Cloudflare location, also attach a rate limiter to the binding below.
const counters = new Map()
function throttle(ip, render) {
  const limits = render ? [['render:' + ip, 3], ['render', 6]] : [['ip:' + ip, 45], ['all', 240]]
  const now = Date.now()
  for (const [key, max] of limits) {
    const record = counters.get(key)
    if (record && now < record.until) {
      if (++record.hits > max) busy()
    } else {
      if (counters.size >= 1024) {
        for (const [id, item] of counters) if (now >= item.until) counters.delete(id)
        if (counters.size >= 1024) busy()
      }
      counters.set(key, { hits: 1, until: now + 60000 })
    }
  }
}

// Accept ordinary public page selectors. Never replay unknown parameters,
// tracking IDs, session tokens, passwords or signed URLs to another origin.
function pageQuery(url) {
  if (!url.search) return
  const params = new URLSearchParams()
  for (const [key, value] of url.searchParams) {
    if (/^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_ga)$/i.test(key)) continue
    const number = /^(?:p|page|paged|page_id|post|post_id|id|cat|year|month|day|offset|start)$/i
    const word = /^(?:lang|language|locale|category|tag|section|view|post_type|type|option)$/i
    if (number.test(key) ? !/^\d{1,12}$/.test(value) :
      !(word.test(key) && /^[a-z0-9_-]{1,60}$/i.test(value))) invalid()
    if (params.has(key) || params.size >= 8) invalid()
    params.set(key, value)
  }
  url.search = params.toString()
}

function address(raw, base) {
  if (typeof raw !== 'string' || raw.length > 3000 || /[\\\u0000-\u001f\u007f]/.test(raw)) invalid()
  let input = raw.trim()
  if (!input) invalid()
  if (!base && !/^[a-z][a-z0-9+.-]*:/i.test(input)) {
    input = input.startsWith('//') ? 'https:' + input : 'https://' + input
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(input) && !/^https?:\/\/[^/]/i.test(input)) invalid()
  let url
  try { url = new URL(input, base) } catch { invalid() }
  if (url.username || url.password || url.port) invalid()
  if (!base && url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:') invalid()
  const host = url.hostname
  if (
    host.length > 253 ||
    !/\.[a-z][a-z0-9-]+$/.test(host) ||
    host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    /\.(?:local|internal|localhost|localdomain|intranet|home|lan|corp|private|arpa|alt|invalid|test|example|onion)$/.test(host)
  ) invalid()
  let path
  try { path = decodeURIComponent(url.pathname) } catch { invalid() }
  if (
    /[\\\u0000-\u001f\u007f]|;jsessionid=|@[\w.-]+\.[a-z]{2,}/i.test(path) ||
    /\/(?:oauth2?|callback|verify-email|reset-password|password-reset|magic-link|access[_-]?token|session|logout|signout|unsubscribe)(?:\/|$)/i.test(path) ||
    /\/(?:[A-Za-z0-9]{64,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)(?:\/|$)/.test(path)
  ) invalid()
  url.hash = ''
  pageQuery(url)
  return url
}

async function discard(response) {
  try { await response.body?.cancel() } catch {}
}

// Enforce limits on decoded bytes as well as declared lengths. Grow one bounded
// buffer so a stream of tiny chunks cannot balloon memory use.
async function readBytes(response, max, fail) {
  if (!response.body || Number(response.headers.get('Content-Length')) > max) {
    await discard(response)
    fail()
  }
  const reader = response.body.getReader()
  let bytes = new Uint8Array(Math.min(max, 65536))
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (size + value.byteLength > max) {
      try { await reader.cancel() } catch {}
      fail()
    }
    if (size + value.byteLength > bytes.length) {
      const next = new Uint8Array(Math.min(max, Math.max(size + value.byteLength, bytes.length * 2)))
      next.set(bytes)
      bytes = next
    }
    bytes.set(value, size)
    size += value.byteLength
  }
  return bytes.subarray(0, size)
}

function checkSite(url, allowedHost) {
  if (!allowedHost || url.hostname.replace(/^www\./,'') !== allowedHost)
    throw new Problem(403, 'This address is outside the approved website.')
}
async function readPage(raw, self, allowedHost, binding) {
  let url = address(raw)
  const signal = AbortSignal.timeout(18000)
  const seen = new Set()
  for (let hop = 0; hop <= 5; hop++) {
    if (url.hostname === self || seen.has(url.href)) unreadable()
    checkSite(url,allowedHost)
    seen.add(url.href)
    // Fresh HTTPS GET only. Never copy request headers, cookies, referer,
    // authorization, body or Cloudflare routing options from the caller.
    const response = await publicFetch(binding,url.href, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      signal,
      headers: { Accept: 'text/html, application/xhtml+xml', 'User-Agent': userAgent },
    })
    if (redirects.has(response.status)) {
      await discard(response)
      const next = response.headers.get('Location')
      if (!next) unreadable()
      url = address(next, url)
      continue
    }
    const type = response.headers.get('Content-Type') || ''
    if (response.status !== 200 || !/^(?:text\/html|application\/xhtml\+xml)\s*(?:;|$)/i.test(type) ||
        response.headers.get('cf-mitigated') === 'challenge' ||
        /^attachment/i.test(response.headers.get('Content-Disposition') || '')) {
      await discard(response)
      unreadable()
    }
    const bytes = await readBytes(response, maxHTML, tooBig)
    const encoding = /;\s*charset\s*=\s*["']?([\w.-]+)/i.exec(type)?.[1] || 'utf-8'
    let decoder
    try { decoder = new TextDecoder(encoding) } catch { decoder = new TextDecoder() }
    const html = decoder.decode(bytes)
    if (!html.trim() || html.includes('\0')) unreadable()
    if (encoder.encode(html).length > maxHTML) tooBig()
    return { url: url.href, html }
  }
  unreadable()
}

// Render only on explicit request in an isolated managed browser, never in
// the user's browser. No page code, cookies or headers are accepted as input.
// A normal read has already checked the final URL, media type and page size.
async function renderPage(browser, url) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Problem(504, 'Rendering timed out. Try importing the standard page.')), 24000)
  })
  const render = async () => {
    // Keep to the documented /content parameters. Complex interception
    // patterns can fail validation before browser navigation begins.
    const response = await browser.quickAction('content', {
      url,
      gotoOptions: { waitUntil: 'networkidle2' },
    })
    function failed(status) {
      const code = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 502
      throw new Problem(code, 'The browser couldn’t render this page (HTTP ' + code +
        '). Try importing the standard page.')
    }
    // Workers normally return a Response containing JSON {success,result,meta}.
    // Some implementations provide raw HTML or the already-decoded envelope.
    let finalKnown = false
    let html = response
    if (typeof response?.ok === 'boolean') {
      if (!response.ok) {
        await discard(response)
        failed(response.status)
      }
      const bytes = await readBytes(response, 2 * maxHTML + 8192, tooBig)
      html = new TextDecoder().decode(bytes)
      if (/^\s*[{"]/.test(html)) {
        try { html = JSON.parse(html) } catch { unreadable() }
      }
    }
    if (html && typeof html === 'object') {
      if (html.success === false) failed(html.meta?.status)
      if (html.meta?.status >= 400) failed(html.meta.status)
      if (html.meta?.finalUrl) {url = address(html.meta.finalUrl, url).href; finalKnown = true}
      html = html.result
    }
    if (typeof html !== 'string' || !html.includes('<') || html.includes('\0')) unreadable()
    if (encoder.encode(html).length > maxHTML) tooBig()
    if(!finalKnown)throw new Problem(422,'The browser could not confirm the final site address. Use the standard import.')
    return { url, html, rendered: true }
  }
  try {
    return await Promise.race([render(), timeout])
  } finally {
    clearTimeout(timer)
  }
}

export async function approvedRead(request, env, allowedHost) {
    const endpoint = new URL(request.url)
    const allowed = request.headers.get('Origin') === studio
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
      Vary: 'Origin',
      ...(allowed && {
        'Access-Control-Allow-Origin': studio,
        'Access-Control-Allow-Headers': 'Content-Type, X-Foldmark, Authorization, X-Workspace',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Max-Age': '600',
      }),
    }
    const error = (status, message) => Response.json({ error: message }, { status, headers })
    if (endpoint.pathname !== '/api/read' || endpoint.search) return error(404, 'Not found.')
    if (!allowed) return error(403, 'Open this page in Foldmark.')
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return error(405, 'Use POST.')
    if (request.headers.get('X-Foldmark') !== 'studio') return error(403, 'Open this page in Foldmark.')
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || ''))
      return error(415, 'Use a JSON page request.')
    try {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
      throttle(ip, false)
      if (env.FOLDMARK_READER_LIMIT && !(await env.FOLDMARK_READER_LIMIT.limit({ key: ip })).success) busy()
      const bytes = await readBytes(request, 8192, invalid)
      let data
      try { data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { invalid() }
      if (!data || !Object.hasOwn(data, 'url') ||
          Object.keys(data).some(k => k !== 'url' && k !== 'render') ||
          (Object.hasOwn(data, 'render') && typeof data.render !== 'boolean')) invalid()
      if (data.render) {
        if (typeof env.BROWSER?.quickAction !== 'function')
          return error(503, 'Browser rendering is unavailable. Try importing the standard page.')
        throttle(ip, true)
      }
      const page = await readPage(data.url, endpoint.hostname, allowedHost, env.PUBLIC_WEB)
      const result = data.render ? await renderPage(env.BROWSER, page.url) : page
      checkSite(new URL(result.url), allowedHost)
      return Response.json(result, { headers })
    } catch (e) {
      if (e instanceof Problem) return error(e.status, e.message)
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError')
        return error(504, 'This page took too long to load. Try again or use a saved HTML file.')
      return error(502, 'We couldn’t reach this page. Check its public address and try again.')
    }
}
