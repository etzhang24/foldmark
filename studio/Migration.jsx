import React, { useState } from 'react'
import { Field, Btn, Check, Picture } from './ui.jsx'
import { safeLink } from './release.js'
import { reviewTasks, migrationIssues, calendarMatch, linkCalendars } from './Migration.js'
import { calendarSuggestion, resolveImport } from './import.js'
import styles from './Migration.css'

const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')
const summary = (s) => s.title || s.body?.slice(0, 38) || s.type

function Comparison({ site }) {
  const [id, select] = useState('')
  const sources = site.migration.pages.filter((s) => site.pages.some((p) => s.id === p.id))
  const source = sources.find((s) => s.id === id) || sources[0]
  if (!source) return null
  const page = site.pages.find((p) => p.id === source.id)
  const destination = page.sections.find((s) => !s.hidden)
  return (
    <details>
      <summary>Compare original and draft</summary>
      {sources.length > 1 && (
        <Field
          label="Original page"
          value={source.id}
          set={select}
          options={sources.map((s) => [s.id, s.source])}
        />
      )}
      <div className="migration-pair">
        <div>
          <small>Original · {source.source}</small>
          <strong>{source.title}</strong>
          <p>{source.copy}</p>
        </div>
        <div>
          <small>Draft · {page.path}</small>
          <strong>{destination?.title || page.name}</strong>
          <p>{destination?.body?.slice(0, 420) || 'No introductory text'}</p>
        </div>
      </div>
      <p>These excerpts show the introduction. Preview the full draft to check layout and links.</p>
    </details>
  )
}

export function ImportReport({ site, setSite }) {
  const [original, keep] = useState(null)
  if (!site.migration) return null
  const match = setSite && calendarMatch(site)
  const issues = reviewTasks(migrationIssues(site))
  const sum = (key) => site.migration.pages.reduce((n, s) => n + s[key], 0)
  return (
    <section className="migration">
      <style>{styles}</style>
      <b>What came over</b>
      <p>
        {sum('keptLinks')} of {sum('links')} links · {sum('keptPhotos')} of {sum('photos')} photos
      </p>
      {issues.length > 0 && (
        <div className="migration-tasks" role="status">
          <b>{count(issues.length, 'check')} before publishing or downloading the site ZIP</b>
          <ul>
            {issues.slice(0, 3).map((i) => (
              <li key={i.migrationId}>{i.message}</li>
            ))}
          </ul>
          {issues.length > 3 && <small>And {issues.length - 3} more</small>}
          <p>
            You can edit the draft now and finish these checks later in <strong>Review</strong>.
          </p>
        </div>
      )}
      {setSite && site.migration.checks.length > 0 && (
        <details>
          <summary>{issues.length ? 'Review imported items now' : 'Import review complete'}</summary>
          <MigrationReview
            site={site}
            preview
            change={(edit) => {
              const draft = structuredClone(site)
              edit(draft)
              keep(null)
              setSite(draft)
            }}
          />
        </details>
      )}
      {original && (
        <div className="row between">
          <span>Shared calendar added.</span>
          <Btn
            className="border"
            onClick={() => {
              setSite(original)
              keep(null)
            }}
          >
            Undo
          </Btn>
        </div>
      )}
      {match && (
        <div className="migration-entry">
          <b>Share one event list?</b>
          <p>
            All {match.short.items.length} events on {match.shortPage.name} also appear on{' '}
            {match.fullPage.name}. Linking the lists will show all {match.full.items.length} events
            on both pages. Future edits will update both.
          </p>
          <Btn
            className="border"
            onClick={() => {
              keep(original || site)
              setSite(linkCalendars(site))
            }}
          >
            Use one calendar
          </Btn>
        </div>
      )}
      <Comparison site={site} />
    </section>
  )
}

function Resolve({ item, issue, site, change, pending }) {
  const page = site.pages.find((p) => p.id === item.pageId)
  const sections = page.sections.filter((s) => !s.hidden)
  const action = site.actions.find((a) => a.id === issue.actionId)
  const photo = item.kind === 'Photo'
  const form = item.kind === 'Form'
  const [sid, setSection] = useState(item.sectionId)
  const section = sections.find((s) => s.id === sid) || sections[0]
  const [label, setLabel] = useState(item.label)
  const calendar = item.kind==='Embed' && item.calendar && calendarSuggestion(item.calendar)
  const [url, setURL] = useState(calendar || '')
  const [replacing, replace] = useState(false)
  const [body, setBody] = useState()
  const [image, setImage] = useState('')
  const [verified, check] = useState(false)
  const [also, include] = useState(false)
  const [omitting, omit] = useState(false)
  const [error, report] = useState('')
  const link = safeLink(replacing ? url : action?.url || url, site)
  // A shared action already has one verification flag. Separate actions may
  // only share a test when the reviewer explicitly chooses the exact same URL.
  const matches =
    action && !replacing && link.startsWith('https://')
      ? pending.filter(
          (row) =>
            row.issue.actionId &&
            row.issue.actionId !== action.id &&
            row.item.kind === item.kind &&
            row.action?.url === action.url,
        )
      : []
  const shared = action && pending.filter((row) => row.issue.actionId === action.id).length
  const internal = link.startsWith('/')
  const self = link.split(/[?#]/)[0] === page.path
  const ready = photo
    ? image && label.trim()
    : verified &&
      link &&
      !self &&
      (!replacing || (link.startsWith('https://') && link!==action?.url)) &&
      (action || label.trim()) &&
      (!form || link.startsWith('https://'))
  function apply() {
    try {
      change((d) => {
        resolveImport(d, item.id, {
          sectionId: section?.id,
          label,
          body,
          image,
          alt: label,
          url: replacing ? url : action?.url || url,
          replaceFrom: replacing ? action.url : undefined,
          verified,
          omit: omitting,
        })
        if (also && verified) {
          const unique = new Map(matches.map((row) => [row.action.id, row.item.id]))
          for (const id of unique.values())
            resolveImport(d, id, { verified, url: action.url })
        }
      })
    } catch (e) {
      report(e.message)
    }
  }
  return (
    <div className="migration-fix">
      {action ? (
        <>
          <p>Open the link and check the destination before confirming.
            {shared > 1 && ' This button is shared across ' + shared + ' checks.'}</p>
          <Btn className="border" onClick={()=>{
            replace(!replacing)
            setURL('')
            check(false)
            include(false)
            report('')
          }}>{replacing ? 'Keep current link' : 'Replace link'}</Btn>
          {replacing && <>
            <p>This changes every use of this button in your draft. Test the new address first.</p>
            <Field label="New destination" placeholder="https://…" value={url}
              set={newLink=>{setURL(newLink);check(false)}} />
          </>}
        </>
      ) : (
        <>
          <p>
            {calendar ? 'We found a Google Calendar. Test the link below and verify it is public. Connecting it adds a button in place of the embedded calendar.' :
            form
              ? 'Forms need a new connection. Use the public link for visitors from your signup service.'
              : photo
                ? 'Upload a local image or leave it out.'
                : 'Add a button to replace this missing item, or leave it out.'}
          </p>
          {!omitting && sections.length > 1 && (
            <Field
              label="Place in section"
              value={section?.id}
              options={sections.map((s, i) => [s.id, i + 1 + '. ' + summary(s)])}
              set={(id) => {
                setSection(id)
                setBody(undefined)
              }}
            />
          )}
          {form && section?.body && (
            <Field
              type="area"
              label="Update instructions that mention the old form"
              value={body ?? section.body}
              set={setBody}
            />
          )}
          {photo && !omitting && (
            <Picture label="Replacement photo" value={image} set={setImage} alert={report} />
          )}
          {!omitting && (
            <Field
              label={photo ? 'Describe this photo' : 'Button text'}
              value={label}
              set={setLabel}
              maxLength={photo ? 240 : 110}
            />
          )}
          {!photo && !omitting && (
            <Field
              label={form ? 'Public form link' : 'Destination'}
              placeholder="https://…"
              value={url}
              set={(next) => {
                setURL(next)
                check(false)
              }}
            />
          )}
        </>
      )}
      {!photo && !omitting && (
        <>
          {link && !internal && (
            <a href={link} target="_blank" rel="noopener noreferrer" className="migration-test">
              Test link ↗ <span>{link}</span>
            </a>
          )}
          {replacing && url && !link.startsWith('https://') ? (
            <p className="warn">Use a public HTTPS address.</p>
          ) : self ? (
            <p className="warn">
              This returns visitors to the same page. Choose a different destination.
            </p>
          ) : form && link && !link.startsWith('https://') ? (
            <p className="warn">Use an HTTPS address.</p>
          ) : !link && (url || action) ? (
            <p className="warn">Enter a working link or page address.</p>
          ) : (
            link && (
              <Check
                value={verified}
                set={(yes) => {
                  check(yes)
                  include(false)
                }}
              >
                {internal
                  ? 'I checked the page at ' + link
                  : 'I tested this destination and it works.'}
              </Check>
            )
          )}
          {verified && matches.length > 0 && (
            <Check value={also} set={include}>
              <span>
                Also confirm {count(matches.length, 'other check')} for this exact address
                {matches.map((row) => (
                  <small className="migration-location" key={row.item.id}>
                    {row.issue.message}
                  </small>
                ))}
              </span>
            </Check>
          )}
        </>
      )}
      {omitting && (
        <p>Visitors won’t see this item. Check that the page still makes sense without it.</p>
      )}
      <div className="row between">
        {!action && <Btn onClick={() => omit(!omitting)}>{omitting ? 'Cancel' : 'Leave out…'}</Btn>}
        <Btn className="primary" disabled={!omitting && !ready} onClick={apply}>
          {omitting
            ? 'Confirm omission'
            : action
              ? replacing ? 'Replace and confirm' : 'Confirm link'
              : photo
                ? 'Add photo'
                : 'Connect button'}
        </Btn>
      </div>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
    </div>
  )
}

function MissingPhotos({ photos, change }) {
  const [selected, select] = useState(new Set())
  const chosen = photos.filter((row) => selected.has(row.item.id))
  const all = chosen.length === photos.length
  function leaveOut() {
    const ids = new Set(chosen.map((row) => row.item.id))
    change((draft) => {
      for (const item of draft.migration.checks) {
        if (item.kind === 'Photo' && !item.actionId && ids.has(item.id)) item.omitted = true
      }
    })
    select(new Set())
  }
  return (
    <details className="migration-photos">
      <summary>Choose missing photos to leave out ({photos.length})</summary>
      <p>Only selected photos will be left out. To upload replacements, use Review item below.</p>
      <Check value={all} set={(yes) => select(new Set(yes ? photos.map((r) => r.item.id) : []))}>
        Select all {count(photos.length, 'missing photo')}
      </Check>
      <div className="migration-options">
        {photos.map(({ item, page, section }, i) => (
          <Check
            key={item.id}
            value={selected.has(item.id)}
            set={(yes) => {
              const next = new Set(selected)
              if (yes) next.add(item.id)
              else next.delete(item.id)
              select(next)
            }}
          >
            <span>
              {i + 1}. {item.label}
              <small className="migration-location">
                {page.name}{section && ' · ' + summary(section)}
              </small>
            </span>
          </Check>
        ))}
      </div>
      <Btn className="border" disabled={!chosen.length} onClick={leaveOut}>
        Leave out {count(chosen.length, 'selected photo')}
      </Btn>
    </details>
  )
}

export function MigrationReview({ site, change, preview = false }) {
  const [limit, show] = useState(6)
  const [selected, select] = useState('')
  if (!site.migration) return null
  const allIssues = migrationIssues(site)
  const issues = reviewTasks(allIssues)
  const checks = new Map(site.migration.checks.map((item) => [item.id, item]))
  const pages = new Map(site.pages.map((page) => [page.id, page]))
  const actions = new Map(site.actions.map((action) => [action.id, action]))
  const allRows = allIssues.map((issue) => {
    const item = checks.get(issue.migrationId)
    const page = pages.get(item.pageId)
    const section = page.sections.find((s) => s.id === item.sectionId)
    return { issue, item, page, section, action: actions.get(issue.actionId) }
  })
  const remaining = new Set(issues.map(issue=>issue.migrationId))
  const pending = allRows.filter(row=>remaining.has(row.issue.migrationId))
  const photos = pending.filter(({ item }) => item.kind === 'Photo' && !item.actionId)
  const omitted = site.migration.checks.filter(
    (item) => item.kind === 'Photo' && item.omitted && pages.has(item.pageId),
  )
  return (
    <section className="migration">
      <style>{styles}</style>
      <b aria-live="polite">
        {issues.length
          ? 'Import · ' + count(issues.length, 'item') + ' to review'
          : 'Import review complete'}
      </b>
      {photos.length > 0 && issues.length > photos.length && (
        <small className="migration-location">
          {count(issues.length - photos.length, 'connection')} ·{' '}
          {count(photos.length, 'missing photo')}
        </small>
      )}
      {photos.length > 1 && <MissingPhotos photos={photos} change={change} />}
      {omitted.length > 0 && (
        <div className="row between migration-entry">
          <span>{count(omitted.length, 'missing photo')} left out</span>
          <Btn
            className="border"
            onClick={() =>
              change((draft) => {
                for (const item of draft.migration.checks) {
                  if (item.kind === 'Photo' && pages.has(item.pageId)) delete item.omitted
                }
              })
            }
          >
            Reopen photo checks
          </Btn>
        </div>
      )}
      {pending.slice(0, limit).map(({ issue, item, action }) => {
        const open = selected === item.id
        return (
          <div className="migration-entry" key={item.id}>
            <div className="row between">
              <span>{issue.message}
                {action && <small className="migration-location">{action.url}</small>}
              </span>
              <Btn
                className="border"
                aria-expanded={open}
                onClick={() => select(open ? '' : item.id)}
              >
                {open ? 'Cancel' : 'Review item'}
              </Btn>
            </div>
            {open && (
              <Resolve
                key={action?.url}
                site={site}
                item={item}
                issue={issue}
                change={change}
                pending={allRows}
              />
            )}
          </div>
        )
      })}
      {issues.length > limit && (
        <Btn onClick={() => show(limit + 6)}>Show more items ({issues.length - limit} left)</Btn>
      )}
      {!preview && <Comparison site={site} />}
    </section>
  )
}
