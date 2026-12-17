import test from 'node:test'
import assert from 'node:assert/strict'
import { example } from '../studio/data.js'
import { block, schema } from '../studio/model.js'
import { describePage, visualRun } from '../studio/visualAgent.js'

const day = '2026-12-16'
const edit = { op: 'edit', element: 'title', text: 'A neighborhood garden.' }
const repair = { op: 'edit', element: 'title', device: 'phone', frame: { size: 0.85 } }
const invalid = { op: 'edit', element: 'title', frame: { x: 92, w: 72 } }
const warning = 'Phone heading clips the right edge'
const hero = (site) => site.pages[0].sections[0]
const selection = (site) => ({
  site, day, pageId: site.pages[0].id, sectionId: hero(site).id, elementId: 'title',
})

// Drive the production loop and planner, stubbing only rendering and the model.
function scenario(replies, issues = [], site = example()) {
  const original = structuredClone(site)
  const requests = [], captures = [], phases = []
  const controller = new AbortController()
  const options = {
    ...selection(site),
    prompt: 'Update this heading and check the spacing on phones.',
    signal: controller.signal,
    progress: ({ phase, pass }) => phases.push(phase + pass),
    capture: async (state) => {
      assert.equal(state.signal, controller.signal)
      assert.equal(state.day, day)
      const i = captures.length
      const views = { desktop: 'desktop-' + i, phone: 'phone-' + i, issues: issues[i] || [] }
      captures.push({ state, views })
      return views
    },
    ask: async (request, signal) => {
      assert.equal(signal, controller.signal)
      assert.equal(request.prompt, options.prompt)
      requests.push(request)
      const ops = replies[requests.length - 1]
      assert.ok(ops, 'Unexpected additional model call')
      return { ops, note: 'Observation ' + requests.length }
    },
  }
  const run = async (overrides) => {
    try {
      return await visualRun({ ...options, ...overrides })
    } finally {
      assert.deepEqual(site, original, 'Preview must leave the original draft unchanged')
    }
  }
  return { run, options, controller, captures, requests, phases }
}

test('each pass sees the rendered candidate, with a read-only third verification', async () => {
  const { run, captures, requests, phases } = scenario(
    [[edit], [repair], [{ op: 'page', name: 'Volunteer' }]],
    [[], [warning], []],
  )
  const { site, steps, visual } = await run()
  assert.deepEqual(phases, [
    'capture1', 'plan1', 'apply1', 'capture2', 'review2', 'apply2', 'capture3', 'verify3',
  ])
  for (const [i, { state, views }] of captures.entries()) {
    const { context, visual } = requests[i]
    assert.equal(context.currentText, hero(state.site).title)
    assert.deepEqual(visual, { ...views, pass: i + 1, final: i === 2, history: steps.slice(0, i) })
  }
  assert.equal(requests[1].context.currentText, edit.text)
  assert.deepEqual(requests[2].context.phoneFrame, repair.frame)
  assert.deepEqual(hero(site).frames, { m_title: repair.frame })
  assert.equal(site.pages.length, captures[0].state.site.pages.length)
  assert.equal(steps.length, 2)
  assert.deepEqual(visual.before, captures[0].views)
  assert.deepEqual(visual.after, captures[2].views)
  assert.equal(visual.passes, 3)
  assert.deepEqual(visual.notes.map(({ pass }) => pass), [1, 2, 3])
})

test('a rejected plan retries against the original previews with a reason in history', async () => {
  const { run, captures, requests } = scenario([[invalid], [edit], []])
  const result = await run()
  assert.equal(captures.length, 2)
  assert.equal(requests[1].visual.phone, requests[0].visual.phone)
  assert.match(requests[1].visual.history[0], /rejected/i)
  assert.equal(requests[2].visual.final, true)
  assert.equal(hero(result.site).title, edit.text)
  assert.equal(result.steps.length, 1)
})

test('review history redacts destination URLs and bounds diagnostic text', async () => {
  const url = 'https://donations.example/private-form'
  const issue = url + ' ' + 'x'.repeat(500)
  const { run, requests } = scenario(
    [[{ op: 'box', type: 'button', text: 'Volunteer', url }], []],
    [[], []].map(() => Array(25).fill(issue)),
  )
  const { steps } = await run()
  assert.ok(steps[0].includes(url))
  assert.ok(!JSON.stringify(requests[1]).includes(url))
  assert.match(requests[1].visual.history[0], /\[link\]/)
  assert.equal(requests[1].visual.issues.length, 18)
  assert.ok(requests[1].visual.issues.every((s) => s.length <= 400))
})

test('cancelling before capture, during review capture or while waiting for a reply stops the run', async () => {
  for (const stage of ['before', 'capture', 'ask']) {
    const { run, options, controller, requests, captures } = scenario([[edit], [repair], []])
    if (stage === 'before') controller.abort()
    await assert.rejects(run({
      capture: async (state) => {
        const result = await options.capture(state)
        if (stage === 'capture' && captures.length === 2) controller.abort()
        return result
      },
      ask: async (...args) => {
        const result = await options.ask(...args)
        if (stage === 'ask') controller.abort()
        return result
      },
    }), { name: 'AbortError' })
    assert.equal(requests.length, stage === 'before' ? 0 : 1)
    assert.equal(captures.length, { before: 0, capture: 2, ask: 1 }[stage])
  }
})

test('both previews are required before asking for a plan', async () => {
  for (const missing of ['phone', 'desktop']) {
    const { run, requests } = scenario([[edit]])
    const capture = async () => ({ phone: 'p', desktop: 'd', [missing]: '', issues: [] })
    await assert.rejects(run({ capture }), /both previews/i)
    assert.equal(requests.length, 0)
  }
})

test('empty proposals and unchanged site versions cannot become preview edits', async () => {
  await assert.rejects(scenario([[]]).run(), /Observation 1|no change/i)
  for (const site of [example(), schema.parse(example())]) {
    const same = { ...edit, text: hero(site).title }
    const { run, captures } = scenario([[same], [same]], [], site)
    await assert.rejects(run(), /repeat|unchanged|no change/i)
    assert.equal(captures.length, 1)
  }
})

test('repeated, invalid and out-of-scope repairs cannot overwrite a valid candidate', async () => {
  const site = example()
  site.pages[0].sections[1].hidden = true
  hero(site).frames = { body: { hidden: true } }
  for (const followUp of [
    [edit], [invalid], [repair, { ...edit, text: 'Replace this text' }],
    [{ op: 'page', name: 'Volunteer' }],
    [{ op: 'box', type: 'button', text: 'Join', url: 'https://example.org/' }],
    [{ op: 'sectionStyle', page: 'Programs', section: 'Programs', layout: 'list' }],
    [{ op: 'sectionStyle', section: 'Programs', layout: 'list' }],
    [{ op: 'edit', element: 'body', frame: { size: 1.3 } }],
    [{ op: 'style', accent: '#003300' }],
  ]) {
    const { run, captures } = scenario([[edit], followUp, []], [], site)
    const result = await run()
    assert.equal(captures.length, 2, JSON.stringify(followUp))
    assert.deepEqual(result.site, captures[1].state.site)
    assert.equal(result.steps.length, 1)
    assert.equal(hero(result.site).title, edit.text)
  }
})

test('a worse repair falls back to the earlier candidate and its matching preview and steps', async () => {
  const { run, captures } = scenario([[edit], [repair], []], [[], [], [warning]])
  const result = await run()
  assert.equal(captures.length, 3)
  assert.deepEqual(result.site, captures[1].state.site)
  assert.deepEqual(result.visual.after, captures[1].views)
  assert.equal(result.steps.length, 1)
})

test('a repair may not reintroduce a warning the initial edit already fixed', async () => {
  const other = 'Desktop button clips the left edge'
  const { run, captures } = scenario([[edit], [repair], []], [[warning, other], [other], [warning]])
  const result = await run()
  assert.deepEqual(result.visual.after, captures[1].views)
  assert.deepEqual(result.site, captures[1].state.site)
})

test('new clipping blocks a proposal even if another warning disappeared or a new page was created', async () => {
  for (const [first, initial] of [
    [edit, []], [edit, ['Desktop button clips the left edge']],
    [{ op: 'page', name: 'Stories' }, [warning]],
  ]) {
    const { run } = scenario([[first], []], [initial, [warning]])
    await assert.rejects(run(), /layout|warning|clipping/i)
  }
})

test('new publishing blockers reject the plan, without exposing private audit details', async () => {
  // The volunteer template needs a destination for the signup button.
  const unlinked = [{ op: 'page', name: 'Volunteer' }]
  const rejected = scenario([unlinked, unlinked])
  await assert.rejects(rejected.run(), /publishing error/i)
  assert.equal(rejected.captures.length, 1)
  assert.match(rejected.requests[1].visual.history[0], /publishing error/i)
  assert.ok(!JSON.stringify(rejected.requests).includes('Sign up for a shift'))

  const recovered = scenario([unlinked, [edit], []])
  const result = await recovered.run()
  assert.deepEqual(schema.parse(result.site), result.site)
  assert.equal(result.visual.errors, 0)
  assert.equal(hero(result.site).title, edit.text)
  assert.equal(result.site.pages.length, recovered.options.site.pages.length)
})

test('an existing publishing blocker does not prevent unrelated changes', async () => {
  const site = example()
  site.actions.find((a) => a.id === site.navAction).url = ''
  const result = await scenario([[edit], []], [], site).run()
  assert.equal(result.visual.errors, 1)
  assert.equal(hero(result.site).title, edit.text)
})

test('inactive sections stay out of model context and cannot be edited through a stale selection', async () => {
  for (const status of [{ hidden: true }, { start: '2026-12-17' }, { end: '2026-12-15' }]) {
    const site = example()
    Object.assign(hero(site), status)
    const context = describePage(selection(site))
    assert.equal(context.section, undefined)
    assert.ok(!JSON.stringify(context).includes(hero(site).title))
    const { run, requests } = scenario([[edit], []], [], site)
    await assert.rejects(run(), /select|visible|active|section/i)
    assert.equal(requests.length, 0)
  }
})

test('a large page retains today’s selected section in bounded context without hidden or unrelated text', () => {
  const site = example()
  const page = site.pages[0]
  for (let i = 0; i < 60; i++) page.sections.push(block('text', { title: 'Part ' + i, body: '🌻'.repeat(300) }))
  const last = page.sections.at(-1)
  Object.assign(last, { start: day, end: day, title: 'Today only', body: 'Staff only', frames: { body: { hidden: true } } })
  const context = describePage({ ...selection(site), sectionId: last.id })
  assert.equal(context.currentText, last.title)
  assert.equal(context.pages[0].sections.at(-1).id, last.id)
  assert.ok(context.pages.slice(1).every((p) => !p.sections.length))
  const json = JSON.stringify(context)
  assert.ok(Buffer.byteLength(json) <= 18300)
  assert.ok(!json.includes(last.body))
  assert.ok(!json.includes(site.pages[1].sections[1].title))
})
