import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDB } from './d1.mjs'
import { bundleWorker } from '../worker/build.mjs'
import { localDay, example } from '../studio/data.js'
import { schema } from '../studio/model.js'
import { releaseId } from '../studio/release.js'
import { publicSnapshot } from '../studio/snapshot.js'

const code = await bundleWorker()
const worker = (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')))
  .default
const origin = 'https://foldmark.columbia-software-solutions.workers.dev'
const testCode = 'sample-code-54321'
const day = localDay()

let serial = 0
function fixture(t) {
  const store = makeDB()
  t.after(store.close)
  const ip = '192.0.2.' + ++serial
  const projectKey = crypto.randomUUID()
  const env = { FOLDMARK_TEAM_CODE: testCode, FOLDMARK_DB: store }
  const site = example()
  async function api(name, input, expected = 200, headers = {}, bindings = env) {
    const res = await worker.fetch(
      new Request('https://api.example/api/' + name, {
        method: name === 'status' ? 'GET' : 'POST',
        headers: {
          Origin: origin,
          'X-Foldmark': 'studio',
          'CF-Connecting-IP': ip,
          'Content-Type': 'application/json',
          ...((name === 'cloud' || name === 'import') && { 'X-Team-Code': testCode }),
          ...headers,
        },
        body: name === 'status' ? undefined : JSON.stringify(input),
      }),
      bindings,
    )
    const data = await res.json()
    assert.equal(res.status, expected, `${name} ${input?.op || ''}: ${data.error || 'success'}`)
    assert.equal(res.headers.get('Cache-Control'), 'no-store')
    if (expected !== 200) assert.ok(data.error && !data.error.includes(testCode))
    return data
  }
  const cloud = (op, version, extra = {}, expected = 200) =>
    api('cloud', { projectKey, op, version, ...extra }, expected)
  const share = (version, project = site) =>
    cloud('share', version, {
      snapshot: publicSnapshot(project, day),
      revision: releaseId(project),
      day,
    })
  const approve = (reviewToken) => api('feedback', { reviewToken, decision: 'approved' })
  const publish = ({ version, reviewToken, revision }, expected) =>
    cloud('publish', version, { reviewToken, revision }, expected)
  const status = () => cloud('status')
  const count = () =>
    store.db.prepare('SELECT count(DISTINCT file) AS n FROM foldmark_files').get().n
  return { store, site, env, api, cloud, projectKey, share, approve, publish, status, count }
}

test('Cloud operations require the workspace key and the team code, independent of OpenAI', async (t) => {
  const { api, projectKey, env, cloud, site } = fixture(t)
  const config = await api('status')
  assert.equal(config.cloud, true)
  assert.equal(config.assistant, false)
  assert.equal((await api('status', null, 200, {}, {})).cloud, false)
  const input = { projectKey, op: 'save', site, version: 0 }
  await api('cloud', input, 503, {}, {})
  await api('cloud', input, 401, { 'X-Team-Code': '' })
  await api('cloud', input, 401, { 'X-Team-Code': 'wrong-code' })
  await api('cloud', input, 403, { Origin: origin + '.invalid' })
  await api('cloud', input, 403, { 'X-Foldmark': '' })
  await api('cloud', input, 415, { 'Content-Type': 'text/plain' })
  await api('cloud', input, 503, {}, { ...env, FOLDMARK_TEAM_CODE: 'bad' })
  await cloud('save', 0, { projectKey: site.pages[0].id, site }, 400)
  await cloud('save', 0, { site: {} }, 400)
  await cloud('load', 0, {}, 404)
  const opts = await cloud('status')
  assert.equal(opts.version, 0)
  assert.deepEqual(opts.comments, [])
  assert.equal(opts.savedAt, null)
  const saved = await cloud('save', 0, { site })
  assert.ok(Date.parse(saved.savedAt))
  assert.equal(saved.version, 1)
  assert.ok(!('site' in saved))
  assert.deepEqual((await cloud('load')).site, site)
  await cloud('load', 0, { projectKey: crypto.randomUUID() }, 404)
  await api('view', { liveToken: projectKey }, 404)
  await api('view', { reviewToken: projectKey }, 404)
})

test('Review only exposes the visible snapshot, a decision is final, and a review can be revoked', async (t) => {
  const { site, api, cloud, share, publish, status, count } = fixture(t)
  site.notes.push('private-note')
  site.redirects = [{ from: '/private-path', to: '/' }]
  site.migration = { secret: 'private-working-data' }
  site.pages[1].sections[1].hidden = true
  site.pages[1].sections[1].body = 'private-hidden'
  site.pages[2].sections[1].start = '2999-01-01'
  site.pages[2].sections[1].body = 'private-upcoming'
  site.collections[1].items[2].values.name = 'private-old-event'
  const snapshot = await cloud('share', 0, { snapshot: site, revision: releaseId(site), day })
  const { reviewToken } = snapshot
  assert.equal(snapshot.decision, 'pending')
  assert.equal(count(), 1)
  const preview = await api('view', { reviewToken })
  assert.deepEqual(Object.keys(preview).sort(), ['comments', 'decision', 'revision', 'site'])
  assert.equal(schema.safeParse(preview.site).success, true)
  assert.ok(!JSON.stringify(preview).includes('private-'))
  assert.ok(!JSON.stringify(preview).includes(reviewToken))
  await api('view', { liveToken: reviewToken }, 404)
  await api('view', { reviewToken, liveToken: reviewToken }, 404)
  await publish(snapshot, 409)
  await api('feedback', { reviewToken, decision: 'comment', text: '  ' }, 400)
  await api('feedback', { reviewToken, decision: 'changes', text: 'x'.repeat(1201) }, 400)
  await api('feedback', { reviewToken, decision: 'publish' }, 400)
  const comment = {
    reviewToken,
    decision: 'comment',
    text: 'Where should we meet?',
    page: '/events',
  }
  const response = await api('feedback', comment)
  assert.equal(response.decision, 'pending')
  assert.equal(response.comments[0].text, comment.text)
  assert.equal(response.comments[0].page, '/events')
  assert.ok(Date.parse(response.comments[0].at))
  const edits = await api('feedback', { reviewToken, decision: 'changes', text: 'Add directions.' })
  assert.equal(edits.decision, 'changes')
  assert.deepEqual((await status()).comments, edits.comments)
  await api('feedback', { reviewToken, decision: 'approved' }, 409)
  await publish(snapshot, 409)
  const next = await share(snapshot.version)
  assert.notEqual(next.reviewToken, reviewToken)
  assert.deepEqual(next.comments, [])
  await api('view', { reviewToken }, 404)
  await api('feedback', comment, 404)
  assert.equal(count(), 1)
  const revoked = await cloud('revoke', next.version)
  assert.equal(revoked.reviewToken, null)
  assert.equal(count(), 0)
  await api('view', { reviewToken: next.reviewToken }, 404)
})

test('Publish pins approved content and stable live address, with rollback, unpublish and workspace deletion', async (t) => {
  const { api, cloud, site, share, approve, publish, count, status } = fixture(t)
  const first = await share(0)
  const approved = await approve(first.reviewToken)
  assert.equal(approved.decision, 'approved')
  await api('feedback', { reviewToken: first.reviewToken, decision: 'changes', text: 'Wrong' }, 409)
  await publish({ ...first, revision: '0000000000000000' }, 409)
  await publish({ ...first, reviewToken: crypto.randomUUID() }, 409)
  site.name = 'New site title'
  const saved = await cloud('save', first.version, { site })
  await publish(first, 409)
  const live = await publish(saved)
  assert.ok(live.liveToken && live.liveToken !== first.reviewToken)
  assert.equal(live.reviewToken, null)
  assert.equal(live.liveRevision, first.revision)
  const link = { liveToken: live.liveToken }
  const published = await api('view', link)
  assert.equal(published.site.name, 'Eastbank Garden')
  assert.deepEqual(Object.keys(published).sort(), ['revision', 'site'])
  assert.equal((await cloud('load')).site.name, site.name)
  await api('feedback', { reviewToken: first.reviewToken, decision: 'approved' }, 404)
  await api('feedback', { reviewToken: live.liveToken, decision: 'approved' }, 404)
  await api('view', { reviewToken: first.reviewToken }, 404)
  await cloud('rollback', live.version, {}, 409)
  const second = await share(live.version)
  assert.deepEqual(await api('view', link), published)
  await approve(second.reviewToken)
  const updated = await publish(second)
  assert.equal(updated.liveToken, live.liveToken)
  assert.equal(updated.previousRevision, live.liveRevision)
  assert.equal((await api('view', link)).site.name, site.name)
  assert.equal(count(), 3)
  const restored = await cloud('rollback', updated.version)
  assert.deepEqual(await api('view', link), published)
  assert.equal(restored.previousRevision, updated.liveRevision)
  const third = await share(restored.version)
  assert.equal(count(), 4)
  const off = await cloud('unpublish', third.version)
  assert.equal(off.liveToken, null)
  assert.equal(off.previousRevision, null)
  assert.equal(count(), 2)
  await api('view', link, 404)
  await approve(third.reviewToken)
  const relaunch = await publish(off)
  assert.notEqual(relaunch.liveToken, link.liveToken)
  await api('view', link, 404)
  await cloud('delete', off.version, {}, 409)
  assert.equal(count(), 2)
  const cleared = await cloud('delete', relaunch.version)
  assert.equal(cleared.version, 0)
  assert.deepEqual(cleared, await status())
  assert.equal(count(), 0)
  await api('view', { liveToken: relaunch.liveToken }, 404)
  await cloud('load', 0, {}, 404)
})

test('Chunked Unicode uploads round-trip, competing uploads cannot replace data, and retention stays bounded', async (t) => {
  const { store, site, api, projectKey, cloud, count, status } = fixture(t)
  site.notes = ['x'.repeat(180000), 'save-marker']
  const prefix = JSON.stringify(site).indexOf('save-marker')
  site.notes[1] = 'a'.repeat(359999 - prefix) + '🌻'
  site.notes.push(...Array(10).fill('🪴'.repeat(50000)))
  const saved = await cloud('save', 0, { site })
  assert.deepEqual((await cloud('load')).site, site)
  assert.ok(store.db.prepare('SELECT count(*) AS n FROM foldmark_files').get().n > 1)
  assert.ok(
    !store.db.prepare('SELECT project FROM foldmark_projects').get().project.includes(projectKey),
  )
  const writers = await Promise.all(
    ['Alpha', 'Beta'].map(async (name) => {
      const input = {
        projectKey,
        op: 'save',
        version: saved.version,
        site: { ...site, name, notes: [] },
      }
      const response = await worker.fetch(
        new Request('https://api.example/api/cloud', {
          method: 'POST',
          body: JSON.stringify(input),
          headers: {
            Origin: origin,
            'X-Team-Code': testCode,
            'X-Foldmark': 'studio',
            'Content-Type': 'application/json',
          },
        }),
        { FOLDMARK_DB: store, FOLDMARK_TEAM_CODE: testCode },
      )
      return { name, status: response.status }
    }),
  )
  assert.deepEqual(writers.map((x) => x.status).sort(), [200, 409])
  assert.equal((await cloud('load')).site.name, writers.find((x) => x.status === 200).name)
  assert.equal(count(), 1)
  assert.equal((await status()).version, 2)
  await api(
    'cloud',
    { op: 'save', projectKey, site: { ...site, notes: ['a'.repeat(6100000)] }, version: 2 },
    400,
  )
  assert.equal(count(), 1)
})

test('Legacy imports authenticate before reading a page or photo request', async (t) => {
  const { env } = fixture(t)
  const url = 'https://columbiasoftwaresolutions.com/'
  const outbound = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  for (const body of [{ url }, { url, photos: [url + 'logo.png'] }]) {
    for (const [code, bindings, expected] of [
      [null, env, 401],
      ['wrong-code', env, 401],
      [testCode, {}, 503],
    ]) {
      const req = new Request('https://api.example/api/import', {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-Foldmark': 'studio',
          'Content-Type': 'application/json',
          ...(code && { 'X-Team-Code': code }),
        },
        body: JSON.stringify(body),
      })
      const response = await worker.fetch(req, bindings)
      assert.equal(response.status, expected)
      assert.equal(req.bodyUsed, false)
      assert.ok(!(await response.text()).includes(testCode))
    }
  }
  assert.equal(outbound.mock.callCount(), 0)
})

test('Import fallback only requests configured HTTPS pages and validates every redirect and content type', async (t) => {
  const { api, env } = fixture(t)
  const host = 'https://columbiasoftwaresolutions.com/'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    assert.equal(options.redirect, 'manual')
    assert.deepEqual(Object.keys(options.headers), ['Accept'])
    if (url === host) return Response.redirect('https://www.columbiasoftwaresolutions.com/', 301)
    if (url === host + 'redirect') return Response.redirect('https://not-connected.example/')
    if (url === host + 'large')
      return new Response('a'.repeat(4001000), { headers: { 'Content-Type': 'text/html' } })
    if (url === host + 'other') return Response.json({})
    return new Response('<h1>CSS</h1>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  })
  for (const url of [
    host.replace('https:', 'http:'),
    host + 'redirect',
    'https://127.0.0.1/',
    'https://user:pass@columbiasoftwaresolutions.com/',
    'https://columbiasoftwaresolutions.com.evil.example/',
  ]) {
    await api('import', { url }, 400)
  }
  assert.deepEqual(calls, [host + 'redirect'])
  const imported = await api('import', { url: host }, 200, { 'X-Team-Code': testCode })
  assert.deepEqual(imported, {
    html: '<h1>CSS</h1>',
    url: 'https://www.columbiasoftwaresolutions.com/',
  })
  await api('import', { url: host + 'other' }, 422)
  await api('import', { url: host + 'large' }, 413)
  await api(
    'import',
    { url: 'https://charity.example/path#head' },
    200,
    {},
    { ...env, FOLDMARK_IMPORT_HOSTS: 'charity.example' },
  )
  assert.equal(calls.at(-1), 'https://charity.example/path')
})

test('Only live snapshots expire, using the author time zone even after rollback', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-05-01T20:00:00Z') })
  const { site, cloud, api, approve, publish, share } = fixture(t)
  const end = '2027-05-01'
  const expiry = {
    sections: [{ id: site.pages[1].sections[1].id, end }],
    events: [{ id: site.collections[1].items[0].id, end }],
    actions: [{ id: site.actions[2].id, end, fallback: 'Come back next summer' }],
  }
  const data = {
    snapshot: publicSnapshot(site, end),
    revision: releaseId(site),
    expiry,
    day: end,
    timeZone: 'America/New_York',
  }
  await cloud('share', 0, { ...data, expiry: { events: [{ id: 'x', end: '2027-02-31' }] } }, 400)
  const first = await cloud('share', 0, data)
  const preview = await api('view', { reviewToken: first.reviewToken })
  assert.ok(!JSON.stringify(preview).includes('Come back next summer'))
  await approve(first.reviewToken)
  const live = await publish(first)
  const link = { liveToken: live.liveToken }
  const pending = await cloud('share', live.version, data)
  t.mock.timers.setTime(Date.parse('2027-05-02T03:59:59Z'))
  const before = await api('view', link)
  assert.deepEqual(before.site, preview.site)
  assert.equal(before.site.pages[1].sections.length, 2)
  assert.equal(before.site.collections[1].items[0].values.name, 'Volunteer morning')
  assert.ok(!JSON.stringify(before).includes('Come back next summer'))
  t.mock.timers.setTime(Date.parse('2027-05-02T04:00:00Z'))
  const after = await api('view', link)
  assert.equal(after.site.pages[1].sections.length, 1)
  assert.equal(after.site.actions[2].status, 'closed')
  assert.equal(after.site.actions[2].fallback, 'Come back next summer')
  assert.equal(after.site.actions[2].url, '')
  for (const old of ['Volunteer morning', 'Join a work day', 'mailto:hello@example.org'])
    assert.ok(!JSON.stringify(after).includes(old))
  assert.equal(schema.safeParse(after.site).success, true)
  assert.deepEqual((await api('view', { reviewToken: pending.reviewToken })).site, preview.site)
  site.name = 'Launch replacement'
  const second = await share(pending.version)
  await approve(second.reviewToken)
  const replacement = await publish(second)
  assert.equal((await api('view', link)).site.name, 'Launch replacement')
  await cloud('rollback', replacement.version)
  assert.deepEqual(await api('view', link), after)
})

test('Only opted-in future announcements are reviewable and nothing leaks before local midnight', async (t) => {
  const { prepareReview } = await import('../studio/sharing.js')
  const { block } = await import('../studio/model.js')
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-05-01T20:00:00Z') })
  const { site, cloud, api, approve, publish } = fixture(t)
  const start = '2027-05-02'
  site.pages[0].sections.unshift(
    block('banner', { title: 'Saturday cleanup', start, end: start }),
    block('banner', { title: 'Next workshop', start }),
    block('banner', { title: 'Private discussion', start, hidden: true }),
    block('text', { title: 'Unapproved section', start }),
  )
  assert.ok(!JSON.stringify(prepareReview(site, '2027-05-01')).includes('Saturday cleanup'))
  const input = prepareReview(site, '2027-05-01', true)
  input.timeZone = 'America/New_York'
  const state = await cloud('share', 0, input)
  const review = await api('view', { reviewToken: state.reviewToken })
  assert.equal(review.schedule.length, 2)
  assert.match(JSON.stringify(review), /Saturday cleanup/)
  assert.doesNotMatch(JSON.stringify(review), /Private discussion|Unapproved section/)
  await approve(state.reviewToken)
  const { liveToken } = await publish(state)
  const content = async () => JSON.stringify(await api('view', { liveToken }))
  assert.doesNotMatch(await content(), /Saturday cleanup|Next workshop/)
  t.mock.timers.setTime(Date.parse('2027-05-02T04:00:00Z'))
  assert.match(await content(), /Saturday cleanup/)
  t.mock.timers.setTime(Date.parse('2027-05-03T04:00:00Z'))
  assert.doesNotMatch(await content(), /Saturday cleanup/)
  assert.match(await content(), /Next workshop/)
})

test('Photo imports use only approved page origins without credentials, port, query or fragment', async (t) => {
  const { api } = fixture(t)
  const host = 'https://columbiasoftwaresolutions.com'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url)
    return Response.json({})
  })
  const photos = [
    '/relative.png',
    'https://www.columbiasoftwaresolutions.com/headshot.png',
    'http://columbiasoftwaresolutions.com/invalid.jpg',
    host + ':443/port.png',
    host + '/portrait.png?key=sensitive',
    host + '/portrait.jpg#photo',
    host + '/unsupported.svg',
    host + '/portrait.png?',
    'https://user:pass@columbiasoftwaresolutions.com/private.png',
    'https://other.example/file.webp',
  ]
  const result = await api('import', { url: host + '/home', photos })
  assert.deepEqual(result, { photos: photos.map(() => '') })
  await api('import', { url: 'https://other.example', photos: [photos[9]] }, 400)
  await api('import', { url: host + '/?token=a', photos: [] }, 400)
  await api('import', { url: host, photos: [...photos, host + '/x.jpg'] }, 400)
  await api('import', { url: host, photos: null }, 400)
  assert.deepEqual(calls, [])
})

test('Photo imports preserve order, accept matching raster formats, skip errors and never follow redirects', async (t) => {
  const { api } = fixture(t)
  const url = 'https://columbiasoftwaresolutions.com/'
  const image = (raw, type) =>
    new Response(Buffer.from(raw, 'latin1'), { headers: { 'Content-Type': type } })
  const jpg = '\xff\xd8\xfftest'
  const png = '\x89PNG\r\n\x1a\nrest'
  const webp = 'RIFF\x01\x00\x00\x00WEBPVP8Xrest'
  const calls = []
  t.mock.method(globalThis, 'fetch', async (href, options) => {
    calls.push([href, options])
    if (href.endsWith('/logo.PNG')) return image(png, 'image/png; charset=binary')
    if (href.endsWith('/staff.jpeg')) return image(jpg, 'image/jpeg')
    if (href.endsWith('/project.webp')) return image(webp, 'image/webp')
    if (href.endsWith('/broken.jpg')) throw Error('unavailable')
    if (href.endsWith('/spoofed.jpg')) return image('<html>', 'image/jpeg')
    if (href.endsWith('/wrong.jpg')) return image(jpg, 'text/plain')
    return Response.redirect(url + 'staff.jpeg')
  })
  const photos = ['logo.PNG', 'broken.jpg', 'spoofed.jpg', 'staff.jpeg', 'wrong.jpg', 'redirect.jpg', 'project.webp'].map((p) => url + p)
  const result = await api('import', { url, photos }, 200, { 'X-Team-Code': testCode, Cookie: 'test=123' })
  assert.deepEqual(result.photos, [
    'data:image/png;base64,' + btoa(png),
    '',
    '',
    'data:image/jpeg;base64,' + btoa(jpg),
    '',
    '',
    'data:image/webp;base64,' + btoa(webp),
  ])
  assert.equal(calls.length, photos.length)
  for (const [, options] of calls) {
    assert.equal(options.redirect, 'manual')
    assert.deepEqual(Object.keys(options.headers), ['Accept'])
    assert.ok(options.signal)
  }
})

test('Photo imports enforce per-file and shared byte budgets without trusting content length', async (t) => {
  const { api } = fixture(t)
  const url = 'https://columbiasoftwaresolutions.com/'
  t.mock.method(globalThis, 'fetch', async (href) => {
    const bytes = new Uint8Array(href.endsWith('/large.jpg') ? 1750001 : 1500000)
    bytes.set([255, 216, 255])
    return new Response(bytes, { headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '10' } })
  })
  assert.deepEqual(await api('import', { url, photos: [url + 'large.jpg'] }), { photos: [''] })
  const result = await api('import', { url, photos: [url + 'a.jpg', url + 'b.jpg', url + 'c.jpg'] })
  assert.equal(result.photos.filter(Boolean).length, 2)
})
