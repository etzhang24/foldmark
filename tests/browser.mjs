import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import { chromium } from 'playwright'

const output = process.env.PAGES_URL === 'build' ? 'pages-dist' : 'dist'
const app = pathToFileURL(resolve(import.meta.dirname, '..', output, 'index.html')).href
const orchard = fileURLToPath(new URL('./orchard.html', import.meta.url))
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined })
const errors = []
const button = (page, name) => page.getByRole('button', { name, exact: true })

// Browser.newPage isolates storage across the edit, import and mobile checks.
async function openEditor(width = 1440, height = 900) {
  const page = await browser.newPage({ viewport: { width, height }, acceptDownloads: true })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(app)
  await page
    .locator('.publicSite .sitename')
    .getByText('Eastbank Garden', { exact: true })
    .waitFor()
  await page.evaluate(() => document.fonts.ready.then(() => true))
  return page
}

async function landingNavigation() {
  const page = await browser.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(app + '?demo')
  await button(page, 'Open editor').click()
  const headline = page.locator('.publicSite .hero h1')
  const revision = 'Plant a garden with us.'
  await headline.fill(revision)
  await button(page, 'Back to Foldmark home').click()
  const resume = button(page, 'Resume editing')
  await resume.click()
  assert.equal(await headline.textContent(), revision, 'Returning home preserves the draft')
  await page.goBack()
  await resume.waitFor()
  await page.reload()
  await resume.click()
  assert.equal(await headline.textContent(), revision, 'The local draft survives a landing page reload')
  await page.close()
  console.log('Landing page, resume, browser back and saved draft passed')
}

async function editAndRelease() {
  const page = await openEditor()
  const headline = page.locator('.publicSite .hero h1')
  const original = await headline.textContent()
  await headline.fill('Temporary edit')
  await headline.blur()
  await button(page, 'Undo').click()
  assert.equal(await headline.textContent(), original, 'Undo restores the original headline')

  const revision = 'Come grow with us this spring.'
  await headline.fill(revision)
  await headline.blur()

  await button(page, 'Builder').click()
  const request = page.getByLabel('Build request', { exact: true })
  await request.fill('Add photos to board members')
  await request.press('Enter')
  await button(page, 'Apply changes').click()
  await button(page, 'Add field').waitFor()
  const fields = page.locator('input[aria-label^="Field "]')
  assert.ok(
    (await fields.evaluateAll((inputs) => inputs.map((el) => el.value))).includes('Photo'),
    'The approved change creates a reusable Photo field',
  )

  await button(page, 'Review').click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download site').click(),
  ])
  assert.equal(await download.failure(), null)
  const files = unzipSync(await readFile(await download.path()))
  for (const name of ['index.html', 'team/index.html', 'route-map.json', '_redirects']) {
    assert.ok(files[name], `Missing ${name} in website archive`)
  }
  const manifest = JSON.parse(strFromU8(files['route-map.json']))
  assert.ok(manifest.version)
  assert.ok(manifest.routes.some((r) => r.path === '/' && r.file === 'index.html'))
  assert.ok(manifest.routes.some((r) => r.path === '/team' && r.file === 'team/index.html'))
  for (const { file } of manifest.routes) {
    assert.ok(files[file], `Missing exported route ${file}`)
    const html = strFromU8(files[file])
    assert.ok(html.includes(`name="foldmark-release" content="${manifest.version}-`))
    assert.doesNotMatch(
      html,
      /\scontenteditable=|aria-label="Edit section"|>Edit section<|>Add field</i,
      `Editor controls leaked into ${file}`,
    )
  }
  assert.ok(strFromU8(files['index.html']).includes(revision))
  assert.match(strFromU8(files['team/index.html']), /Elena Chen/)
  await page.close()
  console.log('Inline edits, undo, field creation and static release passed')
}

async function importFixture() {
  const page = await openEditor()
  await button(page, 'Import site').click()
  await page.getByLabel('Import files', { exact: true }).setInputFiles(orchard)
  await button(page, 'Open project').click()
  const site = page.locator('.publicSite')
  await site.locator('.hero h1').filter({ hasText: 'Orchard House' }).waitFor()
  assert.equal(await site.locator('.entries').count(), 2)
  assert.equal(await site.locator('.entries article').count(), 4)
  assert.equal(await site.locator('a[href="https://example.org/register"]').count(), 3)
  assert.match(await site.textContent(), /Kai Rivera/)
  assert.doesNotMatch(await site.textContent(), /Eastbank Garden/)
  await page.close()
  console.log('HTML import, shared Register button and board directory passed')
}

async function mobile() {
  const page = await openEditor(390, 844)
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }))
  assert.equal(widths.viewport, 390)
  assert.equal(widths.content, widths.viewport, 'The phone layout scrolls horizontally')
  await page.close()
  console.log('Phone layout passed')
}

try {
  await landingNavigation()
  await editAndRelease()
  await importFixture()
  await mobile()
  assert.deepEqual(errors, [], 'Unexpected browser errors')
} finally {
  await browser.close()
}
