import React, {useLayoutEffect, useRef, useState} from 'react'
import {I} from './ui.jsx'

// A small typesetting exercise. It has no connection to a workspace, network or saved project.
const heading = 'Open studio\nSaturdays'
const start = {title:[7,34], print:[51.5,19]}
const clip = (n,a,b)=>Math.max(a, Math.min(b,n))

// Successive offset rings form a twisted, two-sided ink ribbon. Keep it as
// paths to make the print as sharp on a narrow phone as a desktop display.
function Ink() {
  return <svg viewBox="-190 -190 380 380" aria-hidden="true" fill="#111312">
    {Array.from({length:47},(_,i)=>{
      const a = Math.PI*2*i/47
      const distance = 97 + 9*Math.sin(3*a)
      const x=distance*Math.cos(a), y=distance*Math.sin(a)
      const tilt=1.5*a + .3*Math.sin(3*a+.7) + .7
      return <ellipse key={i} cx={0} cy={0} rx={83} ry={25} stroke="#afe3ff" strokeWidth={2.55}
        transform={`translate(${x} ${y}) rotate(${tilt*180/Math.PI})`} />
    })}
  </svg>
}
const ink=<Ink/>

export function PrintDemo(){
  const paper=useRef(null), drag=useRef(null), type=useRef(null)
  const [copy,edit]=useState(heading),[pos,place]=useState(start),[moving,move]=useState('')
  const [active,pick]=useState('title')
  const preview=copy.split('\n')
  // Size against the actual glyphs, including pasted text and wide characters.
  // The outer frame stays a stable size as the visitor types.
  useLayoutEffect(()=>{
    const el=type.current
    const fit=()=>{
      const maximum=Math.min(8.25,16.5/preview.length)
      el.style.fontSize=maximum+'cqw'
      if(!el.clientWidth)return
      if(el.scrollWidth>el.clientWidth){
        el.style.fontSize=(maximum*(el.clientWidth-3)/el.scrollWidth)+'cqw'
      }
      el.scrollLeft=0
    }
    fit()
    if(typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(fit)
    observer.observe(paper.current)
    document.fonts?.addEventListener?.('loadingdone',fit)
    return ()=>{
      observer.disconnect()
      document.fonts?.removeEventListener?.('loadingdone',fit)
    }
  },[copy])
  const location=key=>({left:pos[key][0]+'%',top:pos[key][1]+'%'})
  function setPosition(key,x,y){
    const value=key==='title'?[clip(x,4,49),clip(y,21,45)]:[clip(x,-6,63),clip(y,4,34)]
    place(prev=>({...prev,[key]:value}))
  }
  function controls(key) {
    return {
      'aria-label':key==='title'?'Move sample headline':'Move sample artwork',
      'aria-describedby':'fmDemoHelp',
      onFocus:()=>pick(key),
      onPointerDown:e=>{
        if(e.button!==0 || drag.current)return
        e.currentTarget.setPointerCapture(e.pointerId)
        const {width,height}=paper.current.getBoundingClientRect()
        drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,width,height,origin:pos[key]}
        pick(key);move(key)
      },
      onPointerMove:e=>{
        const p=drag.current
        if(!p||p.id!==e.pointerId)return
        setPosition(key,p.origin[0]+100*(e.clientX-p.x)/p.width,p.origin[1]+100*(e.clientY-p.y)/p.height)
      },
      onLostPointerCapture:e=>{if(drag.current?.id===e.pointerId){drag.current=null;move('')}},
      onKeyDown:e=>{
        const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
        if(!delta)return
        e.preventDefault()
        const [x,y]=pos[key], by=e.shiftKey?5:1
        setPosition(key,x+delta[0]*by,y+delta[1]*by)
      },
    }
  }
  function reset(){
    edit(heading);place(start);pick('title')
    drag.current=null;move('')
  }
  const changed=copy!==heading || pos!==start
  return <figure className="fmDemo" aria-label="Interactive sample poster">
    <div className="fmProof">
      <i/><i/><i/><i/>
      <div className="fmSheet" ref={paper} data-moving={moving} data-active={active}>
        <div className="fmPrintHead">
          <b><svg viewBox="0 0 32 32" aria-hidden="true">{[0,1,2,3,4,5].map(i=>
            <ellipse key={i} cx="16" cy="16" rx="15" ry="5.3" transform={`rotate(${30*i} 16 16)`}/>)}</svg>Open Press</b>
          <span>Community print studio</span>
        </div>
        <button className="fmArtwork" type="button" style={location('print')} {...controls('print')}>{ink}</button>
        <div className="fmType" style={location('title')}>
          <textarea ref={type} value={copy} wrap="off" rows={2} maxLength={52}
            spellCheck="false" aria-label="Edit sample headline" aria-describedby="fmDemoHelp"
            onChange={e=>edit(e.target.value.split('\n').slice(0,3).join('\n'))}
            onFocus={()=>pick('title')}
            onBlur={()=>{if(!copy.trim())edit(heading)}}
            onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.blur()}}}/>
          <i/><i/><i/><i/>
          <button type="button" className="fmDragHandle" {...controls('title')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" aria-hidden="true">
              <path d="M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4"/>
            </svg>
          </button>
        </div>
        <div className="fmPrintFoot"><span>10 am – 2 pm</span><span>Free admission</span><span>Brooklyn, NY</span></div>
      </div>
    </div>
    <figcaption>
      <span id="fmDemoHelp"><I n="edit" size={15}/> <span>Edit the title. Drag the handle or artwork.</span></span>
      <button type="button" onClick={reset} disabled={!changed} aria-label="Reset example"><I n="history" size={15}/> Reset</button>
    </figcaption>
  </figure>
}
