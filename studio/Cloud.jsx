import React, { useEffect, useState } from 'react'
import { api, local } from './store.js'
import { Btn, Field, Check } from './ui.jsx'
import { Site } from './Public.jsx'
import { schema } from './model.js'
import { localDay } from './data.js'
import { releaseId } from './release.js'
import { practiceStep, prepareReview } from './sharing.js'
export { default as cloudCss } from './cloud.css'

const validId = (v) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v)
const decisionText = {
  pending: 'Waiting for feedback',
  approved: 'Approved',
  changes: 'Changes requested',
}
const demoKey = (id) => 'practice.' + id
const teamKey = (id) => 'workspace.' + id
const base = () => location.origin + location.pathname
function linkFor(kind, token, practice) {
  const params = new URLSearchParams({ [kind]: token })
  if (practice) params.set('practice', practice)
  return base() + '?' + params
}
function LinkRow({ kind, token, practice }) {
  const [copied, copy] = useState('')
  const href = linkFor(kind, token, practice)
  const title =
    kind === 'live' ? (practice ? 'Open practice site' : 'Open live site') : 'Open review'
  return (
    <div className="reviewLink">
      <a href={href} target="_blank" rel="noreferrer">
        {title} ↗
      </a>
      {!practice && (
        <Btn
          className="border"
          i="copy"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(href)
              copy(href)
            } catch {
              copy('manual')
            }
          }}
        >
          {copied === href ? 'Copied' : 'Copy link'}
        </Btn>
      )}
      {copied === 'manual' && (
        <input
          aria-label="Link to share"
          readOnly
          value={href}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  )
}
function Notes({ rows = [] }) {
  return (
    rows.length > 0 && (
      <div className="reviewNotes">
        {rows.map((r, i) => (
          <div key={i}>
            <small>
              {r.page} · {new Date(r.at).toLocaleString()}
            </small>
            <div>{r.text}</div>
          </div>
        ))}
      </div>
    )
  )
}
const prompts = {
  publish: 'Publish the approved version to a public Foldmark link?',
  rollback:
    'Replace the current site with its previous release? Your editing draft will stay the same.',
  unpublish: 'Turn off this site link and clear its live release history? This keeps your draft.',
  revoke: 'Close this review? The link and its comments will be removed.',
  share: 'Replace this review? The previous link and comments will be removed.',
  load: 'Restore the cloud draft? Your current draft moves to History on this device.',
  save: 'Replace the previous cloud draft? This saves your whole project, including notes and hidden sections.',
  delete:
    'Permanently delete the cloud draft, review, and live releases? You will keep your local draft.',
}
export function CloudPanel({ ctx, blocked, close }) {
  const { site, status, workspaceCode, setWorkspaceCode } = ctx
  const id = site.pages[0].id
  const [practice, setPractice] = useState(!workspaceCode)
  const [state, result] = useState(null)
  const [key, setKey] = useState('')
  const [code, enter] = useState(workspaceCode)
  const [recover, recoverKey] = useState('')
  const [busy, wait] = useState(false)
  const [includeNotices, include] = useState(false)
  const [error, report] = useState('')
  const [ask, prompt] = useState('')
  const [message, tell] = useState('')
  const revision = releaseId(site)
  const same = state?.revision === revision
  const upcoming = site.pages.flatMap((p) =>
    p.sections.filter((s) => !s.hidden && s.start > localDay()),
  )
  const notices = upcoming.filter((s) => s.type === 'banner')
  const practiceId = practice ? id : ''
  function switchTo(value) {
    setPractice(value)
    result(null)
    report('')
    prompt('')
    tell('')
    setKey('')
  }
  useEffect(() => {
    if (practice || (workspaceCode && status.cloud)) run('status')
  }, [practice, status.cloud])
  useEffect(() => {
    function refresh() {
      if (!busy && !ask && state?.reviewToken) run('status')
    }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  })
  async function run(op, restoreKey = '') {
    if (busy) return
    wait(true)
    report('')
    prompt('')
    tell('')
    try {
      const params =
        op === 'share'
          ? prepareReview(site, localDay(), !practice && includeNotices)
          : op === 'publish'
            ? { revision, reviewToken: state.reviewToken }
            : op === 'save'
              ? { site }
              : {}
      let data
      if (practice) {
        const current = (await local(demoKey(id))) || { version: 0 }
        if (op === 'status') data = current
        else {
          if (state?.version !== current.version)
            throw Error('Refresh the review before continuing.')
          data = practiceStep(current, op, params)
          await local(demoKey(id), data)
        }
      } else {
        const projectKey = restoreKey || key || (await local(teamKey(id))) || crypto.randomUUID()
        if (!validId(projectKey)) throw Error('Enter the project key from your other device.')
        data = await api(
          'cloud',
          { op, projectKey, version: state?.version || 0, ...params },
          'POST',
          code.trim(),
        )
        setWorkspaceCode(code.trim())
        if (op === 'load') {
          const restored = schema.parse(data.site)
          await local(teamKey(restored.pages[0].id), projectKey)
          ctx.replace(restored)
          close()
          return
        }
        setKey(projectKey)
        await local(teamKey(id), projectKey)
      }
      result(data)
      if (op === 'publish' || op === 'share')
        ctx.checkpoint(
          (practice ? 'Practice · ' : '') + (op === 'publish' ? 'Published' : 'Shared for review'),
        )
      tell(
        {
          save: 'Draft saved in the CSS workspace.',
          share: practice
            ? 'Open the review in a new tab. Approve it, then return here.'
            : 'Copy the link and send it to your reviewer.',
          publish: practice
            ? 'Practice site ready. Only this browser can open it.'
            : 'Your approved site is live.',
          rollback: 'Previous release restored.',
          revoke: 'Review closed.',
          unpublish: 'Site link turned off.',
          delete: 'Cloud copies removed.',
        }[op] || '',
      )
    } catch (e) {
      if (e.status === 401) {
        result(null)
        setWorkspaceCode('')
        enter('')
      }
      report(e.message || 'This action could not be completed.')
    } finally {
      wait(false)
    }
  }
  const confirm = (op) => prompt(op)
  const submit = (e) => {
    e.preventDefault()
    if (recover) confirm('load')
    else run('status')
  }
  const link = (kind) => (
    <LinkRow
      key={state[kind + 'Token']}
      kind={kind}
      token={state[kind + 'Token']}
      practice={practiceId}
    />
  )
  return (
    <div className="cloudPanel">
      <div className="cloudTitle">
        <b>Review &amp; publish</b>
        {status.cloud && (
          <button className="linkbtn" disabled={busy} onClick={() => switchTo(!practice)}>
            {practice ? 'Use CSS workspace' : 'Practice instead'}
          </button>
        )}
      </div>
      {practice && (
        <p className="practiceLabel">
          Practice on this device. Links work in this browser only. Nothing goes public.
        </p>
      )}
      {!practice && !state && !ask && (
        <form onSubmit={submit}>
          <p>
            With CSS team access, you can save a private draft, get approval by link and publish to
            Foldmark.
          </p>
          <Field
            autoComplete="off"
            type="password"
            label="Team code"
            value={code}
            set={enter}
            minLength={8}
            maxLength={128}
            required
          />
          <details>
            <summary>Open a draft from another device</summary>
            <Field
              label="Private project key"
              value={recover}
              set={(v) => recoverKey(v.trim())}
              autoComplete="off"
            />
          </details>
          <button
            disabled={busy || code.trim().length < 8}
            className="btn primary full"
            type="submit"
          >
            {recover ? 'Open saved draft' : 'Connect workspace'}
          </button>
        </form>
      )}
      {ask ? (
        <div className="confirmCloud">
          <b>
            {practice && ask === 'publish'
              ? 'Make this the current practice site on this device?'
              : prompts[ask]}
          </b>
          <div className="row end">
            <Btn onClick={() => prompt('')}>Cancel</Btn>
            <Btn
              className={ask === 'delete' ? 'danger border' : 'primary'}
              onClick={() => run(ask, ask === 'load' ? recover : '')}
            >
              {ask === 'delete' ? 'Delete cloud copies' : 'Confirm'}
            </Btn>
          </div>
        </div>
      ) : (
        state && (
          <fieldset disabled={busy}>
            {state.reviewToken && (
              <>
                <div className="row between">
                  <strong>{decisionText[state.decision]}</strong>
                  <Btn className="border" onClick={() => run('status')}>
                    Refresh
                  </Btn>
                </div>
                {link('review')}
                {!practice && (
                  <small>
                    Anyone with the link can see the draft and comments. The first approval or
                    request for changes ends feedback.
                  </small>
                )}
                {!same && (
                  <p className="warn">
                    Your draft has changed. Create a fresh review before publishing.
                  </p>
                )}
                <Notes rows={state.comments} />
                {same && state.decision === 'approved' && (
                  <Btn
                    className="full primary"
                    disabled={blocked}
                    onClick={() => confirm('publish')}
                  >
                    {practice ? 'Publish practice site' : 'Publish approved site'}
                  </Btn>
                )}
                <Btn className="full" onClick={() => confirm('revoke')}>
                  Close review
                </Btn>
              </>
            )}
            {(!same || state.decision === 'changes') && (
              <>
                {!practice && (
                  <p>
                    Share today’s visitor view. Private notes and hidden sections stay out. The link
                    stays open until you close or publish this review.
                  </p>
                )}
                {!!notices.length && !practice && (
                  <Check value={includeNotices} set={include}>
                    Include {notices.length} scheduled announcement{notices.length > 1 ? 's' : ''}{' '}
                    in this review. Reviewers see them now. Visitors see them on their start dates.
                  </Check>
                )}
                {upcoming.length > (includeNotices && !practice ? notices.length : 0) && (
                  <p className="warn">
                    Other future sections are excluded. Share a fresh review when they start, or use
                    the scheduled ZIP below.
                  </p>
                )}
                <Btn
                  className="primary full"
                  i="eye"
                  disabled={blocked}
                  onClick={() => (state.reviewToken ? confirm('share') : run('share'))}
                >
                  {state.reviewToken
                    ? 'Replace review'
                    : practice
                      ? 'Start practice review'
                      : 'Create review link'}
                </Btn>
              </>
            )}
            {blocked && <small>Resolve the issues above to share or publish.</small>}
            {state.liveToken && (
              <div className="currentRelease">
                <strong>{practice ? 'Practice site' : 'Published site'}</strong>
                {link('live')}
                <small>
                  {state.liveRevision === revision
                    ? 'Matches your draft.'
                    : 'This version differs from your draft.'}
                </small>
                {state.previousRevision && (
                  <Btn className="border full" i="history" onClick={() => confirm('rollback')}>
                    Restore previous release
                  </Btn>
                )}
                <Btn className="full" onClick={() => confirm('unpublish')}>
                  {practice ? 'End practice release' : 'Unpublish site'}
                </Btn>
              </div>
            )}
            {!practice && (
              <>
                <details open={(!state.reviewToken && !state.liveToken) || undefined}>
                  <summary>Private cloud draft</summary>
                  <p>
                    Includes the full project, notes and hidden material. Keep sensitive data out.
                    Changes save locally until you upload again.
                  </p>
                  {state.savedAt && <small>Saved {new Date(state.savedAt).toLocaleString()}</small>}
                  <Btn
                    className="border full"
                    i="upload"
                    onClick={() => (state.savedAt ? confirm('save') : run('save'))}
                  >
                    Save cloud draft
                  </Btn>
                  {state.savedAt && (
                    <Btn className="full" onClick={() => confirm('load')}>
                      Restore cloud draft
                    </Btn>
                  )}
                  {state.version > 0 && (
                    <details>
                      <summary>Project access &amp; removal</summary>
                      <small>
                        Keep this key privately with the team code to reopen a saved draft on
                        another device. Save a cloud draft first.
                      </small>
                      <input
                        value={key}
                        readOnly
                        aria-label="Private project key"
                        onFocus={(e) => e.target.select()}
                      />
                      <Btn className="full danger" onClick={() => confirm('delete')}>
                        Delete cloud copies
                      </Btn>
                    </details>
                  )}
                </details>
                <Btn
                  className="full"
                  onClick={() => {
                    setWorkspaceCode('')
                    enter('')
                    switchTo(true)
                  }}
                >
                  Disconnect workspace
                </Btn>
              </>
            )}
          </fieldset>
        )
      )}
      {message && <p role="status">{message}</p>}
      {busy && <p role="status">Checking…</p>}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {error && state && (
        <Btn className="border full" onClick={() => run('status')}>
          Refresh status
        </Btn>
      )}
    </div>
  )
}

export function SharedPage({ reviewToken, liveToken }) {
  const query = new URLSearchParams(location.search)
  const practice = query.get('practice')
  const [data, show] = useState(null)
  const [message, write] = useState('')
  const [busy, wait] = useState(false)
  const [problem, report] = useState('')
  const [path, choose] = useState(query.get('page') || '/')
  const [open, expand] = useState(false)
  const page = data?.site.pages.find((p) => p.path === path) || data?.site.pages[0]
  const inactive = 'This link is unavailable. Ask for a new one.'
  useEffect(() => {
    async function read() {
      try {
        if (!!reviewToken === !!liveToken || !validId(reviewToken || liveToken))
          throw Error(inactive)
        let value
        if (practice) {
          const localSite = await local(demoKey(practice))
          const kind = reviewToken ? 'review' : 'live'
          if (localSite?.[kind + 'Token'] !== (reviewToken || liveToken))
            throw Error('Practice links only work in the original browser and may have expired.')
          value = { ...localSite, site: localSite[kind] }
        } else {
          value = await api('view', reviewToken ? { reviewToken } : { liveToken })
        }
        const site = schema.safeParse(value.site)
        if (!site.success)
          throw Error('This site cannot be displayed. Ask the editor for a new link.')
        show({ ...value, site: site.data })
      } catch (e) {
        report(e.message || inactive)
      }
    }
    read()
    const pop = () => choose(new URLSearchParams(location.search).get('page') || '/')
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  useEffect(() => {
    if (page) {
      document.title = page.name + ' · ' + data.site.name + (reviewToken ? ' · Review' : '')
      window.scrollTo(0, 0)
    }
  }, [page])
  function route(path) {
    const params = new URLSearchParams(location.search)
    if (path === '/') params.delete('page')
    else params.set('page', path.split(/[?#]/)[0])
    return '?' + params
  }
  function go(id) {
    const next = data.site.pages.find((p) => p.id === id)
    if (!next) return
    window.history.pushState(null, '', route(next.path))
    choose(next.path)
    expand(false)
  }
  async function feedback(decision) {
    if (busy) return
    report('')
    wait(true)
    try {
      const params = {
        reviewToken,
        decision,
        text: message.trim(),
        page: (page.name || page.path).slice(0, 512),
      }
      let value
      if (practice) {
        const state = await local(demoKey(practice))
        value = practiceStep(state, 'feedback', params)
        await local(demoKey(practice), value)
      } else value = await api('feedback', params)
      show({ ...data, comments: value.comments, decision: value.decision })
      write('')
    } catch (e) {
      report(e.message)
    } finally {
      wait(false)
    }
  }
  if (!page)
    return (
      <div className="shareStatus" role="status">
        {problem || 'Opening site…'}
      </div>
    )
  return (
    <>
      {(reviewToken || practice) && (
        <div className="reviewBar">
          <div className="reviewHead">
            <b>
              {data.schedule?.length ? 'Includes scheduled announcements · ' : ''}
              {practice ? 'Practice · ' : ''}
              {reviewToken ? 'Review draft' : 'Site on this device'}
            </b>
            {reviewToken && (
              <Btn className="primary" onClick={() => expand(!open)} aria-expanded={open}>
                {open
                  ? 'Close'
                  : data.decision === 'pending'
                    ? 'Comment or approve'
                    : decisionText[data.decision]}
              </Btn>
            )}
          </div>
          {open && reviewToken && (
            <div className="feedbackPanel">
              <b>
                {page.name} · {decisionText[data.decision]}
              </b>
              {data.schedule?.map((rule) => {
                const s = data.site.pages.flatMap((p) => p.sections).find((s) => s.id === rule.id)
                return (
                  s && (
                    <p key={s.id}>
                      “{s.title}” starts {rule.start}
                      {rule.end ? ' through ' + rule.end : ''} ({data.timeZone}).
                    </p>
                  )
                )
              })}
              <Notes rows={data.comments} />
              {data.decision === 'pending' ? (
                <>
                  <Field
                    label="Comment on this page"
                    type="area"
                    maxLength={1200}
                    value={message}
                    set={write}
                    placeholder="What should the editor know?"
                  />
                  <small>
                    Feedback is visible to anyone with the review link. A decision ends review. The
                    editor controls publication.
                  </small>
                  <div className="row">
                    <Btn disabled={busy || !message.trim()} onClick={() => feedback('comment')}>
                      Comment
                    </Btn>
                    <Btn
                      className="border"
                      disabled={busy || !message.trim()}
                      onClick={() => feedback('changes')}
                    >
                      Request changes
                    </Btn>
                    <Btn className="primary" disabled={busy} onClick={() => feedback('approved')}>
                      Approve
                    </Btn>
                  </div>
                </>
              ) : (
                <p role="status">
                  {practice
                    ? 'Done. Return to the editor tab and refresh the review.'
                    : 'Feedback recorded. You can close this tab.'}
                </p>
              )}
              {problem && (
                <p className="warn" role="alert">
                  {problem}
                </p>
              )}
            </div>
          )}
        </div>
      )}
      <div className="sharedSite">
        <Site key={page.id} site={data.site} page={page} day={localDay()} go={go} route={route} />
      </div>
    </>
  )
}
