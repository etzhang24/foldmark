// Only a saved, approved team draft can become a preview. Snapshot data stays
// separate from the mutable draft and the public website.
import { authorizedOrg, setupOrg } from './orgdata.mjs'
import { digest, randomToken, sessionTables } from './signin.mjs'

const ready = new WeakSet()
const hour = 3600000
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const key = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
function fail(status, message) { throw Object.assign(new Error(message), {status}) }
const invalid = () => fail(400,'Check the preview settings and try again.')
const denied = () => fail(403,'This preview is unavailable or your access has ended.')
const conflict = () => fail(409,'The draft or preview changed. Refresh before trying again.')

async function setup(db) {
  if (ready.has(db)) return
  await setupOrg(db)
  await sessionTables(db)
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fmstage_versions (
      seq INTEGER PRIMARY KEY, site TEXT NOT NULL, snapshot TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL, createdAt TEXT NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS fmstage_history ON fmstage_versions(site,seq)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmstage_files (
      snapshot TEXT NOT NULL REFERENCES fmstage_versions(snapshot) ON DELETE CASCADE,
      part INTEGER NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY(snapshot,part)) WITHOUT ROWID`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmstage_state (
      site TEXT PRIMARY KEY, snapshot TEXT, guestHash TEXT, issuer TEXT, expires INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmstage_passes (
      hash TEXT PRIMARY KEY, site TEXT NOT NULL, sessionHash TEXT NOT NULL, expires INTEGER NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS fmstage_expiry ON fmstage_passes(expires)'),
  ])
  ready.add(db)
}

// Recheck the same email/domain grant as authorizedOrg *inside* each read
// or mutation. The initial authorization alone could race a CSS suspension.
const member = `EXISTS (SELECT 1 FROM fmorg_requests r WHERE r.host=s.host
  AND r.status='approved' AND (r.email=? OR r.domain=?))`
const activeIssuer = column => `EXISTS (SELECT 1 FROM fmorg_requests r WHERE r.host=s.host
  AND r.status='approved' AND (r.email=${column} OR r.domain=substr(${column},instr(${column},'@')+1)))`
const clearGuest = 'guestHash=NULL,issuer=NULL,expires=NULL'

function statusQuery(db, args) {
  return db.prepare(`SELECT st.snapshot AS active,v.snapshot AS id,v.version,v.createdAt,
    CASE WHEN st.expires>? AND ${activeIssuer('st.issuer')} THEN st.expires END AS expires
    FROM fmorg_sites s LEFT JOIN fmstage_state st ON st.site=s.id
    LEFT JOIN fmstage_versions v ON v.site=s.id
    WHERE s.id=? AND ${member} ORDER BY v.seq DESC LIMIT 5`).bind(Date.now(),...args)
}

function status(rows) {
  if (!rows.length) denied()
  const {active:current,expires} = rows[0]
  const versions = rows.filter(r=>r.id).map(({id,version,createdAt})=>({id,version,createdAt}))
  const selected = versions.find(v=>v.id===current)
  return {current,versions,guest:expires && selected ? {expires,version:selected.version} : null}
}

function publish(db, args, {version,expected}) {
  if (!Number.isSafeInteger(version) || version < 1) invalid()
  const [id] = args
  const snapshot = crypto.randomUUID()
  // D1 batches are transactional. Every follow-on statement is conditional
  // on the fresh server-generated snapshot ID, so a failed CAS writes nothing.
  return [
    db.prepare(`INSERT INTO fmstage_versions (site,snapshot,version,createdAt)
      SELECT s.id,?,s.version,? FROM fmorg_sites s LEFT JOIN fmstage_state st ON st.site=s.id
      WHERE s.id=? AND ${member} AND s.version=? AND st.snapshot IS ?
      AND EXISTS (SELECT 1 FROM fmorg_files f WHERE f.site=s.id AND f.part=0)`)
      .bind(snapshot,new Date().toISOString(),...args,version,expected),
    db.prepare(`INSERT INTO fmstage_files (snapshot,part,body)
      SELECT v.snapshot,f.part,f.body FROM fmstage_versions v JOIN fmorg_files f ON f.site=v.site
      WHERE v.site=? AND v.snapshot=?`).bind(id,snapshot),
    db.prepare(`INSERT INTO fmstage_state (site,snapshot)
      SELECT site,snapshot FROM fmstage_versions WHERE site=? AND snapshot=?
      ON CONFLICT(site) DO UPDATE SET snapshot=excluded.snapshot,${clearGuest}`).bind(id,snapshot),
    // Cascading deletion removes the old chunks too. Sequence numbers also
    // give deterministic ordering for two publishes in the same millisecond.
    db.prepare(`DELETE FROM fmstage_versions WHERE site=?
      AND EXISTS (SELECT 1 FROM fmstage_state WHERE site=? AND snapshot=?)
      AND seq NOT IN (SELECT seq FROM fmstage_versions WHERE site=? ORDER BY seq DESC LIMIT 5)`)
      .bind(id,id,snapshot,id)
  ]
}

async function issuePass(db,args,sessionHash) {
  if (!key(sessionHash)) denied()
  const token = randomToken(), hash = await digest(token), now = Date.now()
  const [issued] = await db.batch([
    db.prepare(`INSERT INTO fmstage_passes (hash,site,sessionHash,expires)
      SELECT ?,s.id,a.hash,min(a.expires,?) FROM fmorg_sites s
      JOIN fmstage_state st ON st.site=s.id AND st.snapshot IS NOT NULL
      JOIN fmorg_sessions a ON a.hash=? AND a.email=? AND a.expires>?
      WHERE s.id=? AND ${member}`).bind(hash,now+4*hour,sessionHash,args[1],now,...args),
    db.prepare('DELETE FROM fmstage_passes WHERE expires<=?').bind(now)
  ])
  if (!issued.meta.changes) fail(404,'No private preview is available. Sign in again or ask your team to publish a preview.')
  return {token}
}

export async function stageAction(db,email,action,data={},sessionHash) {
  if (!uuid(data?.id)) invalid()
  const {id,expected,target} = data
  await authorizedOrg(db,email,id)
  await setup(db)
  email = email.toLowerCase()
  const args = [id,email,email.split('@')[1]]
  if (action==='stagePass') return issuePass(db,args,sessionHash)
  if (action!=='stageStatus' && !uuid(expected) &&
      !(expected===null && ['stagePublish','stageRollback'].includes(action))) invalid()
  const update = (set,...values) => db.prepare(`UPDATE fmstage_state SET ${set}
    WHERE snapshot IS ? AND site IN (SELECT s.id FROM fmorg_sites s WHERE s.id=? AND ${member})`)
    .bind(...values,expected,...args)
  let statements = [], token
  switch(action) {
    case 'stageStatus': break
    case 'stagePublish': statements = publish(db,args,data); break
    case 'stageRollback':
      if (!uuid(target) || target===expected) invalid()
      statements.push(db.prepare(`UPDATE fmstage_state SET snapshot=?,${clearGuest}
        WHERE snapshot IS ? AND site IN (SELECT s.id FROM fmorg_sites s WHERE s.id=? AND ${member})
        AND EXISTS (SELECT 1 FROM fmstage_versions WHERE site=? AND snapshot=?)`)
        .bind(target,expected,...args,id,target))
      break
    case 'stageOff':
      statements.push(update('snapshot=NULL,'+clearGuest))
      break
    case 'stageGuest':
      token = randomToken()
      statements.push(update('guestHash=?,issuer=?,expires=?',await digest(token),email,Date.now()+7*24*hour))
      break
    case 'stageRevoke':
      statements.push(update(clearGuest))
      break
    default: invalid()
  }
  const results = await db.batch([...statements,statusQuery(db,args)])
  if (statements.length && !results[0].meta.changes) conflict()
  const result = status(results.at(-1).results)
  return token ? {...result,token} : result
}

// The token authorizes only one site. Guests use the single active link
// cleared on every change of snapshot. Team passes follow the private URL
// and cease to work immediately on logout, expiry or loss of membership.
export async function readStage(db,{id,token,guest,known}={}) {
  if (!uuid(id) || !key(token) || typeof guest!=='boolean') denied()
  if (known!=null && known!=='' && !uuid(known)) invalid()
  await setup(db)
  const hash = await digest(token), now = Date.now()
  const proof = guest ? `st.guestHash=? AND st.expires>? AND ${activeIssuer('st.issuer')}` :
    `EXISTS (SELECT 1 FROM fmstage_passes p JOIN fmorg_sessions a ON a.hash=p.sessionHash
      WHERE p.site=s.id AND p.hash=? AND p.expires>? AND a.expires>? AND ${activeIssuer('a.email')})`
  const [result] = await db.batch([db.prepare(`SELECT s.id,s.name,v.version,v.createdAt,v.snapshot,f.body
    FROM fmorg_sites s JOIN fmstage_state st ON st.site=s.id
    JOIN fmstage_versions v ON v.site=s.id AND v.snapshot=st.snapshot
    LEFT JOIN fmstage_files f ON f.snapshot=v.snapshot AND v.snapshot IS NOT ?
    WHERE s.id=? AND ${proof} ORDER BY f.part`)
    .bind(known || null,id,hash,now,...(guest?[]:[now]))])
  const rows = result.results
  if (!rows.length) denied()
  const {name,version,createdAt,snapshot} = rows[0]
  const data = {id,name,version,createdAt,snapshot}
  if (known!==snapshot) data.project = JSON.parse(rows.map(r=>r.body).join(''))
  return data
}
