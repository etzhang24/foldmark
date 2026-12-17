import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto'
import relay from '../egress/public.js'
import website from '../launch/site.js'
import {makeDB} from './d1.mjs'

const suffix='columbia-software-solutions.workers.dev'
const host='community-site.'+suffix,base='https://'+host
const hash='8a'.repeat(32)
const challenge='/foldmark-status.json?challenge='+hash
const release='/_foldmark/release'
const privateHeaders={Cookie:'editor=test',Authorization:'Bearer private',Origin:'https://example.org',
  Referer:'https://example.org/', 'Cf-Access-Jwt-Assertion':'private','CF-Connecting-IP':'192.0.2.1',
  'X-Foldmark-Signature':'private','X-Foldmark':'studio'}
const api=(path='/',init={},origin=base)=>relay.fetch(new Request(origin+path,init))
const post=(headers={},body='{}')=>({method:'POST',body,headers:{...privateHeaders,
  'Content-Type':'application/json','X-Foldmark-Signature':hash,...headers}})

test('Same-account public fetch service has no public route, credentials or preview addresses',async()=>{
  const cfg=JSON.parse(await readFile(new URL('../egress/wrangler.jsonc',import.meta.url)))
  assert.equal(cfg.workers_dev,false)
  assert.equal(cfg.preview_urls,false)
  assert.equal(cfg.name,'foldmark-public-web')
  assert.equal(cfg.main,'public.js')
  assert.equal(cfg.routes,undefined)
  assert.equal(cfg.route,undefined)
  assert.deepEqual(cfg.compatibility_flags,['global_fetch_strictly_public'])
})

test('Private HTTP transport issues fresh page and status requests without redirecting or passing identity',async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    calls.push({url,init})
    return new Response(null,{status:302,headers:{Location:'https://outside.org'}})
  })
  for(const path of ['/events/?page=2&lang=en',challenge]){
    const result=await api(path,{headers:privateHeaders})
    assert.equal(result.status,302)
    assert.equal(result.headers.get('location'),'https://outside.org')
    const {url,init}=calls.at(-1)
    assert.equal(url,base+path)
    assert.equal(init.redirect,'manual')
    assert.equal(init.credentials,'omit')
    assert.equal(init.method,'GET')
    assert.equal(init.body,undefined)
    const headers=new Headers(init.headers)
    for (const name in privateHeaders) assert.equal(headers.has(name),false)
    assert.equal(headers.get('accept'),path===challenge?'application/json':'text/html, application/xhtml+xml')
    assert.equal(init.cf,undefined)
  }
  assert.equal(calls.length,2)
})

test('Private transport refuses off-account, reserved, credentialed and non-public addresses without fetching',async t=>{
  const fetches=t.mock.method(globalThis,'fetch',async()=>new Response('unexpected'))
  const forbidden=['foldmark','foldmark-public-web','foldmark-reader','foldmark-preview','foldmark-login','foldmark-builder']
  for(const url of ['http://'+host,base+':8443',base+'.example.org','https://'+suffix,
    'https://demo.other-account.workers.dev','https://demo.'+host,'https://127.0.0.1',
    ...forbidden.map(name=>'https://'+name+'.'+suffix)])
    assert.equal((await api('/',{},url)).status,403,url)
  for(const path of ['/session','/auth/callback','/?token=abc','/cdn-cgi/access','/%5Ffoldmark/release',release,
    '/?id=1&id=2','/?page=a','/bad%zz','/mail@example.org','/foldmark-status.json','/foldmark-status.json?challenge=oops',
    challenge+'&redirect=1','/?page=2#token'])
    assert.equal((await api(path)).status,403,path)
  assert.equal(fetches.mock.callCount(),0)
})

test('Only a signed JSON release can be sent to the release path',async t=>{
  const fetches=t.mock.method(globalThis,'fetch',async()=>new Response('unexpected'))
  for(const [path,init] of [['/',post()],[release+'?page=1',post()],[release,{method:'DELETE'}],
    [release,post({'X-Foldmark-Signature':'not a signature'})],[release,post({'Content-Type':'text/plain'})],
    [release,post({},null)]])assert.equal((await api(path,init)).status,403)
  assert.equal((await api(release,post({'Content-Length':'13500001'}))).status,413)
  assert.equal(fetches.mock.callCount(),0)
})

test('A real owner Worker verifies HMAC and returns the installed page through public transport',async t=>{
  const DB=makeDB(),secret=randomBytes(32).toString('hex'),id=randomUUID()
  t.after(DB.close)
  const env={DB,FOLDMARK_CODE:id+'.'+secret}
  const sign=text=>createHmac('sha256',createHash('sha256').update(secret).digest('hex')).update(text).digest('hex')
  const attempts=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    attempts.push(url)
    const req=new Request(url,init)
    if(req.method==='POST')assert.deepEqual([...req.headers.keys()],['content-type','user-agent','x-foldmark-signature'])
    assert.match(req.headers.get('user-agent'),/^Foldmark\/1\.0 /)
    assert.equal(req.credentials,'omit')
    assert.equal(req.redirect,'manual')
    return website.fetch(req,env)
  })
  const marker=await (await api(challenge)).json()
  assert.deepEqual(marker,{release:null,signature:sign('check\n'+host+'\n'+hash+'\n')})
  const revision=randomUUID()
  const content='<!doctype html><html><body>Welcome</body></html>'
  const payload=JSON.stringify({id,host,release:revision,previous:null,expires:Date.now()+60000,
    files:[{path:'index.html',body:Buffer.from(content).toString('base64')}]})
  assert.equal((await api(release,post({},payload))).status,403)
  assert.equal((await api(release,post({'X-Foldmark-Signature':sign(payload)},payload))).status,200)
  assert.equal((await api('/')).status,200)
  assert.equal(await (await api('/')).text(),content)
  assert.deepEqual(await (await api(challenge)).json(),{release:revision,signature:sign('check\n'+host+'\n'+hash+'\n'+revision)})
  assert.equal(attempts.length,6)
})
