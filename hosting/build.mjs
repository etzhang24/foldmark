// Runs only on the organization's build machine. No credentials or project
// data are ever copied into the public output.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { crc32, inflateRawSync } from 'node:zlib'
import { unzipSync } from 'fflate'

const site = '__FOLDMARK_SITE_ID__'
const endpoint = 'https://foldmark-reader.columbia-software-solutions.workers.dev/api/site-build'
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const decoder = new TextDecoder('utf-8', {fatal:true})
const maxResponse = 12_010_000
const maxBackup = 40_000_000
const staging = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Site setup</title></head><body><main><h1>Site setup in progress</h1><p>This address is ready for the first release.</p></main></body></html>'
const headers = `/*
  Content-Security-Policy: default-src 'none'; script-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; worker-src 'none'; connect-src 'none'; style-src 'self' 'unsafe-inline' https:; img-src 'self' https: data:; font-src 'self' https: data:; media-src 'self' https: data:
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY

/foldmark-status.json
  Cache-Control: no-store
  X-Robots-Tag: noindex, nofollow
`

function check(ok) {
  if (!ok) throw Error('Invalid or unsupported Foldmark release.')
}

async function getRelease(id, key) {
  check(uuid(id) && hex(key))
  const response = await fetch(endpoint, {
    method:'POST', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer',
    cache:'no-store', signal:AbortSignal.timeout(45_000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({id})
  })
  check(response.status === 200 && response.body && Number(response.headers.get('content-length')) <= maxResponse)
  const chunks = []
  let size = 0
  for await (const part of response.body) {
    size += part.length
    check(size <= maxResponse)
    chunks.push(part)
  }
  const data = JSON.parse(decoder.decode(Buffer.concat(chunks)))
  check(data.id === id && hex(data.proof))
  const {proof, release, archive} = data
  if (release === null && archive === null) return {proof, release:null}
  check(uuid(release?.id) && Number.isSafeInteger(release.version) && release.version > 0 &&
    typeof release.createdAt === 'string' && Number.isFinite(Date.parse(release.createdAt)))
  check(typeof archive === 'string' && archive.length <= 12_000_000)
  const zip = Buffer.from(archive, 'base64')
  check(zip.toString('base64') === archive)
  return {proof, release:release.id, zip}
}

const asset = /^assets\/[1-9][0-9]{0,3}\.(?:png|jpg|webp|gif|avif|woff2?|ttf|otf|css)$/
const page = /^(?:[a-z0-9_-]{1,56}\/){0,6}index\.html$/
const reserved = /^(?:assets|_worker|_headers|_redirects|_routes|con|prn|aux|nul|com[0-9]|lpt[0-9])$/

// Accept the specific ZIP subset written by Foldmark's static exporter. Read
// the entire directory with fflate's filter before permitting any inflation.
// ZIP64, links, extra fields, comments, duplicate names and mixed local and
// central file records are outside that format.
function directory(zip) {
  const end = zip.length - 22
  const u16 = i=>zip.readUInt16LE(i), u32 = i=>zip.readUInt32LE(i)
  check(end > 20 && zip.length <= maxBackup && u32(end) === 0x06054b50 && !u32(end+4) &&
    !u16(end+20) && u32(end-20) !== 0x07064b50)
  const count = u16(end+8), start = u32(end+16)
  check(count > 0 && count <= 175 && count === u16(end+10) && start + u32(end+12) === end)
  const entries = new Map()
  let center = start, local = 0, total = 0, images = 0, html = 0
  unzipSync(zip, {filter({name, size, originalSize, compression}) {
    const length = u16(center+28), from = local+30+length
    check(u32(center) === 0x02014b50 && u32(local) === 0x04034b50 &&
      !(u16(center+8) & ~6) && (compression === 0 || compression === 8) &&
      !u16(center+30) && !u16(center+32) && !u16(center+34) && !u32(center+38) &&
      u32(center+42) === local && !u16(local+28) && from+size <= start &&
      zip.subarray(center+6,center+30).equals(zip.subarray(local+4,local+28)) &&
      zip.subarray(center+46,center+46+length).equals(zip.subarray(local+30,from)))
    check(!entries.has(name) && name.length === length)
    if (page.test(name)) {
      check(++html <= 24 && originalSize <= 16_000_000 && !name.split('/').some(p=>reserved.test(p)))
    } else if (asset.test(name)) {
      check(++images <= 150 && originalSize <= (name.endsWith('.css') ? 8_000_000 : 3_000_000))
    } else check(name === 'README.txt' && originalSize <= 64_000)
    total += originalSize
    check(total <= 60_000_000 && (compression || size === originalSize))
    entries.set(name, {data:zip.subarray(from,from+size), compression, originalSize, crc:u32(center+16)})
    center += 46+length
    local = from+size
    return false
  }})
  check(entries.size === count && entries.has('index.html') && center === end && local === start)
  return entries
}

const signatures = {
  png:/^\x89PNG\r\n\x1a\n/, jpg:/^\xff\xd8\xff/, gif:/^GIF8[79]a/, webp:/^RIFF....WEBP/s,
  avif:/^....ftypavi[fs]/s, woff:/^wOFF/, woff2:/^wOF2/, ttf:/^\x00\x01\x00\x00/, otf:/^OTTO/
}
function publicFile(name, bytes) {
  if (name.endsWith('.html')) {
    const text = decoder.decode(bytes)
    // Only remove the marker emitted by Foldmark. Keep the exporter's own
    // origin-specific CSP alongside the mandatory Cloudflare response header.
    const marker = '<meta name="robots" content="noindex,nofollow">'
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none';`
    check(/^<!doctype html>\s*<html[\s>]/i.test(text) && text.includes(csp) && text.includes(marker))
    check(!/\x00|<\s*(?:script|iframe|frame|frameset|object|embed|base|form|template|portal)\b/i.test(text))
    // A refresh directive can put its http-equiv after a quoted '>'. Allow
    // only the exact meta declarations the static exporter generates.
    const remaining = text.replace(csp,'').replace(marker,'')
      .replace('<meta charset="utf-8">','').replace('<meta name="referrer" content="no-referrer">','')
      .replace('<meta name="viewport" content="width=device-width, initial-scale=1">','')
    check(!/<meta\b/i.test(remaining))
    return text.replace(marker,'')
  }
  if (name.endsWith('.css')) {
    check(!/^\s*</.test(decoder.decode(bytes)))
  } else {
    const ext = name.split('.').pop()
    check(signatures[ext].test(bytes.subarray(0,12).toString('latin1')))
  }
  return bytes
}

function unpack(zip) {
  const files = new Map()
  for (const [name, entry] of directory(zip)) {
    // A malicious size in the directory cannot increase the actual memory
    // budget. Verify the output length and CRC before writing anything.
    const bytes = entry.compression
      ? inflateRawSync(entry.data, {maxOutputLength:Math.max(1,entry.originalSize)})
      : entry.data
    check(bytes.length === entry.originalSize && crc32(bytes) === entry.crc)
    if (name !== 'README.txt') files.set(name,publicFile(name,bytes))
  }
  return files
}

export async function build({id=site,key=process.env.FOLDMARK_BUILD_KEY,out=resolve('dist'),backup}={}) {
  let files
  if (backup) {
    const info = await stat(backup)
    check(info.isFile() && info.size <= maxBackup)
    files = unpack(await readFile(backup))
  } else {
    const {proof, release, zip} = await getRelease(id,key)
    files = zip ? unpack(zip) : new Map([['index.html',staging]])
    files.set('foldmark-status.json',JSON.stringify({proof,release}))
  }
  files.set('_headers',headers)
  // mkdir without recursive mode refuses even an empty pre-existing output or
  // a symlink. Every filename below is generated or strictly allowlisted.
  await mkdir(out, {mode:0o700})
  for (const [name, contents] of files) {
    const path = join(out,name)
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,contents,{flag:'wx'})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    check(!args.length || (args.length === 2 && args[0] === '--from-zip' && args[1]))
    await build({backup:args[1]})
    console.log('Static site built in dist.')
  } catch {
    // Never echo an API response, exception text, bearer key or deploy hook.
    console.error('Build stopped. Check the site connection, production key, archive and empty workspace. The dist directory must not already exist.')
    process.exitCode = 1
  }
}
