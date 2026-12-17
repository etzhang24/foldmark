import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { blank, block } from '../studio/model.js'
import { audit } from '../studio/release.js'

// Load the actual canvas controls and server-render the selected button panel.
// No live site, DOM, or saved draft is needed.
test('Add button asks for a destination on desktop and mobile and removal unblocks release', async (t) => {
  const root = join(import.meta.dirname, '..')
  const dir = await mkdtemp(join(root, '.foldmark-test-'))
  const outfile = join(dir, 'panel.cjs')
  globalThis.requestAnimationFrame = (cb) => cb()
  globalThis.window = {}
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.window
    return rm(dir, { recursive: true, force: true })
  })
  await build({
    stdin: {
      contents: `
        export { makeTools } from './studio/Arrange.jsx'
        import React from 'react'
        import { renderToStaticMarkup } from 'react-dom/server'
        import { ElementPanel } from './studio/ElementPanel.jsx'
        export const panel = ctx => renderToStaticMarkup(<ElementPanel ctx={ctx}/>)
      `,
      resolveDir: root,
      loader: 'jsx',
    },
    bundle: true,
    outfile,
    external: ['react', 'react-dom', 'zod', 'fflate'],
    platform: 'node',
    format: 'cjs',
    loader: { '.css': 'text', '.svg': 'dataurl', '.woff2': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { makeTools, panel } = await import(outfile)

  for (const width of [390, 1280]) {
    window.innerWidth = width
    const site = blank('Test pantry')
    const page = site.pages[0]
    page.description = 'Hours and pickup'
    const s = block('hero', { title: 'Food distribution' })
    page.sections.push(s)
    if (width === 1280)
      site.pages.push({
        ...page,
        path: '/give',
        id: 'give',
        name: 'Give',
        sections: [block('text')],
      })
    let drawer
    const ctx = {
      site,
      page,
      nav: { sid: s.id },
      day: '2027-01-02',
      design: true,
      change: (fn) => fn(site),
      notify() {},
    }
    const tools = () =>
      makeTools(
        ctx,
        { current: { querySelector: () => null } },
        (next) => {
          ctx.nav = next
        },
        (value) => {
          drawer = value
        },
        () => {},
        width === 390,
      )
    tools().add('button')
    assert.equal(site.actions[0].url, '')
    assert.equal(ctx.nav.id, 'element')
    assert.equal(drawer, width === 390)
    assert.equal(audit(site)[0].elementId, ctx.nav.eid)
    assert.equal(audit(site)[0].level, 'error')
    assert.match(panel({ ...ctx, visual: tools() }), /Choose a page above or enter a link/)
    site.actions[0].url = 'https://example.org/register'
    assert.match(panel({ ...ctx, visual: tools() }), /Test destination/)
    site.actions[0].url = ''
    tools().remove()
    assert.deepEqual(audit(site), [])
  }
})
