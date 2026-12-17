import test from 'node:test'
import assert from 'node:assert/strict'
import { draftKey, pilotMode, sampleTitle, exampleTitle, pilotStep } from '../studio/pilot.js'
import { example } from '../studio/data.js'
import { importFiles } from '../studio/import.js'
import { audit } from '../studio/release.js'
import { build } from 'esbuild'

test('Only the dedicated practice link starts the exercise', () => {
  assert.equal(pilotMode('?pilot=1', false), true)
  assert.equal(pilotMode('?pilot=1&utm_source=mail', false), true)
  for (const query of ['', '?demo=1', '?pilot=0', '?pilot=1&live=test', '?review=x&pilot=1'])
    assert.equal(pilotMode(query, false), false)
  assert.equal(pilotMode('?pilot=1', true), false)
})
test('Practice files and history never use the regular draft or handoff namespace', () => {
  for (const key of ['project', 'versions']) {
    assert.equal(draftKey(key, '', false), 'home-' + key)
    assert.notEqual(draftKey(key, '', true), draftKey(key, '', false))
    assert.equal(draftKey(key, 'file', true), 'file-' + key)
  }
})
test('Practice enters phone preview after a real change, and recovers from navigation or a blank heading', () => {
  const title = example().pages[0].sections[0].title
  assert.equal(title, sampleTitle)
  const state = { title, atHome: true, preview: false, width: 'desktop' }
  for (const t of [title, '   ', title + ' '])
    assert.equal(pilotStep({ ...state, title: t }), 'edit')
  for (const t of [exampleTitle, 'New neighbors welcome!']) {
    const edited = { ...state, title: t }
    assert.equal(pilotStep(edited), 'preview')
    assert.equal(pilotStep({ ...edited, preview: true, width: 'phone' }), 'download')
    assert.equal(pilotStep({ ...edited, preview: true, width: 'phone', atHome: false }), 'return')
  }
})
test('The exercise renders the real inline editor once and removes editing controls from the preview', async () => {
  const result = await build({
    stdin: {
      resolveDir: process.cwd(), loader: 'jsx',
      contents: `import React from 'react'; import {renderToStaticMarkup} from 'react-dom/server';
        import {Site} from './studio/Public.jsx';
        export const render = (site, practiceTitle) => renderToStaticMarkup(
          <Site site={site} page={site.pages[0]} day="2026-01-01" practiceTitle={practiceTitle}/>
        )`,
    },
    bundle:true, platform:'node', format:'cjs', write:false,
    loader: {'.css':'text','.woff2':'dataurl','.svg':'dataurl'},
    define: { 'process.env.NODE_ENV':'"production"', FOLDMARK_FONT_LICENSES:'""' },
    external: ['react','react-dom/server'],
  })
  const {createRequire} = await import('node:module')
  const mod = {}
  new Function('module','require',result.outputFiles[0].text)(mod, createRequire(import.meta.url))
  const site = example()
  const hero = site.pages[0].sections[0]
  const practice = { id: hero.id, set(){} }
  for (const title of [sampleTitle, '']) {
    hero.title = title
    const markup = mod.exports.render(site, practice)
    assert.equal(markup.match(/contentEditable=/gi)?.length, 1)
    assert.match(markup, /Homepage headline/)
  }
  hero.title = exampleTitle
  const markup = mod.exports.render(site)
  assert.ok(markup.includes(exampleTitle))
  assert.doesNotMatch(markup, /contentEditable=/i)
})
test('An editable practice handoff retains the headline and pages without activating the pilot', async () => {
  const sample = example()
  sample.pages[0].sections[0].title = exampleTitle
  const file = new File(['<script id="initial-site" type="application/json" data-key="fa05-bde1">' +
    JSON.stringify(sample) + '</script>'], 'Foldmark-editor.html', {type:'text/html'})
  const copy = await importFiles([file])
  assert.equal(copy.pages[0].sections[0].title, exampleTitle)
  assert.equal(copy.pages.length, 5)
  assert.deepEqual(audit(copy).filter(i=>i.level==='error'), [])
})
test('Pilot requests stop before reaching cloud storage, the website importer or the paid model', async () => {
  const original = { document: global.document, location: global.location, indexedDB: global.indexedDB, fetch: global.fetch }
  let called = false
  try {
    global.document = {getElementById: () => null}
    global.location = {search:'?pilot=1', origin:'https://foldmark.columbia-software-solutions.workers.dev'}
    global.indexedDB = {open: () => ({})}
    global.fetch = async () => { called = true }
    const {api, pilot, teamHost} = await import('../studio/store.js?testPilot')
    assert.equal(pilot, true)
    assert.equal(teamHost, '')
    for (const route of ['plan','cloud','import','status','feedback'])
      await assert.rejects(api(route, {}), /Open Foldmark home/)
    assert.equal(called, false)
  } finally {
    for (const [k,v] of Object.entries(original)) {
      if (v === undefined) delete global[k]
      else global[k] = v
    }
  }
})
