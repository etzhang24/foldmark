import React, { useEffect, useRef, useState } from 'react'
import { Logo, Btn, I, Modal, Field } from './ui.jsx'
import css from './access.css'
import { PrintDemo } from './PrintDemo.jsx'

const statusLabel = {
  pending: 'Awaiting review',
  approved: 'Approved',
  declined: 'Declined',
  suspended: 'Access paused',
}
const decisionLabel = { approve:'Approve', decline:'Decline', suspend:'Pause access', restore:'Restore access' }
const message = e => String(e?.message || e || 'Something went wrong. Please try again.').slice(0,300)
const shortDate = value => {
  if (!value) return ''
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : ''
}
const questions=[
  ['Will my changes appear on our live site?', 'Saving and staging leave your live site alone. Once you connect your own Cloudflare project, designated staff can publish the staged version from Live site. Your organization owns the project and chooses when to connect its domain.'],
  ['Who manages our hosting?', 'Your organization owns its hosting and domain. Open Live site to set up a new site in your Cloudflare and GitHub accounts. Your team can publish updates without CSS review, and the published site stays online even if you disconnect Foldmark.'],
  ['How can I share a preview?', 'In the editor, choose Staging to put a copy on a private team link. Only approved teammates can open it. For an outside reviewer, you can create a separate seven-day guest link. Anyone with that link can view the staged version until it expires, you revoke it, or you change the staged version.'],
  ['Can everyone on our team sign in?', 'You can request access for a staff-only email domain. Once approved, colleagues can sign in with their own work emails. If you use a shared provider like Gmail or a campus address, each person can apply individually.'],
  ['Do I need a developer to get started?', 'Start with your work email and public homepage address. After CSS approves access, you can edit and preview without changing your hosting. The guided setup lets you test a new public address first. Only your domain administrator needs to approve a switch to your usual address.'],
  ['What happens to forms and donations?', 'Your live forms keep working as usual. Foldmark disables payments, form submissions and scripts in the editor. Some layouts may look different, and some exported images still load from the original site. Reconnect and test interactive features before publishing.'],
  ['How will I know when I’m approved?', 'Sign back in with the same email and check Your websites. Once approved, you’ll see Open workspace beside your site. If your team already uses Foldmark, try your staff email first.']
]
function Shell({children,user,logout}) {
  const [help,setHelp]=useState('')
  const close=()=>setHelp('')
  return <div className="fmGate">
    <style>{css}</style>
    <div className="fmBound">
      <header className="fmTop">
        <span className="brand"><span className="mark"><Logo/>Foldmark</span></span>
        {user ? <div className="fmAccount"><span>{user.email}</span><Btn className="border" onClick={()=>logout()}>Sign out</Btn></div>
          : <a className="fmCredit" href="https://www.columbiasoftwaresolutions.com/" target="_blank" rel="noopener noreferrer">Columbia Software Solutions<I n="arrow" size={14}/></a>}
      </header>
      <main>{children}</main>
      <footer>
        <span>{user?'Columbia Software Solutions':'Foldmark'}</span>
        <div className="fmLinks">
          {!user&&<button type="button" onClick={()=>setHelp('sample')}>Try a sample edit</button>}
          <button type="button" onClick={()=>setHelp('questions')}>Common questions</button>
        </div>
      </footer>
      {help==='sample'&&<Modal title="Try a sample edit" close={close}>
        <p>Edit the example below. Your changes disappear when you close it.</p>
        <PrintDemo/>
      </Modal>}
      {help==='questions'&&<Modal title="Common questions" close={close}>
        <div className="fmAnswers">{questions.map(([label,copy])=><details key={label}>
          <summary>{label}<I n="plus" size={17}/></summary><p>{copy}</p>
        </details>)}</div>
      </Modal>}
    </div>
  </div>
}

function ErrorMessage({error}) {
  return error ? <p className="fmProblem" role="alert">{message(error)}</p> : null
}

export function AccessIntro({login,busy,error}) {
  useEffect(()=>{ document.title='Foldmark · Nonprofit websites' },[])
  return <Shell>
    <div className="fmLead">
      <section>
        <span className="fmByline">Website editor for nonprofits</span>
        <h1>Edit the site your team already has.</h1>
        <p>Update a program page, move a photo, or change a headline. Your team can review the draft before anything goes live.</p>
        <Btn className="primary fmEnter" disabled={!!busy} onClick={()=>login()}>
          {busy?'Signing in…':'Continue with email'}<I n="arrow" size={19}/>
        </Btn>
        <small>Use your work email to sign in or request access.</small>
        <ErrorMessage error={error}/>
      </section>
      <div className="fmPaper">
        <h2>New to Foldmark?</h2>
        <p>Any nonprofit can apply. No technical setup needed.</p>
        <ol>
          <li><b>Verify your email</b>Enter your work email and the code sent to your inbox.</li>
          <li><b>Request access</b>Tell us your nonprofit’s name and website. Columbia Software Solutions reviews each request.</li>
          <li><b>Open your workspace</b>Once approved, sign back in to edit a copy of your site.</li>
        </ol>
      </div>
    </div>
  </Shell>
}

function Application({user,api,onSent,cancel}) {
  const [name,setName]=useState(''), [url,setURL]=useState(''), [note,setNote]=useState('')
  const [team,share]=useState(false), [busy,wait]=useState(false), [error,fail]=useState('')
  const domain=user.email.split('@').pop().toLowerCase()
  const canShare = user.canShare === true
  async function send(e) {
    e.preventDefault()
    if (busy) return
    if (name.trim().length<2 || !url.trim()) return fail('Enter your full nonprofit name and public homepage address.')
    wait(true);fail('')
    try {
      await api('apply',{name:name.trim(),url:url.trim(),note:note.trim(),team:canShare && team})
      onSent()
    } catch (e) {fail(message(e));wait(false)}
  }
  return <form className="fmApplication" onSubmit={send}>
    {!cancel && <h2>Request access</h2>}
    <p>Signed in as <b>{user.email}</b></p>
    <Field label="Nonprofit name" value={name} set={setName} autoComplete="organization" required minLength={2} maxLength={120}/>
    <Field label="Public homepage address" value={url} set={setURL} inputMode="url" placeholder="yourorganization.org"
      autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="url" maxLength={280} required/>
    <Field label="Your role (optional)" type="area" value={note} set={setNote} rows={2}
      placeholder="For example, I manage our program pages." maxLength={800}/>
    {canShare ? <label className="fmConsent">
      <input type="checkbox" checked={team} onChange={e=>share(e.target.checked)}/>
      <span>Request access for all colleagues with <b>@{domain}</b> email addresses.
        <small>Choose this only if your organization controls those accounts. Leave it unchecked to request just for yourself.</small>
      </span>
    </label> : <small>We’ll review this address individually. Colleagues can request access with their own email.</small>}
    <ErrorMessage error={error}/>
    <div className="fmActions">
      {cancel && <Btn disabled={busy} onClick={cancel}>Cancel</Btn>}
      <Btn type="submit" className="primary" disabled={busy}>{busy?'Submitting…':'Submit request'}</Btn>
    </div>
  </form>
}

function Tag({status}) {
  return <span className={'fmTag fmTag-'+status}>{statusLabel[status] || status}</span>
}

function MySites({user,onOpen}) {
  const requests=(user.requests || []).filter(r=>r.status!=='approved')
  return <>
    {user.organizations.map(org=><article className="fmSite fmCard" key={org.id}>
      <div>
        <h2>{org.name}</h2>
        <span className="fmURL">{org.url}</span>
        <small>{org.domain?'Shared with @'+org.domain:'Individual access'}
          {org.version>0 && shortDate(org.updatedAt)?' · Updated '+shortDate(org.updatedAt):''}</small>
      </div>
      <Btn className="primary" onClick={()=>onOpen(org)}>Open workspace<I n="arrow"/></Btn>
    </article>)}
    {requests.length>0 && <section className="fmRequests">
      <h2>Access requests</h2>
      {requests.map(r=><article className="fmCard" key={r.id}>
        <div className="fmPair"><h3>{r.name}</h3><Tag status={r.status}/></div>
        <span className="fmURL">{r.url}</span>
        <small>{r.domain?'@'+r.domain:'Individual access'}{shortDate(r.createdAt) && ' · '+shortDate(r.createdAt)}</small>
        {r.status==='pending' && <p>Columbia Software Solutions will review your request. Sign in here to check its status.</p>}
        {r.status==='declined' && <p>Check the website and email address. You can submit a corrected request.</p>}
        {r.status==='suspended' && <p>Contact Columbia Software Solutions to ask about restoring access.</p>}
      </article>)}
    </section>}
  </>
}

function ConfirmDecision({request:r,decision,api,close,done}) {
  const grant=decision==='approve'||decision==='restore'
  const [team,setTeam]=useState(decision==='restore' && !!r.domain), [confirmed,confirm]=useState(false)
  const [busy,wait]=useState(false), [error,fail]=useState('')
  const title=decisionLabel[decision]
  async function submit() {
    if (busy || (grant && !confirmed)) return
    wait(true);fail('')
    try {
      await api('decide',{id:r.id,decision,team:!!r.domain && team})
      done()
    } catch (e) {fail(message(e));wait(false)}
  }
  return <Modal title={title+'?'} close={()=>{if(!busy)close()}}>
    <div className="fmDecision">
      <strong>{r.name}</strong><span className="fmURL">{r.url}</span><small>Applicant · {r.email}</small>
      {grant ? <>
        {r.domain && decision==='approve' && <label className="fmConsent">
          <input type="checkbox" disabled={busy} checked={team} onChange={e=>{setTeam(e.target.checked);confirm(false)}}/>
          <span>Approve the whole team. Let everyone with a verified <b>@{r.domain}</b> address edit this website.</span>
        </label>}
        <p>{team ? <>All verified <b>@{r.domain}</b> accounts will share the workspace. Check that this domain belongs exclusively to the organization that manages the website.</> : <>Only <b>{r.email}</b> will receive access through this request.</>}</p>
        <label className="fmConsent">
          <input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
          <span>I verified that this applicant represents the nonprofit and has permission to manage this website.{team?' I also verified the email domain.':''}</span>
        </label>
      </> : <p>{decision==='suspend' ? 'This pauses access granted by this approval. Other approvals for the same site stay active. You can restore access later.' : 'This closes the request without granting access.'}</p>}
      <ErrorMessage error={error}/>
      <div className="fmActions">
        <Btn disabled={busy} onClick={close}>Cancel</Btn>
        <Btn disabled={busy || (grant && !confirmed)} className={grant?'primary':'border danger'} onClick={submit}>
          {busy?'Saving…':title}
        </Btn>
      </div>
    </div>
  </Modal>
}

function ApplicantLink({url}) {
  let target
  try {target=new URL(url)} catch {}
  if (target?.protocol!=='https:' || target.username || target.password) return <span className="fmURL">{url}</span>
  return <a className="fmURL" href={target.href} target="_blank" rel="noopener noreferrer">{target.href} ↗</a>
}

function ReviewQueue({api,refresh}) {
  const [rows,setRows]=useState(null), [filter,setFilter]=useState('pending'), [term,search]=useState('')
  const [busy,wait]=useState(true), [error,fail]=useState(''), [selection,choose]=useState(null)
  const [notice,announce]=useState(''), serial=useRef(0)
  async function load() {
    const seq=++serial.current
    wait(true);fail('')
    try {
      const {applications}=await api('applications')
      if (seq===serial.current) setRows(applications)
    } catch(e) {if (seq===serial.current) {setRows(null);fail(message(e))}}
    finally {if(seq===serial.current)wait(false)}
  }
  useEffect(()=>{load();return ()=>{serial.current++}},[])
  const query=term.trim().toLowerCase()
  const results=rows?.filter(r=>(filter==='all'||r.status===filter) &&
      [r.name,r.email,r.url,r.domain].some(value=>value?.toLowerCase().includes(query)))
  return <section>
    <div className="fmPair">
      <div><span className="fmByline">CSS administration</span><h1>Website requests</h1></div>
      <Btn className="border" i="history" disabled={busy} onClick={load}>Refresh</Btn>
    </div>
    <div className="fmFilters">
      <select value={filter} aria-label="Request status" onChange={e=>setFilter(e.target.value)}>
        {Object.entries({...statusLabel,all:'All requests'}).map(([key,label])=>
          <option key={key} value={key}>{label}{rows?' ('+rows.filter(r=>key==='all'||r.status===key).length+')':''}</option>)}
      </select>
      <input type="search" placeholder="Find a nonprofit, website or email" aria-label="Search requests" value={term} onChange={e=>search(e.target.value)}/>
    </div>
    <ErrorMessage error={error}/>
    {notice && <p className="fmNotice" role="status">{notice}</p>}
    {busy && <p role="status">Checking requests…</p>}
    {!busy && !results?.length && rows && <p>{query?'No requests match this search.':filter==='pending'?'No requests are waiting for review.':'No requests in this view.'}</p>}
    {results?.map(r=><article key={r.id} className="fmCard">
      <div className="fmPair"><h2>{r.name}</h2><Tag status={r.status}/></div>
      <ApplicantLink url={r.url}/>
      <dl>
        <dt>Applicant</dt><dd>{r.email}</dd>
        <dt>Access</dt><dd>{r.domain?'All accounts at @'+r.domain:'Applicant only'}</dd>
        <dt>Submitted</dt><dd>{shortDate(r.createdAt)}</dd>
        {r.note && <><dt>Note</dt><dd className="fmNote">{r.note}</dd></>}
      </dl>
      <div className="fmActions">
        {({pending:['decline','approve'],approved:['suspend'],suspended:['restore']}[r.status] || []).map(d=>
          <Btn key={d} disabled={busy} className={['approve','restore'].includes(d)?'primary':'border danger'}
            onClick={()=>{announce('');choose({request:r,decision:d})}}>{decisionLabel[d]}</Btn>)}
      </div>
    </article>)}
    {selection && <ConfirmDecision {...selection} api={api} close={()=>choose(null)}
      done={()=>{announce('Decision saved for '+selection.request.name+'.');choose(null);load();refresh()}}/>}
  </section>
}

export function AccessHome({user,api,refresh,onOpen,logout}) {
  const [review,showReview]=useState(!!user.admin)
  const [apply,showApply]=useState(false), [notice,announce]=useState('')
  const [busy,wait]=useState(false), [error,fail]=useState('')
  const first=!user.organizations.length && !user.requests?.length && !notice
  useEffect(()=>{document.title=(review?'Website requests':'Your websites')+' · Foldmark'},[review])
  async function reload() {
    wait(true);fail('')
    try { await refresh() }
    catch(e) {fail(message(e))}
    finally { wait(false) }
  }
  function sent() {
    showApply(false)
    announce('Request received. You can check its status here.')
    reload()
  }
  return <Shell user={user} logout={logout}>
    <div className="fmDesk">
      {user.admin && <nav aria-label="Workspace views">
        <Btn aria-pressed={review} onClick={()=>showReview(true)}>Review requests</Btn>
        <Btn aria-pressed={!review} onClick={()=>showReview(false)}>My websites</Btn>
      </nav>}
      {review && user.admin ? <ReviewQueue api={api} refresh={reload}/> : first ?
        <div className="fmLead fmNew">
          <section>
            <span className="fmByline"><I n="check"/>Email verified</span>
            <h1>Which site do you manage?</h1>
            <p>Columbia Software Solutions reviews each request. Once approved, you can open a private copy of your site here.</p>
            <small>If your team already has access, make sure you’re signed in with your work email.</small>
          </section>
          <Application user={user} api={api} onSent={sent}/>
        </div> :
        <section>
          <div className="fmPair">
            <div><span className="fmByline">Workspace</span><h1>Your websites</h1></div>
            <div className="fmActions">
              <Btn className="border" i="history" disabled={busy} onClick={reload}>Refresh</Btn>
              <Btn className="border" i="plus" onClick={()=>showApply(true)}>Request access</Btn>
            </div>
          </div>
          <ErrorMessage error={error}/>
          {notice && (busy || user.requests.some(r=>r.status==='pending')) && <p className="fmNotice" role="status">{notice}</p>}
          <MySites user={user} onOpen={onOpen}/>
          {apply && <Modal title="Request access" close={()=>showApply(false)}>
            <Application user={user} api={api} onSent={sent} cancel={()=>showApply(false)}/>
          </Modal>}
        </section>}
    </div>
  </Shell>
}
