// Shared links and downloaded editors keep their own behavior, even if somebody
// appends the pilot query to their URL. Never load a regular draft into a trial.
export function pilotMode(search, embedded) {
  const q = new URLSearchParams(search)
  return !embedded && q.get('pilot') === '1' && !q.has('live') && !q.has('review')
}

export function draftKey(key, embeddedKey, pilot) {
  return (embeddedKey || (pilot ? 'nonprofit-trial-1' : 'home')) + '-' + key
}

export const sampleTitle = 'A garden for everyone.'
export const exampleTitle = 'Join us this Saturday.'
export function pilotStep({ title, atHome, preview, width }) {
  if (!atHome) return 'return'
  if (!title?.trim() || title.trim() === sampleTitle) return preview ? 'return' : 'edit'
  return preview && width === 'phone' ? 'download' : 'preview'
}
