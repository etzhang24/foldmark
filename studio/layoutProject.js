import { preparePage, publicAsset } from './preserve.js'
import { cleanCanvas } from './canvasEdit.js'

const reader = 'https://foldmark-reader.columbia-software-solutions.workers.dev/api/read'
const marker = '<script id="foldmark-layout" type="application/json">'
const sizeError = 'This project is too large for one copy. Try a smaller image or fewer pages.'
export const pageLimit = 24
export const pageKey = url => {
  const u = new URL(url)
  return u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/index\.html?$/i,'').replace(/\/+$/,'') + u.search
}
export const host = url => new URL(url).hostname.replace(/^www\./,'')
export const sameSite = (url, home) => host(url) === host(home)

export function publicPage(raw) {
  let address = String(raw || '').trim()
  if (address.startsWith('//')) address = 'https:' + address
  if (!/^[a-z][a-z\d+.-]*:/i.test(address)) address = 'https://' + address
  const safe = publicAsset(address)
  if (!safe || safe.length > 3000) throw Error('Enter a public website address, such as yourorganization.org.')
  const u = new URL(safe)
  u.hash = ''
  for (const key of [...u.searchParams.keys()]) {
    if (/^(utm_|fbclid|gclid|mc_cid|mc_eid|igshid)/i.test(key)) u.searchParams.delete(key)
    else if (!/^(?:p|page|paged|page_id|post|post_id|id|cat|year|month|day|offset|start|lang|language|locale|category|tag|section|view|post_type|type|option)$/i.test(key))
      throw Error('Use the public address without private or tracking information after the question mark.')
  }
  return u.href
}

export async function readLayout(input, {signal,render=false}={}) {
  const url = publicPage(input)
  const stop = signal ? AbortSignal.any([signal, AbortSignal.timeout(46000)]) : AbortSignal.timeout(46000)
  let result
  try {
    const response = await fetch(reader, {method:'POST', credentials:'omit', redirect:'error',
      headers:{'Content-Type':'application/json','X-Foldmark':'studio'},referrerPolicy:'no-referrer',
      body: JSON.stringify({url,render}), signal:stop})
    result = await response.json()
    if (!response.ok || result.error) {
      throw Object.assign(Error(result.error || 'This page couldn’t be imported.'), {reader:true})
    }
  } catch (error) {
    if (stop.aborted) throw Error('Import stopped. Try again or open a saved page.')
    // Some static sites serve browser clients but restrict automated readers.
    // Direct CORS reads are limited to the public redesign hosted by CSS.
    if (!render && new URL(url).hostname === 'streetsquash.pages.dev') {
      const res = await fetch(url,{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:stop})
      if (!res.ok || !/^text\/html/i.test(res.headers.get('content-type') || '')) throw error
      result = {url,html:await res.text()}
    } else throw error.reader ? error : Error('We couldn’t reach the page reader. Check your connection or open a saved page.')
  }
  const final = publicPage(result.url)
  const prepared = preparePage(result.html, final)
  if (!render && prepared.warnings.some(s=>s.includes('JavaScript'))) {
    return await readLayout(final,{signal,render:true})
  }
  if (prepared.warnings.some(s=>s.includes('JavaScript'))) throw Error('The rendered page was empty. Try saving it as HTML from your browser.')
  return {...prepared,url:final,rendered:!!result.rendered}
}

export function captureDocument(doc) {
  const shell = document.implementation.createHTMLDocument('')
  const copy = cleanCanvas(shell.importNode(doc.documentElement,true))
  return '<!doctype html>' + copy.outerHTML
}

export function restoreLayout(input,client) {
  if (input?.format !== 'foldmark-layout-1' || !Array.isArray(input.pages) || !input.pages.length || input.pages.length > pageLimit)
    throw Error('Choose an editable Foldmark copy made with the website importer.')
  let total = 0
  const seen = new Set()
  const pages = input.pages.map(page=>{
    const url = publicPage(page.url)
    if (client && (!sameSite(url,client.url) || (seen.size===0 && pageKey(url)!==pageKey(client.url))))
      throw Error('Choose the copy for ' + client.name + '. This file is for another site.')
    if (!sameSite(url,publicPage(input.pages[0].url)) || seen.has(pageKey(url))) throw Error('This project contains unrelated or duplicate pages.')
    seen.add(pageKey(url))
    if (typeof page.html!=='string' || (total+=page.html.length)>30000000) throw Error(sizeError)
    return {...preparePage(page.html,url),url,rendered:page.rendered===true}
  })
  return {pages,format:'foldmark-layout-1'}
}
export function editableLayout(project) {
  const code = document.getElementById('foldmark-code').textContent
  const data = JSON.stringify({format:project.format,pages:project.pages.map(({url,html,rendered})=>({url,html,rendered}))}).replaceAll('<','\\u003c')
  const licenses = document.getElementById('licenses').outerHTML
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Foldmark</title></head><body><div id="root"></div>' + marker + data + '</script>' + licenses + '<script id="foldmark-code">' + code + '</script></body></html>'
}
export async function readCopy(file,client,originalURL) {
  if (!file || file.size>80000000 || !/\.html?$/i.test(file.name)) throw Error('Choose an HTML file smaller than 80 MB.')
  const raw = await file.text()
  const i = raw.slice(0,2048).indexOf(marker)
  if(i>=0) {
    const start=i+marker.length,end=raw.indexOf('</script>',start)
    if(end<=start) throw Error('That copy is incomplete.')
    let data
    try { data=JSON.parse(raw.slice(start,end)) } catch { throw Error('That copy is damaged. Choose another file.') }
    return restoreLayout(data,client)
  }
  if (client || !originalURL) throw Error('Choose a Foldmark download or enter the site address before opening a saved web page.')
  const url = publicPage(originalURL)
  return {format:'foldmark-layout-1',pages:[{url,...preparePage(raw,url)}]}
}
export function choices(pages) {
  const seen = new Set(pages.map(p=>pageKey(p.url))), list=[]
  for(const page of pages) for(const link of page.links) {
    if (seen.has(pageKey(link.url)) || !sameSite(link.url,pages[0].url)) continue
    seen.add(pageKey(link.url));list.push(link)
  }
  return list
}
export function addPages(pages,added) {
  let size = pages.reduce((n,p)=>n+p.html.length,0)
  const next = pages.slice(), seen = new Set(pages.map(p=>pageKey(p.url)))
  for(const p of added) {
    if (seen.has(pageKey(p.url))) continue
    if (!sameSite(p.url,pages[0].url)) throw Error('A page redirected to a different website.')
    if (next.length>=pageLimit || (size+=p.html.length)>30000000) throw Error(sizeError)
    next.push(p)
    seen.add(pageKey(p.url))
  }
  return next
}
