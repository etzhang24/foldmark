import React, { useEffect, useRef, useState } from 'react'
import { Logo, Btn, I, Modal, Field } from './ui.jsx'
import css from './access.css'
import {PrintDemo} from './PrintDemo.jsx'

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
function Wordmark() {
  return <span className="fmWordmark"><Logo/>Foldmark</span>
}

function Shell({children,user,logout,login,busy}) {
  return <div className={'fmGate '+(user?'fmMember':'fmPublic')} id="top">
    <style>{css}</style>
    <header className="fmMast">
      <div className="fmBound fmTop">
        <a href="#top" aria-label="Foldmark home"><Wordmark/></a>
        {user ? <div className="fmAccount"><span>{user.email}</span><button onClick={logout}>Sign out<I n="arrow" size={15}/></button></div>
          : <nav aria-label="Main">
              <a href="#how-it-works">How it works</a>
              <a href="#questions">FAQ</a>
              <button disabled={busy} onClick={login}>Sign in<I n="arrow" size={16}/></button>
            </nav>}
      </div>
    </header>
    <main>{children}</main>
    <footer>
      <div className="fmBound">
        <a href="#top" aria-label="Foldmark, back to top"><Wordmark/></a>
        <span>Built by Columbia Software Solutions</span>
        <a href="#top">Back to top <I n="send" size={15}/></a>
      </div>
    </footer>
  </div>
}

function ErrorMessage({error}) {
  return error ? <p className="fmProblem" role="alert">{message(error)}</p> : null
}

const steps=[
  ['Verify your email','Enter your work email and the code we send to your inbox. There’s no password to remember.'],
  ['Request access','Tell us your nonprofit’s name and homepage. Columbia Software Solutions checks that you have permission to manage the site.'],
  ['Edit together','Once approved, sign back in to edit a copy of the site. Check the phone preview and save your draft for the team.']
]
const questions=[
  ['Will my changes appear on our live site?', 'No. Foldmark edits a separate copy. Save for team updates the shared draft. When it’s ready, you can download the website files for whoever manages your hosting.'],
  ['Can everyone on our team sign in?', 'You can request access for a staff-only email domain. Once approved, colleagues can sign in with their own work emails. If you use a shared provider like Gmail or a campus address, each person can apply individually.'],
  ['Do I need a developer to get started?', 'You only need your email and public homepage address. You can leave your hosting and DNS settings alone. You may need help publishing the exported files.'],
  ['What happens to forms and donations?', 'Your live forms keep working as usual. Foldmark disables payments, form submissions and scripts in the editor. Some layouts may look different, and some exported images still load from the original site. Reconnect and test interactive features before publishing.'],
  ['How will I know when I’m approved?', 'Sign back in with the same email and check Your websites. Once approved, you’ll see Open workspace beside your site. If your team already uses Foldmark, try your staff email first.']
]
export function AccessIntro({login,busy,error}) {
  useEffect(()=>{ document.title='Foldmark · Website editor for nonprofits' },[])
  return <Shell login={login} busy={busy}>
    <section className="fmBound fmHero">
      <div className="fmPitch">
        <span className="fmByline">Website editor for nonprofits</span>
        <h1>Your website,<br/>now editable.</h1>
        <p>Update a program date, move a photo, or fix a donation link. Your team can review the draft while your live site stays as it is.</p>
        <Btn className="fmEnter" disabled={!!busy} onClick={login}>
          {busy?'Signing in…':'Continue with email'}<I n="arrow" size={20}/>
        </Btn>
        <ErrorMessage error={error}/>
      </div>
      <PrintDemo/>
    </section>
    <section className="fmSteps" id="how-it-works" aria-labelledby="fmHow">
      <div className="fmBound fmSplit">
        <div><span className="fmByline">Getting started</span><h2 id="fmHow">How it works</h2></div>
        <ol>{steps.map(([title,copy],index)=><li key={title}>
          <span aria-hidden="true">0{index+1}</span>
          <div><h3>{title}</h3><p>{copy}</p></div>
        </li>)}</ol>
      </div>
    </section>
    <section className="fmAnswers" id="questions" aria-labelledby="fmQuestions">
      <div className="fmBound fmSplit">
        <div><span className="fmByline">FAQ</span><h2 id="fmQuestions">Questions</h2></div>
        <div>{questions.map(([title,copy])=><details key={title}>
          <summary>{title}<I n="plus" size={22}/></summary><p>{copy}</p>
        </details>)}</div>
      </div>
    </section>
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
    <div className="fmBound fmDesk">
      {user.admin && <nav aria-label="Workspace views">
        <Btn aria-pressed={review} onClick={()=>showReview(true)}>Review requests</Btn>
        <Btn aria-pressed={!review} onClick={()=>showReview(false)}>My websites</Btn>
      </nav>}
      {review && user.admin ? <ReviewQueue api={api} refresh={reload}/> : first ?
        <div className="fmNew">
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
              <Btn className="primary" i="plus" onClick={()=>showApply(true)}>Request access</Btn>
            </div>
          </div>
          <ErrorMessage error={error}/>
          {notice && !user.organizations.length && <p className="fmNotice" role="status">{notice}</p>}
          <MySites user={user} onOpen={onOpen}/>
          {apply && <Modal title="Request access" close={()=>showApply(false)}>
            <Application user={user} api={api} onSent={sent} cancel={()=>showApply(false)}/>
          </Modal>}
        </section>}
    </div>
  </Shell>
}
