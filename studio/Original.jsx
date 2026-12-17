import React, {useCallback, useEffect, useRef, useState} from 'react'
import {Logo,I,Btn,Modal} from './ui.jsx'
import {local,client,updateLayout} from './store.js'
import {readPicture,saveFile} from './data.js'
import {OriginalInspector} from './OriginalInspector.jsx'
import {attachCanvas,canvasItems} from './canvasEdit.js'
import {preparePage} from './preserve.js'
import {downloadPages} from './preserveExport.js'
import {checkLayout,watchHeader} from './layoutCheck.js'
import {host,readLayout,restoreLayout,readCopy,pageKey,addPages,editableLayout,pageLimit,captureDocument,choices} from './layoutProject.js'
import styles from './original.css'
import {orgAPI} from './workspace.js'
import {Staging} from './Staging.jsx'
import {Delivery} from './Delivery.jsx'

const embedded = document.getElementById('foldmark-layout')
const layoutId = project => 'layout-' + project.id
const projectName = url => client?.name || host(url)
const errorText = e => String(e.message || 'Please try another page.').slice(0,300)
const newProject = page => ({format:'foldmark-layout-1',pages:[page]})
const busyLabel = 'Reading the page and preparing its layout…'
function Mark({home}) {
  return <button type="button" className="mark" onClick={home} aria-label="Foldmark home"><Logo/><b>Foldmark</b></button>
}
function Intro({open}) {
  const [address,url] = useState(client?.url || ''), [history,list]=useState([]), [busy,status]=useState(''), [problem,report]=useState('')
  const [removing,remove]=useState(null)
  async function removeDraft(){
    try {list(await updateLayout(removing,null))}
    catch {report('Unable to remove the draft from this browser.')}
    remove(null)
  }
  const picker=useRef(), current=useRef(), [render,interactive]=useState(false)
  useEffect(()=>{
    document.title = (client?client.name:'Edit your website') + ' · Foldmark'
    local('layout-list').then(entries=>list(entries || [])).catch(()=>{})
    return ()=>current.current?.abort()
  },[])
  const launch=async(work,label=busyLabel)=>{
    current.current?.abort()
    const task=current.current=new AbortController()
    report(''); status(label)
    try {
      const data=await work(task.signal)
      if (client && pageKey(data.pages[0].url)!==pageKey(client.url)) throw Error('Check this site’s new address with the person who invited you.')
      if (!task.signal.aborted) open({...data,id:data.id || crypto.randomUUID()})
    } catch(e) { if(!task.signal.aborted) report(errorText(e)) }
    finally { if(!task.signal.aborted) status('') }
  }
  function restore(item) {
    launch(async()=>{
      const stored=await local(layoutId(item))
      return {...restoreLayout(stored,client),id:item.id}
    },'Opening your draft…')
  }
  function start(e) {
    e.preventDefault()
    if(!busy && address.trim()) launch(async signal=>newProject(await readLayout(address,{signal,render})),render?'Rendering the page in a separate browser…':busyLabel)
  }
  const copy=()=>picker.current.click()
  const old=client?'?site='+client.slug+'&sections=1':'?studio=1'
  return <div className="originalHome"><div className="origWrap">
    <header><span className="brand"><Mark home={()=>location.assign(location.pathname)}/></span>
      <span>Columbia Software Solutions</span></header>
    <main>
      <section className="origStart">
        <span className="origKicker"><i/>{client?client.name:'Visual website editor'}</span>
        <h1>{client?'Try an update on your homepage.':'Edit the site you already have.'}</h1>
        <p>{client?'Import your public homepage, change a heading and check it on a phone. Your live site stays as it is.':'Bring your website into an editable draft. Click to change text, move a photo or add a page. Your live site stays as it is.'}</p>
        <form onSubmit={start}>
          <label htmlFor="fmPublic">Website address</label>
          <div className="origURL"><I n="link" size={20}/>
            <input type="text" id="fmPublic" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              placeholder="yourorganization.org" value={address} disabled={!!busy} readOnly={!!client} onChange={e=>url(e.target.value)}/>
            <button type="submit" className="btn primary" disabled={!!busy||!address.trim()}>{client?'Import homepage':'Import website'}<I n="arrow"/></button>
          </div>
          {busy?<div className="origWait" role="status"><i/>{busy}<Btn onClick={()=>{current.current?.abort();status('')}}>Cancel</Btn></div>:
          <div className="origNote">{client?'About five minutes · No sign-in required':'Use a public page you’re authorized to edit. Leave out private links.'}</div>}
          {problem && <div className="origProblem" role="alert">{problem}</div>}
          {!client && <label className="origToggle"><input type="checkbox" checked={render} disabled={!!busy} onChange={e=>interactive(e.target.checked)}/>Render JavaScript first for dynamic pages</label>}
        </form>
        <div className="origWays">
          <Btn onClick={copy} i="folder" disabled={!!busy}>Open saved copy</Btn>
          {!client && <a href={old}><I n="plus"/>Start with the section editor</a>}
          {client && <a href={old}>Earlier drafts</a>}
          <input hidden type="file" ref={picker} accept=".htm,.html" onChange={e=>{
            const file=e.target.files?.[0];e.target.value=''
            if(file) launch(()=>readCopy(file,client,address),'Checking your saved copy…')
          }}/>
        </div>
      </section>
      <section className="origSide">
        {history.length>0?<><h2>{client?'Pick up where you left off':'Recent drafts'}</h2>
          <div className="origHistory">{history.map((item,i)=><div key={item.id}><button disabled={!!busy} onClick={()=>restore(item)}>
            <I n="pages" size={21}/><span><b>{client&&!i?'Resume draft':item.name}</b><small>{item.count} {item.count===1?'page':'pages'} · {new Date(item.time).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</small></span><I n="arrow"/>
          </button><button className="origForget" aria-label={'Remove draft for '+item.name} disabled={!!busy} onClick={()=>remove(item)}><I n="trash"/></button></div>)}</div></>:<>
          <div className="origSketch" aria-hidden="true"><div className="miniWindow"><div><i/><i/><i/></div><section><span/><span/><span/><span/><em/></section></div>
          <div className="miniSelection">Your headline</div><svg width="36" height="42" viewBox="0 0 36 42"><path d="M2 1L33 22 20 24 16 39Z" fill="#284ded" stroke="#fff" strokeWidth="2"/></svg></div>
          <h2>Start with a copy.</h2><p>Foldmark keeps the page’s layout and styles where it can. Some embeds, fonts and images may look different. Forms and payments stay off.</p>
        </>}
        <small>Drafts save in this browser profile. Use public information only. Images and styles may load from the original site.</small>
      </section>
    </main>
    {removing&&<Modal title="Remove this draft?" close={()=>remove(null)}>
      <p>This removes the saved copy of {removing.name} from this browser. Your live site and downloaded files stay as they are.</p>
      <Btn className="border full" onClick={()=>remove(null)}>Cancel</Btn>
      <Btn className="danger full" onClick={removeDraft}>Remove draft</Btn>
    </Modal>}
    <footer><span>Foldmark</span><span>Changes stay in your draft until you export it.</span></footer>
  </div></div>
}

export function OriginalApp() {
  const [first]=useState(()=>{
    if(!embedded) return {}
    try {return {data:{...restoreLayout(JSON.parse(embedded.textContent)),id:crypto.randomUUID()}}}
    catch {return {error:true}}
  })
  const [project,open]=useState(first.data)
  return <><style>{styles}</style>{first.error?<p role="alert">This file is incomplete. Please open the original download.</p>:
    !project?<Intro open={open}/>:<Editor initial={project} home={()=>open(null)}/>}</>
}

function ElementList({doc,choose}) {
  const [list]=useState(()=>canvasItems(doc))
  const [search,setSearch]=useState(''), [type,setType]=useState('All'), [hidden,includeHidden]=useState(false)
  const [limit,more]=useState(75)
  const query=search.trim().toLowerCase()
  const shown=list.filter(item=>(hidden || !item.hidden) &&
    (type==='All' || (type==='Images' ? item.picture : type==='Links' ? ['Button','Link'].includes(item.kind) : item.kind==='Heading')) &&
    (item.kind+' '+item.label).toLowerCase().includes(query))
  return <div className="origPages origElements">
    <input type="search" aria-label="Find text or images" autoFocus placeholder="Find text or images" value={search} onChange={e=>setSearch(e.target.value)}/>
    <div className="row">{['All','Headings','Images','Links'].map(k=><Btn key={k} className={type===k?'isActive':''} aria-pressed={type===k} onClick={()=>setType(k)}>{k}</Btn>)}</div>
    <label><input type="checkbox" checked={hidden} onChange={e=>includeHidden(e.target.checked)}/>Include hidden items</label>
    {!shown.length && <p>No matches. Try a shorter word or include hidden items.</p>}
    {shown.slice(0,limit).map(({el,label,kind,picture,hidden},i)=><button key={i} onClick={()=>choose(el,hidden)}>
      <I n={picture?'photo':kind==='Link'?'link':kind==='Section'?'collection':'text'}/><span><small>{kind}{hidden?' · Hidden':''}</small>{label.length>74?label.slice(0,72)+'…':label}</span>
    </button>)}
    {shown.length>limit && <Btn className="border" onClick={()=>more(limit+75)}>Show more</Btn>}
  </div>
}

export function WorkspaceEditor({initial,home,workspace}) {
  return <><style>{styles}</style><Editor initial={initial} home={home} workspace={workspace}/></>
}

function Editor({initial,home,workspace}) {
  const version=useRef(workspace?.version||0), changed=useRef(0), last=useRef(0)
  const copying=useRef(), [saving,sending]=useState(false), [failure,saveError]=useState('')
  const [replacement,setReplacement]=useState(null)
  const saveLabel=()=>version.current?'Saved for team':'New copy'
  async function saveDraft(){
    if(saving||!workspace)throw Error('Please wait for the current save.')
    flush()
    const count=changed.current
    sending(true);stored('Saving…')
    try {
      const clean={format:'foldmark-layout-1',pages:safePages().map(({url,html,rendered})=>({url,html,rendered:!!rendered}))}
      const result=await orgAPI('save',{id:workspace.id,version:version.current,project:clean})
      version.current=result.version;last.current=count
      stored(changed.current===count?'Saved for team':'Unsaved edits')
      return result.version
    }catch(e){
      stored('Unsaved edits')
      throw e
    }finally{sending(false)}
  }
  async function share(){
    if(saving||!workspace)return
    try {
      await saveDraft()
      notify(changed.current===last.current?'Saved for your team. Staging and your live site are unchanged.':'Save again to include your latest changes.')
    } catch(e){saveError(e.message);popup('saveProblem')}
  }
  async function saveForStage(){
    const savedVersion=await saveDraft()
    if(changed.current!==last.current)throw Error('More edits came in while saving. Try again to include them.')
    return savedVersion
  }
  async function pickCopy(input){
    const item=input.files?.[0];input.value=''
    if(!item)return
    try{
      const draft=await readCopy(item,workspace,workspace.url)
      setReplacement(draft);popup('replaceCopy')
    }catch(e){saveError(e.message);popup('saveProblem')}
  }
  function useCopy(){
    const replacementPages=replacement.pages
    flush();undo.current=[];redo.current=[]
    project.current.pages=replacementPages
    source.current=replacementPages.map(p=>p.html);shifts.current={}
    original(false);view(false);expand(false);show('');queue([]);filter('');failed([])
    setReplacement(null);popup('');repaint(0);write()
  }
  const project=useRef(initial), frame=useRef(), active=useRef(), bind=useRef(), file=useRef(), savedTimer=useRef(), messageTimer=useRef()
  const [page,go]=useState(0), [display,displaying]=useState({html:initial.pages[0].html,seq:0}), [ready,setReady]=useState(false)
  const [full,expand]=useState(false)
  const [width,resize]=useState('desktop'), [preview,view]=useState(false), [selected,select]=useState(null)
  const [panel,show]=useState(''),[modal,popup]=useState(''), [saved,stored]=useState('Saving…'), [hint,message]=useState('')
  const [check,checked]=useState(null),[busy,status]=useState(''),[missed,failed]=useState([]), [queued,queue]=useState([])
  const [find,filter]=useState(''),[before,original]=useState(false), [,tick]=useState(0)
  const undo=useRef([]),redo=useRef([]),pending=useRef(false),stack=useRef(Promise.resolve()),source=useRef(initial.pages.map(p=>p.html))
  const current=project.current.pages[page], pages=project.current.pages
  const available=choices(pages), dirty=useRef(false), selectedRef=useRef(null), job=useRef(), shifts=useRef({}), desired=useRef(client?.target)
  const changeRef=useRef(), undoRef=useRef(), linkRef=useRef(),flushRef=useRef()
  const notify=useCallback(text=>{message(text);clearTimeout(messageTimer.current);messageTimer.current=setTimeout(()=>message(''),4800)},[])
  const mark=()=>tick(n=>n+1)
  const write=(modified=true)=>{
    if(workspace){
      if(modified) changed.current++
      stored(last.current===changed.current?saveLabel():'Unsaved edits')
      return
    }
    const data={...project.current,pages:[...project.current.pages]}
    const item={id:data.id,name:projectName(data.pages[0].url),count:data.pages.length,time:Date.now()}
    stored('Saving…')
    stack.current=stack.current.then(async()=>{
      await updateLayout(item,data)
      stored('Saved locally')
      return true
    }).catch(()=>{stored('Download to save');return false})
    return stack.current
  }
  function remember(entry,history=undo.current) {
    history.push(entry)
    let budget=20000000
    for(let i=history.length-1;i>=0;i--) if((budget-=history[i].html.length)<0 || history.length-i>32){history.splice(0,i+1);break}
  }
  function flush() {
    clearTimeout(savedTimer.current)
    if (!pending.current || !active.current) return
    pending.current=false
    const rec=project.current.pages[page],html=captureDocument(active.current)
    if(html===rec.html){dirty.current=false;stored(workspace?(changed.current!==last.current?'Unsaved edits':saveLabel()):'Saved locally');return}
    if(html.length>8000000||html.length+project.current.pages.reduce((n,p,i)=>i===page?n:n+p.html.length,0)>30000000){dirty.current=false;stored('Draft unchanged');notify('This page is too large to save. Undo the last change or use a smaller photo.');repaint(page);return}
    if(dirty.current){remember({page,html:rec.html});redo.current=[]}
    const modified=dirty.current
    dirty.current=false
    project.current.pages[page]={...rec,html}
    write(modified);mark()
  }
  function commit() {
    if (!active.current || before || preview) return
    if(selectedRef.current?.hasAttribute('data-fm-canvas-edit') && selectedRef.current.textContent.trim())
      desired.current=selectedRef.current.textContent.trim()
    if(client && page===0 && selectedRef.current && selectedRef.current.hasAttribute('data-fm-canvas-edit') &&
      selectedRef.current.closest('h1,h2,h3,h4,h5,h6') && !active.current.querySelector('[data-foldmark-task]'))
      selectedRef.current.setAttribute('data-foldmark-task','heading')
    pending.current=true;dirty.current=true;stored('Saving…')
    clearTimeout(savedTimer.current)
    savedTimer.current=setTimeout(flush,320)
    mark()
  }
  flushRef.current=flush
  changeRef.current=commit
  function repaint(index,html=project.current.pages[index].html) {
    if (active.current?.defaultView) shifts.current[page]=active.current.defaultView.scrollY
    active.current=null;setReady(false);select(null);selectedRef.current=null;checked(null)
    go(index)
    displaying(old=>({html,seq:old.seq+1}))
  }
  function rewind(reverse=false) {
    flush()
    const a=reverse?redo.current:undo.current,b=reverse?undo.current:redo.current
    const entry=a.pop()
    if(!entry)return
    const p=project.current.pages[entry.page]
    remember({page:entry.page,html:p.html},b)
    project.current.pages[entry.page]={...p,html:entry.html}
    repaint(entry.page);show('');write()
  }
  undoRef.current=rewind
  function changePage(index) {
    flush();original(false);show('');popup('');repaint(index)
  }
  linkRef.current=raw=>{
    try {
      const target=new URL(raw,current.url)
      if(!/^https?:$/.test(target.protocol))return notify('Contact links are off in this preview.')
      const index=pages.findIndex(p=>pageKey(p.url)===pageKey(target.href))
      if(index===page && target.hash)active.current?.getElementById(decodeURIComponent(target.hash.slice(1)))?.scrollIntoView()
      else if(index>=0)changePage(index)
      else notify(sameTarget(target.href)?'Import this page from Pages to preview it.':'External links are off in preview.')
    }catch{notify('This destination needs review.')}
  }
  function sameTarget(url){return host(url)===host(current.url)}
  function choose(el){
    selectedRef.current=el;select(el)
    if(el && window.innerWidth>800)show('style')
    else if(!el)show(prev=>prev==='style'?'':prev)
    mark()
  }

  useEffect(()=>{
    document.title=projectName(initial.pages[0].url)+' · Foldmark'
    write(false)
    const beforeUnload=e=>{
      if(workspace && (pending.current || changed.current!==last.current)){
        e.preventDefault();e.returnValue=''
      }
    }
    window.addEventListener('beforeunload',beforeUnload)
    const save=()=>{if(document.hidden)flushRef.current()}
    document.addEventListener('visibilitychange',save)
    return ()=>{clearTimeout(messageTimer.current);clearTimeout(savedTimer.current);job.current?.abort();window.removeEventListener('beforeunload',beforeUnload);document.removeEventListener('visibilitychange',save)}
  },[])
  useEffect(()=>{
    const save=()=>flush()
    window.addEventListener('pagehide',save)
    const onKey=e=>{
      if(e.target.closest('input,textarea,select')||modal)return
      if(e.key==='Escape'){if(full)expand(false);else if(preview)togglePreview(false);else {show('');bind.current?.clear()}}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!preview) {e.preventDefault();rewind(e.shiftKey)}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(workspace)share();else download()}
    }
    window.addEventListener('keydown',onKey)
    return ()=>{window.removeEventListener('pagehide',save);window.removeEventListener('keydown',onKey)}
  })
  useEffect(()=>{
    const node=frame.current, abort=new AbortController(), signal=abort.signal
    let target,dispose, timer
    const escape=e=>{if(e.key==='Escape')expand(false)}
    function activate() {
      const doc=node.contentDocument
      if (!doc?.body || doc.URL!=='about:srcdoc' || doc.readyState==='loading' || target===doc || signal.aborted)return
      target=doc;active.current=doc;doc.addEventListener('keydown',escape)
      const editing=attachCanvas(doc,{
        preview:preview||before, onHint:notify,onCommit:()=>changeRef.current(),onSelect:choose,
        onLink:href=>linkRef.current(href),onUndo:flag=>undoRef.current(flag),
      })
      const unwatch=watchHeader(doc,()=>{
        if (!signal.aborted && !preview && !before && !dirty.current && active.current===doc) {
          pending.current=true
          flushRef.current()
        }
      })
      bind.current=editing;dispose=()=>{unwatch?.();editing.dispose()};setReady(true)
      const y=shifts.current[page]
      if(y)doc.defaultView.scrollTo({top:y,behavior:'instant'})
      else if (client && !page) centerTask(doc)
    }
    function centerTask(doc) {
      const goal=doc.querySelector('[data-foldmark-task]')||[...doc.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(el=>el.textContent.trim()===desired.current)
      goal?.scrollIntoView({block:'center',behavior:'instant'})
    }
    async function review() {
      activate()
      if(!target||signal.aborted)return
      try{
        const report=await checkLayout(target,{signal,fix:!preview&&!before&&!dirty.current})
        if (signal.aborted || !report)return
        if(report.fixed && !before && !preview && !dirty.current){pending.current=true;flush()}
        if (client && !page && !dirty.current && !shifts.current[page] && !selectedRef.current && !preview && !target.defaultView.scrollY) centerTask(target)
        checked(report)
      } catch {if(!signal.aborted)checked({issues:['Check the page visually before exporting.']})}
    }
    const listener=()=>review()
    node.addEventListener('load',listener)
    timer=setInterval(()=>{activate();if(target)clearInterval(timer)},80)
    activate()
    if(target?.readyState==='complete')review()
    return ()=>{abort.abort();clearInterval(timer);target?.removeEventListener('keydown',escape);node.removeEventListener('load',listener);dispose?.();bind.current=null}
  },[display.seq,preview])
  function togglePreview(value,phone=false) {
    expand(false);flush()
    const selectedText=selectedRef.current?.closest('h1,h2,h3,h4,h5,h6,p')||selectedRef.current
    if(selectedText?.isConnected)shifts.current.focus=selectedText
    bind.current?.clear();show('');select(null)
    if(phone)resize('phone')
    if(!value && client)resize('desktop')
    view(value)
    if(before){original(false);repaint(page)}
    requestAnimationFrame(()=>{
      const el=shifts.current.focus
      if (el?.isConnected && el.ownerDocument===active.current) el.scrollIntoView({block:'center',behavior:'instant'})
    })
  }
  function compare(){
    flush();show('');original(!before);view(true)
    repaint(page,before?project.current.pages[page].html:source.current[page])
  }
  async function leave() {
    flush()
    if(workspace){
      if(saving)return notify('Please wait while the draft saves.')
      if(last.current!==changed.current){popup('unsaved');return}
      home();return
    }
    if(!await stack.current){popup('unsaved');return}
    if(embedded)location.assign('https://foldmark.columbia-software-solutions.workers.dev/')
    else home()
  }
  const safePages=()=>project.current.pages.map(p=>({...p,...preparePage(p.html,p.url)}))
  function download(){
    flush()
    try{
      const item={format:'foldmark-layout-1',pages:safePages()}
      saveFile('Foldmark-'+(client?.slug || host(pages[0].url))+'-editable.html',editableLayout(item),'text/html')
      popup('downloaded')
    }catch(e){notify(errorText(e))}
  }
  async function zip(){
    flush();status('Preparing your pages…')
    try {
      const result=await downloadPages(safePages(),status)
      popup('');notify('Website downloaded. '+result.local+' assets included, '+result.external+' still load from the web.')
    }catch(e){notify(errorText(e))}
    finally{status('')}
  }
  async function include(list) {
    flush()
    failed([])
    const controller=job.current=new AbortController()
    const errors=[],added=[]
    for(const [i,row] of list.entries()) {
      if(controller.signal.aborted)break
      status('Importing '+(i+1)+' of '+list.length+' · '+row.label)
      try{
        const p=await readLayout(row.url,{signal:controller.signal,workspace})
        const next=addPages(project.current.pages,[p])
        if(next.length>project.current.pages.length) {
          source.current.push(p.html);project.current.pages=next;added.push(p)
          write()
        }
      }catch(e){if(!controller.signal.aborted)errors.push(row.label+' · '+errorText(e))}
    }
    failed(errors);queue([]);status('');mark()
    if(added.length)notify('Added '+added.length+(added.length===1?' page.':' pages.'))
    if(added.length===1 && !errors.length)changePage(project.current.pages.length-1)
  }
  async function retryRender(){
    flush()
    const control=job.current=new AbortController()
    status('Rendering this page in a separate browser…')
    try{
      const result=await readLayout(current.url,{render:true,signal:control.signal,workspace})
      if(pageKey(result.url)!==pageKey(current.url))throw Error('This page redirected to a different URL.')
      remember({page,html:project.current.pages[page].html});redo.current=[]
      project.current.pages[page]=result;source.current[page]=result.html
      repaint(page);write();popup('');notify('Rendered copy ready. Undo restores your previous version.')
    } catch(e) {if(!control.signal.aborted)notify(errorText(e))}
    finally{status('')}
  }
  async function insert(tag,picture) {
    const doc=active.current
    if(!doc || preview)return
    let e=doc.createElement(tag)
    if (tag==='img') {
      try { e.src=await readPicture(picture) }catch(e){return notify(errorText(e))}
      e.alt='';e.style.cssText='max-width:100%;width:420px;height:auto;display:block'
      if(active.current!==doc)return
    } else {
      e.textContent=tag==='a'?'Learn more':tag==='p'?'Write your message here.':'New heading'
      if(tag==='a'){e.href=current.url;e.style.cssText='display:inline-block;background:#254eea;color:#fff;padding:12px 22px;border-radius:7px;text-decoration:none'}
    }
    const chosen=selectedRef.current
    let anchor=chosen?.closest('figure,picture,h1,h2,h3,h4,h5,h6,p,li,article,section,div,header,footer') || chosen
    if(anchor && anchor!==doc.body && anchor.isConnected)anchor.after(e)
    else (doc.querySelector('main')||doc.body).prepend(e)
    popup('');bind.current.select(e);e.scrollIntoView({block:'center'})
    if(tag!=='img')bind.current.pickText(e)
    commit();flush()
  }
  function focusText(){bind.current?.pickText(client&&!page?(active.current?.querySelector('[data-foldmark-task]')||desired.current):undefined)}
  function panelFor(name){if(panel===name)return show('');flush();show(name)}
  const hinted=client?'Choose Edit heading and type a change. Then check the phone preview.':'Click text to type. Select an image to replace it. Drag the blue handle to move it.'
  const shown=available.filter(row=>(row.label+' '+row.url).toLowerCase().includes(find.toLowerCase()))
  const slots=Math.min(pageLimit-pages.length,12)
  const issues=[...new Set([...(current.warnings || []),...(check?.issues||[])])]
  const panelTitle={style:'Edit selection',elements:'Find on this page',pages:'Website pages',check:'Import review'}[panel]
  const keyButton=(id,name,icon)=><Btn i={icon} aria-pressed={width===id} className={width===id?'isActive':''} label={name} onClick={()=>resize(id)} />
  return <div className={full?'layoutEditor fullPreview':'layoutEditor'}>
    {full && <Btn className="primary exitFull" i="back" onClick={()=>expand(false)}>Back to preview</Btn>}
    <header className="origHead">
      <div className="row brand"><Mark home={leave}/><Btn i="back" onClick={leave}>Home</Btn>
        <span className="origName" title={current.url}>{projectName(pages[0].url)}</span>
      </div>
      <div className="row origTopActions">
        <small aria-live="polite">{saved}</small>
        {!preview&&<><Btn label="Undo" i="undo" onClick={()=>rewind()} disabled={!pending.current&&!undo.current.length}/>
        <Btn label="Redo" i="redo" onClick={()=>rewind(true)} disabled={!redo.current.length}/></>}
        <Btn className="border origCompact" label={preview?'Edit':'Preview'} i={preview?'edit':'eye'} onClick={()=>togglePreview(!preview)}><span>{preview?'Edit':'Preview'}</span></Btn>
        {workspace&&<Btn className="primary origTeamSave" onClick={share} disabled={!ready||saving||!!busy}>{saving?'Saving…':'Save for team'}</Btn>}
        {workspace&&<Btn className="border origStage" i="link" disabled={!ready||saving||!!busy} onClick={()=>{flush();popup('stage')}}>Staging</Btn>}
        <Btn className={workspace?'border origCompact':'primary'} label="Export" i="download" onClick={()=>{flush();popup('export')}}><span>Export</span></Btn>
      </div>
    </header>
    <div className="origTools">
      <div className="row">
        <Btn aria-pressed={panel==='pages'} className={panel==='pages'?'isActive':''} i="pages" onClick={()=>panelFor('pages')}>Pages ({pages.length})</Btn>
        {!preview&&<Btn aria-pressed={panel==='elements'} className={panel==='elements'?'isActive':''} i="builder" onClick={()=>panelFor('elements')} disabled={!ready}>Find</Btn>}
        {!preview&&<Btn i="plus" onClick={()=>popup('add')} disabled={!ready}>Add</Btn>}
        {!preview&&selected&&<Btn i="settings" className="origMobile" aria-pressed={panel==='style'} onClick={()=>panelFor('style')}>Style</Btn>}
        {preview&&<Btn onClick={compare}>{before?'Show changes':'Before edits'}</Btn>}
        {preview&&<Btn className="border" onClick={()=>{show('');resize('desktop');expand(true)}}>Full screen</Btn>}
      </div>
      <div className="row deviceChoice" role="group" aria-label="Preview size">{keyButton('desktop','Desktop','desktop')}{keyButton('tablet','Tablet','tablet')}{keyButton('phone','Phone','phone')}</div>
      <div className="row">
        <Btn i="check" aria-pressed={panel==='check'} className={panel==='check'?'isActive':''} onClick={()=>panelFor('check')}>Review{issues.length?' ('+issues.length+')':''}</Btn>
        {workspace&&<Btn className="border origLive" i="send" disabled={!ready||saving||!!busy} onClick={()=>{flush();popup('delivery')}}>Live site</Btn>}
        <a className="btn border origSource" href={current.url} target="_blank" rel="noopener noreferrer">View original ↗</a>
      </div>
    </div>
    <div className="origGuide">
      <span>{before?'First saved version of this page':preview?'Preview only. Forms, donations and outside links are inactive.':selected?'Drag the blue handle to move. Drag the corner to resize.':hinted}</span>
      {!preview?<div className="row">
        <Btn onClick={focusText} disabled={!ready}>Edit heading</Btn>
        {!client&&<Btn onClick={()=>bind.current?.pickImage()} disabled={!ready}>Edit image</Btn>}
        <Btn onClick={()=>togglePreview(true,true)} disabled={!ready}>Preview on phone</Btn>
      </div>:<Btn onClick={download}>Download editable copy</Btn>}
    </div>
    <div className="origBody">
      <div className={'origBoard '+width}>
        <iframe ref={frame} key={display.seq} title="Editable website" sandbox="allow-same-origin" credentialless=""
          referrerPolicy="no-referrer" srcDoc={display.html} style={{pointerEvents:ready?'auto':'none'}}/>
        {!ready && <div role="status" className="origLoading">Preparing your page…</div>}
      </div>
      {panel&&<div className="origPanel" key={panel}>
        <div className="origPanelHead"><b>{panelTitle}</b><Btn i="close" label="Close panel" onClick={()=>{show('');if(panel==='style')bind.current?.clear()}}/></div>
        {panel==='elements'&&ready&&<ElementList doc={active.current} choose={(el,hidden)=>{
          if (!el.isConnected || el.ownerDocument!==active.current) return
          bind.current?.select(el)
          show('style')
          if (hidden) notify('Hidden in this view. You can edit it in the panel.')
          else requestAnimationFrame(()=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}))
        }}/>}
        {panel==='style'&&selected&&<OriginalInspector el={selected} commit={()=>{commit();bind.current?.refresh()}} notify={notify}
          select={el=>bind.current?.select(el)} source={current.url}/>}
        {panel==='pages'&&<div className="origPages">
          {pages.map((p,i)=><button key={p.url} aria-current={i===page?'page':undefined} className={i===page?'isCurrent':''} onClick={()=>changePage(i)} disabled={!!busy}>
            <I n={i?'file':'home'}/><span>{p.title}<small>{new URL(p.url).pathname}</small></span></button>)}
          {available.length>0&&slots>0&&!before&&<>
            <h3>Add pages from this site</h3>
            <input type="search" aria-label="Find a page" placeholder={'Search '+available.length+' pages'} value={find} onChange={e=>filter(e.target.value)}/>
            <div className="origPageActions">
              <Btn disabled={!!busy} onClick={()=>queue(queued.length?[]:shown.slice(0,slots))}>{queued.length?'Clear':'Select '+Math.min(slots,shown.length)}</Btn>
              <Btn className="primary" disabled={!queued.length||!!busy} onClick={()=>include(queued)}>Import {queued.length||''} selected</Btn>
            </div>
            {busy&&<p role="status">{busy}<Btn onClick={()=>job.current?.abort()}>Stop</Btn></p>}
            {missed.map((issue,i)=><p className="origProblem" key={i}>{issue}</p>)}
            {shown.map(link=>{
              const selected=queued.some(i=>i.url===link.url)
              return <label key={link.url} title={link.url}><input type="checkbox" checked={selected} disabled={!!busy||(!selected&&queued.length>=slots)}
                onChange={()=>queue(selected?queued.filter(i=>i.url!==link.url):[...queued,link])}/><span>{link.label}<small>{new URL(link.url).pathname}</small></span></label>
            })}
          </>}
          {!slots&&<p>This project has reached the 24-page limit.</p>}
          {!available.length&&<p>No additional public page links found.</p>}
        </div>}
        {panel==='check'&&<div className="origReview">
          <b>{current.title}</b>
          {check?<><p>{check.images-check.missing} of {check.images} images loaded<br/>{check.styles-check.failedStyles} of {check.styles} stylesheets loaded</p>
          {check.fixed>0&&<p>Recovered {check.fixed} hidden or stalled elements.</p>}</>:<p>Checking the visible layout…</p>}
          {issues.map(s=><p key={s}>{s}</p>)}
          <p>Forms and checkout are off. Check fonts, backgrounds, menus and embeds against the original page.</p>
          <a className="btn border" href={current.url} target="_blank" rel="noopener noreferrer">Compare with original ↗</a>
          {!preview&&!client&&<><h3>Missing content?</h3><p>Load a fresh copy after the site’s scripts run in an isolated browser. This replaces the current page. Undo restores it.</p>
          <Btn className="border" onClick={()=>popup('render')} disabled={!!busy}>Render page again</Btn></>}
        </div>}
      </div>}
    </div>
    {hint&&<div className="origToast" role="status">{hint}</div>}
    <input hidden type="file" ref={file} accept="image/jpeg,image/webp,image/png" onChange={e=>{const picture=e.target.files[0];e.target.value='';if(picture)insert('img',picture)}}/>
    {modal==='add'&&<Modal title="Add to this page" close={()=>popup('')}>
      <p>{selected?'Your new content will go after the selection.':'Your new content will go at the top of the page. Select something first to place it below that item.'}</p>
      {['h2','p','a','img'].map((tag,i)=><Btn key={tag} className="full border" i={['text','text','link','photo'][i]} onClick={()=>tag==='img'?file.current.click():insert(tag)}>{['Heading','Paragraph','Button','Photo'][i]}</Btn>)}
    </Modal>}
    {modal==='render'&&<Modal title="Replace this page?" close={()=>{job.current?.abort();popup('')}}>
      <p>We’ll read the original website again. Other pages stay as they are.</p>
      <Btn className="primary full" onClick={retryRender} disabled={!!busy}>Render fresh copy</Btn>
      {busy&&<p role="status">{busy}</p>}
    </Modal>}
    {workspace&&<input hidden type="file" ref={copying} accept=".html,.htm" onChange={e=>pickCopy(e.target)}/>}
    {modal==='replaceCopy'&&replacement&&<Modal title="Open the downloaded copy?" close={()=>popup('')}>
      <p>Replace the pages in this editor with the {replacement.pages.length} downloaded page(s). Any unsaved edits will be lost. Your team’s draft stays unchanged until you save.</p>
      <Btn className="border full" onClick={()=>popup('')}>Cancel</Btn>
      <Btn className="primary full" onClick={useCopy}>Open this copy</Btn>
    </Modal>}
    {workspace&&modal==='delivery'&&<Delivery workspace={workspace} close={()=>popup('')}/>}
    {workspace&&modal==='stage'&&<Staging workspace={workspace} version={version.current}
      dirty={last.current!==changed.current} save={saveForStage} close={()=>popup('')}/>}
    {modal==='saveProblem'&&<Modal title="Check your draft" close={()=>popup('')}>
      <p role="alert">{failure}</p><p>You can download a copy to keep your work before reopening the workspace.</p>
      <Btn className="primary full" onClick={download}>Download editable copy</Btn>
      <Btn className="border full" onClick={()=>popup('')}>Keep editing</Btn>
    </Modal>}
    {modal==='export'&&<Modal title="Keep a copy" close={()=>!busy&&popup('')}>
      <p>Save {pages.length} {pages.length===1?'page':'pages'} to edit again. Images and fonts may still load from the original website.</p>
      <Btn className="primary full" i="download" onClick={download} disabled={!!busy}>Download editable copy</Btn>
      {workspace&&<Btn className="full border" i="folder" disabled={!!busy||saving} onClick={()=>copying.current.click()}>Open saved copy</Btn>}
      <h3>For your website host</h3><p>Download the static pages and available assets. Before publishing, reconnect forms, payments and interactive features and review external links.</p>
      <Btn className="border full" disabled={!!busy} i="folder" onClick={zip}>Download website ZIP</Btn>
      {busy&&<p role="status">{busy}</p>}
    </Modal>}
    {modal==='downloaded'&&<Modal title="Check your downloads" close={()=>popup('')}>
      {workspace?<p>In your workspace, choose Export → Open saved copy to reopen this file. This download is private to you until you share it. No site was published.</p>:<p>Return to {client?'your invitation':'Foldmark'} and choose <b>Open saved copy</b>. Select the HTML file from Downloads. Nothing was published.</p>}
      <Btn className="border full" onClick={leave}>{client?'Back to invitation':'Back to home'}</Btn>
      <Btn className="primary full" onClick={()=>popup('')}>Keep editing</Btn>
    </Modal>}
    {modal==='unsaved'&&<Modal title="Save your draft first" close={()=>popup('')}>
      {workspace?<><p>Your changes haven’t been saved for your team yet.</p>
        <Btn className="primary full" onClick={()=>{popup('');share()}}>Save for team</Btn>
        <Btn className="border full" onClick={()=>popup('')}>Keep editing</Btn></>:<p>This browser couldn’t save your edits. Keep a copy before leaving.</p>}
      <Btn className="primary full" onClick={download}>Download editable copy</Btn>
      <Btn className="full" onClick={home}>Leave without saving</Btn>
    </Modal>}
  </div>
}
