import React, { useState } from 'react'
import { Modal, Btn, I } from './ui.jsx'
import { photo } from './Public.jsx'
import { find, readPicture, inactive } from './data.js'
import { block, newAction, uid } from './model.js'

const gallery = [
  ['park', 'Neighbors in the community garden'],
  ['book', 'An open book surrounded by flowers'],
  ['tools', 'A watering can and garden tools'],
  ['plants', 'Tomato seedlings in pots'],
]
export function Gallery({ pick, close }) {
  const [err, error] = useState(''),
    [busy, setBusy] = useState(false)
  async function read(file) {
    if (!file || busy) return
    setBusy(true)
    try {
      pick(await readPicture(file), '')
    } catch (e) {
      error(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Choose an image" close={close}>
      <label
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          read(e.dataTransfer.files[0])
        }}
      >
        <I n="upload" size={26} />
        <b>{busy ? 'Preparing image…' : 'Upload or drop a photo'}</b>
        <span>PNG, JPG or WebP · Up to 16 MB</span>
        <input
          type="file"
          aria-label="Choose image file"
          disabled={busy}
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            read(e.target.files[0])
            e.target.value = ''
          }}
        />
      </label>
      {err && (
        <p role="alert" className="warn">
          {err}
        </p>
      )}
      <h4>Or try a sample</h4>
      <div className="gallery">
        {gallery.map(([id, alt]) => (
          <button key={id} aria-label={alt} disabled={busy} onClick={() => pick(id, alt)}>
            <img src={photo(id)} alt={alt} />
          </button>
        ))}
      </div>
    </Modal>
  )
}

export function selection(site, s, key) {
  if (!key || !s) return
  if (key.startsWith('item_')) {
    const c = find(site.collections, s.collection)
    for (const item of c?.items || []) {
      const f = c.fields.find((f) => 'item_' + item.id + '_' + f.id === key)
      if (f)
        return {
          type: f.type,
          value: item.values[f.id],
          owner: item.values,
          prop: f.id,
          card: true,
        }
    }
    return
  }
  const box = s.boxes?.find((b) => b.id === key)
  const type = box?.type || { title: 'text', body: 'text', image: 'image', action: 'button' }[key]
  if (!type) return
  const owner = box || s,
    prop = box ? (type === 'button' ? 'action' : type === 'image' ? 'image' : 'text') : key
  return {
    owner,
    prop,
    type,
    box,
    value: type === 'button' ? find(site.actions, owner.action)?.label : owner[prop],
  }
}

export function makeTools(ctx, pad, panel, toggle, dialog, mobile) {
  const { site, page, nav, change, notify, day } = ctx
  const { sid, eid } = nav
  const sec = (d, id = sid) => find(find(d.pages, page.id).sections, id)
  const current = sec(site)
  const item = selection(site, current, eid)
  const key = (mobile ? 'm_' : '') + eid
  const frame = { ...current?.frames?.[eid], ...current?.frames?.[key] }
  function pick(sid, eid) {
    panel({ id: 'element', sid, eid })
    toggle(false)
  }
  function reveal(sid, eid, writing = false) {
    pick(sid, eid)
    requestAnimationFrame(() => {
      const node = pad.current?.querySelector(
        '[data-section="' + sid + '"] [data-key="' + eid + '"]',
      )
      if (!node) return
      node.scrollIntoView({ block: 'nearest' })
      const text = node.querySelector('[contenteditable]')
      if (text && writing) {
        text.focus({ preventScroll: true })
        const r = document.createRange()
        r.selectNodeContents(text)
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(r)
      }
    })
  }
  function commit(sid, id, frames, narrow, group) {
    change((d) => {
      const s = sec(d, sid)
      s.frames ??= {}
      for (const [name, rect] of Object.entries(frames)) {
        const k = (narrow ? 'm_' : '') + name
        s.frames[k] = { ...s.frames[k], ...rect }
      }
    }, group)
    pick(sid, id)
  }
  function style(patch) {
    if (!item) return
    const prop = Object.keys(patch)[0]
    change(
      (d) => {
        const s = sec(d)
        s.frames ??= {}
        const k = ['size', 'x', 'y', 'w', 'ratio'].includes(prop) ? key : eid
        s.frames[k] = { ...s.frames[k], ...patch }
      },
      ['color', 'size', 'radius'].includes(prop) ? sid + key + prop : '',
    )
  }
  function boxText(sid, id, v) {
    change(
      (d) => {
        find(sec(d, sid).boxes, id).text = v
      },
      sid + id + 'box',
    )
  }
  function dropItem(s) {
    if (item.box) s.boxes = s.boxes.filter((b) => b.id !== eid)
    else {
      s[eid] = ''
      if (eid === 'image') s.alt = ''
    }
    if (s.frames) {
      delete s.frames[eid]
      delete s.frames['m_' + eid]
    }
    if (eid === 'title') {
      s.frames ??= {}
      s.frames.title = { hidden: true }
    }
  }
  function remove() {
    if (!item || item.card) return
    change((d) => dropItem(sec(d)))
    panel({ id: 'section', sid })
    notify('Removed. Use Undo to bring it back.')
  }
  function reset() {
    if (!item) return
    change((d) => {
      const s = sec(d)
      if (!s.frames) return
      delete s.frames[key]
      if (mobile && s.frames[eid]) {
        const { x, y, w, h, ratio } = s.frames[eid]
        s.frames[eid] = { x, y, w, h, ratio }
      }
    })
  }
  function reflow() {
    change((d) => {
      const s = sec(d)
      for (const [k, f] of Object.entries(s.frames || {})) {
        if (mobile !== k.startsWith('m_')) continue
        for (const name of ['x', 'y', 'w', 'h', 'ratio']) delete f[name]
      }
    })
  }
  function add(type, source, alt = '', target, move = false) {
    const id = uid()
    let to = target || sid
    const usable = (s) => s && s.type !== 'faq' && !inactive(s, day)
    if (!usable(sec(site, to))) {
      const top = pad.current.getBoundingClientRect().top
      const seen = [...pad.current.querySelectorAll('[data-section]')].find(
        (el) =>
          el.getBoundingClientRect().bottom > top + 45 && usable(sec(site, el.dataset.section)),
      )
      to = seen?.dataset.section || page.sections.find(usable)?.id
    }
    const box = { type, id, action: '', text: '', image: '', alt: '' }
    change((d) => {
      let dest = sec(d, to)
      if (!dest) {
        dest = block('text')
        dest.frames = { title: { hidden: true } }
        find(d.pages, page.id).sections.push(dest)
        to = dest.id
      }
      if (source === 'copy') {
        if (type === 'button') {
          box.action = item.owner.action
          box.text = item.value || ''
        } else if (type === 'image') {
          box.image = item.value
          box.alt = item.owner.alt || ''
        } else box.text = item.value || ''
        const { x, y, w, h, ...look } = current.frames?.[eid] || {}
        if (eid === 'title') {
          look.font ??= site.font
          look.size ??= 2
          look.bold ??= true
        }
        dest.frames ??= {}
        dest.frames[id] = look
        if (move) dropItem(sec(d))
      } else if (type === 'image') {
        box.image = source
        box.alt = alt
      } else if (type === 'button') {
        // Guessing a destination makes an unfinished signup look ready to publish.
        const a = newAction('Learn more')
        d.actions.push(a)
        box.action = a.id
        box.text = a.label
      } else box.text = 'Type your text here'
      dest.boxes ??= []
      dest.boxes.push(box)
    })
    reveal(to, id, type === 'text' && source !== 'copy')
    if (type === 'button' && source !== 'copy') {
      if (window.innerWidth <= 760) toggle(true)
      notify('Choose a page or enter a destination for this button.')
    }
  }
  function imagePick(src, alt, replace) {
    dialog('')
    if (!replace || !item) return add('image', src, alt)
    change((d) => {
      const hit = selection(d, sec(d), eid)
      hit.owner[hit.prop] = src
      hit.owner[hit.card ? hit.prop + 'Alt' : 'alt'] = alt
    })
  }
  return {
    pick,
    commit,
    style,
    frame,
    item,
    boxText,
    mobile,
    remove,
    reset,
    reflow,
    duplicate: () => item && !item.card && add(item.type, 'copy', '', sid),
    moveTo: (to) => item && !item.card && add(item.type, 'copy', '', to, true),
    imagePicker: () => dialog('replaceImage'),
    imagePick,
    add: (type) => (type === 'image' ? dialog('image') : add(type)),
  }
}

export function Tools({ ctx, open, openBuilder }) {
  const { visual: v, nav } = ctx
  const { item, frame: f } = v
  const active = nav.id === 'element' && item
  return (
    <div className="quickbar" role="toolbar" aria-label="Canvas tools">
      <div className="toolset">
        {['text', 'image', 'button'].map((kind, i) => (
          <Btn
            key={kind}
            i={['text', 'photo', 'link'][i]}
            onClick={() => v.add(kind)}
            label={['Add text box', 'Add image', 'Add button'][i]}
          >
            <span>{['Text', 'Image', 'Button'][i]}</span>
          </Btn>
        ))}
        <Btn i="plus" onClick={() => ctx.show({ id: 'insert' })} label="Insert section">
          <span>Section</span>
        </Btn>
      </div>
      {active ? (
        <div className="toolset selectionTools">
          <Btn i="settings" onClick={open} label="Element settings">
            <span>Style</span>
          </Btn>
          {item.type === 'image' ? (
            <Btn onClick={v.imagePicker} i="photo" label="Change photo">
              Replace
            </Btn>
          ) : (
            <>
              <Btn
                label="Toggle bold"
                aria-pressed={!!f.bold}
                onClick={() => v.style({ bold: !f.bold })}
              >
                <b>B</b>
              </Btn>
              <Btn
                label="Toggle italic"
                aria-pressed={!!f.italic}
                onClick={() => v.style({ italic: !f.italic })}
              >
                <i>I</i>
              </Btn>
              <input
                type="color"
                title="Choose color"
                aria-label="Choose color"
                value={f.color || ctx.site.accent}
                onChange={(e) => v.style({ color: e.target.value })}
              />
            </>
          )}
          {!item.card && (
            <>
              <Btn i="copy" label="Make a copy" onClick={v.duplicate} />
              <Btn i="trash" label="Delete selected" onClick={v.remove} />
            </>
          )}
          <Btn i="close" label="Deselect" onClick={() => ctx.go(ctx.page.id, true)} />
        </div>
      ) : (
        <span className="quickhint">Click to edit · Drag to move</span>
      )}
      <Btn i="builder" className="builderQuick" label="Builder" onClick={openBuilder}>
        Builder
      </Btn>
    </div>
  )
}
