import test from 'node:test'
import assert from 'node:assert/strict'
import {strToU8,zipSync} from 'fflate'
import {makeDB} from './d1.mjs'
import {orgAction} from '../worker/orgdata.mjs'
import {stageAction} from '../worker/stage.mjs'
import {handleDelivery} from '../worker/pages.mjs'
import site from '../launch/site.js'

const owner='owner@garden.org'
const domain='www.garden.org', home='https://'+domain+'/'
const host='garden-site.independent-account.workers.dev'

// Exercise both real Workers with independent in-memory D1 databases. Only
// the network is simulated. The CSS-only binding is present, as in production.
async function fixture(t){
  const db=makeDB(),account={DB:makeDB()}
  t.after(db.close)
  t.after(account.DB.close)
  const org=(action,data)=>orgAction(db,owner,false,action,data)
  await org('apply',{name:'Garden',url:home,team:false})
  const [request]=(await org('me')).requests
  await orgAction(db,'reviewer@css.org',true,'decide',{id:request.id,decision:'approve',team:false})
  const [{id}]=(await org('me')).organizations
  const binding={fetch:t.mock.fn(()=>new Response(null,{status:503}))}
  t.after(()=>assert.equal(binding.fetch.mock.callCount(),0))
  const call=(action,data={})=>handleDelivery(db,owner,{action,id,...data},binding)
  const setup=await call('deliveryStart')
  account.FOLDMARK_CODE=setup.code
  const route={domain:req=>site.fetch(req,account)}
  const requests=[]
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    const req=new Request(url,init)
    requests.push(req)
    if(new URL(url).hostname===host)return site.fetch(req,account)
    if(new URL(url).hostname===domain)return route.domain(req)
    throw Error('Unexpected request')
  })
  await call('deliveryFinish',{proof:setup.proof,host})
  let expected=null
  async function publish(version,previous=null,domainReady=true){
    const html=`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none';"><meta name="robots" content="noindex,nofollow"></head><body>Workshop ${version}</body></html>`
    await org('save',{id,version:version-1,project:{format:'foldmark-layout-1',pages:[{url:home,html}]}})
    expected=(await stageAction(db,owner,'stagePublish',{id,version,expected})).current
    const archive=Buffer.from(zipSync({'index.html':strToU8(html)})).toString('base64')
    const status=await call('deliveryPublish',{host,previous,expected,archive})
    assert.equal(status.deployed,status.release.id)
    assert.equal(status.domainReady,domainReady,'domain status in the publish response')
    return status.release.id
  }
  return {account,call,publish,requests,route}
}

test('Independent hosting uses public requests, verifies the release on the approved domain and supports rollback',async t=>{
  const {account,call,publish,requests}=await fixture(t)
  const first=await publish(1)
  const second=await publish(2,first)
  const read=async()=> (await site.fetch(new Request(home),account)).text()
  assert.match(await read(),/Workshop 2/)
  const check=async release=>{
    const status=await call('deliveryStatus')
    assert.equal(status.customDomain,domain)
    assert.equal(status.deployed,release)
    assert.equal(status.domainReady,true)
  }
  await check(second)
  const restored=await call('deliveryRollback',{host,previous:second})
  assert.equal(restored.domainReady,true,'domain status in the rollback response')
  await check(first)
  assert.match(await read(),/Workshop 1/)
  assert.equal(requests.filter(req=>req.method==='POST').length,3)
  for(const req of requests){
    const url=new URL(req.url)
    assert.equal(url.protocol,'https:')
    assert.equal(req.redirect,'manual')
    assert.equal(req.credentials,'omit')
    assert.equal(req.headers.has('authorization')||req.headers.has('cookie'),false)
    if(req.method==='POST'){
      assert.equal(req.url,'https://'+host+'/_foldmark/release')
      assert.match(req.headers.get('x-foldmark-signature'),/^[a-f0-9]{64}$/)
    }else{
      assert.ok([host,domain].includes(url.hostname))
      assert.equal(url.pathname,'/foldmark-status.json')
      assert.match(url.search,/^\?challenge=[a-f0-9]{64}$/)
      assert.equal(req.headers.has('x-foldmark-signature'),false)
      assert.equal(req.body,null)
    }
  }
})

test('A release on the Worker does not imply the approved hostname is already serving it',async t=>{
  const {call,publish,route}=await fixture(t)
  const first=await publish(1)
  const current=route.domain
  route.domain=()=>new Response('Previous host',{status:404})
  const second=await publish(2,first,false)
  const retry=await call('deliveryRetry',{host,previous:second})
  assert.equal(retry.domainReady,false)
  route.domain=current
  const confirmed=await call('deliveryRetry',{host,previous:second})
  assert.equal(confirmed.domainReady,true)
  assert.equal(confirmed.deployed,second)
})

test('Redirects, wrong host, wrong key, replayed challenge and signed stale release cannot confirm a custom domain',async t=>{
  const {account,call,publish,requests,route}=await fixture(t)
  const first=await publish(1)
  const second=await publish(2,first)
  const honest=route.domain
  let cached
  route.domain=async req=>{
    cached=await (await honest(req)).json()
    return Response.json(cached)
  }
  assert.equal((await call('deliveryStatus')).domainReady,true)
  assert.equal(cached.release,second)
  const old={DB:makeDB(),FOLDMARK_CODE:account.FOLDMARK_CODE}
  t.after(old.DB.close)
  await site.fetch(new Request(home),old)
  old.DB.db.prepare('UPDATE fm_live SET release=? WHERE id=1').run(first)
  const wrongCode=account.FOLDMARK_CODE.split('.')[0]+'.'+'1'.repeat(64)
  for(const [name,respond] of Object.entries({
    redirect:req=>Response.redirect(req.url.replace(domain,host),301),
    wrongHost:req=>honest(new Request(req.url.replace(domain,host))),
    wrongKey:req=>site.fetch(req,{...account,FOLDMARK_CODE:wrongCode}),
    replay:()=>Response.json(cached),
    stale:req=>site.fetch(req,old),
    offline:()=>{throw Error('DNS unavailable')},
  })){
    let response
    route.domain=async req=>{
      response=await respond(req)
      return response
    }
    const before=requests.length
    const status=await call('deliveryStatus')
    assert.equal(status.deployed,second,name)
    assert.equal(status.domainReady,false,name)
    assert.equal(response?.status,name==='offline'?undefined:name==='redirect'?301:200,name)
    assert.equal(requests.length-before,2,name)
  }
  route.domain=honest
  assert.equal((await call('deliveryStatus')).domainReady,true)
})
