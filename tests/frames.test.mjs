import test from 'node:test'
import assert from 'node:assert/strict'
import { File } from 'node:buffer'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { example } from '../studio/data.js'
import { schema } from '../studio/model.js'
import { audit, bundle, releaseId } from '../studio/release.js'
import { importFiles } from '../studio/import.js'

function design() {
  const site = example()
  const hero = site.pages[0].sections[0]
  hero.boxes = [
    { id: 'welcome', type: 'text', text: 'Saturday at the orchard' },
    { id: 'tools', type: 'image', image: 'tools', alt: 'Tools by the potting shed' },
    { id: 'support', type: 'button', action: site.actions[1].id },
  ]
  hero.frames = {
    title: { x: 0, y: 4.75, w: 55, color: '#285234', size: 1.15 },
    body: { align: 'left', bold: true, italic: false },
    image: { layer: 0, ratio: 1.5, fit: 'cover', radius: 8 },
    action: { x: 5.2, hidden: false },
    welcome: { x: 10, y: 51, w: 50, font: 'sans', layer: 4 },
    tools: { x: 65, y: 40, w: 30, ratio: 1, fit: 'contain' },
    support: { x: 10, y: 61, w: 30 },
  }
  return { site, hero }
}

function restore(site) {
  return importFiles([new File([JSON.stringify(site)], 'Garden.json')])
}

test('Preserve old sections and positioned elements across saves and shared editor copies', async () => {
  const old = example()
  assert.deepEqual(schema.parse(old), old)
  const { site, hero } = design()
  const key = 'item_' + 'a'.repeat(91) + '_' + 'b'.repeat(91)
  site.pages[0].sections[1].frames = { [key]: { bold: true }, ['m_' + key]: { w: 92 } }
  const parsed = schema.parse(site)
  const copy = await restore(site)
  assert.deepEqual(copy, parsed)
  assert.deepEqual(copy.pages[0].sections[0].frames, hero.frames)
  assert.equal(copy.pages[0].sections[1].frames[key].bold, true)
  assert.equal(copy.pages[0].sections[1].frames['m_' + key].w, 92)
  assert.equal(copy.pages[0].sections[0].boxes[1].text, '')
  assert.equal(copy.pages[0].sections[0].boxes[1].action, '')
  assert.equal(
    audit(copy).some((issue) => issue.level === 'error'),
    false,
  )
  assert.equal(releaseId(copy), releaseId(parsed))
  copy.pages[0].sections[0].frames.welcome.y += 0.25
  assert.notEqual(releaseId(copy), releaseId(parsed))
})

test('Reject invalid positions and typography while keeping legal edge positions', () => {
  const { site, hero } = design()
  hero.frames.welcome = { x: 96, y: 5000, h: 450, w: 4, size: 3, ratio: 0.15, radius: 100, layer: 100 }
  assert.ok(schema.safeParse(site).success)
  for (const frame of [
    { x: -0.1 },
    { x: 96.01 },
    { y: 5001 },
    { h: -1 },
    { w: 3 },
    { w: 101 },
    { size: 0.45 },
    { size: 4 },
    { layer: -1 },
    { ratio: 6.5 },
    { radius: -5 },
    { x: Infinity },
    { y: NaN },
    { font: 'url(https://example.org)' },
    { color: '#fff;background: red' },
    { align: 'baseline' },
    { fit: 'crop' },
    { hidden: 'true' },
    { bold: 0 },
    { italic: 'yes' },
  ]) {
    hero.frames.welcome = frame
    assert.equal(schema.safeParse(site).success, false, JSON.stringify(frame))
    assert.equal(audit(site)[0].pageId, site.pages[0].id)
  }
})

test('Do not overwrite the section’s own elements or reuse another box identifier', async () => {
  for (const id of [
    'title',
    'body',
    'image',
    'action',
    'item_a_b',
    'm_body',
    'constructor',
    'toString',
    'tools',
  ]) {
    const { site, hero } = design()
    hero.boxes[0].id = id
    await assert.rejects(restore(site))
    assert.throws(() => bundle(site, () => ''), /identifier/)
  }
})

test('Reject missing actions and unsafe images before rendering, and remove unsafe images on import', async () => {
  const { site, hero } = design()
  for (const id of ['', 'missing']) {
    hero.boxes[2].action = id
    assert.throws(() => bundle(site, () => ''), /Connect the button/)
  }
  hero.boxes[2].action = site.actions[0].id
  hero.boxes[1].image = 'https://example.org/private.png'
  assert.throws(() => bundle(site, () => ''), /unsupported image/)
  site.logo = 'data:image/svg+xml;base64,YQ=='
  const copy = await restore(site)
  assert.equal(copy.logo, '')
  assert.equal(copy.pages[0].sections[0].boxes[1].image, '')
  assert.equal(copy.pages[0].sections[0].image, 'park')
  assert.ok(audit(copy).some((issue) => issue.message.includes('empty image box')))
  hero.boxes[1].image = 'tools'
  hero.boxes[1].alt = ''
  assert.ok(audit(site).some((issue) => issue.message.includes('Describe the added image')))
})

test('Export text and image boxes in the public HTML without editing controls', async (t) => {
  const { site, hero } = design()
  const root = join(import.meta.dirname, '..')
  const dir = await mkdtemp(join(root, '.foldmark-render-frames-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  hero.boxes[0].text += ' <open to all>'
  const project = join(dir, 'layout.json')
  const output = join(dir, 'release')
  await writeFile(project, JSON.stringify(site))
  await promisify(execFile)(process.execPath, ['render.mjs', project, output], { cwd: root })
  const html = await readFile(join(output, 'index.html'), 'utf8')
  const body = html.slice(html.indexOf('<body>'), html.indexOf('</body>'))
  // Avoid printing the whole page, with its embedded images, on failure.
  assert.ok(body.includes('Saturday at the orchard &lt;open to all&gt;'))
  assert.ok(body.includes('alt="Tools by the potting shed"'))
  assert.ok(!/contenteditable=|Edit section|Move element|Resize element/i.test(body))
})

test('Responsive grid preserves overlaps and lets a longer paragraph push its button down', async () => {
  const { trackPlan } = await import('../studio/geometry.js')
  const frames = {
    title: { y: 0, h: 25 },
    body: { y: 28, h: 8 },
    action: { y: 38, h: 7 },
    image: { y: 0, h: 39 },
    m_action: { y: 304, h: 8 },
    m_body: { y: 255, h: 37 },
  }
  const ids = ['title', 'body', 'action', 'image']
  const grid = trackPlan(ids, frames)
  assert.deepEqual(grid.gaps, [25, 3, 8, 2, 1, 6])
  assert.equal(grid.rows.get('body'), '3 / 4')
  assert.equal(grid.rows.get('action'), '5 / 7')
  assert.equal(grid.rows.get('image'), '1 / 6')
  assert.deepEqual(trackPlan(ids, frames, 'm_').gaps, [255, 37, 12, 8])
})

test('Old unmeasured placements keep the image beside the headline', async () => {
  const { trackPlan } = await import('../studio/geometry.js')
  const frames = {
    title: { x: 0, y: 0, w: 49 },
    image: { x: 48, y: 2.6, w: 44 },
    body: { x: 0, y: 28, w: 43 },
    action: { x: 0, y: 40, w: 20 },
  }
  const grid = trackPlan(Object.keys(frames), frames)
  assert.equal(grid.rows.get('title'), '1 / 3')
  assert.equal(grid.rows.get('image'), '2 / 5')
})
