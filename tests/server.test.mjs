import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handler } from '../serve.mjs'
import { blank } from '../studio/model.js'
import { execute } from '../studio/planner.js'

// Use the same request handler as the local server without opening any network ports.
const host = '127.0.0.1:41230'
async function call(app, url, method = 'GET', body, headers = {}) {
  const req = Readable.from([Buffer.from(body === undefined ? '' : JSON.stringify(body))])
  Object.assign(req, {
    url,
    method,
    socket: { localPort: 41230 },
    headers: {
      host,
      'x-foldmark': 'studio',
      origin: 'http://' + host,
      'content-type': 'application/json',
      ...headers,
    },
  })
  const result = {}
  await app(req, {
    setHeader() {},
    writeHead(status) {
      result.status = status
    },
    end(data) {
      result.data = JSON.parse(data)
    },
  })
  return result
}

test('the local server exposes no general filesystem or remote API', async () => {
  const app = handler({})
  assert.deepEqual((await call(app, '/api/status')).data, {
    assistant: false,
    provider: '',
    project: false,
  })
  for (const url of ['/api/project', '/serve.mjs', '/../package.json', '/.env', '/studio/model.js'])
    assert.equal((await call(app, url)).status, 404)
  assert.equal((await call(app, '/api/plan', 'POST', {})).status, 404)
  for (const headers of [
    { host: 'attacker.example' },
    { 'x-foldmark': '' },
    { origin: 'https://example.org' },
  ])
    assert.equal((await call(app, '/api/status', 'GET', undefined, headers)).status, 403)
  assert.equal((await call(app, '/api/project', 'PUT', {}, { origin: undefined })).status, 403)
  assert.equal(
    (await call(app, '/api/plan', 'POST', {}, { 'content-type': 'text/plain' })).status,
    415,
  )
})

test('saving a project preserves a prior copy and rejects stale or invalid changes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'foldmark-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'garden.json')
  const original = JSON.stringify(blank(), null, 2)
  await writeFile(file, original)
  const app = handler({ FOLDMARK_PROJECT: file })
  assert.deepEqual((await call(app, '/api/status')).data, {
    assistant: false,
    provider: '',
    project: true,
  })
  const get = () => call(app, '/api/project')
  const put = (data) => call(app, '/api/project', 'PUT', data)
  const { data } = await get()
  data.site.name = 'Garden'
  const first = await put(data)
  assert.equal(first.status, 200)
  assert.notEqual(first.data.revision, data.revision)
  assert.equal((await get()).data.revision, first.data.revision)
  assert.equal((await get()).data.site.name, 'Garden')
  assert.equal(await readFile(file + '.foldmark.bak', 'utf8'), original)
  assert.equal((await put(data)).status, 409)
  assert.equal((await put({ ...data, site: {} })).status, 422)
  const latest = (await get()).data
  await writeFile(file, JSON.stringify(blank('Edited elsewhere')))
  assert.equal((await put(latest)).status, 409)
  assert.equal((await get()).data.site.name, 'Edited elsewhere')
  assert.deepEqual((await readdir(dir)).sort(), ['garden.json', 'garden.json.foldmark.bak'])
})

const settings = {
  FOLDMARK_ENDPOINT: 'https://provider.example/v1/chat/completions',
  FOLDMARK_MODEL: 'test-model',
  FOLDMARK_KEY: 'mock-key',
}
const input = { prompt: 'Create a Volunteer page', context: { pages: ['Home'] } }

test('planning is opt-in, sends only the requested outline and returns reviewable operations', async () => {
  const requests = []
  const ops = [{ op: 'page', name: 'Volunteer' }]
  const app = handler(settings, async (url, options) => {
    requests.push({ url, options })
    return Response.json({ choices: [{ message: { content: JSON.stringify({ ops }) } }] })
  })
  assert.deepEqual((await call(app, '/api/status')).data, {
    assistant: true,
    provider: 'provider.example',
    project: false,
  })
  const plan = (body) => call(app, '/api/plan', 'POST', body)
  assert.equal((await plan({})).status, 400)
  assert.equal((await plan({ ...input, context: 'x'.repeat(140000) })).status, 413)
  assert.equal(requests.length, 0)
  const proposal = await plan({ ...input, extra: 'private' })
  assert.deepEqual(proposal, { status: 200, data: { ops } })
  assert.equal(requests.length, 1)
  const { url, options } = requests[0]
  assert.equal(url.href, settings.FOLDMARK_ENDPOINT)
  assert.equal(options.headers.Authorization, 'Bearer mock-key')
  assert.equal(options.redirect, 'error')
  const request = JSON.parse(options.body)
  assert.equal(request.model, 'test-model')
  assert.deepEqual(JSON.parse(request.messages[1].content), input)
  const site = blank('Demo')
  const draft = execute(site, site.pages[0].id, '', proposal.data.ops)
  assert.equal(site.pages.length, 1)
  assert.equal(draft.site.pages[1].name, 'Volunteer')
})

test('insecure providers are disabled and upstream errors stay private', async () => {
  const insecure = handler({ ...settings, FOLDMARK_ENDPOINT: 'http://provider.example' })
  assert.equal((await call(insecure, '/api/status')).data.assistant, false)
  const failing = handler(settings, async () => new Response('Private detail', { status: 401 }))
  const error = await call(failing, '/api/plan', 'POST', input)
  assert.equal(error.status, 502)
  assert.doesNotMatch(error.data.error, /Private detail|mock-key/)
})
