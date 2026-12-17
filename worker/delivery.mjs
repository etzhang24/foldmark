// A nonprofit's build gets a single static archive. Neither its build key
// nor possession of the public installation proof grants workspace access.
import { authorizedOrg } from './orgdata.mjs'
import { digest, randomToken } from './signin.mjs'
import { stageAction } from './stage.mjs'

const ready = new WeakSet()
export const automatic='foldmark-worker-v1'
const uuid = v => typeof v==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)
const hex = v => typeof v==='string' && /^[0-9a-f]{64}$/.test(v)
const fail = (status,message) => { throw Object.assign(new Error(message),{status}) }
const invalid = () => fail(400,'Check the publishing settings and try again.')
const denied = () => fail(403,'You do not have permission to use this connection.')
const conflict = () => fail(409,'The connection, preview, or release changed. Refresh before continuing.')

async function setup(db) {
  if (ready.has(db)) return
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS fmdelivery_connections (
      site TEXT PRIMARY KEY, owner TEXT NOT NULL, keyHash TEXT NOT NULL UNIQUE, proof TEXT NOT NULL,
      host TEXT, hook TEXT, publishers TEXT NOT NULL DEFAULT '[]', active TEXT, prior TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmlaunch_pairs (
      site TEXT PRIMARY KEY REFERENCES fmdelivery_connections(site) ON DELETE CASCADE,
      proof TEXT NOT NULL, candidate TEXT, expires INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmdelivery_releases (
      site TEXT NOT NULL REFERENCES fmdelivery_connections(site) ON DELETE CASCADE,
      release TEXT PRIMARY KEY, version INTEGER NOT NULL, createdAt TEXT NOT NULL)`),
    db.prepare('CREATE INDEX IF NOT EXISTS fmdelivery_history ON fmdelivery_releases(site)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS fmdelivery_files (
      release TEXT NOT NULL REFERENCES fmdelivery_releases(release) ON DELETE CASCADE,
      part INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(release,part)) WITHOUT ROWID`)
  ])
  ready.add(db)
}

const applicant = `EXISTS (SELECT 1 FROM fmorg_requests r WHERE r.host=s.host
  AND r.status='approved' AND r.email=?)`
const member = `EXISTS (SELECT 1 FROM fmorg_requests r WHERE r.host=s.host
  AND r.status='approved' AND (r.email=? OR r.domain=?))`
const publisher = `c.host IS NOT NULL AND c.hook IS NOT NULL
  AND EXISTS (SELECT 1 FROM json_each(c.publishers) p WHERE p.value=?)`

// Include the secret deploy hook only in the internal dispatch returned
// immediately after a successful publish, rollback or retry.
function statusQuery(db,{id,email,domain},dispatch=false) {
  return db.prepare(`SELECT ${applicant} AS applicant,c.owner,c.proof,c.host,c.publishers,
      ${dispatch ? 'c.hook,' : ''} a.release,a.version,a.createdAt,
      p.release AS prior,p.version AS previousVersion,p.createdAt AS previousDate
    FROM fmorg_sites s LEFT JOIN fmdelivery_connections c ON c.site=s.id
    LEFT JOIN fmdelivery_releases a ON a.site=s.id AND a.release=c.active
    LEFT JOIN fmdelivery_releases p ON p.site=s.id AND p.release=c.prior
    WHERE s.id=? AND ${member}`).bind(email,id,email,domain)
}

function status(row,email) {
  if (!row) denied()
  const {owner,host,release,version,createdAt,prior,previousVersion,previousDate}=row
  const canManage=!!row.applicant && (!owner || owner===email)
  const publishers=JSON.parse(row.publishers || '[]')
  return {
    canManage,canPublish:!!host && publishers.includes(email),connected:!!host,setup:!!owner,host,
    publishers:canManage ? publishers : [],
    release:release ? {id:release,version,createdAt} : null,
    prior:prior ? {id:prior,version:previousVersion,createdAt:previousDate} : null,
    proof:canManage ? row.proof : null,
  }
}

async function commit(db,who,statements,dispatch=false) {
  const results=await db.batch([...statements,statusQuery(db,who,dispatch)])
  if (!results[0].meta.changes) conflict()
  const row=results.at(-1).results[0]
  const result=status(row,who.email)
  return dispatch ? {status:result,hook:row.hook} : result
}

async function manage(db,who,before,action,data) {
  if (!before.canManage) denied()
  const {id,email}=who
  if (action==='deliverySetup') {
    if (before.connected) conflict()
    const key=randomToken(), proof=await digest('foldmark-check:'+id+':'+key)
    // A repeat setup rotates a lost key only while unconnected. The previous
    // proof guards against two concurrent tabs invalidating one another.
    const start=data.automatic===true
    const result=await commit(db,who,[db.prepare(`INSERT INTO fmdelivery_connections
      (site,owner,keyHash,proof) SELECT s.id,?,?,? FROM fmorg_sites s
      WHERE s.id=? AND ${applicant}
        AND (SELECT proof FROM fmdelivery_connections WHERE site=s.id) IS ?
      ON CONFLICT(site) DO UPDATE SET keyHash=excluded.keyHash,proof=excluded.proof
      WHERE owner=excluded.owner AND host IS NULL`)
      .bind(email,await digest(key),proof,id,email,before.proof),
      db.prepare('DELETE FROM fmlaunch_pairs WHERE site=? AND EXISTS (SELECT 1 FROM fmdelivery_connections WHERE site=? AND proof=?)')
        .bind(id,id,proof),
      ...(start?[db.prepare(`INSERT INTO fmlaunch_pairs(site,proof,expires)
        SELECT site,proof,? FROM fmdelivery_connections WHERE site=? AND proof=?`)
        .bind(Date.now()+3600000,id,proof)]:[])
    ])
    return {...result,key}
  }
  if (!hex(data.proof) || before.proof!==data.proof) conflict()
  const guard=`site=? AND owner=? AND proof=? AND
    EXISTS (SELECT 1 FROM fmorg_sites s WHERE s.id=? AND ${applicant})`
  const args=[id,email,data.proof,id,email]
  if (action==='deliveryDisconnect') {
    // Retire this credential and its archives. No request goes to the host.
    return commit(db,who,[db.prepare('DELETE FROM fmdelivery_connections WHERE '+guard).bind(...args)])
  }
  // The Worker has verified the Pages proof and validated the hook URL and
  // email list before dispatch. Never accept an owner from the request.
  const {host,hook,publishers}=data
  if(before.connected && before.host!==host)conflict()
  if (typeof host!=='string' || !host || typeof hook!=='string' || !hook ||
      !Array.isArray(publishers) || publishers.some(v=>typeof v!=='string')) invalid()
  const list=[...new Set([email,...publishers.map(v=>v.trim().toLowerCase())])]
  if (list.length>21) fail(400,'Choose up to 20 additional publishers.')
  return commit(db,who,[db.prepare(`UPDATE fmdelivery_connections SET host=?,hook=?,publishers=?
    WHERE ${guard} AND (host IS NULL OR host=?) AND
      (CASE WHEN ?=? THEN EXISTS(SELECT 1 FROM fmlaunch_pairs WHERE site=? AND proof=? AND (expires>? OR ? IS NOT NULL))
            ELSE NOT EXISTS(SELECT 1 FROM fmlaunch_pairs WHERE site=? AND proof=?) END)`)
    .bind(host,hook,JSON.stringify(list),...args,host,hook,automatic,id,data.proof,Date.now(),before.host,id,data.proof)])
}

async function source(db,{id,email,domain},expected) {
  const [result]=await db.batch([db.prepare(`SELECT v.snapshot,v.version,f.body FROM fmorg_sites s
    JOIN fmdelivery_connections c ON c.site=s.id
    JOIN fmstage_state st ON st.site=s.id
    JOIN fmstage_versions v ON v.site=s.id AND v.snapshot=st.snapshot
    JOIN fmstage_files f ON f.snapshot=v.snapshot
    WHERE s.id=? AND ${member} AND ${publisher} AND st.snapshot=? ORDER BY f.part`)
    .bind(id,email,domain,email,expected)])
  if (!result.results.length) conflict()
  const {snapshot,version}=result.results[0]
  return {snapshot,version,project:JSON.parse(result.results.map(r=>r.body).join(''))}
}

async function publish(db,{id,email,domain},connection,{expected,previous,archive}) {
  if (previous!==null && !uuid(previous)) invalid()
  if (typeof archive!=='string' || !archive) invalid()
  if (archive.length>12000000) fail(413,'The website archive is too large. Use smaller pictures or fewer pages.')
  if (/[^a-zA-Z0-9+/=]/.test(archive)) invalid()
  const release=crypto.randomUUID()
  // The new server-generated UUID is the transaction guard. If membership,
  // the selected stage, the connection, or the release changed, subsequent
  // writes cannot create chunks, move a pointer or prune an older version.
  const statements=[db.prepare(`INSERT INTO fmdelivery_releases (site,release,version,createdAt)
    SELECT s.id,?,v.version,? FROM fmorg_sites s
    JOIN fmdelivery_connections c ON c.site=s.id
    JOIN fmstage_state st ON st.site=s.id
    JOIN fmstage_versions v ON v.site=s.id AND v.snapshot=st.snapshot
    WHERE s.id=? AND ${member} AND ${publisher} AND c.proof=? AND c.host=?
      AND c.active IS ? AND st.snapshot=?`)
    .bind(release,new Date().toISOString(),id,email,domain,email,connection.proof,connection.host,previous,expected)]
  for (let offset=0;offset<archive.length;offset+=380000) {
    statements.push(db.prepare(`INSERT INTO fmdelivery_files (release,part,body)
      SELECT release,?,? FROM fmdelivery_releases WHERE site=? AND release=?`)
      .bind(offset/380000,archive.slice(offset,offset+380000),id,release))
  }
  statements.push(
    db.prepare(`UPDATE fmdelivery_connections SET prior=active,active=? WHERE site=?
      AND EXISTS (SELECT 1 FROM fmdelivery_releases WHERE site=? AND release=?)`)
      .bind(release,id,id,release),
    db.prepare(`DELETE FROM fmdelivery_releases WHERE site=? AND release<>? AND release IS NOT ?
      AND EXISTS (SELECT 1 FROM fmdelivery_connections WHERE site=? AND active=?)`)
      .bind(id,release,previous,id,release)
  )
  return commit(db,{id,email,domain},statements,true)
}

export async function deliveryAction(db,email,action,data={}) {
  if (!uuid(data?.id)) invalid()
  const {id,expected,previous}=data
  await authorizedOrg(db,email,id)
  await setup(db)
  email=email.toLowerCase()
  const who={id,email,domain:email.split('@')[1]}
  const row=await statusQuery(db,who).first()
  const before=status(row,email)
  if (['deliveryPublish','deliveryRollback','deliveryRetry'].includes(action)) {
    if (!before.canPublish) denied()
    if (data.host!==row.host || data.proof!==row.proof) conflict()
  }
  switch(action) {
    case 'deliveryStatus': return before
    case 'deliverySetup':
    case 'deliveryConnect':
    case 'deliveryDisconnect':
      return manage(db,who,before,action,data)
    case 'deliverySource':
    case 'deliveryPublish': {
      if (!before.canPublish) denied()
      if (!uuid(expected)) invalid()
      // Staging owns initialization. The subsequent SQL checks the pointer
      // again rather than trusting this preliminary status.
      const staged=await stageAction(db,email,'stageStatus',{id})
      if (staged.current!==expected) conflict()
      return action==='deliverySource' ? source(db,who,expected) : publish(db,who,row,data)
    }
    case 'deliveryRollback':
    case 'deliveryRetry': {
      if (!uuid(previous) || before.release?.id!==previous) conflict()
      const guard=`c.site=? AND c.proof=? AND c.host=? AND c.active=? AND ${publisher}
        AND EXISTS (SELECT 1 FROM fmorg_sites s WHERE s.id=c.site AND ${member})`
      const args=[id,row.proof,row.host,previous,email,email,who.domain]
      if (action==='deliveryRetry') {
        const latest=await statusQuery(db,who,true).first()
        const result=status(latest,email)
        if (!result.canPublish || latest.proof!==row.proof || result.host!==row.host ||
            result.release?.id!==previous) conflict()
        return {status:result,hook:latest.hook}
      }
      return commit(db,who,[db.prepare(`UPDATE fmdelivery_connections AS c
        SET active=prior,prior=active WHERE c.prior IS NOT NULL AND ${guard}`).bind(...args)],true)
    }
    default: invalid()
  }
}

// Internal verification only. Never dispatch this as a client action.
export async function deliveryProof(db,id) {
  if (!uuid(id)) return null
  await setup(db)
  const row=await db.prepare('SELECT proof FROM fmdelivery_connections WHERE site=?').bind(id).first()
  return row?.proof ?? null
}

export async function readDelivery(db,id,key) {
  if (!uuid(id) || !hex(key)) denied()
  await setup(db)
  // A single consistent read, including the setup proof before the first
  // release. This path never queries previews, team drafts or deploy hooks.
  const [result]=await db.batch([db.prepare(`SELECT c.proof,r.release,r.version,r.createdAt,f.body
    FROM fmdelivery_connections c
    LEFT JOIN fmdelivery_releases r ON r.site=c.site AND r.release=c.active
    LEFT JOIN fmdelivery_files f ON f.release=r.release
    WHERE c.site=? AND c.keyHash=? AND NOT EXISTS(SELECT 1 FROM fmlaunch_pairs x WHERE x.site=c.site) ORDER BY f.part`).bind(id,await digest(key))])
  const rows=result.results
  if (!rows.length) denied()
  const {proof,release,version,createdAt}=rows[0]
  if (release && !rows[0].body) conflict()
  return {id,proof,release:release ? {id:release,version,createdAt} : null,
    archive:release ? rows.map(r=>r.body).join('') : null}
}
