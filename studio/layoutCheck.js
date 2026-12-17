// Measure the loaded, scriptless frame itself. Never inspect cross-origin CSS
// rules, probe URLs, unhide responsive controls, or run code from the source.
const protectedArea = [
  '[hidden]', '[inert]', '[aria-hidden="true"]', '[aria-expanded="false"]', '[aria-modal]',
  'nav','menu','dialog','details:not([open])','[popover]','[role="dialog"]','[role="menu"]',
  '[role="navigation"]','[role="tabpanel"]','[role="alertdialog"]','[data-fm-canvas-ui]',
  '.screen-reader-text','.sr-only','.visually-hidden','.hidden','.is-hidden','.hide',
  '[class*="dropdown" i]','[class*="menu" i]','[class*="accordion" i]','[class*="overlay-menu" i]',
  '[class*="drawer" i]','[class*="popup" i]','[class*="modal" i]','[class*="tooltip" i]',
  '[class*="offcanvas" i]','[class*="lightbox" i]','[class*="responsive" i]',
  '[class*="mobile-only" i]','[class*="desktop-only" i]','[class*="hidden-" i]',
].join(',')
const loaders = '#preloader,.preloader,.page-loader,#page-loader,.loading-overlay,.page-loading,' +
  '.loader,.loader-wrapper,.loading-screen,.sqs-loader,.elementor-page-transition,.animsition-loading'
const slides = '.slick-slide,.swiper-slide,.splide__slide,.owl-item,.carousel-item,' +
  '.sqs-gallery-design-stacked .slide,.flexslider .slides > li,.slideshow-slide,.slideshow-reel-slide'
const reveals = '[data-aos],[data-w-id],.wow,.preFade,.preSlide,.preScale,.preClip,' +
  '.elementor-invisible,.wpb_animate_when_almost_visible,.et-waypoint,.reveal,.js-reveal,' +
  '.fade-in,.fade-up,.animate-on-scroll,.scroll-reveal,.sqs-block-image img,.section-background img,' +
  'img.lazyload,img.lazyloaded,img.lazyloading,img.lazy,img.wp-post-image,.wp-block-image img,' +
  '[class*="et_pb_animation_"],[class*="animate-in"],[class*="fadeIn"],[class*="reveal-on-scroll"]'
const transparent = style => Number(style.opacity) === 0 || style.visibility === 'hidden'
const loaded = el => el.complete && el.naturalWidth > 0
const content = el => el.localName === 'img' ? loaded(el) :
  !!(el.textContent.trim() || el.querySelector('img[src],picture,video[poster]'))

function inspect(doc, stop, repaired) {
  const { documentElement: root, body, defaultView: win } = doc
  const width = root.clientWidth, height = root.clientHeight
  const plan = new Map()
  if (!width || !height) return plan
  const style = el => win.getComputedStyle(el)
  const schedule = (el, fixes) => {
    if (!repaired.has(el) && plan.size < 300)
      plan.set(el, { ...plan.get(el), ...fixes })
  }
  const fadeIn = { animation: 'none', transition: 'none', opacity: '1', visibility: 'visible' }
  // Only a full-screen loader devoid of controls can be dismissed.
  for (const el of doc.querySelectorAll(loaders)) {
    if (stop()) return plan
    const rect = el.getBoundingClientRect()
    if (rect.width < width * .9 || rect.height < height * .9 || rect.top > 10 || rect.left > 10 ||
        rect.bottom < height * .9 || rect.right < width * .9 || el.closest(protectedArea) ||
        el.textContent.trim().length > 60 || el.querySelector('a,button,input,textarea,select,main,article')) continue
    const st = style(el)
    if (st.position === 'fixed' || st.position === 'absolute') schedule(el, { display: 'none' })
  }
  const dismissed = plan.size > 0
  for (const el of [root, body]) {
    if (stop()) return plan
    const st = style(el)
    if (transparent(st) && st.display !== 'none' && !el.closest(protectedArea) && content(body))
      schedule(el, fadeIn)
    if (/^(?:hidden|clip)$/.test(st.overflowY) && Math.max(root.scrollHeight, body.scrollHeight) > height + 30 &&
        (dismissed || /(?:^|[\s_-])(?:loading|preload|no-scroll|scroll-locked)(?:$|[\s_-])/.test(el.className) ||
          el.style.overflowY === 'hidden') && !doc.querySelector('dialog[open],[aria-modal="true"]:not([hidden])')) {
      schedule(el, { 'overflow-y': 'auto' })
    }
  }
  // A slider with no visible slide often expects JavaScript to start it.
  // Only restore one already sized slide, never an entire stack of slides.
  const groups = new Map()
  for (const el of doc.querySelectorAll(slides)) {
    if (stop()) return plan
    const parent = el.parentElement
    if (!parent || el.closest(protectedArea) || el.matches('.slick-cloned,.cloned,.swiper-slide-duplicate')) continue
    const box = el.getBoundingClientRect()
    if (box.width < 50 || box.height < 24 || box.left >= width || box.right <= 0) continue
    if (!groups.has(parent)) groups.set(parent, [])
    groups.get(parent).push(el)
  }
  for (const group of groups.values()) {
    if (stop()) return plan
    if (group.some(el => !transparent(style(el)))) continue
    const item = group.find(el => el.matches('.is-active,.swiper-slide-active,.slick-current,.active')) || group[0]
    if (content(item)) schedule(item, fadeIn)
  }
  // The inline opacity plus transform pattern occurs on server-rendered
  // components that rely on an IntersectionObserver to reveal their content.
  for (const el of doc.querySelectorAll(reveals + ',main [style*="opacity"],section [style*="opacity"]')) {
    if (stop()) return plan
    if (el.closest(protectedArea) || el.closest(slides) || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue
    const st = style(el)
    if (st.display === 'none' || st.position === 'fixed') continue
    const image = el.localName === 'img'
    const box = el.getBoundingClientRect()
    if (box.width < 4 || (!image && box.height < 4)) continue
    const known = el.matches(reveals)
    const entry = el.style.opacity === '0' && /translate[XY3d]*\(/i.test(el.style.transform) &&
      st.position !== 'absolute' && el.matches('h1,h2,h3,p,section,article,figure,div')
    if (transparent(st) && (known || entry) && content(el)) {
      const changes = { ...fadeIn }
      if (!image && (known || entry) && st.transform !== 'none') changes.transform = 'none'
      if (el.matches('.preClip')) changes['clip-path'] = 'none'
      schedule(el, changes)
    }
    if (image && known && loaded(el) && box.width >= 64 && box.height < 1 &&
        el.naturalHeight > 8 && st.position !== 'absolute' && el.parentElement?.clientWidth > 0 &&
        !el.hasAttribute('height') && !el.style.height) schedule(el, { height: 'auto' })
  }
  return plan
}

function nextPaint(win, signal) {
  // Background frames may not receive a paint event at all.
  return new Promise(resolve => {
    let frame
    const timer = setTimeout(done, 60)
    function done() {
      clearTimeout(timer)
      if (frame !== undefined) win.cancelAnimationFrame(frame)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    signal?.addEventListener('abort', done, {once:true})
    frame = win.requestAnimationFrame?.(done)
  })
}

export async function checkLayout(doc, { signal, fix = true } = {}) {
  const report = { images:0, missing:0, styles:0, failedStyles:0, fixed:0, issues:[] }
  const win = doc?.defaultView
  if (!win || !doc.body || signal?.aborted) return report
  const deadline = performance.now() + 550
  const stop = () => signal?.aborted || !doc.defaultView || performance.now() > deadline
  const repaired = new Set()
  try {
    if (fix) for (let pass = 0; pass < 2 && !stop(); pass++) {
      // Batch reads before writes, then remeasure after the browser lays out
      // the new state. A revealed parent can expose another stuck child.
      const plan = inspect(doc, stop, repaired)
      if (!plan.size || stop()) break
      for (const [el, changes] of plan) {
        if (stop()) break
        for (const [property, value] of Object.entries(changes))
          el.style.setProperty(property, value, 'important')
        repaired.add(el)
      }
      report.fixed = repaired.size
      if (!stop()) await nextPaint(win, signal)
    }
    if (signal?.aborted || !doc.defaultView) return report
    let pending = 0
    for (const image of doc.querySelectorAll('img')) {
      report.images++
      if (!image.complete) pending++
      else if (!loaded(image)) report.missing++
    }
    for (const link of doc.querySelectorAll('link[rel~="stylesheet"][href]')) {
      if (link.disabled || (link.media && !win.matchMedia(link.media).matches)) continue
      report.styles++
      // Reading sheet.cssRules would throw for most cross-origin styles.
      if (!link.sheet) report.failedStyles++
    }
    const { missing, failedStyles, issues } = report
    if (missing) issues.push(missing + (missing === 1 ? ' image didn’t load.' : ' images didn’t load.'))
    if (pending) issues.push(pending + (pending === 1 ? ' image is still loading.' : ' images are still loading.'))
    if (failedStyles) issues.push(failedStyles + (failedStyles === 1 ? ' stylesheet didn’t load.' : ' stylesheets didn’t load.'))
    const root = doc.documentElement
    if (root.clientWidth && root.scrollWidth > root.clientWidth + 4 &&
        ![root,doc.body].some(el => /^(hidden|clip)$/.test(win.getComputedStyle(el).overflowX)))
      issues.push('Some content extends past the right edge of this view.')
  } catch {
    if (!signal?.aborted) report.issues.push('Check the layout in the preview.')
  }
  return report
}


// Squarespace 7.1 normally measures its overlay header with a script.
// Track it at the current canvas width, unless a designer changed the padding.
export function watchHeader(doc, onChange) {
  const header = doc.querySelector('header.header')
  const first = doc.querySelector('main .page-section')
  const win = doc.defaultView
  if (!header?.querySelector('.header-announcement-bar-wrapper') || !first || !win) return
  const name = '--sqs-first-section-header-offset'
  const sync = () => {
    if (!doc.defaultView || !first.isConnected || !header.isConnected) return
    const css = first.style
    const last = first.getAttribute('data-foldmark-auto-padding')
    if (css.getPropertyPriority('padding-top') === 'important' ||
      (last ? css.paddingTop !== last :
        !(css.getPropertyValue(name) || win.getComputedStyle(first).paddingTop === '100px'))) return
    const height = header.getBoundingClientRect().height
    if (height < 1 || height > 600) return
    const value = height + 'px'
    if (css.paddingTop === value && css.getPropertyValue(name) === value) return
    css.paddingTop = value
    css.setProperty(name, value)
    first.setAttribute('data-foldmark-auto-padding', css.paddingTop)
    onChange()
  }
  const observer = win.ResizeObserver && new win.ResizeObserver(sync)
  observer?.observe(header)
  win.addEventListener('load',sync)
  sync()
  return () => {observer?.disconnect();win.removeEventListener('load',sync)}
}
