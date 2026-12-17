import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, stat, readFile, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { build } from '../hosting/build.mjs'

const id = crypto.randomUUID(), key = 'f'.repeat(64), proof = '3'.repeat(64)
const release = {id:crypto.randomUUID(),version:3,createdAt:new Date().toISOString()}
const html = strToU8(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; style-src 'self' 'unsafe-inline'"><meta name="robots" content="noindex,nofollow"></head><body><h1>Community garden</h1></body></html>`)
const zip = (extra={})=>Buffer.from(zipSync({'index.html':html,...extra},{level:1}))
const live = archive=>({id,proof,release,archive:archive.toString('base64')})
const holding = {id,proof,release:null,archive:null}
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(),'fm-host-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const out = join(dir,'dist')
  const read = name=>readFile(join(out,name),'utf8')
  const run = ()=>build({id,key,out})
  return {dir,out,read,run}
}

test('A new Pages site gets a noindex setup page and verifiable public status', async t=>{
  const {run,read} = await fixture(t)
  t.mock.method(globalThis,'fetch',async (url, options)=>{
    assert.equal(url,'https://foldmark-reader.columbia-software-solutions.workers.dev/api/site-build')
    assert.equal(options.headers.Authorization,'Bearer '+key)
    assert.equal(options.headers['Content-Type'],'application/json')
    assert.equal(options.method,'POST')
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.ok(options.signal instanceof AbortSignal)
    assert.deepEqual(JSON.parse(options.body),{id})
    return Response.json(holding)
  })
  await run()
  assert.match(await read('index.html'),/noindex/)
  assert.deepEqual(JSON.parse(await read('foldmark-status.json')),{proof,release:null})
  assert.doesNotMatch(await read('index.html'),new RegExp(key))
  const headers = await read('_headers')
  for (const enabled of ["script-src 'none'","form-action 'none'","object-src 'none'","frame-src 'none'","frame-ancestors 'none'","base-uri 'none'","Cache-Control: no-store"])
    assert.ok(headers.includes(enabled))
})

test('A release preserves nested routes, raster assets, CSS and CSP, withholding exporter notes', async t=>{
  const {run,read} = await fixture(t)
  const image = Uint8Array.of(137,80,78,71,13,10,26,10,0)
  const archive = zip({'who_we-are/_team/index.html':html,'assets/7.css':strToU8('body{color:blue}'),
    'assets/9.png':[image,{level:0}], 'README.txt':strToU8('private export notes')})
  t.mock.method(globalThis,'fetch',async ()=>Response.json(live(archive)))
  await run()
  assert.deepEqual(JSON.parse(await read('foldmark-status.json')),{proof,release:release.id})
  for (const path of ['index.html','who_we-are/_team/index.html']) {
    const page = await read(path)
    assert.match(page,/Community garden/)
    assert.match(page,/script-src 'none'/)
    assert.doesNotMatch(page,/noindex/)
  }
  assert.equal(await read('assets/7.css'),'body{color:blue}')
  await assert.rejects(read('README.txt'),{code:'ENOENT'})
})

test('Offline recovery requires no account or network and never overwrites output',async t=>{
  const {dir,out,read} = await fixture(t)
  const backup = join(dir,'saved.zip')
  await writeFile(backup,zip())
  const spy=t.mock.method(globalThis,'fetch',async ()=>{throw Error('unexpected network')})
  await build({out,backup})
  await assert.rejects(read('foldmark-status.json'),{code:'ENOENT'})
  assert.equal(spy.mock.callCount(),0)
  const original=await read('index.html')
  await assert.rejects(build({out,backup}),{code:'EEXIST'})
  const redirect=join(dir,'redirect')
  await symlink(out,redirect,'dir')
  await assert.rejects(build({out:redirect,backup}),{code:'EEXIST'})
  assert.equal(await read('index.html'),original)
})

test('Only regular static pages and exporter assets can be extracted',async t=>{
  const {dir,out,run}=await fixture(t)
  let data
  t.mock.method(globalThis,'fetch',async ()=>Response.json(live(data)))
  for (const name of ['../index.html','/index.html','x/../index.html','..\\index.html','.env','.well-known/index.html',
    'robots.txt','_worker.js','_worker.js/index.html','_headers','_redirects','_routes.json','functions/example.js',
    'foo.jar','assets/123.svg','%2e%2e/index.html','CON/index.html','foldmark-status.json','assets/12.webp']) {
    data=zip({[name]:html})
    await assert.rejects(run(),undefined,name)
  }
  const duplicate = Buffer.from(zip({'other.html':html}).toString('latin1').replaceAll('other.html','index.html'),'latin1')
  const corrupt = zip()
  corrupt[41] ^= 32
  const oversized = zip()
  oversized.writeUInt32LE(50_000_000,22)
  oversized.writeUInt32LE(50_000_000,oversized.indexOf('PK\x01\x02')+24)
  const forged = zip()
  forged.writeUInt32LE(5,22)
  forged.writeUInt32LE(5,forged.indexOf('PK\x01\x02')+24)
  const replace = markup=>zip({'index.html':strToU8(Buffer.from(html).toString().replace('<h1>',markup+'<h1>'))})
  for (data of [duplicate,corrupt,oversized,forged, Buffer.alloc(3), Buffer.from(zipSync({'about/index.html':html})),
    zip({'index.html':[html,{os:3,attrs:0o120777 * 65536}]}), zip({'index.html':strToU8('plain text')}),
    replace('<script>alert(1)</script>'),replace('<meta http-equiv="refresh" content="0">'),
    replace('<meta content="0;url=https://example.org/?a>b" http-equiv="refresh">'),
    replace('<form></form>'),replace('<iframe></iframe>')]) await assert.rejects(run())
  await assert.rejects(stat(out),{code:'ENOENT'})
  await assert.rejects(stat(join(dir,'index.html')),{code:'ENOENT'})
})

test('Authentication and malformed responses fail before creating any output',async t=>{
  const {out,run}=await fixture(t)
  let reply
  const spy=t.mock.method(globalThis,'fetch',async ()=>reply)
  await assert.rejects(build({id,key:'invalid',out}))
  await assert.rejects(build({id:'bad',key,out}))
  assert.equal(spy.mock.callCount(),0)
  for (reply of [new Response('Denied',{status:403}),new Response('not json'),
    Response.json(holding,{headers:{'content-length':'13000000'}}),Response.json({...holding,id:crypto.randomUUID()}),
    Response.json({...holding,proof:'missing'}),Response.json({...holding,release}),Response.json({...holding,archive:'AAAA'}),
    Response.json({...holding,release,archive:'bad!'}),Response.json({...live(zip()),release:{id:'bad'}})])
    await assert.rejects(run())
  await assert.rejects(stat(out),{code:'ENOENT'})
})
