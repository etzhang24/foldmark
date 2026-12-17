import test from 'node:test'
import assert from 'node:assert/strict'
import { publicPage, addPages, choices, pageKey, restoreLayout } from '../studio/layoutProject.js'
test('Public forms and navigation normalize addresses, remove trackers and reject private links',()=>{
  assert.equal(publicPage(' www.nycmesh.net/join#signup '),'https://www.nycmesh.net/join')
  assert.equal(publicPage('http://hourchildren.org/?p=45&utm_campaign=join'),'https://hourchildren.org/?p=45')
  for (const input of ['http://localhost','https://192.168.0.1','https://example.org/?token=5','file:///secret','https://user:pass@nonprofit.org','javascript:alert(1)']) assert.throws(()=>publicPage(input))
  assert.equal(pageKey('https://www.example.org/index.html#title'),pageKey('https://example.org/'))
})
test('Only unimported same-site links are offered and a redirect cannot replace other pages',()=>{
  const page=(path,links=[])=>({url:'https://www.example.org/'+path,html:'<div>content</div>',links:links.map(url=>({url}))})
  const start=page('', ['https://example.org/','https://example.org/about/','https://www.example.org/about','https://other.org'])
  assert.equal(choices([start]).length,1)
  assert.equal(choices(addPages([start],[page('about'),page('about/')])).length,0)
  assert.throws(()=>addPages([start],[{url:'https://other.org'}]))
  assert.throws(()=>restoreLayout({format:'foldmark-layout-1',pages:[start]},{url:'https://hourchildren.org/',name:'Hour Children'}),/another site/)
})

import { retainFrame, canvasItems } from '../studio/canvasEdit.js'
import { watchHeader } from '../studio/layoutCheck.js'
test('Resizing a cropped image uses the visible frame instead of the file dimensions',()=>{
  const styles = {}
  const el = {matches:()=>true,style:{setProperty:(k,v)=>styles[k]=v}}
  retainFrame(el,{width:1060,height:620})
  assert.deepEqual(styles,{'aspect-ratio':'1060 / 620',height:'auto'})
  retainFrame(el,{width:0,height:0})
  assert.equal(styles['aspect-ratio'],'1060 / 620')
})
test('An overlay header tracks the canvas width and respects manual section spacing',()=>{
  let update, height=84, changes=0
  const header={isConnected:true,querySelector:()=>true,getBoundingClientRect:()=>({height})}
  const style={getPropertyPriority:()=>'',getPropertyValue:k=>style[k],setProperty:(k,v)=>style[k]=v}
  const first={isConnected:true,style,getAttribute:k=>first[k],setAttribute:(k,v)=>first[k]=v}
  const doc={querySelector:k=>k.startsWith('header')?header:first,defaultView:{
    addEventListener(){},removeEventListener(){},getComputedStyle:()=>({paddingTop:'100px'}),
    ResizeObserver:class {constructor(f){update=f} observe(){} disconnect(){}}
  }}
  const stop=watchHeader(doc,()=>changes++)
  assert.equal(style.paddingTop,'84px')
  height=120
  update()
  assert.equal(style.paddingTop,'120px')
  style.paddingTop='26px'
  height=135
  update()
  assert.equal(style.paddingTop,'26px')
  assert.equal(changes,2)
  stop()
})
if (typeof document!=='undefined') test('Find includes overlapping media, headings, links and a hidden responsive variant',()=>{
  const doc=document
  doc.body.innerHTML='<main><h1>Welcome</h1><a href="/join">Join</a><img alt="Garden"><span hidden>Smaller menu</span></main>'
  const list=canvasItems(doc)
  assert.ok(list.some(o=>o.label==='Welcome' && o.kind==='Heading'))
  assert.ok(list.some(o=>o.label==='Garden' && o.picture))
  assert.ok(list.some(o=>o.label==='Join' && o.kind==='Link'))
  assert.ok(list.some(o=>o.label==='Smaller menu' && o.hidden))
  doc.body.replaceChildren()
})
