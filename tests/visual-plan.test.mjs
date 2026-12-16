import test from 'node:test'
import assert from 'node:assert/strict'
import { schema, blank } from '../studio/model.js'
import { plan, execute } from '../studio/planner.js'
import { example } from '../studio/data.js'

function propose(prompt, selected = '', site = example()) {
  const page = site.pages[0]
  const args = [site, page.id, page.sections[0]?.id, prompt, selected]
  const result = Array.isArray(prompt) ? execute(...args) : plan(...args)
  assert.deepEqual(schema.parse(result.site), result.site)
  return { ...result, hero: result.site.pages[0].sections[0] }
}

test('selected copy and styling preview independently from other text and the initial site', () => {
  const site = example()
  const initial = structuredClone(site)
  const { hero, elementId } = propose(
    'Change this text to The garden is open.; Make this bold; Center this text; Make this #006644; Make this larger',
    'body',
    site,
  )
  assert.deepEqual(site, initial)
  assert.equal(elementId, 'body')
  assert.equal(hero.title, initial.pages[0].sections[0].title)
  assert.equal(hero.body, 'The garden is open.')
  assert.deepEqual(hero.frames, {
    body: { bold: true, align: 'center', color: '#006644', size: 1.2 },
  })
  assert.equal(propose('Make the heading bigger').hero.frames.title.size, 1.2)
})

test('image placement, width and cropping use independent frame settings and keep the source', () => {
  assert.deepEqual(propose('Move this image to the right', 'body').hero.frames, {
    image: { x: 56 },
  })
  const result = propose('Move this image to the right; Make this smaller', 'image')
  assert.deepEqual(result.hero.frames.image, { x: 56, w: 36.67 })
  const updated = propose(
    [
      {
        op: 'edit',
        element: 'image',
        frame: { x: 4, y: 12, w: 45, radius: 3, fit: 'contain', ratio: 1.6, layer: 2 },
      },
    ],
    '',
    result.site,
  )
  assert.deepEqual(updated.hero.frames.image, {
    x: 4,
    y: 12,
    w: 45,
    radius: 3,
    fit: 'contain',
    ratio: 1.6,
    layer: 2,
  })
  assert.equal(updated.hero.image, 'park')
})

test('a card shares its text value across pages but keeps its frame in the chosen view only', () => {
  const initial = example()
  const page = initial.pages[0],
    part = page.sections[1]
  const collection = initial.collections.find((c) => c.id === part.collection)
  const item = collection.items[0]
  item.id = 'garden_stories'
  const key = 'item_' + item.id + '_name'
  const result = plan(
    initial,
    page.id,
    part.id,
    'Change this text to New program; Make this bold; Move this to 20%, 30%; Make this 60% wide',
    key,
  )
  assert.equal(result.elementId, key)
  assert.deepEqual(result.site.pages[0].sections[1].frames[key], {
    x: 20,
    y: 30,
    w: 60,
    bold: true,
  })
  assert.equal(result.site.pages[1].sections[0].frames, undefined)
  assert.equal(result.site.collections[0].items[0].values.name, 'New program')
  assert.notEqual(item.values.name, 'New program')
  assert.match(result.steps[0], /everywhere Programs appears/)
  assert.deepEqual(schema.parse(result.site), result.site)
  const img = 'item_' + item.id + '_image'
  const moved = plan(
    initial,
    page.id,
    part.id,
    'Make this image 40% wide; Move this image to the right',
    img,
  )
  assert.deepEqual(moved.site.pages[0].sections[1].frames[img], { w: 40, x: 60 })
  assert.throws(() =>
    plan(initial, page.id, part.id, 'Move this image to 40%, 0%; Make this image 110% wide', img),
  )
  assert.throws(() => plan(initial, page.id, part.id, 'Change this text to New', img))
  assert.throws(() => plan(initial, page.id, part.id, 'Change this to New', 'item_missing_id'))
  const event = initial.collections[1].items[0]
  assert.throws(
    () =>
      plan(
        initial,
        page.id,
        page.sections[2].id,
        'Change this to Today',
        'item_' + event.id + '_date',
      ),
    /dates and links/,
  )
})

test('a new flow text box becomes the next target, including on a blank page', () => {
  const before = propose('Add a text box saying “The garden is open.”', '', blank())
  assert.equal(before.hero.frames, undefined)
  assert.equal(before.hero.boxes[0].text, 'The garden is open.')
  assert.equal(before.hero.boxes[0].id, before.elementId)
  const { hero, elementId } = propose(
    'Add a text box saying Second box; Make this italic; Move this to 12%, 16%; Make this 50% wide',
    '',
    before.site,
  )
  assert.equal(hero.boxes.length, 2)
  assert.equal(hero.boxes[1].id, elementId)
  assert.deepEqual(hero.frames[elementId], { italic: true, x: 12, y: 16, w: 50 })
  assert.equal(hero.frames[before.elementId], undefined)
})

test('a new button can point to an existing page or a supplied HTTPS URL without replacing the first button', () => {
  const before = example()
  for (const url of ['/programs', 'https://example.org/help']) {
    const result = propose('Add a button called Learn more linking to ' + url, '', before)
    const button = result.site.actions.at(-1)
    assert.equal(button.url, url)
    assert.equal(button.label, 'Learn more')
    assert.equal(button.checked, false)
    assert.equal(result.hero.boxes[0].action, button.id)
    assert.equal(result.hero.action, before.pages[0].sections[0].action)
  }
})

test('editing one shared donation button preserves the label on every other page', () => {
  const result = propose([
    { op: 'box', type: 'button', action: 'Donate' },
    { op: 'edit', text: 'Support our work' },
  ])
  const shared = result.site.actions.find((a) => a.id === result.site.navAction)
  const local = result.site.actions.find((a) => a.id === result.hero.boxes[0].action)
  assert.equal(local.url, shared.url)
  assert.notEqual(local.id, shared.id)
  assert.equal(shared.label, 'Donate')
  assert.equal(local.label, 'Support our work')
})

test('duplicating and editing an existing box or frame leaves the original unchanged', () => {
  const seed = propose('Add a text box saying First; Make this bold')
  const result = propose(
    [
      { op: 'duplicate' },
      { op: 'edit', element: seed.elementId, text: 'Duplicate', frame: { bold: false } },
    ],
    '',
    seed.site,
  )
  const [original, duplicate] = result.site.pages[0].sections
  assert.deepEqual(original, seed.hero)
  assert.equal(duplicate.boxes[0].text, 'Duplicate')
  assert.equal(duplicate.frames[seed.elementId].bold, false)
})

test('reject stale selection, unsafe visual requests and invalid destinations atomically', () => {
  const site = example()
  const before = structuredClone(site)
  for (const op of [
    { op: 'edit', element: 'unknown', text: 'test' },
    { op: 'edit', element: '__proto__', frame: { x: 5 } },
    { op: 'edit', element: 'title', frame: { color: 'url(example.org)' } },
    { op: 'edit', element: 'body', frame: { x: 94, w: 80 } },
    { op: 'edit', element: 'body', text: '<script>' },
    { op: 'edit', element: 'image', text: 'No' },
    { op: 'edit', element: 'image', frame: { italic: true } },
    { op: 'box', type: 'image', url: 'https://example.org' },
    ...[
      'https://user:pass@example.org',
      '//example.org',
      '/unknown',
      'javascript:alert(1)',
      'http://example.org',
    ].map((url) => ({ op: 'box', type: 'button', text: 'Go', url })),
  ])
    assert.throws(() =>
      propose([{ op: 'edit', element: 'title', text: 'Temporary title' }, op], '', site),
    )
  assert.throws(() => propose('Make this bold', '', site), /Select a headline/)
  assert.throws(
    () => propose('Add a FAQ section; Add a text box saying Hello', '', site),
    /outside the FAQ/,
  )
  assert.deepEqual(site, before)
})

test('The volunteer page can be tailored in one proposal and reached by its canonical route', () => {
  const result = propose([
    { op: 'page', name: 'Volunteer' },
    { op: 'edit', page: 'Volunteer', section: 'Volunteer with us', element: 'body', text: 'Join a planting day.' },
    { op: 'edit', page: 'Volunteer', section: 'Before you arrive', element: 'body', text: 'Bring water.' },
    { op: 'box', type: 'button', text: 'Volunteer', page: 'Home', section: 'Programs', url: '/volunteer/' },
  ], '', example())
  assert.equal(result.site.actions.at(-1).url, '/volunteer')
  assert.equal(result.site.pages.at(-1).sections[0].body, 'Join a planting day.')
  assert.equal(result.site.pages.at(-1).sections[1].body, 'Bring water.')
})
