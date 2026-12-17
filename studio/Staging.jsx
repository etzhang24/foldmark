import React, {useEffect, useRef, useState} from 'react'
import {Btn, Modal} from './ui.jsx'
import {orgAPI} from './workspace.js'
import {teamLink, guestLink, openTeam} from './stageLinks.js'
import styles from './staging.css'

const when = value => new Date(value).toLocaleString(undefined, {
  month:'short', day:'numeric', hour:'numeric', minute:'2-digit'
})

function CopyLink({url, guest=false, disabled}) {
  const input = useRef()
  const [result, setResult] = useState('')
  const label = guest ? 'guest link' : 'team link'
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setResult('Copied')
    } catch {
      input.current?.focus()
      input.current?.select()
      setResult('Select the link and copy it manually.')
    }
  }
  return <div className="fmStageLink">
    <div className="row">
      <input ref={input} aria-label={guest?'Guest link':'Team link'} readOnly value={url}
        onFocus={e=>e.currentTarget.select()} onClick={e=>e.currentTarget.select()}/>
      <Btn className="border" i={result==='Copied'?'check':'copy'} onClick={copy} disabled={disabled}>
        Copy {label}
      </Btn>
    </div>
    {result && <small role="status">{result==='Copied'?'Link copied.':result}</small>}
  </div>
}

export function Staging({workspace, version, dirty, save, close}) {
  const {id} = workspace
  const [status, setStatus] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState('stageStatus')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const heading = useRef(null)
  const active = status?.versions.find(item=>item.id===status.current)
  const guest = status?.guest
  const needsSave = dirty || !version
  const stale = status?.versions.some(item=>item.version>version)
  const update = needsSave || active?.version!==version
  const publishLabel = active ? 'Update staging' : 'Publish to staging'
  const endGuest = guest ? ' The guest link will stop working.' : ''

  useEffect(()=>{
    const controller = new AbortController()
    run('stageStatus', undefined, controller.signal)
    return ()=>controller.abort()
  },[id])
  useEffect(()=>{
    if (confirm || error || notice) heading.current?.focus()
  },[confirm,error,notice])

  async function run(action, target, signal) {
    setError('');setNotice('');setBusy(action)
    try {
      if (action==='open') {
        await openTeam(id)
        return
      }
      const data = {id}
      if (action!=='stageStatus') data.expected = status.current
      if (action==='stagePublish') data.version = needsSave ? await save() : version
      if (action==='stageRollback') data.target = target
      const next = await orgAPI(action, data, signal)
      if (signal?.aborted) return
      setStatus(next)
      setNotice({
        stagePublish:active?'Staging updated. Your team can use the same link.':'Your staging site is ready.',
        stageRollback:'Staging restored. Your draft is unchanged.',
        stageGuest:'Guest link ready. Copy it before closing this window.',
        stageRevoke:'The guest link has been revoked.',
        stageOff:'Staging is off. Your draft is unchanged.'
      }[action] || '')
    } catch (e) {
      if (signal?.aborted) return
      // A lost response can mean the change succeeded. Read the current
      // status before offering another change or showing an old guest link.
      if (action!=='open') setStatus(null)
      setError(e.message || 'We couldn’t reach your staging site. Please try again.')
    } finally {
      if (!signal?.aborted) {setBusy('');setConfirm(null)}
    }
  }
  function ask(action, title, text, label, target) {
    setError('');setNotice('');setConfirm({action,title,text,label,target})
  }
  function publish() {
    if (!active) return run('stagePublish')
    ask('stagePublish','Update the team preview?',
      (needsSave?'We’ll save your edits for the team and update the preview.':'The team link will now show version '+version+'.')+
      ' Your live site stays the same.'+endGuest,'Update staging')
  }
  function dismiss(e) {
    if (busy && busy!=='stageStatus') return e?.preventDefault()
    close()
  }

  return <Modal title="Staging site" close={dismiss}>
    <style>{styles}</style>
    <div className="fmStage">
      <div className="fmStageTop" tabIndex={-1} ref={heading}>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status" className="fmStageNotice">{notice}</p>}
        {busy && <p role="status">{busy==='stageStatus'?'Checking staging…':busy==='open'?'Opening preview…':'Updating staging…'}</p>}
        {confirm && <h3>{confirm.title}</h3>}
      </div>
      {!status && !busy && <Btn className="border" onClick={()=>run('stageStatus')}>Refresh staging status</Btn>}
      {confirm ? <>
        <p>{confirm.text}</p>
        <div className="row fmStageActions">
          <Btn className="border" disabled={!!busy} onClick={()=>setConfirm(null)}>Cancel</Btn>
          <Btn className="primary" disabled={!!busy} onClick={()=>run(confirm.action,confirm.target)}>{confirm.label}</Btn>
        </div>
      </> : status && <>
        {active ? <>
          <div className="row between fmStageVersion">
            <strong>Version {active.version} on staging</strong><small>{when(active.createdAt)}</small>
          </div>
          <p>Only approved team members can open this link after signing in. It stays the same when you update staging.</p>
          <CopyLink url={teamLink(id)} disabled={!!busy}/>
          <div className="row fmStageActions">
            <Btn className="primary" i="eye" onClick={()=>run('open')} disabled={!!busy}>Open staging site</Btn>
            {update && !stale && <Btn className="border" onClick={publish} disabled={!!busy}>{publishLabel}</Btn>}
          </div>
          <p>{update && !stale ? 'Your latest edits aren’t on staging yet. ' : ''}Changes here leave your live site untouched.</p>
        </> : <>
          <p>Give your team a private link to review a copy of <strong>{new URL(workspace.url).hostname}</strong>. Your live website stays the same.</p>
          <p>Only approved members can sign in to view the copy. Forms, donations and outside links are off.</p>
          {!stale && <>
            <Btn className="primary full" i="upload" onClick={publish} disabled={!!busy}>{publishLabel}</Btn>
            <small>{needsSave?'This saves your draft for the team first. ':''}Future edits stay in the draft until you update staging.</small>
          </>}
        </>}
        {stale && <p role="alert">Your team has a newer draft. Download a copy of any unsaved work, then reopen the workspace before updating staging.</p>}
        {active && <details open={!!guest}>
          <summary>Guest access{guest?' · Link active':''}</summary>
          <p>{guest ? 'Anyone with the guest link can view version '+guest.version+' without signing in until '+when(guest.expires)+'.' :
            'Share a view-only link with someone outside your team. Anyone with it can view this version for seven days without signing in.'} Updating staging ends guest access.</p>
          {guest && status.token && <CopyLink key={status.token} url={guestLink(id,status.token)} guest disabled={!!busy}/>}
          {guest && !status.token && <p>For privacy, we only show the link when you create it. Replace it to get a new one.</p>}
          <div className="row fmStageActions">
            <Btn className="border" i="link" disabled={!!busy} onClick={()=>ask('stageGuest',guest?'Replace the guest link?':'Create a guest link?',
              (guest?'The previous link will stop working. ':'')+'Anyone with the new link can view version '+active.version+
              ' for seven days. You can revoke access at any time. Only share content approved for outside review.',
              'Create 7-day link')}>{guest?'Replace guest link':'Create guest link'}</Btn>
            {guest && <Btn className="danger" disabled={!!busy} onClick={()=>ask('stageRevoke','Revoke the guest link?',
              'Guests will lose access. The team link will still work.','Revoke link')}>Revoke guest link</Btn>}
          </div>
        </details>}
        {status.versions.length>0 && <details>
          <summary>Version history</summary>
          <p>The last five versions are kept here. Restoring a version only changes staging.</p>
          {status.versions.map(item=><div className="row between fmStageEntry" key={item.id}>
            <div>Version {item.version}<small>{when(item.createdAt)}</small></div>
            {item.id===status.current ? <strong>On staging</strong> :
              <Btn className="border" disabled={!!busy} onClick={()=>ask('stageRollback','Restore version '+item.version+'?',
                'The team link will show this version. Your draft and live site stay the same.'+endGuest,
                'Restore to staging',item.id)}>Restore</Btn>}
          </div>)}
        </details>}
        {active && <div className="fmStageStop">
          <Btn className="danger" disabled={!!busy} onClick={()=>ask('stageOff','Turn off staging?',
            'Your team link will stop working until you publish to staging again.'+endGuest+' Your draft and live site stay the same.',
            'Turn off staging')}>Turn off staging</Btn>
        </div>}
      </>}
    </div>
  </Modal>
}
