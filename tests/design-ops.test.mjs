import { test } from 'node:test'
import assert from 'node:assert/strict'
import { example } from '../studio/data.js'
import { schema } from '../studio/model.js'
import { execute } from '../studio/planner.js'
import { publicSnapshot } from '../studio/snapshot.js'
import { format } from '../worker/schema.mjs'

function run(site, ops, element = '', section = 0) {
  const page = site.pages[0]
  const saved = structuredClone(site)
  try {
    const result = execute(site, page.id, page.sections[section].id, ops, element)
    assert.deepEqual(schema.parse(result.site), result.site)
    return result
  } finally {
    assert.deepEqual(site, saved)
  }
}

test('The agent schema has unique tools for the site, section and phone', () => {
  const rules = format.json_schema.schema.properties.ops.items.anyOf
  const names = rules.map((rule) => rule.properties.op.enum[0])
  assert.equal(new Set(names).size, names.length)
  assert.ok(names.includes('style') && names.includes('sectionStyle'))
  assert.deepEqual(rules[names.indexOf('edit')].properties.device.anyOf[0].enum, ['desktop', 'phone'])
})

test('A design pass preserves content and shared lists while changing one view', () => {
  const source = example()
  const theme = { accent: '#124364', paper: '#fffcf0', font: 'sans' }
  const appearance = { layout: 'list', tone: 'tint', space: 'tight', size: 0.9 }
  const result = run(source, [
    { op: 'style', ...theme },
    { op: 'sectionStyle', section: 'Programs', ...appearance },
  ])
  const expected = structuredClone(source)
  Object.assign(expected, theme)
  Object.assign(expected.pages[0].sections[1], appearance)
  assert.deepEqual(result.site, expected)
  assert.equal(result.sectionId, expected.pages[0].sections[1].id)
  assert.match(result.steps[0], /every page/)
  assert.match(result.steps[1], /90%/)
  assert.equal(publicSnapshot(result.site).accent, theme.accent)
})

test('A low-contrast or incompatible style rejects the whole draft', () => {
  const source = example()
  for (const op of [
    { op: 'style' },
    { op: 'style', accent: '#aaa' },
    { op: 'style', paper: 'transparent' },
    { op: 'style', font: 'Arial' },
    { op: 'style', accent: '#ffffff', paper: '#000000' }, // White sections also need contrast.
    { op: 'style', accent: '#777777', paper: '#ffffff' },
    { op: 'sectionStyle', layout: 'grid' },
    { op: 'sectionStyle', section: 'Programs', layout: 'left' },
    { op: 'sectionStyle', tone: 'accent', hidden: true },
    { op: 'sectionStyle', size: 2.1 },
    { op: 'sectionStyle' },
  ]) {
    assert.throws(() => run(source, [{ op: 'insert', type: 'text', title: 'Intro' }, op]))
  }
  assert.doesNotThrow(() => run(source, [{ op: 'style', accent: '#767676', paper: '#ffffff' }]))
  assert.throws(() =>
    run(source, [
      { op: 'style', accent: '#767676', paper: '#ffffff' },
      { op: 'sectionStyle', tone: 'tint' },
    ]),
  )
})

test('Phone titles inherit desktop size until independently adjusted', () => {
  const result = run(
    example(),
    [
      { op: 'edit', device: 'desktop', frame: { size: 1.5, bold: true } },
      { op: 'edit', device: 'phone', resize: 'smaller' },
      { op: 'edit', device: 'phone', frame: { w: 76 }, placement: 'center' },
    ],
    'title',
  )
  assert.deepEqual(result.site.pages[0].sections[0].frames, {
    title: { size: 1.5, bold: true },
    m_title: { size: 1.25, x: 12, w: 76 },
  })
  assert.equal(result.elementId, 'title')
  assert.match(result.steps.at(-1), /phones/)
})

test('A phone crop keeps shared collection values and desktop frames intact', () => {
  const site = example()
  const key = 'item_' + site.collections[0].items[0].id + '_image'
  const prior = { x: 5, y: 4, w: 50, ratio: 1 }
  site.pages[0].sections[1].frames = { [key]: prior }
  const phone = { op: 'edit', device: 'phone', element: 'selected' }
  const result = run(
    site,
    [{ ...phone, frame: { w: 65, ratio: 2 } }, { ...phone, placement: 'right' }],
    key,
    1,
  )
  assert.equal(result.elementId, key)
  assert.deepEqual(result.site.collections, site.collections)
  assert.deepEqual(result.site.pages[1], site.pages[1])
  assert.deepEqual(publicSnapshot(result.site).pages[0].sections[1].frames, {
    [key]: prior,
    ['m_' + key]: { x: 35, w: 65, ratio: 2 },
  })
  const fixed = run(result.site, [{ ...phone, frame: { w: 85 } }], key, 1)
  assert.equal(fixed.site.pages[0].sections[1].frames['m_' + key].x, 15)
})

test('Phone changes cannot leak to shared copy, hide elements or cross an edge', () => {
  const site = example()
  const phone = { op: 'edit', element: 'title', device: 'phone' }
  for (const op of [
    { ...phone, frame: { x: 24, w: 77 } },
    { ...phone, text: 'Mobile only' },
    { ...phone, frame: { color: '#113355' } },
    { ...phone, frame: { hidden: true } },
    { ...phone, frame: { ratio: 2 } },
    { ...phone, device: 'watch', frame: { size: 1.5 } },
  ]) assert.throws(() => run(site, [op]))
  const result = run(site, [{ ...phone, element: 'image', resize: 'smaller' }])
  assert.deepEqual(result.site.pages[0].sections[0].frames, { m_image: { x: 0, w: 83.33 } })
})
