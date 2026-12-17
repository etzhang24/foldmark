import test from 'node:test'
import assert from 'node:assert/strict'
import { example } from '../studio/data.js'
import { uid, schema } from '../studio/model.js'
import {
  actionScope,
  addRecording,
  eventFields,
  getEvent,
  isEvent,
  newEventList,
  orderedItems,
  repeatDates,
  repeatEvent,
  setEvent,
  sharedOutside,
  translationPending,
  translationStamp,
  updateRegistration,
} from '../studio/events.js'

test('Closing one shift updates its two placements and leaves the five unrelated buttons open', () => {
  const site = example()
  const [shift, clinic] = site.collections[1].items
  const original = shift.action
  const registration = site.actions.find((a) => a.id === original)
  assert.deepEqual(actionScope(site, original), {
    count: 7,
    pages: ['Home', 'Programs', 'Events', 'Give'],
  })
  assert.equal(sharedOutside(site, shift), true)
  const closed = updateRegistration(site, shift, { status: 'closed' })
  assert.equal(shift.action, closed.id)
  assert.equal(closed.status, 'closed')
  assert.equal(sharedOutside(site, shift), false)
  assert.deepEqual(actionScope(site, shift.action), { count: 2, pages: ['Home', 'Events'] })
  assert.equal(clinic.action, original)
  assert.equal(registration.status, 'open')
  assert.equal(actionScope(site, original).count, 5)
  closed.checked = true
  const waited = updateRegistration(site, shift, {
    status: 'waitlist',
    url: 'https://example.org/wait',
  })
  assert.equal(waited, closed)
  assert.equal(waited.checked, false)
  assert.equal(site.actions.length, 4)
  assert.deepEqual(schema.parse(site), site)
})

test('An unplaced collection still owns its button, and navigation and added boxes count too', () => {
  const site = example()
  const hidden = newEventList()
  const original = site.navAction
  const record = { id: uid(), values: {}, action: original }
  hidden.items.push(record)
  site.collections.push(hidden)
  site.pages[0].sections[0].boxes = [{ id: 'extra', type: 'button', action: original }]
  assert.equal(actionScope(site, original).count, site.pages.length + 1)
  updateRegistration(site, record, { status: 'closed' })
  assert.notEqual(record.action, original)
  assert.equal(site.navAction, original)
})

test('Old event details remain intact, and Time and Location stay editable across shifts', () => {
  const site = example()
  const c = site.collections[1]
  const [first, second] = c.items
  assert.equal(isEvent(c), true)
  assert.equal(getEvent(c, first).time, '9 am')
  const before = getEvent(c, second)
  setEvent(c, first, { time: '10 am – 2 pm ET', date: '2028-01-09' })
  assert.equal(getEvent(c, first).place, 'Meet at the main gate')
  assert.equal(getEvent(c, first).time, '10 am – 2 pm ET')
  assert.equal(first.values.where, '')
  assert.deepEqual(getEvent(c, second), before)
  setEvent(c, second, { place: 'West entrance' })
  assert.equal(getEvent(c, second).time, '11 am')
  assert.equal(getEvent(c, second).place, 'West entrance')
  setEvent(c, second, { details: 'Bring tools.' })
  assert.equal(getEvent(c, second).details, 'Bring tools.')
  assert.deepEqual(schema.parse(site), site)
})

test('Sort by date and then time without mutating the stored manual order', () => {
  const list = newEventList()
  const add = (name, date, time) => {
    const entry = { id: uid(), values: {}, action: '' }
    setEvent(list, entry, { name, date, time })
    list.items.push(entry)
  }
  add('Late', '2028-01-09', '12 PM')
  add('Early', '2028-01-09', '9 am')
  add('New Year', '2028-01-01', '11:30')
  add('Past', '2027-01-01', '7:00')
  const initial = structuredClone(list.items)
  assert.deepEqual(
    orderedItems(list, '2027-12-01').map((x) => getEvent(list, x).name),
    ['New Year', 'Early', 'Late', 'Past'],
  )
  assert.deepEqual(list.items, initial)
  list.byDate = false
  assert.deepEqual(orderedItems(list, '2027-12-01'), initial)
})

test('Repeat dates handle leap years, short months, DST, invalid ranges and per-event deadlines', () => {
  assert.deepEqual(repeatDates('2028-01-31', 'monthly', 2), ['2028-02-29', '2028-03-31'])
  assert.deepEqual(repeatDates('2028-03-05', 'weekly', 2), ['2028-03-12', '2028-03-19'])
  assert.deepEqual(repeatDates('2028-01-31', 'fortnightly', 2), ['2028-02-14', '2028-02-28'])
  for (const invalid of ['', '2027-02-29', '9999-12-31'])
    assert.throws(() => repeatDates(invalid, 'weekly', 1))
  for (const count of [0, 0.5, -1, 53, NaN])
    assert.throws(() => repeatDates('2027-01-15', 'weekly', count))
  const site = example()
  const c = site.collections[1]
  const [first] = c.items
  first.values.date = '2028-01-09'
  const a = updateRegistration(site, first, { until: '2028-01-08', checked: true })
  repeatEvent(site, c, first, repeatDates(first.values.date, 'weekly', 2))
  const copy = c.items.at(-1)
  assert.notEqual(copy.action, a.id)
  assert.equal(copy.values.date, '2028-01-23')
  assert.equal(site.actions.at(-1).until, '2028-01-22')
  assert.equal(site.actions.at(-1).checked, false)
  updateRegistration(site, copy, { status: 'closed' })
  assert.equal(a.status, 'open')
  assert.deepEqual(schema.parse(site), site)
})

test('Recording links create one searchable archive without republishing a past event', () => {
  const site = example()
  const c = site.collections[1]
  const before = structuredClone(c)
  const add = () => addRecording(site, site.pages[2], c, c.items[2], 'https://example.org/workshop')
  const library = add()
  assert.equal(add(), library)
  assert.equal(isEvent(library), false)
  assert.equal(library.items.length, 1)
  assert.equal(library.search, true)
  assert.equal(library.items[0].values[eventFields(library).name], c.items[2].values.name)
  assert.equal(site.pages[2].sections.filter((s) => s.collection === library.id).length, 1)
  assert.deepEqual(c, before)
  assert.deepEqual(schema.parse(site), site)
})

test('Manual translation review is specific to the current wording', () => {
  const site = example()
  const c = site.collections[0]
  const item = c.items[0]
  assert.equal(translationPending(c, item), false)
  c.fields.push({ id: 'descriptionEs', type: 'text', label: 'Spanish description' })
  assert.equal(translationPending(c, item), true)
  item.values.descriptionEs = 'Descripción'
  item.translationSource = translationStamp(c, item)
  assert.equal(translationPending(c, item), false)
  item.values.summary = 'New community program'
  assert.equal(translationPending(c, item), true)
  assert.deepEqual(schema.parse(site), site)
})

// Exercise the same inspector and visitor markup shipped to the editor.
test('Event panels and visitor pages support local and global scope and discard unsaved entries', async () => {
  const { build } = await import('esbuild')
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import React from 'react'
        import { renderToStaticMarkup as render } from 'react-dom/server'
        import { Inspector } from './studio/Inspector.jsx'
        import { Site } from './studio/Public.jsx'
        export const panel = ctx => render(<Inspector ctx={ctx}/>)
        export const preview = (site, day) => site.pages.map((page) =>
          render(<Site site={site} page={page} day={day}/>))
      `,
      resolveDir: new URL('../', import.meta.url).pathname,
      loader: 'jsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    banner: {
      js: `import { createRequire } from 'node:module'; const require = createRequire(${JSON.stringify(import.meta.url)})`,
    },
    loader: { '.css': 'text', '.svg': 'dataurl', '.woff2': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { panel, preview } = await import(
    'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
  )
  const day = '2028-01-01'
  const site = example()
  const list = site.collections[1]
  const [volunteer, clinic, past] = list.items
  volunteer.values.date = '2028-01-09'
  clinic.values.date = '2028-01-03'
  past.values.date = '2027-12-01'
  const before = structuredClone(site)
  const view = (nav) => panel({ site, page: site.pages[0], day, nav, design: false })
  const blank = view({ id: 'newItem', cid: list.id })
  assert.match(blank, /Cancel/)
  assert.match(blank, /disabled=""/)
  assert.match(view({ id: 'newItem', newList: newEventList() }), /New event/)
  assert.match(view({ id: 'newItem', cid: list.id, copy: volunteer.id }), /Duplicate event/)
  const event = view({ id: 'item', cid: list.id, iid: volunteer.id })
  assert.match(event, /Edit all 7 places/)
  assert.match(event, /Only this event/)
  assert.match(event, /Meet at the main gate/)
  assert.match(event, /9 am/)
  assert.match(view({ id: 'item', cid: list.id, iid: past.id }), /Share a workshop recording/)
  const shared = view({ id: 'action', aid: volunteer.action })
  assert.match(shared, /7 places on 4 pages/)
  assert.doesNotMatch(shared, /Button label/)
  assert.match(view({ id: 'action', aid: volunteer.action, applyAll: true }), /Button label/)
  assert.deepEqual(site, before)
  updateRegistration(site, volunteer, { status: 'closed' })
  const html = preview(site, day)
  const closed = html.join('').match(/class="closed">Registration has closed/g) || []
  assert.equal(closed.length, 2)
  for (const i of [0, 2]) {
    assert.ok(html[i].includes('Volunteer morning'))
    assert.ok(html[i].indexOf('Compost clinic') < html[i].indexOf('Volunteer morning'))
    assert.ok(html[i].includes('href="mailto:hello@example.org"'))
    assert.ok(!html[i].includes('Neighborhood potluck'))
  }
})
