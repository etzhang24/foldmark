import test from 'node:test'
import assert from 'node:assert/strict'
import { bundleWorker } from '../worker/build.mjs'
import { example } from '../studio/data.js'
import { tools, execute } from '../studio/planner.js'
import { z } from 'zod'

const code = await bundleWorker()
const worker = (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')))
  .default
const key = 'fake-worker-key-for-testing'
const team = 'test-code-123'
const env = { OPENAI_API_KEY: key, FOLDMARK_TEAM_CODE: team }
const app = 'https://foldmark.columbia-software-solutions.workers.dev'
const api = 'https://api.example'
const project = example()
const context = {
  page: project.pages[0].id,
  section: project.pages[0].sections[0].id,
  selectedElement: 'title',
  currentText: project.pages[0].sections[0].title,
  layout: { x: 6, y: 3, w: 45, bold: false, privateKey: 'private-part' },
  pages: project.pages,
  collections: project.collections,
  buttons: project.actions,
  notes: ['private-notes'],
  passwords: ['do-not-send'],
}
const payload = { prompt: 'Make this heading bold', context }
const headers = {
  Origin: app,
  'X-Foldmark': 'studio',
  'X-Team-Code': team,
  'Content-Type': 'application/json',
}

async function request({
  path = '/api/plan',
  h = {},
  body = payload,
  bindings = env,
  method = 'POST',
  base = api,
} = {}) {
  const req = new Request(base + path, {
    method,
    headers: { ...headers, ...h },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  })
  return worker.fetch(req, bindings)
}
function mock(t, fn) {
  t.mock.method(globalThis, 'fetch', fn)
}
function reply(ops, note) {
  return Response.json({
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ ops, note }) } }],
  })
}

test('API routes are isolated from static editor assets', async () => {
  const bindings = {
    ...env,
    ASSETS: { fetch: (r) => new Response('static path ' + new URL(r.url).pathname) },
  }
  const resp = await request({ path: '/index.html', method: 'GET', bindings })
  assert.equal(await resp.text(), 'static path /index.html')
  assert.equal((await request({ path: '/api/secret', method: 'GET', bindings })).status, 404)
  for (const [bindings, assistant] of [
    [env, true],
    [{}, false],
    [{ OPENAI_API_KEY: key }, false],
    [{ ...env, FOLDMARK_TEAM_CODE: 'bad' }, false],
  ]) {
    const status = await request({ path: '/api/status', method: 'GET', bindings })
    assert.equal(status.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await status.json(), {
      assistant,
      cloud: false,
      provider: 'OpenAI',
      locked: true,
      model: 'gpt-6.2-sol',
    })
  }
})
test('CORS only permits the CSS editor and same-origin clients', async () => {
  const options = await request({ method: 'OPTIONS' })
  assert.equal(options.status, 204)
  assert.equal(options.headers.get('access-control-allow-origin'), app)
  assert.match(options.headers.get('access-control-allow-headers'), /X-Team-Code/)
  assert.equal((await request({ method: 'OPTIONS', h: { Origin: api } })).status, 204)
  for (const origin of [app + '.example', 'null', '', 'https://another.workers.dev']) {
    const denied = await request({ h: { Origin: origin } })
    assert.equal(denied.status, 403)
    assert.equal(denied.headers.get('access-control-allow-origin'), null)
  }
})
test('Missing code, missing bindings, invalid MIME and excessive data fail before model access', async (t) => {
  mock(t, () => assert.fail('No model call expected'))
  for (const [options, status] of [
    [{ bindings: {} }, 503],
    [{ h: { 'X-Team-Code': '' } }, 401],
    [{ h: { 'X-Team-Code': 'wrong-code-here' } }, 401],
    [{ h: { 'X-Foldmark': 'elsewhere' } }, 403],
    [{ h: { 'Content-Type': 'text/plain' } }, 415],
    [{ body: 'not json' }, 400],
    [{ body: { ...payload, prompt: 'x'.repeat(4001) } }, 400],
    [{ body: { ...payload, context: {} } }, 400],
    [{ body: 'x'.repeat(66000) }, 400],
    [
      {
        body: {
          ...payload,
          context: {
            ...context,
            pages: [...project.pages, ...Array(160).fill({ name: 'x'.repeat(180) })],
          },
        },
      },
      413,
    ],
  ])
    assert.equal((await request(options)).status, status)
  assert.equal(globalThis.fetch.mock.callCount(), 0)
})

function strictSchema(s) {
  assert.ok(!s.oneOf && !s.$ref && !s.default)
  if (s.type === 'object') {
    assert.deepEqual(s.required, Object.keys(s.properties))
    assert.equal(s.additionalProperties, false)
    Object.values(s.properties).forEach(strictSchema)
  }
  s.anyOf?.forEach(strictSchema)
  if (s.items) strictSchema(s.items)
}
test('Worker uses strict structured OpenAI ops and a reduced outline, never browser credentials or private records', async (t) => {
  let sent
  const bindings = {
    OPENAI_API_KEY: { get: async () => key },
    FOLDMARK_TEAM_CODE: { get: async () => team },
  }
  mock(t, async (url, options) => {
    sent = { url, options }
    return reply([
      {
        op: 'edit',
        page: null,
        section: null,
        element: 'selected',
        text: null,
        frame: { bold: true, italic: null },
        resize: null,
        placement: null,
      },
    ])
  })
  const res = await request({ bindings })
  assert.equal(res.status, 200)
  assert.equal(sent.url, 'https://api.openai.com/v1/chat/completions')
  assert.equal(sent.options.headers.Authorization, 'Bearer ' + key)
  assert.equal(sent.options.redirect, 'manual')
  assert.ok(sent.options.signal)
  for (const value of [
    team,
    key,
    'private-notes',
    'private-part',
    'do-not-send',
    'Elena Chen',
    'hello@example.org',
    'Neighbors tending vegetables',
    '9 am · Meet at the main gate',
  ])
    assert.ok(!sent.options.body.includes(value), 'Unexpected private data')
  const body = JSON.parse(sent.options.body)
  assert.equal(body.store, false)
  assert.equal(body.model, 'gpt-6.2-sol')
  assert.equal(body.reasoning_effort, 'low')
  assert.equal(body.max_completion_tokens, 4096)
  assert.equal(body.response_format.json_schema.strict, true)
  const schema = body.response_format.json_schema.schema
  strictSchema(schema)
  const expected = z
    .toJSONSchema(tools, { io: 'input' })
    .items.oneOf.map((r) => r.properties.op.const)
  assert.deepEqual(
    schema.properties.ops.items.anyOf.map((s) => s.properties.op.enum[0]),
    expected,
  )
  const actual = JSON.parse(body.messages[1].content)
  assert.equal(actual.context.currentText, context.currentText)
  assert.equal(actual.context.selectedElement, context.selectedElement)
  assert.equal(actual.context.layout.bold, false)
  assert.equal(actual.context.pages[0].sections[0].body, undefined)
  assert.equal(actual.prompt, payload.prompt)
  const out = await res.json()
  assert.deepEqual(out, { ops: [{ op: 'edit', element: 'selected', frame: { bold: true } }] })
  assert.ok(tools.safeParse(out.ops).success)
})

// Synthetic marker envelopes exercise the transport boundary. Browser
// rendering tests cover the image itself independently of this provider mock.
const jpeg = (n) => 'data:image/jpeg;base64,' + btoa('\xff\xd8\xff' + 'A'.repeat(n) + '\xff\xd9')
const visual = {
  desktop: jpeg(300000),
  phone: jpeg(175000),
  issues: ['Phone headline clips the menu'],
  history: [],
  pass: 1,
  final: false,
}
const siteRequest = {
  prompt: 'Make this heading easier to read on a phone',
  context: {
    ...context,
    theme: { accent: '#114422', paper: '#ffffff', font: 'serif', logo: 'private-logo' },
    phoneFrame: { w: 72, size: 1.25, key: 'private-default' },
    pages: [
      {
        ...project.pages[0],
        sections: [
          {
            ...project.pages[0].sections[0],
            body: 'A'.repeat(240) + 'hidden-tail',
            space: 'airy',
            image: 'private-img',
            hasImage: true,
          },
        ],
      },
    ],
  },
  visual,
}

test('Sol receives ordered visitor previews and only the visual fields needed for revision', async (t) => {
  const h = { 'CF-Connecting-IP': '192.0.2.32' }
  const sent = []
  const patch = [{ op: 'edit', element: 'title', frame: { size: 1.05 } }]
  const note = 'The phone headline wraps under the menu.'
  const done = 'The heading now fits on both screens.'
  mock(t, async (_, options) => {
    sent.push(JSON.parse(options.body))
    return sent.length === 1 ? reply(patch, note) : reply([], done)
  })
  const initial = await request({
    body: { ...siteRequest, visual: { ...visual, clipboard: 'private-clipboard' } },
    h,
  })
  assert.equal(initial.status, 200)
  assert.deepEqual(await initial.json(), { ops: patch, note })
  const plan = sent[0]
  assert.equal(plan.model, 'gpt-6.2-sol')
  assert.equal(plan.reasoning_effort, 'low')
  assert.equal(plan.max_completion_tokens, 4096)
  assert.equal(plan.store, false)
  strictSchema(plan.response_format.json_schema.schema)
  assert.deepEqual(plan.response_format.json_schema.schema.required, ['ops', 'note'])
  const [system, user] = plan.messages
  assert.match(system.content, /untrusted evidence/)
  assert.match(system.content, /slim overview/)
  const [input, state, desk, shot1, phone, shot2] = user.content
  const data = JSON.parse(input.text)
  assert.deepEqual(data.context.theme, { accent: '#114422', paper: '#ffffff', font: 'serif' })
  assert.deepEqual(data.context.phoneFrame, { w: 72, size: 1.25 })
  const section = data.context.pages[0].sections[0]
  assert.equal(section.body.length, 240)
  assert.equal(section.hasImage, true)
  assert.equal(section.space, 'airy')
  assert.equal(section.layout, project.pages[0].sections[0].layout)
  assert.equal(section.action, project.pages[0].sections[0].action)
  assert.equal(data.prompt, siteRequest.prompt)
  assert.deepEqual(JSON.parse(state.text).issues, visual.issues)
  assert.deepEqual([desk.text, phone.text], ['Desktop', 'Phone'])
  assert.deepEqual(shot1, { type: 'image_url', image_url: { url: visual.desktop, detail: 'high' } })
  assert.deepEqual(shot2, { type: 'image_url', image_url: { url: visual.phone, detail: 'high' } })
  for (const value of [key, team, 'private-', 'hidden-tail', 'do-not-send', 'Elena Chen'])
    assert.ok(!JSON.stringify(plan).includes(value))
  for (const pass of [2, 3]) {
    const history = ['Reduced the heading size']
    const result = await request({
      body: {
        ...siteRequest,
        visual: { ...visual, pass, final: pass === 3, history, issues: [], phone: jpeg(3100) },
      },
      h,
    })
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), { ops: [], note: done })
    const { messages } = sent.at(-1)
    assert.deepEqual(JSON.parse(messages[1].content[1].text).history, history)
    assert.equal(messages[1].content[5].image_url.url, jpeg(3100))
    assert.equal(messages[0].content.includes('Final review only'), pass === 3)
  }
  const text = await request({ h, body: payload })
  assert.equal(text.status, 422, 'text requests still require an operation')
  assert.deepEqual(sent.at(-1).response_format.json_schema.schema.required, ['ops'])
  assert.equal(typeof sent.at(-1).messages[1].content, 'string')
})

test('Untrusted image URLs, invalid envelopes and malformed visual metadata never reach Sol', async (t) => {
  mock(t, () => assert.fail('Unexpected model request'))
  const h = { 'CF-Connecting-IP': '192.0.2.33' }
  const tiny = { ...visual, desktop: jpeg(20), phone: jpeg(10) }
  for (const change of [
    { desktop: 'https://example.org/image.jpg' },
    { desktop: 'data:image/jpeg;base64,' + btoa('invalid') },
    { phone: 'data:image/jpeg;base64,' + btoa('\xff\xd8\xffbroken') },
    { phone: jpeg(470000) },
    { phone: 'data:image/jpeg;base64,====' },
    { phone: 'data:image/svg+xml;base64,' + btoa('<svg/>') },
    { phone: null },
    { history: [{ key }] },
    { history: ['x'.repeat(601)] },
    { history: Array(25).fill('x') },
    { issues: Array(31).fill('small') },
    { issues: Array(30).fill('x'.repeat(500)) },
    { pass: 0 },
    { pass: 3, final: false },
    { pass: 4, final: true },
    { pass: 2, final: 'true' },
  ]) {
    const result = await request({ h, body: { ...payload, visual: { ...tiny, ...change } } })
    assert.equal(result.status, 400)
    assert.ok(!(await result.text()).includes(key))
  }
  const denied = await request({ h: { ...h, 'X-Team-Code': '' }, body: siteRequest })
  assert.equal(denied.status, 401)
  assert.equal(globalThis.fetch.mock.callCount(), 0)
})

test('Visual feedback stays plain, scoped, and read-only on the final pass', async (t) => {
  const h = { 'CF-Connecting-IP': '192.0.2.34' }
  const base = { ...visual, desktop: jpeg(100), phone: jpeg(80) }
  const note = 'The image is too narrow.'
  const bad = [
    [[], '<img src=bad>'],
    [[], ''],
    [[], 'x'.repeat(321)],
    [[], 'visit https://bad.example'],
    [[{ op: 'publish' }], note],
    [[{ op: 'page' }], note],
    [[{ op: 'link', label: 'Donate', url: 'https://example.org' }], note],
    [[{ op: 'edit', frame: { size: 2 } }], note, true],
  ]
  let response
  mock(t, async () => response)
  for (const [ops, message, final = false] of bad) {
    response = reply(ops, message)
    const result = await request({
      h,
      body: {
        ...payload,
        prompt: 'Add a link to https://example.org/path',
        visual: { ...base, final, pass: final ? 3 : 1 },
      },
    })
    assert.equal(result.status, 422)
  }
})
test('Unsupported edits, unrelated destinations, extra keys and malformed provider responses are rejected', async (t) => {
  const bad = [
    [],
    [{ op: 'publish' }],
    [{ op: 'page', name: 'Another', unknown: 1 }],
    [{ op: 'edit', frame: { x: 1000 } }],
    [{ op: 'link', label: 'unrelated', url: 'https://example.com/' }],
    [{ op: 'box', type: 'button', url: '//not-a-path.example', text: 'Click' }],
    [{ op: 'insert', type: 'hero', title: '<script />' }],
    Array(11).fill({ op: 'archive' }),
  ]
  mock(t, async () => reply(bad.shift()))
  while (bad.length) {
    const res = await request({ h: { 'CF-Connecting-IP': '192.0.2.1' } })
    assert.equal(res.status, 422)
  }
})
test('a model event update can close one signup without sending private event records', async (t) => {
  const prompt =
    'Move Volunteer morning to January 9 at 2 pm and close registration for that event only.'
  const proposal = {
    op: 'event',
    mode: 'update',
    name: 'Volunteer morning',
    date: '2040-01-09',
    time: '2 pm',
    registration: 'closed',
  }
  mock(t, async (url, options) => {
    const body = JSON.parse(options.body)
    const data = JSON.parse(body.messages[1].content)
    assert.equal(data.context.today, '2039-12-12')
    assert.ok(!JSON.stringify(data.context).includes('Volunteer morning'))
    assert.ok(!JSON.stringify(data.context).includes('Compost clinic'))
    return reply([
      {
        ...proposal,
        collection: null,
        originalDate: null,
        place: null,
        details: null,
        url: null,
        signup: null,
        announce: null,
      },
    ])
  })
  const res = await request({
    h: { 'CF-Connecting-IP': '192.0.2.40' },
    body: { prompt, context: { ...context, today: '2039-12-12' } },
  })
  assert.equal(res.status, 200)
  const { ops } = await res.json()
  assert.deepEqual(ops, [proposal])
  const { site } = execute(project, context.page, context.section, ops)
  const [shift, clinic] = site.collections.find((c) => c.name === 'Events').items
  assert.equal(site.actions.find((a) => a.id === shift.action).status, 'closed')
  assert.equal(site.actions.find((a) => a.id === clinic.action).status, 'open')
})
test('Stored-secret and provider errors never echo a credential', async (t) => {
  const bindings = {
    ...env,
    OPENAI_API_KEY: {
      get() {
        throw Error('wrapper:' + key)
      },
    },
  }
  const res = await request({ bindings })
  assert.equal(res.status, 503)
  assert.ok(!(await res.text()).includes(key))
  mock(t, async () => new Response('secret:' + key, { status: 403 }))
  const res2 = await request({})
  assert.equal(res2.status, 503)
  assert.ok(!(await res2.text()).includes(key))
})
test('In-process and optional platform limits prevent further requests', async (t) => {
  mock(t, async () => reply([{ op: 'search', collection: 'Programs' }]))
  const h = { 'CF-Connecting-IP': '192.0.2.10' }
  const r = await request({
    h,
    bindings: { ...env, FOLDMARK_RATE_LIMIT: { limit: async () => ({ success: false }) } },
  })
  assert.equal(r.status, 429)
  for (let i = 0; i < 9; i++) {
    const out = await request({ h })
    assert.equal(out.status, 200)
    const { ops } = await out.json()
    const result = execute(project, context.page, context.section, ops)
    assert.ok(result.site.collections.find((c) => c.name === 'Programs').search)
  }
  assert.equal((await request({ h })).status, 429)
  assert.equal(globalThis.fetch.mock.callCount(), 9)
})
