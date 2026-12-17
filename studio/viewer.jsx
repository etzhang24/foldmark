import React,{useCallback,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {PreviewCanvas} from './PreviewCanvas.jsx'
import {isSite,studioHost} from './stageLinks.js'
import css from './viewer.css'

const reader='https://foldmark-reader.columbia-software-solutions.workers.dev/api/preview'
const tokenOK=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
function readLink(){
  const q=new URLSearchParams(location.hash.slice(1)), id=q.get('site')
  const guest=q.has('guest')||q.has('review')
  if(!isSite(id))return {}
  const key='fm-read-'+(guest?'guest-':'team-')+id
  const token=q.get(guest?'guest':'pass')
  const login=studioHost+'/#preview='+id
  if(token!==null){
    // A pasted URL never needs to send its secret to the static host. Erase
    // both guest credentials and private read passes before loading any assets.
    history.replaceState(null,'','/#site='+id+(guest?'&review=1':''))
    if(!tokenOK(token))return {}
    try{sessionStorage.setItem(key,token)}catch{}
    return {id,guest,token,key,login}
  }
  let stored
  try{stored=sessionStorage.getItem(key)}catch{}
  return {id,guest,token:tokenOK(stored)?stored:null,key,login}
}
function Viewer(){
  const [link]=useState(readLink)
  const {id,guest,token,key,login}=link
  const [page,setPage]=useState(null),[failed,fail]=useState(''),[notice,setNotice]=useState('')
  const timer=useRef()
  const notify=useCallback(text=>{
    setNotice(text);clearTimeout(timer.current)
    timer.current=setTimeout(()=>setNotice(''),4000)
  },[])
  useEffect(()=>{
    if(id&&!guest&&!token){location.replace(login);return}
    if(!id||!token)return
    let snapshot,stopped=false,controller,interval
    function stop(){
      stopped=true;clearInterval(interval);controller?.abort()
      document.removeEventListener('visibilitychange',check)
      window.removeEventListener('pageshow',check)
    }
    async function check(){
      if(stopped||document.hidden||controller)return
      controller=new AbortController()
      try{
        const r=await fetch(reader,{
          method:'POST',mode:'cors',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
          headers:{'Content-Type':'application/json','X-Foldmark':'preview'},
          body:JSON.stringify({id,guest,token,known:snapshot}),
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])
        })
        if(stopped)return
        if([401,403,404].includes(r.status)){
          try{sessionStorage.removeItem(key)}catch{}
          setPage(null);fail('access');stop();return
        }
        if(!r.ok)throw Error()
        const next=await r.json()
        if(stopped)return
        if(next.id!==id||!isSite(next.snapshot))throw Error()
        if(next.snapshot!==snapshot){
          if(!next.project?.pages?.length)throw Error()
          if(snapshot)notify('The team updated this preview.')
          snapshot=next.snapshot
          document.title=next.name+' · Foldmark preview'
          setPage(next)
        }
      }catch{
        if(!stopped){setPage(null);fail('network');stop()}
      }finally{controller=null}
    }
    interval=setInterval(check,30000)
    document.addEventListener('visibilitychange',check)
    window.addEventListener('pageshow',check)
    check()
    return ()=>{stop();clearTimeout(timer.current)}
  },[id,guest,token,notify])
  const network=failed==='network'
  const privateLink=id&&!guest
  return <div className="fmViewer">
    <header>
      <div className="fmViewerBrand"><svg width="24" height="23" viewBox="0 0 32 30" aria-hidden="true"><path fill="#254eea" d="M2 8 24 1l6 5-22 7v15l-6-5ZM10 14.5 26 9v6l-16 5.3zm0 8 11-3.7v5.9L10 28.4z"/></svg>Foldmark</div>
      {page&&<><strong>{page.name}</strong><span>{guest?'Guest preview':'Team preview'} · Version {page.version}</span></>}
    </header>
    {page?<PreviewCanvas key={page.snapshot} project={page.project} onNotice={notify}/>:
     token&&!failed?<p className="fmViewerLoad" role="status">Opening preview…</p>:
     <main>
       <small>Website preview</small>
       <h1>{network?'Unable to load this preview':!id?'Open a preview link':privateLink&&!failed?'Private team preview':'Preview unavailable'}</h1>
       <p>{network?'Check your internet connection and try again.':
          !id?'Ask the team for their full link, or open Staging in your Foldmark workspace.':
          guest?'The link may have expired, been revoked or been replaced. Ask the team for a new guest link.':
          failed?'The team may have stopped sharing, or your session has ended. Sign in again to check.':
          'Use your approved work email to view the team’s copy. Nothing you do here changes the live website.'}</p>
       {network?<button onClick={()=>location.reload()}>Try again</button>:
         <a href={privateLink?login:studioHost+'/'}>{privateLink?'Continue to sign in':'Go to Foldmark'} →</a>}
     </main>}
    {notice&&page&&<div className="fmViewerNotice" role="status">{notice}</div>}
  </div>
}
window.addEventListener('hashchange',()=>location.reload())
const style=document.createElement('style')
style.textContent=css
document.head.append(style)
createRoot(document.getElementById('root')).render(<Viewer/>)
