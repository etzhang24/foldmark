import test from 'node:test'
import assert from 'node:assert/strict'
import { example, localDay } from '../studio/data.js'
import { getEvent, setEvent } from '../studio/events.js'
import { blank, newAction, schema, uid } from '../studio/model.js'
import { execute, plan, syncEventBanners } from '../studio/planner.js'
import { audit } from '../studio/release.js'
import { addPage } from '../studio/templates.js'

const propose = (draft, prompt) => plan(draft, draft.pages[0].id, '', prompt)
const events = (s) => s.collections.find((c) => c.name === 'Events')
const button = (s, entry) => s.actions.find((a) => a.id === entry.action)
const nextSaturday = () => {
  const d = new Date()
  d.setDate(d.getDate() + (6 - d.getDay() || 7))
  return localDay(d)
}

test('rescheduling and closing one event updates every view and isolates its registration', () => {
  const source = example()
  const original = structuredClone(source)
  const request =
    'Move Volunteer morning to January 9 at 2 pm and close registration for that event only.'
  const { site, steps, pageId, sectionId } = propose(source, request)
  const c = events(site)
  const [shift, clinic] = c.items
  const event = getEvent(c, shift)
  const year = new Date().getFullYear() + Number(localDay().slice(5) > '01-09')
  assert.equal(event.date, year + '-01-09')
  assert.equal(event.time, '2 pm')
  assert.equal(event.place, 'Meet at the main gate')
  assert.equal(event.details, '')
  assert.match(steps[0], /Home, Events/)
  assert.match(steps.at(-1), /only/)
  assert.equal(
    site.pages.find((p) => p.id === pageId).sections.find((s) => s.id === sectionId).collection,
    c.id,
  )
  assert.notEqual(shift.action, clinic.action)
  assert.equal(button(site, shift).status, 'closed')
  assert.equal(button(site, clinic).status, 'open')
  assert.deepEqual(site.actions.slice(0, original.actions.length), original.actions)
  assert.deepEqual(c.items.slice(1), events(source).items.slice(1))
  assert.deepEqual(site.pages, original.pages)
  assert.deepEqual(source, original)
  assert.deepEqual(schema.parse(site), site)
  const reopened = propose(site, 'Reopen registration for Volunteer morning only').site
  assert.equal(button(reopened, events(reopened).items[0]).status, 'open')
  assert.equal(button(site, shift).status, 'closed')
})

test('automation copies only an unambiguous signup destination and schedules its own banner', () => {
  const source = example()
  const { site, steps } = propose(
    source,
    'We’re hosting a community cleanup next Saturday from 10 to 2. Add it to the website, use Join us, and remove the announcement afterward.',
  )
  const c = events(site)
  const entry = c.items.at(-1)
  const event = getEvent(c, entry)
  assert.equal(event.name, 'Community cleanup')
  assert.equal(event.date, nextSaturday())
  assert.equal(event.time, '10 am – 2 pm')
  assert.notEqual(entry.action, source.actions[2].id)
  assert.equal(button(site, entry).url, source.actions[2].url)
  assert.equal(button(site, entry).checked, false)
  const banner = site.pages[0].sections[0]
  assert.equal(banner.type, 'banner')
  assert.equal(banner.end, event.date)
  assert.equal(banner.eventId, entry.id)
  assert.equal(banner.collectionId, c.id)
  assert.match(steps.join(' '), /10 am – 2 pm/)
  assert.deepEqual(schema.parse(site), site)
  const moved = propose(site, 'Reschedule Community cleanup to 2042-05-28 at 14:30').site
  assert.equal(moved.pages[0].sections[0].end, '2042-05-28')
  assert.match(moved.pages[0].sections[0].title, /2042-05-28 · 2:30 pm/)
  assert.equal(site.pages[0].sections[0].end, nextSaturday())
})

test('a selected event can change time without disturbing its place or nearby records', () => {
  const source = example()
  const c = events(source)
  const first = c.items[0]
  const home = source.pages[0]
  const section = home.sections.find((s) => s.collection === c.id)
  const command = 'Move this event to 2 pm and close registration for that event only.'
  const key = 'item_' + first.id + '_' + c.fields[0].id
  assert.throws(() => plan(source, home.id, section.id, command), /Select a field/)
  const { site } = plan(source, home.id, section.id, command, key)
  const updated = events(site)
  const event = getEvent(updated, updated.items[0])
  assert.equal(event.time, '2 pm')
  assert.equal(event.date, getEvent(c, first).date)
  assert.equal(event.place, getEvent(c, first).place)
  assert.equal(button(site, updated.items[0]).status, 'closed')
  assert.deepEqual(updated.items[1], c.items[1])
})

test('manual event edits sync only generated banner copy and never mutate undo history', () => {
  const { site } = propose(blank(), 'Add a cleanup tomorrow at 9 am. Announce it.')
  const original = structuredClone(site)
  const next = { ...site, collections: structuredClone(site.collections) }
  setEvent(events(next), events(next).items[0], { date: '2044-08-11' })
  syncEventBanners(site, next)
  assert.deepEqual(site, original)
  assert.equal(next.pages[0].sections[0].end, '2044-08-11')
  const after = structuredClone(next)
  after.pages[0].sections[0].title = 'New volunteers welcome'
  setEvent(events(after), events(after).items[0], { date: '2044-08-12' })
  syncEventBanners(next, after)
  assert.equal(after.pages[0].sections[0].title, 'New volunteers welcome')
  assert.equal(after.pages[0].sections[0].end, '2044-08-12')
  const removed = structuredClone(after)
  events(removed).items = []
  syncEventBanners(after, removed)
  assert.equal(removed.pages[0].sections[0].hidden, true)
})

test('last year means a matching archived event, never a guessed signup URL or an old closing date', () => {
  const source = example()
  const text =
    'We are hosting a cleanup next Saturday from 10 am to 2 pm, use last year’s signup form, and hide the announcement afterward.'
  assert.throws(() => propose(source, text), /single signup/)
  const old = newAction('RSVP', 'https://example.org/annual')
  old.status = 'closed'
  old.until = '2020-01-01'
  source.actions.push(old)
  const previousYear = Number(nextSaturday().slice(0, 4)) - 1
  events(source).items.push({
    id: uid(),
    action: old.id,
    values: { name: 'Cleanup', date: previousYear + '-12-01' },
  })
  const { site } = propose(source, text)
  const signup = button(site, events(site).items.at(-1))
  assert.equal(signup.url, old.url)
  assert.equal(signup.until, '')
  assert.equal(signup.status, 'open')
  assert.equal(signup.checked, false)
  assert.deepEqual(
    site.actions.find((a) => a.id === old.id),
    old,
  )
})

test('requires exact event names, disambiguates dates and rejects partial or unsafe edits atomically', () => {
  const input = example()
  const first = events(input).items[0]
  events(input).items.push({
    id: uid(),
    values: { name: first.values.name, date: '2040-03-11' },
    action: first.action,
  })
  const original = structuredClone(input)
  for (const text of [
    'Move Volunteer morning to January 9 at 2 pm',
    'Close registration for Volunteer',
    'Close registration for Neighborhood potluck',
    'Move Compost clinic to 2040-02-30',
    'Move Compost clinic to 2040-01-11 at 26:30',
    'Reschedule Compost clinic to 2040-01-11 at 4',
    'Add a cleanup tomorrow and publish it immediately',
    'Add a cleanup tomorrow from 2 pm to 10 am',
    'Add a cleanup tomorrow at 10 am and use https://me:password@example.org',
    'Add a cleanup tomorrow at 10 am and use a made-up button',
    'Add an event tomorrow',
    'Add a cleanup tomorrow; Add a cleanup tomorrow',
  ])
    assert.throws(() => propose(input, text), undefined, text)
  const change = propose(input, 'Move Volunteer morning on 2040-03-11 to 2040-04-02')
  assert.equal(events(change.site).items.at(-1).values.date, '2040-04-02')
  assert.deepEqual(events(change.site).items[0], first)
  assert.deepEqual(input, original)
})

test('model event proposals validate times, destinations and registration scope', () => {
  const site = example()
  const run = (op) => execute(site, site.pages[0].id, '', [op])
  const op = {
    op: 'event',
    mode: 'update',
    name: 'Compost clinic',
    time: 'noon',
    place: 'Main gate',
    registration: 'closed',
  }
  const draft = run(op).site
  const c = events(draft)
  assert.equal(getEvent(c, c.items[1]).time, '12 pm')
  assert.equal(getEvent(c, c.items[1]).place, 'Main gate')
  assert.equal(button(draft, c.items[1]).status, 'closed')
  assert.equal(button(draft, c.items[0]).status, 'open')
  for (const change of [
    { mode: 'delete' },
    { date: '2026-02-30' },
    { time: '2 pm and publish' },
    { registration: 'all' },
    { url: 'javascript:alert(1)' },
    { signup: 'Donate' },
    { name: 'Compost' },
    { registration: 'open', url: 'https://a:b@example.com' },
  ])
    assert.throws(() => run({ ...op, ...change }))
})

test('volunteer page requests leave a blocking signup task until a real destination is supplied', () => {
  const { site } = propose(example(), 'Create a volunteer page')
  const shift = site.pages.at(-1).sections.at(-1)
  assert.equal(button(site, shift).url, '')
  assert.ok(audit(site).some((issue) => issue.level === 'error' && issue.actionId === shift.action))
  const complete = propose(
    example(),
    'Create a volunteer page; Add a Sign up button to https://example.org/form',
  )
  assert.equal(
    button(complete.site, complete.site.pages.at(-1).sections.at(-1)).url,
    'https://example.org/form',
  )
  assert.equal(
    complete.site.actions.some((a) => !a.url),
    false,
  )
})

test('dates in unrelated commands do not create events', () => {
  const original = example()
  for (const text of [
    'Add a text section called Next Saturday',
    'Add an announcement about Beach Day on 2040-05-01',
    'Add a page named Saturday',
  ]) {
    const { site } = propose(original, text)
    assert.deepEqual(events(site), events(original))
  }
})

test('the New page picker and Builder use the same templates and require the same real links', () => {
  const outline = (site) => ({
    sections: site.pages.at(-1).sections.map((s) => [s.type, s.title, s.body]),
    collections: site.collections.map((c) => [c.name, c.fields.map((f) => f.label)]),
    actions: site.actions.map((a) => [a.label, a.url]),
  })
  for (const name of ['Volunteer', 'Events', 'Resources', 'Staff', 'Services', 'Give']) {
    const direct = blank()
    addPage(direct, name)
    const fromBuilder = propose(blank(), 'Create a ' + name + ' page').site
    assert.deepEqual(outline(fromBuilder), outline(direct), name)
    assert.ok(fromBuilder.actions.every((a) => !a.url))
    assert.deepEqual(schema.parse(fromBuilder), fromBuilder)
  }
  const { site } = propose(
    blank(),
    'Create a Give page; Add a Donate button to https://example.org/give',
  )
  assert.equal(site.actions.length, 1)
  assert.equal(button(site, site.pages[1].sections[0]).url, 'https://example.org/give')
})
