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

function PagesSetup({status, secret, busy, run, confirm, cancel}) {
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
      <p>Use this option if your team prefers to manage its own Cloudflare Pages builds.</p>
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

const starter = 'https://deploy.workers.cloudflare.com/?url=https://github.com/etzhang24/foldmark/tree/main/launch'
const workerHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2}workers\.dev$/
const siteHost = value => String(value||'').trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'')
function deploymentURL(raw) {
  try {
    const url = new URL(raw)
    if (url.origin==='https://deploy.workers.cloudflare.com' && !url.username && !url.password &&
        url.searchParams.get('url')===new URL(starter).searchParams.get('url')) return url.href
  } catch {}
  return starter
}

function SetupCode({value}) {
  const field=useRef()
  const [copied,setCopied]=useState('')
  async function copy(){
    try {
      await navigator.clipboard.writeText(value)
      setCopied('Copied. Keep this code private.')
    }catch{
      if(!field.current)return
      field.current.type='text'
      field.current.focus()
      field.current.select()
      setCopied('Copy the selected code, then paste it in Cloudflare.')
    }
  }
  return <div className="fmDeliveryKey">
    <div className="row">
      <input type="password" aria-label="Setup code" readOnly ref={field} autoComplete="off" value={value}
        onBlur={e=>{e.currentTarget.type='password'}} onFocus={e=>e.currentTarget.select()}/>
      <Btn className="border" i={copied.startsWith('Copied')?'check':'copy'} onClick={copy}>Copy setup code</Btn>
    </div>
    <small role="status">{copied || 'Keep this window open. Only paste the code into Cloudflare.'}</small>
  </div>
}

function Launch({id,status,code,deployUrl,busy,run,confirm,cancel}){
  const [candidate,setCandidate]=useState(status.candidate || '')
  const [manual,setManual]=useState(false)
  const [host,setHost]=useState('')
  const [addresses,setAddresses]=useState((status.publishers||[]).slice(1).join(', '))
  const [unavailable,setUnavailable]=useState(false)
  const [expired,setExpired]=useState(!!status.expires && Date.now()>=status.expires)
  useEffect(()=>{
    if(status.connected||!status.expires)return
    const timer=setTimeout(()=>setExpired(true),Math.max(0,status.expires-Date.now()))
    return ()=>clearTimeout(timer)
  },[status.connected,status.expires])
  const selected=status.connected?status.host:manual?siteHost(host):candidate
  const valid=!!selected && workerHost.test(selected)

  useEffect(()=>{
    if(!status.setup || status.connected || candidate || manual || expired)return
    let timer,controller,wait=5000,active=true
    async function check(){
      if(!active||document.hidden||controller)return
      clearTimeout(timer)
      controller=new AbortController()
      try {
        const timeout=setTimeout(()=>controller?.abort(),12000)
        const result=await orgAPI('deliveryCandidate',{id},controller.signal).finally(()=>clearTimeout(timeout))
        if(!active)return
        if(workerHost.test(result.candidate))setCandidate(result.candidate)
        setUnavailable(false)
        wait=Math.min(wait+1500,15000)
      }catch{
        if(active){setUnavailable(true);wait=Math.min(wait*2,30000)}
      }finally{
        controller=null
        if(active)timer=setTimeout(check,wait)
      }
    }
    timer=setTimeout(check,5000)
    document.addEventListener('visibilitychange',check)
    window.addEventListener('focus',check)
    return ()=>{
      active=false;clearTimeout(timer);controller?.abort()
      document.removeEventListener('visibilitychange',check)
      window.removeEventListener('focus',check)
    }
  },[id,status.setup,status.connected,candidate,manual,expired])

  function finish(event){
    event.preventDefault()
    if(!valid||busy)return
    run('deliveryFinish',{host:selected,proof:status.proof,
      publishers:[...new Set(addresses.toLowerCase().split(/[,;\s]+/).filter(Boolean))]})
  }
  const publishers=<label>Publisher emails (optional)
    <textarea rows="2" value={addresses} onChange={e=>setAddresses(e.target.value)}
      placeholder="director@example.org, editor@example.org" spellCheck={false} autoCapitalize="none"/>
    <small>You can publish. Add up to 20 approved teammates, separated by commas. Everyone else can still edit and preview.</small>
  </label>
  if(status.connected)return <form onSubmit={finish}>
    <h3>Who can publish?</h3>
    <p>Selected staff can update <strong>{status.host}</strong> and its connected domains without a CSS review.</p>
    {publishers}
    <div className="row">
      <Btn type="submit" className="primary" disabled={!!busy}>Save publishers</Btn>
      <Btn onClick={cancel} disabled={!!busy}>Cancel</Btn>
    </div>
  </form>
  if(!status.setup)return <div className="fmLaunch">
    <p>Set up hosting in your organization’s accounts. You keep the site, its files and your domain.</p>
    <ol className="fmLaunchSteps">
      <li><strong>Get a private setup code</strong><small>It links this workspace to your new site.</small></li>
      <li><strong>Sign in to Cloudflare and GitHub</strong><small>Cloudflare creates a copy of the site software and sets up storage for you.</small></li>
      <li><strong>Confirm your new address</strong><small>Test it before you move your existing domain.</small></li>
    </ol>
    <Btn className="primary full" i="arrow" disabled={!!busy} onClick={()=>run('deliveryStart')}>Connect your website</Btn>
    <small className="fmLaunchFine">Your current website stays online throughout setup.</small>
  </div>

  if(expired)return <>
    <h3>Your setup code has expired</h3>
    <p>Create a new code and complete the connection within an hour. If you’ve already deployed a Worker, replace its FOLDMARK_CODE secret under Settings → Variables and Secrets, then visit the site again.</p>
    <Btn className="primary" disabled={!!busy} onClick={()=>run('deliveryStart')}>Get a new setup code</Btn>
  </>
  return <div className="fmLaunch">
    {!candidate && <>
      <h3>1. Copy your private code</h3>
      {code ? <SetupCode value={code}/> :
        <p>If you’ve already entered your code in Cloudflare, finish the setup there. For privacy, Foldmark shows a code only once.</p>}
      {!code && <Btn className="border" disabled={!!busy} onClick={()=>confirm('deliveryStart')}>Get a new setup code</Btn>}
      {status.expires && <small>Finish connecting by {new Date(status.expires).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}.</small>}
      <h3>2. Set up hosting in Cloudflare</h3>
      <p>Use your organization’s accounts. Select <strong>Create private Git repository</strong>, name your project and leave the D1 database set to <strong>Create new</strong>. Paste your code into <code>FOLDMARK_CODE</code> and choose <strong>Deploy</strong>.</p>
      <a className="btn primary" href={deploymentURL(deployUrl)} target="_blank" rel="noopener noreferrer">Open Cloudflare ↗</a>
      <p className="fmLaunchVisit">Once Cloudflare says the build is ready, <strong>visit the new website</strong> and return to this tab. If you see “There is nothing here yet,” wait a minute and refresh the new site.</p>
    </>}
    <form onSubmit={finish} autoComplete="off">
      <h3>{candidate?'Confirm your hosting address':'3. Confirm your new address'}</h3>
      {manual ? <>
        <label>Cloudflare website address
          <input type="text" placeholder="your-site.team.workers.dev" value={host} required
            spellCheck={false} autoCapitalize="none" onChange={e=>setHost(e.target.value)}/>
          <small>{host&&!valid?'Use the full workers.dev address without a path.':'Copy the workers.dev address from the website you just opened.'}</small>
        </label>
        <Btn disabled={!!busy} onClick={()=>setManual(false)}>{candidate?'Use detected address':'Detect automatically'}</Btn>
      </> : <>
        {candidate ? <div className="fmDeliveryPanel">
          <strong>{candidate}</strong>
          <p>Check that this matches the site you just created. Connecting won’t publish anything or move your domain.</p>
        </div> : <p role="status" className="fmLaunchWaiting">
          {unavailable?'We couldn’t check automatically. Paste your address below or wait for another check.':'Waiting for you to visit the new website…'}
        </p>}
        <Btn className="fmLaunchFallback" disabled={!!busy} onClick={()=>setManual(true)}>{candidate?'Use a different address':'Enter address manually'}</Btn>
      </>}
      {valid && <>
        <details><summary>Let teammates publish too</summary>{publishers}</details>
        <Btn type="submit" className="primary full" disabled={!!busy}>Connect this address</Btn>
      </>}
    </form>
    <details>
      <summary>Other setup options</summary>
      <div className="row">
        {(code||candidate) && <Btn disabled={!!busy} className="border" onClick={()=>confirm('deliveryStart')}>Replace setup code</Btn>}
        <Btn disabled={!!busy} className="border" onClick={()=>confirm('deliverySetup')}>Switch to Cloudflare Pages</Btn>
      </div>
    </details>
  </div>
}

function DomainSteps({status,workspace,busy,refresh}){
  const automatic=status.mode==='auto'
  let host=status.customDomain
  if(!host){try{host=new URL(workspace.url).hostname}catch{host='your domain'}}
  const dashboard=automatic && workerHost.test(status.host)?
    'https://dash.cloudflare.com/?to=/:account/workers/services/view/'+status.host.split('.')[0]+'/production/domains':
    'https://dash.cloudflare.com/'
  return <details>
    <summary>{status.domainReady?'Connected domain':'Connect your own domain'}</summary>
    {automatic && (!status.release||status.deployed!==status.release.id)?
      <p>Publish a version to <strong>{status.host}</strong> first. When it’s verified, come back here to connect <strong>{host}</strong>. Your existing domain stays as it is.</p>:
      status.domainReady?<p>The website at <strong>{host}</strong> is connected to this project.</p>:<>
      <p>First check your published copy at <strong>{status.host}</strong>. Test the menus, images and donation links. Save a copy of your DNS settings and keep your old site running during the switch.</p>
      {automatic?<ol className="fmDomainSteps">
        <li>Open the Cloudflare account managing <strong>{host}</strong>. Find your Worker <strong>{status.host.split('.')[0]}</strong> under Workers &amp; Pages.</li>
        <li>Choose <strong>Domains → Add Domain</strong>. If you see an older dashboard, use <strong>Settings → Domains &amp; Routes → Add → Custom Domain</strong>.</li>
        <li>Select your domain and confirm the exact address <strong>{host}</strong>. Review the proposed DNS changes carefully before confirming. Keep your email records intact.</li>
      </ol>:<p>In your Pages project, open <strong>Custom domains</strong> and add <strong>{host}</strong>. Follow Cloudflare’s DNS instructions. Preserve your email records.</p>}
      <div className="row">
        <a className="btn border" target="_blank" rel="noopener noreferrer" href={dashboard}>Open domain settings ↗</a>
        {automatic && <Btn disabled={busy} onClick={refresh}>Check domain</Btn>}
      </div>
      <small className="fmDomainHint">{automatic && 'Keep the workers.dev address enabled for future updates. '}Foldmark never changes DNS. If Cloudflare doesn’t manage your domain yet, ask your domain administrator to help with the switch.</small>
    </>}
  </details>
}

export function Delivery({workspace,close}) {
  const {id} = workspace
  const [status,setStatus] = useState(null)
  const [stage,setStage] = useState(null)
  const [secret,setSecret] = useState('')
  const [setupCode,setSetupCode] = useState('')
  const [deployUrl,setDeployUrl] = useState('')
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
  const automatic = status?.mode==='auto'
  const destination = target && (automatic?workerHost:/^[a-z0-9-]+\.pages\.dev$/i).test(target) ? 'https://'+target : null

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
  async function run(action, params={}, signal, checkDomain=false) {
    if (lock.current && action!=='deliveryStatus') return
    lock.current = action!=='deliveryStatus'
    setError('');setNotice('')
    setBusy({
      deliveryStatus:'Checking hosting…', deliverySetup:'Creating build key…',
      deliveryStart:'Creating a private setup code…', deliveryFinish:'Verifying your website…',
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
      const {key,code,deployUrl:url,triggered,...next} = await orgAPI(action,{id,...params},signal)
      if (signal?.aborted) return
      setStatus(next);setSecret(key||'');setSetupCode(code||'');setDeployUrl(url||'');setEditing(false);confirm('')
      if (checkDomain) {
        if (next.domainReady) setNotice('Your domain is connected.')
        else setNotice('Your domain isn’t showing this site yet. Cloudflare changes can take time. Check again in a few minutes.')
      }
      if (action==='deliverySetup') setNotice('Your build key is ready in step 2.')
      if (action==='deliveryFinish' && status.connected) setNotice('Publisher permissions saved.')
      else if (action==='deliveryConnect' || action==='deliveryFinish') setNotice('Hosting connected. You can prepare a staged version for publication.')
      if (action==='deliveryDisconnect') setNotice('Disconnected. Your host keeps the last deployed site online.')
      if (next.mode==='auto') {
        if(triggered===true && next.release && next.deployed===next.release.id) setNotice('Version '+next.release.version+' is live on '+next.host+'.')
        else if(triggered===true) setNotice('Release sent. Refresh to confirm the update.')
        else if(triggered===false) setError('The release is saved, but we couldn’t confirm delivery. Check your Cloudflare site, then try again.')
      } else if (triggered===true) setNotice('Build requested. Refresh in a few minutes to check the deployment.')
      else if (triggered===false) setError('The release is saved, but the build request failed. Check your deploy hook, then retry.')
      if (next.connected && next.canPublish && ['deliveryStatus','deliveryConnect','deliveryFinish'].includes(action)) {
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
    deliveryStart:['Replace the setup code?', 'Your previous code or build key will stop working. Use the new code in Cloudflare to finish setup.', 'Replace code'],
    deliverySetup:automatic?['Switch to Cloudflare Pages?', 'This cancels the current setup code and creates a Pages build key. You’ll set up your own GitHub repository and deploy hook.', 'Switch to Pages']:['Replace the build key?', 'The old key will stop working. Update the production secret in Pages before building again.', 'Replace key'],
    deliveryDisconnect:['Disconnect hosting?', 'Your current site stays online at '+target+'. Foldmark will remove the connection and saved release archives. Save a backup first. You’ll need to reconnect before publishing again.', 'Disconnect hosting'],
    deliveryPublish:['Publish version '+review?.version+'?', 'This replaces the website at '+target+' and any custom domains attached to this project.', 'Publish to live site'],
    deliveryRetry:['Retry version '+release?.version+'?', automatic?'Send this release to '+target+' and its connected domains again.':'This requests another production build on '+target+'. The previous build may still be running.', automatic?'Retry publishing':'Retry build'],
    deliveryRollback:['Restore version '+prior?.version+'?', 'This sends the previous release to '+target+' and any attached domains. Your draft and staging site stay unchanged.', 'Restore live version']
  }
  const refresh = <Btn className="border" disabled={!!busy} onClick={()=>run('deliveryStatus')}>Refresh status</Btn>

  const pages = <PagesSetup status={status} secret={secret} busy={busy} run={run} confirm={confirm} cancel={()=>setEditing(false)}/>
  const launch = <Launch key={status?.proof} id={id} status={status} code={setupCode} deployUrl={deployUrl} busy={busy} run={run} confirm={confirm} cancel={()=>setEditing(false)}/>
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
          status.connected || status.setup ? automatic ? launch : <>
            {pages}
            {!status.connected && <details>
              <summary>Prefer guided setup?</summary>
              <Btn className="border" disabled={!!busy} onClick={()=>confirm('deliveryStart')}>Switch to guided setup</Btn>
            </details>}
          </> : <>
            {launch}
            <details><summary>Advanced setup with Cloudflare Pages</summary>{pages}</details>
          </> :
          <><p>Hosting isn’t connected. Ask your workspace owner to set it up. You can keep editing and sharing your staging site.</p>{refresh}</>
        : <>
          <div className="fmDeliveryPanel">
            <strong>{destination ? <a href={destination} target="_blank" rel="noopener noreferrer">{target} ↗</a> : target}</strong>
            <p>{!release ? 'Connected. No releases yet.' : deployed ?
              'Version '+release.version+(automatic?' is live.':' confirmed on Pages.') :
              status.checked ? 'Waiting for '+(automatic?'your host':'Pages')+' to confirm version '+release.version+'.' :
              'Version '+release.version+' is saved. Deployment hasn’t been verified yet.'}</p>
            <div className="row">
              {refresh}
              {status.canPublish && release && !deployed && <Btn disabled={!!busy} onClick={()=>confirm('deliveryRetry')}>{automatic?'Retry publishing':'Retry build'}</Btn>}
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
          <DomainSteps status={status} workspace={workspace} busy={!!busy} refresh={()=>run('deliveryStatus',{},undefined,true)}/>
          {status.canManage && <details>
            <summary>Hosting and publishers</summary>
            <p>{automatic?'Your organization owns the Cloudflare site. Choose who can publish changes from this workspace.':'Your organization controls this Pages project. Re-enter the deploy hook to change the project or update who can publish.'}</p>
            <div className="row">
              <Btn className="border" disabled={!!busy} onClick={()=>{confirm('');setEditing(true)}}>{automatic?'Edit publishers':'Edit connection'}</Btn>
              <Btn className="danger" disabled={!!busy} onClick={()=>confirm('deliveryDisconnect')}>Disconnect hosting</Btn>
            </div>
          </details>}
        </>}
      </>}
    </div>
  </Modal>
}
