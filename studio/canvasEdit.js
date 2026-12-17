// Only the containing editor runs this code. The imported document stays in
// a sandbox with scripts, popups, form submissions and top navigation disabled.
const ui = 'data-fm-canvas-ui'
const editing = 'data-fm-canvas-edit'
const moving = 'data-fm-canvas-moving'
const media = 'img,svg,video,canvas'
const controls = 'input,textarea,select,option,object,embed,iframe,audio'
const nontext = 'script,style,template,noscript,link,meta,' + controls + ',' + media
const textBlocks = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,figcaption,summary,td,th,dt,dd,pre,button,a'
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const set = (el, key, value) => el.style.setProperty(key, value, 'important')

// Run on a clone before serialization, undo snapshots, or duplicating a subtree.
// The editor creates no wrappers around the site's original text and media.
export function cleanCanvas(root) {
  for (const extra of root.querySelectorAll('[' + ui + ']')) extra.remove()
  const reset = el => {
    if (el.hasAttribute(editing)) {
      el.removeAttribute('contenteditable')
      el.removeAttribute(editing)
    }
    el.removeAttribute(moving)
  }
  if (root.nodeType === 1) reset(root)
  for (const el of root.querySelectorAll('[' + editing + '],[' + moving + ']')) reset(el)
  return root
}

function visible(el) {
  if (!el || el.closest('[hidden],[inert],.sr-only,.screen-reader-text,.visually-hidden,[' + ui + ']')) return false
  const r = el.getBoundingClientRect()
  if (r.width < 3 || r.height < 3) return false
  if (el.checkVisibility && !el.checkVisibility({ opacityProperty:true, visibilityProperty:true })) return false
  const style = el.ownerDocument.defaultView.getComputedStyle(el)
  return style.visibility === 'visible' && style.opacity !== '0'
}

function directText(el) {
  return Array.from(el.childNodes).some(n => n.nodeType === 3 && n.data.trim())
}

function canType(el) {
  if (!el || el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.matches(nontext)) return false
  if (!directText(el) && !el.matches(textBlocks + ',span,strong,small,em,b,i')) return false
  if (!el.textContent.trim() && Array.from(el.children).some(child => child.localName !== 'br')) return false
  // Do not turn an entire layout, picture or nested list into one typing host.
  return !el.querySelector(nontext + ',div,section,article,aside,header,footer,ul,ol,table,p,figure,h1,h2,h3,h4,h5,h6')
}

function firstText(el) {
  if (!el) return null
  if (directText(el) && canType(el)) return el
  for (const part of el.querySelectorAll('*')) {
    if (directText(part) && canType(part) && visible(part)) return part
  }
  return canType(el) ? el : null
}

function preferredText(doc, preferred, all) {
  if (preferred?.nodeType === 1 && preferred.ownerDocument === doc &&
      preferred !== doc.body && doc.body.contains(preferred) && visible(preferred)) {
    return canType(preferred) ? preferred : firstText(preferred)
  }
  if (typeof preferred !== 'string') return null
  const normalize = value => value.replace(/\s+/gu, '').toLowerCase()
  const wanted = normalize(preferred)
  if (!wanted) return null
  // Find an exact run first. Fall back to a heading split across inline tags.
  const possible = all.filter(el => (directText(el) || el.matches(textBlocks)) &&
    normalize(el.textContent) === wanted && canType(el) && visible(el))
  return possible.find(el => directText(el) && el.closest('h1,h2,h3,h4,h5,h6,[role="heading"]')) ||
    possible.find(directText) || possible[0] || null
}

function pointText(doc, x, y) {
  const point = doc.caretPositionFromPoint?.(x, y)
  const node = point?.offsetNode || doc.caretRangeFromPoint?.(x, y)?.startContainer
  return node?.nodeType === 3 ? node.parentElement : null
}

function targetAt(doc, event) {
  const el = event.target
  if (!el?.closest || !doc.body?.contains(el) || el === doc.body) return null
  const image = el.closest(media)
  if (image) return image
  if (el.closest(controls)) return null
  if (el.matches('picture')) return el.querySelector('img') || el
  // Find the actual typographic run in nested headings, links and cards.
  // Only inspect descendants of the hit element, never nearby unrelated text.
  if (el.children.length) {
    const part = pointText(doc, event.clientX, event.clientY)
    if (part && el.contains(part) && canType(part)) {
      const rect = part.getBoundingClientRect()
      if (event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom) return part
    }
  }
  if (el.matches(textBlocks) && !directText(el)) return firstText(el) || el
  return el
}

// Find an element even when another layer covers it, or when a responsive
// variant has hidden it. These are references to this document only.
export function canvasItems(doc) {
  const items = []
  if (!doc?.body || !doc.defaultView) return items
  for (const el of doc.body.querySelectorAll('*')) {
    if (el.closest('svg') && !el.matches('svg') || el.matches('style,script,link,noscript,source,template,'+controls)) continue
    const photo = el.matches(media)
    const background = !photo && doc.defaultView.getComputedStyle(el).backgroundImage.includes('url(')
    const direct = !photo && Array.from(el.childNodes).filter(n=>n.nodeType===3).map(n=>n.data.trim()).join(' ').trim()
    const group = el.matches('header,footer,section,nav,article,main,figure')
    if (!photo && !background && !direct && !group && !el.matches('button,a[href]')) continue
    const kind = photo ? (el.matches('svg') ? 'Graphic' : el.matches('video') ? 'Poster' : 'Image')
      : background ? 'Background' : el.closest('h1,h2,h3,h4,h5,h6') ? 'Heading'
      : el.closest('a') ? 'Link' : el.closest('button') ? 'Button' : group ? 'Section' : 'Text'
    let name = direct || el.getAttribute('alt') || el.getAttribute('aria-label') ||
      (group && el.querySelector('h1,h2,h3,h4,h5,h6')?.textContent) ||
      (el.matches('button,a') && el.textContent) || el.getAttribute('title')
    if (!name && photo && /^https:/.test(el.getAttribute('src')||''))
      name = el.getAttribute('src').split('?')[0].split('/').pop()
    const label = (name || (group ? el.localName : kind)).replace(/\s+/g,' ').trim().slice(0,240)
    items.push({el,label,kind,hidden:!visible(el),picture:photo || background})
  }
  return items
}

function makeLayer(doc) {
  const host = doc.createElement('div')
  host.setAttribute(ui, '')
  host.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;inset:0!important;' +
    'z-index:2147483647!important;pointer-events:none!important;contain:strict!important;direction:ltr!important;'
  const shadow = host.attachShadow({ mode: 'open' })
  // No text or HTML from the imported page is interpolated into this markup.
  shadow.innerHTML = `
    <style>
      [hidden] {display:none!important}
      div,button {position:absolute;box-sizing:border-box;pointer-events:none}
      div {border-radius:3px;box-shadow:0 0 0 2px #2457ed,0 0 0 3px #ffffffc7}
      div.hover {box-shadow:0 0 0 1.5px #2860f0;background:#2457ed0a}
      button {pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;display:flex;
        align-items:center;justify-content:center;gap:4px;color:white;background:#2252e4;padding:0;
        border:2px solid white;border-radius:8px;box-shadow:0 2px 6px #00134335;font:600 12px/1 system-ui}
      .move {cursor:grab;width:68px;height:30px}
      .move:active {cursor:grabbing}
      .resize {cursor:nwse-resize;width:24px;height:24px;border-radius:50%}
      button:hover,button:focus-visible {background:#0d329b}
      button:focus-visible {outline:2px solid #12204c;outline-offset:1px}
      svg {display:block;pointer-events:none}
      @media(pointer:coarse){.resize{width:34px;height:34px}.move{height:36px;width:76px}}
    </style>
    <div hidden class="hover"></div><div hidden class="selected"></div>
    <button hidden type="button" class="move" aria-label="Move selection" title="Drag to move or use the arrow keys">
      <svg width="14" height="16" viewBox="0 0 14 16" fill="currentColor" aria-hidden="true">
        <circle cx="4" cy="3" r="1.4"/><circle cx="10" cy="3" r="1.4"/><circle cx="4" cy="8" r="1.4"/>
        <circle cx="10" cy="8" r="1.4"/><circle cx="4" cy="13" r="1.4"/><circle cx="10" cy="13" r="1.4"/>
      </svg>Move
    </button>
    <button hidden type="button" class="resize" aria-label="Resize selection" title="Drag to resize or use the arrow keys">
      <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" stroke-width="1.65" fill="none" stroke-linecap="round" aria-hidden="true">
        <path d="M2 2l10 10M2 7V2h5m0 10h5V7"/>
      </svg>
    </button>`
  doc.documentElement.appendChild(host)
  const rule = doc.createElement('style')
  rule.setAttribute(ui, '')
  rule.textContent = '[' + moving + ']{transition:none!important}[' + editing + ']{outline:none!important;cursor:text!important;user-select:text!important;-webkit-user-select:text!important}'
  doc.head.appendChild(rule)
  const by = s => shadow.querySelector('.' + s)
  return { host, rule, hover: by('hover'), selected: by('selected'), move: by('move'), resize: by('resize') }
}

// Computed translate can contain calc() and percentages. Keep those responsive
// offsets and the original transform, rotation and scale independent.
function translation(value) {
  if (!value || value === 'none') return ['0px', '0px']
  const parts = []
  let depth = 0, start = 0
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++
    if (value[i] === ')') depth--
    if (value[i] === ' ' && !depth) {
      parts.push(value.slice(start, i))
      start = i + 1
    }
  }
  parts.push(value.slice(start))
  if (parts.length === 1) parts.push('0px')
  return parts
}

function offset(value, step) {
  if (!step) return value
  if (/^-?[\d.]+px$/.test(value)) return parseFloat(value) + step + 'px'
  return 'calc(' + value + (step < 0 ? ' - ' : ' + ') + Math.abs(step) + 'px)'
}

// A cropped hero can contain a portrait photo. Resizing it should retain
// the displayed frame, even after the image is replaced.
export function retainFrame(el, rect = el.getBoundingClientRect()) {
  if (!el.matches(media) || !rect.width || !rect.height) return
  set(el, 'aspect-ratio', rect.width + ' / ' + rect.height)
  set(el, 'height', 'auto')
}

function measure(el, resize) {
  const st = el.ownerDocument.defaultView.getComputedStyle(el)
  const rect = el.getBoundingClientRect()
  return {
    el, resize, rect, original: el.getAttribute('style'),
    inline: st.display === 'inline' && !el.matches(media),
    axes: translation(st.translate),
    // Translating a non-replaced inline box has no effect. Preserve its
    // original line breaks by offsetting each fragment in normal flow.
    left: st.position === 'relative' && st.left !== 'auto' ? st.left : '0px',
    top: st.position === 'relative' && st.top !== 'auto' ? st.top : '0px',
  }
}

function adjust(g, dx, dy) {
  const { el, rect, axes, resize } = g
  if (g.inline && !resize) {
    set(el, 'position', 'relative')
    set(el, 'right', 'auto')
    set(el, 'bottom', 'auto')
    set(el, 'left', offset(g.left, dx))
    set(el, 'top', offset(g.top, dy))
    return
  }
  if (resize) {
    if (g.inline) set(el, 'display', 'inline-block')
    const delta = dx || dy
    const width = clamp(Math.round(rect.width + delta), 20, 12000)
    set(el, 'box-sizing', 'border-box')
    set(el, 'width', width + 'px')
    set(el, 'max-width', '100%')
    set(el, 'min-width', '0')
    retainFrame(el,rect)
  } else {
    const translated = [offset(axes[0], dx), offset(axes[1], dy), ...axes.slice(2)]
    set(el, 'translate', translated.join(' '))
  }
}

export function attachCanvas(doc, callbacks = {}) {
  const { onSelect, onCommit, onLink, onHint, onUndo, preview = false } = callbacks
  const win = doc.defaultView
  const layer = preview ? null : makeLayer(doc)
  const detach = []
  const listen = (node, type, fn) => {
    node.addEventListener(type, fn, true)
    detach.push(() => node.removeEventListener(type, fn, true))
  }
  let selected = null, hovered = null, drag = null, frame = 0, disposed = false
  const observer = layer && win.ResizeObserver ? new win.ResizeObserver(schedule) : null
  observer?.observe(doc.documentElement)

  function draw() {
    if (!layer || disposed) return
    const w = doc.documentElement.clientWidth, h = win.innerHeight
    function box(node, el) {
      const rect = el?.isConnected && el.getBoundingClientRect()
      node.hidden = !rect || !rect.width || !rect.height || rect.right < 0 || rect.left > w || rect.bottom < 0 || rect.top > h
      if (node.hidden) return null
      node.style.cssText = 'left:' + (rect.left - 2) + 'px;top:' + (rect.top - 2) + 'px;width:' +
        (rect.width + 4) + 'px;height:' + (rect.height + 4) + 'px'
      return rect
    }
    box(layer.hover, !drag && hovered !== selected ? hovered : null)
    const rect = box(layer.selected, selected)
    const { move, resize } = layer
    // Do not hide a handle holding pointer capture while moving off screen.
    move.hidden = resize.hidden = !rect && !drag
    if (!rect) return
    const mx = clamp(rect.left - 3, 3, w - move.offsetWidth - 3)
    const top = rect.top - move.offsetHeight - 4
    const my = top >= 2 ? top : rect.bottom + move.offsetHeight + 6 < h ? rect.bottom + 4 : 4
    move.style.left = mx + 'px'
    move.style.top = clamp(my, 2, h - move.offsetHeight - 2) + 'px'
    resize.style.left = clamp(rect.right - resize.offsetWidth / 2, 3, w - resize.offsetWidth - 3) + 'px'
    resize.style.top = clamp(rect.bottom - resize.offsetHeight / 2, 2, h - resize.offsetHeight - 2) + 'px'
  }
  function schedule() {
    if (frame || disposed || !layer) return
    frame = win.requestAnimationFrame(() => { frame = 0; draw() })
  }
  function endTyping(el) {
    if (el?.hasAttribute(editing)) {
      el.removeAttribute('contenteditable')
      el.removeAttribute(editing)
    }
  }
  function select(el) {
    if (preview || disposed) return null
    if (el && (el.ownerDocument !== doc || !doc.body.contains(el) || el === doc.body)) el = null
    if (el === selected) { schedule(); return selected }
    if (drag) finish(false)
    endTyping(selected)
    if (selected) observer?.unobserve(selected)
    selected = el || null
    if (selected) observer?.observe(selected)
    hovered = null
    draw()
    onSelect?.(selected)
    return selected
  }
  function refresh() {
    if (disposed || !layer) return
    if (selected && !selected.isConnected) select(null)
    else { draw(); onSelect?.(selected) }
  }
  function commit() {
    if (disposed) return
    onCommit?.()
    refresh()
  }
  function beginTyping(el, focus) {
    if (!canType(el)) return
    el.setAttribute(editing, '')
    // Plain text edits avoid rich clipboard insertion. An explicit paste
    // handler below covers browsers without plaintext-only support.
    el.setAttribute('contenteditable', 'plaintext-only')
    if (!el.isContentEditable) el.setAttribute('contenteditable', 'true')
    if (focus) el.focus({preventScroll: true})
  }
  function pick(image, preferred) {
    if (disposed || !layer) return null
    const all = Array.from(doc.body.querySelectorAll('*'))
    const match = image ? null : preferredText(doc, preferred, all)
    let candidates
    if (match) candidates = [match]
    else if (image) {
      candidates = all.filter(el => {
        if (el.matches('picture,source') || el.closest('svg') && !el.matches('svg')) return false
        if (!visible(el)) return false
        return el.matches(media) || win.getComputedStyle(el).backgroundImage.includes('url(')
      })
    } else {
      candidates = all.filter(el => directText(el) && canType(el) && visible(el))
    }
    if (!candidates.length) {
      onHint?.(image ? 'No visible image found. Try selecting a background on the page.' : 'No editable text found on this page.')
      return null
    }
    const index = candidates.indexOf(selected)
    const main = candidates.find(el => image
      ? el.getBoundingClientRect().width >= 120 && !el.closest('header,nav,footer')
      : el.closest('h1,[role="heading"]')) || candidates.find(el => el.closest('main,article'))
    const el = index < 0 ? main || candidates[0] : candidates[(index + 1) % candidates.length]
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
    select(el)
    if (!image) {
      beginTyping(el, true)
      // Select just this run when there are inline links or emphasized spans.
      // Replacing it should not delete other markup in the same heading.
      const selection = doc.getSelection()
      const runs = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.data.trim())
      const run = runs.sort((a, b) => b.length - a.length)[0]
      if (selection && el.children.length && run) {
        const r = doc.createRange()
        r.setStart(run, run.length - run.data.trimStart().length)
        r.setEnd(run, run.data.trimEnd().length)
        selection.removeAllRanges()
        selection.addRange(r)
      } else selection?.selectAllChildren(el)
    }
    schedule()
    return el
  }
  function finish(keep) {
    if (!drag) return
    const g = drag
    drag = null
    if (g.handle.hasPointerCapture?.(g.id)) g.handle.releasePointerCapture(g.id)
    g.el.removeAttribute(moving)
    if (!keep && g.started) {
      if (g.original == null) g.el.removeAttribute('style')
      else g.el.setAttribute('style', g.original)
    }
    if (keep && g.started && g.el.getAttribute('style') !== g.original) commit()
    else schedule()
  }
  function startDrag(e, resize) {
    if (!selected || drag || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const handle = e.currentTarget
    handle.focus({preventScroll:true})
    endTyping(selected)
    drag = { ...measure(selected, resize), id: e.pointerId, x: e.clientX, y: e.clientY, handle }
    handle.setPointerCapture?.(e.pointerId)
  }
  function moveDrag(e) {
    if (!drag || drag.id !== e.pointerId) return
    let dx = Math.round(e.clientX - drag.x), dy = Math.round(e.clientY - drag.y)
    if (!drag.started && Math.abs(dx) + Math.abs(dy) < 3) return
    e.preventDefault()
    drag.started = true
    drag.el.setAttribute(moving, '')
    if (e.shiftKey && !drag.resize) {
      if (Math.abs(dx) >= Math.abs(dy)) dy = 0
      else dx = 0
    }
    adjust(drag, dx, dy)
    schedule()
  }
  function keyboard(e) {
    if (e.isComposing) return
    const key = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
      e.preventDefault()
      if (drag) finish(false)
      onUndo?.(key === 'y' || !!e.shiftKey)
      return
    }
    if (!selected) return
    if (e.key === 'Escape') {
      e.preventDefault()
      if (drag) finish(false)
      else select(null)
      return
    }
    if (drag) return
    if (selected.hasAttribute(editing) && selected.contains(e.target)) {
      if (e.key === 'Enter') {
        e.preventDefault()
        if (e.shiftKey) insertText('\n')
        else {
          selected.blur()
          endTyping(selected)
        }
      }
      return
    }
    if (e.key === 'Enter' && e.target !== layer.host && canType(selected)) {
      e.preventDefault()
      beginTyping(selected, true)
      return
    }
    if (!e.key.startsWith('Arrow') || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target !== layer.host && e.target !== doc.body && !selected.contains(e.target)) return
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    adjust(measure(selected, e.composedPath()[0] === layer.resize), dx, dy)
    commit()
  }
  function insertText(value) {
    const selection = doc.getSelection()
    if (!selected?.hasAttribute(editing) || !value || !selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    if (!selected.contains(range.commonAncestorContainer)) return
    const content = doc.createDocumentFragment()
    const lines = value.replace(/\r\n?/g, '\n').split('\n')
    for (const [i, line] of lines.entries()) {
      if (i) content.append(doc.createElement('br'))
      if (line) content.append(doc.createTextNode(line))
    }
    const tail = content.lastChild
    if (!tail) return
    range.deleteContents()
    range.insertNode(content)
    range.setStartAfter(tail)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)
    commit()
  }

  const block = e => e.preventDefault()
  for (const type of ['submit','reset','dragstart','dragover','drop','auxclick']) listen(doc, type, block)
  listen(doc, 'contextmenu', e => {
    if (e.target.closest?.('a,area,' + controls)) block(e)
  })
  listen(doc, 'paste', e => {
    block(e)
    if (layer) insertText(e.clipboardData?.getData('text/plain'))
  })
  listen(doc, 'beforeinput', e => {
    if (!selected?.hasAttribute(editing) || !selected.contains(e.target)) return block(e)
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      block(e)
      onUndo?.(e.inputType === 'historyRedo')
      return
    }
    if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
      block(e)
      return insertText('\n')
    }
    if (!/^(insertText|insertCompositionText|insertFromComposition|insertReplacementText|delete(?!ByDrag))/.test(e.inputType)) block(e)
  })
  listen(doc, 'click', e => {
    if (layer && e.target === layer.host) return
    const a = e.target.closest?.('a,area')
    const action = e.target.closest?.('button,label,' + controls)
    if (a || action || !preview && e.target.closest?.('summary')) block(e)
    if (preview) {
      if (a) {
        const url = a.getAttribute('href') || a.getAttribute('xlink:href')
        if (url) onLink?.(url)
      } else if (action) onHint?.('Forms are inactive in this preview.')
      return
    }
    const el = targetAt(doc, e)
    if (el && el !== selected && !selected?.contains(e.target)) select(el)
    if (selected?.contains(e.target) && doc.activeElement !== selected && canType(selected)) {
      beginTyping(selected, true)
      // Some links and button hosts consume the default mouse focus action.
      const range = doc.caretRangeFromPoint?.(e.clientX, e.clientY)
      if (range && selected.contains(range.startContainer)) {
        const selection = doc.getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
      }
    }
  })

  if (layer) {
    listen(doc, 'pointerdown', e => {
      if (e.target === layer.host || e.button !== 0 || drag) return
      const el = targetAt(doc, e)
      select(el)
      // Set the host before the native mousedown so the browser positions
      // the caret, supports double click and lets users drag to select text.
      if (el) beginTyping(el, false)
    })
    listen(doc, 'pointerover', e => {
      if (drag || e.target === layer.host || e.pointerType === 'touch') return
      hovered = targetAt(doc, e)
      schedule()
    })
    listen(doc, 'pointerout', e => {
      if (!e.relatedTarget || e.relatedTarget === layer.host) {
        hovered = null
        schedule()
      }
    })
    listen(doc, 'input', e => {
      if (selected?.hasAttribute(editing) && selected.contains(e.target)) commit()
    })
    listen(doc, 'keydown', keyboard)
    for (const handle of [layer.move, layer.resize]) {
      listen(handle, 'pointerdown', e => startDrag(e, handle === layer.resize))
      listen(handle, 'lostpointercapture', e => { if (drag?.id === e.pointerId) finish(false) })
    }
    listen(doc, 'pointermove', moveDrag)
    listen(doc, 'pointerup', e => {
      if (drag?.id !== e.pointerId) return
      moveDrag(e)
      finish(true)
    })
    listen(doc, 'pointercancel', e => { if (drag?.id === e.pointerId) finish(false) })
    listen(win, 'blur', e => { if (e.target === win) finish(false) })
    listen(win, 'resize', schedule)
    listen(doc, 'scroll', schedule)
    listen(doc, 'load', schedule)
    listen(doc, 'transitionend', schedule)
    listen(doc, 'animationend', schedule)
  }
  return {
    select, refresh,
    pickText: preferred => pick(false, preferred),
    pickImage: () => pick(true),
    clear: () => select(null),
    dispose() {
      if (disposed) return
      disposed = true
      finish(false)
      endTyping(selected)
      observer?.disconnect()
      if (frame) win.cancelAnimationFrame(frame)
      for (const remove of detach) remove()
      layer?.host.remove()
      layer?.rule.remove()
    },
  }
}
