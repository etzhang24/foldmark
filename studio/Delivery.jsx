import React, {useEffect, useRef, useState} from 'react'
import {Btn, Modal} from './ui.jsx'
import {orgAPI} from './workspace.js'
import {downloadKit, prepareDelivery, downloadRelease} from './publish.js'
import styles from './delivery.css'

function BuildKey({value}) {
  const field = useRef()
  const [note,setNote] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setNote('Copied. Paste the key into the production secret in Cloudflare.')
    } catch {
      if (field.current) field.current.type='text'
      field.current?.focus()
      field.current?.select()
      setNote('Copy the selected key manually.')
    }
  }
  return <div className="fmDeliveryKey">
    <div className="row">
      <input type="password" ref={field} autoComplete="off" aria-label="Build key" readOnly value={value}
        onFocus={e=>e.currentTarget.select()}/>
      <Btn className="border" i="copy" onClick={copy}>Copy key</Btn>
    </div>
    <small role="status">{note || 'This key appears once. Copy it before leaving.'}</small>
  </div>
}

function Connect({status, secret, busy, run, confirm, cancel}) {
  const [host,setHost] = useState(status.host||'')
  const hook = useRef()
  // The server prepends the connection owner. That permission is permanent
  // for this connection, so only the remaining staff are editable.
  const [addresses,setAddresses] = useState((status.publishers||[]).slice(1).join(', '))
  function connect(e) {
    e.preventDefault()
    const publishers = [...new Set(addresses.toLowerCase().split(/[,;\s]+/).filter(Boolean))]
    run('deliveryConnect', {
      host:host.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,''),
      hook:hook.current.value.trim(), proof:status.proof, publishers
    })
  }
  const kit = <Btn className="border" i="download" disabled={!!busy} onClick={()=>run('kit')}>Download setup kit</Btn>
  return <>
    {!status.connected && <>
      <p>Your organization owns its hosting. Columbia Software Solutions can help you connect it once. After that, your publishers can go live without waiting for approval.</p>
      <h3>1. Download the setup kit</h3>
      <p>Share the ZIP with the person managing your website. They’ll find instructions in <strong>SETUP.md</strong>.</p>
      {kit}
      <h3>2. Give your host a build key</h3>
      <p>Generate the private key when you’re ready to paste it into Cloudflare. Keep it out of GitHub and messages.</p>
      <details>
        <summary>GitHub and Cloudflare settings</summary>
        <p>Place the unzipped files at the root of a new private GitHub repository your organization owns. Connect it to a new project in your Cloudflare Pages account.</p>
        <dl>
          <dt>Build command</dt><dd>node build.mjs</dd>
          <dt>Output directory</dt><dd>dist</dd>
          <dt>Production secret</dt><dd>FOLDMARK_BUILD_KEY</dd>
        </dl>
        <p>Save the key as an encrypted production secret before the first build.</p>
      </details>
      {secret && <BuildKey key={status.proof} value={secret}/>}
      {status.setup ? <Btn disabled={!!busy} onClick={()=>confirm('deliverySetup')}>Replace build key</Btn> :
        <Btn className="primary" disabled={!!busy} onClick={()=>run('deliverySetup')}>Generate build key</Btn>}
    </>}
    {status.setup && <form onSubmit={connect} autoComplete="off">
      <h3>{status.connected?'Edit connection':'3. Connect your Pages project'}</h3>
      <p>{status.connected?'Enter the production deploy hook again to save any changes.' :
        'After the placeholder page builds, create a deploy hook for your production branch in Pages settings. Keep the hook private.'}</p>
      <label>Pages address
        <input required type="text" placeholder="example.pages.dev" value={host} autoCapitalize="none" spellCheck={false} onChange={e=>setHost(e.target.value)}/>
      </label>
      <label>Production deploy hook
        <input ref={hook} required type="password" autoComplete="new-password" spellCheck={false} placeholder="Paste the private hook URL"/>
      </label>
      <label>Publisher emails (optional)
        <textarea rows="2" value={addresses} placeholder="director@example.org, editor@example.org" autoCapitalize="none" spellCheck={false} onChange={e=>setAddresses(e.target.value)}/>
        <small>Add up to 20 approved staff emails, separated by commas. The person who connects hosting can always publish.</small>
      </label>
      <div className="row">
        <Btn type="submit" className="primary" disabled={!!busy}>{status.connected?'Save connection':'Verify and connect'}</Btn>
        {status.connected && <Btn disabled={!!busy} onClick={cancel}>Cancel</Btn>}
      </div>
    </form>}
  </>
}

export function Delivery({workspace,close}) {
  const {id} = workspace
  const [status,setStatus] = useState(null)
  const [stage,setStage] = useState(null)
  const [secret,setSecret] = useState('')
  const [editing,setEditing] = useState(false)
  const [review,setReview] = useState(null)
  const [pending,setPending] = useState('')
  const [checked,setChecked] = useState(false)
  const [busy,setBusy] = useState('Checking hosting…')
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const top = useRef()
  const lock = useRef(false)
  const active = stage?.versions.find(v=>v.id===stage.current)
  const release = status?.release
  const prior = status?.prior
  const deployed = !!release && status.deployed===release.id
  const target = status?.host
  const destination = target && /^[a-z0-9-]+\.pages\.dev$/i.test(target) ? 'https://'+target : null

  useEffect(()=>{
    const controller = new AbortController()
    run('deliveryStatus',{},controller.signal)
    return ()=>controller.abort()
  },[id])
  useEffect(()=>{
    if (error || notice || pending || editing) top.current?.focus()
  },[error,notice,pending,editing])

  function confirm(action) {
    setChecked(false);setError('');setNotice('');setPending(action)
    if (!action) setReview(null)
  }
  async function run(action, params={}, signal) {
    if (lock.current && action!=='deliveryStatus') return
    lock.current = action!=='deliveryStatus'
    setError('');setNotice('')
    setBusy({
      deliveryStatus:'Checking hosting…', deliverySetup:'Creating build key…',
      deliveryConnect:'Verifying your Pages project…', deliveryDisconnect:'Disconnecting hosting…',
      kit:'Preparing setup kit…', prepare:'Checking staged pages…', backup:'Preparing download…'
    }[action] || 'Sending the release to your host…')
    try {
      if (action==='kit') return await downloadKit(id)
      if (action==='backup') return await downloadRelease(review.archive)
      if (action==='prepare') {
        const result = await prepareDelivery(id,stage.current,setBusy)
        if (result.version!==active.version) throw Error('Staging changed. Refresh before preparing again.')
        setReview(result);confirm('deliveryPublish')
        return
      }
      if (action==='deliveryDisconnect') params.proof = status.proof
      if (['deliveryPublish','deliveryRetry','deliveryRollback'].includes(action)) params.host = target
      if (action==='deliveryPublish') {
        params.expected = stage.current
        params.archive = review.archive
        params.previous = release?.id || null
      }
      if (action==='deliveryRetry' || action==='deliveryRollback') params.previous = release.id
      const {key,triggered,...next} = await orgAPI(action,{id,...params},signal)
      if (signal?.aborted) return
      setStatus(next);setSecret(key||'');setEditing(false);confirm('')
      if (action==='deliverySetup') setNotice('Your build key is ready in step 2.')
      if (action==='deliveryConnect') setNotice('Hosting connected. You can prepare a staged version for publication.')
      if (action==='deliveryDisconnect') setNotice('Disconnected. Your host keeps the last deployed site online.')
      if (triggered===true) setNotice('Build requested. Refresh in a few minutes to check the deployment.')
      if (triggered===false) setError('The release is saved, but the build request failed. Check your deploy hook, then retry.')
      if (next.connected && next.canPublish && ['deliveryStatus','deliveryConnect'].includes(action)) {
        setStage(null)
        const current = await orgAPI('stageStatus',{id},signal)
        if (!signal?.aborted) setStage(current)
      }
    } catch (e) {
      if (signal?.aborted) return
      const uncertain = ['deliveryPublish','deliveryRetry','deliveryRollback','deliveryDisconnect'].includes(action)
      if (uncertain) {setStatus(null);confirm('')}
      setError((e.message || 'The request could not be completed.') + (uncertain?' Refresh to check the result before trying again.':''))
    } finally {
      if (!signal?.aborted) {lock.current=false;setBusy('')}
    }
  }
  function dismiss(e) {
    if (lock.current) return e?.preventDefault()
    close()
  }

  const prompts = {
    deliverySetup:['Replace the build key?', 'The old key will stop working. Update the production secret in Pages before building again.', 'Replace key'],
    deliveryDisconnect:['Disconnect hosting?', 'Your current site stays online at '+target+'. Foldmark will remove the build key, connection and saved release archives. Save a backup first. You’ll need to reconnect before publishing again.', 'Disconnect hosting'],
    deliveryPublish:['Publish version '+review?.version+'?', 'This replaces the website at '+target+' and any custom domains attached to this project.', 'Publish to live site'],
    deliveryRetry:['Retry version '+release?.version+'?', 'This requests another production build on '+target+'. The previous build may still be running.', 'Retry build'],
    deliveryRollback:['Restore version '+prior?.version+'?', 'This sends the previous release to '+target+' and any attached domains. Your draft and staging site stay unchanged.', 'Restore live version']
  }
  const refresh = <Btn className="border" disabled={!!busy} onClick={()=>run('deliveryStatus')}>Refresh status</Btn>

  return <Modal title="Live site" close={dismiss}>
    <style>{styles}</style>
    <div className="fmDelivery">
      <div tabIndex={-1} ref={top} className="fmDeliveryTop">
        {notice && <p role="status" className="fmDeliveryNote">{notice}</p>}
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">{busy}</p>}
        {pending && <h3>{prompts[pending][0]}</h3>}
      </div>
      {!status && !busy && refresh}
      {pending ? <>
        <p>{prompts[pending][1]}</p>
        {pending==='deliveryPublish' && review && <>
          <div className="fmDeliveryPanel">
            <strong>{review.count} {review.count===1?'page':'pages'} · {review.local} assets included</strong>
            {!!review.external && <p className="fmDeliveryWarning">{review.external} {review.external===1?'asset still loads':'assets still load'} from other sites. Some files may disappear when you switch domains.</p>}
            <p>This is a static copy. Scripts, forms and embedded payments won’t work. Check donation links, missing pages and external files before replacing your site or changing DNS.</p>
            <Btn i="download" className="border" disabled={!!busy} onClick={()=>run('backup')}>Download this release</Btn>
          </div>
          <label className="fmDeliveryConsent">
            <input type="checkbox" checked={checked} disabled={!!busy} onChange={e=>setChecked(e.target.checked)}/>
            <span>I reviewed version {review.version} and approve publishing this copy to <strong>{target}</strong>.</span>
          </label>
        </>}
        <div className="row">
          <Btn className="border" disabled={!!busy} onClick={()=>confirm('')}>Cancel</Btn>
          <Btn className="primary" disabled={!!busy || (pending==='deliveryPublish' && !checked)} onClick={()=>run(pending)}>{prompts[pending][2]}</Btn>
        </div>
      </> : status && <>
        {editing || !status.connected ? status.canManage ?
          <Connect status={status} secret={secret} busy={busy} run={run} confirm={confirm} cancel={()=>setEditing(false)}/> :
          <><p>Hosting isn’t connected. Ask the person who requested access to set it up with Columbia Software Solutions. You can keep editing and sharing your staging site.</p>{refresh}</>
        : <>
          <div className="fmDeliveryPanel">
            <strong>{destination ? <a href={destination} target="_blank" rel="noopener noreferrer">{target} ↗</a> : target}</strong>
            <p>{!release ? 'Connected. No releases yet.' : deployed ?
              'Version '+release.version+' confirmed on Pages.' :
              status.checked ? 'Waiting for Pages to confirm version '+release.version+'.' :
              'Version '+release.version+' is saved. Deployment hasn’t been verified yet.'}</p>
            <div className="row">
              {refresh}
              {status.canPublish && release && !deployed && <Btn disabled={!!busy} onClick={()=>confirm('deliveryRetry')}>Retry build</Btn>}
            </div>
          </div>
          {status.canPublish ? <>
            <h3>Publish from staging</h3>
            {active ? <>
              <p>Review version {active.version} before publishing. Any edits made since you last updated staging stay in the draft.</p>
              <Btn className="primary" disabled={!!busy} onClick={()=>run('prepare')}>Prepare version {active.version} for publishing</Btn>
            </> : <p>{stage ? 'Choose Staging in the editor and publish a private preview first. Then come back here to review it.' : 'Refresh to check which version is on staging.'}</p>}
            {prior && release && <details>
              <summary>Restore a previous release</summary>
              <p>Version {prior.version} was the previous release. Review the destination before you restore it.</p>
              <Btn className="border" disabled={!!busy} onClick={()=>confirm('deliveryRollback')}>Restore version {prior.version}</Btn>
            </details>}
          </> : <p>Your team can edit and share previews. Ask the person who connected hosting for permission to publish.</p>}
          <details open={!release}>
            <summary>Connect your own domain</summary>
            <p>Test the Pages address first. Check images, links and donations. When ready, your organization adds its domain in Pages and updates DNS once. Publishing here won’t change DNS.</p>
          </details>
          {status.canManage && <details>
            <summary>Hosting and publishers</summary>
            <p>Your organization controls this Pages project. Re-enter the deploy hook to change the project or update who can publish.</p>
            <div className="row">
              <Btn className="border" disabled={!!busy} onClick={()=>{confirm('');setEditing(true)}}>Edit connection</Btn>
              <Btn className="danger" disabled={!!busy} onClick={()=>confirm('deliveryDisconnect')}>Disconnect hosting</Btn>
            </div>
          </details>}
        </>}
      </>}
    </div>
  </Modal>
}
