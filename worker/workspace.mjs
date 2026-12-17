import {orgAction,authorizedOrg} from './orgdata.mjs'
import {authenticate,exchange,digest} from './signin.mjs'
import {stageAction,readStage} from './stage.mjs'
import {locate} from './launch.mjs'
import {handleDelivery} from './pages.mjs'
import {readDelivery} from './delivery.mjs'
import {approvedRead} from './reader.mjs'

const studio='https://foldmark.columbia-software-solutions.workers.dev'
const viewer='https://foldmark-preview.columbia-software-solutions.workers.dev'
const attempts = new Map()
function limit(key,max) {
  const now=Date.now()
  if (attempts.size>=4096) for(const [id,v] of attempts) if(v.until<=now)attempts.delete(id)
  const prev=attempts.get(key)
  if(!prev || prev.until<=now) {
    if (attempts.size>=4096) return false
    attempts.set(key,{until:now+60000,n:1})
    return true
  }
  return ++prev.n<=max
}
async function readJSON(request,max) {
  if(!request.body || Number(request.headers.get('Content-Length'))>max) return null
  const stream=request.body.getReader()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  let s='',size=0
  try {
    while(true){
      const {value,done}=await stream.read()
      if(done)break
      size+=value.length
      if(size>max){await stream.cancel();return null}
      s+=decoder.decode(value,{stream:true})
    }
    const data=JSON.parse(s+decoder.decode())
    return data && typeof data==='object' && !Array.isArray(data)? data:null
  } catch {return null}
}
export default {
  async fetch(request, env={}) {
    const endpoint=new URL(request.url)
    const preview=endpoint.pathname==='/api/preview'
    const origin=preview?viewer:studio
    const build=endpoint.pathname==='/api/site-build'
    const allowed=!build && request.headers.get('Origin')===origin
    const headers={
      'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; sandbox",
      Vary:'Origin',
      ...(allowed && {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':preview?'Content-Type, X-Foldmark':'Content-Type, X-Foldmark, Authorization',
        'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Max-Age':'600'})
    }
    const json=(obj,status=200)=>Response.json(obj,{status,headers})
    const fail=(status,error)=>json({error},status)
    const expired=()=>fail(401,'Please sign in again to use Foldmark.')
    if(endpoint.pathname==='/api/locate'&&!endpoint.search){
      if(request.method!=='POST'||request.headers.has('origin')||!env.WORKSPACES||
        !/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))
        return fail(403,'Connection unavailable.')
      if(!limit('locate:'+request.headers.get('CF-Connecting-IP'),30))return fail(429,'Try again shortly.')
      const data=await readJSON(request,512)
      if(data)try{await locate(env.WORKSPACES,data)}catch{}
      return json({ok:true})
    }
    if(build&&!endpoint.search){
      // Non-browser builds have a dedicated read-only secret. It cannot be
      // used to authenticate an editor or retrieve a draft or staging link.
      const key=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('authorization')||'')?.[1]
      if(request.method!=='POST'||request.headers.has('origin')||!key||
        !/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return fail(403,'Build not authorized.')
      if(!limit('build:'+request.headers.get('CF-Connecting-IP'),60))return fail(429,'Try again shortly.')
      const data=await readJSON(request,256)
      if(!env.WORKSPACES || !data)return fail(400,'Check the build configuration.')
      try{return json(await readDelivery(env.WORKSPACES,data.id,key))}
      catch{return fail(403,'Check the build key and workspace connection.')}
    }
    if(!['/api/org','/api/read','/api/preview'].includes(endpoint.pathname)||endpoint.search)return fail(404,'Not found.')
    if(!allowed)return fail(403,'Open Foldmark to continue.')
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers})
    if(request.method!=='POST'||request.headers.get('X-Foldmark')!==(preview?'preview':'studio')||
       !/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))return fail(400,'Invalid request.')
    const db=env.WORKSPACES
    if(!db) return fail(503,'The workspace service is unavailable.')
    const ip=request.headers.get('CF-Connecting-IP')||'unknown'
    const busy=()=>fail(429,'Too many requests. Please try again in a minute.')
    if(!limit(ip,240))return busy()
    const read = endpoint.pathname==='/api/read'
    try {
      const bearer=request.headers.has('authorization')
      if(preview){
        // Staged pages use a restricted pass. Never accept an editor session here.
        const data=!bearer && await readJSON(request,1024)
        if(!data || typeof data.guest!=='boolean' || typeof data.token!=='string' ||
          !/^[a-f0-9]{64}$/.test(data.token) || typeof data.id!=='string' ||
          !/^[a-f0-9-]{36}$/.test(data.id))return fail(403,'Preview unavailable.')
        return json(await readStage(db,data))
      }
      const email=bearer && await authenticate(db,request)
      if((read || bearer) && !email) return expired()
      const data=await readJSON(request,email && !read?12_020_000:8192)
      if (!data) return fail(400,'Check your request. Shared drafts must fit within 12 MB.')
      if(!email) {
        if(data.action!=='exchange')return expired()
        if(!limit('login:'+ip,25))return busy()
        const session=await exchange(db,data)
        return session?json(session):expired()
      }
      if(read) {
        const {id,...input}=data
        const site=await authorizedOrg(db,email,id)
        const host=new URL(site.url).hostname.replace(/^www\./,'')
        const inner=new Request(request.url,{method:'POST',headers:{
          Origin:studio,'X-Foldmark':'studio','CF-Connecting-IP':ip,'Content-Type':'application/json'
        },body:JSON.stringify(input)})
        return await approvedRead(inner,env,host)
      }
      if(data.action==='logout'){
        await authenticate(db,request,true)
        return json({ok:true})
      }
      if(data.action==='apply'&&!limit('apply:'+email,6))return busy()
      if(typeof data.action==='string' && data.action.startsWith('delivery')){
        if(!limit('publish:'+email,45))return busy()
        if(['deliveryPublish','deliveryRetry','deliveryRollback'].includes(data.action)&&
           !limit('build-request:'+email,6))return busy()
        return json(await handleDelivery(db,email,data,env.PUBLIC_WEB))
      }
      if(typeof data.action==='string' && data.action.startsWith('stage')){
        const key=await digest(request.headers.get('authorization').slice(7))
        if(['stagePublish','stageGuest','stagePass'].includes(data.action) && !limit('stage:'+email,30))return busy()
        return json(await stageAction(db,email,data.action,data,key))
      }
      const admin=String(env.FOLDMARK_REVIEWERS||'').split(',').some(e=>e.trim().toLowerCase()===email)
      return json(await orgAction(db,email,admin,data.action,data))
    } catch(error) {
      if([400,403,404,409,413,429].includes(error?.status))return fail(error.status,error.message)
      return fail(500,'Foldmark could not complete this request. Try again shortly.')
    }
  }
}
