// Expand only the narrowly defined static export format from preserveExport.js.
// This runs on the release service. The nonprofit's Worker never unpacks a ZIP.
import { Inflate } from 'fflate/browser'

const maxBytes = 9_800_000
const decoder = new TextDecoder('utf-8', {fatal:true,ignoreBOM:true})
const encoder = new TextEncoder()
const marker = '<meta name="robots" content="noindex,nofollow">'
const policy = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none';`
const allowedMeta = [
  marker, policy, '<meta charset="utf-8">', '<meta name="referrer" content="no-referrer">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">'
]
const page = /^(?:[a-z0-9_-]{1,56}\/){0,6}index\.html$/
const reserved = /^(?:assets|_worker|_headers|_redirects|_routes|con|prn|aux|nul|com[0-9]|lpt[0-9])$/
const asset = /^assets\/[1-9][0-9]{0,3}\.(?:png|jpg|webp|gif|avif|woff2?|ttf|otf|css)$/
const signatures = {
  png:/^\x89PNG\r\n\x1a\n/, jpg:/^\xff\xd8\xff/, gif:/^GIF8[79]a/, webp:/^RIFF....WEBP/s,
  avif:/^....ftypavi[fs]/s, woff:/^wOFF/, woff2:/^wOF2/, ttf:/^\x00\x01\x00\x00/, otf:/^OTTO/
}
const bad = () => Object.assign(Error('This release could not be verified. Prepare a fresh copy from staging and try again.'), {status:400})
function check(ok) { if (!ok) throw bad() }
function fits(ok) {
  if (!ok) throw Object.assign(Error('This release is too large. Reduce the photos or pages to fit 9 MB compressed and 9.8 MB unpacked.'),{status:413})
}

// Native typed-array encoders are available in newer isolates. The fallback
// uses small aligned chunks so it never creates a full binary string copy.
function base64(bytes) {
  if (typeof bytes.toBase64==='function') return bytes.toBase64()
  const parts=[]
  for (let i=0;i<bytes.length;i+=12288) parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+12288))))
  return parts.join('')
}
function zipBytes(input) {
  check(typeof input==='string' && input.length>32 && !(input.length%4))
  fits(input.length<=12_000_000)
  check(!/[^a-zA-Z0-9+/=]/.test(input) && !input.slice(0,-2).includes('='))
  if (typeof Uint8Array.fromBase64==='function')
    return Uint8Array.fromBase64(input,{lastChunkHandling:'strict'})
  const bytes = new Uint8Array(input.length/4*3-(input.endsWith('==')?2:input.endsWith('=')?1:0))
  let offset=0
  for (let i=0;i<input.length;i+=16384) {
    const chunk=input.slice(i,i+16384)
    const str=atob(chunk)
    if (i+16384>=input.length) check(btoa(str)===chunk)
    for(let j=0;j<str.length;j++) bytes[offset++]=str.charCodeAt(j)
  }
  check(offset===bytes.length)
  return bytes
}

const table = Uint32Array.from({length:256},(_,n)=>{
  for (let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0)
  return n
})
function crc32(bytes){
  let n=-1
  for (let i=0;i<bytes.length;i++) n=table[(n^bytes[i])&255]^(n>>>8)
  return (~n)>>>0
}

// Validate *both* sets of records and every range before decompression.
// The exporter emits no ZIP64, descriptors, aliases, permissions or comments.
function directory(zip){
  const view=new DataView(zip.buffer,zip.byteOffset,zip.byteLength)
  const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true)
  const end=zip.length-22
  check(end>20 && u32(end)===0x06054b50 && !u32(end+4) && !u16(end+20) && u32(end-20)!==0x07064b50)
  const count=u16(end+8), start=u32(end+16)
  check(count && count<=175 && count===u16(end+10) && start+u32(end+12)===end)
  const entries=new Map()
  let local=0, center=start, total=0, pages=0, assets=0
  for (let i=0;i<count;i++) {
    check(center+46<=end && local+30<=start && u32(center)===0x02014b50 && u32(local)===0x04034b50)
    const length=u16(center+28), from=local+30+length
    const method=u16(center+10), size=u32(center+20), raw=u32(center+24)
    check(length>0 && length<=352 && center+46+length<=end && from+size<=start &&
      (method===0 ? size===raw : method===8 && size>0) && !(u16(center+8)&~6) &&
      !u16(center+30) && !u16(center+32) && !u16(center+34) && !u32(center+38) &&
      u32(center+42)===local && !u16(local+28))
    for (let j=0;j<24;j++) check(zip[center+6+j]===zip[local+4+j])
    for (let j=0;j<length;j++) check(zip[center+46+j]===zip[local+30+j])
    const path=String.fromCharCode(...zip.subarray(local+30,from))
    check(!entries.has(path))
    fits((total+=raw)<=maxBytes)
    if (page.test(path)) check(++pages<=24 && !path.split('/').some(segment=>reserved.test(segment)))
    else if (asset.test(path)) {
      check(++assets<=150)
      fits(raw<=(path.endsWith('.css')?8_000_000:3_000_000))
    } else check(path==='README.txt' && raw<=64000)
    entries.set(path,{data:zip.subarray(from,from+size),raw,method,crc:u32(center+16)})
    local=from+size
    center+=46+length
  }
  check(local===start && center===end && entries.has('index.html'))
  return entries
}

// Never rely on the declared size to bound the actual decompressed output.
// Feed small blocks so an understated entry is stopped on its first overrun.
function expand({data,raw,method,crc}){
  let bytes=data
  if (method===8) {
    bytes=new Uint8Array(raw)
    let written=0
    const inflator=new Inflate(chunk=>{
      check(written+chunk.length<=raw)
      bytes.set(chunk,written)
      written+=chunk.length
    })
    for (let i=0;i<data.length;i+=2048)
      inflator.push(data.subarray(i,i+2048),i+2048>=data.length)
    check(written===raw)
  }
  check(crc32(bytes)===crc)
  return bytes
}

function publicBytes(path,bytes) {
  if (path.endsWith('.html')) {
    const text=decoder.decode(bytes)
    const index=text.indexOf(marker)
    // The exporter puts the robots declaration between two head tags. Do
    // not remove it from the middle of another tag or from the page body.
    check(index>0 && text[index-1]==='>' && text[index+marker.length]==='<' &&
      /^<!doctype html>\s*<html[\s>]/i.test(text) && text.includes(policy) &&
      text.indexOf('<head>')>0 && text.indexOf('<head>')<index &&
      text.indexOf('</head>')>index && text.endsWith('</html>'))
    check(!/\x00|<\s*(?:script|iframe|frame|frameset|object|embed|base|form|template|portal)\b/i.test(text))
    check(!/[\s/]on[a-z]+\s*=|\b(?:href|src)\s*=\s*["']?\s*javascript:/i.test(text))
    // Accept the exact metadata emitted by the exporter, once per tag. This
    // also rules out refresh tags with quoted '>' inside their attributes.
    const seen=new Set()
    for (const match of text.matchAll(/<meta\b/gi)) {
      const tag=allowedMeta.find(meta=>text.startsWith(meta,match.index))
      check(tag && !seen.has(tag))
      seen.add(tag)
    }
    const skip=encoder.encode(text.slice(0,index)).length
    bytes.copyWithin(skip,skip+marker.length)
    return bytes.subarray(0,bytes.length-marker.length)
  }
  if (path.endsWith('.css')) check(!/^\s*</.test(decoder.decode(bytes)))
  else check(signatures[path.split('.').pop()].test(String.fromCharCode(...bytes.subarray(0,12))))
  return bytes
}

export async function launchFiles(archive) {
  try {
    const files=[]
    for (const [path,entry] of directory(zipBytes(archive))) {
      const bytes=expand(entry)
      if (path!=='README.txt') files.push({path,body:base64(publicBytes(path,bytes))})
    }
    return files
  } catch (e) {
    if (e?.status===413) throw e
    throw bad()
  }
}
