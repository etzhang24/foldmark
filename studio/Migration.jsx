import React, { useState } from 'react'
import { Field, Btn, Check, Picture } from './ui.jsx'
import { safeLink } from './release.js'
import { migrationIssues, calendarMatch, linkCalendars } from './Migration.js'
import { resolveImport } from './import.js'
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
  const issues = migrationIssues(site)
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
          <b>{count(issues.length, 'check')} before publishing</b>
          <ul>
            {issues.slice(0, 3).map((i) => (
              <li key={i.migrationId}>{i.message}</li>
            ))}
          </ul>
          {issues.length > 3 && <small>And {issues.length - 3} more</small>}
          <p>
            Open the project, then choose <strong>Review</strong> to fix these.
          </p>
        </div>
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

function Resolve({ item, issue, site, change }) {
  const page = site.pages.find((p) => p.id === item.pageId)
  const sections = page.sections.filter((s) => !s.hidden)
  const action = site.actions.find((a) => a.id === issue.actionId)
  const photo = item.kind === 'Photo'
  const form = item.kind === 'Form'
  const [sid, setSection] = useState(item.sectionId)
  const section = sections.find((s) => s.id === sid) || sections[0]
  const [label, setLabel] = useState(item.label)
  const [url, setURL] = useState('')
  const [body, setBody] = useState()
  const [image, setImage] = useState('')
  const [verified, check] = useState(false)
  const [omitting, omit] = useState(false)
  const [error, report] = useState('')
  const link = safeLink(action?.url || url, site)
  const internal = link.startsWith('/')
  const self = link.split(/[?#]/)[0] === page.path
  const ready = photo
    ? image && label.trim()
    : verified &&
      link &&
      !self &&
      (action || label.trim()) &&
      (!form || link.startsWith('https://'))
  function apply() {
    try {
      change((d) =>
        resolveImport(d, item.id, {
          sectionId: section?.id,
          label,
          body,
          image,
          alt: label,
          url: action?.url || url,
          verified,
          omit: omitting,
        }),
      )
    } catch (e) {
      report(e.message)
    }
  }
  return (
    <div className="migration-fix">
      {action ? (
        <p>
          This button was imported. Open it to check the destination. You can also edit the button
          on the page.
        </p>
      ) : (
        <>
          <p>
            {form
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
          {self ? (
            <p className="warn">
              This returns visitors to the same page. Choose a different destination.
            </p>
          ) : form && link && !link.startsWith('https://') ? (
            <p className="warn">Use an HTTPS address.</p>
          ) : !link && (url || action) ? (
            <p className="warn">Enter a working link or page address.</p>
          ) : (
            link && (
              <Check value={verified} set={check}>
                {internal
                  ? 'I checked the page at ' + link
                  : 'I tested this destination and it works.'}
              </Check>
            )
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
              ? 'Confirm link'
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

export function MigrationReview({ site, change }) {
  const [limit, show] = useState(6)
  const [selected, select] = useState('')
  if (!site.migration) return null
  const issues = migrationIssues(site)
  return (
    <section className="migration">
      <style>{styles}</style>
      <b aria-live="polite">
        {issues.length
          ? 'Import · ' + count(issues.length, 'item') + ' to review'
          : 'Import review complete'}
      </b>
      {issues.slice(0, limit).map((issue) => {
        const item = site.migration.checks.find((x) => x.id === issue.migrationId)
        const open = selected === item.id
        return (
          <div className="migration-entry" key={item.id}>
            <div className="row between">
              <span>{issue.message}</span>
              <Btn
                className="border"
                aria-expanded={open}
                onClick={() => select(open ? '' : item.id)}
              >
                {open ? 'Cancel' : 'Review item'}
              </Btn>
            </div>
            {open && <Resolve site={site} item={item} issue={issue} change={change} />}
          </div>
        )
      })}
      {issues.length > limit && <Btn onClick={() => show(limit + 6)}>Show more items</Btn>}
      <Comparison site={site} />
    </section>
  )
}
