import React, { useMemo, useState } from 'react'
import { Btn, Check, Field, I } from './ui.jsx'
import { block, uid } from './model.js'
import { find, uses } from './data.js'
import { isEvent, newEventList } from './events.js'
import { photo } from './Public.jsx'
import { audit } from './release.js'
import { reviewTasks } from './Migration.js'
import { applyHours, hoursLocations, pagePhotos, upcoming } from './updateTasks.js'
export { default as updatesCss } from './updates.css'

const icons = {
  events: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1',
  hours: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2',
  team: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20a7 6 0 1 1 14 0M17 5a3 3 0 0 1 0 6m1 3q4 1 4 6',
  volunteer: 'M12 21 4.5 13C-2 6 7 .5 12 7 17 .5 26 6 19.5 13Z',
}

function Task({ icon, children, onClick }) {
  return (
    <button className="listrow updateTask" type="button" onClick={onClick}>
      {icons[icon] ? (
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={icons[icon]} />
        </svg>
      ) : (
        <I n={icon} size={17} />
      )}
      <span>{children}</span>
      <I n="right" size={13} />
    </button>
  )
}

const pages = (site) => site.pages.map((p) => [p.id, p.name || p.path])

function PagePicker({ ctx, task }) {
  return (
    <div className="row updatePage">
      <select
        aria-label="Current page"
        value={ctx.page.id}
        onChange={(e) => {
          ctx.go(e.target.value)
          if (task) ctx.show({ id: 'updates', task })
        }}
      >
        {pages(ctx.site).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      {!task && (
        <Btn i="plus" className="border" label="New page" onClick={() => ctx.dialog('page')} />
      )}
    </div>
  )
}

function Records({ ctx, events }) {
  const { site, page, show } = ctx
  const lists = site.collections.filter((c) =>
    events
      ? isEvent(c)
      : !isEvent(c) &&
        /\b(staff|staffers|team|board|leadership|people|employees?|directors?|faculty|trustees?)\b/i.test(
          c.name,
        ),
  )
  const back = { id: 'updates', task: events ? 'events' : 'team' }
  const add = () => {
    const newList = events
      ? newEventList()
      : {
          id: uid(),
          name: 'Our team',
          items: [],
          archive: false,
          fields: ['Name', 'Role', 'Bio', 'Photo'].map((label) => ({
            id: uid(),
            label,
            type: label === 'Photo' ? 'image' : 'text',
          })),
        }
    show({ id: 'newItem', newList, back })
  }
  return (
    <>
      {lists.map((c) => (
        <div key={c.id} className="updateList">
          <b>{c.name}</b>
          <small>
            {uses(site, c.id)
              .map((p) => p.name)
              .join(', ') || 'No pages yet'}
          </small>
          <Btn
            className="primary full"
            i="plus"
            onClick={() => show({ id: 'newItem', cid: c.id, back })}
          >
            {events ? 'Add event' : 'Add member'}
          </Btn>
          <Btn
            className="border full"
            i="edit"
            onClick={() => show({ id: 'collection', cid: c.id, back })}
          >
            {events ? 'Edit events & signups' : 'Edit members'}
          </Btn>
        </div>
      ))}
      {(!lists.length || (!events && lists.every((c) => /board|trustees/i.test(c.name)))) && (
        <>
          <p className="hint">
            {events ? 'Your first event' : 'A new staff list'} will appear on <b>{page.name}</b>{' '}
            when you save.
          </p>
          <Btn i="plus" className={lists.length ? 'border full' : 'primary full'} onClick={add}>
            {events ? 'Add first event' : 'Start staff list'}
          </Btn>
        </>
      )}
      <Btn className="full" onClick={() => show({ id: 'content' })}>
        All content
      </Btn>
    </>
  )
}

function Announcement({ ctx }) {
  const { site, page, day, change, go, notify } = ctx
  const [message, write] = useState(''),
    [start, startOn] = useState(''),
    [end, endOn] = useState('')
  const [action, link] = useState(''),
    [pid, choose] = useState(page.id)
  const invalid = end && (end < day || (start && end < start))
  const buttons = site.actions.filter(
    (a) => a.status !== 'closed' && (!a.until || a.until >= (start || day)),
  )
  const button = find(buttons, action)?.id || ''
  const notices = site.pages.flatMap((p) =>
    p.sections
      .filter((s) => s.type === 'banner' && !s.hidden)
      .map((s) => ({ page: p, section: s })),
  )
  function add(e) {
    e.preventDefault()
    if (invalid || !message.trim()) return
    const notice = block('banner', {
      title: message.trim(),
      tone: 'accent',
      space: 'tight',
      start,
      end,
      action: button,
    })
    change((d) => find(d.pages, pid).sections.unshift(notice))
    go(pid)
    notify(
      start > day
        ? 'Scheduled in your draft. Set the preview date to ' + start + ' to see it.'
        : 'Announcement added to your draft.',
    )
  }
  return (
    <>
      <form onSubmit={add}>
        <Field
          label="Message"
          type="area"
          value={message}
          set={write}
          required
          placeholder="Our office will close at noon on Friday."
        />
        <Field label="Show at the top of" options={pages(site)} value={pid} set={choose} />
        <Field label="Show from" type="date" value={start} set={startOn} min={day} />
        <Field label="Last visible day" type="date" value={end} set={endOn} min={start || day} />
        {invalid ? (
          <p className="warn" role="alert">
            Choose an end date on or after the start date and today.
          </p>
        ) : (
          <small>Leave both dates blank to show it from publication until you remove it.</small>
        )}
        {buttons.length > 0 && (
          <Field
            label="Button"
            value={button}
            set={link}
            options={[['', 'No button'], ...buttons.map((a) => [a.id, a.label])]}
          />
        )}
        {action && !button && (
          <p className="warn">That button closes before this starts. It won’t appear.</p>
        )}
        <button type="submit" className="btn full primary" disabled={!message.trim() || !!invalid}>
          Add to draft
        </button>
      </form>
      {notices.length > 0 && <h4>Existing announcements</h4>}
      {notices.map(({ page: p, section: s }) => (
        <button
          className="updateEntry"
          key={p.id + ':' + s.id}
          onClick={() => ctx.fix({ pageId: p.id, sectionId: s.id })}
        >
          <span>
            {s.title || 'Announcement'}
            <small>
              {p.name}
              {s.end ? ' · Ends ' + s.end : ''}
            </small>
          </span>
          <I n="right" />
        </button>
      ))}
    </>
  )
}

function Hours({ ctx }) {
  const { site, page, change, go, notify } = ctx
  const locations = hoursLocations(site)
  const existing = locations.length > 0
  const targets = [
    ...locations,
    ...site.pages
      .filter((p) => !locations.some((t) => t.pid === p.id))
      .map((p) => ({ pid: p.id, name: p.name, body: '' })),
  ]
  const first =
    locations.find((t) => t.pid === page.id) ||
    locations[0] ||
    targets.find((t) => t.pid === page.id)
  const [selected, choose] = useState([first]),
    [text, write] = useState(first.body)
  const [edited, setEdited] = useState(false)
  const checked = (t) => selected.some((x) => x.pid === t.pid && x.sid === t.sid)
  function toggle(t, on) {
    const next = on ? [...selected, t] : selected.filter((x) => x.pid !== t.pid || x.sid !== t.sid)
    if (!edited && next.length === 1 && next[0].sid) write(next[0].body)
    choose(next)
  }
  function save() {
    if (!selected.length || !text.trim()) return
    let sid
    change((d) => {
      sid = applyHours(d, selected, text.trim())
    })
    go(selected[0].pid)
    ctx.focus?.(sid)
    notify('Updated hours on ' + selected.map((t) => t.name).join(', ') + '.')
  }
  return (
    <>
      <p className="hint">
        {existing
          ? 'Choose which hours to change. Other sections will stay as they are.'
          : 'Add an Hours section to the bottom of the selected pages. If your hours are already in other text, edit it on the page.'}
      </p>
      {targets.map((t) => (
        <Check key={t.pid + ':' + t.sid} value={checked(t)} set={(on) => toggle(t, on)}>
          <span>
            {t.name}
            {t.sid ? (
              <small>
                {t.title} · {t.body || 'Empty'}
              </small>
            ) : (
              existing && <small>New hours section</small>
            )}
          </span>
        </Check>
      ))}
      <Field
        label="Hours"
        type="area"
        value={text}
        set={(v) => {
          setEdited(true)
          write(v)
        }}
        placeholder="Mon–Fri, 10 am to 4 pm"
      />
      <Btn className="primary full" onClick={save} disabled={!text.trim() || !selected.length}>
        {existing ? 'Update hours' : 'Add hours'}
        {selected.length > 1 ? ' in ' + selected.length + ' places' : ''}
      </Btn>
    </>
  )
}

function Photos({ ctx }) {
  const { site, page, day, select, show, visual } = ctx
  const photos = pagePhotos(site, page, day)
  return (
    <>
      <PagePicker ctx={ctx} task="photos" />
      <p className="hint">
        {photos.length
          ? 'Choose a photo to replace it. Shared photos change on each page listed.'
          : 'No photos are visible here today. Choose another page or add a photo.'}
      </p>
      {photos.map(({ sid, eid, src, label, shared }) => (
        <button
          className="updateEntry"
          key={sid + ':' + eid}
          type="button"
          onClick={() => {
            select(sid, true)
            show({ id: 'element', sid, eid })
            visual.imagePicker()
          }}
        >
          {photo(src) ? <img src={photo(src)} alt="" /> : <I n="photo" />}
          <span>
            {label}
            {shared && <small>{shared}</small>}
          </span>
          <I n="right" />
        </button>
      ))}
      <Btn i="plus" className="border full" onClick={() => visual.add('image')}>
        Add photo
      </Btn>
    </>
  )
}

function Dashboard({ ctx }) {
  const { site, day, show, go, dialog, build } = ctx
  function task(name) {
    if (name === 'events') {
      const calendars = site.collections.filter(isEvent)
      if (calendars.length === 1) {
        show({ id: 'collection', cid: calendars[0].id, back: { id: 'updates' } })
        return
      }
    }
    show({ id: 'updates', task: name })
  }
  const volunteer = site.pages.find(
    (p) => /^volunteer(s|ing)?$/i.test(p.name.trim()) || /^\/volunteer(s|ing)?\/?$/i.test(p.path),
  )
  const checks = useMemo(
    () =>
      reviewTasks(audit(site,day).filter(issue=>issue.level==='error')),
    [site, day],
  )
  const dates = useMemo(() => upcoming(site, day), [site, day])
  const [all, expand] = useState(false)
  return (
    <>
      <PagePicker ctx={ctx} />
      <h4>Quick updates</h4>
      <Task icon="events" onClick={() => task('events')}>
        Events &amp; signups
      </Task>
      <Task icon="banner" onClick={() => task('notice')}>
        Post announcement
      </Task>
      <Task icon="hours" onClick={() => task('hours')}>
        Update hours
      </Task>
      <Task icon="team" onClick={() => task('team')}>
        Staff &amp; board
      </Task>
      <Task icon="photo" onClick={() => task('photos')}>
        Change a photo
      </Task>
      <Task
        icon="volunteer"
        onClick={() => (volunteer ? go(volunteer.id) : build('Create a volunteer page', true))}
      >
        {volunteer ? 'Open volunteer page' : 'Create volunteer page'}
      </Task>
      <div className={'updateChecks ' + (checks.length ? 'attention' : '')}>
        <button type="button" className="updateTitle" onClick={() => dialog('review')}>
          <I n={checks.length ? 'warning' : 'check'} />
          <span>{checks.length ? checks.length + ' before export' : 'No export blockers'}</span>
          <small>Review &amp; export</small>
        </button>
        {checks.slice(0, 2).map((x, i) => (
          <button key={i} className="updateEntry" onClick={() => ctx.fix(x)}>
            <span>{x.message}</span>
            <b>Fix</b>
          </button>
        ))}
      </div>
      {dates.length > 0 && (
        <>
          <div className="row between updateHeading">
            <h4>Coming up</h4>
            {dates.length > 3 && (
              <button className="linkbtn" onClick={() => expand(!all)}>
                {all ? 'Show less' : 'All ' + dates.length}
              </button>
            )}
          </div>
          {dates.slice(0, all ? dates.length : 3).map(({ name, date, detail, target }, i) => (
            <button key={i} className="updateEntry" onClick={() => ctx.fix(target)}>
              <time dateTime={date}>
                {date === day
                  ? 'Today'
                  : new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                    })}
              </time>
              <span>
                {name}
                <small>{detail}</small>
              </span>
              <I n="right" size={13} />
            </button>
          ))}
        </>
      )}
      <div className="rule" />
      <button className="listrow muted" onClick={() => show({ id: 'content' })}>
        <I n="database" />
        All content
      </button>
      {!ctx.pilot && <button className="listrow muted" onClick={() => dialog('import')}>
        <I n="folder" />
        Import site
      </button>}
    </>
  )
}

const tasks = {
  events: ['Events & signups', Records],
  team: ['Staff & board', Records],
  notice: ['Announcements', Announcement],
  hours: ['Hours', Hours],
  photos: ['Photos', Photos],
}
export function Updates({ ctx }) {
  const { task } = ctx.nav
  const [heading, Panel] = tasks[task] || ['', Dashboard]
  return (
    <div className="updatePanel">
      {heading && (
        <div className="row panehead">
          <Btn i="back" label="Back to updates" onClick={() => ctx.show({ id: 'updates' })} />
          <h2>{heading}</h2>
        </div>
      )}
      <Panel ctx={ctx} events={task === 'events'} />
    </div>
  )
}
