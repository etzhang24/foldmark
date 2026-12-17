import React, { useEffect, useRef, useState } from 'react'
import { Btn, Field, Picture, Check } from './ui.jsx'
import { find, firstText, archived, expired, uses } from './data.js'
import { uid, block, newAction } from './model.js'
import { safeLink } from './release.js'
import {
  actionScope,
  updateRegistration,
  eventFields,
  isEvent,
  getEvent,
  setEvent,
  sharedOutside,
  chronological,
  addRecording,
  repeatDates,
  repeatEvent,
  translations,
  translationPending,
  translationStamp,
} from './events.js'
import entryStyle from './entry.css'

function emptyEntry(list, site, copyId) {
  const source = find(list.items, copyId)
  const item = { id: uid(), values: { ...source?.values }, action: '' }
  const button = find(site.actions, source?.action)
  if (source && isEvent(list)) item.values[eventFields(list).date] = ''
  const name = firstText(list)
  if (source && name && !isEvent(list) && item.values[name]) item.values[name] += ' (copy)'
  return {
    c: { ...list, fields: list.fields.slice(), items: [] },
    item,
    button: button ? { ...button, id: uid(), until: '', status: 'open', checked: false } : null,
  }
}

function Repeat({ dates, schedule, set, error, apply }) {
  return (
    <details className="entry-extra" open={!!schedule.frequency || undefined}>
      <summary>Repeat this event</summary>
      <Field
        label="Repeat"
        value={schedule.frequency}
        set={(frequency) => set({ ...schedule, frequency })}
        options={[
          ['', 'Does not repeat'],
          ['weekly', 'Every week'],
          ['fortnightly', 'Every two weeks'],
          ['monthly', 'Every month'],
        ]}
      />
      {schedule.frequency && (
        <>
          <Field
            label="Additional dates"
            type="number"
            value={schedule.count}
            min="1"
            max="52"
            set={(count) => set({ ...schedule, count })}
          />
          {error ? (
            <p className="warn">{error}</p>
          ) : (
            <>
              <p className="hint">
                {dates.slice(0, 3).join(', ')}
                {dates.length > 3 && ' … ' + dates.at(-1)}
              </p>
              <small>
                Each date can be edited separately. Copies keep the same link and signup status.
                Check the link for every new date.
              </small>
              {apply && (
                <Btn className="border full" onClick={apply}>
                  Add {dates.length} more {dates.length === 1 ? 'date' : 'dates'}
                </Btn>
              )}
            </>
          )}
        </>
      )}
    </details>
  )
}

export function EntryEditor({ ctx, list, entry, header, shifts }) {
  const { site, page, day, nav, show, change, notify, confirm } = ctx
  const [draft, setDraft] = useState(() => (entry ? null : emptyEntry(list, site, nav.copy)))
  const [schedule, setSchedule] = useState({ frequency: '', count: 3 })
  const [video, setVideo] = useState('')
  const registration = useRef(null)
  useEffect(() => {
    if (!nav.registration) return
    const next = requestAnimationFrame(() => {
      registration.current?.scrollIntoView({ block: 'start' })
      registration.current?.querySelector('select')?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(next)
  }, [nav])
  const c = draft?.c || list
  const item = draft?.item || entry
  const event = isEvent(c)
  const kind = event ? 'event' : /\b(staff|team|board|members)\b/i.test(c.name) ? 'member' : 'entry'
  const fields = eventFields(c)
  const details = event && getEvent(c, item)
  const button = draft?.button || find(site.actions, item.action)
  const pages = nav.newList ? [page.name] : uses(site, c.id).map((p) => p.name)
  const shared = !draft && sharedOutside(site, item)
  const scope = shared && actionScope(site, item.action)
  const status = button?.status || ''
  const expiredButton = !!button && expired(button.until, day)
  const destination = button && safeLink(button.url, site)
  const text = firstText(c)
  const parent = { id: 'collection', cid: c.id, sid: nav.sid, back: nav.back }
  const back = draft ? nav.back || parent : nav.back?.id === 'element' ? nav.back : parent
  const listOf = (d) => find(d.collections, c.id)
  const canReview = translations(c)
  const title = item.values[text] || ''
  const named = text ? title.trim() : Object.values(item.values).some((v) => v.trim())
  const sameEvent =
    draft &&
    event &&
    details.date &&
    list.items.some(
      (x) =>
        x.values[text]?.trim().toLowerCase() === title.trim().toLowerCase() &&
        x.values[fields.date] === details.date &&
        getEvent(c, x).time === details.time,
    )
  const valid =
    !sameEvent &&
    named &&
    (!event || details.date) &&
    (!button || status === 'closed' || (destination && button.label.trim()))
  let dates = [],
    error = ''
  if (schedule.frequency) {
    try {
      dates = repeatDates(details.date, schedule.frequency, Number(schedule.count))
      if (
        list.items.some(
          (x) =>
            x.id !== item.id && x.values[text] === title && dates.includes(x.values[fields.date]),
        )
      )
        error = 'An event with this name already exists on a repeat date. Check the dates.'
    } catch (e) {
      error = e.message
    }
  }
  function mutate(fn, group = '') {
    if (draft) {
      setDraft((previous) => {
        const next = structuredClone(previous)
        fn(next.c, next.item, next)
        return next
      })
    } else {
      change(
        (d) => {
          const collection = listOf(d)
          fn(collection, find(collection.items, item.id), null, d)
        },
        group && item.id + '-' + group,
      )
    }
  }
  function setButton(patch) {
    mutate(
      (collection, record, pending, d) => {
        if (pending) {
          pending.button ||= button
            ? { ...button, id: uid() }
            : newAction(event ? 'Sign up' : 'Learn more')
          if (
            (patch.url !== undefined && patch.url !== pending.button.url) ||
            (patch.status && patch.status !== pending.button.status)
          )
            pending.button.checked = false
          Object.assign(pending.button, patch)
          record.action = ''
        } else {
          const label = !event && !record.action ? { label: 'Learn more' } : {}
          updateRegistration(d, record, { ...label, ...patch })
        }
      },
      'button-' + Object.keys(patch)[0],
    )
  }
  function selectButton(id) {
    mutate((collection, record, pending) => {
      record.action = id
      if (pending) pending.button = null
    })
  }
  function addEntry() {
    if (!valid || error) return
    change((d) => {
      if (nav.newList) {
        d.collections.push({ ...c, items: [] })
        find(d.pages, page.id).sections.push(
          block('collection', {
            collection: c.id,
            title: c.name,
            layout: event ? 'list' : 'grid',
          }),
        )
      }
      const target = listOf(d)
      for (const [index, f] of c.fields.entries()) {
        if (!find(target.fields, f.id)) target.fields.splice(index, 0, f)
      }
      const next = { ...item }
      if (draft.button) {
        d.actions.push(draft.button)
        next.action = draft.button.id
      }
      target.items.push(next)
      if (dates.length) repeatEvent(d, target, next, dates)
    })
    const origin = nav.back?.id === 'item' ? nav.back.back : nav.back
    show({ id: 'collection', cid: c.id, back: origin?.id === 'collection' ? origin.back : origin })
    notify(
      (dates.length ? dates.length + 1 + ' events' : title || 'Entry') +
        ' added to ' +
        (pages.join(', ') || c.name) +
        '.',
    )
  }
  function regularField(f) {
    const set = (value, key = f.id) =>
      mutate((collection, record) => {
        record.values[key] = value
      }, key)
    return (
      <div key={f.id}>
        {f.type === 'image' ? (
          <>
            <Picture label={f.label} value={item.values[f.id]} alert={notify} set={set} />
            {item.values[f.id] && (
              <Field
                label="Image description"
                value={item.values[f.id + 'Alt']}
                set={(v) => set(v, f.id + 'Alt')}
              />
            )}
          </>
        ) : (
          <Field
            label={f.label}
            type={f.type === 'date' ? 'date' : f.type === 'text' && text !== f.id ? 'area' : 'text'}
            required={f.id === text || (event && f.id === fields.date)}
            value={item.values[f.id]}
            set={set}
          />
        )}
      </div>
    )
  }
  return (
    <div className="entry-edit">
      <style>{entryStyle}</style>
      {header(
        draft ? (nav.copy ? 'Duplicate ' : 'New ') + kind : event ? 'Edit event' : c.name,
        back,
      )}
      <small>
        {pages.length ? (draft ? 'Will appear on ' : 'Updates ') + pages.join(', ') : c.name}
      </small>
      {draft && <p className="hint">Your draft stays here until you add it. Back discards it.</p>}
      {archived(c, item, day) && (
        <p className="warn">This date has passed. Visitors won’t see this {kind}.</p>
      )}
      {event && (
        <>
          {regularField(find(c.fields, text))}
          {regularField(find(c.fields, fields.date))}
          {['time', 'place', 'details'].map((k) => (
            <Field
              key={k}
              label={{ time: 'Time', place: 'Location', details: 'Details' }[k]}
              type={k === 'details' ? 'area' : 'text'}
              placeholder={
                {
                  time: '10 am – 2 pm ET',
                  place: 'Address or meeting point',
                  details: 'What to expect or bring',
                }[k]
              }
              value={details[k]}
              set={(v) => mutate((list, x) => setEvent(list, x, { [k]: v }), k)}
            />
          ))}
        </>
      )}
      {c.fields.filter((f) => !event || !Object.values(fields).includes(f.id)).map(regularField)}
      {canReview.length > 0 &&
        (translationPending(c, item) ? (
          <div className="callout">
            <small>Check the translation against the current text before sharing.</small>
            <Btn
              className="border full"
              disabled={canReview.some((f) => !item.values[f.id]?.trim())}
              onClick={() =>
                mutate((list, x) => {
                  x.translationSource = translationStamp(list, x)
                })
              }
            >
              Translation reviewed
            </Btn>
          </div>
        ) : (
          <small>Translation reviewed</small>
        ))}
      <div ref={registration} className="entry-scope">
        {shared && (
          <div className="callout">
            <b>Only this {kind}</b>
            <p>
              “{button?.label}” also appears elsewhere. Changes here leave other{' '}
              {event ? 'signups' : 'links'} intact.
            </p>
            <small>
              {scope.count} places on {scope.pages.length}{' '}
              {scope.pages.length === 1 ? 'page' : 'pages'} · {scope.pages.join(', ')}
            </small>
            <Btn
              className="border full"
              onClick={() => show({ id: 'action', aid: item.action, back: nav, applyAll: true })}
            >
              Edit all {scope.count} places
            </Btn>
          </div>
        )}
        <Field
          label={event ? 'Registration' : 'Button status'}
          value={status}
          options={[
            ['', 'No button'],
            ['open', 'Open'],
            ['waitlist', 'Waitlist'],
            ['closed', 'Closed'],
          ]}
          set={(v) =>
            v
              ? setButton({ status: v, ...(expiredButton && v !== 'closed' ? { until: '' } : {}) })
              : selectButton('')
          }
        />
        {button && (
          <>
            {status === 'open' && (
              <Field
                label="Button label"
                value={button.label}
                set={(label) => setButton({ label })}
              />
            )}
            {status !== 'closed' && (
              <>
                <Field
                  label={
                    status === 'waitlist' ? 'Waitlist link' : event ? 'Signup link' : 'Destination'
                  }
                  placeholder="https://…"
                  value={button.url}
                  set={(url) => setButton({ url })}
                />
                {!destination && (
                  <small className="warn">Add a link or choose an existing button.</small>
                )}
                {destination && !destination.startsWith('/') && (
                  <>
                    <a href={destination} className="out" target="_blank" rel="noopener noreferrer">
                      Test destination ↗
                    </a>
                    <Check value={button.checked} set={(checked) => setButton({ checked })}>
                      I tested this {status === 'waitlist' ? 'waitlist' : 'destination'}.
                    </Check>
                  </>
                )}
                <Field
                  label="Last day open"
                  type="date"
                  value={button.until}
                  set={(until) => setButton({ until })}
                />
                {expiredButton && (
                  <small className="warn">
                    Closed since {button.until}. Change or clear the date to reopen.
                  </small>
                )}
              </>
            )}
            {(status === 'closed' || button.until) && (
              <Field
                label="Closed message"
                value={button.fallback}
                set={(fallback) => setButton({ fallback })}
              />
            )}
          </>
        )}
        {site.actions.length > 0 && (
          <details className="entry-extra">
            <summary>Use an existing button</summary>
            <Field
              label="Replace with"
              value={item.action}
              set={selectButton}
              options={[
                ['', 'None'],
                ...site.actions.map((a) => [
                  a.id,
                  (a.label || 'Untitled') +
                    ' · ' +
                    (a.status === 'closed' ? 'Closed' : a.url || 'Unlinked'),
                ]),
              ]}
            />
            <small>Reuse a destination. Editing it here creates an independent copy.</small>
          </details>
        )}
      </div>
      {event && (
        <Repeat
          dates={dates}
          schedule={schedule}
          set={setSchedule}
          error={error}
          apply={
            !draft &&
            valid &&
            (() =>
              confirm('Add ' + dates.length + ' more dates for “' + title + '”?', () => {
                change((d) => repeatEvent(d, listOf(d), item, dates))
                show(parent)
              }))
          }
        />
      )}
      {event && !draft && expired(details.date, day) && (
        <details className="entry-extra">
          <summary>Share a workshop recording</summary>
          <p className="hint">
            Add a searchable recording to {page.name}. The original event stays in this list.
          </p>
          <Field label="Recording link" value={video} set={setVideo} placeholder="https://…" />
          <Btn
            className="border full"
            disabled={!safeLink(video, site).startsWith('https://')}
            onClick={() => {
              let library
              change((d) => {
                library = addRecording(d, find(d.pages, page.id), c, item, video.trim())
              })
              show({ id: 'collection', cid: library.id })
              notify('Recording added to ' + page.name + '.')
            }}
          >
            Add recording
          </Btn>
        </details>
      )}
      {draft ? (
        <>
          {sameEvent ? (
            <p className="warn">This event already exists at that date and time.</p>
          ) : (
            !valid && (
              <p className="hint">
                Enter a {event ? 'name and date' : 'name'} and check any button link.
              </p>
            )
          )}
          <div className="row between">
            <Btn onClick={() => show(back)}>Cancel</Btn>
            <Btn className="primary" i="plus" disabled={!valid || !!error} onClick={addEntry}>
              Add {dates.length ? dates.length + 1 + ' events' : kind}
            </Btn>
          </div>
        </>
      ) : (
        <>
          <Btn className="primary full" onClick={() => show(back)}>
            Done
          </Btn>
          <div className="row">
            <Btn
              i="copy"
              className="border"
              onClick={() => show({ id: 'newItem', cid: c.id, copy: item.id, back: nav })}
            >
              Duplicate
            </Btn>
            {!chronological(c) && shifts(c.items, c.items.indexOf(item), (d) => listOf(d).items)}
            <Btn
              i="trash"
              className="danger"
              label="Remove entry"
              onClick={() =>
                confirm('Delete this ' + kind + ' everywhere?', () => {
                  change((d) => (listOf(d).items = listOf(d).items.filter((x) => x.id !== item.id)))
                  show(parent)
                })
              }
            />
          </div>
        </>
      )}
    </div>
  )
}
