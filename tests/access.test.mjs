import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDB } from './d1.mjs'
import signin, { exchange, authenticate, sessionTables, digest, randomToken } from '../worker/signin.mjs'
import api from '../worker/workspace.mjs'

const studio = 'https://foldmark.columbia-software-solutions.workers.dev'
const verify = 'https://foldmark-login.columbia-software-solutions.workers.dev/verify'
const reader = 'https://foldmark-reader.columbia-software-solutions.workers.dev'
const reviewer = 'css@reviewer.org'
const alice = 'alice@garden.org'
const bob = 'bob@garden.org'
const stranger = 'eve@elsewhere.org'
const site = 'https://garden.org/'
const page = '<!doctype html><html><body><h1>Garden</h1></body></html>'
const forged = {'Cf-Access-Authenticated-User-Email':reviewer,'X-User-Email':reviewer,'Cf-Access-Jwt-Assertion':'forged'}
let serial = 0

// SQLite handles real SQL and transactions. Extend this fixture locally with
// the D1 .run() operation used when issuing and revoking individual sessions.
function fixture(t,reply = () => new Response(page,{headers:{'Content-Type':'text/html'}})) {
  const db=makeDB()
  t.after(db.close)
  const prepare=db.prepare
  db.prepare=sql=>{
    const q=prepare(sql)
    q.run=async()=> (await db.batch([q]))[0]
    return q
  }
  const env={WORKSPACES:db,FOLDMARK_REVIEWERS:reviewer}
  const ip='192.0.2.'+(++serial)
  const calls=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    calls.push({url,init})
    return reply(url,init)
  })
  async function begin(email,options={}) {
    const verifier=randomToken()
    const challenge=await digest(verifier)
    const path=options.path || verify
    const url=path+'?challenge='+(options.challenge ?? challenge)+'&return=https://elsewhere.org'
    const ctx=options.ctx ?? {access:{async getIdentity(){return {email}}}}
    const result=await signin.fetch(new Request(url,{headers:forged}),env,ctx)
    assert.equal(result.headers.get('Cache-Control'),'no-store')
    if (options.status) {
      assert.equal(result.status,options.status)
      return
    }
    assert.equal(result.status,303)
    const location=new URL(result.headers.get('Location'))
    assert.equal(location.origin+location.pathname+location.search,studio+'/')
    const data=new URLSearchParams(location.hash.slice(1))
    if (options.failure) {
      assert.equal(data.get('ticket'),null)
      assert.equal(data.get('signin'),options.failure)
      return
    }
    const ticket=data.get('ticket')
    assert.match(ticket,/^[a-f0-9]{64}$/)
    return {ticket,verifier}
  }
  async function post(path,token,data,status=200,extra={}) {
    const headers={
      Origin:studio,'X-Foldmark':'studio','Content-Type':'application/json',
      'CF-Connecting-IP':ip,...(token && {Authorization:'Bearer '+token}),...extra,
    }
    const request=new Request(reader+path,{method:'POST',headers,body:JSON.stringify(data)})
    const response=await api.fetch(request,env,{})
    assert.equal(response.headers.get('Cache-Control'),'no-store')
    const body=await response.json()
    assert.equal(response.status,status,path+' '+(data.action||'')+' '+(body.error||'unexpected response'))
    if (status>=400) {
      assert.equal(typeof body.error,'string')
      assert.equal(body.html,undefined)
      assert.equal(body.token,undefined)
      if (token) assert.equal(JSON.stringify(body).includes(token),false)
    }
    return body
  }
  const org=(token,action,data={},status=200,headers)=>post('/api/org',token,{action,...data},status,headers)
  const read=(token,data,status=200,headers)=>post('/api/read',token,data,status,headers)
  async function login(email) {
    const proof=await begin(email)
    const session=await org(null,'exchange',proof)
    assert.match(session.token,/^[a-f0-9]{64}$/)
    return session.token
  }
  async function approvedTeam(applicant=alice) {
    const member=await login(applicant), admin=await login(reviewer)
    await org(member,'apply',{name:'Garden',url:site,note:'Staff',team:true})
    const [app]=(await org(admin,'applications')).applications
    assert.equal(app.email,applicant)
    await org(admin,'decide',{id:app.id,decision:'approve',team:true})
    const [workspace]=(await org(member,'me')).organizations
    return {member,admin,requestId:app.id,id:workspace.id}
  }
  return {db,env,calls,begin,org,read,login,approvedTeam}
}

test('Sign-in only accepts authenticated people at the fixed callback, never caller-supplied identity headers',async t=>{
  const {db,begin}=fixture(t)
  await sessionTables(db)
  await begin(alice,{path:reader+'/verify',status:404})
  await begin(alice,{path:verify+'/other',status:404})
  await begin(alice,{challenge:'bad',failure:'restart'})
  await begin(alice,{ctx:{},failure:'access'})
  await begin(null,{failure:'email'})
  await begin(alice,{ctx:{access:{async getIdentity(){return {email:reviewer,is_service_token:true}}}},failure:'email'})
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM fmorg_tickets').get().n,0)
})

test('Sign-in proof and bearer session are hashed, bound to the browser, single-use and time limited',async t=>{
  const {db,begin}=fixture(t)
  const input=await begin(alice.toUpperCase())
  const row=db.db.prepare('SELECT * FROM fmorg_tickets').get()
  assert.equal(row.email,alice)
  assert.equal(row.hash,await digest(input.ticket))
  assert.equal(row.challenge,await digest(input.verifier))
  assert.equal(await exchange(db,{...input,verifier:randomToken()}),undefined)
  const results=await Promise.all([exchange(db,input),exchange(db,input)])
  assert.equal(results.filter(Boolean).length,1)
  const session=results.find(Boolean)
  const current=db.db.prepare('SELECT * FROM fmorg_sessions').get()
  assert.equal(current.hash,await digest(session.token))
  const request=new Request(reader+'/api/org',{headers:{Authorization:'Bearer '+session.token,...forged}})
  assert.equal(await authenticate(db,request),alice)
  db.db.exec('UPDATE fmorg_sessions SET expires=0')
  assert.equal(await authenticate(db,request),undefined)
  const expired=await begin(bob)
  db.db.exec('UPDATE fmorg_tickets SET expires=0')
  assert.equal(await exchange(db,expired),undefined)
})

test('Session exchange rejects replay, forged administrator identity, foreign origins and logged-out sessions', async t=>{
  const {begin,org,read,calls}=fixture(t)
  await org(null,'me',{},401,forged)
  await read(null,{id:crypto.randomUUID(),url:site},401,forged)
  const proof=await begin(alice)
  const {token}=await org(null,'exchange',proof)
  await org(null,'exchange',proof,401)
  await org(token,'me',{},403,{Origin:studio+'.invalid'})
  await org(token,'me',{},400,{'X-Foldmark':''})
  const user=await org(token,'me',{},200,forged)
  assert.equal(user.email,alice)
  assert.equal(user.admin,false)
  assert.deepEqual(user.organizations,[])
  await org(token,'applications',{email:reviewer,admin:true},403,forged)
  await org(token,'decide',{id:crypto.randomUUID(),decision:'approve',team:true},403,forged)
  await org(token,'logout')
  await org(token,'me',{},401)
  await read(token,{id:crypto.randomUUID(),url:site},401)
  assert.equal(calls.length,0)
})

test('Only members of a CSS-approved grant can read or load a workspace; revoking it affects active staff sessions',async t=>{
  const {org,read,login,approvedTeam,calls}=fixture(t)
  const staff=await login(bob)
  const outside=await login(stranger)
  const {member,admin,id,requestId}=await approvedTeam()
  assert.equal((await org(admin,'me')).admin,true)
  assert.equal((await org(staff,'me')).organizations[0].id,id)
  for (const token of [admin,outside]) {
    assert.deepEqual((await org(token,'me')).organizations,[])
    await org(token,'load',{id},403)
    await read(token,{id,url:site},403)
  }
  await read(staff,{id:requestId,url:site},403)
  assert.equal(calls.length,0)
  const result=await read(staff,{id,url:site},200,forged)
  assert.equal(result.html,page)
  assert.equal(calls.length,1)
  assert.equal(calls[0].init.credentials,'omit')
  assert.equal(calls[0].init.redirect,'manual')
  assert.equal(JSON.stringify(calls[0].init).includes(staff),false)
  assert.equal(JSON.stringify(calls[0].init).includes(reviewer),false)
  await org(admin,'decide',{id:requestId,decision:'suspend',team:true})
  for (const token of [member,staff]) {
    await org(token,'load',{id},403)
    await read(token,{id,url:site},403)
  }
  assert.equal(calls.length,1)
  await org(admin,'decide',{id:requestId,decision:'restore',team:true})
  assert.equal((await org(staff,'load',{id})).version,0)
})

test('Import restricts the first URL and every redirect to the exact approved website and its www alias',async t=>{
  let location='https://www.garden.org/programs/'
  const {read,calls,approvedTeam}=fixture(t,url=>url===site
    ? new Response('moved',{status:302,headers:{Location:location}})
    : new Response(page,{headers:{'Content-Type':'text/html'}}))
  const {member,id}=await approvedTeam()
  assert.equal((await read(member,{id,url:site})).url,location)
  assert.deepEqual(calls.map(c=>c.url),[site,location])
  for (const url of ['https://other.org/','https://shop.garden.org/','https://garden.org.evil.org/','https://www.www.garden.org/']) {
    const count=calls.length
    await read(member,{id,url},403)
    assert.equal(calls.length,count)
    location=url
    await read(member,{id,url:site},403)
    assert.equal(calls.length,count+1)
    assert.equal(calls.at(-1).url,site)
  }
})

test('Rendering honors site membership and refuses a different final host reported by the isolated browser',async t=>{
  const {env,read,login,approvedTeam,calls}=fixture(t)
  const {member,id}=await approvedTeam()
  const outside=await login(stranger)
  let renders=0, finalUrl='https://unrelated.org/'
  env.BROWSER={async quickAction(method,params){
    renders++
    assert.equal(method,'content')
    assert.equal(params.url,site)
    return Response.json({success:true,result:page,meta:{status:200,finalUrl}})
  }}
  const input={id,url:site,render:true}
  await read(outside,input,403)
  await read(member,{...input,url:finalUrl},403)
  assert.equal(calls.length,0)
  assert.equal(renders,0)
  await read(member,input,403)
  finalUrl='https://www.garden.org/events'
  const result=await read(member,input)
  assert.equal(result.url,finalUrl)
  assert.equal(result.html,page)
  assert.equal(renders,2)
})

test('An approved editor can share an imported draft with a teammate while stale and unrelated writes fail',async t=>{
  const {org,read,login,approvedTeam}=fixture(t)
  const {member,admin,id}=await approvedTeam()
  const staff=await login(bob)
  const outside=await login(stranger)
  const first=await read(member,{id,url:site})
  const project={format:'foldmark-layout-1',pages:[{url:site,html:first.html,rendered:false}]}
  const input={id,version:0,project}
  const saved=await org(member,'save',input)
  assert.equal(saved.version,1)
  assert.deepEqual(await org(staff,'load',{id}),{...saved,project})
  project.pages[0].html='<h1>Updated by staff</h1>'
  await org(staff,'save',input,409)
  input.version=1
  await org(admin,'save',input,403)
  await org(outside,'save',input,403)
  const next=await org(staff,'save',input)
  assert.equal(next.version,2)
  assert.deepEqual(await org(member,'load',{id}),{...next,project})
  await org(member,'logout')
  await org(member,'load',{id},401)
  assert.deepEqual(await org(staff,'load',{id}),{...next,project})
})

test('Preflight permits bearer tokens only for the application origin and the authorized service fails closed without storage',async t=>{
  const {env,begin,org}=fixture(t)
  for (const path of ['/api/org','/api/read']) {
    const res=await api.fetch(new Request(reader+path,{method:'OPTIONS',headers:{Origin:studio}}),env,{})
    assert.equal(res.status,204)
    assert.equal(res.headers.get('Access-Control-Allow-Origin'),studio)
    assert.match(res.headers.get('Access-Control-Allow-Headers'),/Authorization/i)
    const other=await api.fetch(new Request(reader+path,{method:'OPTIONS',headers:{Origin:'https://another.org'}}),env,{})
    assert.equal(other.status,403)
    assert.equal(other.headers.get('Access-Control-Allow-Origin'),null)
  }
  const proof=await begin(alice)
  delete env.WORKSPACES
  await org(null,'exchange',proof,503)
})

test('Only the dedicated read-only viewer can redeem preview passes, which cannot edit a workspace',async t=>{
  const {env,org,approvedTeam,login}=fixture(t)
  const {member,id}=await approvedTeam()
  const viewer='https://foldmark-preview.columbia-software-solutions.workers.dev'
  const preview=async (data,status=200,extra={},method='POST')=>{
    const result=await api.fetch(new Request(reader+'/api/preview',{
      method,headers:{Origin:viewer,'X-Foldmark':'preview','Content-Type':'application/json',...extra},
      body:method==='POST'?JSON.stringify(data):undefined
    }),env)
    assert.equal(result.status,status)
    assert.equal(result.headers.get('Cache-Control'),'no-store')
    if(extra.Origin)assert.equal(result.headers.has('Access-Control-Allow-Origin'),false)
    else assert.equal(result.headers.get('Access-Control-Allow-Origin'),viewer)
    if(method==='OPTIONS'){
      assert.doesNotMatch(result.headers.get('Access-Control-Allow-Headers'),/Authorization/i)
      return
    }
    const out=await result.json()
    if(status!==200)assert.deepEqual(Object.keys(out),['error'])
    return out
  }
  await preview(null,204,{},'OPTIONS')
  await org(member,'stageStatus',{id},403,{Origin:viewer})
  await org(member,'stageStatus',{id})
  const outsider=await login(stranger)
  await org(outsider,'stagePass',{id},403)
  await org(member,'stagePass',{id},404)
  await org(member,'save',{id,version:0,project:{format:'foldmark-layout-1',pages:[{html:page,url:site}]}})
  const {current}=await org(member,'stagePublish',{id,version:1,expected:null})
  const {token}=await org(member,'stagePass',{id})
  const team={id,token,guest:false}
  await preview(team,403,{Origin:studio})
  await preview(team,403,{Authorization:'Bearer '+member})
  await preview({...team,token:member},403)
  await preview({...team,guest:true},403)
  await org(token,'save',{id,version:1},401)
  assert.equal((await preview(team)).project.pages[0].html,page)
  assert.equal((await preview({...team,known:current})).project,undefined)
  const guest={id,guest:true,token:(await org(member,'stageGuest',{id,expected:current})).token}
  await org(guest.token,'stagePass',{id},401)
  await org(outsider,'stageRevoke',{id,expected:current},403)
  assert.equal((await preview(guest)).version,1)
  await org(member,'logout')
  await preview(team,403)
  await preview(guest)
  await org(await login(bob),'stageOff',{id,expected:current})
  await preview(guest,403)
})

test('Hosting stays in the nonprofit account. Pair the destination, queue only designated releases, verify deployment and disconnect',async t=>{
  const {zipSync,strToU8}=await import('fflate')
  const {build}=await import('../hosting/build.mjs')
  const fs=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const dir=await fs.mkdtemp(tmpdir()+'/fm-build-')
  t.after(()=>fs.rm(dir,{force:true,recursive:true}))
  const host='garden-connection.pages.dev'
  const hook='https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/'+crypto.randomUUID()
  let marker={}, server, rejectHook=false, calls=0
  const {env,org,approvedTeam,login}=fixture(t,async(url,options)=>{
    if(url===reader+'/api/site-build'){
      return api.fetch(new Request(url,options),server)
    }
    if(url===hook){
      calls++;assert.equal(options.method,'POST');assert.equal(options.redirect,'manual')
      return new Response(null,{status:rejectHook?503:200})
    }
    assert.equal(new URL(url).origin,'https://'+host)
    assert.equal(new URL(url).pathname,'/foldmark-status.json')
    assert.equal(options.redirect,'manual')
    return Response.json(marker)
  })
  server=env
  const {member,id}=await approvedTeam()
  const staff=await login(bob), outsider=await login(stranger)
  await org(outsider,'deliveryStatus',{id},403)
  await org(staff,'deliverySetup',{id},403)
  assert.equal((await org(member,'deliveryStatus',{id})).canManage,true)
  const {key,proof}=await org(member,'deliverySetup',{id})
  assert.equal(proof,await digest('foldmark-check:'+id+':'+key))
  await org(key,'me',{},401)
  const buildRead=(token,extra={})=>api.fetch(new Request(reader+'/api/site-build',{method:'POST',headers:{
    'Content-Type':'application/json',Authorization:'Bearer '+token,...extra
  },body:JSON.stringify({id})}),server)
  assert.equal((await buildRead(member)).status,403)
  assert.equal((await buildRead(key,{Origin:studio})).status,403)
  const pair={id,proof,host,hook,publishers:[bob]}
  await org(member,'deliveryConnect',{...pair,host:'garden.example.org'},400)
  await org(member,'deliveryConnect',{...pair,hook:'https://garden.org/'},400)
  await org(staff,'deliveryConnect',pair,403)
  await org(member,'deliveryConnect',pair,409)
  const deploy=async path=>{
    await build({id,key,out:dir+'/'+path})
    marker=JSON.parse(await fs.readFile(dir+'/'+path+'/foldmark-status.json','utf8'))
    return fs.readFile(dir+'/'+path+'/index.html','utf8')
  }
  assert.match(await deploy('original'),/setup in progress/)
  const connected=await org(member,'deliveryConnect',pair)
  assert.equal(connected.connected,true)
  assert.equal(JSON.stringify(connected).includes(hook),false)
  const status=await org(staff,'deliveryStatus',{id})
  assert.ok(status.canPublish && !status.canManage && status.checked)
  assert.equal(status.proof,null)
  assert.equal(JSON.stringify(status).includes(key),false)
  const content=i=>'<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'none\'; connect-src \'none\'; form-action \'none\'; base-uri \'none\'; object-src \'none\'; frame-src \'none\';"><meta name="robots" content="noindex,nofollow"></head><body>Spring calendar '+i+'</body></html>'
  let previous=null, expected=null
  const publish=async version=>{
    await org(member,'save',{id,version:version-1,project:{format:'foldmark-layout-1',pages:[{html:content(version),url:site}]}})
    expected=(await org(member,'stagePublish',{id,version,expected})).current
    const src=await org(staff,'deliverySource',{id,expected})
    assert.equal(src.project.pages[0].html,content(version))
    const archive=Buffer.from(zipSync({'index.html':strToU8(src.project.pages[0].html)})).toString('base64')
    const result=await org(staff,'deliveryPublish',{id,host,expected,previous,archive})
    assert.equal(result.triggered,!rejectHook)
    assert.notEqual(result.deployed,result.release.id)
    assert.equal(JSON.stringify(result).includes(hook),false)
    previous=result.release.id
    return previous
  }
  const one=await publish(1)
  assert.equal(calls,1)
  assert.match(await deploy('release1'),/Spring calendar 1/)
  assert.equal((await org(staff,'deliveryStatus',{id})).deployed,one)
  rejectHook=true
  const two=await publish(2)
  assert.equal(calls,2)
  rejectHook=false
  const retried=await org(staff,'deliveryRetry',{id,host,previous:two})
  assert.ok(retried.triggered);assert.equal(calls,3)
  assert.match(await deploy('release2'),/Spring calendar 2/)
  await org(staff,'deliveryRollback',{id,host,previous:one},409)
  const rollback=await org(staff,'deliveryRollback',{id,host,previous:two})
  assert.equal(rollback.release.id,one)
  assert.equal(rollback.deployed,two)
  assert.match(await deploy('restore'),/Spring calendar 1/)
  await org(member,'deliveryDisconnect',{id,proof})
  assert.equal((await buildRead(key)).status,403)
  assert.match(await fs.readFile(dir+'/restore/index.html','utf8'),/Spring calendar 1/)
})

test('Nonprofit-owned hosting from sign-in to discovery, publication, failed delivery, retry, rollback and disconnection',async t=>{
  const {default:hosted}=await import('../launch/site.js')
  const {zipSync,strToU8}=await import('fflate')
  const DB=makeDB(), account={DB}, tasks=[], bob='publisher@garden.org'
  t.after(DB.close)
  const ctx={waitUntil:p=>tasks.push(p)}
  const host='community.garden.workers.dev', base='https://'+host
  let failNext=false, domain=false
  const visit=async()=> (await hosted.fetch(new Request(base),account,ctx)).text()
  const {env,org,approvedTeam,login}=fixture(t,async(url,init)=>{
    const request=new Request(url,init)
    if(url===reader+'/api/locate')return api.fetch(request,env,{})
    assert.equal(init.redirect,'manual')
    if(url.startsWith(site)&&!domain)return new Response(null,{status:301,headers:{Location:base}})
    if(new URL(url).origin!==base&&!url.startsWith(site))return new Response(null,{status:404})
    if(init.method==='POST'&&failNext)return new Response(null,{status:503})
    return hosted.fetch(request,account,ctx)
  })
  const {member,id}=await approvedTeam('owner@garden.org'), staff=await login(bob),other=await login(stranger)
  await org(staff,'deliveryStart',{id},403)
  await org(other,'deliveryStart',{id},403)
  await org(member,'deliverySetup',{id})
  const setup=await org(member,'deliveryStart',{id})
  const {proof,code}=setup
  assert.equal(setup.mode,'auto')
  assert.equal(code.split('.')[0],id)
  assert.equal(JSON.stringify(await org(staff,'deliveryStatus',{id})).includes(code),false)
  const pair={id,host,proof,publishers:[bob]}
  account.FOLDMARK_CODE=id+'.'+randomToken()
  await visit()
  await Promise.all(tasks)
  assert.equal((await org(member,'deliveryCandidate',{id})).candidate,null)
  await org(member,'deliveryFinish',pair,409)
  account.FOLDMARK_CODE=code
  assert.match(await visit(),/Return to Foldmark/)
  await Promise.all(tasks)
  assert.equal((await org(member,'deliveryCandidate',{id})).candidate,host)
  await org(staff,'deliveryCandidate',{id},403)
  await org(member,'deliveryFinish',{...pair,host:host+'.example.org'},400)
  await org(staff,'deliveryFinish',pair,403)
  const connected=await org(member,'deliveryFinish',pair)
  assert.ok(connected.connected&&connected.checked&&!connected.deployed)
  assert.ok(!(await org(staff,'deliveryStatus',{id})).canManage)
  await org(member,'deliveryStart',{id},409)
  const build=await api.fetch(new Request(reader+'/api/site-build',{method:'POST',headers:{
    'Content-Type':'application/json',Authorization:'Bearer '+code.split('.')[1]
  },body:JSON.stringify({id})}),env)
  assert.equal(build.status,403)
  let previous=null,expected=null
  const publish=async version=>{
    const html=`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none';"><meta name="robots" content="noindex,nofollow"></head><body>Fundraiser ${version}</body></html>`
    await org(member,'save',{id,version:version-1,project:{format:'foldmark-layout-1',pages:[{url:site,html}]}})
    expected=(await org(member,'stagePublish',{id,version,expected})).current
    const src=await org(staff,'deliverySource',{id,expected})
    const archive=Buffer.from(zipSync({'index.html':strToU8(src.project.pages[0].html)})).toString('base64')
    const result=await org(staff,'deliveryPublish',{id,host,expected,previous,archive})
    previous=result.release.id
    assert.equal(result.triggered,!failNext)
    if(!failNext)assert.equal(result.deployed,previous)
    return previous
  }
  const first=await publish(1)
  assert.match(await visit(),/Fundraiser 1/)
  assert.doesNotMatch(await visit(),/noindex/)
  assert.equal((await org(member,'deliveryStatus',{id})).domainReady,false)
  domain=true
  assert.equal((await org(member,'deliveryStatus',{id})).domainReady,true)
  failNext=true
  const second=await publish(2)
  assert.match(await visit(),/Fundraiser 1/)
  failNext=false
  assert.equal((await org(staff,'deliveryRetry',{id,host,previous:second})).deployed,second)
  assert.match(await visit(),/Fundraiser 2/)
  assert.equal((await org(staff,'deliveryRollback',{id,host,previous:second})).deployed,first)
  await org(member,'deliveryDisconnect',{id,proof})
  await org(staff,'deliveryRetry',{id,host,previous:first},403)
  delete account.FOLDMARK_CODE
  assert.match(await visit(),/Fundraiser 1/)
})

test('Guided setup rejects expired or rotated codes, other hosts and wrong signatures before connecting',async t=>{
  const host='garden.nonprofit.workers.dev'
  let signer,visits=0
  const {db,org,approvedTeam}=fixture(t,async(url,opts)=>{
    visits++
    assert.equal(opts.redirect,'manual')
    const u=new URL(url)
    return Response.json({release:null,signature:await signer('check\n'+host+'\n'+u.searchParams.get('challenge')+'\n')})
  })
  const {member,id}=await approvedTeam('install@garden.org')
  const {createHmac}=await import('node:crypto')
  const start=async()=>{
    const {code,proof}=await org(member,'deliveryStart',{id})
    const hash=await digest(code.split('.')[1])
    signer=value=>createHmac('sha256',hash).update(value).digest('hex')
    return {id,host,proof,publishers:[]}
  }
  const expired=await start()
  db.db.prepare('UPDATE fmlaunch_pairs SET expires=? WHERE site=?').run(Date.now()-1,id)
  await org(member,'deliveryFinish',expired,409)
  assert.equal(visits,0)
  const old=await start(),oldSigner=signer,pair=await start()
  await org(member,'deliveryFinish',old,403)
  await org(member,'deliveryFinish',{...pair,host:'https://'+host+'@other.test/'},400)
  assert.equal(visits,0)
  await org(member,'deliveryFinish',{...pair,host:'wrong.nonprofit.workers.dev'},409)
  const current=signer
  signer=oldSigner
  await org(member,'deliveryFinish',pair,409)
  signer=current
  assert.equal((await org(member,'deliveryFinish',pair)).connected,true)
  assert.equal(visits,3)
})

test('CSS-hosted projects use the private public-web binding from approved import to signed publication',async t=>{
  const {default:hosted}=await import('../launch/site.js')
  const {default:egress}=await import('../egress/public.js')
  const {zipSync,strToU8}=await import('fflate')
  const DB=makeDB(), account={DB}
  t.after(DB.close)
  const home='https://source.columbia-software-solutions.workers.dev/'
  const host='destination.columbia-software-solutions.workers.dev'
  const requests=[]
  const {env,org,read,login}=fixture(t,async(url,init)=>{
    assert.equal(url,requests.at(-1))
    assert.equal(init.redirect,'manual')
    assert.equal(init.credentials,'omit')
    if(url===home)return new Response(page,{headers:{'Content-Type':'text/html'}})
    return hosted.fetch(new Request(url,init),account,{})
  })
  env.PUBLIC_WEB={async fetch(request){
    assert.equal(request.headers.has('authorization'),false)
    assert.equal(request.headers.has('cookie'),false)
    requests.push(request.url)
    return egress.fetch(request)
  }}
  const member=await login('owner@cssdemo.org'), admin=await login(reviewer)
  await org(member,'apply',{name:'CSS test',url:home,note:'Site test',team:false})
  const [app]=(await org(admin,'applications')).applications
  await org(admin,'decide',{id:app.id,decision:'approve',team:false})
  const [{id}]=(await org(member,'me')).organizations
  await read(member,{id,url:'https://'+host+'/'},403)
  assert.equal(requests.length,0)
  assert.equal((await read(member,{id,url:home})).html,page)
  assert.equal(requests[0],home)
  const setup=await org(member,'deliveryStart',{id})
  account.FOLDMARK_CODE=setup.code
  const connected=await org(member,'deliveryFinish',{id,host,proof:setup.proof,publishers:[]})
  assert.ok(connected.connected&&connected.checked)
  const html=`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none';"><meta name="robots" content="noindex,nofollow"></head><body>New text</body></html>`
  await org(member,'save',{id,version:0,project:{format:'foldmark-layout-1',pages:[{html,url:home}]}})
  const expected=(await org(member,'stagePublish',{id,version:1,expected:null})).current
  const archive=Buffer.from(zipSync({'index.html':strToU8(html)})).toString('base64')
  const r=await org(member,'deliveryPublish',{id,host,expected,archive,previous:null})
  assert.ok(r.triggered&&r.deployed===r.release.id)
  assert.ok(requests.includes('https://'+host+'/_foldmark/release'))
  assert.match(await (await hosted.fetch(new Request('https://'+host),account,{})).text(),/New text/)
})
