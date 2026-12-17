// Private service binding. The reader authenticates the user, verifies site
// membership and validates each redirect before making a separate request.
const account = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.columbia-software-solutions\.workers\.dev$/
const reserved = new Set(['foldmark-public-web','foldmark','foldmark-login','foldmark-preview','foldmark-reader','foldmark-builder'])
const hex = /^[0-9a-f]{64}$/
const releasePath = '/_foldmark/release'
const statusPath = '/foldmark-status.json'
const maxBody = 13_500_000
const deny = () => new Response('Unavailable.',{status:403})

function publicPage(url) {
  if (url.href.length>3000) return false
  let path
  try { path=decodeURIComponent(url.pathname) } catch { return false }
  if (/[\\\x00-\x1f\x7f]|;jsessionid=|@[\w.-]+\.[\w-]+/i.test(path) ||
      /\/(?:_foldmark|cdn-cgi|oauth2?|callback|verify-email|reset-password|password-reset|magic-link|access[_-]?token|session|logout|signout|unsubscribe)(?:\/|$)/i.test(path) ||
      /\/(?:[A-Za-z0-9]{64,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)(?:\/|$)/i.test(path)) return false
  const seen=new Set()
  for (const [key,value] of url.searchParams) {
    if (seen.has(key)||seen.size>=8) return false
    seen.add(key)
    if (/^(?:p|page|paged|page_id|post|post_id|id|cat|year|month|day|offset|start)$/i.test(key)) {
      if (!/^\d{1,12}$/.test(value)) return false
    } else if (!/^(?:lang|language|locale|category|tag|section|view|post_type|type|option)$/i.test(key) ||
               !/^[a-z0-9_-]{1,60}$/i.test(value)) return false
  }
  return true
}

export default {
  async fetch(request) {
    const url = new URL(request.url)
    const name = account.exec(url.hostname)?.[1]
    if (!name || reserved.has(name) || url.protocol!=='https:' || url.port ||
        url.username || url.password || url.hash) return deny()
    // Always rebuild the outgoing request. Do not inherit cookies, Access
    // identity, authorization, origin, cf options, or a redirect preference.
    const init = {method:request.method,redirect:'manual',credentials:'omit'}
    if (request.method==='GET') {
      if (url.pathname===statusPath) {
        if (!hex.test(url.searchParams.get('challenge')) || url.searchParams.size!==1) return deny()
        init.headers = {Accept:'application/json','Cache-Control':'no-cache'}
      } else {
        if (!publicPage(url)) return deny()
        init.headers = {Accept:'text/html, application/xhtml+xml'}
      }
      init.signal=AbortSignal.timeout(url.pathname===statusPath?6500:18000)
    } else if (request.method==='POST' && url.pathname===releasePath && !url.search) {
      const signature=request.headers.get('X-Foldmark-Signature')
      if (!hex.test(signature) || request.headers.get('Content-Type')!=='application/json' || !request.body) return deny()
      const length=Number(request.headers.get('Content-Length'))
      if (length>maxBody) return new Response('Release too large.',{status:413})
      init.headers={'Content-Type':'application/json','X-Foldmark-Signature':signature}
      init.body=request.body
      init.duplex='half'
      init.signal=AbortSignal.timeout(22000)
    } else return deny()
    init.headers['User-Agent']='Foldmark/1.0 (+https://foldmark.columbia-software-solutions.workers.dev/)'
    return fetch(url.href,init)
  }
}
