import test from 'node:test'
import assert from 'node:assert/strict'
import { importFiles } from '../studio/import.js'
import { example } from '../studio/data.js'
import { audit } from '../studio/release.js'
import { plan } from '../studio/planner.js'

function editorFile(data, complete = true) {
  const body =
    '<script id="initial-site" type="application/json" data-key="1234-5678">' +
    data +
    (complete ? '</script><script>throw new Error("do not run")</script>' : '')
  return new File([body], 'Foldmark-editor.html', { type: 'text/html' })
}
test('A downloaded editor restores the approved search, current headline and all five pages', async () => {
  const initial = example()
  initial.pages[0].sections[0].title = 'Grow with us <today> & tomorrow.'
  const { site } = plan(initial, initial.pages[0].id, undefined, 'Make Programs searchable')
  const file = editorFile(JSON.stringify(site).replaceAll('<', '\\u003c'))
  const restored = await importFiles([file])
  assert.equal(restored.pages.length, 5)
  assert.equal(restored.collections[0].search, true)
  assert.equal(restored.pages[0].sections[0].title, 'Grow with us <today> & tomorrow.')
  assert.equal(audit(restored).filter((x) => x.level === 'error').length, 0)
  assert.equal(
    restored.pages.filter((p) =>
      p.sections.some((s) => s.collection === restored.collections[0].id),
    ).length,
    2,
  )
})
test('Reject incomplete, malformed or invalid editor copies before replacing a project', async () => {
  await assert.rejects(importFiles([editorFile('{"name":"example"', false)]), /incomplete/)
  await assert.rejects(importFiles([editorFile('abc')]), /damaged/)
  await assert.rejects(importFiles([editorFile('{}')]), /missing fields/)
})
