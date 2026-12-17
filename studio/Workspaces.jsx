import React,{useEffect,useRef,useState} from 'react'
import {AccessIntro,AccessHome} from './Access.jsx'
import {WorkspaceEditor} from './Original.jsx'
import {signIn,signOut,orgAPI,resumeLogin,clearLogin} from './workspace.js'
import {readLayout,restoreLayout,sameSite} from './layoutProject.js'
import {Btn,Modal} from './ui.jsx'
import {PreviewAccess} from './PreviewAccess.jsx'
import {previewIntent,rememberPreview} from './stageLinks.js'

export function Workspaces(){
  const [preview]=useState(previewIntent)
  const [user,setUser]=useState(null),[busy,setBusy]=useState(true),[error,fail]=useState('')
  const [editing,setEditing]=useState(null),[opening,setOpening]=useState(null)
  const job=useRef(),current=useRef()
  function expire(reason){
    job.current?.abort()
    current.current=null
    clearLogin();setEditing(null);setOpening(null);setUser(null);setBusy(false)
    fail(reason || 'Your session has ended. Please sign in again.')
  }
  async function refresh(){
    const me=await orgAPI('me')
    if(current.current && !me.organizations.some(o=>o.id===current.current)) {
      current.current=null;setEditing(null);setOpening(null)
      fail('Your permission to edit this website has changed.')
    }
    setUser(me)
  }
  useEffect(()=>{
    resumeLogin().then(setUser).catch(e=>fail(e.message)).finally(()=>setBusy(false))
    return ()=>job.current?.abort()
  },[])
  useEffect(()=>{
    if(!user)return
    let stopped=false
    async function check(){
      if(document.hidden)return
      try {
        const me=await orgAPI('me')
        if(stopped)return
        if(current.current&&!me.organizations.some(o=>o.id===current.current)){
          job.current?.abort();current.current=null;setEditing(null);setOpening(null)
          fail('Your permission to edit this website has changed.')
        }
        setUser(me)
      } catch(e){if(!stopped&&e.status===401)expire()}
    }
    const id=setInterval(check,60000)
    window.addEventListener('pageshow',check)
    document.addEventListener('visibilitychange',check)
    return ()=>{stopped=true;clearInterval(id);document.removeEventListener('visibilitychange',check);window.removeEventListener('pageshow',check)}
  },[user?.email])
  async function login(){
    setBusy(true);fail('')
    try {rememberPreview(preview);await signIn()}catch{fail('Allow storage in this browser to finish signing in.');setBusy(false)}
  }
  async function open(org){
    job.current?.abort()
    const ctl=job.current=new AbortController()
    const signal=AbortSignal.any([ctl.signal,AbortSignal.timeout(90000)])
    current.current=org.id
    setOpening(org);fail('')
    try {
      const data=await orgAPI('load',{id:org.id},signal)
      const draft=data.project?restoreLayout(data.project):
        {format:'foldmark-layout-1',pages:[await readLayout(org.url,{signal,workspace:org})]}
      if(!sameSite(draft.pages[0].url,org.url))throw Error('Please contact CSS to check this site’s address.')
      if(!ctl.signal.aborted)setEditing({initial:{...draft,id:org.id},workspace:{...org,version:data.version}})
    } catch(e){
      if(!ctl.signal.aborted){current.current=null;if(e.status===401)expire();else fail(e.message)}
    }finally{if(job.current===ctl)setOpening(null)}
  }
  if(preview)return <PreviewAccess id={preview} user={user} login={login} busy={busy} error={error} logout={()=>signOut().catch(()=>expire())}/>
  if(!user)return <AccessIntro busy={busy} login={login} error={error}/>
  if(editing)return <WorkspaceEditor {...editing} home={()=>{
    current.current=null;setEditing(null);refresh().catch(e=>e.status===401?expire():fail(e.message))
  }}/>
  return <>
    <AccessHome user={user} api={orgAPI} refresh={refresh} onOpen={open} logout={()=>signOut().catch(()=>expire())}/>
    {opening&&<Modal title={'Opening '+opening.name} close={()=>{job.current?.abort();current.current=null;setOpening(null)}}>
      <p role="status">{opening.version?'Loading the shared draft…':'Preparing a copy of your homepage…'}</p>
      <Btn className="border full" onClick={()=>{job.current?.abort();current.current=null;setOpening(null)}}>Cancel</Btn>
    </Modal>}
    {error&&<Modal title="Check your workspace" close={()=>fail('')}><p role="alert">{error}</p><Btn className="border full" onClick={()=>fail('')}>Close</Btn></Modal>}
  </>
}
