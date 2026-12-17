import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Site, publicStyle } from './Public.jsx'
import { publicSnapshot } from './snapshot.js'
import { localDay } from './data.js'

// Strip unrelated sections before projecting shared lists. A field hidden on
// this page must stay private even if a second page displays that same list.
export function captureSite(site, pageId, day) {
  if (!site.pages.some((p) => p.id === pageId)) throw Error('Choose a page to review.')
  const pages = site.pages.map((p) => ({
    id: p.id, name: p.name, path: p.path, sections: p.id === pageId ? p.sections : [],
  }))
  return publicSnapshot({ ...site, pages, redirects: [] }, day)
}

// Keep both the relevant area and a small overview for tall pages. A full
// desktop or phone page shrunk to a single thumbnail loses readable text.
export function viewPlan(width, height, selectedTop = 0) {
  const tall = height > 2050
  const crop = tall ? 1540 : height
  const top = tall ? Math.min(height - crop, Math.max(0, Math.floor(selectedTop) - 76)) : 0
  const scale = tall ? Math.min(width < 640 ? 0.46 : 0.31, crop / height) : 0
  const side = Math.round(width * scale)
  return { width, height, crop, top, scale, side, total: width + (side ? side + 12 : 0) }
}

const missing = () => Error('The page preview could not be captured. Try a smaller page or a text-only edit.')
function check(signal) {
  if (signal?.aborted) throw new DOMException('Visual review stopped.', 'AbortError')
}
async function waitFor(promise, signal, ms = 5500) {
  check(signal)
  let timer, onStop
  try {
    await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(missing()), ms)
        onStop = () => reject(new DOMException('Visual review stopped.', 'AbortError'))
        signal?.addEventListener('abort', onStop, { once: true })
      }),
    ])
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onStop)
  }
}

export function collisions(boxes) {
  const results = []
  const sorted = boxes.slice().sort((a, b) => a.rect.top - b.rect.top)
  for (const [i, a] of sorted.entries()) {
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j], x = a.rect, y = b.rect
      if (y.top >= x.bottom - 4) break
      const dx = Math.min(x.right, y.right) - Math.max(x.left, y.left)
      const dy = Math.min(x.bottom, y.bottom) - y.top
      const area = Math.min(x.width * x.height, y.width * y.height)
      if (dx >= 5 && dy >= 5 && dx * dy > 0.12 * area)
        results.push(a.key + ' overlaps ' + b.key)
      if (results.length >= 3) return results
    }
  }
  return results
}

function measure(root, width) {
  const bounds = root.getBoundingClientRect()
  const problems = new Set()
  const add = (name, issue) => problems.add((width < 640 ? 'Phone' : 'Desktop') + ' · ' + name + ' · ' + issue)
  if (root.scrollWidth > width + 3) add('page', 'horizontal overflow by ' + (root.scrollWidth - width) + ' px')
  for (const area of root.querySelectorAll('header,section,footer')) {
    if (problems.size >= 6) break
    const section = area.dataset.section || area.localName
    const groups = new Map()
    for (const el of area.querySelectorAll('[data-frame],nav,.sitename')) {
      const rect = el.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      const key = el.dataset.frame || el.localName
      if (rect.left < bounds.left - 2 || rect.right > bounds.right + 2 || el.scrollWidth > rect.width + 4)
        add(section, key + ' extends past its available width')
      const text = el.querySelector('p,h1,h2,h3,a')
      if (text) {
        // A wrapped word can look broken even with no horizontal overflow.
        if (text.matches('h1,h2,h3') && text.firstChild?.nodeType===3) {
          const node = text.firstChild
          const range = document.createRange()
          for (const token of node.data.slice(0,420).matchAll(/[a-zA-ZÀ-ÿ]{5,}/gu)) {
            range.setStart(node, token.index)
            range.setEnd(node, token.index+token[0].length)
            if (range.getClientRects().length>1) {
              add(section, key + ' splits a word across lines')
              break
            }
          }
        }
        const size = parseFloat(getComputedStyle(text).fontSize)
        if (size < 12 || (text.matches('h1,h2') && size < 18))
          add(section, key + ' is hard to read at ' + Math.round(size) + ' px')
      }
      const plane = el.closest('.plane') || area
      if (!groups.has(plane)) groups.set(plane, [])
      groups.get(plane).push({ key, rect })
    }
    for (const boxes of groups.values())
      for (const overlap of collisions(boxes)) add(section, overlap)
  }
  return [...problems].slice(0, 6)
}

function canvas(width, height) {
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  const ctx = el.getContext('2d', { alpha: false })
  if (!ctx) throw missing()
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  return ctx
}

function compress(ctx) {
  // An unsupported foreignObject may silently paint an empty surface. Read
  // a downsampled copy to detect this and security-tainted canvases alike.
  const thumb = canvas(64, 64)
  thumb.drawImage(ctx.canvas, 0, 0, 64, 64)
  const pixels = thumb.getImageData(0, 0, 64, 64).data
  if (!pixels.some((v, i) => Math.abs(v - pixels[i % 4]) > 10)) throw missing()
  for (const quality of [0.84, 0.68, 0.51, 0.4]) {
    const value = ctx.canvas.toDataURL('image/jpeg', quality)
    if (!value.startsWith('data:image/jpeg;base64,')) throw missing()
    if (value.length <= 620000) return value
  }
  if (ctx.canvas.width <= 360) throw missing()
  const small = canvas(Math.round(ctx.canvas.width * 0.72), Math.round(ctx.canvas.height * 0.72))
  small.drawImage(ctx.canvas, 0, 0, small.canvas.width, small.canvas.height)
  return compress(small)
}

function render(plan, paint) {
  const { width, crop, total, side, top, scale } = plan
  const ctx = canvas(total, crop)
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, width, crop)
  ctx.clip()
  ctx.translate(0, -top)
  paint(ctx)
  ctx.restore()
  if (side) {
    ctx.translate(width + 12, 0)
    ctx.scale(scale, scale)
    paint(ctx)
  }
  return compress(ctx)
}

async function rasterize(root, plan, signal) {
  const { width, height } = plan
  // Avoid an unbounded backing surface or a huge encoded URL for directories.
  if (width * height > 10000000 || height > 16000) throw missing()
  let bytes = 0
  for (const img of root.querySelectorAll('img')) {
    bytes += img.src.length
    if (bytes > 6000000) throw missing()
  }
  const page = root.cloneNode(true)
  for (const link of page.querySelectorAll('[href]')) link.removeAttribute('href')
  for (const hidden of page.querySelectorAll('[hidden]')) hidden.remove()
  const styles = document.createElement('style')
  styles.textContent = publicStyle
  const xml = new XMLSerializer()
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">' +
    xml.serializeToString(styles) + xml.serializeToString(page) + '</div></foreignObject></svg>'
  const image = new Image()
  try {
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await waitFor(image.decode(), signal)
    check(signal)
    return render(plan, (ctx) => ctx.drawImage(image, 0, 0))
  } finally {
    image.removeAttribute('src')
  }
}

// Browsers can disallow SVG-to-canvas rendering. In that case use only the
// projected page's measured boxes, real line positions and decoded images.
function paintPage(ctx, root, signal) {
  const base = root.getBoundingClientRect()
  const range = document.createRange()
  ctx.translate(-base.left, -base.top)
  function draw(el) {
    check(signal)
    const rect = el.getBoundingClientRect(), css = getComputedStyle(el)
    if (css.display === 'none' || css.visibility === 'hidden') return
    const { x, y, width: w, height: h } = rect
    if ((!w || !h) && css.display !== 'contents') return
    const path = () => {
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, parseFloat(css.borderTopLeftRadius) || 0)
      else ctx.rect(x, y, w, h)
    }
    if (css.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      path()
      ctx.fillStyle = css.backgroundColor
      ctx.fill()
    }
    if (el.localName === 'img' && el.naturalWidth) {
      const ratio = (css.objectFit === 'contain' ? Math.min : Math.max)(w / el.naturalWidth, h / el.naturalHeight)
      const iw = ratio * el.naturalWidth, ih = ratio * el.naturalHeight
      ctx.save()
      path()
      ctx.clip()
      ctx.drawImage(el, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih)
      ctx.restore()
      return
    }
    for (const node of el.childNodes) {
      if (node.nodeType === 1) draw(node)
      else if (node.nodeType === 3 && node.textContent.trim()) {
        ctx.font = [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].join(' ')
        ctx.fillStyle = css.color
        ctx.letterSpacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing
        ctx.textBaseline = 'middle'
        for (const token of node.textContent.matchAll(/\S+/gu)) {
          range.setStart(node, token.index)
          range.setEnd(node, token.index + token[0].length)
          const line = range.getBoundingClientRect()
          if (line.width && line.height)
            ctx.fillText(token[0], line.x, line.y + line.height / 2, line.width)
        }
      }
    }
  }
  draw(root)
}

export async function captureViews({ site, pageId, sectionId, day = localDay(), signal }) {
  check(signal)
  const projected = captureSite(site, pageId, day)
  const page = projected.pages.find((p) => p.id === pageId)
  const host = document.createElement('div')
  host.inert = true
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'all:initial;display:block;position:fixed;left:-20000px;top:0;pointer-events:none;contain:layout style paint'
  const shell = host.attachShadow({ mode: 'closed' })
  const container = document.createElement('div')
  const style = document.createElement('style')
  style.textContent = publicStyle
  shell.append(style, container)
  const mount = createRoot(container)
  document.body.append(host)
  try {
    host.style.width = '1200px'
    flushSync(() => mount.render(<Site site={projected} page={page} day={day} />))
    const root = container.querySelector('.publicSite')
    if (!root) throw missing()
    const images = [...root.querySelectorAll('img')]
    // Resolve layout before awaiting fonts so font loading has begun.
    root.getBoundingClientRect()
    await waitFor(Promise.allSettled([document.fonts?.ready, ...images.map((img) => img.decode())]), signal)
    const result = { issues: [] }
    for (const [name, width] of [['desktop', 1200], ['phone', 390]]) {
      check(signal)
      host.style.width = width + 'px'
      const bounds = root.getBoundingClientRect()
      const target = [...root.querySelectorAll('[data-section]')].find((el) => el.dataset.section === sectionId)
      const top = target ? target.getBoundingClientRect().top - bounds.top : 0
      const plan = viewPlan(width, Math.ceil(bounds.height), top)
      if (!plan.height || Math.abs(bounds.width - width) > 1) throw missing()
      result.issues.push(...measure(root, width))
      try {
        result[name] = await rasterize(root, plan, signal)
      } catch {
        check(signal)
        result[name] = render(plan, (ctx) => paintPage(ctx, root, signal))
      }
    }
    check(signal)
    return result
  } finally {
    mount.unmount()
    host.remove()
  }
}
