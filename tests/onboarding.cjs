// Offline integration smoke for the compiled hosted Foldmark UI, with an in-memory
// SQLite database. The only browser-like runtime is jsdom, no remote requests.
// Usage: node tests/onboarding.cjs [path/to/built/index.html]
const {JSDOM,VirtualConsole}=require('jsdom')
const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path')
const main=fs.readFileSync(process.argv[2]||path.join(__dirname,'../pages-dist/index.html'),'utf8')
const workspace=require('../worker/foldmark-reader.mjs').default
const login=require('../worker/signin.mjs')
const db=require('../tests/d1.mjs').makeDB()
const prepare=db.prepare
db.prepare=sql=>{const q=prepare(sql);q.run=async()=> (await db.batch([q]))[0];return q}
const reviewer='reviewer@css.org', person='coordinator@garden.org', staff='coach@garden.org', other='outsider@forest.org', visitor='user@campus.edu'
const env={WORKSPACES:db,FOLDMARK_REVIEWERS:reviewer}
const origin='https://foldmark.columbia-software-solutions.workers.dev'
const virtual=[],errors=[],calls=[]
const {unzipSync}=require('fflate')
const hosted=require('../launch/site.js').default
const hostedEnv={DB:require('../tests/d1.mjs').makeDB()}
const host='garden-app.nonprofit.workers.dev'
const domain='garden.org'
let domainMoved=false,failOnce=false,attempts=0,located=0,verified=0
const livePage=async (at=host)=>{
  const response=await globalThis.fetch('https://'+at+'/')
  assert.equal(response.status,200)
  return response.text()
}
globalThis.fetch=async (url,opts)=>{
  const at=new URL(url)
  if(url==='https://foldmark-reader.columbia-software-solutions.workers.dev/api/locate'){
    assert.equal(opts.method,'POST');located++
    assert.ok(!opts.body.includes(hostedEnv.FOLDMARK_CODE))
    const res=await workspace.fetch(new Request(url,opts),env)
    assert.equal(res.status,200)
    return res
  }
  if(at.hostname===host || (domainMoved&&at.hostname===domain)){
    if(at.pathname==='/_foldmark/release'){
      assert.equal(at.hostname,host);assert.equal(opts.method,'POST');attempts++
      if(failOnce){failOnce=false;return new Response('temporarily unavailable',{status:503})}
    }
    if(at.pathname==='/foldmark-status.json')verified++
    const pending=[]
    const result=await hosted.fetch(new Request(url,opts),hostedEnv,{waitUntil:p=>pending.push(p)})
    await Promise.all(pending)
    return result
  }
  if(at.hostname===domain&&at.pathname==='/foldmark-status.json')return new Response('Old host',{status:404})
  assert.equal(url,'https://garden.org/')
  return new Response('<!doctype html><html><head><title>Garden community</title></head><body><main><h1>Garden community</h1><p>Join us every Saturday to learn about the neighborhood garden and how you can get involved in planting and enjoying fresh local produce.</p></main></body></html>',{headers:{'Content-Type':'text/html'}})
}
async function open(email){
  let url=origin+'/',proof
  if(email){
    proof=login.randomToken()
    const res=await login.default.fetch(new Request('https://foldmark-login.columbia-software-solutions.workers.dev/verify?challenge='+await login.digest(proof)),env,{access:{getIdentity:async()=>({email})}})
    url=res.headers.get('location')
    assert.ok(url.startsWith(origin+'/#ticket='))
  }
  const vc=new VirtualConsole()
  vc.on('jsdomError',e=>{errors.push(e.message.slice(0,250));console.error('DOM error',e.message.slice(0,180),e.cause?.stack?.slice(0,300))})
  vc.on('error',e=>{errors.push(String(e).slice(0,200));console.error('React error',String(e).slice(0,200))})
  const dom=new JSDOM(main,{url,runScripts:'dangerously',virtualConsole:vc,pretendToBeVisual:true,beforeParse(w){
    w.indexedDB={open(){const req={result:{transaction(){throw Error('Legacy draft storage unexpectedly used on hosted site')}}};queueMicrotask(()=>req.onsuccess());return req}}
    w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}})
    w.structuredClone=structuredClone;w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder
    w.HTMLElement.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{}
    w.ResizeObserver=class{observe(){} unobserve(){} disconnect(){}}
    w.IntersectionObserver=class{observe(){} unobserve(){} disconnect(){}}
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
    w.HTMLDialogElement.prototype.close=function(){this.open=false}
    if(proof)w.sessionStorage.setItem('foldmark-proof-v1',proof)
    w.fetch=async(url,opts)=>{
      assert.match(url,/^https:\/\/foldmark-reader\.columbia-software-solutions\.workers\.dev\/api\/(org|read)$/)
      const req=new Request(url,{method:opts.method,body:opts.body,headers:{...opts.headers,Origin:origin,'CF-Connecting-IP':'192.0.2.55'}})
      const response=await workspace.fetch(req,env)
      calls.push([email,JSON.parse(opts.body).action||'read',response.status])
      return response
    }
  }})
  virtual.push(dom)
  const w=dom.window,d=w.document,$=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)]
  const pause=ms=>new Promise(r=>setTimeout(r,ms))
  const button=(pattern,selector='button')=>all(selector).find(el=>{const text=el.getAttribute('aria-label')||el.textContent.trim();return pattern instanceof RegExp?pattern.test(text):text===pattern})
  const until=async(predicate,note='expected UI')=>{
    for(let i=0;i<100;i++){if(predicate())return;await pause(15)}
    throw Error('Missing '+note+' / '+all('h1,h2,button,[role=alert]').map(b=>b.getAttribute('aria-label')||b.textContent.trim()).join(' | ').slice(0,400))
  }
  const click=async(pattern,selector)=>{
    await until(()=>button(pattern,selector)&&!button(pattern,selector).disabled,pattern)
    button(pattern,selector).click();await pause(30)
  }
  const set=async (s,value)=>{
    const el=$(s);assert.ok(el,'Missing '+s)
    Object.getOwnPropertyDescriptor(el.constructor.prototype,'value').set.call(el,value)
    el.dispatchEvent(new w.Event('input',{bubbles:true}))
    el.dispatchEvent(new w.Event('change',{bubbles:true}))
    await pause(12)
  }
  if(email)await until(()=>button(/sign out/i),'signed-in state')
  return {w,d,$,all,until,click,button,set,pause}
}
async function run(){
  const landing=await open()
  await landing.until(()=>landing.button(/^Continue with email$/i) && !landing.button(/^Continue with email$/i).disabled,'nonprofit sign-in')
  assert.equal(calls.length,0)
  assert.equal(landing.all('h1').length,1)
  if (process.env.FM_INSPECT) console.log('Public controls',landing.all('button').map(b=>b.title||b.textContent.trim()))
  assert.match(landing.$('h1').textContent,/Edit the site your team already has/)
  assert.equal(landing.$('.fmDemo'),null)
  assert.equal(landing.all('.fmPaper li').length,3)
  await landing.click('Common questions')
  await landing.until(()=>landing.$('dialog[open] .fmAnswers'),'FAQ dialog')
  if(landing.$('.fmAnswers')){
    for(const link of landing.all('a[href^="#"]'))assert.ok(landing.$(link.getAttribute('href')),'Landing anchor has no target')
    const answers=landing.all('.fmAnswers details')
    assert.ok(answers.length>=3)
    for(const answer of answers){
      const summary=answer.querySelector('summary')
      summary.click();assert.ok(answer.open && answer.querySelector('p')?.textContent.trim())
      summary.click();assert.equal(answer.open,false)
    }
    console.log('PASS every in-page link resolves, and all '+answers.length+' FAQs open and close')
  }
  await landing.click('Close','dialog button')
  await landing.click('Try a sample edit')
  await landing.until(()=>landing.$('dialog[open] .fmDemo'),'optional sample')
  if(landing.$('.fmDemo')){
    const {button,$,w,set,pause,click}=landing
    const headingSelector='textarea[aria-label="Edit sample headline"]'
    const heading=$(headingSelector)
    const reset=button('Reset example')
    assert.ok(heading && reset && reset.disabled)
    const initial=heading.value
    await set(headingSelector,'Paint with us\nFriday')
    assert.equal(heading.value,'Paint with us\nFriday')
    assert.ok(!reset.disabled)
    const sheet=$('.fmSheet')
    sheet.getBoundingClientRect=()=>new w.DOMRect(0,0,480,320)
    const targetList=[['Move sample headline',$('.fmType')],['Move sample artwork',$('.fmArtwork')]]
    for(const [label,box] of targetList){
      const handle=button(label)
      const position=parseFloat(box.style.left)
      handle.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,shiftKey:true}))
      await pause(20)
      assert.equal(parseFloat(box.style.left),position+5)
      const top=parseFloat(box.style.top)
      handle.setPointerCapture=()=>{}
      for(const [type,clientY] of [['pointerdown',10],['pointermove',42],['lostpointercapture',42]]){
        const action=new w.MouseEvent(type,{clientX:20,clientY,button:0,bubbles:true})
        Object.defineProperty(action,'pointerId',{value:1})
        handle.dispatchEvent(action);await pause(15)
      }
      assert.equal(parseFloat(box.style.top),top+10)
    }
    await click('Reset example')
    assert.equal(heading.value,initial)
    assert.equal(reset.disabled,true)
    assert.equal(calls.length,0)
    console.log('PASS interactive sample poster, title editing, arrow keys, simulated pointer drags, reset, no network requests')
  }
  await landing.click('Close','dialog button')
  assert.equal(landing.$('dialog'),null)
  const campus=await open(visitor)
  assert.ok(campus.$('form'))
  assert.equal(campus.$('form input[type=checkbox]'),null)
  assert.equal(campus.button('Review requests'),undefined)
  console.log('PASS public page, signed-in staff application, and campus individual-only restriction')
  const member=await open(person)
  await member.set('form input[autocomplete=organization]','Garden Neighbors')
  await member.set('form input[autocomplete=url]','garden.org/private')
  await member.set('form textarea','Program coordinator')
  const team=member.$('form input[type=checkbox]');assert.ok(team); assert.equal(team.checked,false)
  team.click()
  await member.click(/^submit request/i)
  await member.until(()=>member.$('[role=alert]'),'invalid URL feedback')
  assert.equal(member.button('Open workspace'),undefined)
  await member.set('form input[autocomplete=url]','garden.org')
  await member.click(/^submit request/i)
  await member.until(()=>member.$('article')?.textContent.includes('Garden Neighbors'),'pending request')
  assert.equal(member.button('Open workspace'),undefined)
  await member.click(/^request access/i)
  await member.until(()=>member.$('dialog[open] form'),'subsequent request form')
  await member.click('Cancel','dialog button')
  assert.equal(member.$('dialog'),null)
  console.log('PASS invalid URL, form submission, pending state, additional request dialog')
  const css=await open(reviewer)
  await css.until(()=>css.button('Approve'),'reviewer queue')
  assert.ok(css.$('article').textContent.includes(person))
  await css.set('input[type=search]','xyz')
  assert.equal(css.button('Approve'),undefined)
  await css.set('input[type=search]','garden')
  await css.click('Approve')
  await css.until(()=>css.$('dialog[open]'),'approval dialog')
  const [useDomain,confirmed]=css.all('dialog input[type=checkbox]')
  const confirmButton=()=>css.button('Approve','dialog button')
  assert.equal(useDomain.checked,false)
  assert.ok(confirmButton().disabled)
  confirmed.click();await css.pause(15);assert.ok(!confirmButton().disabled)
  useDomain.click();await css.pause(15);assert.ok(confirmButton().disabled)
  confirmed.click()
  await css.click('Approve','dialog button')
  await css.until(()=>!css.$('dialog')&&!css.button('Approve'),'approval completed')
  await css.set('select[aria-label="Request status"]','approved')
  assert.ok(css.button('Pause access'))
  console.log('PASS review search, per-address default, team opt-in, explicit confirmation, status filter')
  await member.click('Refresh')
  await member.until(()=>member.button('Open workspace'),'approved membership')
  const coworker=await open(staff)
  await coworker.click('Open workspace')
  await coworker.until(()=>coworker.$('iframe[title="Editable website"]'),'workspace editor')
  const frame=coworker.$('iframe[title="Editable website"]')
  assert.equal(frame.getAttribute('sandbox'),'allow-same-origin')
  assert.match(frame.getAttribute('srcdoc'),/Garden community/)
  // jsdom has no layout engine or srcdoc navigation. Provide a synthetic child
  // document, never execute page scripts, and assign the one heading a test rect.
  if(frame.contentDocument.URL!=='about:srcdoc'){
    const child=new JSDOM(frame.getAttribute('srcdoc'),{url:'about:srcdoc',pretendToBeVisual:true})
    virtual.push(child)
    const w=child.window
    w.HTMLElement.prototype.scrollIntoView=()=>{}
    w.document.querySelector('h1').getBoundingClientRect=()=>new w.DOMRect(40,40,410,52)
    Object.defineProperty(frame,'contentDocument',{value:w.document})
    await coworker.pause(12)
    frame.dispatchEvent(new coworker.w.Event('load'))
  }
  await coworker.click('Edit heading')
  await coworker.until(()=>coworker.$('textarea[aria-label=Text]'),'heading inspector')
  await coworker.set('textarea[aria-label=Text]','Community garden for all')
  await coworker.click('Save for team')
  await coworker.until(()=>coworker.$('.origTopActions').textContent.includes('Saved for team'),'team save')
  // Exercise the compiled staging dialog against the actual Worker + SQLite.
  const {click,until,$,w}=coworker
  let launched, copied
  const viewer='https://foldmark-preview.columbia-software-solutions.workers.dev'
  const readPreview=async (link,expected=200)=>{
    const u=new URL(link), q=new URLSearchParams(u.hash.slice(1))
    assert.equal(u.origin,viewer)
    assert.equal(u.pathname,'/')
    assert.equal(u.search,'')
    const payload={id:q.get('site'),token:q.get('guest')||q.get('pass'),guest:q.has('guest')}
    const response=await workspace.fetch(new Request('https://foldmark-reader.columbia-software-solutions.workers.dev/api/preview',{
      method:'POST',body:JSON.stringify(payload),headers:{Origin:viewer,'Content-Type':'application/json','X-Foldmark':'preview','CF-Connecting-IP':'192.0.2.60'}
    }),env)
    assert.equal(response.status,expected)
    const data=await response.json()
    if(expected===200)return data.project.pages[0].html
    assert.ok(!data.project)
  }
  const closeDialog=()=>click('Close','dialog button')
  const expand=async pattern=>{
    const summary=coworker.button(pattern,'dialog summary')
    assert.ok(summary,String(pattern))
    if(!summary.parentElement.open){summary.click();await coworker.pause(12)}
  }
  await click('Staging')
  await click('Publish to staging')
  await until(()=>$('input[aria-label="Team link"]'),'ready team URL')
  const teamUrl=$('input[aria-label="Team link"]').value
  await readPreview(teamUrl,403)
  Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async link=>{copied=link}}})
  await click('Copy team link');assert.equal(copied,teamUrl)
  w.open=()=>null
  await click('Open staging site')
  assert.match($('dialog [role=alert]').textContent,/pop-ups/i)
  w.open=()=>({opener:w,document:{body:{}},location:{replace:href=>launched=href}})
  await click('Open staging site')
  await until(()=>!!launched,'private staging popup handoff')
  assert.match(await readPreview(launched),/Community garden for all/)
  // The named applicant and their coworker are both approved. Only the
  // applicant can connect hosting, and only selected publishers can release.
  await closeDialog()
  await click('Live site')
  await until(()=>$('dialog')?.textContent.includes('Hosting isn’t connected'),'unconnected staff')
  assert.equal(coworker.button('Generate build key'),undefined)
  assert.equal(coworker.button('Connect your website'),undefined)
  await closeDialog()
  await member.click('Open workspace')
  await member.until(()=>member.$('iframe[title="Editable website"]'),'owner workspace')
  const ownerFrame=member.$('iframe[title="Editable website"]')
  if(ownerFrame.contentDocument.URL!=='about:srcdoc'){
    const child=new JSDOM(ownerFrame.getAttribute('srcdoc'),{url:'about:srcdoc',pretendToBeVisual:true})
    virtual.push(child)
    child.window.HTMLElement.prototype.scrollIntoView=()=>{}
    child.window.document.querySelector('h1').getBoundingClientRect=()=>new child.window.DOMRect(40,40,410,52)
    Object.defineProperty(ownerFrame,'contentDocument',{value:child.window.document})
    await member.pause(12)
    ownerFrame.dispatchEvent(new member.w.Event('load'))
  }
  await member.click('Live site')
  const m=member
  let downloaded,archiveName
  function downloadSink(w){
    w.Blob=Blob
    w.URL.createObjectURL=blob=>{downloaded=blob;return 'blob:mock'}
    w.URL.revokeObjectURL=()=>{}
    w.HTMLAnchorElement.prototype.click=function(){archiveName=this.download}
  }
  downloadSink(m.w);downloadSink(w)
  const siteId=new URLSearchParams(new URL(teamUrl).hash.slice(1)).get('site')
  let secret
  Object.defineProperty(m.w.navigator,'clipboard',{value:{writeText:async code=>{secret=code}}})
  await m.click('Connect your website')
  await m.click('Copy setup code')
  assert.ok(secret.startsWith(siteId+'.')&&/^[a-f0-9]{64}$/.test(secret.split('.')[1]))
  const deploy=m.$('dialog a.btn.primary')
  assert.equal(new URL(deploy.href).origin,'https://deploy.workers.cloudflare.com')
  assert.equal(new URL(deploy.href).searchParams.get('url'),'https://github.com/etzhang24/foldmark/tree/main/launch')
  assert.ok(!deploy.href.includes(secret))
  assert.equal(deploy.target,'_blank')
  assert.ok(deploy.rel.includes('noreferrer'))
  // Simulate Cloudflare provisioning a new account-owned Worker + its own D1.
  hostedEnv.FOLDMARK_CODE=secret
  const welcome=await livePage()
  assert.match(welcome,/Return to Foldmark/);assert.ok(welcome.includes(host));assert.ok(!welcome.includes(secret))
  assert.equal(located,1)
  m.w.dispatchEvent(new m.w.Event('focus'))
  await m.until(()=>m.button('Connect this address'),'auto-detected new website')
  assert.ok(m.$('dialog').textContent.includes(host))
  assert.equal(attempts,0)
  await m.click('Let teammates publish too','dialog summary')
  await m.set('dialog form textarea',staff)
  await m.click('Connect this address')
  await m.until(()=>m.button(/^Prepare version/),'verified website connection')
  assert.ok(!m.$('[aria-label="Setup code"]'))
  assert.ok(verified>=1)
  assert.equal(attempts,0)
  await m.click('Hosting and publishers','dialog summary')
  await m.click('Edit publishers')
  assert.equal(m.$('dialog form textarea').value,staff)
  await m.click('Save publishers')
  await m.until(()=>m.button(/^Prepare version/),'publisher permissions saved')
  await m.click('Close','dialog button')
  await m.click('Home')
  await m.until(()=>m.button('Open workspace'),'owner returned home')
  console.log('PASS owner-only connection, copy setup code, isolated Worker + D1, signed discovery and verification, delegated publisher')
  let firstHtml
  async function prepareAndPublish(version, heading){
    await click('Live site')
    assert.ok(!coworker.button('Edit publishers'))
    await click('Prepare version '+version+' for publishing')
    await until(()=>coworker.button('Publish to live site'),'prepared release')
    assert.ok(coworker.button('Publish to live site').disabled)
    assert.ok($('dialog').textContent.includes(host))
    await click('Download this release')
    assert.equal(archiveName,'Foldmark-site.zip')
    const backup=Buffer.from(await downloaded.arrayBuffer())
    const archiveHtml=Buffer.from(unzipSync(backup)['index.html']).toString()
    const marker='<meta name="robots" content="noindex,nofollow">'
    assert.ok(archiveHtml.includes(marker))
    const html=archiveHtml.replace(marker,'')
    assert.ok(html.includes(heading))
    if(version===1)firstHtml=html
    const priorCount=attempts
    if(version===3)failOnce=true
    $('dialog input[type=checkbox]').click()
    await click('Publish to live site')
    await until(()=>attempts===priorCount+1,'sent to owner Worker')
    if(version===3){
      await until(()=>coworker.button('Retry publishing'),'failed transfer recovery')
      assert.equal(await livePage(),firstHtml)
      await click('Retry publishing');await click('Retry publishing')
      await until(()=>attempts===priorCount+2,'retry received')
    }
    await until(()=>$('dialog').textContent.includes('Version '+version+' is live.'),'release confirmed')
    assert.equal(await livePage(),html)
    assert.ok(!html.includes(secret))
    assert.equal(coworker.button('Retry publishing'),undefined)
    if(!domainMoved){
      await expand('Connect your own domain')
      assert.ok($('dialog').textContent.includes(domain))
      assert.equal($('dialog a[href^="https://dash.cloudflare.com/"]').href,
        'https://dash.cloudflare.com/?to=/:account/workers/services/view/garden-app/production/domains')
      await click('Check domain')
      await until(()=>$('dialog').textContent.includes('isn’t showing'),'old site still present')
      domainMoved=true
      await click('Check domain')
    }
    await until(()=>$('dialog').textContent.includes('Connected domain'),'domain confirmation')
    assert.equal(await livePage(domain),html)
    await closeDialog()
    console.log('PASS verified staging v'+version+', release ZIP minus preview noindex matches HTML on Worker and custom domain byte-for-byte')
  }
  await prepareAndPublish(1,'Community garden for all')
  await click('Staging')
  await until(()=>!!$('input[aria-label="Team link"]'),'reopened staging')
  await expand(/^Guest access/)
  await click('Create guest link');await click('Cancel')
  assert.equal(calls.filter(c=>c[1]==='stageGuest').length,0)
  await expand(/^Guest access/)
  await click('Create guest link');await click('Create 7-day link')
  await until(()=>$('input[aria-label="Guest link"]'),'guest link issued')
  await click('Copy guest link')
  const firstGuest=copied
  assert.match(await readPreview(firstGuest),/Community garden for all/)
  await closeDialog();await click('Staging')
  await until(()=>coworker.button('Revoke guest link'),'active guest management')
  assert.equal($('input[aria-label="Guest link"]'),null)
  await click('Revoke guest link');await click('Revoke link')
  await readPreview(firstGuest,403)
  await expand(/^Guest access/)
  await click('Create guest link');await click('Create 7-day link')
  await until(()=>$('input[aria-label="Guest link"]'),'replacement guest link')
  const secondGuest=$('input[aria-label="Guest link"]').value
  assert.notEqual(firstGuest,secondGuest)
  await closeDialog()
  console.log('PASS staging publication, private team pass, blocked popups, guest confirmation, one-time display and revocation')
  await click('Edit heading')
  await coworker.set('textarea[aria-label=Text]','New community garden hours')
  await click('Save for team')
  assert.match(await readPreview(secondGuest),/Community garden for all/)
  assert.match(await readPreview(launched),/Community garden for all/)
  await coworker.set('textarea[aria-label=Text]','New community garden hours and events')
  await click('Staging')
  await click('Update staging')
  assert.match($('dialog').textContent,/guest link will stop working/)
  await click('Update staging')
  await until(()=>$('input[aria-label="Team link"]'),'updated team link')
  assert.equal($('input[aria-label="Team link"]').value,teamUrl)
  await readPreview(secondGuest,403)
  assert.match(await readPreview(launched),/New community garden hours and events/)
  await closeDialog()
  await prepareAndPublish(3,'New community garden hours and events')
  await click('Live site')
  await expand(/^Restore a previous release/)
  await click('Restore version 1')
  await click('Restore live version')
  await until(()=>$('dialog').textContent.includes('Version 1 is live.'),'rollback verified')
  assert.ok($('dialog').textContent.includes('Connected domain'),'no reconnect prompt after rollback')
  assert.equal(await livePage(),firstHtml)
  assert.equal(await livePage(domain),firstHtml)
  assert.equal(attempts,4)
  await closeDialog()
  console.log('PASS confirmation required, failed transfer kept prior site live, retry succeeded and verified production rollback')
  await click('Staging')
  await until(()=>!!$('input[aria-label="Team link"]'),'reopened staging')
  await expand(/^Version history/)
  await click('Restore');await click('Restore to staging')
  await until(()=>$('input[aria-label="Team link"]'),'restored version')
  assert.match(await readPreview(launched),/Community garden for all/)
  await click('Turn off staging');await click('Turn off staging')
  await until(()=>coworker.button('Publish to staging'),'staging off')
  await readPreview(launched,403)
  await closeDialog()
  console.log('PASS isolated drafts, save before staging update, automatic guest revocation, stable team link, rollback and stop')
  await coworker.click('Phone')
  assert.ok(coworker.$('.origBoard.phone'))
  await coworker.click('Preview')
  await coworker.click('Full screen')
  assert.ok(coworker.$('.layoutEditor.fullPreview'))
  await coworker.click('Back to preview')
  await coworker.click('Edit')
  await coworker.click(/^Pages/)
  assert.ok(coworker.$('.origPanel'))
  await coworker.click('Close panel')
  console.log('PASS synthetic iframe, heading inspector, save, phone preview, full screen, pages panel')
  await coworker.click('Export')
  await coworker.until(()=>coworker.$('dialog[open]'),'export dialog')
  assert.ok(coworker.button('Download editable copy'));assert.ok(coworker.button('Download website ZIP'))
  downloaded=null
  await coworker.click('Download editable copy')
  assert.match(archiveName,/-editable\.html$/)
  assert.ok(downloaded && downloaded.size>500)
  assert.ok(!(await downloaded.text()).includes(secret))
  await coworker.click('Keep editing')
  await coworker.click('Export')
  downloaded=null
  await coworker.click('Download website ZIP')
  await until(()=>!!downloaded,'actual public website export')
  assert.equal(archiveName,'Foldmark-site.zip')
  assert.ok(Buffer.from(unzipSync(Buffer.from(await downloaded.arrayBuffer()))['index.html']).toString().includes('New community garden hours and events'))
  console.log('PASS editable HTML download and independent website ZIP export')
  await coworker.click('Home')
  await coworker.until(()=>coworker.button('Open workspace'),'back to workspace after home')
  await member.click('Open workspace')
  await member.until(()=>member.$('iframe[title="Editable website"]'),'reopened saved draft')
  assert.match(member.$('iframe[title="Editable website"]').getAttribute('srcdoc'),/New community garden hours and events/)
  await member.click('Home')
  await member.until(()=>member.button('Open workspace'),'return from saved draft')
  const outside=await open(other)
  assert.equal(outside.button('Open workspace'),undefined)
  console.log('PASS team workspace, isolated imported HTML, export menu, return Home, unrelated organization isolation')
  await css.click('Pause access')
  await css.click('Pause access','dialog button')
  await css.until(()=>!css.$('dialog')&&!css.button('Pause access'),'paused access')
  await member.click('Refresh')
  await member.until(()=>!member.button('Open workspace'),'access withdrawn')
  await css.set('select[aria-label="Request status"]','suspended')
  await css.click('Restore access')
  assert.equal(css.all('dialog input[type=checkbox]').length,1)
  css.$('dialog input[type=checkbox]').click()
  await css.click('Restore access','dialog button')
  await css.until(()=>!css.$('dialog')&&!css.button('Restore access'),'restored access')
  await css.click('My websites')
  assert.equal(css.button('Open workspace'),undefined)
  await member.click('Refresh')
  await member.until(()=>member.button('Open workspace'),'access restored')
  console.log('PASS pause and restore and reviewer separation')
  assert.deepEqual(calls.filter(c=>c[2]>=400),[[person,'apply',400]])
  delete hostedEnv.FOLDMARK_CODE
  assert.equal(await livePage(domain),firstHtml)
  console.log('PASS independent serving after publishing credential removed, '+verified+' signed status checks')
  assert.deepEqual(errors,[])
  console.log('PASS '+calls.length+' local Worker requests, '+virtual.length+' jsdom documents, no React errors')
}
run().catch(e=>{console.error(e.stack.slice(0,900));console.error(calls.slice(-5));process.exitCode=1}).finally(()=>{
  for(const d of virtual)d.window.close()
  db.close();hostedEnv.DB.close()
})
