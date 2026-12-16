import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan, execute } from '../studio/planner.js'
import { example } from '../studio/data.js'
import { schema, blank } from '../studio/model.js'

const propose = (prompt, s = example()) =>
  plan(s, s.pages[0].id, s.pages[0].sections[0]?.id, prompt)

test('photo controls are permanent, scoped to the intended list and previewed separately', () => {
  for (const text of [
    'Add photos to board members',
    'Add a photo field to the Board members collection',
    'Give each board member a headshot',
    'Please add board member photos.',
  ]) {
    const source = example(),
      saved = structuredClone(source)
    const { site, steps, pageId, sectionId } = propose(text, source)
    assert.deepEqual(source, saved)
    const team = site.pages.find((p) => p.path === '/team')
    assert.equal(pageId, team.id)
    const list = site.collections.find((c) => c.name === 'Board members')
    assert.equal(team.sections.find((s) => s.id === sectionId).collection, list.id)
    const photo = list.fields.at(-1)
    assert.equal(photo.type, 'image')
    assert.ok(list.items.every((item) => item.values[photo.id] === ''))
    assert.equal(steps.length, 1)
    assert.throws(() => propose(text, site), /already has/)
    assert.doesNotThrow(() => schema.parse(site))
  }
})

test('custom field types and names are preserved, including selected list', () => {
  const { site, pageId, sectionId } = propose('Add a link field called LinkedIn to Board members')
  const fields = site.collections.find((c) => c.name === 'Board members').fields
  assert.equal(fields.at(-1).label, 'LinkedIn')
  assert.equal(fields.at(-1).type, 'link')
  const next = plan(site, pageId, sectionId, 'Add a date field called Term start').site
  assert.equal(next.collections.find((c) => c.name === 'Board members').fields.at(-1).type, 'date')
})

test('one archive rule is shared by all views and records are retained', () => {
  const input = example()
  const events = input.collections.find((c) => c.name === 'Events')
  events.archive = false
  const { site, steps } = propose('Archive expired events everywhere', input)
  const edited = site.collections.find((c) => c.name === 'Events')
  assert.equal(edited.archive, true)
  assert.deepEqual(edited.items, events.items)
  assert.match(steps[0], /Home, Events/)
  assert.throws(() => propose('Archive past events', site), /already/)
  assert.throws(() => propose('Archive my novels', input), /couldn’t find/)
})

test('can work on a new page and reuse the existing collection without copying data', () => {
  const before = example()
  const { site, pageId, sectionId } = propose(
    'Create a volunteer page; Show Events on this page',
    before,
  )
  const page = site.pages.find((p) => p.id === pageId)
  assert.equal(page.path, '/volunteer')
  assert.equal(page.sections.length, 4)
  assert.equal(
    page.sections.find((s) => s.id === sectionId).collection,
    before.collections.find((c) => c.name === 'Events').id,
  )
  assert.deepEqual(site.collections, before.collections)
  assert.throws(() => propose('Create a Volunteer page', site), /already/)
})

test('reusable services list is inferred from an ordinary task', () => {
  const { site } = propose('Add a Services collection with Price and Description', blank())
  assert.deepEqual(
    site.collections.at(-1).fields.map((f) => f.label),
    ['Name', 'Price', 'Description'],
  )
  assert.equal(site.pages[0].sections[0].collection, site.collections.at(-1).id)
})

test('announcement start and end dates must be real and ordered', () => {
  const result = propose(
    'Add a banner saying Summer registration is open from 2027-01-01 until 2027-06-30',
  )
  const top = result.site.pages[0].sections[0]
  assert.equal(top.type, 'banner')
  assert.equal(top.title, 'Summer registration is open')
  assert.equal(top.start, '2027-01-01')
  assert.equal(top.end, '2027-06-30')
  assert.throws(() => propose('Announce Alert through 2027-02-30'))
  assert.throws(() => propose('Announce Alert from 2027-01-20 until 2027-01-01'))
  assert.throws(() => propose('Announce Alert until next month'))
})

test('move named or selected sections, then copy without id collisions', () => {
  const result = propose(
    'Move Events above Programs; Duplicate this section; Move this section to the top',
  )
  const parts = result.site.pages[0].sections
  assert.deepEqual(
    parts.map((p) => p.type),
    ['collection', 'hero', 'collection', 'collection'],
  )
  assert.equal(parts[0].collection, parts[2].collection)
  assert.notEqual(parts[0].id, parts[2].id)
  assert.equal(parts[0].id, result.sectionId)
})

test('add a new section and a link to the organization’s own external form', () => {
  const { site } = propose(
    'Add a text section called How to join; Add a Sign up button to https://example.org/form',
  )
  assert.equal(site.pages[0].sections[1].action, site.actions.at(-1).id)
  assert.equal(site.actions.at(-1).checked, false)
  assert.equal(site.actions.at(-1).url, 'https://example.org/form')
  assert.equal(site.actions.at(-1).label, 'Sign up')
})

test('no destructive, unknown, HTML, publish or unsafe URL operations, even from model output', () => {
  const input = example(),
    saved = structuredClone(input)
  for (const op of [
    { op: 'publish' },
    { op: 'delete' },
    { op: 'page', name: '<script>' },
    { op: 'page', name: 'New', html: '<b>' },
    { op: 'link', label: 'Sign up', url: 'javascript:alert(1)' },
    { op: 'link', label: 'Pay', url: 'https://a:b@example.com' },
    { op: 'move', where: 'before', section: 'Programs', target: 'Unknown' },
    { op: 'field', collection: 'Events', label: 'Code', type: 'js' },
  ])
    assert.throws(() =>
      execute(input, input.pages[0].id, input.pages[0].sections[1].id, [
        { op: 'page', name: 'FAQs' },
        op,
      ]),
    )
  assert.deepEqual(input, saved)
  assert.throws(() => propose('Add photos to Board members; Publish everything now', input))
  assert.deepEqual(input, saved)
})

test('rejects ambiguous selection and unsafe destination replacement', () => {
  const { site } = propose('Duplicate Events')
  assert.throws(() => propose('Move Events above Programs', site), /More than one/)
  assert.throws(
    () => propose('Add a Pay button to https://example.org/form'),
    /already has a button/,
  )
  assert.throws(() => propose('Add a field called Name'), /list first/)
})

test('reuse a verified destination without copying it and schedule just one section', () => {
  const before = example()
  const { site } = propose(
    'Add a FAQ section; Reuse the Donate button; Show this section from 2027-01-01 through 2027-01-31',
    before,
  )
  assert.deepEqual(site.actions, before.actions)
  const faq = site.pages[0].sections[1]
  assert.equal(faq.type, 'faq')
  assert.equal(faq.action, site.navAction)
  assert.equal(faq.start, '2027-01-01')
  assert.equal(faq.end, '2027-01-31')
  assert.throws(() => propose('Show this section from 2027-01-03 until 2027-01-01'))
})

test('field and photo section requests route to different tools', () => {
  const { site } = propose('Add a photo section; Add a photo to the board members section')
  assert.equal(site.pages[0].sections[1].type, 'photo')
  assert.equal(site.collections.find((c) => c.name === 'Board members').fields.at(-1).type, 'image')
})

test('a sign-up command following a volunteer page selects the sign-up section', () => {
  const { site } = propose(
    'Add a volunteer page; Add a Volunteer button to https://example.org/form',
  )
  assert.equal(site.pages.at(-1).sections.at(-1).action, site.actions.at(-1).id)
})

test('a new searchable directory uses the same records on each page', () => {
  const { site } = propose(
    'Add a Resources collection with Phone and Address; Make Resources searchable',
  )
  const resources = site.collections.find((c) => c.name === 'Resources')
  assert.equal(resources.search, true)
  assert.equal(resources.fields.length, 3)
})
