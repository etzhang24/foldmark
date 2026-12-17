import React,{useEffect,useState} from 'react'
import {teamPass,studioHost} from './stageLinks.js'
import {Logo,Btn} from './ui.jsx'
import css from './access.css'

export function PreviewAccess({id,user,busy,error,login,logout}){
  const [problem,fail]=useState('')
  useEffect(()=>{
    if(!user||busy)return
    let active=true
    teamPass(id).then(url=>{if(active)location.replace(url)}).catch(e=>{
      if(!active)return
      fail(e.status===403?'This email doesn’t have access. Try an approved work email.':
        e.status===404?'This team hasn’t published a preview yet, or has stopped sharing it.':e.message)
    })
    return ()=>{active=false}
  },[user?.email,id,busy])
  return <div className="fmGate"><style>{css}</style>
    <div className="fmBound">
      <header className="fmTop"><span className="brand"><span className="mark"><Logo/>Foldmark</span></span></header>
      <main style={{maxWidth:510,margin:'12vh auto'}}>
        <h1>Private team preview</h1>
        {busy?<p role="status">Checking access…</p>:user?<p role="status">{problem||'Opening the preview…'}</p>:
          <><p>Sign in with the work email your organization uses for Foldmark. This link opens a read-only copy.</p>
          <Btn className="primary fmEnter" onClick={login}>Continue with email</Btn></>}
        {user&&problem&&<><p>Signed in as {user.email}</p><Btn className="border" onClick={logout}>Sign out</Btn></>}
        {error&&<p role="alert">{error}</p>}
        <p style={{marginTop:28}}><a href={studioHost+'/'}>Go to Foldmark</a></p>
      </main>
    </div>
  </div>
}
