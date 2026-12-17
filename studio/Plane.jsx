import React from 'react'
import { I } from './ui.jsx'
import { startGesture, nudge, trackPlan } from './geometry.js'

const isPlaced = (f) => f?.x != null || f?.y != null
const Rows = React.createContext(null)
function Tracks({ grid, narrow }) {
  return grid.gaps.map((gap, i) => (
    <i
      key={i}
      aria-hidden="true"
      className={narrow ? 'trackM' : 'trackD'}
      style={{ gridRow: i + 1, paddingTop: gap + '%' }}
    />
  ))
}
export function Plane({ s, children, card = false, cls = '' }) {
  const nodes = React.Children.toArray(children)
  const frames = s.frames || {}
  const keys = nodes.flatMap((n) =>
    n.props?.eid
      ? [n.props.eid]
      : React.Children.toArray(n.props?.children)
          .map((x) => x.props?.eid)
          .filter(Boolean),
  )
  const wide = trackPlan(keys, frames)
  const narrow = trackPlan(keys, frames, 'm_')
  return (
    <div
      className={[
        'plane',
        card ? 'cardplane' : '',
        cls,
        keys.some((k) => isPlaced(frames[k])) ? 'placed' : '',
        keys.some((k) => isPlaced(frames['m_' + k])) ? 'mobilePlaced' : '',
      ].join(' ')}
    >
      <Rows.Provider value={{ wide, narrow }}>{children}</Rows.Provider>
      <Tracks grid={wide} />
      <Tracks grid={narrow} narrow />
    </div>
  )
}
const ink = (hex) => {
  const n = parseInt(hex.slice(1), 16)
  return (n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 147
    ? '#13202a'
    : '#ffffff'
}
export function Piece({ s, eid, kind, edit, children, caption }) {
  const f = s.frames?.[eid] || {},
    m = s.frames?.['m_' + eid] || {}
  const grid = React.useContext(Rows)
  if ((f.hidden && !(eid === 'title' && s.title)) || !children) return null
  const sel = edit?.selected === s.id && edit?.eid === eid
  const text = kind === 'text' || kind === 'title'
  const image = kind === 'image'
  const label =
    caption || { text: 'text', title: 'heading', button: 'button', image: 'image' }[kind]
  const st = {
    '--row': grid?.wide.rows.get(eid),
    '--rowM': grid?.narrow.rows.get(eid),
    '--x': (f.x ?? 0) + '%',
    '--y': (f.y ?? 0) + '%',
    '--w': Math.min(f.w ?? (image ? 44 : 52), 100 - (f.x || 0)) + '%',
    '--mx': (m.x ?? 0) + '%',
    '--my': (m.y ?? 0) + '%',
    '--mw': Math.min(m.w ?? 100, 100 - (m.x || 0)) + '%',
    '--z': f.layer ?? 1,
    '--fs': f.size ?? 1,
    '--fsM': m.size ?? f.size ?? 1,
    '--typeface': f.font
      ? f.font === 'serif'
        ? 'Leaf, Georgia, serif'
        : 'Fold, Arial, sans-serif'
      : undefined,
    '--weight': f.bold == null ? undefined : f.bold ? 750 : 400,
    '--slant': f.italic == null ? undefined : f.italic ? 'italic' : 'normal',
    '--piece-ink': f.color,
    '--contrast': f.color ? ink(f.color) : undefined,
    '--radius': f.radius != null ? f.radius + 'px' : undefined,
    '--fit': f.fit,
    '--ratio': f.ratio,
    '--ratioM': m.ratio ?? f.ratio,
    '--alignment': f.align,
    '--normal-width': f.w != null ? f.w + '%' : undefined,
  }
  const motion = edit
    ? {
        'data-key': eid,
        'data-kind': kind,
        onClick: (e) => {
          e.stopPropagation()
          e.preventDefault()
          edit.pick(s.id, eid)
        },
        onPointerDown: (e) => edit.design && startGesture(e, s.id, eid, edit, text),
        onDragStart: (e) => e.preventDefault(),
        onKeyDown: (e) => {
          if (edit.design && !e.target.isContentEditable) nudge(e, s.id, eid, edit)
        },
      }
    : {}
  return (
    <div
      data-frame={eid}
      className={[
        'piece',
        'piece-' + kind,
        edit?.design ? 'canMove' : edit ? 'canUpdate' : '',
        sel ? 'chosen' : '',
        isPlaced(f) ? 'fixedD' : '',
        isPlaced(m) ? 'fixedM' : '',
        f.ratio ? 'crop' : '',
        m.ratio ? 'cropM' : '',
      ].join(' ')}
      style={st}
      {...motion}
    >
      {children}
      {edit?.design && (
        <>
          <button
            type="button"
            className="moveKnob"
            data-grab="move"
            aria-label={'Move ' + label}
            title="Drag to move · Arrow keys to nudge"
            onClick={(e) => {
              e.stopPropagation()
              edit.pick(s.id, eid)
            }}
          >
            <I n="grip" size={15} />
          </button>
          {sel && (
            <>
              <button
                type="button"
                className="scaleKnob edge"
                data-grab="width"
                aria-label={'Resize ' + label + ' width'}
                title="Drag to change width"
              />
              <button
                type="button"
                className="scaleKnob diagonal"
                data-grab="scale"
                aria-label={'Resize ' + label}
                title={image ? 'Drag to resize and crop' : 'Drag to scale'}
              />
            </>
          )}
        </>
      )}
    </div>
  )
}
