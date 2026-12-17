import test from 'node:test'
import assert from 'node:assert/strict'
import { makeDB } from './d1.mjs'
import { setupOrg, orgAction, authorizedOrg } from '../worker/orgdata.mjs'

const admin = 'css@reviewer.org'
const alice = 'alice@community.org'
const bob = 'bob@community.org'
const eve = 'eve@unrelated.org'
const application = {name:'Community Food Bank',url:'www.community.org',note:'Program coordinator',team:true}
function project(html='<h1>Food pantry</h1>') {
  return {format:'foldmark-layout-1',pages:[
    {url:'https://community.org/',html,rendered:false},
    {url:'https://www.community.org/volunteer/',html:'<h1>Join</h1>',rendered:true},
  ]}
}
function fixture(t) {
  const db = makeDB()
  t.after(db.close)
  const api = (email,action,data) => orgAction(db,email,email===admin,action,data)
  const me = email => api(email,'me')
  const decide = (id,decision,team=true) => api(admin,'decide',{id,decision,team})
  const apply = async (email,values={}) => {
    const before = (await me(email)).requests.map(r=>r.id)
    await api(email,'apply',{...application,...values})
    return (await me(email)).requests.find(r=>!before.includes(r.id)).id
  }
  const provision = async (email=alice,values={},team=true) => {
    const request = await apply(email,values)
    await decide(request,'approve',team)
    const org = (await me(email)).organizations[0]
    return {request,id:org.id}
  }
  const save = (email,id,version,value=project()) => api(email,'save',{id,version,project:value})
  const load = (email,id) => api(email,'load',{id})
  return {db,api,me,apply,decide,provision,save,load}
}

test('Open application never grants privileges and pending requests are visible only to their owners and CSS',async t=>{
  const {db,api,me,apply,decide} = fixture(t)
  await Promise.all([setupOrg(db),setupOrg(db)])
  const id = await apply(alice,{email:admin,isAdmin:true,status:'approved',domain:'evil.org',name:'  Community Food Bank  ',url:'HTTP://WWW.COMMUNITY.ORG/'})
  const who = await me(alice.toUpperCase())
  assert.equal(who.admin,false)
  assert.equal(who.requests[0].domain,'community.org')
  assert.equal(who.requests[0].url,'https://www.community.org/')
  assert.equal(who.requests[0].status,'pending')
  assert.equal(who.requests[0].name,'Community Food Bank')
  assert.deepEqual(who.organizations,[])
  assert.deepEqual((await me(bob)).requests,[])
  assert.deepEqual((await me(bob)).organizations,[])
  assert.equal((await api(admin,'applications')).applications[0].email,alice)
  await assert.rejects(api(alice,'applications',{admin:true}),{status:403})
  await assert.rejects(orgAction(db,alice,'true','applications'),{status:403})
  await assert.rejects(api(alice,'decide',{id,decision:'approve',admin:true}),{status:403})
  await assert.rejects(authorizedOrg(db,alice,id),{status:403})
  await assert.rejects(apply(alice,{url:'community.org'}),{status:409})
  await assert.rejects(decide(id,'restore'),{status:409})
  await decide(id,'decline')
  await assert.rejects(decide(id,'approve'),{status:409})
  assert.equal((await me(alice)).requests[0].status,'declined')
  assert.notEqual(await apply(alice),id)
})

test('Approval permits an exact domain and rejects other domains, mail subdomains and unassigned reviewers',async t=>{
  const {db,me,provision,load,save} = fixture(t)
  const {request,id} = await provision()
  assert.notEqual(request,id)
  const site = await authorizedOrg(db,bob,id)
  assert.equal(site.domain,'community.org')
  assert.deepEqual(site,(await me(bob)).organizations[0])
  assert.equal(site.version,0)
  assert.equal(site.updatedAt,null)
  assert.deepEqual(await load(bob,id),{version:0,updatedAt:null,project:null})
  for (const email of [admin,eve,'a@staff.community.org','a@community.org.evil.net','a@notcommunity.org']) {
    assert.deepEqual((await me(email)).organizations,[])
    await assert.rejects(authorizedOrg(db,email,id),{status:403})
    await assert.rejects(load(email,id),{status:403})
    await assert.rejects(save(email,id,0),{status:403})
  }
  await assert.rejects(authorizedOrg(db,bob,request),{status:403})
})

test('Shared mail providers and individual approvals never authorize an entire email provider',async t=>{
  const {me,provision,save,load} = fixture(t)
  const {id} = await provision('first@gmail.com')
  assert.equal((await me('first@gmail.com')).organizations[0].domain,'')
  await assert.rejects(load('second@gmail.com',id),{status:403})
  await save('first@gmail.com',id,0)
  for (const email of ['name@yahoo.co.uk','name@icloud.com','name@outlook.com','name@proton.me','name@pm.me']) {
    assert.equal((await provision(email,{url:'community.org'})).id,id)
    assert.equal((await me(email)).organizations[0].domain,'')
    await assert.rejects(load('stranger'+email,id),{status:403})
  }
  assert.equal((await provision(alice,{},false)).id,id)
  assert.equal((await provision(eve,{team:false})).id,id)
  assert.deepEqual((await load(alice,id)).project,project())
  await assert.rejects(load(bob,id),{status:403})
  await assert.rejects(load('somebody@unrelated.org',id),{status:403})
})

test('Campus domains cannot be granted wholesale, while a dedicated staff domain may request team access',async t=>{
  const {me,provision,load}=fixture(t)
  for (const campus of ['columbia.edu','barnard.edu','college.ac.uk','school.edu.au']) {
    const applicant='staff@'+campus
    assert.equal((await me(applicant)).canShare,false)
    const {id}=await provision(applicant,{team:true})
    assert.equal((await me(applicant)).organizations[0].domain,'')
    await assert.rejects(load('student@'+campus,id),{status:403})
  }
  assert.equal((await me('pilot@gmail.com')).canShare,false)
  assert.equal((await me('staff@nonprofit.org')).canShare,true)
  assert.equal((await me('staff@team.college.edu')).canShare,true)
})

test('Approval can target a different verified work domain, with only one domain grant per site even while suspended',async t=>{
  const {me,provision,decide,apply,load,save} = fixture(t)
  const {id,request} = await provision(alice,{url:'community.pages.dev'})
  assert.equal((await me(bob)).organizations[0].url,'https://community.pages.dev/')
  const other = await apply(eve,{url:'www.community.pages.dev'})
  await assert.rejects(decide(other,'approve'),{status:409})
  await decide(request,'suspend')
  assert.equal((await me(alice)).requests[0].status,'suspended')
  await assert.rejects(load(alice,id),{status:403})
  await assert.rejects(save(bob,id,0),{status:403})
  await assert.rejects(decide(other,'approve'),{status:409})
  await decide(request,'restore')
  assert.equal((await me(bob)).organizations[0].id,id)
  await assert.rejects(load(eve,id),{status:403})
})

test('Invalid homepages, fabricated identities and malformed application fields are rejected before review',async t=>{
  const {api,me} = fixture(t)
  for (const url of ['localhost','127.0.0.1','http://169.254.169.254','https://[::1]',
      'https://example.test','example.local','https://user:pass@app.org','a.org/path/../','a.org#secret',
      'https://a.org/?x','https://a.org//','a.org:8080','https://a.org./','https://example.org/admin',
      'javascript:alert(1)','ftp://a.org','a.org\\secret','https://www.localhost']) {
    await assert.rejects(api(alice,'apply',{...application,url}),{status:400},url)
  }
  for (const email of [null,'not-an-address','two@@community.org','a @community.org','a@internal','bad@.org']) {
    await assert.rejects(me(email),{status:403})
  }
  for (const bad of [{name:' '},{name:'A'.repeat(121)},{url:null},{team:'true'},{note:'z'.repeat(801)}]) {
    await assert.rejects(api(alice,'apply',{...application,...bad}),{status:400})
  }
  assert.deepEqual((await api(admin,'applications')).applications,[])
})

test('Draft writes validate every page site and require home first, valid versions and a supported project format',async t=>{
  const {provision,save,load} = fixture(t)
  const {id} = await provision()
  for (const url of ['https://another.org','https://sub.community.org','https://community.org.bad.org/',
      'https://a:password@community.org/','https://community.org:88/']) {
    const draft=project()
    draft.pages[1].url=url
    await assert.rejects(save(alice,id,0,draft),{status:403})
  }
  for (const url of ['https://www.community.org/index.html','javascript:alert(1)','http://community.org/',
      'https://community.org/?token=secret','https://community.org/#hash']) {
    const draft=project()
    draft.pages[1].url=url
    await assert.rejects(save(alice,id,0,draft),{status:400})
  }
  const subpage=project()
  subpage.pages.reverse()
  await assert.rejects(save(alice,id,0,subpage),{status:400})
  await assert.rejects(save(alice,id,'0'),{status:400})
  await assert.rejects(save(alice,id,0,{...project(),format:'v2'}),{status:400})
  await assert.rejects(save(alice,id,0,project('界'.repeat(4_000_000))),{status:413})
  assert.equal((await load(alice,id)).version,0)
})

test('Shared documents survive multi-byte chunk boundaries; stale versions cannot overwrite teammates or other sites',async t=>{
  const {db,provision,save,load} = fixture(t)
  const {id} = await provision()
  const {id:other} = await provision(eve,{url:'unrelated.org'})
  const text = 'A' + '🍅'.repeat(400000)
  const big=project(text)
  const first=await save(alice,id,0,big)
  assert.equal(first.version,1)
  assert.ok(Date.parse(first.updatedAt))
  assert.deepEqual(await load(bob,id),{...first,project:big})
  assert.ok(db.db.prepare('SELECT count(*) AS n FROM fmorg_files').get().n>1)
  await assert.rejects(save(bob,id,0,project('stale')),{status:409})
  assert.deepEqual((await load(bob,id)).project,big)
  await assert.rejects(load(alice,other),{status:403})
  assert.equal((await load(eve,other)).project,null)
  const second = await save(bob,id,1)
  assert.equal(second.version,2)
  assert.deepEqual((await load(alice,id)).project,project())
  assert.equal(db.db.prepare('SELECT count(*) AS n FROM fmorg_files').get().n,1)
})

test('A suspension between authorization and CAS leaves the previous draft untouched',async t=>{
  const {db,provision,save,load,decide} = fixture(t)
  const {id,request} = await provision()
  await save(alice,id,0)
  const batch = db.batch
  db.batch = async statements=>{
    if (statements[0].sql.startsWith('UPDATE fmorg_sites')) {
      db.batch = batch
      await decide(request,'suspend')
    }
    return batch(statements)
  }
  await assert.rejects(save(bob,id,1,project('revoked')),{status:409})
  await decide(request,'restore')
  assert.deepEqual((await load(alice,id)).project,project())
})
