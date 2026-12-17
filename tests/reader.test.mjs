import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const bundle = await build({ entryPoints: ['worker/reader.mjs'], write: false, minify: true, format: 'esm', bundle: true })
const code = bundle.outputFiles[0].contents
assert.ok(code.length < 13000)
let serial = 0
const studio = 'https://foldmark.columbia-software-solutions.workers.dev'
const service = 'https://reader.workers.dev'
const site = 'https://public.org/'
const html = '<!doctype html><html><body><h1>Our mission</h1></body></html>'
const ok = (content = html, headers = {}) => new Response(content, {
  headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers },
})
const redirect = (url, status = 302) => new Response('moved', { status, headers: { location: url } })

// Each fixture starts a fresh isolate. No test reaches the Internet.
async function fixture(t, respond = () => ok()) {
  const worker = (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64') + '#' + ++serial)).approvedRead
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url, init })
    return respond(url, init, calls.length)
  })
  async function send(data, expected = 200, options = {}) {
    const method = options.method || 'POST'
    const req = new Request(service + (options.path || '/api/read'), {
      method,
      headers: {
        Origin: studio,
        'CF-Connecting-IP': '192.0.2.4',
        'X-Foldmark': 'studio',
        'Content-Type': 'application/json; charset=UTF-8',
        ...options.headers,
      },
      body: method === 'POST' ? options.body ?? JSON.stringify(data) : undefined,
    })
    const response = await worker(req, options.env || {}, 'public.org')
    const content = response.status !== 204 ? await response.json() : null
    assert.equal(response.status, expected, content?.error || 'unexpected response')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff')
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), req.headers.get('Origin') === studio ? studio : null)
    assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null)
    assert.equal(response.headers.get('Set-Cookie'), null)
    if (expected >= 400) {
      assert.deepEqual(Object.keys(content), ['error'])
      assert.equal(typeof content.error, 'string')
      assert.doesNotMatch(content.error, /private-value|public\.org/)
    }
    return content
  }
  return { calls, send }
}

test('Reader accepts studio preflight, rejects other surfaces and malformed requests before fetching', async t => {
  const { send, calls } = await fixture(t)
  const input = { url: site }
  await send(null, 204, { method: 'OPTIONS', headers: { 'X-Foldmark': '' } })
  for (const Origin of ['null', '', 'https://site.org', studio + '.invalid']) {
    await send(input, 403, { headers: { Origin } })
    await send(null, 403, { method: 'OPTIONS', headers: { Origin } })
  }
  for (const method of ['GET', 'HEAD', 'PATCH', 'PUT']) await send(null, 405, { method })
  for (const path of ['/api/import', '/api/read?url=private-value', '/api/read/']) await send(input, 404, { path })
  await send(input, 403, { headers: { 'X-Foldmark': '' } })
  await send(input, 415, { headers: { 'Content-Type': 'text/plain' } })
  await send(null, 400, { body: 'invalid json' })
  await send(null, 400, { body: ' '.repeat(8193) })
  for (const data of [null, {}, [], 'url', { url: null }, { url: 1 }, { ...input, headers: {} }, { ...input, render: 'yes' }])
    await send(data, 400)
  assert.equal(calls.length, 0)
})

test('Nominal public page addresses normalize to HTTPS, preserving safe selectors and omitting tracking data', async t => {
  const { send, calls } = await fixture(t, () => ok(html, { 'Set-Cookie': 'foo=private-value' }))
  for (const input of ['public.org', ' public.org ', 'http://public.org/', '//public.org', site + '#part', site + '?utm_source=social&fbclid=private-value']) {
    const result = await send({ url: input }, 200, { headers: {
      Cookie: 'id=private-value', Authorization: 'Bearer private-value', Referer: 'https://source.org/private-value', 'X-Team-Code': 'private-value',
    } })
    assert.deepEqual(result, { url: site, html })
    const { url, init } = calls.at(-1)
    assert.equal(url, site)
    assert.equal(init.method, 'GET')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'manual')
    assert.ok(init.signal instanceof AbortSignal)
    assert.equal(init.body, undefined)
    assert.deepEqual(Object.keys(init.headers).sort(), ['Accept', 'User-Agent'])
    assert.ok(!JSON.stringify(init).includes('private-value'))
  }
  const url = site + 'events/?p=102&lang=es'
  assert.deepEqual(await send({ url: url + '&utm_campaign=work#abc', render: false }), { url, html })
  assert.equal(calls.at(-1).url, url)
})

test('Invalid names, literal addresses, protocol tricks, nonstandard ports and private query links are blocked before network access', async t => {
  const { send, calls } = await fixture(t)
  for (const url of [
    '', ' ', 'http://localhost', 'localhost:3000', 'https://host', 'ftp://public.org', 'file:///etc/hosts',
    'javascript:alert(1)', 'data:text/html,<h1>hi</h1>', 'https://public.org:4020', 'https://public.org:80',
    'https://user:private-value@public.org', 'https://private-value@public.org', 'https://foo.internal',
    'https://service.localhost/', 'https://metadata.google.internal/', 'https://printer.lan', 'https://router.home.arpa/',
    'https://169.254.169.254', 'http://127.1', 'https://[::1]', 'https://[::ffff:127.0.0.1]/', 'http://10.0.0.1/',
    'https://127.0.0.1.', 'https://0x7f000001', 'https://2130706433/', 'https://%31%32%37.0.0.1', 'https://8.8.8.8/',
    'https://public.org\\local.test', 'https://a..b.com', 'https://bad-name-.org', 'https://public.org\n.host.org',
    site + 'callback/', site + 'reset-password/private-value', site + 'newsletter/unsubscribe/private-value',
    site + '?%74oken=private-value', site + '?page=private-value', site + '?api_key=private-value',
    site + '?redirect=https://alternate.org/', site + '?id=123&id=456', site + 'tester%40public.org',
    site + 'a'.repeat(3001),
  ]) await send({ url }, 400)
  await send({ url: service }, 422)
  assert.equal(calls.length, 0)
})

test('Reader rechecks the redirect chain, resolves relative destinations, forbids HTTPS downgrade and detects loops', async t => {
  let next
  const { send, calls } = await fixture(t, url => {
    if (url === site) return redirect(next)
    if (url === site + 'team/') return redirect('../about', 301)
    if (url === site + 'about') return redirect('https://www.public.org/page#part', 308)
    return ok()
  })
  next = '/team/'
  assert.deepEqual(await send({ url: site }), { url: 'https://www.public.org/page', html })
  assert.deepEqual(calls.map(c => c.url), [site, site + 'team/', site + 'about', 'https://www.public.org/page'])
  for (const destination of ['https://127.0.0.1/', '//router.lan', 'http://public.org/', '/?session=private-value', 'https://x@public.org/']) {
    next = destination
    const before = calls.length
    await send({ url: site }, 400)
    assert.equal(calls.length, before + 1)
  }
  next = '#cycle'
  await send({ url: site }, 422)
})

test('Too many redirects and unsafe response formats stop with no page data', async t => {
  let response
  const { send, calls } = await fixture(t, (_, __, n) => response || redirect('/' + n))
  await send({ url: site }, 422)
  assert.equal(calls.length, 6)
  for (response of [
    new Response('forbidden private-value', { status: 403 }),
    new Response('missing', { status: 302 }),
    new Response('not a full page', { status: 206 }),
    ok(''), ok(' \r\n'), ok('a\0b'),
    ok(html, { 'Content-Type': 'application/json' }),
    ok(html, { 'Content-Type': 'text/html-custom' }),
    ok(html, { 'Content-Disposition': 'attachment; filename=index.html' }),
    ok(html, { 'cf-mitigated': 'challenge' }),
  ]) await send({ url: site }, 422)
})

test('Header and streamed size limits both work, including decoded UTF-8 size and split characters', async t => {
  let response
  const { send } = await fixture(t, () => response)
  response = ok('tiny', { 'Content-Length': '4000001' })
  await send({ url: site }, 413)
  response = ok('x'.repeat(4_000_001))
  await send({ url: site }, 413)
  response = ok(new Uint8Array(2_000_001).fill(233), { 'Content-Type': 'text/html; charset=iso-8859-1' })
  await send({ url: site }, 413)
  const text = '<p>Buenas tardes, María!</p>'
  const bytes = new TextEncoder().encode(text)
  response = ok(new ReadableStream({ start(controller) {
    for (const value of bytes) controller.enqueue(Uint8Array.of(value))
    controller.close()
  }}), { 'Content-Type': 'application/xhtml+xml; charset=UTF-8' })
  assert.deepEqual(await send({ url: site }), { url: site, html: text })
})

test('Transport and deadline errors never reflect network details or tokens', async t => {
  const { send } = await fixture(t, (_, __, n) => {
    if (n === 1) throw Error('resolver private-value')
    throw new DOMException('private-value', 'TimeoutError')
  })
  await send({ url: site }, 502)
  await send({ url: site }, 504)
})

test('Reader limits requests per caller and honors a configured Cloudflare rate limiter', async t => {
  const { send, calls } = await fixture(t)
  for (let i = 0; i < 45; i++) await send({ url: site })
  await send({ url: site }, 429)
  const headers = { 'CF-Connecting-IP': '192.0.2.5' }
  await send({ url: site }, 200, { headers })
  let received
  const env = { FOLDMARK_READER_LIMIT: { async limit(data) { received = data; return { success: false } } } }
  await send({ url: site }, 429, { headers, env })
  assert.deepEqual(received, { key: '192.0.2.5' })
  assert.equal(calls.length, 46)
})

test('Browser rendering is opt-in, requires a confirmed final page and rejects raw HTML', async t => {
  const { send, calls } = await fixture(t, url => url === site ? redirect('/about') : ok())
  const renders = []
  const env = { BROWSER: { async quickAction(...args) {
    renders.push(args)
    return renders.length === 1 ? ok(html) : Response.json({ success: true, result: html, meta:{finalUrl:site+'about'} })
  } } }
  await send({ url: site, render: true }, 503)
  assert.equal(calls.length, 0)
  await send({ url: site }, 200, { env })
  assert.equal(renders.length, 0)
  await send({url:site,render:true},422,{env})
  {
    const data = await send({ url: site, render: true }, 200, { env })
    assert.deepEqual(data, { url: site + 'about', rendered: true, html })
    const [name, options] = renders.at(-1)
    assert.equal(name, 'content')
    assert.equal(options.url, site + 'about')
    assert.deepEqual(options, { url: site + 'about', gotoOptions: { waitUntil: 'networkidle2' } })
  }
  await send({ url: 'https://192.168.1.1/', render: true }, 400, { env })
  assert.equal(renders.length, 2)
})

test('Render errors and oversized snapshots are rejected, with a tighter budget for managed browser use', async t => {
  const { send, calls } = await fixture(t)
  let count = 0
  const env = { BROWSER: { async quickAction() {
    if (++count === 1) return Response.json({ success: false, errors: ['private-value'] })
    if (count === 2) return new Response('private-value', { status: 500 })
    if (count === 3) return ok('<p>' + 'x'.repeat(4_000_001))
    return Response.json({success:true,result:html,meta:{finalUrl:site}})
  } } }
  const body = { url: site, render: true }
  for (const status of [502, 500, 413, 429]) await send(body, status, { env })
  for (let i = 0; i < 4; i++)
    await send(body, i < 3 ? 200 : 429, { env, headers: { 'CF-Connecting-IP': '192.0.2.' + (i + 5) } })
  assert.equal(count, 6)
  assert.equal(calls.length, 6)
})


test('Render diagnostics expose only the safe HTTP status, never upstream headers or bodies', async t => {
  const { send } = await fixture(t)
  for (const status of [400, 422, 429]) {
    const env = { BROWSER: { async quickAction() {
      return Response.json({ errors: [{ message: 'private-value' }] }, { status, headers: { 'Set-Cookie': 'secret=private-value' } })
    } } }
    const details = await send({ url: site, render: true }, status, { env })
    assert.ok(details.error.includes('HTTP ' + status))
  }
})

test('Rendered HTML uses only the validated final URL and rejects non-public destinations or failed target status', async t => {
  const { send } = await fixture(t)
  const run = (meta, status) => send({ url: site, render: true }, status, { env: { BROWSER: {
    async quickAction() { return { result: html, success: true, meta } },
  } } })
  const finalUrl = site + 'home/'
  assert.deepEqual(await run({ status: 200, finalUrl, headers: { key: 'private-value' } }, 200),
    { html, rendered: true, url: finalUrl })
  await run({ status: 200, finalUrl: 'https://127.0.0.1/' }, 400)
  const details = await run({ status: 403 }, 403)
  assert.match(details.error, /HTTP 403/)
})
