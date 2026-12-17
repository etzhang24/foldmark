const maxBytes = 1_750_000
const raster = /^image\/(jpeg|png|webp)$/i
const tapHome = 'https://www.theanimationproject.org/'
const tapAssets = 'https://images.squarespace-cdn.com/content/v1/5d853c9bd277641ad03a954e/'

// The Animation Project serves its homepage photos from a separate Squarespace
// directory. Keep only its static assets, never arbitrary CDN paths or queries.
export function publicPhotoURL(src, page) {
  if (typeof src !== 'string' || !src.trim() || /[#\\\x00-\x1f]/.test(src)) return ''
  try {
    const base = new URL(page)
    const url = new URL(src, base)
    if (
      base.protocol !== 'https:' ||
      base.username || base.password || base.port ||
      !base.hostname.includes('.') ||
      /^[\d.]+$|\.(local|internal|lan|localhost|arpa)\.?$/i.test(base.hostname) ||
      url.protocol !== 'https:' ||
      url.username || url.password || url.port ||
      url.href.length >= 500 ||
      !/\.(?:jpe?g|png|webp)$/i.test(url.pathname)
    ) return ''
    if (url.origin === base.origin) return src.includes('?') ? '' : url.href
    if (base.href !== tapHome || !url.href.startsWith(tapAssets)) return ''
    const path = url.href.slice(tapAssets.length)
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.+~-]+(?:\?format=(?:100|300|500|750|1000|1500|2500)w)?$/.test(path)) return ''
    // Deduplicate the responsive and original variants under the same key.
    return url.origin + url.pathname
  } catch {
    return ''
  }
}

async function direct(url, signal) {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    mode: 'cors',
    signal,
  })
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (!response.ok || !raster.test(type) || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    return
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes || signal.aborted) {
      await reader.cancel()
      return
    }
    chunks.push(value)
  }
  return new Blob(chunks, { type })
}

function received(value) {
  if (typeof value !== 'string' || value.length > 2_340_000) return
  const match = value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i)
  if (!match) return
  const raw = atob(match[2])
  if (raw.length > maxBytes) return
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return new Blob([bytes], { type: match[1] })
}

async function compress(blob, signal, target) {
  if (!blob?.size || signal.aborted) return
  const header = await blob.slice(0, 12).arrayBuffer()
  const bytes = String.fromCharCode(...new Uint8Array(header))
  if (blob.type === 'image/jpeg' && !bytes.startsWith('\xff\xd8\xff')) return
  if (blob.type === 'image/png' && !bytes.startsWith('\x89PNG\r\n\x1a\n')) return
  if (blob.type === 'image/webp' && !(bytes.startsWith('RIFF') && bytes.slice(8) === 'WEBP')) return
  const img = await createImageBitmap(blob)
  try {
    if (!img.width || !img.height || img.width * img.height > 32_000_000 || signal.aborted) return
    // Store pixels, never source markup, EXIF metadata or a live image URL.
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const edges = target < 80_000 ? [960, 640, 480, 360, 240, 160, 96] : [960, 640, 400, 240]
    for (const edge of edges) {
      const scale = Math.min(1, edge / Math.max(img.width, img.height))
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const output = canvas.toDataURL('image/webp', 0.8)
      // Browsers without a WebP encoder may return PNG.
      if (output.length <= target && /^data:image\/(?:webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(output))
        return output
    }
  } finally {
    img.close()
  }
}

export async function copyPublicPhotos(urls, page, relay, progress, placementsCount = 0) {
  const result = new Map()
  const large = !relay && placementsCount > 70
  const limit = large ? 120 : 70
  // Each placement stores a data URL, even when several use the same file.
  const target = placementsCount > 0
    ? Math.min(80_000, Math.floor(4_550_000 / placementsCount))
    : 80_000
  const queue = new Set()
  for (const src of urls) {
    const url = publicPhotoURL(src, page)
    if (url) queue.add(url)
    if (queue.size === limit) break
  }
  if (!queue.size) return result
  const base = new URL(page)
  if (relay && (base.search || base.hash || base.href.length > 3000)) return result
  const pending = [], browser = []
  for (const url of queue) {
    if (relay && new URL(url).origin === base.origin) pending.push(url)
    else browser.push(url)
  }
  const controller = new AbortController()
  const { signal } = controller
  let done = 0
  async function run() {
    while ((pending.length || browser.length) && !signal.aborted) {
      const throughRelay = pending.length > 0
      const photos = throughRelay ? pending.splice(0, 10) : browser.splice(0, 1)
      let response
      if (throughRelay) {
        try {
          response = await relay('import', { url: base.href, photos })
        } catch {
          // Keep the page usable even when a batch is unavailable.
        }
      }
      for (const [i, url] of photos.entries()) {
        if (signal.aborted) return
        try {
          const source = new URL(url).origin === base.origin ? url : url + '?format=750w'
          const blob = throughRelay ? received(response?.photos?.[i]) : await direct(source, signal)
          const copy = await compress(blob, signal, target)
          if (copy && !signal.aborted) result.set(url, copy)
        } catch {
          // The import report flags any placement left without a photo.
        }
        if (!signal.aborted) progress?.(++done, queue.size)
      }
    }
  }
  let timer
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve()
    }, large ? 35_000 : 20_000)
  })
  try {
    const workers = relay ? 2 : large ? 4 : 3
    await Promise.race([Promise.all(Array.from({ length: workers }, run)), deadline])
  } finally {
    clearTimeout(timer)
  }
  return result
}
