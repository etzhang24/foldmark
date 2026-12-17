// All identities and administrator privileges must come from the verified
// session, never from request JSON. A grant and a site have different IDs:
// multiple approved applicants can share one draft without sharing privileges.
const initialized = new WeakSet()
const pending = 'pending'
const approved = 'approved'
const suspended = 'suspended'
const maxBytes = 12_000_000

export async function setupOrg(db) {
  if (initialized.has(db)) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fmorg_requests (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, host TEXT NOT NULL,
      name TEXT NOT NULL, url TEXT NOT NULL, note TEXT NOT NULL,
      domain TEXT NOT NULL, status TEXT NOT NULL, createdAt TEXT NOT NULL,
      decidedAt TEXT, decidedBy TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS fmorg_members ON fmorg_requests(host,status,domain,email)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fmorg_inbox ON fmorg_requests(email,status)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmorg_sites (
      id TEXT PRIMARY KEY, host TEXT NOT NULL UNIQUE, url TEXT NOT NULL,
      name TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, updatedAt TEXT, file TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmorg_files (
      site TEXT NOT NULL, part INTEGER NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY(site,part)) WITHOUT ROWID`),
  ])
  initialized.add(db)
}

function fail(status, message) {
  throw Object.assign(new Error(message), {status})
}
const invalid = () => fail(400, 'Check the information and try again.')
const denied = () => fail(403, 'You do not have access to this workspace.')
const conflict = () => fail(409, 'This request changed or conflicts with existing access. Refresh before reviewing it again.')
const validID = id => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)
const domain = email => email.split('@')[1]
const publicHost = host => host.length <= 253 && /\.[a-z][a-z0-9-]+$/.test(host) &&
  !/\.(?:local|internal|localhost|localdomain|intranet|home|lan|corp|private|arpa|alt|invalid|test|example|onion)$/.test(host) &&
  host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
function identity(email) {
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+$/.test(email)) denied()
  email = email.toLowerCase()
  if (!publicHost(domain(email))) denied()
  return email
}
// Extra guardrails, not proof of a work domain. CSS must confirm exclusive
// control before approving any domain. Individual approval is always possible.
const shared = /^(?:[^.]+\.(?:edu|(?:edu|ac)\.[a-z]{2})|(?:gmail|googlemail|outlook|hotmail|live|yahoo|ymail|msn|icloud|me|mac|aol|gmx|mail|protonmail|proton|pm|fastmail|hey|zoho|yandex|qq|163|126|tuta|tutanota|comcast|verizon|att|sbcglobal|cox|earthlink|mailinator|duck|relay\.firefox|privaterelay\.appleid)\.[a-z.]+|(?:gov|edu|org|com|net|co)\.[a-z]{2})$/
function homepage(raw) {
  if (typeof raw !== 'string' || raw.length > 280) invalid()
  const name = raw.trim().replace(/^https?:\/\//i,'').replace(/\/$/,'').toLowerCase()
  const host = name.replace(/^www\./,'')
  if (!publicHost(name) || !publicHost(host)) fail(400,'Enter the public homepage address without a path or a query.')
  return {host,url:'https://' + name + '/'}
}

const membership = "r.host=s.host AND r.status='approved' AND (r.email=? OR r.domain=?)"
const member = 'EXISTS (SELECT 1 FROM fmorg_requests r WHERE ' + membership + ')'
const sites = `SELECT s.id,s.name,s.url,max(r.domain) AS domain,s.version,s.updatedAt
  FROM fmorg_sites s JOIN fmorg_requests r ON ${membership}`
const fields = 'id,name,url,domain,status,createdAt'

export async function authorizedOrg(db,email,id) {
  email = identity(email)
  if (!validID(id)) denied()
  await setupOrg(db)
  const site = await db.prepare(sites + ' WHERE s.id=? GROUP BY s.id').bind(email,domain(email),id).first()
  if (!site) denied()
  return site
}

async function apply(db,email,{name,url,note='',team}) {
  if (typeof name !== 'string' || name.trim().length < 2 || name.length > 120 ||
      /[\x00-\x1f\x7f]/.test(name) || typeof note !== 'string' || note.length > 800 ||
      typeof team !== 'boolean') invalid()
  const home = homepage(url)
  const group = team && !shared.test(domain(email)) ? domain(email) : ''
  const [insert] = await db.batch([db.prepare(`INSERT INTO fmorg_requests
    (id,email,host,name,url,note,domain,status,createdAt)
    SELECT ?,?,?,?,?,?,?,'pending',? WHERE NOT EXISTS
      (SELECT 1 FROM fmorg_requests WHERE host=? AND email=? AND status!='declined')
    AND (SELECT count(*) FROM fmorg_requests WHERE email=? AND status='pending') < 10`)
    .bind(crypto.randomUUID(), email, home.host, name.trim(), home.url, note.trim(), group,
      new Date().toISOString(),home.host,email,email)])
  if (!insert.meta.changes) fail(409,'Check your existing requests before applying again.')
  return {ok:true}
}

async function decide(db,email,{id,decision,team}) {
  if (!validID(id) || !['approve','decline','suspend','restore'].includes(decision)) invalid()
  const from = decision === 'restore' ? suspended : decision === 'suspend' ? approved : pending
  const to = decision === 'decline' ? 'declined' : decision === 'suspend' ? suspended : approved
  const row = await db.prepare('SELECT host,domain,status FROM fmorg_requests WHERE id=?').bind(id).first()
  if (row?.status !== from) conflict()
  const group = decision === 'approve' && team !== true ? '' : row.domain
  if (group && shared.test(group)) denied()
  // The compare-and-set and conflict check are in the same transaction.
  // A suspension must not free a site for a different organization's domain.
  const statements = [db.prepare(`UPDATE fmorg_requests SET status=?,domain=?,decidedBy=?,decidedAt=?
    WHERE id=? AND status=? AND (?!='approved' OR ?='' OR NOT EXISTS (
      SELECT 1 FROM fmorg_requests WHERE host=? AND id!=? AND domain!=''
      AND status IN ('approved','suspended')))`)
    .bind(to,group,email,new Date().toISOString(),id,from,to,group,row.host,id)]
  if (to === approved) statements.push(db.prepare(`INSERT INTO fmorg_sites (id,host,url,name)
    SELECT ?,host,url,name FROM fmorg_requests WHERE id=? AND status='approved'
    ON CONFLICT(host) DO NOTHING`).bind(crypto.randomUUID(),id))
  const [update] = await db.batch(statements)
  if (!update.meta.changes) conflict()
  return {ok:true}
}

function serialized(project,site) {
  if (project?.format !== 'foldmark-layout-1' || !Array.isArray(project.pages) ||
      !project.pages.length || project.pages.length > 24) invalid()
  const {host} = homepage(site.url)
  const seen = new Set()
  const pages = project.pages.map((page,i)=>{
    if (typeof page?.url !== 'string' || page.url.length > 3000 || !/^https:\/\/[^/]/i.test(page.url) ||
        /[\\#\s\x00-\x1f]/.test(page.url) || typeof page.html !== 'string' || !page.html.trim() ||
        page.html.length > 8_000_000 || (page.rendered !== undefined && typeof page.rendered !== 'boolean')) invalid()
    let url
    try { url = new URL(page.url) } catch { invalid() }
    if (url.hostname.replace(/^www\./,'') !== host || url.port || url.username || url.password) denied()
    for (const [k,v] of url.searchParams) {
      if (!/^(p|page|paged|page_id|post|post_id|id|cat|year|month|day|offset|start|lang|language|locale|category|tag|section|view|post_type|type|option)$/i.test(k) ||
          !/^[a-z0-9_-]{1,60}$/i.test(v)) invalid()
    }
    const key = url.pathname.replace(/\/index\.html?$/i,'').replace(/\/+$/,'') + url.search
    if ((!i && key) || seen.has(key)) invalid()
    seen.add(key)
    return {url:url.href,html:page.html,rendered:page.rendered === true}
  })
  const json = JSON.stringify({format:project.format,pages})
  if (json.length > maxBytes || new TextEncoder().encode(json).length > maxBytes)
    fail(413,'The shared draft exceeds 12 MB. Use smaller photos or fewer pages.')
  return json
}

async function save(db,email,{id,version,project}) {
  const site = await authorizedOrg(db,email,id)
  if (!Number.isSafeInteger(version) || version < 0) invalid()
  const json = serialized(project,site)
  const updatedAt = new Date().toISOString(), file = crypto.randomUUID()
  // Only this exact commit can activate the DELETE and INSERT statements.
  // If a grant was revoked, or another user saved first, nothing is touched.
  const current = 'EXISTS (SELECT 1 FROM fmorg_sites WHERE id=? AND file=?)'
  const statements = [
    db.prepare(`UPDATE fmorg_sites AS s SET version=version+1,file=?,updatedAt=?
      WHERE s.id=? AND s.version=? AND ${member}`).bind(file,updatedAt,id,version,email,domain(email)),
    db.prepare('DELETE FROM fmorg_files WHERE site=? AND '+current).bind(id,id,file),
  ]
  for (let pos=0; pos<json.length;) {
    let end = Math.min(pos+380000,json.length)
    if (end < json.length && /[\uD800-\uDBFF]/.test(json[end-1])) end--
    statements.push(db.prepare('INSERT INTO fmorg_files (site,part,body) SELECT ?,?,? WHERE '+current)
      .bind(id,statements.length-2,json.slice(pos,end),id,file))
    pos=end
  }
  const [update] = await db.batch(statements)
  if (!update.meta.changes) fail(409,'Your team saved a newer draft or access changed. Reopen the workspace before saving.')
  return {version:version+1,updatedAt}
}

async function load(db,email,id) {
  if (!validID(id)) denied()
  const [result] = await db.batch([db.prepare(`SELECT s.version,s.updatedAt,f.body FROM fmorg_sites s
    LEFT JOIN fmorg_files f ON f.site=s.id WHERE s.id=? AND ${member} ORDER BY f.part`)
    .bind(id,email,domain(email))])
  const first = result.results[0]
  if (!first) denied()
  const project = first.version ? JSON.parse(result.results.map(r=>r.body).join('')) : null
  return {version:first.version,updatedAt:first.updatedAt,project}
}

export async function orgAction(db,email,isAdmin,action,data={}) {
  email = identity(email)
  if (!data || typeof data !== 'object' || Array.isArray(data)) invalid()
  if ((action === 'applications' || action === 'decide') && isAdmin !== true) denied()
  await setupOrg(db)
  switch(action) {
    case 'me': {
      const [orgs,requests] = await db.batch([
        db.prepare(sites + ' GROUP BY s.id ORDER BY s.name').bind(email,domain(email)),
        db.prepare('SELECT '+fields+' FROM fmorg_requests WHERE email=? ORDER BY createdAt DESC').bind(email),
      ])
      return {email,admin:isAdmin === true,canShare:!shared.test(domain(email)),organizations:orgs.results,requests:requests.results}
    }
    case 'applications': {
      const [list] = await db.batch([db.prepare('SELECT '+fields+',email,note FROM fmorg_requests ORDER BY createdAt DESC')])
      return {applications:list.results}
    }
    case 'apply': return apply(db,email,data)
    case 'decide': return decide(db,email,data)
    case 'load': return load(db,email,data.id)
    case 'save': return save(db,email,data)
    default: invalid()
  }
}
