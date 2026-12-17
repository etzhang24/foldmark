import React, { useState } from 'react'
import { Field, Btn, I, Check } from './ui.jsx'
import { find, firstText, formats } from './data.js'
import { newAction, uid } from './model.js'
import { safeLink } from './release.js'
import { photo } from './Public.jsx'

const names = {
  title: 'Heading',
  body: 'Paragraph',
  text: 'Text box',
  image: 'Image',
  button: 'Button',
  action: 'Button',
}
const short = (v) => (v || '').replace(/\s+/g, ' ').trim().slice(0, 40)

// Don't split IDs on underscores. Both halves may contain them on imported sites.
function fieldFor(collection, key) {
  if (!collection || !key?.startsWith('item_')) return
  for (const item of collection.items) {
    const prefix = 'item_' + item.id + '_'
    if (!key.startsWith(prefix)) continue
    const field = find(collection.fields, key.slice(prefix.length))
    if (field) return { item, field }
  }
}

function TextTools({ frame, style, font, color, align, button }) {
  return (
    <>
      <div className="epFormats" role="group" aria-label="Text formatting">
        <Btn label="Bold" aria-pressed={!!frame.bold} onClick={() => style({ bold: !frame.bold })}>
          <b>B</b>
        </Btn>
        <Btn
          label="Italic"
          aria-pressed={!!frame.italic}
          onClick={() => style({ italic: !frame.italic })}
        >
          <i>I</i>
        </Btn>
        <span className="epDivider" />
        {['left', 'center', 'right'].map((a, i) => (
          <Btn
            key={a}
            label={'Align ' + a}
            aria-pressed={(frame.align || align) === a}
            onClick={() => style({ align: a })}
          >
            <svg
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              width="17"
              height="17"
              viewBox="0 0 20 20"
            >
              <path d={'M2 4h16 M' + (2 + i * 3) + ' 8h10 M2 12h16 M' + (2 + i * 3) + ' 16h10'} />
            </svg>
          </Btn>
        ))}
      </div>
      <div className="epPair">
        <Field
          label="Font"
          options={[
            ['sans', 'Geist'],
            ['serif', 'Fraunces'],
          ]}
          value={frame.font || font}
          set={(font) => style({ font })}
        />
        <Field
          label={button ? 'Button color' : 'Text color'}
          type="color"
          value={frame.color || color}
          set={(color) => style({ color })}
        />
      </div>
      <Field
        label={'Text size · ' + Math.round((frame.size ?? 1) * 100) + '%'}
        type="range"
        min=".5"
        max="3"
        step=".05"
        value={frame.size ?? 1}
        set={(v) => style({ size: Number(v) })}
      />
    </>
  )
}

function ButtonDetails({ ctx, owner, box }) {
  const { site, nav, change, show } = ctx
  const [custom, setCustom] = useState(false)
  const source = owner(site)
  const action = find(site.actions, source.action)
  const address = action?.url || ''
  const shared =
    action &&
    (action.id === site.navAction ||
      site.collections.some((c) => c.items.some((i) => i.action === action.id)) ||
      site.pages.some((p) =>
        p.sections.some(
          (s) =>
            (s !== source && s.action === action.id) ||
            s.boxes?.some((b) => b !== source && b.action === action.id),
        ),
      ))
  // A local change to one button must not redirect other donation or registration links.
  function patch(name, value) {
    change(
      (d) => {
        const target = owner(d)
        let button = find(d.actions, target.action)
        if (!button || shared) {
          button = button ? { ...button, id: uid() } : newAction(target.text || 'Learn more')
          target.action = button.id
          d.actions.push(button)
        }
        button[name] = value
        if (name === 'url') button.checked = false
        if (box) target.text = button.label
      },
      'button-' + nav.sid + '-' + nav.eid + '-' + name,
    )
  }
  const pageLink = !custom && site.pages.some((p) => p.path === address)
  const url = safeLink(address, site)
  return (
    <>
      {shared && <small>This button is shared. Edits here affect only this copy.</small>}
      <Field
        label="Button label"
        value={action?.label ?? box?.text}
        set={(v) => patch('label', v)}
      />
      <Field
        label="Link to"
        value={pageLink ? address : ''}
        options={[['', 'Enter an address'], ...site.pages.map((p) => [p.path, p.name || p.path])]}
        set={(v) => {
          setCustom(!v)
          patch('url', v)
        }}
      />
      {!pageLink && (
        <>
          <Field
            label="Destination"
            value={address}
            set={(v) => patch('url', v)}
            placeholder="https://…"
          />
          {!url && action?.status !== 'closed' && (
            <small className="warn">Choose a page above or enter a link before publishing.</small>
          )}
          {url && !url.startsWith('/') && action?.status !== 'closed' && (
            <>
              <a className="out" href={url} target="_blank" rel="noopener noreferrer">
                Test destination ↗
              </a>
              {!shared && (
                <Check value={!!action.checked} set={(v) => patch('checked', v)}>
                  I tested this link.
                </Check>
              )}
            </>
          )}
        </>
      )}
      {action && (
        <button
          type="button"
          className="listrow epLink"
          onClick={() => show({ id: 'action', aid: action.id, back: nav })}
        >
          <I n="settings" />
          <span>{shared ? 'Edit shared button' : 'Button settings'}</span>
          <I n="right" />
        </button>
      )}
    </>
  )
}

export function ElementPanel({ ctx }) {
  const { site, page, nav, show, change, select, visual } = ctx
  const { sid, eid } = nav
  const section = (d) => find(find(d.pages, page.id).sections, sid)
  const s = section(site)
  const b = s?.boxes?.find((x) => x.id === eid)
  const c = find(site.collections, s?.collection)
  const card = fieldFor(c, eid)
  const type = card?.field.type || b?.type || (eid === 'action' ? 'button' : eid)
  if (!s || !Object.hasOwn(names, type) || !visual)
    return (
      <Btn onClick={() => select(sid)} i="back">
        Back to section
      </Btn>
    )
  const { frame = {}, style, reset, remove, duplicate, moveTo, imagePicker } = visual
  const owner = (d) =>
    card
      ? find(find(d.collections, c.id).items, card.item.id).values
      : b
        ? find(section(d).boxes, eid)
        : section(d)
  const key = card ? card.field.id : b ? (type === 'image' ? 'image' : 'text') : eid
  const altKey = card ? key + 'Alt' : 'alt'
  const write = (prop, v) =>
    change(
      (d) => {
        owner(d)[prop] = v
      },
      'piece-' + sid + '-' + eid + '-' + prop,
    )
  const target = owner(site)
  const heading = eid === 'title' || (card && firstText(c) === key)
  const textColor = s.tone === 'accent' ? site.paper : site.accent
  const layer = frame.layer ?? 1
  const moves = page.sections.filter((x) => x.id !== sid && !x.hidden && x.type !== 'faq')
  const label = (id, kind, value) => {
    const content = short(value)
    return [id, names[kind] + (content ? ' · ' + content : '')]
  }
  const options = [
    label('title', 'title', s.title),
    label('body', 'body', s.body),
    label('image', 'image', s.alt),
    label('action', 'button', find(site.actions, s.action)?.label),
    ...(s.boxes || []).map((x) =>
      label(
        x.id,
        x.type,
        x.type === 'image'
          ? x.alt
          : x.type === 'button'
            ? find(site.actions, x.action)?.label
            : x.text,
      ),
    ),
  ].filter(
    ([id]) =>
      id === eid || (!s.frames?.[id]?.hidden && (s[id] || s.boxes?.some((x) => x.id === id))),
  )
  return (
    <div className="elementPanel">
      <div className="row panehead">
        <Btn
          i="back"
          label={ctx.design ? 'Back to section' : 'Back to tasks'}
          onClick={() => (ctx.design ? select(sid) : show({ id: 'updates' }))}
        />
        <h2>{names[type]}</h2>
        {ctx.design && <Btn i="undo" label="Reset position and style" onClick={() => reset()} />}
        {ctx.design && !card && (
          <>
            <Btn i="copy" label="Duplicate element" onClick={() => duplicate()} />
            <Btn i="trash" label="Remove element" className="danger" onClick={() => remove()} />
          </>
        )}
      </div>
      {card ? (
        <>
          <small>Content changes appear everywhere this entry is shown.</small>
          <button
            type="button"
            className="listrow epLink"
            onClick={() => show({ id: 'item', sid, cid: c.id, iid: card.item.id, back: nav })}
          >
            <I n="file" />
            <span>Edit entry</span>
            <I n="right" />
          </button>
        </>
      ) : (
        ctx.design &&
        options.length > 1 && (
          <select
            className="epChooser"
            aria-label="Selected element"
            value={eid}
            onChange={(e) => show({ id: 'element', sid, eid: e.target.value })}
          >
            {options.map(([id, title], i) => (
              <option key={id} value={id}>
                {i + 1}. {title}
              </option>
            ))}
          </select>
        )
      )}
      {type === 'image' ? (
        <>
          <button type="button" className="epPhoto" onClick={() => imagePicker()}>
            {photo(target[key]) && <img src={photo(target[key])} alt="" />}
            <span>
              <I n="photo" />
              {target[key] ? 'Replace image' : 'Choose image'}
            </span>
          </button>
          <Field
            label="Image description"
            value={target[altKey]}
            placeholder="What’s in the image?"
            set={(v) => write(altKey, v)}
          />
          {ctx.design && (
            <>
              <Field
                label="Fit"
                value={
                  frame.fit ||
                  (['book', 'tools', 'plants', 'park'].includes(target[key]) ? 'contain' : 'cover')
                }
                options={[
                  ['contain', 'Show whole image'],
                  ['cover', 'Fill and crop'],
                ]}
                set={(fit) => style({ fit })}
              />
              <Field
                label={'Rounded corners · ' + (frame.radius ?? 6) + ' px'}
                type="range"
                value={frame.radius ?? 6}
                min="0"
                max="100"
                step="1"
                set={(v) => style({ radius: Number(v) })}
              />
            </>
          )}
        </>
      ) : (
        <>
          {type === 'button' ? (
            <ButtonDetails key={sid + eid} ctx={ctx} owner={owner} box={b} />
          ) : (
            <Field
              label={card?.field.label || (eid === 'title' ? 'Heading' : 'Text')}
              type="area"
              rows={3}
              value={target[key]}
              set={(v) => write(key, v)}
            />
          )}
          {ctx.design && (
            <TextTools
              frame={frame}
              style={style}
              font={heading ? site.font : 'sans'}
              align={s.layout === 'center' || s.type === 'banner' ? 'center' : 'left'}
              color={textColor}
              button={type === 'button'}
            />
          )}
        </>
      )}
      {!ctx.design ? (
        <Btn className="primary full" onClick={() => ctx.go(page.id, true)}>
          Done
        </Btn>
      ) : (
        <>
          <h4>Layers</h4>
          <div className="row epDepth">
            <Btn
              className="border"
              i="down"
              label="Send backward"
              disabled={layer <= 0}
              onClick={() => style({ layer: Math.max(0, layer - 1) })}
            >
              Backward
            </Btn>
            <Btn
              className="border"
              i="up"
              label="Bring forward"
              disabled={layer >= 100}
              onClick={() => style({ layer: Math.min(100, layer + 1) })}
            >
              Forward
            </Btn>
          </div>
          {!card && moves.length > 0 && (
            <Field
              label="Move to another section"
              value=""
              set={(id) => {
                if (id) moveTo(id)
              }}
              options={[
                ['', 'Choose a section…'],
                ...moves.map((x) => [
                  x.id,
                  page.sections.indexOf(x) + 1 + '. ' + (short(x.title) || formats[x.type]),
                ]),
              ]}
            />
          )}
        </>
      )}
    </div>
  )
}
