import test from 'node:test'
import assert from 'node:assert/strict'
import { example } from '../studio/data.js'
import { blank, block, newAction, schema } from '../studio/model.js'
import { applyHours, hoursLocations, pagePhotos, upcoming } from '../studio/updateTasks.js'

test('Agenda sorts dates, links to the correct entry and counts a shared event only once', () => {
  const site = example()
  const events = site.collections.find((c) => c.name === 'Events')
  const home = site.pages[0]
  const [later, earlier, old] = events.items
  later.values.date = '2027-01-13'
  earlier.values.date = '2027-01-11'
  old.values.date = '2026-12-28'
  const notice = block('banner', { title: 'Winter hours', start: '2027-01-12', end: '2027-01-19' })
  home.sections.push(notice, block('banner', { start: '2027-01-15', hidden: true }))
  home.sections.push(block('banner', { title: 'Old banner', end: '2026-01-01' }))
  site.actions.find((a) => a.label === 'Join us').until = '2027-01-10'
  site.actions.push({ ...newAction('Invisible'), until: '2027-01-11' })
  const agenda = upcoming(site, '2027-01-10')
  assert.deepEqual(
    agenda.map(({ name }) => name),
    ['Join us', 'Compost clinic', 'Winter hours', 'Volunteer morning'],
  )
  assert.equal(agenda[1].target.collectionId, events.id)
  assert.equal(agenda[1].target.itemId, earlier.id)
  assert.equal(agenda[2].target.sectionId, notice.id)
  assert.equal(agenda[2].date, '2027-01-12')
  assert.equal(upcoming(site, '2027-01-13').at(-1).date, '2027-01-19')
  assert.deepEqual(upcoming(site, '2027-01-20'), [])
})

test('Hours only change in selected sections and can be added to multiple pages', () => {
  const site = example()
  const [home, programs] = site.pages
  const unrelated = block('text', { title: 'Volunteer hours this year', body: 'More than 2,000' })
  home.sections.push(unrelated)
  home.sections.push(
    block('text', { title: 'Special hours', body: 'Only on Saturdays', hidden: true }),
  )
  assert.deepEqual(hoursLocations(site), [])
  applyHours(site, [{ pid: home.id }, { pid: programs.id }], 'Mon–Fri, 10 to 6')
  const both = hoursLocations(site)
  assert.equal(both.length, 2)
  applyHours(site, [both[1]], 'Mon–Sat, 8 to 4')
  assert.deepEqual(
    hoursLocations(site).map((t) => t.body),
    ['Mon–Fri, 10 to 6', 'Mon–Sat, 8 to 4'],
  )
  assert.equal(unrelated.body, 'More than 2,000')
  assert.equal(schema.safeParse(site).success, true)
  assert.deepEqual(hoursLocations(blank()), [])
})

test('Photo picker identifies ordinary images, boxes and shared records, omitting hidden content', () => {
  const site = example()
  const home = site.pages[0]
  home.sections.push(block('photo', { image: 'book', hidden: true }))
  home.sections.push(block('photo', { image: 'book', start: '2027-01-02' }))
  home.sections.push(
    block('text', {
      boxes: [
        { type: 'image', id: 'newPhoto', image: 'tools' },
        { type: 'image', id: 'hideMe', image: 'tools' },
      ],
      frames: { hideMe: { hidden: true } },
    }),
  )
  const photos = pagePhotos(site, home, '2027-01-01')
  assert.equal(photos.length, 5)
  assert.equal(photos[0].src, 'park')
  assert.equal(photos[1].shared, 'Home, Programs')
  assert.equal(photos[1].label, 'Grow your own')
  assert.equal(photos[1].eid, 'item_' + site.collections[0].items[0].id + '_image')
  assert.equal(photos[4].eid, 'newPhoto')
})
