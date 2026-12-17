const db = new Promise((resolve, reject) => {
  const req = indexedDB.open('foldmark-studio-1', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('drafts')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
export async function local(key, value) {
  key = (document.getElementById('initial-site')?.dataset.key || 'home') + '-' + key
  const conn = await db
  return new Promise((resolve, reject) => {
    const tx = conn.transaction('drafts', value ? 'readwrite' : 'readonly'),
      store = tx.objectStore('drafts')
    const req = value ? store.put(value, key) : store.get(key)
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}
export const teamHost =
  location.origin === 'https://foldmark.columbia-software-solutions.workers.dev'
    ? 'https://foldmark-builder.columbia-software-solutions.workers.dev'
    : ''
export async function api(endpoint, data, method = 'POST', code = '', signal) {
  const response = await fetch(teamHost + '/api/' + endpoint, {
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    method: data ? method : 'GET',
    headers: {
      ...(teamHost && code ? { 'X-Team-Code': code } : {}),
      'X-Foldmark': 'studio',
      'Content-Type': 'application/json',
    },
    body: data && JSON.stringify(data),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(65000)]) : AbortSignal.timeout(65000),
  })
  const result = await response.json()
  if (!response.ok || result.error)
    throw Object.assign(Error(result.error || 'Could not reach Builder.'), {
      status: response.status,
    })
  return result
}
