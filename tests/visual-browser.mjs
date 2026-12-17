// From the repo root, run npm run build && node tests/visual-browser.mjs.
// Requires Playwright Chromium or CHROME=/path/to/chrome. All HTTP requests are intercepted.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const output = process.env.PAGES_URL === 'build' ? 'pages-dist' : 'dist'
const app = await readFile(resolve(import.meta.dirname, '..', output, 'index.html'))
const editor = 'https://editor.test'
const source = 'https://garden.test'
const fixtures = new Map([
  ['/', '<title>Example Garden</title><nav><a href="/staff">Staff</a></nav>' +
    '<main><h1>Community garden</h1><p>A place to plant and learn.</p></main>'],
  ['/staff', '<title>Staff | Example Garden</title><nav><a href="/">Home</a></nav>' +
    '<main><h1>Staff</h1><p>Our garden coordinators lead Saturday workshops.</p></main>'],
])
const button = (scope, name) => scope.getByRole('button', { name, exact: true })

async function screenshots(page) {
  const images = []
  for (const device of ['desktop', 'phone']) {
    const image = button(page, 'Enlarge ' + device + ' preview').locator('img')
    const src = await image.evaluate(async (img) => {
      await img.decode()
      return img.naturalWidth && img.naturalHeight ? img.src : ''
    })
    assert.ok(src.startsWith('data:image/jpeg;base64,'), device + ' preview must be a decoded JPEG')
    images.push(src)
  }
  assert.ok(images[0] !== images[1], 'Desktop and phone previews should differ')
  return images
}

async function checkLayout(page) {
  await page.locator('.publicSite .sitename').getByText('Eastbank Garden', { exact: true }).waitFor()
  await page.evaluate(() => document.fonts.ready.then(() => true))
  const hero = page.locator('.sheet .publicSite .hero')
  const padding = () => hero.evaluate((el) => parseFloat(getComputedStyle(el).paddingTop))
  const original = await padding()
  await button(page, 'Builder').click()
  await button(page, 'Check layout').click()
  await button(page, 'Compact').waitFor()
  await screenshots(page)
  await button(page, 'Compact').click()
  await button(page, 'Before').click()
  assert.equal(await button(page, 'Before').getAttribute('aria-pressed'), 'true')
  const before = await screenshots(page)
  await button(page, 'Proposed').click()
  assert.equal(await button(page, 'Proposed').getAttribute('aria-pressed'), 'true')
  const proposed = await screenshots(page)
  assert.ok(proposed.every((src, i) => src !== before[i]), 'Both previews must reflect the change')
  await page.getByText('Preview only', { exact: true }).waitFor()
  await button(page, 'Apply changes').click()
  await button(page, 'Undo').waitFor()
  assert.ok(await hero.evaluate((el) => el.classList.contains('tight')))
  assert.ok((await padding()) < original, 'Applying Compact should reduce the hero padding')
  await button(page, 'Undo').click()
  await page.locator('.sheet .publicSite .hero:not(.tight)').waitFor()
  assert.equal(await padding(), original, 'Undo should restore the original spacing')
  console.log('Local desktop and phone review, approval and undo passed')
}

async function checkImport(page, requests) {
  await button(page, 'Import site').click()
  await page.getByLabel('Website address', { exact: true }).fill(source + '/')
  await button(page, 'Read website').click()
  const staff = page.getByRole('checkbox', { name: /\bStaff\b/ })
  await staff.waitFor()
  assert.deepEqual(requests, ['/'], 'Discovering a link must not fetch it')
  await staff.check()
  await button(page, 'Add selected pages').click()
  await page.locator('dialog .summary').getByText(/2 pages/).waitFor()
  assert.ok(requests.includes('/staff'), 'The selected staff page must be fetched')
  await button(page, 'Open project').click()
  const site = page.locator('.sheet .publicSite')
  const trail = page.locator('.subbar .trail span')
  await site.getByText('Community garden', { exact: true }).waitFor()
  assert.equal(await trail.textContent(), '/')
  const link = site.getByRole('link', { name: 'Staff', exact: true })
  assert.equal(await link.getAttribute('href'), '/staff')
  await link.click()
  await site.getByText('Our garden coordinators lead Saturday workshops.', { exact: true }).waitFor()
  assert.equal(await trail.textContent(), '/staff')
  await button(page, 'Pages').click()
  await button(page.locator('.pageline'), 'Home').click()
  await site.getByText('Community garden', { exact: true }).waitFor()
  assert.equal(await trail.textContent(), '/')
  await button(page, 'Review').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download editable copy').click(),
  ])
  assert.equal(await download.failure(), null)
  assert.equal(download.suggestedFilename(), 'Foldmark-editor.html')
  return readFile(await download.path())
}

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const errors = []
  const requests = []
  let copy
  page.setDefaultTimeout(30_000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin === editor && url.pathname === '/')
      return route.fulfill({ contentType: 'text/html', body: app })
    if (url.origin === editor && url.pathname === '/Foldmark-editor.html' && copy)
      return route.fulfill({ contentType: 'text/html', body: copy })
    if (url.origin === source && fixtures.has(url.pathname)) {
      requests.push(url.pathname)
      return route.fulfill({
        contentType: 'text/html',
        headers: { 'Access-Control-Allow-Origin': editor },
        body: fixtures.get(url.pathname),
      })
    }
    if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 })
    errors.push('Unexpected request to ' + url.href)
    await route.abort()
  })
  await page.goto(editor + '/?demo#editor')
  await checkLayout(page)
  assert.deepEqual(requests, [], 'Local review must not request the source website')
  copy = await checkImport(page, requests)
  await page.goto(editor + '/Foldmark-editor.html')
  const seed = JSON.parse(await page.locator('#initial-site').textContent())
  assert.deepEqual(seed.pages.map((p) => [p.name, p.path]), [['Home', '/'], ['Staff', '/staff']])
  const site = page.locator('.sheet .publicSite')
  await site.getByRole('link', { name: 'Staff', exact: true }).click()
  const heading = site.locator('h1')
  await heading.fill('Meet the coordinators')
  await heading.blur()
  assert.equal(await heading.textContent(), 'Meet the coordinators')
  await button(page, 'Undo').click()
  assert.equal(await heading.textContent(), 'Staff')
  assert.deepEqual(errors, [], 'Unexpected errors or network requests')
  console.log('Selective URL import, local routes and reopening the editable export passed')
} finally {
  await browser.close()
}
