import { publicSnapshot } from '../studio/snapshot.js'

// Only the team can create content. Reviewer and live links are separate,
// random, revocable capabilities. Never include private workspace keys in URLs.
export class CloudError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
function reject(status, message) {
  throw new CloudError(status, message)
}
const uuid = (s) =>
  typeof s === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(s)
const text = (value, length) => typeof value === 'string' && value.length <= length
const encoder = new TextEncoder()
const invalid = () => reject(400, 'Check the project and try again.')
const missing = () => reject(404, 'This link is unavailable. Ask for a new one.')
const conflict = () =>
  reject(409, 'This project changed. Refresh its cloud status before trying again.')

async function digest(s) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(s))
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

const initialized = new WeakSet()
async function setup(db) {
  if (initialized.has(db)) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS foldmark_projects (
      project TEXT PRIMARY KEY,
      version INTEGER NOT NULL DEFAULT 0,
      draftId TEXT, savedAt TEXT,
      reviewId TEXT, reviewToken TEXT UNIQUE, revision TEXT, decision TEXT,
      comments TEXT NOT NULL DEFAULT '[]',
      liveId TEXT, liveToken TEXT UNIQUE, liveRevision TEXT,
      previousId TEXT, previousRevision TEXT
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS foldmark_files (
      project TEXT NOT NULL, file TEXT NOT NULL, part INTEGER NOT NULL, body TEXT NOT NULL,
      bytes INTEGER NOT NULL, PRIMARY KEY (project, file, part)
    ) WITHOUT ROWID`),
  ])
  initialized.add(db)
}

const columns =
  'version,savedAt,reviewToken,revision,decision,comments,liveToken,liveRevision,previousRevision'
function state(row) {
  if (row) return { ...row, comments: JSON.parse(row.comments) }
  return {
    version: 0,
    savedAt: null,
    reviewToken: null,
    revision: null,
    decision: null,
    comments: [],
    liveToken: null,
    liveRevision: null,
    previousRevision: null,
  }
}

// Store fixed-size text chunks. Do not split a UTF-16 surrogate pair at
// the boundary. Each row remains well below D1's two-megabyte limit.
function chunks(db, project, column, file, content) {
  const result = []
  for (let pos = 0; pos < content.length; ) {
    let end = Math.min(pos + 360000, content.length)
    if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1])) end--
    const part = content.slice(pos, end)
    // The unique ID on the project is set by the version-checked UPDATE in
    // this same transaction. A stale upload cannot create orphan file rows.
    result.push(
      db
        .prepare(
          `INSERT INTO foldmark_files (project,file,part,body,bytes)
      SELECT project, ?, ?, ?, ? FROM foldmark_projects
      WHERE project=? AND ${column}=?`,
        )
        .bind(file, result.length, part, encoder.encode(part).byteLength, project, file),
    )
    pos = end
  }
  return result
}

const projectStatus = (db, key) =>
  db.prepare('SELECT ' + columns + ' FROM foldmark_projects WHERE project=?').bind(key)
const cleanup = (db, project) =>
  db
    .prepare(
      `DELETE FROM foldmark_files WHERE project=? AND NOT EXISTS (
    SELECT 1 FROM foldmark_projects p WHERE p.project=foldmark_files.project
    AND foldmark_files.file IN (p.reviewId,p.draftId,p.liveId,p.previousId)
  )`,
    )
    .bind(project)

// The draft, pending review, current release and last release are the only
// retained payloads. The author can delete the whole project separately.
const clearReview = "reviewId=NULL, reviewToken=NULL, revision=NULL, decision=NULL, comments='[]'"
const clearLive =
  'liveId=NULL, liveToken=NULL, liveRevision=NULL, previousId=NULL, previousRevision=NULL'

const date = (value) =>
  text(value, 10) &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value

// Only previously approved content can expire. This metadata never travels in
// a public response and it lives with the immutable snapshot through rollback.
function schedule(site, expiry = {}) {
  if (!expiry || typeof expiry !== 'object' || Array.isArray(expiry)) invalid()
  const filter = (type, entities) => {
    const ids = new Set(entities.map((entity) => entity.id))
    const rules = expiry[type] ?? []
    if (!Array.isArray(rules)) invalid()
    const result = []
    for (const rule of rules) {
      const delayed = type === 'sections' && rule?.start != null
      if (delayed && (!date(rule.start) || (rule.end && rule.end < rule.start))) invalid()
      if (!text(rule?.id, 91) || (!(delayed && rule.end === '') && !date(rule.end))) invalid()
      if (!ids.has(rule.id)) continue
      const item = { id: rule.id, end: rule.end }
      if (delayed) item.start = rule.start
      if (type === 'actions') {
        if (rule.fallback != null && !text(rule.fallback, 200000)) invalid()
        item.fallback = rule.fallback || 'Registration has closed'
      }
      result.push(item)
    }
    return result
  }
  return {
    sections: filter(
      'sections',
      site.pages.flatMap((p) => p.sections),
    ),
    events: filter(
      'events',
      site.collections.flatMap((c) => c.items),
    ),
    actions: filter('actions', site.actions),
  }
}

function calendarDay(timeZone) {
  try {
    if (timeZone) {
      const calendar = new Intl.DateTimeFormat('en-US', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        timeZone,
      })
      const { year, month, day } = Object.fromEntries(
        calendar.formatToParts(new Date()).map(({ type, value }) => [type, value]),
      )
      return [year, month, day].join('-')
    }
  } catch {}
  return new Date().toISOString().slice(0, 10)
}

function liveSite({ site, expiry, timeZone }) {
  const today = calendarDay(timeZone)
  const ended = (rules) =>
    new Map(
      rules
        .filter((r) => (r.start && r.start > today) || (r.end && r.end < today))
        .map((r) => [r.id, r]),
    )
  const sections = ended(expiry.sections),
    events = ended(expiry.events),
    actions = ended(expiry.actions)
  if (!sections.size && !events.size && !actions.size) return site
  for (const p of site.pages) p.sections = p.sections.filter((s) => !sections.has(s.id))
  for (const c of site.collections) c.items = c.items.filter((i) => !events.has(i.id))
  for (const action of site.actions) {
    if (actions.has(action.id)) {
      action.status = 'closed'
      action.fallback = actions.get(action.id).fallback
    }
  }
  return publicSnapshot(site, today)
}

function serialize(data) {
  const sharing = data.op === 'share'
  let site = sharing ? data.snapshot : data.site
  if (
    !site ||
    site.version !== 1 ||
    !text(site.name, 200000) ||
    !Array.isArray(site.pages) ||
    !site.pages.length ||
    !Array.isArray(site.actions) ||
    !Array.isArray(site.collections)
  )
    invalid()
  if (sharing) {
    if (!text(data.revision, 16) || !/^[0-9a-f]{16}$/.test(data.revision)) invalid()
    const today = data.day ?? new Date().toISOString().slice(0, 10)
    if (!date(today)) invalid()
    try {
      // Re-apply the allowlist even if an old editor sent a whole project.
      site = publicSnapshot({ ...site, redirects: [] }, today)
    } catch {
      invalid()
    }
    site = {
      site,
      expiry: schedule(site, data.expiry),
      timeZone: text(data.timeZone, 100) ? data.timeZone : 'UTC',
    }
  }
  const result = JSON.stringify(site)
  if (encoder.encode(result).byteLength > 6000000)
    reject(413, 'This project is over 6 MB. Try smaller photos or download a local copy.')
  return result
}

async function manage(db, data) {
  const { op, projectKey, version } = data
  if (!uuid(projectKey)) invalid()
  const key = await digest(projectKey)
  const status = projectStatus(db, key)
  if (op === 'status') return state(await status.first())
  if (op === 'load') return read(db, 'draft', key)
  if (!Number.isSafeInteger(version) || version < 0) invalid()

  const uploading = op === 'save' || op === 'share'
  const batch = []
  let command,
    args = [],
    guard = '',
    guardArgs = [],
    files = []
  if (uploading) {
    const content = serialize(data)
    const file = crypto.randomUUID()
    const draft = op === 'save'
    files = chunks(db, key, draft ? 'draftId' : 'reviewId', file, content)
    if (version === 0) {
      batch.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO foldmark_projects(project)
        SELECT ? WHERE (SELECT COUNT(*) FROM foldmark_projects)<256`,
          )
          .bind(key),
      )
    }
    // Keep the CSS demo database bounded, including uploads racing each other.
    guard = ' AND (SELECT coalesce(sum(bytes),0) FROM foldmark_files)+? <= 350000000'
    guardArgs = [encoder.encode(content).byteLength]
    if (draft) {
      command = 'draftId=?, savedAt=?'
      args = [file, new Date().toISOString()]
    } else {
      command = "reviewId=?, reviewToken=?, revision=?, decision='pending', comments='[]'"
      args = [file, crypto.randomUUID(), data.revision]
    }
  } else if (op === 'publish') {
    if (!uuid(data.reviewToken) || !text(data.revision, 16)) invalid()
    command = `previousId=liveId, previousRevision=liveRevision, liveId=reviewId,
      liveToken=coalesce(liveToken,?), liveRevision=revision, ${clearReview}`
    args = [crypto.randomUUID()]
    guard = " AND reviewToken=? AND revision=? AND decision='approved'"
    guardArgs = [data.reviewToken, data.revision]
  } else if (op === 'rollback') {
    command =
      'liveId=previousId, liveRevision=previousRevision, previousId=liveId, previousRevision=liveRevision'
    guard = ' AND previousId IS NOT NULL AND liveId IS NOT NULL'
  } else if (op === 'unpublish') {
    command = clearLive
    guard = ' AND liveId IS NOT NULL'
  } else if (op === 'revoke') {
    command = clearReview
    guard = ' AND reviewId IS NOT NULL'
  } else if (op !== 'delete') invalid()

  const runIndex = batch.length
  batch.push(
    op === 'delete'
      ? db.prepare('DELETE FROM foldmark_projects WHERE project=? AND version=?').bind(key, version)
      : db
          .prepare(
            `UPDATE foldmark_projects SET version=version+1, ${command}
          WHERE project=? AND version=?${guard}`,
          )
          .bind(...args, key, version, ...guardArgs),
    ...files,
    cleanup(db, key),
    status,
  )
  const result = await db.batch(batch)
  const row = result.at(-1).results[0]
  if (!result[runIndex].meta.changes) {
    if (uploading && (row?.version ?? 0) === version)
      reject(413, 'The team workspace is full. Download a local copy instead.')
    if (op === 'publish' && row?.version === version)
      reject(409, 'Only the approved version can go live. Check the latest review.')
    conflict()
  }
  return state(row)
}

async function read(db, kind, token) {
  const draft = kind === 'draft'
  const key = draft ? 'project' : kind + 'Token'
  const fields = draft
    ? columns
    : kind === 'live'
      ? 'liveRevision AS revision'
      : 'revision,decision,comments'
  // Read metadata and immutable file parts in a single snapshot transaction.
  const [meta, parts] = await db.batch([
    db.prepare(`SELECT ${fields} FROM foldmark_projects WHERE ${key}=?`).bind(token),
    db
      .prepare(
        `SELECT f.body FROM foldmark_projects p JOIN foldmark_files f
      ON f.project=p.project AND f.file=p.${kind}Id WHERE p.${key}=? ORDER BY f.part`,
      )
      .bind(token),
  ])
  const row = meta.results[0]
  if (!row || !parts.results.length) {
    if (draft) reject(404, 'Save a cloud draft before trying to open it.')
    missing()
  }
  const content = JSON.parse(parts.results.map((part) => part.body).join(''))
  const site = draft ? content : kind === 'live' ? liveSite(content) : content.site
  const schedule = kind === 'review' ? content.expiry.sections.filter((r) => r.start) : []
  return {
    ...(kind === 'live' ? row : state(row)),
    site,
    ...(schedule.length ? { schedule, timeZone: content.timeZone } : {}),
  }
}

async function feedback(db, data) {
  const { reviewToken, decision, text: note = '', page = '' } = data
  if (
    !uuid(reviewToken) ||
    !['approved', 'changes', 'comment'].includes(decision) ||
    !text(note, 1200) ||
    !text(page, 512) ||
    /\u0000/.test(note + page) ||
    (decision !== 'approved' && !note.trim())
  )
    reject(400, 'Enter a comment of up to 1,200 characters.')
  const append = note.trim()
    ? JSON.stringify({ text: note.trim(), page, at: new Date().toISOString() })
    : null
  // A final decision closes the revision. Only a fresh link can collect
  // another decision, even when two reviewers respond simultaneously.
  const [write, info] = await db.batch([
    db
      .prepare(
        `UPDATE foldmark_projects SET decision=?,
      comments=CASE WHEN ? IS NULL THEN comments ELSE json_insert(comments,'$[#]',json(?)) END
      WHERE reviewToken=? AND decision='pending' AND (json_array_length(comments)<50 OR ? IS NULL)`,
      )
      .bind(decision === 'comment' ? 'pending' : decision, append, append, reviewToken, append),
    db
      .prepare('SELECT decision, comments FROM foldmark_projects WHERE reviewToken=?')
      .bind(reviewToken),
  ])
  const row = info.results[0]
  if (!row) missing()
  if (!write.meta.changes)
    reject(
      409,
      row.decision === 'pending'
        ? 'This review has reached its comment limit.'
        : 'This review has already been decided.',
    )
  return state(row)
}

export async function collaborate(db, action, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) invalid()
  await setup(db)
  if (action === 'cloud') return manage(db, data)
  if (action === 'feedback') return feedback(db, data)
  if (action !== 'view') invalid()
  if (uuid(data.reviewToken) && !data.liveToken) return read(db, 'review', data.reviewToken)
  if (uuid(data.liveToken) && !data.reviewToken) return read(db, 'live', data.liveToken)
  missing()
}

// A photo request is tied to one approved page origin. A missing or unsupported
// photo stays empty so the editor can still recover the rest of the page.
async function importPhotos(page, urls) {
  if (!Array.isArray(urls) || urls.length > 10)
    reject(400, 'Choose up to ten photo addresses at a time.')
  const photos = urls.map(() => '')
  const signal = AbortSignal.timeout(8000)
  const maxPhoto = 1750000
  let remaining = 4000000
  let next = 0

  async function read(raw) {
    if (!text(raw, 4096) || !plainAddress(raw)) return ''
    const image = new URL(raw)
    if (image.origin !== page.origin || image.username || image.password) return ''
    const ext = image.pathname.match(/\.(jpe?g|png|webp)$/i)?.[1].toLowerCase()
    if (!ext) return ''
    const type = 'image/' + (ext === 'jpg' ? 'jpeg' : ext)
    const response = await fetch(image.href, {
      headers: { Accept: type },
      redirect: 'manual',
      signal,
    })
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    if (
      response.status !== 200 ||
      !response.body ||
      mime !== type ||
      Number(response.headers.get('content-length')) > Math.min(maxPhoto, remaining)
    ) {
      await response.body?.cancel()
      return ''
    }
    const reader = response.body.getReader()
    let size = 0
    const chunks = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      remaining -= value.byteLength
      if (size > maxPhoto || remaining < 0) {
        await reader.cancel()
        return ''
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    const signature = String.fromCharCode(...bytes.subarray(0, 16))
    const valid =
      type === 'image/png'
        ? signature.startsWith('\x89PNG\r\n\x1a\n')
        : type === 'image/jpeg'
          ? signature.startsWith('\xff\xd8\xff')
          : /^RIFF[\s\S]{4}WEBPVP8[ XL]/.test(signature)
    if (!valid) return ''
    let binary = ''
    for (let i = 0; i < size; i += 16384)
      binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
    return 'data:' + type + ';base64,' + btoa(binary)
  }

  async function run() {
    while (next < urls.length && remaining > 0 && !signal.aborted) {
      const i = next++
      try {
        photos[i] = await read(urls[i])
      } catch {
        // Leave only this position empty for malformed URLs and network errors.
      }
    }
  }
  await Promise.all([run(), run(), run()])
  return { photos }
}

// URL normalizes an explicit :443 and empty query/fragment delimiters away.
function plainAddress(raw) {
  return /^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(raw) && !/[?#\\\s\x00-\x1f]/.test(raw)
}

// Narrow CORS fallback for domains CSS has explicitly connected. Construct a
// fresh request, never forward client headers, and recheck every redirect.
export async function importPage(data, hosts = '') {
  const allowed = new Set([
    'columbiasoftwaresolutions.com',
    'www.columbiasoftwaresolutions.com',
    ...String(hosts)
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean),
  ])
  const invalidAddress = () =>
    reject(400, 'Use a public HTTPS page on a connected domain, or import a saved HTML file.')
  const unreadable = () =>
    reject(422, 'Could not read this page. Try the final address or import a saved HTML file.')
  const large = () => reject(413, 'This page is over 4 MB. Try a smaller HTML file.')
  let next = data?.url,
    url
  if (!text(next, 4096)) invalidAddress()
  const signal = AbortSignal.timeout(12000)
  for (let redirect = 0; redirect <= 3; redirect++) {
    try {
      url = new URL(next, url)
    } catch {
      invalidAddress()
    }
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !allowed.has(url.hostname) ||
      !url.hostname.includes('.') ||
      /(^[\d.]+$|\.(?:local|internal|localhost|arpa)\.?$)/i.test(url.hostname)
    )
      invalidAddress()
    if (Object.hasOwn(data, 'photos')) {
      if (!plainAddress(next)) invalidAddress()
      return importPhotos(url, data.photos)
    }
    url.hash = ''
    const response = await fetch(url.href, {
      redirect: 'manual',
      signal,
      headers: { Accept: 'text/html, application/xhtml+xml' },
    })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      next = response.headers.get('location')
      if (!next) unreadable()
      continue
    }
    if (
      !response.ok ||
      !response.body ||
      !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type') || '')
    ) {
      await response.body?.cancel()
      unreadable()
    }
    if (Number(response.headers.get('content-length')) > 4000000) {
      await response.body.cancel()
      large()
    }
    const reader = response.body.getReader(),
      decoder = new TextDecoder()
    let html = '',
      size = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 4000000) {
        await reader.cancel()
        large()
      }
      html += decoder.decode(value, { stream: true })
    }
    return { html: html + decoder.decode(), url: url.href }
  }
  unreadable()
}
