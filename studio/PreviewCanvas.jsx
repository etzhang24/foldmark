import React, {useEffect, useMemo, useRef, useState} from 'react'
import {preparePage} from './preserve.js'
import {pageKey, publicPage, sameSite} from './layoutProject.js'
import {watchHeader} from './layoutCheck.js'

// Remove destinations before attaching the document. Even while images load,
// a context menu, middle click or drag must never open the original website.
function previewPage(page) {
  const {html, title} = preparePage(page.html, page.url)
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const destinations = []
  for (const link of doc.querySelectorAll('a,area')) {
    const href = link.getAttribute('href')
    if (!href) continue
    link.removeAttribute('href')
    link.setAttribute('data-preview-link', destinations.length)
    link.setAttribute('role','link')
    link.setAttribute('tabindex','0')
    destinations.push(href)
  }
  const style = doc.createElement('style')
  style.textContent = '[data-preview-link]{cursor:pointer}[data-preview-link]:focus-visible{outline:2px solid currentColor;outline-offset:3px}'
  doc.head.append(style)
  return {title, destinations, html:'<!doctype html>'+doc.documentElement.outerHTML}
}

function label(page, index) {
  if (!index) return 'Home'
  const u = new URL(page.url)
  const path = u.pathname.replace(/^\/|\/$/g,'').replace(/[-_]/g,' ').replaceAll('/',' / ')
  let name = path
  try { name = decodeURIComponent(path) } catch {}
  return (name.charAt(0).toUpperCase()+name.slice(1)+u.search).slice(0,120)
}

function scrollToAnchor(doc, hash, notice) {
  if (!hash) return doc.defaultView.scrollTo(0,0)
  let id = hash.slice(1)
  try { id = decodeURIComponent(id) } catch {}
  const target = doc.getElementById(id)
  if (target) target.scrollIntoView()
  else if (id.toLowerCase()==='top') doc.defaultView.scrollTo(0,0)
  else notice('That section isn’t available in this preview.')
}

export function PreviewCanvas({project, onNotice}) {
  const pages = project.pages
  const [trail, setTrail] = useState([{index:0, hash:''}])
  const {index, hash} = trail.at(-1)
  const page = pages[index] || pages[0]
  const frame = useRef(null)
  const notify = useRef(onNotice)
  notify.current = onNotice
  const preview = useMemo(()=>{
    try { return previewPage(page) } catch { return null }
  },[page])

  function visit(next, anchor='') {
    if (next === index) {
      const doc = frame.current?.contentDocument
      if (doc) scrollToAnchor(doc, anchor, notify.current)
    } else setTrail(history=>[...history.slice(-49), {index:next, hash:anchor}])
  }

  useEffect(()=>{
    const node = frame.current
    if (!preview || !node) return
    let bound, unwatch, timer
    const block = e=>e.preventDefault()
    function follow(e) {
      const link = e.target.closest?.('[data-preview-link]')
      if (e.type==='keydown' && (!link || e.key!=='Enter')) return
      if (!link && !e.target.closest?.('button,a,area,input,select,textarea,[role="button"]')) return
      block(e)
      const href = link && preview.destinations[Number(link.dataset.previewLink)]
      if (!href) return notify.current('This control is inactive in the preview.')
      const target = new URL(href, page.url)
      if (target.protocol !== 'https:' || !sameSite(target.href, page.url))
        return notify.current('External links, email and phone calls are off in this preview.')
      let next = -1
      try {
        const key = pageKey(publicPage(target.href))
        next = pages.findIndex(p=>pageKey(p.url)===key)
      } catch {}
      if (next<0) return notify.current('That page hasn’t been included in this preview.')
      visit(next, target.hash)
    }
    // Do not wait for every external image to finish before enabling navigation.
    function attach() {
      const doc = node.contentDocument
      if (!doc?.body || doc.URL!=='about:srcdoc' || doc.readyState==='loading' || bound) return
      clearInterval(timer)
      bound = new doc.defaultView.AbortController()
      const options = {capture:true, signal:bound.signal}
      for (const type of ['submit','reset','dragstart','dragover','drop','auxclick'])
        doc.addEventListener(type,block,options)
      doc.addEventListener('click',follow,options)
      doc.addEventListener('keydown',follow,options)
      unwatch = watchHeader(doc,()=>{})
      if (hash) scrollToAnchor(doc, hash, notify.current)
    }
    node.addEventListener('load',attach)
    timer = setInterval(attach,100)
    attach()
    return ()=>{
      clearInterval(timer)
      node.removeEventListener('load',attach)
      bound?.abort()
      unwatch?.()
    }
  },[preview,index,hash,pages])

  return <div className="fmPreviewCanvas">
    <style>{`
      .fmPreviewCanvas{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;background:#fff;color:#172235}
      .fmPreviewCanvas iframe{flex:1;min-height:0;width:100%;display:block;border:0}
      .fmPreviewCanvas nav{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:6px 16px;background:#f6f8fb;border-bottom:1px solid #dce2eb;font-size:13px}
      .fmPreviewCanvas label{display:flex;align-items:center;min-width:0;gap:8px;flex:0 1 320px}
      .fmPreviewCanvas select,.fmPreviewCanvas button{font:inherit;color:inherit;cursor:pointer;background:white;border:1px solid #cad2dd;border-radius:6px;padding:5px 9px;min-height:32px}
      .fmPreviewCanvas select{min-width:0;flex:1;text-overflow:ellipsis}
      .fmPreviewCanvas button:disabled{opacity:.5;cursor:default}
      .fmPreviewCanvas :is(select,button):focus-visible{outline:2px solid #254eea;outline-offset:2px}
      .fmPreviewCanvas small{font-size:12px;color:#526274}
      .fmPreviewCanvas p{margin:auto;padding:20px}
      @media(max-width:540px){
        .fmPreviewCanvas nav{padding:6px 10px;gap:5px 10px}
        .fmPreviewCanvas label{flex:1}
        .fmPreviewCanvas select{font-size:16px}
        .fmPreviewCanvas small{flex-basis:100%}
      }
    `}</style>
    <nav aria-label="Preview navigation">
      {pages.length>1 && <>
        <button type="button" disabled={trail.length<2} onClick={()=>setTrail(h=>h.slice(0,-1))}>← Back</button>
        <label>Page<select value={index} onChange={e=>visit(Number(e.target.value))}>
          {pages.map((p,i)=><option key={p.url} value={i}>{label(p,i)}</option>)}
        </select></label>
      </>}
      <small>Forms, donations and external links are off.</small>
    </nav>
    {preview ?
      <iframe key={page.url} ref={frame} sandbox="allow-same-origin" credentialless=""
        title={preview.title+' · Preview'} referrerPolicy="no-referrer" srcDoc={preview.html}/> :
      <p role="alert">This page couldn’t be displayed safely. Ask the team to update the preview.</p>}
  </div>
}
