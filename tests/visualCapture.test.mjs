import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { example } from '../studio/data.js'
import { block } from '../studio/model.js'

// Exercise the same JSX, CSS and embedded asset loaders as the editor.
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../studio/visualCapture.jsx', import.meta.url))],
  bundle: true,
  write: false,
  minify: true,
  format: 'esm',
  loader: { '.css': 'text', '.svg': 'dataurl', '.woff2': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
})
const code = Buffer.from(bundle.outputFiles[0].contents).toString('base64')
const { captureSite, captureViews, collisions, viewPlan } = await import('data:text/javascript;base64,' + code)

test('Visual capture isolates the visitor page, including same-list fields hidden only there', () => {
  const site = example()
  const home = site.pages[0]
  home.sections.push(block('banner', { title: 'staff plans', hidden: true }))
  home.sections.push(block('banner', { title: 'unreleased story', start: '2027-02-11' }))
  home.sections.push(block('banner', { title: 'old story', end: '2027-02-09' }))
  home.sections[0].body = 'private copy'
  home.sections[0].frames = { body: { hidden: true } }
  const person = site.collections[0].items[0]
  person.values.summary = 'private on home'
  home.sections[1].frames = { ['item_' + person.id + '_summary']: { hidden: true } }
  site.notes.push('staff note')
  site.pages[1].description = 'private metadata'
  const projected = captureSite(site, home.id, '2027-02-10')
  const text = JSON.stringify(projected)
  assert.doesNotMatch(text, /staff plans|unreleased story|old story|private|staff note|Elena Chen/)
  assert.match(text, /A garden for everyone/)
  assert.match(text, /Grow your own/)
  assert.equal(projected.pages[1].sections.length, 0)
  assert.equal(projected.pages[1].name, 'Programs')
  assert.equal(home.sections[0].body, 'private copy')
  assert.equal(captureSite(site, site.pages[1].id, '2027-02-10').collections[0].items[0].values.summary, 'private on home')
  assert.throws(() => captureSite(site, 'deleted-page'), /Choose a page/)
})

test('Short views stay full size and long views keep the target plus a fitted overview', () => {
  for (const width of [1200, 390]) {
    const short = viewPlan(width, 900, 650)
    assert.equal(short.total, width)
    assert.equal(short.crop, 900)
    assert.equal(short.top, 0)
    const long = viewPlan(width, 8400, 5300)
    assert.ok(long.side > 0)
    assert.ok(long.top < 5300 && long.top + long.crop > 5300)
    assert.ok(long.height * long.scale <= long.crop + 0.001)
    const bottom = viewPlan(width, 8400, 8390)
    assert.equal(bottom.top + bottom.crop, bottom.height)
    assert.equal(viewPlan(width, 8000).top, 0)
  }
})

test('Layout checks report real intersections while ignoring adjacent boxes and rounding errors', () => {
  const card = (key, x, y) => ({
    key,
    rect: { left: x, top: y, right: x + 100, bottom: y + 50, width: 100, height: 50 },
  })
  const title = card('title', 12, 0)
  assert.deepEqual(collisions([title, card('image', 112, 0), card('text', 12, 49)]), [])
  assert.deepEqual(collisions([card('image', 42, 20), title]), ['title overlaps image'])
  assert.equal(collisions(Array(25).fill(title)).length, 3)
})

test('A canceled capture never attempts to mount a second copy of the page', async () => {
  const site = example()
  const signal = AbortSignal.abort()
  await assert.rejects(captureViews({ site, pageId: site.pages[0].id, signal }), { name: 'AbortError' })
})
