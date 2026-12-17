import React, { useState } from 'react'
import { I, Btn, Check, Field, Picture } from './ui.jsx'
import { uid, newAction, block } from './model.js'
import { safeLink } from './release.js'
import { EntryEditor } from './EntryEditor.jsx'
import {
  actionScope,
  isEvent,
  orderedItems,
  chronological,
  eventFields,
  translationPending,
} from './events.js'
import { find, uses, formats, firstText, archived, reorder, expired } from './data.js'

export function Inspector({ ctx }) {
  const { site, page, nav, show, change, go, notify, day, confirm, select } = ctx
  const [fieldName, setName] = useState(''),
    [pendingPath, setPath] = useState(null),
    [kind, setKind] = useState('text')
  const pg = (d) => find(d.pages, page.id),
    section = (d) => find(pg(d).sections, nav.sid),
    col = (d) => find(d.collections, nav.cid),
    item = (d) => find(col(d)?.items || [], nav.iid),
    action = (d) => find(d.actions, nav.aid)
  const s = section(site),
    c = col(site),
    it = item(site),
    a = action(site)
  function patch(fn, prop, value) {
    change(
      (d) => {
        const o = fn(d)
        if (!o) return
        o[prop] = value
        if (fn === section && value && o.frames?.[prop]?.hidden) delete o.frames[prop].hidden
      },
      nav.id + nav.sid + nav.iid + prop,
    )
  }
  function commitPath(e) {
    const next = e.currentTarget.value.trim().normalize('NFC')
    const previous = page.path
    setPath(null)
    if (next === previous) return
    const canonical = (path) => path.replace(/\/$/, '').toLowerCase()
    if (
      !next.startsWith('/') ||
      /[?#]/.test(next) ||
      !safeLink(next, { pages: [{ path: next }] }) ||
      site.pages.some((p) => p.id !== page.id && canonical(p.path) === canonical(next))
    ) {
      notify('Address unchanged. Use a unique address like /our-work.')
      return
    }
    change((d) => {
      pg(d).path = next
      if (!previous.startsWith('/') || previous === '/' || !safeLink(previous, site)) return
      if (site.pages.some((p) => p.id !== page.id && p.path === previous)) return
      const relink = (url) => {
        const path = url.split(/[?#]/)[0]
        return path.replace(/\/$/, '') === previous.replace(/\/$/, '')
          ? next + url.slice(path.length)
          : url
      }
      for (const a of d.actions) a.url = relink(a.url)
      for (const r of d.redirects) r.to = relink(r.to)
      for (const c of d.collections) {
        for (const f of c.fields.filter((f) => f.type === 'link')) {
          for (const { values } of c.items) if (values[f.id]) values[f.id] = relink(values[f.id])
        }
      }
    })
  }
  const prop = (fn, k, label, type = 'text', options) => (
    <Field
      label={label}
      type={type}
      value={fn(site)[k]}
      set={(v) => patch(fn, k, v)}
      options={options}
    />
  )
  const used = (id) =>
    'Used on ' +
    (uses(site, id)
      .map((p) => p.name)
      .join(', ') || 'no pages yet')
  const header = (label, back = { id: 'pages' }) => (
    <div className="row panehead">
      <Btn i="back" label="Back" onClick={() => show(back)} />
      <h2>{label}</h2>
    </div>
  )
  const row = (label, i, fn, count) => (
    <button type="button" className="listrow" onClick={fn}>
      <I n={i} />
      <span>{label}</span>
      {count != null && <small>{count}</small>}
      <I n="right" size={13} />
    </button>
  )
  const actions = (fn, k = 'action') => {
    const val = fn(site)[k]
    const open = () => {
      const act = newAction('New button')
      change((d) => {
        d.actions.push(act)
        fn(d)[k] = act.id
      })
      show({ id: 'action', aid: act.id, back: nav })
    }
    return (
      <>
        <Field
          label={k === 'navAction' ? 'Navigation button' : 'Button'}
          value={val}
          set={(v) => (v === '+' ? open() : patch(fn, k, v))}
          options={[
            ['', 'None'],
            ...site.actions.map((v) => [v.id, v.label || 'Untitled button']),
            ['+', '+ New button…'],
          ]}
        />
        {val &&
          row('Edit shared button', 'link', () => show({ id: 'action', aid: val, back: nav }))}
      </>
    )
  }
  function shifts(arr, i, fn) {
    return (
      <>
        <Btn
          i="up"
          label="Move up"
          disabled={!i}
          onClick={() => change((d) => reorder(fn(d), i, i - 1))}
        />
        <Btn
          i="down"
          label="Move down"
          disabled={i === arr.length - 1}
          onClick={() => change((d) => reorder(fn(d), i, i + 1))}
        />
      </>
    )
  }
  function insert(type, cid = '') {
    const sec = block(type, {
      title: cid
        ? find(site.collections, cid).name
        : {
            hero: 'Welcome',
            text: 'New section',
            photo: '',
            banner: 'New announcement',
            faq: 'Frequently asked question',
            links: 'Get involved',
          }[type],
      tone: type === 'banner' ? 'accent' : 'paper',
      layout: cid ? 'grid' : 'left',
      collection: cid,
      body: ['text', 'hero', 'faq'].includes(type) ? 'Write your text here.' : '',
    })
    change((d) => pg(d).sections.splice(type === 'banner' ? 0 : pg(d).sections.length, 0, sec))
    select(sec.id, true)
  }
  if (nav.id === 'insert')
    return (
      <>
        {header('Add a section')}
        <p className="hint">Start with a layout or show content you already manage.</p>
        {Object.entries(formats)
          .filter(([k]) => k !== 'collection')
          .map(([k, label]) => (
            <div key={k}>{row(label, k, () => insert(k))}</div>
          ))}
        <h4>Shared collections</h4>
        {site.collections.map((x) => (
          <div key={x.id}>
            {row(x.name, 'collection', () => insert('collection', x.id), x.items.length)}
          </div>
        ))}
        {row('New collection', 'plus', () => show({ id: 'newCollection' }))}
      </>
    )
  if (nav.id === 'section' && s) {
    const idx = page.sections.indexOf(s)
    return (
      <>
        {header(formats[s.type])}
        <div className="row control">
          {shifts(page.sections, idx, (d) => pg(d).sections)}
          <Btn
            i="copy"
            label="Duplicate section"
            onClick={() => {
              const id = uid()
              change((d) => pg(d).sections.splice(idx + 1, 0, { ...s, id }))
              select(id, true)
            }}
          />
          <Btn
            i="trash"
            className="danger"
            label="Delete section"
            onClick={() =>
              confirm('Remove this section?', () => {
                change((d) => pg(d).sections.splice(idx, 1))
                show({ id: 'pages' })
              })
            }
          />
        </div>
        {s.collection && find(site.collections, s.collection) && (
          <div className="callout">
            {row('Edit ' + find(site.collections, s.collection).name, 'collection', () =>
              show({ id: 'collection', cid: s.collection, back: nav }),
            )}
            <small>{used(s.collection)}</small>
          </div>
        )}
        {prop(section, 'title', 'Heading')}
        {prop(section, 'body', 'Text', 'area')}
        {actions(section)}
        <h4>Appearance</h4>
        {prop(
          section,
          'layout',
          'Layout',
          'text',
          s.type === 'collection'
            ? [
                ['grid', 'Card grid'],
                ['list', 'Rows'],
              ]
            : [
                ['left', 'Text first'],
                ['right', 'Image first'],
                ['center', 'Centered'],
              ],
        )}
        <Field
          label="Spacing"
          value={s.space || 'normal'}
          set={(v) => patch(section, 'space', v)}
          options={[
            ['tight', 'Compact'],
            ['normal', 'Regular'],
            ['airy', 'Spacious'],
          ]}
        />
        {prop(section, 'tone', 'Background', 'text', [
          ['paper', 'Paper'],
          ['white', 'White'],
          ['accent', 'Accent'],
          ['tint', 'Light tint'],
        ])}
        <Field
          label={'Heading size · ' + Math.round(s.size * 100) + '%'}
          type="range"
          min=".5"
          max="2"
          step=".05"
          value={s.size}
          set={(v) => patch(section, 'size', Number(v))}
        />
        <Picture value={s.image} alert={notify} set={(v) => patch(section, 'image', v)} />
        {s.image && prop(section, 'alt', 'Image description')}
        <h4>Visibility</h4>
        <Check value={s.hidden} set={(v) => patch(section, 'hidden', v)}>
          Hide this section
        </Check>
        {prop(section, 'start', 'Show from', 'date')}
        {prop(section, 'end', 'Last visible day', 'date')}
        {expired(s.end, day) && (
          <p className="warn">
            This section expired on {s.end}. Clear the last day to show it again.
          </p>
        )}
        {s.start > day && <p className="hint">Scheduled to appear on {s.start}.</p>}
      </>
    )
  }
  if (nav.id === 'content')
    return (
      <>
        <div className="grouphead">
          <h4>Collections</h4>
          <Btn i="plus" label="New collection" onClick={() => show({ id: 'newCollection' })} />
        </div>
        {site.collections.map((x) => (
          <div key={x.id}>
            {row(x.name, 'collection', () => show({ id: 'collection', cid: x.id }), x.items.length)}
          </div>
        ))}
        <div className="grouphead">
          <h4>Shared buttons</h4>
          <Btn
            i="plus"
            label="New button"
            onClick={() => {
              let v = newAction('New button')
              change((d) => d.actions.push(v))
              show({ id: 'action', aid: v.id })
            }}
          />
        </div>
        {site.actions.map((x) => (
          <div key={x.id}>
            {row(
              x.label || 'Untitled',
              'link',
              () => show({ id: 'action', aid: x.id }),
              expired(x.until, day) ? 'Expired' : x.status === 'open' ? null : x.status,
            )}
          </div>
        ))}
        <p className="hint">Edit a record once to update every page that uses it.</p>
      </>
    )
  if (nav.id === 'newCollection')
    return (
      <>
        {header('New collection', { id: 'content' })}
        <Field label="Name" value={fieldName} set={setName} placeholder="Services" />
        <Btn
          className="primary full"
          disabled={!fieldName.trim()}
          onClick={() => {
            const v = {
              id: uid(),
              name: fieldName.trim(),
              archive: false,
              fields: [{ id: uid(), label: 'Name', type: 'text' }],
              items: [],
            }
            const sec = block('collection', { title: v.name, collection: v.id, layout: 'grid' })
            change((d) => {
              d.collections.push(v)
              pg(d).sections.push(sec)
            })
            show({ id: 'collection', cid: v.id, sid: sec.id })
          }}
        >
          Add to {page.name}
        </Btn>
      </>
    )
  if (nav.id === 'collection' && c) {
    const add = () => show({ id: 'newItem', cid: c.id, back: nav })
    const event = isEvent(c)
    const date = eventFields(c).date
    const note = (x) => {
      if (archived(c, x, day)) return 'Past'
      if (translationPending(c, x)) return 'Translation'
      if (!event || !x.values[date]) return null
      const when = new Date(x.values[date] + 'T12:00:00')
      return Number.isFinite(+when)
        ? when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        : null
    }
    return (
      <>
        {header(c.name, nav.back || { id: 'content' })}
        <small>{used(c.id)}</small>
        <div className="grouphead">
          <h4>Entries</h4>
          <Btn i="plus" label={'New ' + (event ? 'event' : 'entry')} onClick={add} />
        </div>
        {orderedItems(c, day).map((x, index) => (
          <div key={x.id}>
            {row(
              x.values[firstText(c)] || x.values.photoAlt || (x.values.photo ? 'Photo ' + (index + 1) : 'Untitled'),
              x.values.photo ? 'photo' : 'file',
              () => show({ ...nav, id: 'item', iid: x.id }),
              note(x),
            )}
          </div>
        ))}
        <Btn i="plus" className="border full" onClick={add}>
          Add {event ? 'event' : 'entry'}
        </Btn>
        {date && (
          <Check value={chronological(c)} set={(v) => patch(col, 'byDate', v)}>
            Show in date order on every page
          </Check>
        )}
        <details open={ctx.design !== false || nav.editFields || undefined}>
          <summary style={{ cursor: 'pointer', fontWeight: 550, fontSize: 13 }}>
            Fields and settings
          </summary>
          <h4>Fields</h4>
          {c.fields.map((x, i) => (
            <div className="row compact" key={x.id}>
              <input
                aria-label={'Field ' + (i + 1)}
                value={x.label}
                onChange={(e) => change((d) => (col(d).fields[i].label = e.target.value), x.id)}
              />
              <small style={{ flexShrink: 0 }}>{x.type}</small>
              <Btn
                i="trash"
                label={'Delete ' + x.label}
                disabled={x.id === firstText(c) || c.fields.length === 1}
                onClick={() =>
                  confirm('Remove this field from all entries?', () =>
                    change((d) => {
                      const list = col(d)
                      list.fields.splice(i, 1)
                      if (!list.fields.some((f) => f.type === 'date')) {
                        list.archive = false
                        delete list.byDate
                      }
                      for (const m of list.items) {
                        delete m.values[x.id]
                        delete m.values[x.id + 'Alt']
                      }
                    }),
                  )
                }
              />
            </div>
          ))}
          <Field
            label="New field"
            value={fieldName}
            set={setName}
            placeholder={kind === 'translation' ? 'Spanish, French…' : 'Headshot, price, details…'}
          />
          <div className="row">
            <select
              aria-label="New field type"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {['text', 'image', 'link', 'date', 'translation'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <Btn
              i="plus"
              className="border"
              disabled={!fieldName.trim()}
              onClick={() => {
                const translation = kind === 'translation'
                const label = (translation ? 'Translation · ' : '') + fieldName.trim()
                change((d) =>
                  col(d).fields.push({ id: uid(), label, type: translation ? 'text' : kind }),
                )
                setName('')
              }}
            >
              Add field
            </Btn>
          </div>
          {kind === 'translation' && (
            <small>
              Enter the language above. Review each translation whenever the original text changes.
            </small>
          )}
          <Check value={!!c.search} set={(v) => patch(col, 'search', v)}>
            Let visitors search this collection
          </Check>
          {c.fields.some((f) => f.type === 'date') && (
            <Check value={c.archive} set={(v) => patch(col, 'archive', v)}>
              Hide past entries on every page
            </Check>
          )}
          {prop(col, 'name', 'Collection name')}
          {row('Show on ' + page.name, 'plus', () => insert('collection', c.id))}
          <Btn
            className="danger"
            disabled={!!uses(site, c.id).length}
            onClick={() =>
              confirm('Remove this collection?', () => {
                change((d) => (d.collections = d.collections.filter((x) => x.id !== c.id)))
                show({ id: 'content' })
              })
            }
          >
            Delete unused collection
          </Btn>
        </details>
      </>
    )
  }
  if ((nav.id === 'item' && it) || (nav.id === 'newItem' && (c || nav.newList)))
    return (
      <EntryEditor ctx={ctx} list={c || nav.newList} entry={it} header={header} shifts={shifts} />
    )
  if (nav.id === 'action' && a) {
    const url = safeLink(a.url, site)
    const scope = actionScope(site, a.id)
    const back = nav.back || { id: 'content' }
    const source = (d) => {
      if (back.id === 'style') return d.navAction === a.id ? d : null
      const section = find(pg(d).sections, back.sid)
      if (!section) return null
      const owner = find(section.boxes || [], back.eid) || section
      return owner.action === a.id ? owner : null
    }
    const all =
      scope.count +
      ' places on ' +
      scope.pages.length +
      (scope.pages.length === 1 ? ' page' : ' pages')
    if (scope.count > 1 && !nav.applyAll)
      return (
        <>
          {header('Shared button', back)}
          <p>
            “{a.label}” appears in {all}.
          </p>
          <p className="hint">{scope.pages.join(', ')}</p>
          {source(site) && back.id !== 'style' && (
            <Btn
              className="primary full"
              onClick={() => {
                const copy = { ...a, id: uid() }
                change((d) => {
                  d.actions.push(copy)
                  source(d).action = copy.id
                })
                show({ ...nav, aid: copy.id })
              }}
            >
              Edit only this button
            </Btn>
          )}
          <Btn className="border full" onClick={() => show({ ...nav, applyAll: true })}>
            Edit all {scope.count} places
          </Btn>
          <p className="hint">To change one event, open it from the event list.</p>
        </>
      )
    return (
      <>
        {header(scope.count > 1 ? 'Shared button' : 'Button settings', back)}
        {scope.count > 1 && <p className="callout">Changes apply to all {all}.</p>}
        <small>{used(a.id)}</small>
        {prop(action, 'label', 'Button label')}
        <Field
          label="Destination"
          value={a.url}
          placeholder="https://…"
          set={(v) =>
            change((d) => Object.assign(action(d), { url: v, checked: false }), a.id + 'url')
          }
          list="pages"
        />
        <datalist id="pages">
          {site.pages.map((p) => (
            <option key={p.id} value={p.path}>
              {p.name}
            </option>
          ))}
        </datalist>
        {prop(action, 'status', 'Status', 'text', [
          ['open', 'Open'],
          ['waitlist', 'Waitlist'],
          ['closed', 'Closed'],
        ])}
        {prop(action, 'until', 'Last day open', 'date')}
        {prop(action, 'fallback', 'Closed message')}
        {expired(a.until, day) && (
          <p className="warn">Closed since {a.until}, regardless of status.</p>
        )}
        {url && !url.startsWith('/') && (
          <>
            <a className="out" href={url} target="_blank" rel="noopener noreferrer">
              Test destination ↗
            </a>
            <Check value={a.checked} set={(v) => patch(action, 'checked', v)}>
              I checked the destination and tested the flow.
            </Check>
          </>
        )}
        <Btn className="primary full" onClick={() => show(back)}>
          Done
        </Btn>
        {!uses(site, a.id).length && (
          <Btn
            className="danger"
            onClick={() => {
              change((d) => (d.actions = d.actions.filter((x) => x.id !== a.id)))
              show({ id: 'content' })
            }}
          >
            Remove unused button
          </Btn>
        )}
      </>
    )
  }
  if (nav.id === 'style')
    return (
      <>
        <h4>Site identity</h4>
        {prop((d) => d, 'name', 'Site name')}
        <Picture
          label="Site logo"
          value={site.logo}
          set={(v) => change((d) => (d.logo = v))}
          alert={notify}
        />
        {actions((d) => d, 'navAction')}
        <h4>Theme</h4>
        {prop((d) => d, 'font', 'Headings', 'text', [
          ['serif', 'Fraunces'],
          ['sans', 'Geist'],
        ])}
        {['accent', 'paper'].map((k) => (
          <Field key={k} label={k === 'accent' ? 'Text & buttons' : 'Paper'}>
            <span className="swatch">
              <input
                type="color"
                value={site[k]}
                onChange={(e) => change((d) => (d[k] = e.target.value), k)}
              />
              {site[k].toUpperCase()}
            </span>
          </Field>
        ))}
        <div className="themes">
          {[
            ['#164e3c', '#faf7ec'],
            ['#212126', '#fafafa'],
            ['#1e41ad', '#f3f6ff'],
            ['#882a19', '#fff3e3'],
          ].map(([accent, paper]) => (
            <button
              key={accent}
              aria-label={'Apply palette ' + accent}
              style={{ backgroundColor: paper, color: accent }}
              onClick={() => change((d) => Object.assign(d, { accent, paper }))}
            >
              Aa
            </button>
          ))}
        </div>
        <p className="hint">
          The theme applies to all pages. Select a section to adjust its spacing, type size and
          layout.
        </p>
      </>
    )
  if (nav.id === 'page')
    return (
      <>
        {header('Page settings')}
        {prop(pg, 'name', 'Page name')}
        {page !== site.pages[0] && (
          <Field
            label="Page address"
            value={pendingPath ?? page.path}
            set={setPath}
            onBlur={commitPath}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                e.stopPropagation()
                setPath(null)
              }
            }}
          />
        )}
        {prop(pg, 'description', 'Search description', 'area')}
        <p className="hint">
          Each page appears in the site menu. Set up old addresses under Review.
        </p>
        {page !== site.pages[0] && (
          <Btn
            className="danger"
            i="trash"
            onClick={() =>
              confirm('Delete this page?', () => {
                change((d) => (d.pages = d.pages.filter((p) => p.id !== page.id)))
                go(site.pages[0].id)
              })
            }
          >
            Delete page
          </Btn>
        )}
      </>
    )
  return (
    <Btn i="back" onClick={() => show({ id: 'pages' })}>
      Back to pages
    </Btn>
  )
}
