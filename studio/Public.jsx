import React, { useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { find, inactive, expired, firstText, archived, localDay } from './data.js'
import { safeLink, safeImage } from './release.js'
import { orderedItems } from './events.js'
import park from './park.svg'
import book from './book.svg'
import plants from './plants.svg'
import tools from './tools.svg'
import style from './site.css'
import { Plane, Piece } from './Plane.jsx'
import layout from './layout.css'
import serif from '@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2'
import regular from '@fontsource/geist-sans/files/geist-sans-latin-400-normal.woff2'
import bold from '@fontsource/geist-sans/files/geist-sans-latin-600-normal.woff2'

const pictures = { park, book, plants, tools }
export function photo(src) {
  const s = safeImage(src)
  return Object.hasOwn(pictures, s) ? pictures[s] : s
}
export const publicStyle =
  `@font-face{font-family:Fold;src:url(${regular})} @font-face{font-family:Fold;src:url(${bold});font-weight:550 900} @font-face{font-family:Leaf;src:url(${serif});font-weight:100 900}` +
  style +
  layout

function filterList(input) {
  const container = input.closest('section')
  const words = (value) =>
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
  const query = words(input.value).split(/\s+/)
  let count = 0
  for (const item of container.querySelectorAll('article')) {
    const text = words(item.textContent)
    item.classList.toggle('filtered', !query.every((word) => text.includes(word)))
    if (!item.hidden && !item.classList.contains('filtered')) count++
  }
  container.querySelector('.nomatches').hidden = !!count || !input.value
}
function InlineText({ tag: Tag, value, set, placeholder, optional }) {
  const node = useRef(null)
  const original = useRef(value)
  const [editing, focus] = useState(false)
  // The browser owns the text node during typing, including its caret and IME composition.
  useLayoutEffect(() => {
    const el = node.current
    if (el && el !== document.activeElement && el.textContent !== value) el.textContent = value
  })
  if (optional && !editing && !value) return null
  function save(el, finish = false) {
    const text = el.innerText.replace(/\r/g, '')
    const next = finish ? text.trim() : text
    if (next !== value) set(next)
    if (finish) el.textContent = next
  }
  return (
    <Tag
      ref={node}
      contentEditable="plaintext-only"
      spellCheck
      data-tip={placeholder}
      role="textbox"
      aria-label={placeholder}
      onFocus={() => {
        original.current = value
        focus(true)
      }}
      onInput={(e) => save(e.currentTarget)}
      onKeyDown={(e) => {
        if (e.isComposing || e.nativeEvent?.isComposing) return
        if (e.key === 'Escape') {
          e.stopPropagation()
          e.currentTarget.textContent = original.current
          e.currentTarget.blur()
        } else if (e.key === 'Enter' && (Tag !== 'p' || e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
      onBlur={(e) => {
        save(e.currentTarget, true)
        focus(false)
      }}
    />
  )
}

export function Site({ site, page, day, edit, go, route, release = false, proposal = false, linksOff = false, practiceTitle }) {
  function words(tag, value, set, placeholder = 'Type here', key = '', optional = false) {
    if (!edit) return value ? React.createElement(tag, { key }, value) : null
    return (
      <InlineText
        key={key || placeholder}
        tag={tag}
        value={value}
        set={set}
        placeholder={placeholder}
        optional={optional}
      />
    )
  }
  function open(e, url) {
    if (linksOff || edit || proposal) {
      e.preventDefault()
      return
    }
    if (go && url.startsWith('/')) {
      e.preventDefault()
      const dest = site.pages.find(
        (p) => p.path.replace(/\/$/, '') === url.split(/[?#]/)[0].replace(/\/$/, ''),
      )
      if (dest) {
        go(dest.id)
        const hash = url.split('#')[1]
        if (hash?.startsWith('foldmark-')) requestAnimationFrame(() =>
          document.getElementById(hash)?.scrollIntoView({block:'start'}))
      }
    }
  }
  function anchor(url, label, cls = '') {
    const link = safeLink(url, site)
    return link ? (
      <a
        className={cls}
        href={linksOff ? undefined : route && link.startsWith('/') ? route(link) : link}
        onClick={(e) => open(e, link)}
        target={link.startsWith('http') ? '_blank' : undefined}
        rel="noopener noreferrer"
      >
        {label}
      </a>
    ) : (
      <span className={edit || proposal ? cls : undefined}>{label}</span>
    )
  }
  function action(id, cls = 'sitebtn', framed = false, editRecord = null) {
    const a = find(site.actions, id)
    if (!a) return null
    const closed = a.status === 'closed' || expired(a.until, day)
    return (
      <span
        className="actionslot"
        onClick={
          edit && !framed
            ? (e) => {
                e.preventDefault()
                e.stopPropagation()
                if (editRecord) editRecord()
                else edit.action(id)
              }
            : undefined
        }
        data-until={a.until || undefined}
      >
        {a.status !== 'closed' && (!closed || release) && (
          <span data-open="" hidden={closed}>
            {anchor(
              a.url,
              <>
                {a.status === 'waitlist' ? 'Join waitlist' : a.label}{' '}
                <span aria-hidden="true">↗</span>
              </>,
              cls,
            )}
          </span>
        )}
        <span data-closed="" className="closed" hidden={!closed}>
          {a.fallback || 'Closed'}
        </span>
      </span>
    )
  }
  const name = words('span', site.name, (v) => edit.name(v), 'Site name')
  const logo =
    site.logo === 'sprout' ? (
      <svg width="32" height="32" viewBox="0 0 38 38" fill="currentColor" aria-hidden="true">
        <path d="M18 34C9 34 3 29 2 17c10 0 16 7 16 17ZM20 34c9 0 15-5 16-17-10 0-16 7-16 17ZM19 23C12 15 14 8 19 2c5 6 7 13 0 21Z" />
      </svg>
    ) : photo(site.logo) ? (
      <img className="customLogo" alt="" src={photo(site.logo)} />
    ) : null
  function records(s, c) {
    if (!c) return edit ? <small>Choose a collection to show here.</small> : null
    const gallery = c.fields.length === 1 && c.fields[0].type === 'image'
    return (
      <>
        {c.search && (
          <div className="lookup">
            <input
              type="search"
              aria-label={'Search ' + c.name}
              placeholder={'Search ' + c.name}
              onInput={(e) => filterList(e.currentTarget)}
              onClick={(e) => e.stopPropagation()}
            />
            <p role="status" className="nomatches" hidden>
              No matching entries.
            </p>
          </div>
        )}
        <div className={'entries ' + s.layout + (gallery ? ' gallery' : '')}>
          {orderedItems(c, day).map((item) => {
            const when = c.archive ? item.values[c.fields.find((f) => f.type === 'date')?.id] : ''
            const hide = archived(c, item, day)
            if (hide && !release) return null
            return (
              <article
                key={item.id}
                hidden={hide}
                data-end={when || undefined}
                onClick={
                  edit
                    ? (e) => {
                        e.stopPropagation()
                        if (!e.target.closest('[contenteditable]') || window.innerWidth > 760)
                          edit.item(s.id, c.id, item.id)
                      }
                    : undefined
                }
              >
                <Plane s={s} card>
                  {c.fields
                    .filter((f) => f.type === 'image')
                    .map((f) => {
                      const src = photo(item.values[f.id])
                      return !src && (edit || proposal) ? (
                        <div className="fieldPlaceholder" key={f.id}>
                          + {f.label}
                        </div>
                      ) : src ? (
                        <Piece
                          s={s}
                          edit={edit}
                          key={f.id}
                          kind="image"
                          caption={f.label}
                          eid={'item_' + item.id + '_' + f.id}
                        >
                          <img
                            draggable={false}
                            className={
                              'cardpic ' +
                              (Object.hasOwn(pictures, item.values[f.id]) ? 'drawing' : '')
                            }
                            src={src}
                            alt={item.values[f.id + 'Alt'] || item.values[firstText(c)] || ''}
                          />
                        </Piece>
                      ) : null
                    })}
                  <div className="infopart">
                    {c.fields
                      .filter((f) => f.type !== 'image')
                      .map((f) => {
                        const v = item.values[f.id] || ''
                        if (f.type === 'date')
                          return v ? (
                            <time key={f.id} dateTime={v}>
                              {/^\d{4}-\d\d-\d\d$/.test(v)
                                ? new Date(v + 'T12:00:00').toLocaleDateString('en-US', {
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric',
                                  })
                                : v}
                            </time>
                          ) : null
                        if (f.type === 'link')
                          return v ? <div key={f.id}>{anchor(v, f.label + ' ↗')}</div> : null
                        return (
                          (v || edit) && (
                            <Piece
                              s={s}
                              edit={edit}
                              key={f.id}
                              kind="text"
                              caption={f.label}
                              eid={'item_' + item.id + '_' + f.id}
                            >
                              {words(
                                f.id === firstText(c) ? 'h3' : 'p',
                                v,
                                (x) => edit.value(c.id, item.id, f.id, x),
                                f.label,
                                f.id,
                              )}
                            </Piece>
                          )
                        )
                      })}
                  </div>
                </Plane>
                {action(item.action, 'smallbtn', false, () => edit.item(s.id, c.id, item.id, true))}
              </article>
            )
          })}
        </div>
      </>
    )
  }
  return (
    <div
      className="publicSite"
      style={{
        '--accent': site.accent,
        '--paper': site.paper,
        '--head': site.font === 'serif' ? 'Leaf,Georgia,serif' : 'Fold,Arial,sans-serif',
      }}
    >
      {!edit && <a href="#foldmark-content" className="skipContent">Skip to content</a>}
      <header
        className="sitehead"
        onClick={
          edit
            ? (e) => {
                if (!e.target.closest('[contenteditable]')) edit.theme()
              }
            : undefined
        }
      >
        <div className="sitename">
          {edit ? (
            <>
              {logo}
              {name}
            </>
          ) : (
            anchor(
              '/',
              <>
                {logo}
                {name}
              </>,
            )
          )}
        </div>
        <nav>
          {site.pages
            .slice(1)
            .filter((p) => find(site.actions, site.navAction)?.url !== p.path)
            .map((p) => (
              <a
                href={linksOff ? undefined : route ? route(p.path) : safeLink(p.path, site) || undefined}
                key={p.id}
                onClick={(e) => {
                  e.stopPropagation()
                  if (edit) {
                    e.preventDefault()
                    go(p.id)
                  } else open(e, p.path)
                }}
              >
                {p.name}
              </a>
            ))}
          {action(site.navAction)}
        </nav>
      </header>
      <main id="foldmark-content" tabIndex={-1}>
        {page.sections.map((s, i) => {
          const off = inactive(s, day)
          if (s.hidden || (!release && off)) return null
          const pic = photo(s.image)
          const Tag = s.type === 'faq' ? 'details' : 'div'
          const title = practiceTitle?.id === s.id
            ? <InlineText tag={s.type === 'hero' || i === 0 ? 'h1' : 'h2'} value={s.title} set={practiceTitle.set} placeholder="Homepage headline"/>
            : words(
            s.type === 'faq' ? 'summary' : s.type === 'hero' || i === 0 ? 'h1' : 'h2',
            s.title,
            (v) => edit.patch(s.id, { title: v }),
            'Section heading',
            'title',
            s.type === 'photo',
          )
          const body = words(
            'p',
            s.body,
            (v) => edit.patch(s.id, { body: v }),
            'Section text',
            'body',
            true,
          )
          const selected = edit?.selected === s.id
          return (
            <section
              key={s.id}
              id={'foldmark-' + s.id}
              data-section={s.id}
              data-start={s.start || undefined}
              data-end={s.end || undefined}
              hidden={off}
              className={[
                'band',
                s.type==='hero' && (s.title.length>42 || /\S{11}/.test(s.title)) ? 'longIntro' : '',
                s.boxes?.length && s.boxes.every(b=>b.type==='button') && !pic ? 'linkGroup' : '',
                s.type,
                s.tone,
                s.layout,
                s.space || 'normal',
                selected ? 'picked' : '',
                pic && s.type === 'faq' ? 'haspic' : '',
              ].join(' ')}
              style={{ '--scale': s.size }}
              onClick={
                edit
                  ? (e) => {
                      if (!e.target.closest('[contenteditable]') || window.innerWidth > 760)
                        edit.select(s.id)
                    }
                  : undefined
              }
              onDragOver={
                edit
                  ? (e) => {
                      if (edit.drag.current !== null) {
                        e.preventDefault()
                        e.currentTarget.classList.add('place')
                      }
                    }
                  : undefined
              }
              onDragLeave={edit ? (e) => e.currentTarget.classList.remove('place') : undefined}
              onDrop={
                edit
                  ? (e) => {
                      e.preventDefault()
                      e.currentTarget.classList.remove('place')
                      edit.drop(i)
                    }
                  : undefined
              }
            >
              {edit?.design && (
                <button
                  className="corner"
                  draggable
                  onDragStart={(e) => {
                    edit.drag.current = i
                    e.dataTransfer.setData('text/plain', s.id)
                  }}
                  onDragEnd={() => {
                    edit.drag.current = null
                    document
                      .querySelectorAll('.place')
                      .forEach((el) => el.classList.remove('place'))
                  }}
                  title="Drag to move or click to edit"
                  aria-label={'Edit ' + s.title}
                  onClick={(e) => {
                    e.stopPropagation()
                    edit.select(s.id)
                  }}
                >
                  Edit section
                </button>
              )}
              {s.type === 'faq' ? (
                <>
                  <Tag className="copy">
                    {title}
                    {body}
                    {action(s.action)}
                  </Tag>
                  {pic && <img className="bigpic" src={pic} alt={s.alt} />}
                </>
              ) : (
                <Plane s={s} cls={pic ? 'withPic' : ''}>
                  <div className="copy">
                    {(s.title || practiceTitle?.id === s.id || (edit && s.type !== 'photo' && !s.frames?.title?.hidden)) && (
                      <Piece kind="title" s={s} edit={edit} eid="title">
                        {title}
                      </Piece>
                    )}
                    {(s.body || (edit && edit.eid === 'body' && edit.selected === s.id)) && (
                      <Piece kind="text" s={s} edit={edit} eid="body">
                        {body}
                      </Piece>
                    )}
                    {s.action && (
                      <Piece kind="button" s={s} edit={edit} eid="action">
                        {action(s.action, 'sitebtn', true)}
                      </Piece>
                    )}
                  </div>
                  {pic && (
                    <Piece kind="image" s={s} edit={edit} eid="image">
                      <img
                        className={'bigpic ' + (s.image === 'park' ? 'drawing' : '')}
                        src={pic}
                        alt={s.alt}
                        draggable={false}
                      />
                    </Piece>
                  )}
                  {s.boxes?.map((b) => (
                    <Piece kind={b.type} s={s} edit={edit} eid={b.id} key={b.id}>
                      {b.type === 'image' ? (
                        photo(b.image) ? (
                          <img
                            draggable={false}
                            className="bigpic"
                            src={photo(b.image)}
                            alt={b.alt}
                          />
                        ) : edit ? (
                          <div className="fieldPlaceholder">Choose an image</div>
                        ) : null
                      ) : b.type === 'button' ? (
                        action(b.action, 'sitebtn', true)
                      ) : (
                        words('p', b.text, (v) => edit.boxText(s.id, b.id, v), 'Text box', b.id)
                      )}
                    </Piece>
                  ))}
                </Plane>
              )}
              {s.type === 'collection' && records(s, find(site.collections, s.collection))}
            </section>
          )
        })}
      </main>
      <footer>
        {anchor('/', site.name)}
        <span>© {day.slice(0, 4)}</span>
      </footer>
    </div>
  )
}
function refreshDates() {
  const d = new Date()
  const day = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
  for (const elem of document.querySelectorAll('[data-start],[data-end]')) {
    const { start, end } = elem.dataset
    elem.hidden = !!((start && start > day) || (end && end < day))
  }
  for (const elem of document.querySelectorAll('[data-until]')) {
    const open = elem.querySelector('[data-open]')
    if (open) {
      open.hidden = elem.dataset.until < day
      elem.querySelector('[data-closed]').hidden = !open.hidden
    }
  }
}
export function htmlForPage(site, page) {
  const wrapper = document.createElement('div'),
    root = createRoot(wrapper)
  flushSync(() => root.render(<Site site={site} page={page} day={localDay()} release />))
  const main = wrapper.querySelector('.publicSite').outerHTML
  root.unmount()
  return documentPage(site, page, main)
}
export function documentPage(site, page, main) {
  const esc = (str) =>
    str
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    esc(page.name + ' | ' + site.name) +
    '</title><meta name="description" content="' +
    esc(page.description) +
    '"><style>body{margin:0}' +
    publicStyle +
    '</style></head><body>' +
    main +
    '<script>const checkDates=' +
    refreshDates.toString() +
    ';const search=' +
    filterList.toString() +
    ';const fields=document.querySelectorAll(".lookup input");fields.forEach(f=>f.addEventListener("input",()=>search(f)));function refresh(){checkDates();fields.forEach(search)}refresh();setInterval(refresh,60000)</script></body></html>'
  )
}
