import { archived, find, firstText, inactive, uses } from './data.js'
import { getEvent, isEvent, orderedItems } from './events.js'
import { block } from './model.js'

// A single event shown on Home and Events should occupy just one row here.
export function upcoming(site, day) {
  const rows = []
  for (const c of site.collections.filter(isEvent)) {
    const page = site.pages.find((p) => p.sections.some((s) => s.collection === c.id && !s.hidden))
    if (!page) continue
    const section = page.sections.find((s) => s.collection === c.id && !s.hidden)
    for (const item of orderedItems(c, day)) {
      const { date, name, time } = getEvent(c, item)
      if (date >= day)
        rows.push({
          date,
          name: name || c.name,
          detail: time || c.name,
          target: { pageId: page.id, sectionId: section.id, collectionId: c.id, itemId: item.id },
        })
    }
  }
  for (const a of site.actions) {
    if (a.status === 'closed' || !a.until || a.until < day || !uses(site, a.id).length) continue
    rows.push({ date: a.until, name: a.label, detail: 'Last day open', target: { actionId: a.id } })
  }
  for (const p of site.pages) {
    for (const s of p.sections) {
      if (s.hidden || s.type !== 'banner' || (s.end && s.end < day)) continue
      const starts = s.start > day
      if (!starts && !s.end) continue
      rows.push({
        date: starts ? s.start : s.end,
        name: s.title || 'Announcement',
        detail: (starts ? 'Starts on ' : 'Last day on ') + p.name,
        target: { pageId: p.id, sectionId: s.id },
      })
    }
  }
  return rows
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(+new Date(r.date)))
    .sort((a, b) => a.date.localeCompare(b.date))
}

// Keep unrelated text intact, even when it includes the word “hours”.
export function hoursLocations(site) {
  return site.pages.flatMap((p) =>
    p.sections
      .filter(
        (s) =>
          s.type === 'text' &&
          !s.hidden &&
          /^(?:(?:our|opening|business|operating|visiting|holiday|office|store|garden|weekly|service|summer|winter|regular) )*hours[.:]?$/i.test(
            s.title.trim(),
          ),
      )
      .map((s) => ({ pid: p.id, sid: s.id, name: p.name, title: s.title, body: s.body })),
  )
}

export function applyHours(draft, locations, text) {
  let first
  for (const { pid, sid } of locations) {
    const page = find(draft.pages, pid)
    const section = sid
      ? find(page.sections, sid)
      : block('text', { title: 'Hours', space: 'tight' })
    section.body = text
    if (!sid) page.sections.push(section)
    first ??= section.id
  }
  return first
}

export function pagePhotos(site, page, day) {
  const photos = []
  for (const s of page.sections) {
    if (inactive(s, day)) continue
    const add = (eid, src, label, shared = '') => {
      if (!s.frames?.[eid]?.hidden)
        photos.push({ sid: s.id, eid, src, label: label || s.title || 'Untitled photo', shared })
    }
    if (s.image || s.type === 'photo') add('image', s.image, s.alt)
    for (const b of s.boxes || []) if (b.type === 'image') add(b.id, b.image, b.alt)
    const c = find(site.collections, s.collection)
    if (!c) continue
    const fields = c.fields.filter((f) => f.type === 'image')
    if (!fields.length) continue
    const shared = uses(site, c.id)
      .map((p) => p.name)
      .join(', ')
    for (const item of c.items) {
      if (archived(c, item, day)) continue
      for (const f of fields) {
        const label = item.values[firstText(c)] || item.values[f.id + 'Alt'] || f.label
        add('item_' + item.id + '_' + f.id, item.values[f.id], label, shared)
      }
    }
  }
  return photos
}
