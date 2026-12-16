// Locations are proportions of the local content width. The narrow layout starts
// in ordinary document flow until a person arranges it independently.
export const clamp = (v, min, max) => Math.max(min, Math.min(v, max))
const rnd = (v) => Math.round(v * 1000) / 1000
function measure(el) {
  const plane = el.closest('.plane'),
    base = plane.getBoundingClientRect()
  const mobile = el.closest('.publicSite').getBoundingClientRect().width <= 640
  const all = [...plane.querySelectorAll('.piece[data-key]')].filter(
    (x) => x.closest('.plane') === plane,
  )
  const frames = {},
    xs = [0, base.width / 2, base.width],
    ys = [0, base.height / 2, base.height]
  const unit = base.width / 100
  if (!unit) return
  for (const node of all) {
    const r = node.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const x = r.left - base.left,
      y = r.top - base.top
    frames[node.dataset.key] = {
      x: clamp(rnd(x / unit), 0, 96),
      y: clamp(rnd(y / unit), 0, 5000),
      w: clamp(rnd(r.width / unit), 4, 100),
      h: clamp(rnd(r.height / unit), 0, 5000),
    }
    if (node !== el) {
      xs.push(x, x + r.width / 2, x + r.width)
      ys.push(y, y + r.height / 2, y + r.height)
    }
  }
  return { plane, base, mobile, frames, xs, ys, unit, r: el.getBoundingClientRect() }
}
export function nudge(e, sid, id, edit) {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
  if (!dir || e.ctrlKey || e.metaKey) return
  e.preventDefault()
  const b = measure(e.currentTarget)
  if (!b?.frames[id]) return
  const f = b.frames[id],
    d = (e.shiftKey ? 10 : 1) / b.unit
  f.x = clamp(rnd(f.x + dir[0] * d), 0, Math.min(96, 100 - f.w))
  f.y = clamp(rnd(f.y + dir[1] * d), 0, 5000)
  edit.commit(sid, id, b.frames, b.mobile, 'nudge' + id)
}
export function snap(value, width, targets, threshold = 6) {
  let best = threshold,
    out = value,
    guide
  for (const x of targets)
    for (const edge of [0, width / 2, width]) {
      const dist = Math.abs(x - value - edge)
      if (dist < best) {
        best = dist
        out = x - edge
        guide = x
      }
    }
  return { value: out, guide }
}
export function startGesture(e, sid, id, edit, text) {
  if (e.button !== 0 || e.isPrimary === false) return
  const el = e.currentTarget,
    handle = e.target.closest('[data-grab]')?.dataset.grab
  // Keep native text selection when an editor is already focused and allow touch scrolling.
  if (
    !handle &&
    (e.pointerType === 'touch' ||
      (text && e.target.isContentEditable && e.target === document.activeElement))
  )
    return
  if (handle || !text) e.preventDefault()
  e.stopPropagation()
  const b = measure(el)
  if (!b?.frames[id]) return
  const { plane, base, mobile, frames, xs, ys, unit, r } = b
  const left = r.left - base.left,
    top = r.top - base.top,
    px = e.clientX,
    py = e.clientY,
    pid = e.pointerId
  const scroller = el.closest('.scrollcanvas'),
    scroll = scroller?.scrollTop || 0
  const image = el.dataset.kind === 'image',
    resize = handle === 'width' || handle === 'scale'
  const startSize =
    parseFloat(getComputedStyle(el).getPropertyValue(mobile ? '--fsM' : '--fs')) || 1
  let active = false,
    cur = {},
    gX,
    gY
  const original = el.style.cssText
  function line(dir) {
    const l = document.createElement('i')
    l.className = 'snapline ' + dir
    plane.append(l)
    return l
  }
  function move(ev) {
    if (ev.pointerId !== pid) return
    const dx = ev.clientX - px,
      dy = ev.clientY - py + (scroller?.scrollTop || 0) - scroll
    if (!active && Math.hypot(dx, dy) < 4) return
    ev.preventDefault()
    if (!active) {
      active = true
      el.setPointerCapture?.(pid)
      window.getSelection()?.removeAllRanges()
      el.classList.add('moving')
      plane.classList.add('measuring')
      gX = line('guideX')
      gY = line('guideY')
    }
    if (scroller) {
      const sr = scroller.getBoundingClientRect()
      if (ev.clientY < sr.top + 20) scroller.scrollTop -= 8
      if (ev.clientY > sr.bottom - 25) scroller.scrollTop += 8
    }
    if (!resize) {
      let x = left + dx,
        y = top + dy
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) y = top
        else x = left
      }
      const a = snap(x, r.width, xs, ev.altKey ? 0 : 6),
        c = snap(y, r.height, ys, ev.altKey ? 0 : 6)
      x = clamp(a.value, 0, Math.min(96 * unit, base.width - r.width))
      y = clamp(c.value, 0, 5000 * unit)
      gX.hidden = a.guide == null || a.value !== x
      gY.hidden = c.guide == null || c.value !== y
      gX.style.left = a.guide + 'px'
      gY.style.top = c.guide + 'px'
      el.style.transform = 'translate(' + (x - left) + 'px,' + (y - top) + 'px)'
      cur = { x: clamp(rnd(x / unit), 0, 96), y: clamp(rnd(y / unit), 0, 5000) }
    } else {
      gY.hidden = true
      const a = snap(left + r.width + dx, 0, xs, ev.altKey ? 0 : 6)
      const w = clamp(a.value - left, Math.min(58, base.width * 0.2), base.width - left)
      gX.hidden = a.guide == null
      gX.style.left = a.guide + 'px'
      cur = { w: clamp(rnd(w / unit), 4, 100) }
      const ratio = w / r.width
      if (handle === 'scale') {
        if (image)
          cur.ratio = clamp(
            rnd(w / Math.max(32, ev.shiftKey ? r.height * ratio : r.height + dy)),
            0.15,
            6,
          )
        else cur.size = clamp(rnd(startSize * ratio), 0.5, 3)
      }
      if (image) cur.h = clamp(rnd((cur.ratio ? w / cur.ratio : r.height * ratio) / unit), 0, 5000)
      el.style.transformOrigin = 'left top'
      el.style.transform =
        'scale(' +
        ratio +
        ',' +
        (cur.ratio ? w / cur.ratio / r.height : handle === 'scale' || image ? ratio : 1) +
        ')'
    }
  }
  function cancel() {
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', cancel, true)
    window.removeEventListener('keydown', escape, true)
    window.removeEventListener('blur', cancel)
    if (active) {
      gX.remove()
      gY.remove()
      el.classList.remove('moving')
      plane.classList.remove('measuring')
      el.style.cssText = original
    }
  }
  function escape(ev) {
    if (ev.key === 'Escape') {
      ev.stopPropagation()
      cancel()
    }
  }
  function up(ev) {
    if (ev.pointerId !== pid) return
    cancel()
    if (!active) return
    ev.preventDefault()
    const blockClick = (e) => {
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    window.addEventListener('click', blockClick, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', blockClick, true), 80)
    if (document.activeElement?.isContentEditable) document.activeElement.blur()
    Object.assign(frames[id], cur)
    edit.commit(sid, id, frames, mobile)
  }
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', cancel, true)
  window.addEventListener('keydown', escape, true)
  window.addEventListener('blur', cancel)
}

// Each measured top or bottom becomes a shared grid line. Empty grid tracks
// preserve the dragged spacing. Rows expand when text wraps on a smaller
// screen, while objects deliberately placed on top of each other share rows.
export function trackPlan(keys, frames, prefix = '') {
  const active = keys
    .map((id) => [id, frames[prefix + id]])
    .filter(([, f]) => f?.x != null || f?.y != null)
  const rows = new Map()
  const points = new Set([0])
  for (const [, f] of active) {
    const top = f.y || 0
    points.add(top)
    if (f.h) points.add(rnd(top + f.h))
  }
  const lines = [...points].sort((a, b) => a - b)
  const index = new Map(lines.map((p, i) => [p, i + 1]))
  for (const [id, f] of active) {
    const top = f.y || 0
    const from = index.get(top)
    let to = f.h ? index.get(rnd(top + f.h)) : lines.length + 1
    // Older projects and newly proposed positions have no measured height.
    // Let side-by-side elements span multiple rows until the next item below.
    if (!f.h) {
      const left = f.x || 0
      for (const [, sibling] of active) {
        const x = sibling.x || 0
        const overlap = Math.min(left + (f.w || 100), x + (sibling.w || 100)) - Math.max(left, x)
        if (sibling.y > top && overlap > 0.15 * Math.min(f.w || 100, sibling.w || 100))
          to = Math.min(to, index.get(sibling.y))
      }
    }
    rows.set(id, from + ' / ' + Math.max(from + 1, to))
  }
  return { rows, gaps: lines.slice(1).map((p, i) => rnd(p - lines[i])) }
}
