// The source is never attached to a live document. Rebuild a positive subset
// in a separate inactive document, then add a second, resource-specific CSP.
// Consumers must also sandbox the frame without allow-scripts.
const words = s => new Set(s.trim().split(/\s+/))
const maxBytes = 8_000_000
const svgNS = 'http://www.w3.org/2000/svg'
const htmlNS = 'http://www.w3.org/1999/xhtml'
const internal = /(^|\.)(?:local|localhost|lan|home|internal|intranet|invalid|test|onion|arpa|localdomain|corp|private|alt|example)$/
const sensitive = /(?:^|[-_.])(?:auth|authorization|api[-_]?key|access[-_]?key|access[-_]?token|session(?:id)?|token|password|secret|signature|credential|jwt|nonce|code|x-amz|x-goog)(?:$|[-_.])/i
const raster = /^data:image\/(?:png|webp|gif|avif|jpeg);base64,[a-z\d+/]+={0,2}$/i
const fragment = /^#[^\s<>"'\\]*$/
const text = value => (value || '').replace(/\s+/g, ' ').trim()
const attr = (el, name) => el.getAttribute(name) || ''

// This helper is for passive browser resources. The Worker separately checks
// destinations before making any request on behalf of the user.
export function publicAsset(value, base) {
  if (typeof value !== 'string' || !value.trim() || value.length > 6000 ||
      /[\x00-\x1f\x7f\\]/.test(value)) return ''
  try {
    const u = new URL(value.trim(), base)
    if (u.protocol === 'http:') u.protocol = 'https:'
    if (u.protocol !== 'https:' || u.username || u.password || u.port ||
        u.hostname.length > 253 || !/\.[a-z][a-z0-9-]+$/.test(u.hostname) || internal.test(u.hostname) ||
        u.hostname.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return ''
    if (/;jsessionid=|\/(?:oauth2?|callback|verify-email|reset-password|password-reset|magic-link|access[_-]?token|session|logout|signout|unsubscribe)(?:\/|$)/i.test(u.pathname)) return ''
    for (const key of u.searchParams.keys()) if (sensitive.test(key)) return ''
    if (sensitive.test(u.hash.split(/[=&]/)[0].slice(1))) return ''
    return u.href
  } catch { return '' }
}

const dataImage = s => typeof s === 'string' && s.length <= maxBytes && raster.test(s)
export function destination(raw, base) {
  if (typeof raw !== 'string' || raw.length > 6000 || /[\x00-\x1f\x7f]/.test(raw)) return ''
  const s = raw.trim()
  if (fragment.test(s)) return s
  if (/^mailto:[^\s<>?"'\\@]+@[^\s<>?"'\\@]+(?:\?[^\s<>"'\\]*)?$/i.test(s) &&
      !/%0[ad]/i.test(s)) return s
  if (/^tel:\+?[\d(). -]{3,32}$/i.test(s)) return s
  return publicAsset(s, base)
}

// Rewrite actual CSS URL tokens without touching quoted prose, attribute
// selectors or comments. Imported sheets are resolved against their own URL.
export function assetCSS(input, base, resolve = url => url) {
  if (typeof input !== 'string' || !input || input.length > maxBytes ||
      /<\s*\/\s*style\b/i.test(input)) return ''
  const css = input.replace(/(?:^|[;{])\s*(?:-moz-binding|behavior)\s*:[^;}]+/gi, ';')
  const token = /\/\*|["']|@import\b|\burl\s*\(/gi
  let last = 0, importing = false, out = ''
  const replacement = value => {
    const v = value.trim().replace(/\\([ "'()])/g, '$1')
    let result = ''
    if (!importing && (fragment.test(v) || dataImage(v) ||
        /^data:(?:font\/(?:woff2?|ttf|otf)|application\/(?:font-woff|x-font-woff));base64,[a-z0-9+/]+={0,2}$/i.test(v)))
      result = v
    else {
      const url = publicAsset(v, base)
      if (url) result = resolve(url, importing) || ''
    }
    return 'url("' + result.replace(/[\x00-\x1f"<>\\]/g, c => encodeURIComponent(c)) + '")'
  }
  function quoteEnd(index) {
    const q = css[index++]
    while (index < css.length) {
      if (css[index] === q) return index + 1
      if (css[index] === '\\') index++
      index++
    }
    return css.length
  }
  for (let m; (m = token.exec(css)); ) {
    const kind = m[0].toLowerCase()
    let end = token.lastIndex
    if (kind === '/*') {
      const stop = css.indexOf('*/', end)
      if (stop === -1) break
      token.lastIndex = stop + 2
      continue
    }
    if (kind === '@import') { importing = true; continue }
    if (kind === '"' || kind === "'") {
      end = quoteEnd(m.index)
      token.lastIndex = end
      if (!importing) continue
      out += css.slice(last, m.index) + replacement(css.slice(m.index + 1, end - 1))
    } else {
      while (/\s/.test(css[end] || '')) end++
      const start = end
      let value
      if (css[end] === '"' || css[end] === "'") {
        end = quoteEnd(start)
        value = css.slice(start + 1, end - 1)
        while (/\s/.test(css[end] || '')) end++
      } else {
        while (end < css.length && css[end] !== ')') {
          if (css[end] === '\\') end++
          end++
        }
        value = css.slice(start, end)
      }
      if (css[end] !== ')') value = ''
      else end++
      token.lastIndex = end
      out += css.slice(last, m.index) + replacement(value)
    }
    last = end
    importing = false
  }
  return out + css.slice(last)
}

function candidates(input, resource) {
  const parts = []
  let i = 0
  while (i < input.length && parts.length < 32) {
    while (i < input.length && /[\s,]/.test(input[i])) i++
    const start = i
    while (i < input.length && !/\s/.test(input[i])) i++
    let value = input.slice(start, i), descriptor = ''
    if (value.endsWith(',')) value = value.replace(/,+$/, '')
    else {
      const from = i
      while (i < input.length && input[i] !== ',') i++
      descriptor = input.slice(from, i).trim()
      i++
    }
    if (!value || /^data:/i.test(value) ||
        (descriptor && !/^(?:\d+w|\d*\.?\d+x)$/.test(descriptor))) continue
    const src = resource(value)
    if (src) parts.push(src.replaceAll(',', '%2C') + (descriptor ? ' ' + descriptor : ''))
  }
  return parts.join(', ')
}

const allowed = words(`
  a abbr address article aside b bdi bdo blockquote br button caption center cite code
  col colgroup data datalist dd del details dfn div dl dt em fieldset figcaption figure
  font footer form h1 h2 h3 h4 h5 h6 header hgroup hr i img input ins kbd label legend li
  main map mark menu meter nav ol optgroup option output p picture pre progress q rp rt ruby
  s samp search section select small source span strike strong sub summary sup table tbody td
  textarea tfoot th thead time tr u ul var video audio wbr area
`)
const svgTags = words(`
  svg g path rect line circle ellipse polygon polyline text textPath tspan title desc defs use
  symbol image pattern marker clipPath mask filter feBlend feColorMatrix feComponentTransfer
  feComposite feDistantLight feFlood feGaussianBlur feMerge feMergeNode feOffset feDropShadow
  linearGradient radialGradient stop
`)
const common = words(`
  id class style lang dir title role hidden alt width height align valign border color size
  face cellpadding cellspacing colspan rowspan span start reversed datetime open scope
  placeholder rows cols multiple selected checked readonly for label min max step type
  hreflang media sizes background data-nc-container data-nc-element
`)
const svgAttrs = words(`
  x y dx dy x1 x2 y1 y2 cx cy r rx ry d points viewBox preserveAspectRatio transform
  fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin
  stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity vector-effect
  opacity clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits filter
  filterUnits flood-color flood-opacity stdDeviation in in2 result mode pathLength
  text-anchor dominant-baseline font-family font-size font-weight letter-spacing
  gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity fx fy fr
  patternUnits patternTransform patternContentUnits marker-start marker-mid marker-end
  markerWidth markerHeight markerUnits refX refY orient display visibility
`)
const attributes = /^(?:aria-[a-z-]+|data-(?:v-[\da-f]+|astro-cid-[a-z0-9]+|theme|color|layout|variant|animation|aos|w-id|testid|id|block-id|block-type|section-id|section-theme|section-type|element_type|widget_type|image-dimensions|image-focal-point|image-resolution|alignment|position|state|type|size|icon|background-width|background-height|foldmark-[\w-]+))$/i
const disallowedPages = /(?:^|\/)(?:admin|dashboard|wp-admin|wp-login|wp-json|login|logout|log-in|log-out|sign-in|sign-out|signin|signout|account|auth|password|portal|api|cart|checkout|search|download|uploads?|assets?|scripts?|feed)(?:[./_-]|$)/i
const progressive = `
.elementor-invisible,.elementor-widget-image img.lazyload,.wp-block-image img.lazyload,
.sqs-image-shape-container-element img,.sqs-block-image img,.section-background img,
.sqs-block .preFade,.sqs-block .preScale,.sqs-block .preSlide,.sqs-block .preClip,
.lazyload[src],.lazyloading[src],[data-aos],.wow,.et-waypoint,.wpb_animate_when_almost_visible,
.is-loading .reveal,.reveal:not(.reveal-modal)[style*="opacity: 0"],[data-w-id][style*="opacity:0"],
[data-w-id][style*="opacity: 0"]{visibility:visible!important;opacity:1!important}
.sqs-block :is(.preFade,.preSlide,.preScale,.preClip),[data-aos],.wpb_animate_when_almost_visible,
[data-w-id][style*="opacity:0"],[data-w-id][style*="opacity: 0"]{transform:none!important;clip-path:none!important}
.sqs-image-shape-container-element img,.section-background img[data-image-dimensions]{object-fit:cover}
.elementor-screen-only,.screen-reader-text{clip-path:inset(50%)}
[data-foldmark-nc-hidden]{display:none!important}
@media(min-width:768px){
  [data-foldmark-header] .Mobile{display:none!important}
  [data-foldmark-header] .Header[data-foldmark-nc-filled]{display:block!important;opacity:1!important;visibility:visible!important}
  [data-foldmark-header] .Header-inner[data-foldmark-nc-filled]{display:flex!important;align-items:center;justify-content:space-between;opacity:1!important;visibility:visible!important}
  [data-foldmark-header] .Header-inner>[data-foldmark-nc-filled]{display:flex!important;align-items:center;opacity:1!important;visibility:visible!important}
  [data-foldmark-header] .Header-inner>[data-nc-container$="-right"]{margin-left:auto;justify-content:flex-end}
}
@media(max-width:767px){
  [data-foldmark-mobile] .Header{display:none!important}
  [data-foldmark-mobile] .Mobile{display:block!important}
  [data-foldmark-mobile] .Mobile-bar[data-foldmark-nc-filled]{display:flex!important;align-items:center;justify-content:space-between}
}
`

// Squarespace's Brine templates keep the actual navigation in fallback cells
// until a script reads the chosen positions from the body. Move the existing
// elements within each header, without duplicating links or mixing mobile
// content into the desktop navigation.
function headerCells(body, mobile) {
  const prefix = mobile ? 'mobile-bar' : 'header'
  const row = mobile ? '.Mobile-bar' : '.Header-inner'
  const positions = new Map()
  for (const token of body.classList) {
    const rule = /^ancillary-(header|mobile-bar)-([a-z0-9-]+)-position-(hide|(?:top|bottom)-(?:left|center|right))$/.exec(token)
    if (rule?.[1] === prefix) positions.set(rule[2],rule[3])
  }
  if (!positions.size) return
  const cells = new Map()
  for (const cell of body.querySelectorAll(row + ' [data-nc-container]'))
    cells.set(attr(cell,'data-nc-container'),cell)
  if (!cells.size) return
  const order = ['branding','tagline','social','search','cart','primary-nav','secondary-nav']
  const items = [...body.querySelectorAll(row + ' [data-nc-element]')]
  const rank = el => order.indexOf(attr(el,'data-nc-element'))
  for (const item of items.sort((a,b)=>rank(a)-rank(b))) {
    const place = positions.get(attr(item,'data-nc-element'))
    if (place === 'hide') {
      item.setAttribute('data-foldmark-nc-hidden','')
      item.setAttribute('hidden','')
      continue
    }
    const cell = cells.get(place)
    if (!cell || item.contains(cell)) continue
    if (item.parentElement !== cell) cell.append(item)
    cell.setAttribute('data-foldmark-nc-filled','')
    cell.closest(row)?.setAttribute('data-foldmark-nc-filled','')
    if (!mobile) cell.closest('.Header')?.setAttribute('data-foldmark-nc-filled','')
    body.setAttribute(mobile ? 'data-foldmark-mobile' : 'data-foldmark-header','')
  }
  for (const area of body.querySelectorAll('.Mobile,.Site')) area.classList.add('loaded')
}

function staticLayout(body) {
  // Animated text can have both the accessible sentence and many individually
  // invisible letters. Keep the sentence as one editable run.
  for (const el of body.querySelectorAll('.reveal')) {
    const sentence = el.querySelector(':scope > .sr-only')
    if (text(sentence?.textContent) && el.querySelector('.reveal-char'))
      el.textContent = sentence.textContent
  }
  headerCells(body,false)
  headerCells(body,true)
  for (const list of body.querySelectorAll('.user-items-list-banner-slideshow .slides')) {
    const first = list.querySelector('.slide.list-item')
    if (!first || list.hasAttribute('data-foldmark-static-slide')) continue
    list.classList.add('slides--initialized')
    list.setAttribute('data-foldmark-static-slide','')
    first.style.setProperty('transform','translate3d(0,0,0)','important')
    first.setAttribute('style',first.style.cssText)
  }
}

function policy(origins) {
  const hosts = [...origins].sort().join(' ')
  return "default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'; " +
    "form-action 'none'; frame-src 'none'; worker-src 'none'; connect-src 'none'; " +
    "style-src 'unsafe-inline' " + hosts + '; img-src data: ' + hosts +
    '; media-src data: ' + hosts + '; font-src data: ' + hosts
}

// The optional HTML/head/body wrappers would be discarded in a template
// fragment. Temporary inert elements retain their classes and language.
export function preparePage(html, url) {
  const address = publicAsset(url)
  if (!address) throw Error('Enter a public website address.')
  if (typeof html !== 'string' || !html.trim() || html.length > maxBytes)
    throw Error('Choose a smaller page with readable HTML.')
  const src = document.implementation.createHTMLDocument('')
  const template = src.createElement('template')
  template.innerHTML = html.replace(/<(\/?)(html|head|body)(?=[\s/>])/gi, '<$1fm-$2')
  const root = template.content
  if (root.querySelectorAll('*').length > 50000) throw Error('This page has too many elements to edit.')
  const page = new URL(address)
  const base = publicAsset(root.querySelector('base[href]')?.getAttribute('href'), address) || address
  const doc = document.implementation.createHTMLDocument('')
  const {head, body, documentElement: shell} = doc
  const title = text(root.querySelector('fm-head title, title:not(svg title)')?.textContent ||
    root.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
    root.querySelector('h1')?.textContent || page.hostname).slice(0, 200)
  head.replaceChildren()
  function meta(name, value) {
    const el = doc.createElement('meta')
    el.setAttribute(name === 'Content-Security-Policy' ? 'http-equiv' : 'name', name)
    el.setAttribute('content', value)
    head.append(el)
    return el
  }
  const charset = doc.createElement('meta')
  charset.setAttribute('charset', 'utf-8')
  head.append(charset)
  const csp = meta('Content-Security-Policy', '')
  meta('referrer','no-referrer')
  meta('viewport','width=device-width, initial-scale=1')
  meta('robots','noindex,nofollow')
  doc.title = title

  const warnings = [], origins = new Set([page.origin])
  const note = message => { if (!warnings.includes(message)) warnings.push(message) }
  function register(absolute) {
    const {origin, hostname} = new URL(absolute)
    if (origins.size >= 96 && !origins.has(origin)) return ''
    origins.add(origin)
    if (hostname === 'fonts.googleapis.com') origins.add('https://fonts.gstatic.com')
    if (hostname === 'use.typekit.net') origins.add('https://p.typekit.net')
    if (hostname.endsWith('.squarespace.com') || hostname.endsWith('.squarespace-cdn.com')) {
      origins.add('https://images.squarespace-cdn.com')
      origins.add('https://static1.squarespace.com')
      origins.add('https://assets.squarespace.com')
    }
    return absolute
  }
  const resource = value => {
    const url = publicAsset(value, base)
    return url ? register(url) : ''
  }
  const image = value => dataImage(value) ? value : resource(value)
  const style = value => assetCSS(value, base, register)
  function copyAttrs(source, target, svg = false) {
    for (const {name, value} of source.attributes) {
      if (name === 'style') {
        const clean = style(value)
        if (clean) target.setAttribute(name, clean)
      } else if (name === 'background') {
        const src = image(value)
        if (src) target.setAttribute(name, src)
      } else if (svg && svgAttrs.has(name)) {
        target.setAttribute(name, /url\s*\(/i.test(value) ? style(value) : value)
      } else if (common.has(name) || (attributes.test(name) && value.length <= 512)) {
        target.setAttribute(name, value)
      }
    }
  }
  function copy(source, parent, depth = 0) {
    if (depth > 180) throw Error('This page has too many nested elements to edit.')
    if (source.nodeType === 3) {
      parent.appendChild(doc.createTextNode(source.textContent))
      return
    }
    if (source.nodeType !== 1) return
    const tag = source.localName
    const get = key => attr(source, key)
    const first = (...keys) => keys.map(get).find(Boolean)
    const descend = parent => {
      for (const child of source.childNodes) copy(child, parent, depth + 1)
    }
    if (source.namespaceURI === svgNS && tag !== 'style') {
      if (!svgTags.has(tag)) return
      const node = doc.createElementNS(svgNS, tag)
      copyAttrs(source, node, true)
      if (tag === 'use' || tag === 'image' || tag === 'textPath') {
        const raw = first('href','xlink:href') || ''
        const ref = fragment.test(raw) ? raw : tag === 'image' ? image(raw) : ''
        if (ref) node.setAttribute('href',ref)
      }
      parent.appendChild(node)
      descend(node)
      return
    }
    if (source.namespaceURI !== htmlNS && !(source.namespaceURI === svgNS && tag === 'style')) return
    if (tag === 'fm-html' || tag === 'fm-body' || tag === 'fm-head') {
      if (tag !== 'fm-head') copyAttrs(source, tag === 'fm-html' ? shell : body)
      descend(body)
      return
    }
    if (tag === 'link') {
      const rel = get('rel').toLowerCase().split(/\s+/)
      const deferred = rel.includes('preload') && get('as') === 'style' && /stylesheet/i.test(get('onload'))
      if ((!rel.includes('stylesheet') && !deferred) || rel.includes('alternate') || source.hasAttribute('disabled')) return
      const href = resource(get('href'))
      if (!href) return
      const el = doc.createElement('link')
      el.setAttribute('rel','stylesheet')
      el.setAttribute('href',href)
      if (get('media') && !(get('media') === 'print' && source.hasAttribute('onload')))
        el.setAttribute('media',get('media'))
      el.setAttribute('referrerpolicy','no-referrer')
      head.append(el)
      return
    }
    if (tag === 'style') {
      if (source.childElementCount || source.hasAttribute('data-foldmark-defaults') ||
          (get('type') && !/^text\/css$/i.test(get('type')))) return
      const clean = style(source.textContent)
      if (!clean.trim()) return
      const el = doc.createElement('style')
      if (get('media')) el.setAttribute('media',get('media'))
      el.textContent = clean
      head.append(el)
      return
    }
    if (['iframe','frame','embed','object','canvas','portal','fencedframe'].includes(tag)) {
      note('Embedded content needs to be reconnected.')
      return
    }
    if (tag === 'noscript') {
      // A lazy-loader may supply the only real image in noscript.
      if (!source.previousElementSibling?.matches('img,picture') &&
          source.children.length === 1 && source.firstElementChild.matches('img,picture')) descend(parent)
      else if (source.children.length === 1 && source.firstElementChild.matches('link[rel="stylesheet"]') &&
               !source.previousElementSibling?.matches('link[as="style"]')) descend(parent)
      return
    }
    if (!allowed.has(tag)) {
      // Retain the static children of web components without constructing
      // arbitrary custom elements in the editor document.
      if (/^[a-z][a-z0-9]+-[a-z0-9-]+$/.test(tag)) {
        const wrapper = doc.createElement('div')
        copyAttrs(source, wrapper)
        parent.appendChild(wrapper)
        descend(wrapper)
      }
      return
    }
    const field = ['input','select','textarea','button'].includes(tag)
    if (tag === 'form' || (field && tag !== 'button')) note('Form controls are inactive in this copy.')
    if (tag === 'input' && /^(hidden|password|file|image)$/i.test(get('type'))) return
    if (tag === 'img' && (get('width') === '1' && get('height') === '1' ||
      /(?:google-analytics\.com|doubleclick\.net|facebook\.com\/tr[/?]|bat\.bing\.com|pixel\.wp\.com\/)/i.test(get('src')))) return
    const node = doc.createElement(tag === 'form' ? 'div' : tag)
    copyAttrs(source, node)
    if (tag === 'form') node.setAttribute('role','group')
    if (field) {
      if (tag !== 'button' || source.hasAttribute('disabled') || source.closest('form')) node.setAttribute('disabled','')
      if (tag === 'button') node.setAttribute('type','button')
      if (tag === 'input' && /^(submit|reset|button)$/i.test(get('type'))) {
        node.setAttribute('type','button')
        node.setAttribute('value',get('value').slice(0,120))
      }
    }
    if (tag === 'a' || tag === 'area') {
      const href = destination(get('href'), base)
      if (href) {
        node.setAttribute('href', href)
        node.setAttribute('rel','noopener noreferrer')
      }
    }
    if (tag === 'img' || tag === 'source') {
      const src = image(first('data-src','data-lazy-src','data-original','data-cfsrc','data-orig-file','data-image','src')) ||
        image(get('src'))
      if (tag === 'img' && src && !dataImage(src) && first('data-src','data-lazy-src','data-cfsrc')) {
        node.classList.add('lazyloaded')
        if (get('data-cfsrc')) {
          node.style.removeProperty('display')
          node.style.removeProperty('visibility')
        }
      }
      if (get('data-sizes') && get('data-sizes') !== 'auto') node.setAttribute('sizes',get('data-sizes'))
      if (src) node.setAttribute('src',src)
      const list = candidates(first('data-srcset','data-lazy-srcset','srcset') || '',resource)
      if (list) node.setAttribute('srcset',list)
      if (tag === 'img') node.setAttribute('referrerpolicy','no-referrer')
    }
    if (tag === 'video' || tag === 'audio') {
      const src = resource(first('data-src','src'))
      const poster = image(first('data-poster','poster'))
      if (src) node.setAttribute('src',src)
      if (poster && tag === 'video') node.setAttribute('poster',poster)
      node.setAttribute('preload','none')
      if (source.hasAttribute('controls')) node.setAttribute('controls','')
    }
    const bg = first('data-bg','data-background-image','data-lazy-bg','data-bg-src')
    if (bg) {
      const u = image(bg.replace(/^url\(\s*['"]?|['"]?\s*\)$/gi,''))
      if (u) node.setAttribute('style',attr(node,'style') + ';background-image:url("' + u + '")')
    }
    parent.appendChild(node)
    if (tag !== 'textarea') descend(node)
  }
  for (const child of root.childNodes) copy(child, body)
  if (!shell.hasAttribute('lang')) shell.setAttribute('lang','en')
  shell.classList.remove('wf-loading','js-loading')
  body.classList.remove('is-loading','js-loading')
  staticLayout(body)
  const defaults = doc.createElement('style')
  defaults.setAttribute('data-foldmark-defaults','')
  defaults.textContent = progressive
  head.append(defaults)
  csp.setAttribute('content',policy(origins))

  const links = [], key = u => u.pathname.replace(/\/+$/, '').replace(/\/index\.html?$/i, '')
  const seen = new Set([key(page)])
  const nav = 'nav a[href],header a[href],[role="navigation"] a[href],.menu a[href]'
  for (const a of [...body.querySelectorAll(nav), ...body.querySelectorAll('a[href]')]) {
    const href = a.getAttribute('href')
    if (!href.startsWith('https://') || a.closest('[hidden]')) continue
    const u = new URL(href)
    if (u.hostname.replace(/^www\./,'') !== page.hostname.replace(/^www\./,'') ||
        u.search || seen.has(key(u)) || disallowedPages.test(u.pathname) ||
        /\.(?!html?$|php$|aspx?$)[a-z0-9]{1,8}$/i.test(u.pathname)) continue
    const label = text(a.textContent || attr(a,'aria-label') || a.querySelector('img')?.getAttribute('alt') ||
      attr(a,'title')).slice(0,100)
    if (!label || /\b(?:sign (?:in|out)|log (?:in|out)|download)\b/i.test(label)) continue
    u.hash = ''
    seen.add(key(u))
    links.push({url:u.href,label})
    if (links.length >= 80) break
  }
  if (text(body.textContent).length < 20 && !body.querySelector('img,svg'))
    note('This page may need JavaScript to display its content.')
  const output = '<!doctype html>' + shell.outerHTML
  if (output.length > maxBytes) throw Error('This page is too large to edit. Try a smaller page.')
  return {html:output, title, links, warnings}
}
