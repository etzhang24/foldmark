import test from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8 } from 'fflate'
import { archiveAssets, buildArchive, pageRoutes } from '../studio/preserveExport.js'

const root = 'https://community.example.org/'
const route = p => ({ url: root + p, html: '' })

test('Static archives preserve nested local navigation, anchors and outside destinations', () => {
  const routing = pageRoutes([route(''), route('programs/'), route('programs/tutoring'), route('give')])
  assert.deepEqual(routing.paths, ['index.html', 'programs/index.html', 'programs/tutoring/index.html', 'give/index.html'])
  assert.equal(routing.href(0, root + 'programs#calendar'), 'programs/index.html#calendar')
  assert.equal(routing.href(0, 'https://www.community.example.org/programs?utm_source=email#calendar'), 'programs/index.html#calendar')
  assert.equal(routing.href(0, '/programs?page=2'), root + 'programs?page=2')
  assert.equal(routing.href(1, root + 'programs/tutoring#apply'), 'tutoring/index.html#apply')
  assert.equal(routing.href(2, '/give/'), '../../give/index.html')
  assert.equal(routing.href(2, '/'), '../../index.html')
  assert.equal(routing.href(1, root + 'programs/#home'), '#home')
  assert.equal(routing.href(1, '#home'), '#home')
  assert.equal(routing.href(1, 'mailto:staff@example.org'), 'mailto:staff@example.org')
  assert.equal(routing.href(2, root + 'other/'), root + 'other/')
  assert.equal(routing.href(2, 'https://another.example.org/give'), 'https://another.example.org/give')
  assert.equal(routing.href(1, 'javascript:alert(1)'), '')
})

test('Archive filenames cannot collide or escape on macOS, Windows or Linux', () => {
  const { paths } = pageRoutes(['', 'NEWS/', 'news/', 'news/index.html', 'aux', 'lpt1',
    '%2F..%2Fhost', 'assets/index.html', '-%2e%2e-', 'news?edition=2', '__proto__', 'a%5cb'].map(route))
  assert.equal(new Set(paths.map(p => p.toLowerCase())).size, paths.length)
  for (const path of paths) {
    assert.match(path, /^([a-z0-9_-]+\/)*index\.html$/)
    assert.doesNotMatch(path, /^(?:assets|aux|lpt1)\//)
  }
})

test('The asset collector packages CORS-readable styles, fonts and images once and resolves nested URLs', async t => {
  const assets = archiveAssets()
  const sheet = root + 'styles/main.css'
  const image = root + 'photos/hero.png'
  const font = root + 'fonts/family.woff2'
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({url, options})
    if (url === sheet) return new Response('@font-face{font-family:body;src:url("../fonts/family.woff2")}h1{background:url(../photos/hero.png)}', { headers: { 'Content-Type': 'text/css; charset=utf-8' } })
    if (url === font) return new Response('wOF2font', { headers: { 'Content-Type': 'font/woff2' } })
    if (url === image) return new Response(new Uint8Array([137,80,78,71,13,10,26,10,0]), { headers: { 'Content-Type': 'image/png' } })
    throw Error('Unavailable')
  })
  assets.discover(sheet, true)
  assets.discover(image)
  const files = {}
  assert.deepEqual(await assets.collect(files), {local:3, external:0})
  assert.equal(requests.length, 3)
  for (const {options} of requests) {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.mode, 'cors')
    assert.equal(options.method, undefined)
    assert.equal(options.headers, undefined)
  }
  assert.equal(assets.mapFrom('about/index.html')(sheet, true), '../assets/1.css')
  assert.equal(assets.mapFrom('index.html')(image), 'assets/2.png')
  const css = strFromU8(files['assets/1.css'])
  assert.match(css, /3\.woff2/)
  assert.match(css, /2\.png/)
  assert.doesNotMatch(css, /https:|\.\.\//)
})

test('Offline and unsafe files stay outside the ZIP with intact public fallback URLs', async t => {
  const assets = archiveAssets()
  const fetched = []
  t.mock.method(globalThis, 'fetch', async url => {
    fetched.push(url)
    if (url.endsWith('lost.jpg')) throw Error('Offline')
    if (url.endsWith('bad.png')) return new Response('<script>alert(1)</script>', { headers: { 'Content-Type': 'image/png' } })
    if (url.endsWith('fake.css')) return new Response('<html>', { headers: { 'Content-Type': 'text/html' } })
    return new Response('large', { headers: { 'Content-Type': 'image/jpeg', 'Content-Length':'90000000' } })
  })
  for (const src of ['lost.jpg', 'bad.png', 'fake.css', 'large.jpg', 'remote.svg']) assets.discover(root + src, src.endsWith('css'))
  for (const url of ['https://localhost/photo.png','https://127.0.0.1/pixel.png','data:text/html,test','javascript:alert(1)']) assert.equal(assets.discover(url), '')
  const files = {}
  assert.deepEqual(await assets.collect(files), {local:0,external:5})
  assert.equal(fetched.length, 4)
  assert.deepEqual(files, {})
  assert.equal(assets.mapFrom('index.html')(root + 'lost.jpg'), root + 'lost.jpg')
})

test('Nested stylesheets resolve against their own origins and stop at import cycles', async t => {
  const assets = archiveAssets()
  const urls = []
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url)
    if (url.endsWith('.jpeg')) throw Error('Offline')
    const body = url.endsWith('/base.css') ? '@import "nest/card.css";' :
      '@import url(../base.css); .card{background-image:url(photo.jpeg)}'
    return new Response(body, { headers: { 'Content-Type':'text/css' } })
  })
  assets.discover(root + 'base.css', true)
  assets.discover(root + 'movie.mp4', false, true)
  const files = {}
  assert.deepEqual(await assets.collect(files), {local:2, external:2})
  assert.deepEqual(urls, [root + 'base.css', root + 'nest/card.css', root + 'nest/photo.jpeg'])
  assert.match(strFromU8(files['assets/1.css']), /3\.css/)
  assert.match(strFromU8(files['assets/3.css']), /1\.css/)
  assert.ok(strFromU8(files['assets/3.css']).includes(root + 'nest/photo.jpeg'))
})

test('Archive assembly rejects empty and excessive page counts before parsing', async () => {
  await assert.rejects(buildArchive([]), /smaller group/)
  await assert.rejects(buildArchive(Array.from({length:101}, () => route(''))), /smaller group/)
})
