import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { zipSync, strToU8 } from 'fflate'
import { launchFiles } from '../worker/launchArchive.mjs'

const marker = '<meta name="robots" content="noindex,nofollow">'
const csp = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; style-src 'self' 'unsafe-inline'\">"
const page = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' + csp +
  '<meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>Jardín 🌱</title>' + marker + '</head><body><h1>Community garden</h1></body></html>'
const html = strToU8(page)
const zip = (extra={})=>Buffer.from(zipSync({'index.html':html,...extra},{level:1}))
const read = bytes=>launchFiles(bytes.toString('base64'))
const invalid = bytes=>assert.rejects(read(bytes),{status:400})
const central = bytes=>bytes.indexOf('PK\x01\x02')

test('A launch includes the homepage, nested routes, styles and images with exact bytes and CSP',async ()=>{
  const photo = Buffer.concat([Buffer.from([255,216,255]),randomBytes(100_000)])
  const png = Buffer.from([137,80,78,71,13,10,26,10,0])
  const style = Buffer.from('body { color: #142a25 }')
  const files = await read(zip({
    'about/team-1/index.html':[html,{level:0}],
    'assets/7.css':style, 'assets/3.jpg':photo, 'assets/2.png':[png,{level:0}],
    'README.txt':strToU8('private export notes')
  }))
  const publicPage = Buffer.from(page.replace(marker,'')).toString('base64')
  assert.deepEqual(files,[
    {path:'index.html',body:publicPage},
    {path:'about/team-1/index.html',body:publicPage},
    {path:'assets/7.css',body:style.toString('base64')},
    {path:'assets/3.jpg',body:photo.toString('base64')},
    {path:'assets/2.png',body:png.toString('base64')}
  ])
})

test('Malformed, truncated, and oversized base64 never become files',async ()=>{
  const encoded = zip().toString('base64')
  for (const input of [null,{},'',encoded.slice(0,-4),encoded+'====',encoded.replace(/./,'$'),encoded.replace(/./,' ')])
    await assert.rejects(launchFiles(input),{status:400})
  await assert.rejects(launchFiles('A'.repeat(12_000_004)),{status:413})
})

test('Only unique exporter paths and regular files are allowed',async ()=>{
  for (const name of ['../index.html','/index.html','..\\index.html','%2e%2e/index.html','about/../index.html',
    'foo//index.html','con/index.html','_worker.js','_headers/index.html','_routes.json','foldmark-status.json',
    'assets/index.html','assets/0.png','assets/1.svg','assets/1.js','assets/1.webp','assets/1.css','robots.txt'])
    await invalid(zip({[name]:html}))
  await invalid(Buffer.from(zipSync({'team/index.html':html})))
  await invalid(zip({'index.html':[html,{os:3,attrs:0o120777*65536}]}))
  await invalid(Buffer.from(zip({'other.html':html}).toString('latin1').replaceAll('other.html','index.html'),'latin1'))
})

test('Malformed pages, scriptable markup and unexpected metadata are rejected',async ()=>{
  for (const markup of ['<script>alert(1)</script>', '<iframe></iframe>', '<form></form>',
    '<svg onload="alert(1)"></svg>', '<a href="javascript:alert(1)">go</a>',
    '<meta content="0;url=https://example.org/?a>b" http-equiv="refresh">',marker,csp])
    await invalid(zip({'index.html':strToU8(page.replace('<h1>',markup+'<h1>'))}))
  for (const text of ['plain text',page.slice(0,-7),page.replace(marker,''),page.replace(csp,''),
    page.replace(marker,'<me'+marker+'ta http-equiv="refresh" content="0">'),
    page.replace(marker,'').replace('<h1>',marker+'<h1>')])
    await invalid(zip({'index.html':strToU8(text)}))
  await invalid(zip({'index.html':Uint8Array.of(255)}))
})

test('Directory and file headers must match, with verified payloads and no gaps',async ()=>{
  for (const offset of [6,8,14,18,22,26,30,41]) {
    const data = zip()
    data[offset] ^= 32
    await invalid(data)
  }
  const wrongCrc = zip()
  wrongCrc[14] ^= 32
  wrongCrc[central(wrongCrc)+16] ^= 32
  await invalid(wrongCrc)
  for (const offset of [20,24,42]) {
    const data = zip()
    data[central(data)+offset] ^= 32
    await invalid(data)
  }
})

test('Streaming inflation rejects oversized declarations and lies in both headers, even with a valid prefix CRC',async ()=>{
  const huge = zip()
  huge.writeUInt32LE(9_800_001,22)
  huge.writeUInt32LE(9_800_001,central(huge)+24)
  await assert.rejects(read(huge),{status:413})
  const forged = zip({'index.html':Buffer.concat([html,Buffer.alloc(12_000_000)])})
  forged.writeUInt32LE(html.length,22)
  forged.writeUInt32LE(html.length,central(forged)+24)
  forged.writeUInt32LE(crc32(html),14)
  forged.writeUInt32LE(crc32(html),central(forged)+16)
  await invalid(forged)
  const aggregate = zip({'assets/1.css':new Uint8Array(5_000_000),'assets/2.css':new Uint8Array(4_800_000)})
  await assert.rejects(read(aggregate),{status:413})
})

test('Older Worker base64 support handles aligned and partial chunks',async ()=>{
  const data = zip({'assets/1.woff':Buffer.concat([Buffer.from('wOFF'),randomBytes(76_880)])})
  const expected = await read(data)
  const from = Object.getOwnPropertyDescriptor(Uint8Array,'fromBase64')
  const to = Object.getOwnPropertyDescriptor(Uint8Array.prototype,'toBase64')
  try {
    delete Uint8Array.fromBase64
    delete Uint8Array.prototype.toBase64
    assert.deepEqual(await read(data),expected)
  } finally {
    if (from) Object.defineProperty(Uint8Array,'fromBase64',from)
    if (to) Object.defineProperty(Uint8Array.prototype,'toBase64',to)
  }
})
