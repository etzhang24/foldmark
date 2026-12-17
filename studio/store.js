import { hostedWorkspace } from './workspace.js'
import { pilotMode, draftKey, clientFor, allowClientImport } from './pilot.js'
const embedded = document.getElementById('initial-site')
export const client = hostedWorkspace ? null : clientFor(location.search, !!embedded)
export const pilot = !!client || pilotMode(location.search, !!embedded)
const db = new Promise((resolve, reject) => {
  const req = indexedDB.open('foldmark-studio-1', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('drafts')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
export async function local(key, value) {
  key = draftKey(key, embedded?.dataset.key, pilot, client)
  const conn = await db
  return new Promise((resolve, reject) => {
    const tx = conn.transaction('drafts', value ? 'readwrite' : 'readonly'),
      store = tx.objectStore('drafts')
    const req = value ? store.put(value, key) : store.get(key)
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error)
  })
}
// Keep the local draft index and the project together in one transaction,
// including when two tabs are editing different sites at the same time.
export async function updateLayout(item, project) {
  const conn = await db
  const key = name => draftKey(name, embedded?.dataset.key, pilot, client)
  return new Promise((resolve, reject) => {
    const tx = conn.transaction('drafts','readwrite')
    const store = tx.objectStore('drafts')
    const read = store.get(key('layout-list'))
    let rows
    read.onsuccess = () => {
      rows = (read.result || []).filter(row => row.id !== item.id)
      if (project) {
        store.put(project, key('layout-' + item.id))
        rows.unshift(item)
      } else store.delete(key('layout-' + item.id))
      store.put(rows,key('layout-list'))
    }
    tx.oncomplete = () => resolve(rows)
    tx.onabort = () => reject(tx.error)
  })
}
const relay =
  location.origin === 'https://foldmark.columbia-software-solutions.workers.dev'
    ? 'https://foldmark-builder.columbia-software-solutions.workers.dev'
    : ''
export const teamHost = pilot ? '' : relay
export async function api(endpoint, data, method = 'POST', code = '', signal) {
  if (pilot && !allowClientImport(client, endpoint, data, method, code)) throw Error('Open Foldmark home to use online features.')
  const response = await fetch(relay + '/api/' + endpoint, {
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
