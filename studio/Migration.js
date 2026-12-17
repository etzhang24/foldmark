import { z } from 'zod'

// Keep a small, inert inventory with the editor project. Never save source HTML,
// form submissions, script bodies, resource credentials or tracking parameters.
const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,90}$/)
const label = z.string().max(180)
const count = z.number().int().min(0).max(30000)
export const migrationSchema = z.object({
  trialSection: key.optional(),
  pages: z
    .array(
      z.object({
        id: key,
        source: z.string().max(2048),
        title: label,
        copy: z.string().max(420),
        links: count,
        photos: count,
        keptLinks: count,
        keptPhotos: count,
      }),
    )
    .max(100),
  checks: z
    .array(
      z.object({
        id: key,
        pageId: key,
        kind: z.enum(['Form', 'Embed', 'Link', 'Photo', 'Signup', 'Donation', 'Button']),
        label,
        sectionId: key.optional(),
        recordId: key.optional(),
        actionId: key.optional(),
        calendar: z.string().max(512).optional(),
        omitted: z.boolean().optional(),
      }),
    )
    .max(5000),
})

// A confirmation belongs to a real destination still present on this page.
// If someone removes the replacement button or changes its link, re-open
// the check instead of leaving a permanently green status in the project.
export function migrationIssues(site) {
  if (!site.migration?.checks?.length) return []
  const actions = new Map(site.actions.map((a) => [a.id, a]))
  const lists = new Map(site.collections.map((c) => [c.id, c]))
  const issues = []
  for (const page of site.pages) {
    const used = new Set([site.navAction])
    for (const s of page.sections) {
      if (s.hidden) continue
      if (!s.frames?.action?.hidden) used.add(s.action)
      for (const box of s.boxes || []) {
        if (box.type === 'button' && !s.frames?.[box.id]?.hidden) used.add(box.action)
      }
      for (const row of lists.get(s.collection)?.items || []) used.add(row.action)
    }
    for (const item of site.migration.checks) {
      if (item.pageId !== page.id || item.omitted) continue
      const action = actions.get(item.actionId)
      const attached = !!action && used.has(action.id)
      const tested =
        attached &&
        action.checked &&
        action.url &&
        action.url.split(/[?#]/)[0].replace(/\/$/, '') !== page.path.replace(/\/$/, '') &&
        (item.kind !== 'Form' || /^https:\/\//i.test(action.url))
      if (attached && (action.status === 'closed' || tested)) continue
      const verb =
        item.kind === 'Photo' ? 'Replace or omit' : attached ? 'Test' : 'Reconnect or omit'
      issues.push({
        message:
          verb + ' “' + item.label + '” on ' + page.name + ' (' + item.kind.toLowerCase() + ').',
        level: 'error',
        migrationId: item.id,
        pageId: page.id,
        ...(attached ? { actionId: action.id } : {}),
      })
    }
  }
  return issues
}

// Offer a shared calendar only when the shorter list is an exact subset of
// another imported list, including its button, time, location and description.
// Never silently merge rows with the same title but different details.
export function calendarMatch(site) {
  if (!site.migration || site.migration.pages.length < 2) return
  const pages = new Map()
  const customized = new Set()
  for (const page of site.pages) {
    for (const s of page.sections) {
      if (!s.collection) continue
      if (s.frames || s.hidden || pages.has(s.collection)) customized.add(s.collection)
      pages.set(s.collection, page)
    }
  }
  const lists = site.collections
    .filter(
      (c) =>
        c.items.length &&
        !customized.has(c.id) &&
        pages.has(c.id) &&
        c.fields.some((f) => f.id === 'date' && f.type === 'date') &&
        c.items.every((r) => r.values.date && r.values.name),
    )
    .sort((a, b) => b.items.length - a.items.length)
  // Large sites can still be imported without an expensive pairwise search.
  if (lists.length > 100) return
  const signature = (r) => r.values.date + '\n' + r.values.name
  for (const full of lists) {
    const records = new Map(full.items.map((r) => [signature(r), r]))
    if (records.size !== full.items.length) continue
    for (const short of lists) {
      if (
        pages.get(short.id) === pages.get(full.id) ||
        short.items.length >= full.items.length ||
        short.archive !== full.archive ||
        short.byDate !== full.byDate ||
        short.search !== full.search ||
        JSON.stringify(short.fields) !== JSON.stringify(full.fields)
      )
        continue
      const recordIds = new Map()
      for (const row of short.items) {
        const twin = records.get(signature(row))
        if (
          !twin ||
          row.action !== twin.action ||
          JSON.stringify(row.values) !== JSON.stringify(twin.values)
        )
          break
        recordIds.set(row.id, twin.id)
      }
      if (new Set(recordIds.values()).size === short.items.length)
        return {
          full,
          short,
          fullPage: pages.get(full.id),
          shortPage: pages.get(short.id),
          recordIds,
        }
    }
  }
}

export function linkCalendars(site) {
  const match = calendarMatch(site)
  if (!match) return site
  const { short, full, shortPage, recordIds } = match
  const out = structuredClone(site)
  out.collections = out.collections.filter((c) => c.id !== short.id)
  for (const page of out.pages)
    for (const section of page.sections) {
      if (section.collection === short.id) section.collection = full.id
      if (section.collectionId === short.id) {
        section.collectionId = full.id
        section.eventId = recordIds.get(section.eventId) || section.eventId
      }
    }
  for (const check of out.migration.checks) {
    if (check.pageId === shortPage.id && recordIds.has(check.recordId))
      check.recordId = recordIds.get(check.recordId)
  }
  return out
}

// A shared action has exactly one URL and one confirmation. Show that task once
// while retaining the per-page inventory so removing a placement reopens it.
export function reviewTasks(issues) {
  const seen = new Set()
  return issues.filter((issue)=>{
    if (!issue.migrationId || !issue.actionId) return true
    if (seen.has(issue.actionId)) return false
    seen.add(issue.actionId)
    return true
  })
}
