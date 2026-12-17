import { localDay } from './data.js'
import { publicSnapshot, releaseId } from './release.js'

// Keep unpublished material off the network when an editor shares a review.
// Supply only expiry rules belonging to content that is visible today.
export function prepareReview(site, day = localDay(), includeNotices = false) {
  // Only explicitly opted-in announcements are shown early to reviewers.
  const notices =
    includeNotices &&
    site.pages.some((p) => p.sections.some((s) => s.type === 'banner' && s.start > day))
  const source = !notices
    ? site
    : {
        ...site,
        pages: site.pages.map((p) => ({
          ...p,
          sections: p.sections.map((s) =>
            s.type === 'banner' && s.start > day ? { ...s, start: '' } : s,
          ),
        })),
      }
  const snapshot = publicSnapshot(source, day)
  snapshot.redirects = []
  const sectionIds = new Set(snapshot.pages.flatMap((p) => p.sections.map((s) => s.id)))
  const itemIds = new Set(snapshot.collections.flatMap((c) => c.items.map((i) => i.id)))
  const actionIds = new Set(snapshot.actions.filter((a) => a.status !== 'closed').map((a) => a.id))
  const expiry = {
    sections: site.pages.flatMap((p) =>
      p.sections
        .filter((s) => (s.end || s.start > day) && sectionIds.has(s.id))
        .map(({ id, end, start }) => ({ id, end, ...(start > day ? { start } : {}) })),
    ),
    events: site.collections.flatMap((c) => {
      const f = c.archive && c.fields.find((f) => f.type === 'date')
      return f
        ? c.items
            .filter((i) => itemIds.has(i.id) && i.values[f.id])
            .map((i) => ({ id: i.id, end: i.values[f.id] }))
        : []
    }),
    actions: site.actions
      .filter((a) => a.until && actionIds.has(a.id))
      .map(({ id, until, fallback }) => ({ id, end: until, fallback })),
  }
  return {
    snapshot,
    day,
    revision: releaseId(site),
    expiry,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }
}

// One-device rehearsal for visitors without a CSS code. These drafts never
// use a server token and the rehearsal URL only resolves in this browser.
export function practiceStep(current, op, params = {}) {
  const s = { ...current }
  const next = () => crypto.randomUUID()
  switch (op) {
    case 'share':
      Object.assign(s, {
        reviewToken: next(),
        decision: 'pending',
        revision: params.revision,
        comments: [],
        review: params.snapshot,
      })
      break
    case 'feedback': {
      if (!s.reviewToken || s.reviewToken !== params.reviewToken || s.decision !== 'pending')
        throw Error('This review has ended.')
      if (params.text)
        s.comments = [
          ...s.comments,
          { text: params.text, page: params.page, at: new Date().toISOString() },
        ]
      if (params.decision !== 'comment') s.decision = params.decision
      break
    }
    case 'publish':
      if (
        s.decision !== 'approved' ||
        params.revision !== s.revision ||
        s.reviewToken !== params.reviewToken
      )
        throw Error('Approve this draft before continuing.')
      Object.assign(s, {
        previous: s.live,
        previousRevision: s.liveRevision,
        live: s.review,
        liveRevision: s.revision,
        liveToken: s.liveToken || next(),
      })
      clear()
      break
    case 'revoke':
      clear()
      break
    case 'unpublish':
      Object.assign(s, {
        live: null,
        liveToken: null,
        liveRevision: null,
        previous: null,
        previousRevision: null,
      })
      break
    case 'rollback':
      if (!s.previous) throw Error('There is no previous practice release.')
      Object.assign(s, {
        live: s.previous,
        liveRevision: s.previousRevision,
        previous: s.live,
        previousRevision: s.liveRevision,
      })
      break
    default:
      throw Error('Unknown practice step.')
  }
  function clear() {
    Object.assign(s, {
      review: null,
      reviewToken: null,
      revision: null,
      decision: null,
      comments: [],
    })
  }
  s.version = (s.version || 0) + 1
  return s
}
