import test from 'node:test'
import assert from 'node:assert/strict'
import { example } from '../studio/data.js'
import { block, schema } from '../studio/model.js'
import { audit } from '../studio/release.js'
import { practiceStep, prepareReview } from '../studio/sharing.js'
import { starter, addPage } from '../studio/templates.js'

test('Sample practice uses only the approved copy and supports repeated releases without network',()=>{
  const site=example()
  site.notes.push('Do not share')
  site.pages[0].sections.push(block('text',{title:'Not public',hidden:true}))
  function publish(state) {
    const p=prepareReview(site)
    const r=practiceStep(state,'share',p)
    assert.throws(()=>practiceStep(r,'publish',r))
    const a=practiceStep(r,'feedback',{reviewToken:r.reviewToken,decision:'approved',page:'Events',text:'Ready'})
    assert.throws(()=>practiceStep(a,'feedback',{reviewToken:r.reviewToken,decision:'changes'}))
    assert.throws(()=>practiceStep(a,'publish',{...a,revision:'another version'}))
    return practiceStep(a,'publish',a)
  }
  const current=publish({})
  assert.doesNotMatch(JSON.stringify(current),/Do not share|Not public/)
  assert.equal(current.reviewToken,null)
  site.pages[0].sections[0].title='Changed'
  const next=publish(current)
  assert.equal(next.liveToken,current.liveToken)
  assert.notEqual(next.liveRevision,current.liveRevision)
  assert.deepEqual(practiceStep(next,'rollback').live,current.live)
  assert.equal(practiceStep(next,'unpublish').live,null)
})
test('Nonprofit and business starters never guess signup, gift or appointment destinations',()=>{
  for (const kind of ['business','nonprofit']) {
    const site=schema.parse(starter('Example',kind))
    const errors=audit(site).filter(x=>x.level==='error')
    assert.ok(site.actions.length && site.actions.every(a=>!a.url && errors.some(x=>x.actionId===a.id)))
    site.actions.forEach(a=>a.url='https://example.org/registration')
    assert.deepEqual(audit(site).filter(x=>x.level==='error'),[])
    const page=addPage(site,'Directory')
    const list=site.collections.find(c=>c.id===page.sections[0].collection)
    assert.ok(list.search && list.fields.some(f=>f.label.includes('Spanish')))
  }
})
