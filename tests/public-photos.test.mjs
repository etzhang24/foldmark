import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyPublicPhotos, publicPhotoURL } from '../studio/publicPhotos.js'

const host = 'https://charity.example/'
const page = host + 'about/team'
const jpeg = Uint8Array.of(255, 216, 255, 217)
const incoming = 'data:image/jpeg;base64,' + Buffer.from(jpeg).toString('base64')
const compressed = 'data:image/webp;base64,d2VicA=='
const names = (n) => Array.from({ length: n }, (_, i) => host + i + '.jpg')

function canvas(t) {
  const sizes = []
  const closed = []
  globalThis.createImageBitmap = async (blob) => ({
    width: 2000,
    height: 1000,
    close: () => closed.push(blob.type),
  })
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ drawImage: () => {} }),
      toDataURL(type) {
        sizes.push([type, this.width, this.height])
        return this.width > 640 ? compressed + 'A'.repeat(81_000) : compressed
      },
    }),
  }
  t.after(() => {
    delete globalThis.createImageBitmap
    delete globalThis.document
  })
  return { sizes, closed }
}

test('Only same-origin static raster photos qualify on unconfigured sites', () => {
  assert.equal(publicPhotoURL('member.JPG', page), host + 'about/member.JPG')
  assert.equal(publicPhotoURL('../photo.webp', page), host + 'photo.webp')
  for (const src of [
    '', null, 'http://charity.example/a.jpg', '//other.example/a.png',
    'https://user:pass@charity.example/a.jpg', 'https://charity.example:8443/a.jpg',
    'logo.svg', 'photo.jpg?signed=private', 'photo.jpg#fragment', 'photo.jpg?',
    'data:image/webp;base64,abc', '/'.repeat(600) + 'long.png', 'a'.repeat(500) + '.png',
  ]) assert.equal(publicPhotoURL(src, page), '')
  assert.equal(publicPhotoURL('a.png', 'https://127.0.0.1/'), '')
  assert.equal(publicPhotoURL('a.png', 'https://private.internal/'), '')
})

const tap = 'https://www.theanimationproject.org/'
const cdn = 'https://images.squarespace-cdn.com/content/v1/5d853c9bd277641ad03a954e/'
const asset = cdn + '1656425471030-WOU85UFKPMSR6ZIH799Z/Copy+of+IMG_3460.png'
test('Squarespace assets are restricted to the approved homepage, directory and size syntax', () => {
  assert.equal(publicPhotoURL(asset, tap), asset)
  assert.equal(publicPhotoURL(asset + '?format=2500w', tap), asset)
  assert.equal(publicPhotoURL(asset.slice(6), tap), asset)
  assert.equal(publicPhotoURL(asset, tap + 'other'), '')
  assert.equal(publicPhotoURL(asset, page), '')
  for (const src of [
    asset.replace('5d853c9bd277641ad03a954e','other'), asset.replace('https:', 'http:'),
    asset.replace('images.', 'other.'), asset.replace('images.', 'auth@images.'),
    asset + '?format=750w&extra=1', asset + '?token=private', asset + '?format=50w',
    asset + '#fragment', asset + '?', asset + '.svg', cdn + 'folder/a%2Fb.jpg',
    cdn + 'folder/../../other/folder/photo.jpg', tap + 'image.jpg?format=750w',
  ]) assert.equal(publicPhotoURL(src, tap), '')
})

test('A relayed Squarespace homepage reads its own CDN directly without passing it to the relay', async (t) => {
  canvas(t)
  const failed = cdn + '6c053427-91f0-494e-9a4d-082bf79fd84c/IMG_2644.JPG'
  const calls = []
  const relay = t.mock.fn(async (route, body) => {
    assert.equal(route, 'import')
    assert.deepEqual(body, { url: tap, photos: [tap + 'local.jpg'] })
    return {photos:[incoming]}
  })
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    assert.equal(options.mode, 'cors')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.referrerPolicy, 'no-referrer')
    if (url.startsWith(failed)) throw Error('CORS')
    return new Response(jpeg, {headers:{'content-type':'image/jpeg'}})
  })
  const result = await copyPublicPhotos(
    [asset, 'local.jpg', failed, asset + '?format=1000w', 'https://other.example/a.png'], tap, relay,
  )
  assert.equal(relay.mock.callCount(), 1)
  assert.deepEqual(calls, [asset + '?format=750w', failed + '?format=750w'])
  assert.deepEqual(result, new Map([[tap + 'local.jpg', compressed], [asset, compressed]]))
})

test('Relay batches deduplicate, cap at 70, and keep partial results when one batch fails', async (t) => {
  const { sizes, closed } = canvas(t)
  const urls = names(75)
  const counts = []
  const calls = []
  let running = 0, peak = 0
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('No direct fetch') })
  async function relay(route, body) {
    calls.push([route, body.url, body.photos.length])
    peak = Math.max(peak, ++running)
    await Promise.resolve()
    running--
    if (body.photos[0] === urls[10]) throw Error('Unavailable')
    return { photos: [incoming, 'data:image/jpeg;base64,PC9zdmc+', 'https://remote.example/x'] }
  }
  const result = await copyPublicPhotos([urls[0], ...urls], page, relay, (...p) => counts.push(p))
  assert.equal(peak, 2)
  assert.equal(fetch.mock.callCount(), 0)
  assert.deepEqual(calls, Array(7).fill(['import', page, 10]))
  assert.deepEqual(counts, Array.from({ length: 70 }, (_, i) => [i + 1, 70]))
  assert.equal(result.size, 6)
  assert.equal(result.get(urls[0]), compressed)
  assert.equal(result.has(urls[10]), false)
  assert.deepEqual(sizes.slice(0, 2), [['image/webp', 960, 480], ['image/webp', 640, 320]])
  assert.deepEqual(closed, Array(6).fill('image/jpeg'))
  await copyPublicPhotos(urls, page + '?secret=skip', relay)
  assert.equal(calls.length, 7)
})

test('Browser reads omit credentials and reject wrong types and oversize streams', async (t) => {
  canvas(t)
  const urls = names(7)
  let running = 0, peak = 0
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(options)
    peak = Math.max(peak, ++running)
    await Promise.resolve()
    running--
    const headers = { 'content-type': 'image/jpeg' }
    if (url === urls[1]) headers['content-length'] = '1800000'
    if (url === urls[2]) headers['content-type'] = 'text/html'
    if (url === urls[3]) return new Response(new Uint8Array(1_750_001), { headers })
    if (url === urls[4]) throw Error('CORS')
    if (url === urls[5]) return new Response('<svg/>', { headers })
    return new Response(jpeg, { headers })
  })
  const result = await copyPublicPhotos(urls, page)
  assert.equal(peak, 3)
  assert.equal(requests.length, 7)
  for (const options of requests) {
    assert.equal(options.mode, 'cors')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.redirect, 'error')
  }
  assert.deepEqual(result, new Map([[urls[0], compressed], [urls[6], compressed]]))
})

test('A stalled relay does not block the import or mutate the result later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  canvas(t)
  const { promise, resolve } = Promise.withResolvers()
  const read = copyPublicPhotos(names(1), page, () => promise)
  t.mock.timers.tick(20_000)
  const result = await read
  resolve({ photos: [incoming] })
  await new Promise((done) => setImmediate(done))
  assert.equal(result.size, 0)
})

test('Large direct imports share a character budget across repeated placements and cap at 120 files', async (t) => {
  const { closed } = canvas(t)
  const urls = names(125)
  let running = 0, peak = 0
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    peak = Math.max(peak, ++running)
    await Promise.resolve()
    running--
    return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
  })
  const data = (length) => 'data:image/webp;base64,' + 'A'.repeat(length)
  // A 35k-character image fits for 120 files but exceeds the 150-placement budget.
  globalThis.document.createElement = () => ({
    getContext: () => ({ drawImage: () => {} }),
    toDataURL() { return data(this.width > 480 ? 35_000 : 30_000) },
  })
  let last
  const images = await copyPublicPhotos([urls[0], ...urls], page, null, (...p) => { last = p }, 150)
  assert.equal(peak, 4)
  assert.equal(fetch.mock.callCount(), 120)
  assert.equal(images.size, 120)
  assert.equal(closed.length, 120)
  assert.deepEqual(last, [120, 120])
  assert.equal(images.get(urls[0]), data(30_000))
  assert.ok([...images.values()].every(image => image.length * 150 <= 4_550_000))
  assert.equal(images.has(urls[120]), false)
})

test('Only large direct imports receive the longer deadline and extra photo slots', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { promise } = Promise.withResolvers()
  let signal
  t.mock.method(globalThis, 'fetch', (_, options) => {
    signal = options.signal
    return promise
  })
  const read = copyPublicPhotos(names(80), page, null, undefined, 80)
  t.mock.timers.tick(34_999)
  assert.equal(signal.aborted, false)
  t.mock.timers.tick(1)
  assert.equal(signal.aborted, true)
  assert.equal((await read).size, 0)
  let requested = 0
  await copyPublicPhotos(names(80), page, async (_, { photos }) => {
    requested += photos.length
    return { photos: [] }
  }, undefined, 80)
  assert.equal(requested, 70)
})

test('A linked gallery preserves one destination, individual pictures and a single accessibility reminder', async () => {
  const { photoGallery } = await import('../studio/import.js')
  const { blank, newAction, schema } = await import('../studio/model.js')
  const { publicSnapshot, audit } = await import('../studio/release.js')
  const site = blank('Neighborhood garden')
  const link = newAction('Meet the team', 'https://charity.example/team')
  site.actions.push(link)
  const photos = [
    { image: 'plants', alt: 'Garden staff' }, { image: 'park' }, { image: '' }, { image: 'book' },
  ]
  const gallery = photoGallery(site, photos, 'Garden day', 'Thank you', link.id)
  site.pages[0].sections = [gallery]
  assert.equal(gallery.action, link.id)
  assert.equal(gallery.layout, 'grid')
  assert.equal(site.collections[0].items.length, 3)
  assert.deepEqual(site.collections[0].items.map(x => x.values.photo), ['plants', 'park', 'book'])
  assert.equal(new Set(site.collections[0].items.map(x => x.id)).size, 3)
  assert.equal(audit(site).filter(x => /2 of 3 are blank/.test(x.message)).length, 1)
  const shown = publicSnapshot(schema.parse(site))
  assert.equal(shown.actions.length, 1)
  assert.equal(shown.collections[0].items[0].values.photoAlt, 'Garden staff')
  assert.equal(shown.collections[0].items[2].values.photo, 'book')
  assert.equal(photoGallery(site, [{image:''}], '', '', ''), null)
  assert.equal(site.collections.length, 1)
})
