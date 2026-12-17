import test from 'node:test'
import assert from 'node:assert/strict'
import {makeDB} from './d1.mjs'
import {orgAction} from '../worker/orgdata.mjs'
import {digest,randomToken} from '../worker/signin.mjs'
import {stageAction} from '../worker/stage.mjs'
import {deliveryAction,deliveryProof,readDelivery} from '../worker/delivery.mjs'

const owner='editor@orchard.org',staff='coach@orchard.org',outsider='editor@garden.org'
const host='orchard.pages.dev',hook='https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/fixture'
const denied={status:403}, stale={status:409}
const b64=text=>Buffer.from(text).toString('base64')

async function fixture(t) {
  const db=makeDB()
  t.after(db.close)
  async function provision(email,domain,team=true) {
    const org=(action,data)=>orgAction(db,email,false,action,data)
    await org('apply',{name:domain,url:domain,team})
    const grant=(await org('me')).requests[0].id
    const decide=decision=>orgAction(db,'css@reviewer.org',true,'decide',{id:grant,decision,team})
    await decide('approve')
    const id=(await org('me')).organizations[0].id
    const api=(action,data={},as=email)=>deliveryAction(db,as,action,{...data,id})
    const view=as=>api('deliveryStatus',{},as)
    const setup=()=>api('deliverySetup')
    const configure=(proof,publishers=[],as=email)=>api('deliveryConnect',{host,hook,proof,publishers},as)
    const stage=async(version,expected=null)=>{
      await org('save',{id,version:version-1,project:{format:'foldmark-layout-1',
        pages:[{url:'https://'+domain+'/',html:'Private preview '+version}]}})
      return (await stageAction(db,email,'stagePublish',{id,version,expected})).current
    }
    const build=key=>readDelivery(db,id,key)
    return {db,id,api,view,setup,configure,stage,build,decide}
  }
  return {...await provision(owner,'orchard.org'),provision}
}

test('Setup is restricted to direct applicants and then to the owner. Build keys are hashed, scoped and revocable',async t=>{
  const {db,id,api,view,setup,configure,build,provision}=await fixture(t)
  const another=await provision(outsider,'garden.org')
  const peer=await provision('helper@another.org','orchard.org',false)
  assert.equal(peer.id,id)
  assert.equal(await deliveryProof(db,id),null)
  assert.deepEqual(await view(),{canManage:true,canPublish:false,connected:false,setup:false,host:null,
    publishers:[],release:null,prior:null,proof:null})
  assert.equal((await view(staff)).canManage,false)
  await assert.rejects(api('deliverySetup',{},staff),denied)
  await assert.rejects(view(outsider),denied)
  const first=await setup()
  assert.match(first.key,/^[a-f0-9]{64}$/)
  assert.equal(first.proof,await digest('foldmark-check:'+id+':'+first.key))
  assert.equal(await deliveryProof(db,id),first.proof)
  assert.equal(db.db.prepare('SELECT keyHash FROM fmdelivery_connections').get().keyHash,await digest(first.key))
  assert.deepEqual(await build(first.key),{id,proof:first.proof,release:null,archive:null})
  assert.ok(!JSON.stringify(await view()).includes(first.key))
  assert.equal((await peer.view()).canManage,false)
  await assert.rejects(peer.setup(),denied)
  await assert.rejects(peer.configure(first.proof),denied)
  const {proof,key}=await setup()
  assert.notEqual(proof,first.proof)
  for (const bad of [first.key,proof,await randomToken(),null,[key]]) await assert.rejects(build(bad),denied)
  await assert.rejects(configure(first.proof),stale)
  const other=await another.setup()
  await assert.rejects(build(other.key),denied)
  await assert.rejects(another.build(key),denied)
  const connected=await configure(proof,[staff,owner,staff])
  assert.deepEqual(connected.publishers,[owner,staff])
  assert.equal(connected.canPublish,true)
  assert.equal(connected.connected,true)
  assert.equal(connected.host,host)
  assert.ok(!JSON.stringify(connected).includes(hook))
  await assert.rejects(setup(),stale)
  assert.equal((await view(staff)).canPublish,true)
  assert.deepEqual((await view(staff)).publishers,[])
  assert.equal((await view(staff)).proof,null)
  const editors=Array.from({length:20},(_,i)=>'staff'+i+'@orchard.org')
  assert.equal((await configure(proof,editors)).publishers.length,21)
  await assert.rejects(configure(proof,[...editors,staff]),{status:400})
  await assert.rejects(api('deliveryDisconnect',{proof},staff),denied)
  await assert.rejects(api('deliveryDisconnect',{proof:first.proof}),stale)
  await api('deliveryDisconnect',{proof})
  assert.equal(await deliveryProof(db,id),null)
  await assert.rejects(build(key),denied)
  assert.equal((await another.build(other.key)).proof,other.proof)
})

test('Publishing and reading are independent of draft saves, staging changes, stale connections and other websites',async t=>{
  const {db,id,api,setup,configure,stage,build,provision,view}=await fixture(t)
  const {key,proof}=await setup()
  await configure(proof,[staff,outsider])
  const expected=await stage(1)
  const archived=b64('abc'.repeat(300000))
  const request={host,proof,expected,previous:null,archive:archived}
  const publish=(data={},as=owner)=>api('deliveryPublish',{...request,...data},as)
  const another=await provision(outsider,'garden.org')
  const otherStage=await another.stage(1)
  await assert.rejects(api('deliverySource',{expected},outsider),denied)
  await assert.rejects(publish({},outsider),denied)
  await assert.rejects(publish({},'volunteer@orchard.org'),denied)
  await assert.rejects(api('deliverySource',{expected},'volunteer@orchard.org'),denied)
  await assert.rejects(api('deliverySource',{expected:otherStage}),stale)
  await assert.rejects(publish({expected:otherStage}),stale)
  await assert.rejects(publish({archive:'A'.repeat(12000001)}),{status:413})
  await assert.rejects(publish({host:'unrelated.pages.dev'}),stale)
  await assert.rejects(publish({proof:randomToken()}),stale)
  const src=await api('deliverySource',{expected},staff)
  assert.equal(src.snapshot,expected)
  assert.equal(src.version,1)
  assert.equal(src.project.pages[0].html,'Private preview 1')
  assert.equal((await build(key)).release,null)
  const {status,hook:toCall}=await publish({},staff)
  assert.equal(toCall,hook)
  assert.equal(status.proof,null)
  assert.deepEqual(status.publishers,[])
  assert.equal(status.release.version,1)
  assert.equal(status.prior,null)
  assert.ok(Date.parse(status.release.createdAt))
  assert.deepEqual(await build(key),{id,proof,release:status.release,archive:archived})
  assert.ok(db.db.prepare('SELECT count(*) AS n FROM fmdelivery_files').get().n>1)
  await assert.rejects(publish(),stale)
  const previous=status.release.id
  await assert.rejects(api('deliveryRollback',{previous,host,proof}),stale)
  let selected=expected
  for (let i=2;i<=7;i++) selected=await stage(i,selected)
  await assert.rejects(publish({previous}),stale)
  assert.equal((await build(key)).archive,archived)
  assert.equal((await view()).release.id,previous)
  const next=await publish({previous,expected:selected,archive:b64('current')})
  assert.equal(next.status.release.version,7)
  assert.equal(next.status.prior.id,previous)
  assert.equal((await build(key)).archive,b64('current'))
  await assert.rejects(publish({previous,expected:selected}),stale)
  await api('deliveryDisconnect',{proof})
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM fmdelivery_files').get().n,0)
  await assert.rejects(build(key),denied)
  const replacement=await setup()
  assert.equal((await build(replacement.key)).release,null)
})

test('Rollback swaps the last two releases. Retry leaves both intact and rechecks the verified host and proof',async t=>{
  const {db,api,setup,configure,stage,build}=await fixture(t)
  const {key,proof}=await setup()
  await configure(proof,[staff])
  let expected=null,previous=null
  for (let i=1;i<=3;i++) {
    expected=await stage(i,expected)
    const {status}=await api('deliveryPublish',{proof,host,expected,previous,archive:b64('release '+i)})
    previous=status.release.id
  }
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM fmdelivery_files').get().n,2)
  for (const action of ['deliveryRetry','deliveryRollback']) {
    for (const bad of [{previous:crypto.randomUUID()},{proof:randomToken()},{host:'other.pages.dev'}])
      await assert.rejects(api(action,{host,proof,previous,...bad}),stale)
  }
  const retry=await api('deliveryRetry',{host,proof,previous},staff)
  assert.equal(retry.hook,hook)
  assert.equal(retry.status.release.id,previous)
  assert.equal(retry.status.prior.version,2)
  const rollback=await api('deliveryRollback',{host,proof,previous},staff)
  assert.equal(rollback.hook,hook)
  assert.equal(rollback.status.release.version,2)
  assert.equal(rollback.status.prior.version,3)
  assert.equal((await build(key)).archive,b64('release 2'))
  await assert.rejects(api('deliveryRetry',{host,proof,previous},staff),stale)
  const back={host,proof,previous:rollback.status.release.id}
  await configure(proof,[])
  await assert.rejects(api('deliveryRollback',back,staff),denied)
  await assert.rejects(api('deliveryRetry',back,staff),denied)
  await api('deliveryRollback',back)
  assert.equal((await build(key)).archive,b64('release 3'))
})

test('A suspension during a publish leaves the last archive untouched and stops subsequent workspace writes',async t=>{
  const {db,api,setup,configure,stage,build,decide}=await fixture(t)
  const {key,proof}=await setup()
  await configure(proof,[staff])
  const expected=await stage(1)
  const data={expected,host,proof,previous:null,archive:b64('approved release')}
  const first=await api('deliveryPublish',data)
  const batch=db.batch
  db.batch=async queries=>{
    if (queries[0].sql.startsWith('INSERT INTO fmdelivery_releases')) {
      db.batch=batch
      await decide('suspend')
    }
    return batch(queries)
  }
  const previous=first.status.release.id
  await assert.rejects(api('deliveryPublish',{...data,previous,archive:b64('revoked release')},staff),stale)
  assert.equal((await build(key)).archive,data.archive)
  assert.equal(db.db.prepare('SELECT count(*) n FROM fmdelivery_releases').get().n,1)
  await assert.rejects(api('deliveryRetry',{host,proof,previous}),denied)
  await assert.rejects(api('deliveryDisconnect',{proof}),denied)
})
