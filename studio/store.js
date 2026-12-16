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
export async function api(endpoint, data, method = 'POST') {
  const response = await fetch('/api/' + endpoint, {
    method: data ? method : 'GET',
    headers: { 'X-Foldmark': 'studio', 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(65000),
  })
  const result = await response.json()
  if (!response.ok || result.error) throw Error(result.error || 'Could not reach the local server.')
  return result
}
