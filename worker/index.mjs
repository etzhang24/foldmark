import { prompt as instructions, format } from './schema.mjs'
import { CloudError, collaborate, importPage } from './cloud.mjs'

const studio = 'https://foldmark.columbia-software-solutions.workers.dev'
const model = 'gpt-5.4-mini'
const endpoint = 'https://api.openai.com/v1/chat/completions'
const codeFormat = /^[!-~]{8,128}$/
const encoder = new TextEncoder()
const failure = (status, message) => {
  throw new Problem(status, message)
}
class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function headers(origin) {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
    ...(origin === studio && {
      'Access-Control-Allow-Origin': studio,
      'Access-Control-Allow-Headers': 'Content-Type, X-Foldmark, X-Team-Code',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '600',
    }),
  }
}

// In-memory limits are local to an isolate. A Cloudflare rate limiter can be
// bound for additional enforcement across isolates at a given location.
const counters = new Map()
function limit(key, max) {
  const now = Date.now()
  let record = counters.get(key)
  if (!record || now >= record.until) {
    if (counters.size >= 1024) counters.delete(counters.keys().next().value)
    record = { count: 0, until: now + 60000 }
    counters.set(key, record)
  }
  if (++record.count > max) failure(429, 'Too many requests. Wait a minute and try again.')
}

function configured(binding, code = false) {
  if (typeof binding === 'string') return code ? codeFormat.test(binding) : Boolean(binding.trim())
  return typeof binding?.get === 'function'
}
async function secret(binding) {
  try {
    const value = typeof binding === 'string' ? binding : await binding.get()
    if (typeof value === 'string') return value.trim()
  } catch {}
  return ''
}
async function sameCode(a, b) {
  const sha = (value) => crypto.subtle.digest('SHA-256', encoder.encode(value))
  const [left, right] = await Promise.all([sha(a), sha(b)])
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(left, right)
  const x = new Uint8Array(left),
    y = new Uint8Array(right)
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}

async function json(message, maxBytes, errorStatus, errorMessage) {
  const invalid = () =>
    failure(
      errorStatus,
      errorMessage ||
        (errorStatus === 400
          ? 'Use a smaller site outline and a valid request.'
          : 'OpenAI returned an unreadable response. Please try again.'),
    )
  if (!message.body || Number(message.headers.get('content-length')) > maxBytes) invalid()
  const reader = message.body.getReader()
  const decoder = new TextDecoder()
  let size = 0,
    text = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel()
      invalid()
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(text + decoder.decode())
  } catch {
    invalid()
  }
}

const str = (v, max = 180) => (typeof v === 'string' ? v.slice(0, max) : undefined)
const record = (v) => v && typeof v === 'object' && !Array.isArray(v)
const rows = (list, fn) => (Array.isArray(list) ? list.filter(record).map(fn) : [])
const named = (obj) => ({ id: str(obj.id), name: str(obj.name) })
function frame(data) {
  if (!record(data)) return undefined
  const result = {}
  for (const key of [
    'x',
    'y',
    'w',
    'size',
    'color',
    'align',
    'bold',
    'italic',
    'layer',
    'font',
    'radius',
    'fit',
    'ratio',
  ]) {
    const value = data[key]
    if (
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      (typeof value === 'string' && value.length <= 16)
    )
      result[key] = value
  }
  return result
}

// Project notes, complete pages, images, individual directory records, file
// contents, credentials and the team's access code never go into the outline.
function outline(data) {
  return {
    page: str(data.page),
    section: str(data.section),
    today: str(data.today, 10),
    selectedElement: str(data.selectedElement),
    currentText: str(data.currentText, 2500),
    layout: typeof data.layout === 'string' ? str(data.layout, 32) : frame(data.layout),
    pages: rows(data.pages, (p) => ({
      ...named(p),
      path: str(p.path, 200),
      sections: rows(p.sections, (s) => ({
        id: str(s.id),
        type: str(s.type, 30),
        title: str(s.title),
        collection: str(s.collection),
        boxes: rows(s.boxes, (b) => ({ id: str(b.id), type: str(b.type, 30), text: str(b.text) })),
      })),
    })),
    collections: rows(data.collections, (c) => ({
      ...named(c),
      fields: rows(c.fields, (f) => ({
        id: str(f.id),
        label: str(f.label),
        type: str(f.type, 30),
      })),
    })),
    buttons: rows(data.buttons, (b) => ({ id: str(b.id), label: str(b.label) })),
  }
}

const supported = new Map(
  format.json_schema.schema.properties.ops.items.anyOf.map((rule) => [
    rule.properties.op.enum[0],
    rule,
  ]),
)
const invalidPlan = () =>
  failure(422, 'Try one specific edit. Select the text, image or section you want to change.')
function clean(value, rule) {
  if (rule.anyOf) {
    if (value == null) return undefined
    return clean(value, rule.anyOf[0])
  }
  if (rule.enum && !rule.enum.includes(value)) invalidPlan()
  if (rule.type === 'object') {
    if (!record(value) || Object.keys(value).some((k) => !Object.hasOwn(rule.properties, k)))
      invalidPlan()
    const output = {}
    for (const [k, spec] of Object.entries(rule.properties)) {
      const v = clean(value[k], spec)
      if (v !== undefined) output[k] = v
    }
    return output
  }
  if (rule.type === 'array') {
    if (!Array.isArray(value) || value.length > rule.maxItems) invalidPlan()
    return value.map((v) => clean(v, rule.items))
  }
  if (rule.type === 'integer' ? !Number.isSafeInteger(value) : typeof value !== rule.type)
    invalidPlan()
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || value < rule.minimum || value > rule.maximum)
  )
    invalidPlan()
  if (typeof value === 'string' && (value.length > 2500 || /[<>\u0000]/.test(value))) invalidPlan()
  return value
}

function proposal(choice, prompt) {
  if (choice?.finish_reason !== 'stop' || choice.message?.refusal) invalidPlan()
  let ops
  try {
    ops = JSON.parse(choice.message.content).ops
  } catch {
    invalidPlan()
  }
  if (!Array.isArray(ops) || ops.length < 1 || ops.length > 10) invalidPlan()
  return ops.map((op) => {
    const rule = supported.get(op?.op)
    if (!rule) invalidPlan()
    const result = clean(op, rule)
    if (result.url) {
      if (!/^\/(?![\\/])/.test(result.url)) {
        let destination
        try {
          destination = new URL(result.url)
        } catch {
          invalidPlan()
        }
        if (
          destination.protocol !== 'https:' ||
          destination.username ||
          destination.password ||
          !prompt.includes(result.url)
        )
          invalidPlan()
      }
    }
    return result
  })
}

async function authorize(req, env, denied) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown'
  limit('requests:' + ip, 60)
  const code = req.headers.get('X-Team-Code') || ''
  if (!codeFormat.test(code)) failure(401, denied)
  const expected = await secret(env.FOLDMARK_TEAM_CODE)
  if (!codeFormat.test(expected)) failure(503, 'Team access is unavailable.')
  if (!(await sameCode(code, expected))) failure(401, denied)
  return { expected, ip }
}

async function plan(req, env) {
  const { expected, ip } = await authorize(req, env, 'Enter the team code to use OpenAI.')
  limit('planning:' + ip, 30)
  const input = await json(req, 65536, 400)
  const prompt = str(input?.prompt, 4001)?.trim()
  if (!prompt || input.prompt.length > 4000 || !record(input.context))
    failure(400, 'Enter a request of up to 4,000 characters with the site outline.')
  const context = outline(input.context)
  if (!context.page || !context.pages.some((p) => p.id === context.page))
    failure(400, 'Select a page and try again.')
  const content = JSON.stringify({ prompt, context })
  if (encoder.encode(content).byteLength > 24576)
    failure(413, 'The outline is too large. Use local commands for this site.')
  limit('plans:' + ip, 10)
  limit('plans', 40)
  if (env.FOLDMARK_RATE_LIMIT && !(await env.FOLDMARK_RATE_LIMIT.limit({ key: ip })).success)
    failure(429, 'Wait a minute before trying another change.')
  const key = await secret(env.OPENAI_API_KEY)
  if (!key || key === expected) failure(503, 'The OpenAI connection needs attention.')
  if (!/^[a-zA-Z0-9_-]{16,512}$/.test(key))
    failure(503, 'The team API credential needs to be reconnected.')
  const control = new AbortController()
  const timer = setTimeout(() => control.abort(), 30000)
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: control.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model,
        store: false,
        reasoning_effort: 'none',
        max_completion_tokens: 1800,
        response_format: format,
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content },
        ],
      }),
    })
  } catch (e) {
    if (control.signal.aborted) failure(504, 'The model took too long. Try a shorter change.')
    failure(502, 'Unable to reach OpenAI. Try again shortly.')
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 401) failure(503, 'The project key could not be verified.')
    if (response.status === 403) failure(503, 'The project needs access to this model.')
    if (response.status === 400) failure(502, 'The model could not read the edit instructions.')
    if (response.status === 429)
      failure(429, 'OpenAI is at its usage limit. Try a local command or retry later.')
    if (response.status === 404)
      failure(503, 'The OpenAI connection needs attention. Try a local command.')
    failure(502, 'OpenAI could not prepare a plan. Try a local command or retry later.')
  }
  const result = await json(response, 131072, 502)
  return { ops: proposal(result?.choices?.[0], prompt) }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) {
      if (env.ASSETS?.fetch) return env.ASSETS.fetch(req)
      return new Response('Foldmark Builder', { headers: { 'Content-Type': 'text/plain' } })
    }
    const origin = req.headers.get('Origin')
    const reply = (data, status = 200) => Response.json(data, { status, headers: headers(origin) })
    const error = (status, message) => reply({ error: message }, status)
    const action = url.pathname.slice(5)
    const statusPath = action === 'status'
    if (!['status', 'plan', 'cloud', 'view', 'feedback', 'import'].includes(action))
      return error(404, 'Not found.')
    if ((origin && origin !== url.origin && origin !== studio) || (!origin && !statusPath))
      return error(403, 'Open this action in Foldmark.')
    if (req.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: headers(origin) })
    if (req.method !== (statusPath ? 'GET' : 'POST')) return error(405, 'Method not allowed.')
    const team = configured(env.FOLDMARK_TEAM_CODE, true)
    const ready = team && configured(env.OPENAI_API_KEY)
    const cloud = Boolean(env.FOLDMARK_DB && team)
    if (statusPath)
      return reply({ assistant: ready, provider: 'OpenAI', model, locked: true, cloud })
    if (req.headers.get('X-Foldmark') !== 'studio')
      return error(403, 'Open this action in Foldmark.')
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('Content-Type') || ''))
      return error(415, 'Use JSON for this action.')
    try {
      if (action === 'plan') {
        if (!ready) return error(503, 'Team Builder is not connected yet. Try a local command.')
        return reply(await plan(req, env))
      }
      const ip = req.headers.get('CF-Connecting-IP') || 'unknown'
      if (action === 'import') {
        limit('import:' + ip, 10)
        return reply(
          await importPage(
            await json(req, 8192, 400, 'Enter a page address.'),
            env.FOLDMARK_IMPORT_HOSTS,
          ),
        )
      }
      if (!env.FOLDMARK_DB) return error(503, 'Cloud storage is not connected yet.')
      if (action === 'cloud') await authorize(req, env, 'Enter the team code to manage this site.')
      else limit(action + ':' + ip, action === 'feedback' ? 30 : 120)
      const input =
        action === 'cloud'
          ? await json(
              req,
              6050000,
              400,
              'Use a valid project under 6 MB or download a local copy.',
            )
          : await json(req, 16384, 400, 'Check the link or shorten the comment.')
      return reply(await collaborate(env.FOLDMARK_DB, action, input))
    } catch (e) {
      if (e instanceof Problem || e instanceof CloudError) return error(e.status, e.message)
      if (action === 'import') return error(502, 'Could not read this page. Try a saved HTML file.')
      if (action !== 'plan')
        return error(
          502,
          'The cloud service is unavailable. Check the latest status before retrying.',
        )
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError')
        return error(504, 'Planning timed out. Try a shorter request.')
      return error(502, 'Planning is temporarily unavailable. Try a local command.')
    }
  },
}
