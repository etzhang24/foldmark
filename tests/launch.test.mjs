import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto'
import worker from '../launch/site.js'
import {makeDB} from './d1.mjs'

const host='nonprofit.example.workers.dev'
const domain='www.nonprofit.example'
const key=()=>randomBytes(32).toString('hex')
const file=(path,text)=>({path,body:Buffer.from(text).toString('base64')})
function setup(t){
  const id=randomUUID(),secret=key(),DB=makeDB()
  t.after(()=>DB.close())
  const env={DB,FOLDMARK_CODE:id+'.'+secret}
  const sign=text=>createHmac('sha256',createHash('sha256').update(secret).digest('hex')).update(text).digest('hex')
  const request=(path='/',options={},at=host,ctx)=>worker.fetch(new Request('https://'+at+path,options),env,ctx)
  const content=(overrides={})=>({id,host,release:randomUUID(),previous:null,expires:Date.now()+60000,files:[file('index.html','Hello')],...overrides})
  const publish=(data,at=host,body=JSON.stringify(data),signature=sign(body))=>
    request('/_foldmark/release',{method:'POST',headers:{'X-Foldmark-Signature':signature},body},at)
  return {env,content,publish,sign,request,id}
}

test('setup page registers only the canonical Worker address and signs status checks',async t=>{
  const {env,id,request,sign}=setup(t)
  const calls=[],work=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{calls.push({url,init});return new Response('ok')})
  const ctx={waitUntil:p=>work.push(p)}
  const page=await request('/',{},host,ctx)
  const html=await page.text()
  assert.equal(page.status,200)
  assert.ok(html.includes(host)&&html.includes('Return to Foldmark')&&!html.includes(env.FOLDMARK_CODE))
  assert.match(html,/original tab/)
  await request('/',{method:'HEAD'},host,ctx)
  await request('/',{},domain,ctx)
  await Promise.all(work)
  assert.equal(calls.length,1)
  const [{url,init}]=calls
  assert.equal(url,'https://foldmark-reader.columbia-software-solutions.workers.dev/api/locate')
  assert.equal(init.method,'POST')
  assert.equal(init.redirect,'manual')
  assert.deepEqual(JSON.parse(init.body),{id,host,signature:sign('locate\n'+id+'\n'+host)})
  const challenge=key()
  assert.deepEqual(await (await request('/foldmark-status.json?challenge='+challenge)).json(),{release:null,signature:sign('check\n'+host+'\n'+challenge+'\n')})
  assert.equal((await request('/foldmark-status.json?challenge=bad')).status,404)
})

test('publishing validates signature before JSON, site, address, expiry and file paths',async t=>{
  const {content,publish,env}=setup(t)
  assert.equal((await publish(null,host,'{',key())).status,403)
  assert.equal((await publish(null,host,'{')).status,400)
  for(const data of [{id:randomUUID()},{host:domain},{expires:1},{expires:Date.now()+240000},{previous:undefined},
    {files:[]},{files:[file('index.html','test'),file('index.html','two')]},{files:[file('index.html','test'),file('assets/2.js','test')]},
    {files:[file('../index.html','test')]},{files:[{path:'index.html',body:'a=== '}]}]){
    assert.equal((await publish(content(data))).status,400)
  }
  assert.equal((await publish(content({host:domain}),domain)).status,404)
  delete env.FOLDMARK_CODE
  assert.equal((await publish(content())).status,403)
})

test('large files, custom domain, redirects and HEAD survive removal of the publishing secret',async t=>{
  const {env,request,publish,content,sign}=setup(t)
  const image=randomBytes(1400000)
  const data=content({files:[file('index.html','Home'),file('about/team/index.html','Team'),file('assets/1.png',image)]})
  assert.deepEqual(await (await publish(data)).json(),{release:data.release})
  const challenge=key()
  assert.deepEqual(await (await request('/foldmark-status.json?challenge='+challenge,{},domain)).json(),
    {release:data.release,signature:sign('check\n'+domain+'\n'+challenge+'\n'+data.release)})
  delete env.FOLDMARK_CODE
  assert.equal((await publish(content({previous:data.release}))).status,403)
  assert.equal((await request('/foldmark-status.json?challenge='+challenge)).status,403)
  assert.equal(await (await request('/',{},domain)).text(),'Home')
  const redirect=await request('/about/team?x=1',{},domain)
  assert.equal(redirect.status,308)
  assert.equal(redirect.headers.get('location'),'https://'+domain+'/about/team/?x=1')
  const team=await request('/about/team/')
  assert.equal(await team.text(),'Team')
  assert.match(team.headers.get('content-security-policy'),/form-action 'none'/)
  assert.match(team.headers.get('content-security-policy'),/script-src 'none'/)
  assert.equal(team.headers.get('x-content-type-options'),'nosniff')
  const item=await request('/assets/1.png')
  assert.equal(item.headers.get('content-type'),'image/png')
  assert.deepEqual(Buffer.from(await item.arrayBuffer()),image)
  assert.equal((await request('/assets/1.png',{method:'HEAD'})).body,null)
  assert.equal((await request('/private')).status,404)
})

test('failed transaction, stale publish and replay after rollback keep all prior content intact',async t=>{
  const {env,request,content,publish}=setup(t)
  const a=content(),b=content({previous:a.release,files:[file('index.html','New')]})
  assert.equal((await publish(a)).status,200)
  env.DB.db.exec("CREATE TRIGGER fail BEFORE INSERT ON fm_public BEGIN SELECT RAISE(ABORT, 'simulate failure'); END")
  assert.equal((await publish(b)).status,503)
  assert.equal(await (await request()).text(),'Hello')
  env.DB.db.exec('DROP TRIGGER fail')
  assert.equal((await publish(b)).status,200)
  assert.equal((await publish(content({previous:a.release}))).status,409)
  assert.equal(await (await request()).text(),'New')
  assert.equal((await publish({...a,previous:b.release})).status,200)
  assert.equal((await publish(b)).status,409)
  assert.equal(await (await request()).text(),'Hello')
})

test('database belongs to the first published site even across connection code changes',async t=>{
  const original=setup(t),other=setup(t)
  const live=original.content()
  assert.equal((await original.publish(live)).status,200)
  other.env.DB=original.env.DB
  assert.equal((await other.request('/foldmark-status.json?challenge='+key())).status,409)
  const overwrite=other.content({previous:live.release,files:[file('index.html','Other')]})
  assert.equal((await other.publish(overwrite)).status,409)
  assert.equal(await (await original.request()).text(),'Hello')
  original.env.FOLDMARK_CODE=original.id+'.'+key()
  assert.equal((await original.request('/foldmark-status.json?challenge='+key())).status,200)
})
