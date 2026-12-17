import test from 'node:test'
import assert from 'node:assert/strict'
import { clientFor, draftKey, allowClientImport, clientSection, matchesClient } from '../studio/pilot.js'

const clients = [
  { slug: 'hour-children', name: 'Hour Children', url: 'https://hourchildren.org/', target: 'Community Programming' },
  { slug: 'the-animation-project', name: 'The Animation Project', url: 'https://www.theanimationproject.org/', target: 'Our Programs' },
  { slug: 'streetsquash', name: 'StreetSquash', url: 'https://streetsquash.pages.dev/', target: 'Our Mission' },
]

test('Each invitation selects the organization’s own homepage and editing task', () => {
  for (const client of clients)
    assert.deepEqual(clientFor('?site=' + client.slug), client)
})

test('Unknown or ambiguous links, reviews, live pages and downloaded editors do not start a trial', () => {
  const query = '?site=streetsquash'
  for (const search of [
    '', '?site=', '?site=unknown', '?site=constructor', query + '&live', query + '&review=link',
    query + '&site=hour-children', query + '&site=streetsquash',
  ]) assert.equal(clientFor(search), null, search)
  assert.equal(clientFor(query, true), null)
})

test('Projects and version histories stay separate across clients, normal drafts and practice', () => {
  const keys = []
  for (const key of ['project', 'versions']) {
    keys.push(draftKey(key, '', false), draftKey(key, '', true))
    for (const client of clients) {
      const saved = draftKey(key, '', false, client)
      assert.equal(draftKey(key, '', false, clientFor('?site=' + client.slug)), saved)
      keys.push(saved)
    }
  }
  assert.equal(new Set(keys).size, keys.length)
})

test('Only a code-free import POST for the exact invited homepage is allowed', () => {
  assert.equal(allowClientImport(null, 'import', { url: clients[0].url }, 'POST', ''), false)
  for (const client of clients) {
    const { url } = client
    const allowed = (data, endpoint = 'import', method = 'POST', code = '') =>
      allowClientImport(client, endpoint, data, method, code)
    assert.equal(allowed({ url }), true)
    for (const route of ['cloud', 'plan', 'feedback', 'status'])
      assert.equal(allowed({ url }, route), false)
    assert.equal(allowed({ url }, 'import', 'GET'), false)
    assert.equal(allowed({ url }, 'import', 'POST', 'code'), false)
    for (const data of [
      null, {}, { url: url + 'about' }, { url: url + '?preview=1' }, { url, extra: true },
      { url: clients.find(other => other !== client).url },
    ]) assert.equal(allowed(data), false)
  }
})

test('The photo relay only accepts batches of one to ten images from the invited origin', () => {
  const client = clients[0]
  const { url } = client
  const batch = Array.from({ length: 11 }, (_, i) => url + i + '.jpg')
  const allowed = photos => allowClientImport(client, 'import', { url, photos }, 'POST', '')
  assert.equal(allowed([batch[0]]), true)
  assert.equal(allowed(batch.slice(0, 10)), true)
  for (const photos of [
    [], batch, null, batch[0], ['invalid'], [batch[0], clients[1].url + 'other.jpg'],
    ['http://hourchildren.org/photo.jpg'], ['https://hourchildren.org.example.com/photo.jpg'],
    [batch[0] + '?x=1'], [batch[0] + '#test'], ['https://user@hourchildren.org/photo.jpg'],
  ]) assert.equal(allowed(photos), false)
})

test('After renaming a heading the saved section wins, unless hidden or removed', () => {
  for (const client of clients) {
    const intro = { id: 'intro', type: 'hero', title: 'Welcome' }
    const target = { id: 'target', type: 'text', title: client.target }
    const renamed = { id: 'edited', type: 'text', title: 'New heading' }
    const site = { pages: [{ sections: [intro, target, renamed] }], migration: {} }
    assert.equal(clientSection(site, client)?.id, target.id)
    site.migration.trialSection = renamed.id
    assert.equal(clientSection(site, client)?.id, renamed.id)
    renamed.hidden = true
    assert.equal(clientSection(site, client)?.id, target.id)
    site.migration.trialSection = 'removed'
    assert.equal(clientSection(site, client)?.id, target.id)
    target.hidden = true
    assert.equal(clientSection(site, client)?.id, intro.id)
  }
})

test('Fallback editing stays on the homepage and skips hidden, empty and non-text sections', () => {
  const client = clients[2]
  const sections = [
    { id: 'hidden', type: 'hero', title: 'Hidden', hidden: true },
    { id: 'hidden-title', type: 'text', title: client.target, frames: { title: { hidden: true } } },
    { id: 'empty', type: 'text', title: '   ' },
    { id: 'photo', type: 'photo', title: 'Gallery' },
    { id: 'first', type: 'text', title: 'First' },
    { id: 'second', type: 'hero', title: 'Second' },
  ]
  const site = { pages: [{ sections }, { sections: [{ id: 'other', type: 'text', title: client.target }] }] }
  assert.equal(clientSection(site, client)?.id, 'first')
})

test('Only a matching first import source can restore a client draft', () => {
  const client = clients[2]
  const site = source => ({ migration: { pages: [{ source }, { source: client.url }] } })
  assert.equal(matchesClient(site(client.url), client), true)
  assert.equal(matchesClient(site(client.url), null), false)
  for (const draft of [
    null, {}, { migration: { pages: [] } }, site(undefined), site(clients[0].url), site(client.url + 'about'),
  ]) assert.equal(matchesClient(draft, client), false)
})

test('An HTML handoff restores the same edited section even if the original heading was renamed', async () => {
  const { example } = await import('../studio/data.js')
  const { importFiles } = await import('../studio/import.js')
  for (const client of clients) {
    const site = example()
    const page = site.pages[0]
    const { block } = await import('../studio/model.js')
    const section = block('text', { title: 'A new heading' })
    page.sections.push(section)
    site.migration = {
      trialSection: section.id, checks: [],
      pages: [{id: page.id, source: client.url, title: client.name, copy: '', links: 0, photos: 0, keptLinks: 0, keptPhotos: 0}],
    }
    const html = '<script id="initial-site" type="application/json" data-key="aa-dd">' +
      JSON.stringify(site).replaceAll('<', '\\u003c') + '</script>'
    const restored = await importFiles([new File([html], 'Foldmark-' + client.slug + '.html')])
    assert.equal(clientSection(restored, client).title, section.title)
    assert.equal(matchesClient(restored, client), true)
  }
})
