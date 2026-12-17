// Rebuild from public fields only. The editor and the share Worker both apply
// this projection, so adding a private editor field never silently publishes it.
const pick = (source, keys) =>
  Object.fromEntries(
    keys
      .split(' ')
      .filter((k) => source[k] != null)
      .map((k) => [k, source[k]]),
  )

function localDay() {
  const d = new Date()
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

// Freeze the visitor view for an approval link. Browser clock changes must
// neither reveal future content nor silently change the approved revision.
export function publicSnapshot(site, today = localDay()) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(today) ||
    !Number.isFinite(Date.parse(today)) ||
    new Date(today).toISOString().slice(0, 10) !== today
  )
    throw Error('Choose a valid review date.')
  return project(site, today)
}

// A static export runs the built-in date handling in the visitor's browser.
// Keep its schedule while still removing all staff-only data.
export function scheduledSnapshot(site) {
  return project(site, null)
}

function project(site, today) {
  const used = new Set([site.navAction])
  const lists = new Map()
  return {
    ...pick(site, 'version name logo accent paper font navAction'),
    notes: [],
    redirects: site.redirects.map((r) => pick(r, 'from to')),
    pages: site.pages.map((page) => ({
      ...pick(page, 'id name path description'),
      sections: page.sections
        .filter(
          (s) =>
            !s.hidden && (!today || ((!s.start || s.start <= today) && (!s.end || s.end >= today))),
        )
        .map(section),
    })),
    collections: site.collections.filter((c) => lists.has(c.id)).map(collection),
    actions: site.actions
      .filter((a) => used.has(a.id))
      .map((a) => {
        const closed = a.status === 'closed' || (today && a.until && a.until < today)
        return {
          id: a.id,
          label: closed ? 'Closed' : a.label,
          url: closed ? '' : a.url,
          status: closed ? 'closed' : a.status,
          fallback: closed || (!today && a.until) ? a.fallback || 'Closed' : '',
          until: today ? '' : a.until,
          checked: false,
        }
      }),
  }

  function section(s) {
    const out = {
      ...pick(s, 'id type layout tone size space'),
      start: today ? '' : s.start,
      end: today ? '' : s.end,
      hidden: false,
      collection: '',
      title: '',
      body: '',
      image: '',
      alt: '',
      action: '',
    }
    for (const key of ['title', 'body', 'image', 'action']) {
      if (s.frames?.[key]?.hidden || !s[key]) continue
      out[key] = s[key]
      frame(s, out, key)
    }
    if (out.image) out.alt = s.alt
    if (out.action) used.add(out.action)
    if (s.type !== 'faq' && s.boxes) {
      const boxes = s.boxes
        .filter((b) => !s.frames?.[b.id]?.hidden)
        .map((b) => {
          const box = { id: b.id, type: b.type, text: '', image: '', alt: '', action: '' }
          if (b.type === 'text') box.text = b.text || ''
          if (b.type === 'image' && b.image) {
            box.image = b.image
            box.alt = b.alt || ''
          }
          if (b.type === 'button') {
            box.action = b.action
            used.add(b.action)
          }
          frame(s, out, b.id)
          return box
        })
      Object.assign(out, { boxes })
    }
    if (s.type === 'collection' && s.collection) {
      out.collection = s.collection
      if (!lists.has(s.collection)) lists.set(s.collection, [])
      lists.get(s.collection).push({ s, out })
    }
    return out
  }

  function collection(c) {
    const date = c.archive && c.fields.find((f) => f.type === 'date')
    const sections = lists.get(c.id)
    const items = []
    for (const item of c.items) {
      const when = date && item.values[date.id]
      if (today && when && when < today) continue
      const values = []
      for (const f of c.fields) {
        const key = 'item_' + item.id + '_' + f.id
        if (!item.values[f.id] || sections.every(({ s }) => s.frames?.[key]?.hidden)) continue
        values.push([f.id, item.values[f.id]])
        const alt = f.id + 'Alt'
        if (f.type === 'image' && item.values[alt]) values.push([alt, item.values[alt]])
        for (const { s, out } of sections) frame(s, out, key)
      }
      if (item.action) used.add(item.action)
      items.push({ id: item.id, values: Object.fromEntries(values), action: item.action })
    }
    return {
      ...pick(c, 'id name search byDate'),
      ...(today && c.archive && c.byDate == null ? { byDate: true } : {}),
      archive: today ? false : c.archive,
      fields: c.fields.map((f) => pick(f, 'id label type')),
      items,
    }
  }

  function frame(s, out, key) {
    for (const k of [key, 'm_' + key]) {
      if (!s.frames?.[k]) continue
      out.frames ??= {}
      out.frames[k] = pick(
        s.frames[k],
        'x y h w size color align bold italic layer hidden font radius fit ratio',
      )
    }
  }
}
