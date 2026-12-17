// Shared links and downloaded editors keep their own behavior, even if somebody
// appends the pilot query to their URL. Never load a regular draft into a trial.
export function pilotMode(search, embedded) {
  const q = new URLSearchParams(search)
  return !embedded && q.get('pilot') === '1' && !q.has('live') && !q.has('review')
}

export function draftKey(key, embeddedKey, pilot, client) {
  return (embeddedKey || (client ? 'client-' + client.slug : pilot ? 'nonprofit-trial-1' : 'home')) + '-' + key
}

export const sampleTitle = 'A garden for everyone.'
export const exampleTitle = 'Join us this Saturday.'
export function pilotStep({ title, atHome, preview, width }) {
  if (!atHome) return 'return'
  if (!title?.trim() || title.trim() === sampleTitle) return preview ? 'return' : 'edit'
  return preview && width === 'phone' ? 'download' : 'preview'
}

// A link only names a public homepage. Never accept an arbitrary import URL,
// private project identifier or remote draft from an invitation.
const clients = [
  { slug: 'hour-children', name: 'Hour Children', url: 'https://hourchildren.org/', target: 'Community Programming' },
  { slug: 'the-animation-project', name: 'The Animation Project', url: 'https://www.theanimationproject.org/', target: 'Our Programs' },
  { slug: 'streetsquash', name: 'StreetSquash', url: 'https://streetsquash.pages.dev/', target: 'Our Mission' },
]
export function clientFor(search, embedded = false) {
  const q = new URLSearchParams(search)
  if (embedded || q.has('review') || q.has('live') || q.getAll('site').length !== 1) return null
  return clients.find(c => c.slug === q.get('site')) || null
}
export function allowClientImport(client, endpoint, data, method, code) {
  if (!client || endpoint !== 'import' || method !== 'POST' || code || data?.url !== client.url) return false
  if (Object.keys(data).some(k => k !== 'url' && k !== 'photos')) return false
  if (!('photos' in data)) return true
  return Array.isArray(data.photos) && data.photos.length > 0 && data.photos.length <= 10 &&
    data.photos.every(p => {
      try {
        const u = new URL(p)
        return u.origin === new URL(client.url).origin && !u.username && !u.password && !u.search && !u.hash
      } catch { return false }
    })
}
export function matchesClient(site, client) {
  return !!client && site?.migration?.pages?.[0]?.source === client.url
}
export function clientSection(site, client) {
  const sections = (site?.pages?.[0]?.sections || []).filter(s =>
    !s.hidden && !s.frames?.title?.hidden && ['text','hero'].includes(s.type))
  return sections.find(s => s.id && s.id === site.migration?.trialSection) ||
    sections.find(s => s.title?.trim() === client?.target) || sections.find(s => s.title?.trim())
}
