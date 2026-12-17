// Independently hosted Foldmark site. Visitors read only the organization's D1.
// A publishing credential is needed for pairing and updates, never for serving.
const reader='https://foldmark-reader.columbia-software-solutions.workers.dev/api/locate'
const studio='https://foldmark.columbia-software-solutions.workers.dev/'
const bytes=new TextEncoder()
const decoder=new TextDecoder('utf-8',{fatal:true})
const hashPattern=/^[a-f0-9]{64}$/
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
const workerHost=/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2}workers\.dev$/
const pageName=/^(?:[a-z0-9_-]{1,56}\/){0,6}index\.html$/
const reserved=/^(?:assets|_worker|_headers|_redirects|_routes|con|prn|aux|nul|com[0-9]|lpt[0-9])$/
const assetName=/^assets\/[1-9][0-9]{0,3}\.(?:png|jpg|webp|gif|avif|woff2?|ttf|otf|css)$/
const validPath=name=>typeof name==='string'&&(assetName.test(name)||(pageName.test(name)&&!name.split('/').some(p=>reserved.test(p))))
const media={
  html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',png:'image/png',jpg:'image/jpeg',
  webp:'image/webp',gif:'image/gif',avif:'image/avif',woff:'font/woff',woff2:'font/woff2',
  ttf:'font/ttf',otf:'font/otf'
}
const headers={
  'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer',
  'Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'none'; script-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; worker-src 'none'; connect-src 'none'; style-src 'self' 'unsafe-inline' https:; img-src 'self' https: data:; font-src 'self' https: data:; media-src 'self' https: data:"
}
function reply(message,status=200){
  return new Response(message,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}})
}
const json=value=>Response.json(value,{headers})
const hex=buffer=>Array.from(new Uint8Array(buffer),v=>v.toString(16).padStart(2,'0')).join('')
async function credentials(secret){
  if(typeof secret!=='string')return
  const [id,key,extra]=secret.trim().split('.')
  if(!uuid(id)||!hashPattern.test(key)||extra!==undefined)return
  const digest=hex(await crypto.subtle.digest('SHA-256',bytes.encode(key)))
  const signer=await crypto.subtle.importKey('raw',bytes.encode(digest),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
  return {id,signer}
}
async function sign(auth,text){
  return hex(await crypto.subtle.sign('HMAC',auth.signer,bytes.encode(text)))
}
const ready=new WeakSet()
async function initialize(db){
  if(ready.has(db))return
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS fm_live (id INTEGER PRIMARY KEY,release TEXT,op TEXT)'),
    db.prepare('INSERT OR IGNORE INTO fm_live(id) VALUES(1)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fm_owner (id INTEGER PRIMARY KEY,site TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fm_receipts (signature TEXT PRIMARY KEY,expires INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS fm_public (path TEXT NOT NULL,part INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(path,part)) WITHOUT ROWID')
  ])
  ready.add(db)
}
async function active(db){
  return (await db.prepare('SELECT release FROM fm_live WHERE id=1').first()).release
}
async function locate(auth,host){
  const {id}=auth
  const signature=await sign(auth,'locate\n'+id+'\n'+host)
  const result=await fetch(reader,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,host,signature}),
    redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(8000)
  })
  await result.body?.cancel()
}
function welcome(host,canPair,head){
  const message=canPair?'Return to Foldmark in your original tab. In Live site, check that the address below matches, then choose Connect this address. Your current website is unchanged.':
    'This site is waiting for its first release. If you manage it, open Live site in Foldmark to check the connection.'
  const page='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Website setup · Foldmark</title>'+
    '<style>body{margin:0;background:#f7f9fc;color:#1b2741;font:16px/1.55 system-ui,sans-serif}main{margin:12vh auto;padding:24px;max-width:480px}strong{color:#254eea}h1{font-size:clamp(28px,5vw,38px);letter-spacing:-.04em;line-height:1.12}p{color:#495974}div{padding:14px;background:white;border:1px solid #d2dceb;border-radius:8px;overflow-wrap:anywhere}a{display:inline-block;padding:11px 18px;background:#254eea;color:white;border-radius:7px;text-decoration:none;margin-top:24px}</style></head>'+
    '<body><main><strong>Foldmark</strong><h1>'+ (canPair?'Your hosting is ready':'Website setup in progress') +'</h1><p>'+message+'</p>'+
    (canPair?'<div>'+host+'</div><p>You can close this tab. If you closed Foldmark too, sign back in and reopen Live site.</p>':'')+'<a href="'+studio+'">Sign in to Foldmark →</a></main></body></html>'
  return new Response(head?null:page,{headers:{...headers,'Content-Type':media.html,'X-Robots-Tag':'noindex, nofollow'}})
}
const maxBody=13_500_000
async function readBody(request){
  if(!request.body||Number(request.headers.get('content-length'))>maxBody)return
  const stream=request.body.getReader()
  const chunks=[]
  let size=0
  for(;;){
    const {value,done}=await stream.read()
    if(done)break
    size+=value.length
    if(size>maxBody){await stream.cancel();return}
    chunks.push(value)
  }
  if(chunks.length===1)return chunks[0]
  const out=new Uint8Array(size)
  let offset=0
  for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.length}
  return out
}

// Store standard base64 in ordered, individually bounded D1 rows. Group small
// file parts together so a 174-file export fits the free D1 query count.
function fileGroups(files){
  if(!Array.isArray(files)||!files.length||files.length>174)return
  const seen=new Set(), groups=[]
  let group=[],size=0,pages=0,assets=0
  for(const file of files){
    const path=file?.path,body=file?.body
    if(!validPath(path)||seen.has(path)||typeof body!=='string'||body.length%4||
       /[^a-zA-Z0-9+/=]/.test(body)||body.slice(0,-2).includes('=')||
       (body.at(-2)==='='&&body.at(-1)!=='='))return
    if(pageName.test(path)){
      if(!body||++pages>24)return
    }else if(++assets>150)return
    seen.add(path)
    for(let offset=0,part=0;offset<body.length||part===0;offset+=380000,part++){
      const value=body.slice(offset,offset+380000)
      if(size+value.length+512>1_450_000){
        groups.push(JSON.stringify(group));group=[];size=0
      }
      group.push([path,part,value])
      size+=value.length+512
    }
  }
  if(!seen.has('index.html'))return
  if(group.length)groups.push(JSON.stringify(group))
  return groups
}
async function release(request,host,db,auth){
  const signature=request.headers.get('X-Foldmark-Signature')||''
  if(!auth||!hashPattern.test(signature))return reply('Access denied.',403)
  const raw=await readBody(request)
  if(!raw)return reply('Release too large or empty.',413)
  const sig=Uint8Array.from(signature.match(/../g),pair=>parseInt(pair,16))
  if(!await crypto.subtle.verify('HMAC',auth.signer,sig,raw))return reply('Access denied.',403)
  let data
  try{data=JSON.parse(decoder.decode(raw))}catch{return reply('Invalid release.',400)}
  const now=Date.now()
  if(!data||data.id!==auth.id||data.host!==host||!uuid(data.release)||
     (data.previous!==null&&!uuid(data.previous))||!Number.isSafeInteger(data.expires)||
     data.expires<=now||data.expires>now+120000)return reply('Invalid or expired release.',400)
  const groups=fileGroups(data.files)
  if(!groups)return reply('Invalid website files.',400)
  await initialize(db)
  // The unique operation ID prevents later statements from executing on stale
  // submissions. A receipt also prevents replay after a rollback to previous.
  const op=crypto.randomUUID(),guard='EXISTS (SELECT 1 FROM fm_live WHERE id=1 AND op=?)'
  const statements=[
    db.prepare('UPDATE fm_live SET release=?,op=? WHERE id=1 AND release IS ? AND NOT EXISTS (SELECT 1 FROM fm_receipts WHERE signature=?) AND NOT EXISTS (SELECT 1 FROM fm_owner WHERE id=1 AND site<>?)')
      .bind(data.release,op,data.previous,signature,auth.id),
    db.prepare('INSERT OR IGNORE INTO fm_owner(id,site) SELECT 1,? WHERE '+guard).bind(auth.id,op),
    db.prepare('INSERT INTO fm_receipts(signature,expires) SELECT ?,? WHERE '+guard).bind(signature,data.expires,op),
    db.prepare('DELETE FROM fm_receipts WHERE expires<=? AND '+guard).bind(now,op),
    db.prepare('DELETE FROM fm_public WHERE '+guard).bind(op),
    ...groups.map(group=>db.prepare(`INSERT INTO fm_public(path,part,body)
      SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]')
      FROM json_each(?) WHERE ${guard}`).bind(group,op))
  ]
  const [updated]=await db.batch(statements)
  if(!updated.meta.changes)return reply('The live release changed. Refresh and try again.',409)
  return json({release:data.release})
}
function binary(source){
  if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(source)
  const raw=atob(source),out=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i)
  return out
}
async function visit(request,url,env,ctx,canonical){
  const head=request.method==='HEAD',path=url.pathname.slice(1)
  const directory=path&&!path.endsWith('/')&&!validPath(path)
  const name=directory?path+'/index.html':!path||path.endsWith('/')?path+'index.html':path
  if(!validPath(name))return reply('Page not found.',404)
  await initialize(env.DB)
  const [file]=await env.DB.batch([env.DB.prepare('SELECT body FROM fm_public WHERE path=? ORDER BY part').bind(name)])
  if(!file.results.length){
    if(path||await active(env.DB))return reply('Page not found.',404)
    const auth=canonical?await credentials(env.FOLDMARK_CODE):null
    if(auth&&!head&&ctx?.waitUntil)ctx.waitUntil(locate(auth,url.hostname).catch(()=>{}))
    return welcome(url.hostname,!!auth,head)
  }
  if(directory){url.pathname+='/';return Response.redirect(url.href,308)}
  const body=head?null:binary(file.results.map(row=>row.body).join(''))
  return new Response(body,{headers:{...headers,'Content-Type':media[name.split('.').at(-1)],'Cache-Control':'no-cache'}})
}
export default {
  async fetch(request,env,ctx){
    try{
      const url=new URL(request.url),host=url.hostname
      const canonical=url.protocol==='https:'&&!url.port&&workerHost.test(host)
      if(url.pathname==='/_foldmark/release'){
        if(!canonical||request.method!=='POST'||url.search)return reply('Not found.',404)
        return await release(request,host,env.DB,await credentials(env.FOLDMARK_CODE))
      }
      if(url.pathname==='/foldmark-status.json'){
        const challenge=url.searchParams.get('challenge')
        if(request.method!=='GET'||url.protocol!=='https:'||url.port||!hashPattern.test(challenge))return reply('Not found.',404)
        const auth=await credentials(env.FOLDMARK_CODE)
        if(!auth)return reply('Connection disabled.',403)
        await initialize(env.DB)
        const owner=await env.DB.prepare('SELECT site FROM fm_owner WHERE id=1').first()
        if(owner&&owner.site!==auth.id)return reply('Choose a separate database for this website.',409)
        const current=await active(env.DB)
        return json({release:current,signature:await sign(auth,'check\n'+host+'\n'+challenge+'\n'+(current||''))})
      }
      if(request.method!=='GET'&&request.method!=='HEAD')return reply('Method not allowed.',405)
      return await visit(request,url,env,ctx,canonical)
    }catch{return reply('Site temporarily unavailable.',503)}
  }
}
