import { firstText, find, archived } from './data.js'
import { uid, block, newAction } from './model.js'

// Events use ordinary collection fields. Older drafts may still have just
// "9 am · Main gate" in Details. Split that pattern without losing other prose.
export function eventFields(c) {
  const name = firstText(c)
  const field = (pattern) =>
    c.fields.find((f) => f.type === 'text' && f.id !== name && pattern.test(f.label.trim()))?.id
  return {
    name,
    date: c.fields.find((f) => f.type === 'date')?.id,
    time: field(/^(?:event |start )?time(?:s)?$/i),
    place: field(/^(?:location|venue|place|where|meeting point|address)$/i),
    details: field(/^(?:details|description|summary|notes|about)$/i),
  }
}

export function isEvent(c) {
  if (!c || c.name === 'Workshop recordings') return false
  const f = eventFields(c)
  return Boolean(
    f.name &&
    f.date &&
    (c.archive ||
      /\b(?:events?|workshops?|shifts?|sessions?|classes|calendar|meetings?|activities|schedule)\b/i.test(
        c.name + ' ' + find(c.fields, f.name).label,
      )),
  )
}

export function newEventList(name = 'Events') {
  return {
    id: uid(),
    name,
    archive: true,
    byDate: true,
    items: [],
    fields: ['Event', 'Date', 'Time', 'Location', 'Details'].map((label) => ({
      id: uid(),
      label,
      type: label === 'Date' ? 'date' : 'text',
    })),
  }
}

function legacyTime(details) {
  return details.match(
    /^\s*((?:\d{1,2}:\d{2}|\d{1,2}\s*[ap]\.?m\.?)(?:\s*[ap]\.?m\.?)?)\s*(?:[·•|]\s*(.+))?$/i,
  )
}

export function getEvent(c, item) {
  const values = {}
  const fields = eventFields(c)
  for (const [key, id] of Object.entries(fields)) values[key] = (id && item.values[id]) || ''
  const old =
    fields.details === 'where' && !values.time && !values.place && legacyTime(values.details)
  if (old) {
    values.time = old[1]
    values.place = old[2] || ''
    values.details = ''
  }
  return values
}

const labels = { name: 'Event', date: 'Date', time: 'Time', place: 'Location', details: 'Details' }
export function setEvent(c, item, patch) {
  const ids = eventFields(c)
  const old = getEvent(c, item)
  const migrate =
    ids.details &&
    (item.values[ids.details] || '') !== old.details &&
    ['time', 'place', 'details'].some((k) => patch[k] !== undefined)
  for (const [key, label] of Object.entries(labels)) {
    const value = patch[key] ?? (migrate ? old[key] : undefined)
    if (typeof value !== 'string') continue
    if (!ids[key] && !value) continue
    if (!ids[key]) {
      ids[key] = uid()
      const f = { id: ids[key], label, type: key === 'date' ? 'date' : 'text' }
      // Keep the core fields in the same sequence as the editor when extending old lists.
      const next = Object.keys(labels)
        .slice(Object.keys(labels).indexOf(key) + 1)
        .map((k) => ids[k])
        .find(Boolean)
      c.fields.splice(next ? c.fields.findIndex((x) => x.id === next) : c.fields.length, 0, f)
    }
    item.values[ids[key]] = value
  }
  return item
}

function startMinutes(text) {
  const match = text.match(/^\s*(\d{1,2})(?::(\d\d))?\s*([ap])?/)
  if (!match) return 1440
  const [, h, m = 0, suffix] = match
  const hr = suffix ? (+h % 12) + (suffix === 'p' ? 12 : 0) : +h
  return hr > 23 || +m > 59 ? 1440 : hr * 60 + +m
}

export const chronological = (c) => c.byDate ?? isEvent(c)
export function orderedItems(c, day) {
  if (!chronological(c)) return c.items
  return c.items
    .map((item) => {
      const { date, time } = getEvent(c, item)
      return {
        item,
        date: date || '~',
        minutes: startMinutes(time.toLowerCase()),
        past: archived(c, item, day),
      }
    })
    .sort(
      (a, b) =>
        Number(a.past) - Number(b.past) ||
        (a.date === b.date ? a.minutes - b.minutes : a.date < b.date ? -1 : 1),
    )
    .map((x) => x.item)
}

// Count placements rather than only pages. An event shown on two pages is
// one record but two placements, so it should update in both places at once.
export function actionScope(site, id) {
  const pages = []
  let count = 0
  if (!id) return { count, pages }
  const matches = new Map(
    site.collections.map((c) => [c.id, c.items.filter((item) => item.action === id).length]),
  )
  for (const p of site.pages) {
    let n = Number(site.navAction === id)
    for (const s of p.sections) {
      n += Number(s.action === id) + (s.boxes || []).filter((b) => b.action === id).length
      if (s.collection) n += matches.get(s.collection) || 0
    }
    if (n) pages.push(p.name)
    count += n
  }
  return { count, pages }
}

// Include references in unplaced collections. They may return to the site later.
export function sharedOutside(site, item) {
  const id = item.action
  return (
    !!id &&
    (site.navAction === id ||
      site.collections.some((c) => c.items.some((x) => x !== item && x.action === id)) ||
      site.pages.some((p) =>
        p.sections.some((s) => s.action === id || s.boxes?.some((b) => b.action === id)),
      ))
  )
}

export function updateRegistration(site, item, patch) {
  let a = find(site.actions, item.action)
  if (!a || sharedOutside(site, item)) {
    a = a ? { ...a, id: uid() } : newAction('Sign up')
    site.actions.push(a)
    item.action = a.id
  }
  if (
    (patch.url !== undefined && patch.url !== a.url) ||
    (patch.status && patch.status !== a.status)
  )
    a.checked = false
  for (const k of ['label', 'url', 'status', 'until', 'fallback', 'checked']) {
    if (patch[k] !== undefined) a[k] = patch[k]
  }
  return a
}

export function repeatDates(date, frequency, count) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(count) || count < 1 || count > 52)
    throw Error('Choose a date and 1 to 52 additional dates.')
  const first = new Date(date + 'T12:00:00Z')
  if (!Number.isFinite(+first) || first.toISOString().slice(0, 10) !== date)
    throw Error('Choose a valid start date.')
  if (!['weekly', 'fortnightly', 'monthly'].includes(frequency))
    throw Error('Choose how often to repeat this event.')
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(first)
    if (frequency === 'monthly') {
      d.setUTCMonth(first.getUTCMonth() + i + 2, 0)
      d.setUTCDate(Math.min(first.getUTCDate(), d.getUTCDate()))
    } else d.setUTCDate(d.getUTCDate() + (i + 1) * (frequency === 'weekly' ? 7 : 14))
    if (d.getUTCFullYear() > 9999) throw Error('Choose an earlier date.')
    return d.toISOString().slice(0, 10)
  })
}

export function repeatEvent(site, c, item, dates) {
  const { date } = eventFields(c)
  const original = item.values[date]
  const a = find(site.actions, item.action)
  for (const d of dates) {
    const copy = { ...item, id: uid(), values: { ...item.values, [date]: d } }
    if (a) {
      const action = { ...a, id: uid(), checked: false }
      if (a.until && original) {
        const adjusted = +new Date(d) + (+new Date(a.until) - +new Date(original))
        action.until = Number.isFinite(adjusted)
          ? new Date(adjusted).toISOString().slice(0, 10)
          : ''
      }
      copy.action = action.id
      site.actions.push(action)
    }
    c.items.push(copy)
  }
}

// Keep the original archived and reuse a searchable library for future recordings.
export function addRecording(site, page, c, item, url) {
  let library = site.collections.find(
    (x) =>
      x.name === 'Workshop recordings' &&
      x.fields.some((f) => f.id === 'recording' && f.type === 'link') &&
      firstText(x),
  )
  if (!library) {
    library = {
      id: uid(),
      name: 'Workshop recordings',
      search: true,
      archive: false,
      fields: [
        { id: 'title', label: 'Workshop', type: 'text' },
        { id: 'date', label: 'Date', type: 'date' },
        { id: 'recording', label: 'Watch recording', type: 'link' },
      ],
      items: [],
    }
    site.collections.push(library)
  }
  if (!page.sections.some((s) => s.collection === library.id))
    page.sections.push(
      block('collection', { title: library.name, collection: library.id, layout: 'list' }),
    )
  const { name, date } = getEvent(c, item)
  const values = { [firstText(library)]: name, recording: url }
  const dateId = library.fields.find((f) => f.type === 'date')?.id
  if (dateId) values[dateId] = date
  const previous = library.items.find((x) => x.values.recording === url)
  if (!previous) library.items.push({ id: uid(), action: '', values })
  return library
}

export function translations(c) {
  return c.fields.filter(
    (f) =>
      f.type === 'text' &&
      /\b(?:spanish|español|french|français|chinese|mandarin|russian|arabic|bengali|portuguese|translation|translated)\b|\((?:es|fr|zh|ru|ar|bn|pt)\)/iu.test(
        f.label,
      ),
  )
}

// Store only a compact edit marker in the private project, never another copy of the text.
export function translationStamp(c, item) {
  const text = JSON.stringify(
    c.fields.filter((f) => f.type === 'text').map((f) => [f.id, item.values[f.id] || '']),
  )
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0
  return hash.toString(36)
}

export function translationPending(c, item) {
  const fields = translations(c)
  return (
    !!fields.length &&
    (fields.some((f) => !item.values[f.id]?.trim()) ||
      item.translationSource !== translationStamp(c, item))
  )
}
