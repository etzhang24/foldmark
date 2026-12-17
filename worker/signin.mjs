// This Worker ONLY receives traffic authenticated by Cloudflare Access.
// Do not accept browser-supplied email headers or return Access credentials.
const origin = 'https://foldmark.columbia-software-solutions.workers.dev'
const signInHost = 'foldmark-login.columbia-software-solutions.workers.dev'
const tokenPattern = /^[a-f0-9]{64}$/
export function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
}
export async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
}
const ready = new WeakSet()
export async function sessionTables(db) {
  if (ready.has(db)) return
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS fmorg_tickets (hash TEXT PRIMARY KEY, challenge TEXT NOT NULL, email TEXT NOT NULL, expires INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fmorg_sessions (hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fmorg_ticket_expiry ON fmorg_tickets(expires)'),
    db.prepare('CREATE INDEX IF NOT EXISTS fmorg_session_expiry ON fmorg_sessions(expires)')
  ])
  ready.add(db)
}
export async function exchange(db,data) {
  if (!tokenPattern.test(data.ticket) || !tokenPattern.test(data.verifier)) return
  await sessionTables(db)
  const proof = await digest(data.verifier)
  const row = await db.prepare('DELETE FROM fmorg_tickets WHERE hash=? AND challenge=? AND expires>? RETURNING email')
    .bind(await digest(data.ticket),proof,Date.now()).first()
  if (!row) return
  const token = randomToken()
  const expires = Date.now()+4*3600000
  await db.prepare('INSERT INTO fmorg_sessions VALUES(?,?,?)').bind(await digest(token),row.email,expires).run()
  return {token,expires}
}
export async function authenticate(db, request, logout=false) {
  const match=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization')||'')
  if(!match) return
  await sessionTables(db)
  const key=await digest(match[1])
  if (logout) {
    await db.prepare('DELETE FROM fmorg_sessions WHERE hash=?').bind(key).run()
    return true
  }
  const row=await db.prepare('SELECT email FROM fmorg_sessions WHERE hash=? AND expires>?').bind(key,Date.now()).first()
  return row?.email
}
export default {
  async fetch(request,env,ctx) {
    const url=new URL(request.url)
    const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff'}
    const back=hash=>new Response(null,{status:303,headers:{...headers,Location:origin+'/#'+hash}})
    if (request.method!=='GET' || url.hostname!==signInHost || url.pathname!=='/verify')
      return new Response('Use Continue with email on Foldmark.',{status:404,headers})
    const challenge = url.searchParams.get('challenge')
    if (!tokenPattern.test(challenge))return back('signin=restart')
    if (!ctx?.access?.getIdentity) return back('signin=access')
    try {
      const identity=await ctx.access.getIdentity()
      const email=identity?.email?.trim().toLowerCase()
      if (!email || !/^[^\s@<>]+@[^\s@<>]+\.[a-z]+$/.test(email) || email.length>254 || identity?.is_service_token)
        return back('signin=email')
      const db=env.WORKSPACES
      await sessionTables(db)
      const ticket=randomToken()
      const now=Date.now()
      await db.batch([
        db.prepare('DELETE FROM fmorg_tickets WHERE expires<=?').bind(now),
        db.prepare('DELETE FROM fmorg_sessions WHERE expires<=?').bind(now),
        db.prepare('INSERT INTO fmorg_tickets VALUES(?,?,?,?)').bind(await digest(ticket),challenge,email,now+90000)
      ])
      return back('ticket='+ticket)
    } catch { return back('signin=unavailable') }
  }
}
