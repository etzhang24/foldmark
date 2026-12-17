import test from 'node:test'
import assert from 'node:assert/strict'
import { publicAsset, destination, assetCSS, preparePage } from '../studio/preserve.js'

const base = 'https://www.community.org/programs/mentoring/'

test('Page resources use absolute HTTPS addresses and exclude secrets and local destinations', () => {
  assert.equal(publicAsset('../assets/bg image.jpg',base), 'https://www.community.org/programs/assets/bg%20image.jpg')
  assert.equal(publicAsset('//cdn.community.org/style.css?v=7',base), 'https://cdn.community.org/style.css?v=7')
  assert.equal(publicAsset('http://www.community.org/team',base), 'https://www.community.org/team')
  assert.equal(publicAsset('https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap'),
    'https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap')
  for (const value of [
    null, {}, '', 'file:///usr/share/style.css', 'data:text/plain,test', 'about:blank',
    'https://user:pass@www.community.org/', 'https://localhost/', 'https://192.168.0.3/a',
    'https://0x7f000001/', 'https://[::1]/', 'https://box.internal/', '//site.lan/logo.png',
    'https://www.community.org:8443/', '/asset?access_token=test', '/password-reset/key',
    '/asset?X-Amz-Signature=secret', '/asset?apiKey=secret', '/asset#token=private',
    'javascript:void(0)', 'blob:https://www.community.org/x', 'mailto:staff@community.org',
  ]) assert.equal(publicAsset(value,base), '',String(value))
})

test('Link edits preserve local anchors, phone and email without allowing executable URLs', () => {
  for (const value of ['#schedule','tel:+1-212-555-0100','mailto:staff@community.org?subject=Programs'])
    assert.equal(destination(value,base),value)
  assert.equal(destination('/register/',base),'https://www.community.org/register/')
  for (const value of ['javascript:alert(1)','mailto:test@community.org?body=%0aBCC:other','data:text/html,example',null])
    assert.equal(destination(value,base),'')
})

test('Styles relocate font, photo and stylesheet dependencies in order without changing quoted labels', () => {
  const refs = []
  const css = assetCSS(`
    @import "small.css" screen; @import url(../reset.css);
    /* url(ignored.png) */
    .link::before{content:"url(icon.gif)"}
    @font-face{src:url('../font (latin).woff2') format("woff2")}
    .hero{background:url(/header.jpg),url("https://static.community.org/hero.png")}
    .icon{fill:url(#brand)}
  `,base,(url,sheet)=>{refs.push([url,sheet]);return 'assets/' + refs.length})
  assert.deepEqual(refs, [
    [base + 'small.css',true], ['https://www.community.org/programs/reset.css',true],
    ['https://www.community.org/programs/font%20(latin).woff2',false],
    ['https://www.community.org/header.jpg',false], ['https://static.community.org/hero.png',false],
  ])
  assert.ok(css.includes('@import url("assets/1") screen'))
  assert.ok(css.includes('content:"url(icon.gif)"'))
  assert.ok(css.includes('fill:url("#brand")'))
})

test('Inline photo replacements survive repeated CSS processing and active resources do not', () => {
  const css = assetCSS('background:url(data:image/webp;base64,UklGRg==);color:red;mask:url(https://localhost/bg)',base)
  assert.ok(css.includes('data:image/webp;base64,UklGRg=='))
  assert.equal(css,assetCSS(css,base))
  assert.doesNotMatch(css,/localhost/)
  assert.doesNotMatch(assetCSS('a{background:url("javascript:void(0)")}',base),/javascript:/)
  assert.equal(assetCSS('body{color:red}</style><script>',base),'')
})

test('Page import rejects invalid addresses and oversized input before parsing', () => {
  assert.throws(()=>preparePage('<h1>Hi</h1>','https://127.0.0.1/'),/public website/)
  assert.throws(()=>preparePage(' ',base),/readable HTML/)
  assert.throws(()=>preparePage('x'.repeat(8_000_001),base),/smaller page/)
})

// The same file runs with a DOM installed in a Node test harness. Parsing
// these strings never enables scripts, navigation or a network loader.
if (typeof document !== 'undefined') {
  const parsed = html => {
    const d = document.implementation.createHTMLDocument('')
    d.documentElement.innerHTML = html
    return d
  }
  test('Page markup preserves text, responsive assets, CSS, SVG and navigable internal pages', () => {
    const result = preparePage(`<!doctype html><html lang="es" class="wide"><head>
      <title>La comunidad</title><base href="/public/">
      <link rel="stylesheet" href="main.css"><link rel="preload" as="style" onload="this.rel='stylesheet'" href="more.css">
      <style>.hero{background:url(photos/cover.jpg)}</style></head>
      <body class="home">
        <nav><a href="/stories/">Stories</a><a href="/stories#intro">Same</a><a href="#get-involved">On this page</a>
        <a href="https://other.org/">Other</a><a href="/admin/">Login</a></nav>
        <h1>Read <em>together</em></h1>
        <picture><source data-srcset="a.webp 400w, b.webp 800w">
          <img alt="Reading" data-src="hero.jpg" src="tiny.gif"></picture>
        <svg viewBox="0 0 20 40"><use href="#logo"></use></svg>
      </body></html>`,base)
    const doc = parsed(result.html)
    assert.equal(result.title,'La comunidad')
    assert.match(result.html,/<html lang="es" class="wide">/)
    assert.equal(doc.body.className,'home')
    assert.equal(doc.querySelector('h1').textContent,'Read together')
    assert.equal(doc.querySelectorAll('link[rel="stylesheet"]').length,2)
    assert.equal(doc.querySelector('img').getAttribute('src'),'https://www.community.org/public/hero.jpg')
    assert.equal(doc.querySelector('source').getAttribute('srcset'),
      'https://www.community.org/public/a.webp 400w, https://www.community.org/public/b.webp 800w')
    assert.match(doc.querySelector('style').textContent,/public\/photos\/cover.jpg/)
    assert.equal(doc.querySelector('use').getAttribute('href'),'#logo')
    assert.deepEqual(result.links,[{url:'https://www.community.org/stories/',label:'Stories'}])
    assert.equal(preparePage(result.html,base).html,result.html)
  })

  test('Sanitizing a reopened project leaves no active controls or source privileges', () => {
    const original = `<meta http-equiv="refresh" content="0;url=https://other.org">
      <link rel="preconnect" href="https://other.org"><script>neverRun()</script>
      <h1 onclick="neverRun()" data-fm-canvas-ui autofocus contenteditable>Title</h1>
      <iframe src="https://other.org"></iframe><img src="/px.gif" width="1" height="1">
      <svg><script>neverRun()</script><foreignObject><p>Secret</p></foreignObject>
        <animate attributeName="href"/><use href="https://other.org/icon.svg#logo"></use></svg>
      <template shadowrootmode="open"><img src="/nested.png"></template>
      <form action="/give"><input name="secret" value="secret"><input type="hidden" value="secret">
        <textarea>secret</textarea><button formaction="/give">Give</button></form>
      <a href="javascript:void(0)" ping="/track" target="_top">Bad link</a>`
    const output = preparePage(preparePage(original,base).html,base).html
    const doc = parsed(output)
    assert.doesNotMatch(output,/neverRun|secret|javascript:|https:\/\/other\.org|nested.png|px.gif|data-fm-canvas/i)
    assert.equal(doc.querySelector('script,iframe,foreignObject,animate,template,form,base,[formaction],input:not(:disabled),[contenteditable],[autofocus],[ping],[target]'),null)
    assert.equal(doc.querySelector('button').type,'button')
    assert.equal(doc.querySelector('a').hasAttribute('href'),false)
    assert.equal(doc.querySelectorAll('meta[http-equiv]').length,1)
    assert.match(doc.querySelector('meta[http-equiv]').content,/script-src 'none'/)
    assert.equal(doc.querySelector('meta[name=referrer]').content,'no-referrer')
  })
}

if (typeof document !== 'undefined') {
  const page = html => {
    const d = document.implementation.createHTMLDocument('')
    d.documentElement.innerHTML = preparePage(html,base).html
    return d
  }
  test('A per-letter reveal becomes one editable heading and unrelated hidden labels survive', () => {
    const doc = page(`<h1><span class="reveal"><span class="sr-only">Our mission</span>
      <span class="reveal-word"><span class="reveal-char" style="opacity:0">O</span></span></span></h1>
      <button class="reveal"><span class="sr-only">Show menu</span>Menu</button>`)
    const heading = doc.querySelector('h1 .reveal')
    assert.equal(heading.textContent,'Our mission')
    assert.equal(heading.childElementCount,0)
    assert.ok(doc.querySelector('button .sr-only'))
    heading.textContent = 'Updated mission'
    assert.equal(page(doc.documentElement.outerHTML).querySelector('h1').textContent,'Updated mission')
  })

  test('Brine headers use the configured cells without crossing desktop and mobile navigation', () => {
    const doc = page(`<body class="ancillary-header-branding-position-top-left ancillary-header-primary-nav-position-top-right
      ancillary-header-secondary-nav-position-top-right ancillary-header-social-position-hide ancillary-header-search-position-top-right
      ancillary-header-cart-position-top-right ancillary-mobile-bar-branding-position-top-left">
      <div class="Mobile"><div class="Mobile-bar Mobile-bar--top"><div data-nc-container="top-left"></div></div>
        <div class="Mobile-bar"><a data-nc-element="branding">Mobile logo</a></div></div>
      <div class="Site"><header class="Header Header--top"><div class="Header-inner Header-inner--top">
        <div data-nc-container="top-left"></div><div data-nc-container="top-right"></div>
      </div></header><header class="Header Header--bottom"><div class="Header-inner Header-inner--bottom">
        <a data-nc-element="branding">Desktop logo</a>
        <nav data-nc-element="primary-nav"><a href="/volunteer">Volunteer</a></nav>
        <nav data-nc-element="secondary-nav"><a href="/join">Join us</a></nav>
        <span data-nc-element="social">Social</span><span data-nc-element="cart">Cart</span><span data-nc-element="search">Search</span>
      </div></header></div></body>`)
    assert.equal(doc.querySelector('.Mobile.loaded [data-nc-container="top-left"]').textContent,'Mobile logo')
    assert.equal(doc.querySelector('.Site.loaded .Header--top [data-nc-container="top-left"]').textContent,'Desktop logo')
    assert.equal(doc.querySelector('.Header--top [data-nc-container="top-right"]').textContent,'SearchCartVolunteerJoin us')
    assert.ok(doc.querySelector('[data-nc-element=social][hidden]'))
    doc.querySelector('[data-nc-element=primary-nav] a').textContent = 'Help out'
    const restored = page(doc.documentElement.outerHTML)
    assert.equal(restored.querySelector('.Header--top [data-nc-container="top-right"]').textContent,'SearchCartHelp outJoin us')
    assert.equal(restored.querySelectorAll('[data-nc-element=branding]').length,2)
  })

  test('A static Squarespace banner reveals only its first slide and keeps later edits', () => {
    const doc = page(`<section class="user-items-list-banner-slideshow"><ul class="slides">
      <li class="slide list-item" style="transform: translateX(-9999px)">A</li>
      <li class="slide list-item" style="transform: translateX(-9999px)">B</li></ul></section>`)
    const [first,second] = doc.querySelectorAll('.slides--initialized .slide')
    assert.match(first.style.transform,/translate3d\(0,\s*0,\s*0\)/)
    assert.equal(first.style.getPropertyPriority('transform'),'important')
    assert.equal(second.style.transform,'translateX(-9999px)')
    first.style.transform='translateX(9px)'
    const restored = page(doc.documentElement.outerHTML)
    assert.equal(restored.querySelector('.slide').style.transform,'translateX(9px)')
  })
}
