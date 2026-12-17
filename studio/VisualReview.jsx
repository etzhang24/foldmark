import React, {useState} from 'react'
import {Btn, Modal} from './ui.jsx'

export const visualCss = `
.vcheck{padding:12px;background:var(--hover);border-radius:12px;margin:12px 0;font-size:13px;line-height:1.45}
.vcheck p{font-size:13px;margin:8px 0}
.vcheck small{color:var(--dim);display:block}
.vcheck .vpics{display:grid;grid-template-columns:2fr 1fr;gap:8px;margin:10px 0}
.vcheck .vpics button{border:1px solid var(--line);background:white;overflow:hidden;display:grid;gap:5px;padding:4px 4px 6px;border-radius:8px;font-size:12px;cursor:zoom-in}
.vcheck .vpics button:hover{border-color:var(--blue)}
.vcheck .vpics img{width:100%;height:118px;object-fit:cover;object-position:top;min-width:0;border-radius:5px}
.vcheck .vtabs{display:flex;background:white;padding:3px;border-radius:8px;margin:6px 0}
.vcheck .vtabs button{padding:5px 8px;border-radius:6px;flex:1;font-weight:500}
.vcheck button[aria-pressed=true]{background:var(--soft);color:var(--blue)}
.vcheck summary{cursor:pointer;font-weight:500;margin-top:6px}
.vcheck progress{width:100%;accent-color:var(--blue);height:6px}
dialog:has(.vlarge){width:min(95vw,1110px);max-width:none}
.vlarge{background:var(--hover);padding:8px;border-radius:10px}
.vlarge img{width:auto;max-width:100%;display:block;margin:auto}
`
export function Views({views}) {
  const [large, enlarge] = useState('')
  if (!views) return null
  return <>
    <div className="vpics">
      {['Desktop', 'Phone'].map(device =>
        <button key={device} onClick={()=>enlarge(device)} aria-label={'Enlarge '+device.toLowerCase()+' preview'}>
          <img src={views[device.toLowerCase()]} alt=""/>{device}
        </button>)}
    </div>
    {large && <Modal title={large+' preview'} close={()=>enlarge('')}>
      <div className="vlarge"><img src={views[large.toLowerCase()]} alt={large+' view of the page'}/></div>
    </Modal>}
    {views.issues.length ? <details open><summary>{views.issues.length} layout {views.issues.length===1?'warning':'warnings'}</summary>
      {views.issues.map((issue,i)=><p key={i}>{issue}</p>)}</details> :
      <small>No overflow, overlaps or tiny text detected.</small>}
  </>
}

export function VisualReview({result}) {
  const [before, setBefore] = useState(false)
  return <div className="vcheck">
    <b>{result.passes} review passes</b>
    <div className="vtabs">
      <button aria-pressed={before} onClick={()=>setBefore(true)}>Before</button>
      <button aria-pressed={!before} onClick={()=>setBefore(false)}>Proposed</button>
    </div>
    <Views views={before?result.before:result.after}/>
    {result.notes.length>0 && <details open>
      <summary>Review notes</summary>
      {result.notes.map((x,i)=><p key={i}><b>{x.pass} · </b>{x.note}</p>)}
    </details>}
    {result.errors>0 && <p>There are still {result.errors} release checks to resolve before publishing.</p>}
  </div>
}

export function Progress({trace, cancel}) {
  const labels={capture:'Rendering desktop and phone',plan:'Studying the page',apply:'Trying changes on a copy',review:'Checking the revised layout',verify:'Final visual check'}
  return <div className="vcheck">
    <div role="status">
      <b>{labels[trace?.phase] || 'Preparing a preview'}…</b>
      {trace?.pass>0 && <small>Pass {trace.pass} of up to 3</small>}
      <progress aria-label="Preparing changes"/>
    </div>
    <Views views={trace?.views}/>
    {trace?.notes?.slice(-1).map(x=><p key={x.pass}>{x.note}</p>)}
    <Btn className="border full" onClick={cancel}>Stop review</Btn>
  </div>
}

// A local, explicit spacing command uses the same render and validation loop.
// Never send a layout check to a provider, even if Team AI is enabled.
export function spacingReview(space) {
  return ({context, visual})=>{
    if(visual.pass>1) return {ops:[],note:visual.issues.length
      ? 'Check the remaining warnings before applying.' : 'The new spacing passed the desktop and phone checks.'}
    const current = context.pages[0].sections
    const section = current.find(s=>s.id===context.section) || current[0]
    if(!section) throw Error('Add a visible section to this page first.')
    if(section.space===space) throw Error('That section already has this spacing.')
    return {ops:[{op:'sectionStyle',section:section.id,space}],note:'Checked the selected section with its new spacing.'}
  }
}
