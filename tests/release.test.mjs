import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { blank, block, newAction, uid } from '../studio/model.js'
import {
  audit,
  bundle,
  live,
  releaseId,
  safeImage,
  safeLink,
  verifyFiles,
} from '../studio/release.js'

const page = (name, path) => ({
  id: uid(),
  name,
  path,
  description: 'What we do',
  sections: [block('text', { title: name })],
})
function sample() {
  const site = blank('West garden')
  site.pages = [page('Home', '/'), page('Summer', '/seasons/summer')]
  site.navAction = (site.actions[0] = newAction('Programs', '/seasons/summer')).id
  site.redirects = [{ from: '/old.html', to: '/seasons/summer' }]
  site.notes = ['Staff-only note']
  return site
}
const errors = (site) => audit(site).filter((issue) => issue.level === 'error')
const render = (site, p) =>
  `<!doctype html><html><head><title>${p.name}</title></head><body>${site.name}</body></html>`

test('publish a portable public tree with redirect rules and no project file', () => {
  const site = sample()
  site.redirects.push({ from: '/retired', to: 'https://example.org/signup' })
  assert.deepEqual(audit(site), [])
  const files = unzipSync(bundle(site, render))
  assert.deepEqual(Object.keys(files).sort(), [
    '_redirects',
    'index.html',
    'route-map.json',
    'seasons/summer/index.html',
  ])
  assert.equal(
    strFromU8(files._redirects),
    '/old.html /seasons/summer 301\n/retired https://example.org/signup 301\n',
  )
  const map = JSON.parse(strFromU8(files['route-map.json']))
  assert.equal(map.version, releaseId(site))
  assert.deepEqual(map.routes[1], { path: '/seasons/summer', file: 'seasons/summer/index.html' })
  assert.match(strFromU8(files['index.html']), /<head><meta name="foldmark-release"/)
  for (const data of Object.values(files)) assert.doesNotMatch(strFromU8(data), /Staff-only/)
})

test('reject overwriting, ambiguous, or unsupported routes before rendering', () => {
  for (const path of [
    '/',
    '/SEASONS/summer/',
    '/old.html',
    '/_redirects',
    '/route-map.json',
    '/a/../b',
    '../x',
    '//host',
    '/%2F',
    '/a//b',
    '/a?x',
    '/a#b',
    '/data\\file',
    '/NUL',
    '/foo.txt',
    '/a\n/evil',
  ]) {
    const site = sample()
    site.pages.push(page('Next', path))
    assert.ok(errors(site).length > 0, path)
    let called = false
    assert.throws(() =>
      bundle(site, () => {
        called = true
      }),
    )
    assert.equal(called, false)
  }
  const site = sample()
  site.pages.shift()
  assert.ok(errors(site).some((i) => i.message.includes('homepage')))
  assert.doesNotThrow(() => audit({}))
})

test('redirects never overwrite pages or accept injected rules, loops or dangling targets', () => {
  for (const [from, to] of [
    ['/old.html', '/'],
    ['/seasons/summer/', '/'],
    ['/error', '/missing'],
    ['/seasons/summer/index.html', '/'],
    ['/index.html', '/'],
    ['/route-map.json', '/'],
    ['/error', 'http://example.org'],
    ['/error', 'tel:123'],
    ['/error', '/error'],
    ['/error/*', '/'],
    ['/error\n/fake', '/'],
    ['/error', '/ 301\n/fake /'],
    ['/error', '///malformed'],
  ]) {
    const site = sample()
    site.redirects.push({ from, to })
    assert.ok(errors(site).length, from + ' -> ' + to)
  }
})

test('link and image fields only support known sources', () => {
  const site = sample()
  assert.equal(safeLink('/seasons/summer/?a=1#booking', site), '/seasons/summer?a=1#booking')
  for (const value of [
    'tel:+12125550101',
    'mailto:hello@example.org',
    'https://example.org/a',
    'http://example.org/b',
  ]) {
    assert.equal(safeLink(value, site), value)
  }
  for (const value of [
    null,
    '',
    '/missing',
    '//example.org',
    'javascript:alert(1)',
    'data:image/jpeg;base64,x',
    'https://me:password@example.org/',
    'https://bad\\host',
    'mailto:a@b?foo=%0d%0aevil',
    '/seasons/summer#x"',
  ]) {
    assert.equal(safeLink(value, site), '')
  }
  for (const name of ['park', 'plants', 'tools', 'book', 'data:image/png;base64,YQ==']) {
    assert.equal(safeImage(name), name)
  }
  assert.equal(safeImage('https://example.org/remote.png'), '')
  assert.equal(safeImage('data:image/svg+xml;base64,YQ=='), '')
})

test('manual checks are separate from validation and respect closing dates', () => {
  const site = sample()
  const action = newAction('Book', '')
  site.actions.push(action)
  assert.equal(errors(site)[0].actionId, action.id)
  action.status = 'closed'
  assert.deepEqual(errors(site), [])
  action.status = 'waitlist'
  assert.equal(errors(site).length, 1)
  action.url = 'https://example.org/book'
  action.until = '2027-08-02'
  assert.equal(audit(site, '2027-08-02')[0].level, 'warning')
  const id = releaseId(site)
  action.checked = true
  assert.deepEqual(audit(site, '2027-08-02'), [])
  assert.match(audit(site, '2027-08-03')[0].message, /closed/)
  assert.equal(releaseId(site), id)
  action.until = '2027-02-29'
  assert.equal(errors(site).length, 1)
})

test('flag metadata, expired announcements, missing targets and image descriptions', () => {
  const site = sample()
  const home = site.pages[0]
  home.description = ''
  home.sections.push(block('banner', { end: '2027-01-01', title: 'Season closed' }))
  home.sections.push(block('photo', { image: 'park' }))
  assert.equal(audit(site, '2027-01-02').length, 3)
  home.sections[1].start = '2027-03-01'
  home.sections.push(block('collection', { collection: 'lost', action: 'gone' }))
  assert.equal(errors(site).length, 3)
  assert.ok(errors(site).every((i) => i.pageId === home.id))
})

test('review a shared collection once even when shown twice', () => {
  const site = sample()
  const dates = {
    id: uid(),
    name: 'Classes',
    archive: true,
    fields: [
      { id: 'when', type: 'date', label: 'End' },
      { id: 'url', type: 'link', label: 'Sign up' },
    ],
    items: [{ id: uid(), values: { url: 'invalid', when: '2027-14-01' }, action: '' }],
  }
  site.collections.push(dates)
  for (const p of site.pages) p.sections.push(block('collection', { collection: dates.id }))
  assert.equal(errors(site).length, 2)
  dates.items[0].values = { url: 'https://example.org/fall' }
  assert.equal(audit(site).length, 1)
})

test('offline verification detects a missing page and a stale release', async () => {
  const site = sample()
  const files = unzipSync(bundle(site, render))
  const home = new Blob([files['index.html']])
  const summer = new Blob([files['seasons/summer/index.html']])
  const match = async (files) => (await verifyFiles(site, files)).map((r) => r.ok)
  assert.deepEqual(await match([summer]), [false, true])
  site.notes.push('Review with team')
  assert.deepEqual(await match([home, summer]), [true, true])
  site.pages[1].sections[0].body = 'A change'
  assert.deepEqual(await match([home, summer]), [false, false])
})

test('network check omits credentials, reports unavailable pages and honors cancellation', async (t) => {
  const site = sample()
  const home = unzipSync(bundle(site, render))['index.html']
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.referrerPolicy, 'no-referrer')
    if (url.pathname !== '/') throw new Error('Blocked')
    return { ok: true, url: url.href, body: new Blob([home]).stream() }
  })
  await assert.rejects(live(site, 'http://example.org'))
  await assert.rejects(live(site, 'https://example.org/subpath'))
  await assert.rejects(live(site, 'https://example.org', AbortSignal.abort()))
  assert.equal(fetch.mock.calls.length, 0)
  const statuses = await live(site, 'https://example.org')
  assert.deepEqual(
    statuses.map((s) => s.ok),
    [true, false],
  )
})
