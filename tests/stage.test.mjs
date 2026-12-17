import test from 'node:test'
import assert from 'node:assert/strict'
import {makeDB} from './d1.mjs'
import {orgAction} from '../worker/orgdata.mjs'
import {digest,randomToken,sessionTables} from '../worker/signin.mjs'
import {readStage,stageAction} from '../worker/stage.mjs'

const owner='editor@orchard.org', member='coach@orchard.org', outsider='editor@garden.org'
const denied={status:403}, stale={status:409}
async function fixture(t) {
  const db=makeDB()
  t.after(db.close)
  await sessionTables(db)
  async function provision(email,host) {
    await orgAction(db,email,false,'apply',{name:host,url:host,team:true})
    const me=()=>orgAction(db,email,false,'me')
    const grant=(await me()).requests[0].id
    const decide=decision=>orgAction(db,'css@reviewer.org',true,'decide',{decision,id:grant,team:true})
    await decide('approve')
    const id=(await me()).organizations[0].id
    const session=await digest(randomToken())
    db.db.prepare('INSERT INTO fmorg_sessions VALUES(?,?,?)').run(session,email,Date.now()+8*3600000)
    const api=(action,data={},as=email)=>stageAction(db,as,action,{...data,id},session)
    const save=(version,html)=>orgAction(db,email,false,'save',{version,id,project:{
      format:'foldmark-layout-1',pages:[{url:'https://'+host+'/',html}]
    }})
    const publish=(version,expected=null)=>api('stagePublish',{version,expected})
    const pass=async()=>({id,guest:false,...await api('stagePass')})
    const guest=async expected=>({id,guest:true,token:(await api('stageGuest',{expected})).token})
    const load=()=>orgAction(db,email,false,'load',{id})
    return {db,id,session,save,load,publish,pass,guest,api,decide}
  }
  return {...await provision(owner,'orchard.org'),another:()=>provision(outsider,'garden.org')}
}

test('Publishing copies exactly the saved team draft. Private previews follow the selected snapshot, never unsaved changes',async t=>{
  const {db,id,api,pass,save,publish,load}=await fixture(t)
  assert.deepEqual(await api('stageStatus'),{current:null,versions:[],guest:null})
  await assert.rejects(pass(),{status:404})
  await assert.rejects(publish(0),{status:400})
  await assert.rejects(publish(1),stale)
  await save(0,'🍎'.repeat(400000))
  const original=await load()
  const first=await api('stagePublish',{version:1,expected:null,project:{pages:[{html:'not saved'}]}},member)
  assert.equal(first.versions.length,1)
  assert.equal(first.versions[0].id,first.current)
  assert.ok(Date.parse(first.versions[0].createdAt))
  const team=await pass()
  const view=await readStage(db,team)
  assert.deepEqual(view,{id,name:'orchard.org',version:1,createdAt:first.versions[0].createdAt,
    snapshot:first.current,project:original.project})
  assert.equal('project' in await readStage(db,{...team,known:first.current}),false)
  await save(1,'draft two')
  assert.deepEqual(await readStage(db,team),view)
  await assert.rejects(publish(1,first.current),stale)
  await assert.rejects(publish(2),stale)
  await assert.rejects(api('stagePublish',{version:2}),{status:400})
  assert.deepEqual(await api('stageStatus'),first)
  const second=await publish(2,first.current)
  assert.equal((await readStage(db,{...team,known:first.current})).project.pages[0].html,'draft two')
  await assert.rejects(api('stageOff',{expected:first.current}),stale)
  await assert.rejects(api('stageGuest',{expected:first.current}),stale)
  const rolled=await api('stageRollback',{target:first.current,expected:second.current})
  assert.equal(rolled.current,first.current)
  assert.deepEqual(await readStage(db,team),view)
  assert.equal((await load()).version,2)
  assert.equal((await load()).project.pages[0].html,'draft two')
})

test('Cross-site passes, grants, stale sessions and cross-site rollbacks cannot expose another workspace',async t=>{
  const {db,id,api,save,publish,guest,pass,another}=await fixture(t)
  const other=await another()
  await save(0,'Orchard')
  await other.save(0,'Garden')
  const a=await publish(1), b=await other.publish(1)
  for (const action of ['stageStatus','stagePublish','stagePass','stageGuest','stageRollback','stageRevoke','stageOff']) {
    await assert.rejects(api(action,{expected:a.current,target:b.current,version:1},outsider),denied)
  }
  await assert.rejects(api('stageRollback',{expected:a.current,target:b.current}),stale)
  await assert.rejects(stageAction(db,owner,'stagePass',{id},other.session),{status:404})
  const team=await pass(), publicLink=await guest(a.current)
  for (const p of [team,publicLink]) {
    await assert.rejects(readStage(db,{...p,id:other.id}),denied)
    await assert.rejects(readStage(db,{...p,guest:!p.guest}),denied)
    await assert.rejects(readStage(db,{...p,token:randomToken()}),denied)
    await assert.rejects(readStage(db,{...p,token:null}),denied)
    await assert.rejects(readStage(db,{...p,token:[p.token]}),denied)
    assert.equal((await readStage(db,p)).name,'orchard.org')
  }
  assert.equal((await readStage(db,await other.pass())).name,'garden.org')
  assert.equal(JSON.stringify(await api('stageStatus')).includes(publicLink.token),false)
})

test('A guest link lasts seven days at most. Rotation, revocation, switching version and stopping the preview invalidate it',async t=>{
  const {db,api,save,publish,guest,pass}=await fixture(t)
  await save(0,'one')
  const {current}=await publish(1)
  const team=await pass()
  const before=Date.now(), link=await guest(current)
  const status=await api('stageStatus')
  assert.equal(status.guest.version,1)
  assert.ok(status.guest.expires>=before+7*86400000 && status.guest.expires<=Date.now()+7*86400000)
  const replaced=await guest(current)
  await assert.rejects(readStage(db,link),denied)
  assert.equal((await readStage(db,replaced)).snapshot,current)
  db.db.exec('UPDATE fmstage_state SET expires=0')
  await assert.rejects(readStage(db,replaced),denied)
  assert.equal((await api('stageStatus')).guest,null)
  const revoked=await guest(current)
  await api('stageRevoke',{expected:current})
  await assert.rejects(readStage(db,revoked),denied)
  const old=await guest(current)
  await save(1,'two')
  assert.equal((await readStage(db,old)).version,1)
  const next=await publish(2,current)
  await assert.rejects(readStage(db,old),denied)
  const temp=await guest(next.current)
  await api('stageRollback',{expected:next.current,target:current})
  await assert.rejects(readStage(db,temp),denied)
  await assert.rejects(readStage(db,old),denied)
  const last=await guest(current)
  const off=await api('stageOff',{expected:current})
  assert.equal(off.current,null)
  assert.equal(off.guest,null)
  await assert.rejects(readStage(db,team),denied)
  await assert.rejects(readStage(db,last),denied)
  await assert.rejects(pass(),{status:404})
  await api('stageRollback',{expected:null,target:current})
  await assert.rejects(readStage(db,last),denied)
})

test('Private passes require an active session at every read. Both types require their issuer’s continued membership',async t=>{
  const {db,save,publish,guest,pass,decide,session}=await fixture(t)
  await save(0,'members')
  const {current}=await publish(1)
  const team=await pass(), link=await guest(current)
  const entry=db.db.prepare('SELECT hash,expires FROM fmstage_passes').get()
  assert.equal(entry.hash,await digest(team.token))
  assert.ok(entry.expires<=Date.now()+4*3600000)
  assert.equal(db.db.prepare('SELECT guestHash FROM fmstage_state').get().guestHash,await digest(link.token))
  db.db.exec('UPDATE fmstage_passes SET expires=0')
  await assert.rejects(readStage(db,team),denied)
  const second=await pass()
  db.db.prepare('UPDATE fmorg_sessions SET expires=0 WHERE hash=?').run(session)
  await assert.rejects(readStage(db,second),denied)
  db.db.prepare('UPDATE fmorg_sessions SET expires=? WHERE hash=?').run(Date.now()+3600000,session)
  const third=await pass()
  await decide('suspend')
  await assert.rejects(readStage(db,{...third,known:current}),denied)
  await assert.rejects(readStage(db,{...link,known:current}),denied)
  await decide('restore')
  const signedIn=await pass(), external=await guest(current)
  db.db.prepare('DELETE FROM fmorg_sessions WHERE hash=?').run(session)
  await assert.rejects(readStage(db,signedIn),denied)
  assert.equal((await readStage(db,external)).version,1)
})

test('Only five snapshots and their chunks remain. A suspension before publication cannot overwrite the previous snapshot',async t=>{
  const {db,save,api,publish,decide}=await fixture(t)
  let expected=null, oldest
  for (let i=0;i<7;i++) {
    await save(i,'revision '+i)
    expected=(await publish(i+1,expected)).current
    if (!i) oldest=expected
  }
  assert.deepEqual((await api('stageStatus')).versions.map(v=>v.version),[7,6,5,4,3])
  assert.equal(db.db.prepare('SELECT count(*) n FROM fmstage_files').get().n,5)
  await assert.rejects(api('stageRollback',{expected,target:oldest}),stale)
  await save(7,'new draft')
  const batch=db.batch
  db.batch=async queries=>{
    if (queries[0].sql.startsWith('INSERT INTO fmstage_versions')) {
      db.batch=batch
      await decide('suspend')
    }
    return batch(queries)
  }
  await assert.rejects(publish(8,expected),stale)
  await decide('restore')
  assert.equal((await api('stageStatus')).current,expected)
  assert.equal(db.db.prepare('SELECT count(*) n FROM fmstage_files').get().n,5)
})
