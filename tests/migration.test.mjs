import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blank, block, newAction, schema, uid } from '../studio/model.js'
import { migrationIssues, calendarMatch, linkCalendars } from '../studio/Migration.js'
import { importFiles, importUrl, resolveImport } from '../studio/import.js'
import { audit, bundle, releaseId } from '../studio/release.js'

function pantry(kind = 'Form') {
  const site = blank('Northside Pantry')
  const [page] = site.pages
  page.description = 'Weekend shift'
  const section = block('hero', { title: 'Weekend shift', body: 'Use the form below.' })
  page.sections = [section]
  const item = { id: uid(), pageId: page.id, sectionId: section.id, kind, label: 'Sign up' }
  site.migration = {
    pages: [
      {
        id: page.id,
        source: '/old',
        title: 'Original',
        copy: 'Private sample',
        photos: 0,
        keptPhotos: 0,
        links: 1,
        keptLinks: 0,
      },
    ],
    checks: [item],
  }
  return { site, page, section, item }
}
const signup = { label: 'Reserve a shift', url: 'https://example.org/signup', verified: true }

test('An unresolved form blocks export, survives handoff and reopens if the button disappears', async () => {
  const { site, section, item } = pantry()
  const project = await importFiles([new File([JSON.stringify(site)], 'project.json')])
  assert.equal(audit(project).find((x) => x.level === 'error').migrationId, item.id)
  assert.throws(() => bundle(project, () => ''), /Sign up/)
  for (const url of ['/', '/#signup', 'javascript:alert(1)', 'http://example.org/', '']) {
    assert.throws(() => resolveImport(site, item.id, { ...signup, url }))
  }
  assert.throws(() => resolveImport(site, item.id, { ...signup, verified: false }))
  resolveImport(site, item.id, { ...signup, body: 'Choose a shift.' })
  assert.equal(section.body, 'Choose a shift.')
  assert.equal(section.action, site.actions[0].id)
  assert.ok(site.actions[0].checked)
  assert.deepEqual(audit(schema.parse(site)), [])
  const before = releaseId(site)
  site.migration.pages[0].copy = 'Private editor note'
  assert.equal(releaseId(site), before)
  bundle(site, (snapshot) => {
    assert.equal(snapshot.migration, undefined)
    return '<html><head></head></html>'
  })
  section.action = ''
  assert.equal(migrationIssues(site)[0].migrationId, item.id)
})

test('Replacing an omitted link leaves an unrelated shared action intact', () => {
  const { site, section, item } = pantry('Link')
  const other = newAction('Directions', 'https://example.org/map')
  site.actions.push(other)
  section.action = other.id
  resolveImport(site, item.id, signup)
  assert.equal(section.action, other.id)
  assert.equal(section.boxes[0].action, site.actions[1].id)
  assert.equal(migrationIssues(site).length, 0)
  section.frames = { [section.boxes[0].id]: { hidden: true } }
  assert.equal(migrationIssues(site).length, 1)
})

test('Imported donation destinations require confirmation of this exact public link', () => {
  const { site, item } = pantry('Donation')
  const action = newAction('Donate', 'https://example.org/give')
  site.actions.push(action)
  site.navAction = item.actionId = action.id
  assert.throws(() => resolveImport(site, item.id, signup), /current public link/)
  resolveImport(site, item.id, { verified: true, url: action.url })
  assert.deepEqual(audit(site), [])
  action.url = '/#back-to-top'
  assert.equal(migrationIssues(site)[0].actionId, action.id)
  assert.throws(() => resolveImport(site, item.id, { verified: true, url: action.url }))
  action.url = 'https://example.org/another'
  action.checked = false
  assert.equal(migrationIssues(site)[0].actionId, action.id)
})

test('Intentional omission is explicit and can correct stale instructions in the same operation', () => {
  const { site, item, section } = pantry()
  resolveImport(site, item.id, { omit: true, body: 'Registration opens in April.' })
  assert.deepEqual(site.actions, [])
  assert.ok(item.omitted)
  assert.equal(section.body, 'Registration opens in April.')
  assert.deepEqual(audit(site), [])
})

test('Reconnecting a photo requires a real supported image and a description', () => {
  const { site, item, section } = pantry('Photo')
  assert.throws(() => resolveImport(site, item.id, { image: 'data:text/html,foo', alt: 'A' }))
  const image = 'data:image/png;base64,YWJj'
  assert.throws(() => resolveImport(site, item.id, { image }))
  resolveImport(site, item.id, { image, alt: 'The community garden' })
  assert.equal(section.image, image)
  assert.equal(section.alt, 'The community garden')
  assert.deepEqual(audit(schema.parse(site)), [])
})

test('Import fallback does not forward query strings, credentials, fragments or local addresses', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('No network')
  })
  const calls = []
  const api = async (route, body) => {
    calls.push([route, body])
    throw Error('Blocked')
  }
  for (const url of [
    'https://user:secret@example.org/',
    'https://127.0.0.1/',
    'https://example.org/?session=private',
    'https://example.org/path#section',
  ])
    await assert.rejects(importUrl(url, api))
  assert.deepEqual(calls, [['import', { url: 'https://example.org/path' }]])
})

test('Only identical overlapping events can be shared, after explicit approval', () => {
  const { site, item } = pantry('Photo')
  const list = (days) => ({
    id: uid(),
    name: 'Events',
    archive: false,
    fields: [
      { type: 'text', id: 'name', label: 'Title' },
      { type: 'date', id: 'date', label: 'Date' },
    ],
    items: days.map((d) => ({
      id: uid(),
      action: '',
      values: { date: '2027-01-0' + d, name: 'Shift ' + d },
    })),
  })
  const small = list([1, 2])
  const large = list([2, 3, 1])
  site.collections = [small, large]
  const events = {
    id: uid(),
    name: 'Events',
    description: 'All shifts',
    path: '/events',
    sections: [block('collection', { collection: large.id })],
  }
  site.pages.push(events)
  site.migration.pages.push({ ...site.migration.pages[0], id: events.id, source: '/events' })
  const teaser = block('collection', { collection: small.id })
  site.pages[0].sections = [teaser]
  item.sectionId = teaser.id
  item.recordId = small.items[0].id
  assert.equal(calendarMatch(site).shortPage.name, 'Home')
  const linked = linkCalendars(site)
  assert.equal(site.collections.length, 2)
  assert.equal(linked.collections.length, 1)
  assert.equal(linked.pages[0].sections[0].collection, large.id)
  assert.equal(linked.migration.checks[0].recordId, large.items[2].id)
  assert.ok(schema.safeParse(linked).success)
  small.items[1].values.name = 'Another shift'
  assert.equal(calendarMatch(site), undefined)
})

test('Imported section links must keep pointing to a visible section in the export', () => {
  const {site,section,page} = pantry()
  delete site.migration
  const dest = block('text',{title:'Activities'})
  page.sections.push(dest)
  site.actions.push(newAction('Programs', '/#foldmark-'+dest.id))
  section.action = site.actions[0].id
  assert.deepEqual(audit(site),[])
  dest.hidden = true
  assert.throws(()=>bundle(site,()=>''),/visible section/)
  page.sections.pop()
  assert.throws(()=>bundle(site,()=>''),/visible section/)
})

test('One action has one review task, while missing placements and separate actions remain visible', async () => {
  const { reviewTasks } = await import('../studio/Migration.js')
  const checks = [
    {migrationId:'home',actionId:'donate'},
    {migrationId:'staff',actionId:'donate'},
    {migrationId:'other',actionId:'secondCampaign'},
    {migrationId:'removed'},
    {actionId:'donate',message:'Different problem'},
  ]
  assert.deepEqual(reviewTasks(checks),[checks[0],...checks.slice(2)])
})

test('A destination replacement checks the original address, user verification and HTTPS', () => {
  const {site,item}=pantry('Donation')
  const action=newAction('Give','https://example.org/previous')
  site.actions.push(action)
  site.navAction=item.actionId=action.id
  const change={verified:true,replaceFrom:action.url,url:'https://example.org/give'}
  for(const wrong of [{verified:false},{replaceFrom:'https://example.org/older'},{url:'http://example.org'},{url:'javascript:alert(1)'}]){
    assert.throws(()=>resolveImport(site,item.id,{...change,...wrong}))
    assert.equal(action.url,change.replaceFrom)
    assert.equal(action.checked,false)
  }
  resolveImport(site,item.id,change)
  assert.equal(action.url,change.url)
  assert.equal(action.checked,true)
  assert.deepEqual(migrationIssues(site),[])
})

test('Google Calendar suggestions retain only the public group identifier and time zone',async()=>{
  const {calendarSuggestion}=await import('../studio/import.js')
  const valid='https://calendar.google.com/calendar/embed?src=1234567890%40group.calendar.google.com&ctz=America%2FNew_York'
  assert.equal(calendarSuggestion(valid+'&token=secret'),valid)
  for(const wrong of [valid.replace('.com/', '.com.example.com/'),valid.replace('group.calendar.',''),valid+'&src=another',valid.replace('https:','http:')])
    assert.equal(calendarSuggestion(wrong),'')
})

test('Saved page addresses strip tracking and reject credentials and private hosts', async () => {
  const { originalAddress } = await import('../studio/import.js')
  assert.equal(originalAddress('https://example.org/guide?ref=staff#plan'),'https://example.org/guide')
  for (const addr of ['https://127.0.0.1','https://test.internal','https://x:y@example.org','//example.org','javascript:foo','http://example.org',undefined])
    assert.equal(originalAddress(addr),'')
})
