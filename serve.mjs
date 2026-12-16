// Foldmark's optional local bridge. The standalone editor does not need a server.
import { createServer } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readFile, rename, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { schema } from './studio/model.js'
import { instructions } from './studio/planner.js'

const maxProject = 56 * 1024 * 1024
const revision = (data) => createHash('sha256').update(data).digest('hex')
class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function project(data) {
  let value
  try {
    value = JSON.parse(data)
  } catch {
    throw new Problem(422, 'The project file is not valid JSON.')
  }
  const result = schema.safeParse(value)
  if (!result.success) throw new Problem(422, 'Choose a valid Foldmark project file.')
  return result.data
}

async function readProject(file) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stats = await handle.stat()
    if (!stats.isFile() || stats.size > maxProject)
      throw new Problem(422, 'Use a regular project file up to 56 MB.')
    const bytes = await handle.readFile()
    return { bytes, revision: revision(bytes) }
  } finally {
    await handle.close()
  }
}

async function stage(file, bytes) {
  const temp = file + '.' + randomUUID() + '.foldmark-tmp'
  const handle = await open(temp, 'wx', 0o600)
  try {
    await handle.writeFile(bytes)
    await handle.sync()
    return temp
  } catch (e) {
    await rm(temp, { force: true })
    throw e
  } finally {
    await handle.close()
  }
}

// Respect other editor instances and reject saves based on outdated file contents.
// Both renames stay in the project's directory to avoid cross-device writes.
async function saveProject(file, body) {
  const parsed = schema.safeParse(body?.site)
  if (!parsed.success) throw new Problem(422, 'The changes do not form a valid Foldmark project.')
  const bytes = Buffer.from(JSON.stringify(parsed.data) + '\n')
  if (bytes.length > maxProject) throw new Problem(413, 'The project exceeds 56 MB.')
  const lockfile = file + '.foldmark-lock'
  const lock = await open(lockfile, 'wx', 0o600).catch((error) => {
    if (error.code === 'EEXIST')
      throw new Problem(409, 'Another editor is saving. Try again in a moment.')
    throw error
  })
  let draft, backup
  try {
    const conflict = new Problem(
      409,
      'The file changed on disk. Save a copy of your draft, then reopen the file.',
    )
    const previous = await readProject(file)
    if (body.revision !== previous.revision) throw conflict
    project(previous.bytes)
    draft = await stage(file, bytes)
    backup = await stage(file, previous.bytes)
    if ((await readProject(file)).revision !== previous.revision) throw conflict
    await rename(backup, file + '.foldmark.bak')
    await rename(draft, file)
    return { revision: revision(bytes) }
  } finally {
    await lock.close()
    await Promise.all([draft, backup, lockfile].filter(Boolean).map((p) => rm(p, { force: true })))
  }
}

function providerConfig(env) {
  if (!env.FOLDMARK_MODEL || !env.FOLDMARK_KEY || !URL.canParse(env.FOLDMARK_ENDPOINT)) return
  const endpoint = new URL(env.FOLDMARK_ENDPOINT)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)
  if (endpoint.protocol !== 'https:' && !(local && endpoint.protocol === 'http:')) return
  if (endpoint.username || endpoint.password || endpoint.hash) return
  return { endpoint, model: env.FOLDMARK_MODEL, key: env.FOLDMARK_KEY }
}

async function jsonBody(stream, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw new Problem(413, 'This request is too large.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Problem(400, 'Expected a JSON request.')
  }
}

async function propose(provider, body, request) {
  const { prompt, context } = body || {}
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000 || !context)
    throw new Problem(400, 'Use a site outline and a request up to 4,000 characters.')
  // Keep the project file, local credentials and unrelated request fields off the wire.
  // The browser supplies the outline and validates every returned operation in execute().
  try {
    const response = await request(provider.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + provider.key },
      body: JSON.stringify({
        model: provider.model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: JSON.stringify({ prompt, context }) },
        ],
      }),
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error()
    }
    const reply = await jsonBody(response.body, 256 * 1024)
    const { ops } = JSON.parse(reply.choices[0].message.content)
    if (!Array.isArray(ops) || ops.length > 10) throw new Error()
    return { ops }
  } catch {
    // Never reflect upstream errors. They may include credentials or part of a request.
    throw new Problem(502, 'The provider could not return a plan. Retry or use the local editor.')
  }
}

export function handler(env = process.env, request = fetch) {
  const provider = providerConfig(env)
  const file = env.FOLDMARK_PROJECT && resolve(env.FOLDMARK_PROJECT)
  let busy = false
  return async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Referrer-Policy', 'same-origin')
    try {
      const { method, headers, url } = req
      const host = '127.0.0.1:' + req.socket.localPort
      const originMatches = headers.origin === 'http://' + host
      const mutation = method === 'POST' || method === 'PUT'
      if (headers.host !== host || ((mutation || headers.origin !== undefined) && !originMatches))
        throw new Problem(403, 'Open the editor at its local address and try again.')
      if ((url === '/' || url === '/index.html') && ['GET', 'HEAD'].includes(method)) {
        const html = await readFile(new URL('./dist/index.html', import.meta.url)).catch(() => {
          throw new Problem(503, 'Run npm run build before starting the editor.')
        })
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(method === 'HEAD' ? undefined : html)
      }
      if (!url.startsWith('/api/')) throw new Problem(404, 'Page not found.')
      if (headers['x-foldmark'] !== 'studio')
        throw new Problem(403, 'Open this action in Foldmark.')
      if (mutation && !/^application\/json(?:;|$)/i.test(headers['content-type'] || ''))
        throw new Problem(415, 'Use JSON for this action.')
      const read = (limit) => jsonBody(req.iterator({ destroyOnReturn: false }), limit)
      if (url === '/api/status' && method === 'GET')
        return send(200, {
          assistant: !!provider,
          provider: provider?.endpoint.hostname || '',
          project: !!file,
        })
      if (url === '/api/project' && file) {
        if (method === 'GET') {
          const current = await readProject(file)
          return send(200, { site: project(current.bytes), revision: current.revision })
        }
        if (method === 'PUT')
          return send(200, await saveProject(file, await read(maxProject + 1024)))
      }
      if (url === '/api/plan' && method === 'POST' && provider) {
        if (busy) throw new Problem(429, 'Wait for the current plan to finish.')
        busy = true
        try {
          return send(200, await propose(provider, await read(128 * 1024), request))
        } finally {
          busy = false
        }
      }
      throw new Problem(404, 'This action is unavailable on the local server.')
    } catch (error) {
      req.resume()
      if (error instanceof Problem) return send(error.status, { error: error.message })
      send(500, { error: 'Check the connected project file and its permissions.' })
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer(handler())
  server.listen(4317, '127.0.0.1', () => console.log('Foldmark is ready at http://127.0.0.1:4317/'))
}
