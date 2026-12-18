import {publicFetch,userAgent} from './publicFetch.mjs'
// The owner's Worker has just one scoped credential. Foldmark never gets
// Cloudflare or GitHub credentials, DNS authority, or the power to edit code.
import {automatic,deliveryAction} from './delivery.mjs'
import {randomToken} from './signin.mjs'
import {launchFiles} from './launchArchive.mjs'

export const deployUrl='https://deploy.workers.cloudflare.com/?url=https://github.com/etzhang24/foldmark/tree/main/launch'
const encoder=new TextEncoder()
const idOK=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
const hexOK=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
const stale=()=>fail(409,'The connection changed. Refresh and check the website address.')
function target(value){
  if(typeof value!=='string'||value.length>160)return
  const host=value.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'')
  if(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2}workers\.dev$/.test(host))return host
}
const signingKey=hash=>crypto.subtle.importKey('raw',encoder.encode(hash),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
async function verify(hash,text,sig){
  if(!hexOK(hash)||!hexOK(sig))return false
  const raw=Uint8Array.from(sig.match(/../g),s=>parseInt(s,16))
  return crypto.subtle.verify('HMAC',await signingKey(hash),raw,encoder.encode(text))
}
async function sign(hash,text){
  const bytes=await crypto.subtle.sign('HMAC',await signingKey(hash),encoder.encode(text))
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
}
export function launchRecord(db,id){
  return db.prepare(`SELECT c.site AS id,c.host,c.proof,c.keyHash,c.active,p.candidate,p.expires,s.url
    FROM fmlaunch_pairs p JOIN fmdelivery_connections c ON c.site=p.site AND c.proof=p.proof
    JOIN fmorg_sites s ON s.id=c.site WHERE p.site=?`).bind(id).first()
}
// Signed discovery is a suggestion only. It never enables publishing.
// Return the same response for unknown, expired or mistyped codes.
export async function locate(db,{id,host,signature}={}){
  if(!idOK(id)||!host||target(host)!==host||!hexOK(signature))return
  const row=await launchRecord(db,id)
  if(!row||row.host||row.expires<Date.now()||row.candidate===host)return
  if(!await verify(row.keyHash,'locate\n'+id+'\n'+host,signature))return
  await db.batch([db.prepare(`UPDATE fmlaunch_pairs SET candidate=? WHERE site=? AND proof=?
    AND expires>? AND EXISTS (SELECT 1 FROM fmdelivery_connections WHERE site=? AND host IS NULL)`)
    .bind(host,id,row.proof,Date.now(),id)])
}
async function marker(host,hash,binding){
  try{
    const challenge=randomToken()
    const response=await publicFetch(binding,'https://'+host+'/foldmark-status.json?challenge='+challenge,{
      method:'GET',redirect:'manual',credentials:'omit',headers:{'User-Agent':userAgent,Accept:'application/json','Cache-Control':'no-cache'},
      signal:AbortSignal.timeout(6500)
    })
    if(response.status!==200||Number(response.headers.get('Content-Length'))>2048){
      await response.body?.cancel();return null
    }
    const stream=response.body.getReader()
    let text=''
    for(;;){
      const {done,value}=await stream.read()
      if(done)break
      if(value.length+text.length>2048){await stream.cancel();return null}
      text+=new TextDecoder().decode(value)
    }
    const {release,signature}=JSON.parse(text)
    if(release!==null&&!idOK(release))return null
    if(!await verify(hash,'check\n'+host+'\n'+challenge+'\n'+(release||''),signature))return null
    return {checked:true,deployed:release}
  }catch{return null}
}
function details(status,row){
  const pairing=!!row&&!row.host
  return {...status,mode:row?'auto':status.setup?'pages':null,
    candidate:pairing&&status.canManage&&row.expires>Date.now()?row.candidate:null,
    expires:pairing?row.expires:undefined,
    customDomain:row?new URL(row.url).hostname:null,domainReady:false,checked:false,deployed:null}
}
// Reuse only a Worker proof fetched in this request. The domain needs a fresh
// proof of the current release even when the Worker was already up to date.
export async function launchStatus(status,row,binding,workerProof){
  const out=details(status,row)
  if(!row?.host||!target(row.host)||row.host!==status.host)return out
  // Only probe an already approved host and never send it the installation
  // code, signing key, site content or browser headers.
  const [service,domain]=await Promise.all([workerProof ?? marker(row.host,row.keyHash,binding),
    status.release?marker(out.customDomain,row.keyHash,binding):null])
  return {...out,...service,domainReady:!!domain&&domain.deployed===status.release?.id}
}
export async function start(db,email,id){
  const {key,...status}=await deliveryAction(db,email,'deliverySetup',{id,automatic:true})
  const row=await launchRecord(db,id)
  if(!row||row.proof!==status.proof)stale()
  return {...details(status,row),code:id+'.'+key,deployUrl}
}
export async function finish(db,email,data,status,row,publishers,binding){
  const {id,proof}=data
  if(!status.canManage||!row||!proof||proof!==row.proof)fail(403,'Only the person who started setup can complete it.')
  if(!row.host&&row.expires<=Date.now())fail(409,'This setup code expired. Create a new one and update the code in Cloudflare.')
  const host=target(data.host)
  if(!host)fail(400,'Use the new website address ending in .workers.dev.')
  if(row.host&&row.host!==host)stale()
  const checked=await marker(host,row.keyHash,binding)
  if(!checked)fail(409,'We couldn’t verify that site yet. Check the address, wait for Cloudflare to finish, and try again.')
  const updated=await deliveryAction(db,email,'deliveryConnect',{id,proof,host,hook:automatic,publishers})
  return launchStatus(updated,{...row,host},binding,checked)
}
async function storedFiles(db,row,release){
  const [view]=await db.batch([db.prepare(`SELECT f.body FROM fmdelivery_connections c
    JOIN fmdelivery_files f ON f.release=c.active WHERE c.site=? AND c.proof=?
    AND c.host=? AND c.active=? ORDER BY f.part`).bind(row.id,row.proof,row.host,release)])
  if(!view.results.length)stale()
  return launchFiles(view.results.map(f=>f.body).join(''))
}
async function send(row,release,previous,files,binding){
  const {id,host,keyHash}=row
  const body=JSON.stringify({id,host,release,previous,expires:Date.now()+90000,files})
  if(body.length>13500000)fail(413,'Reduce image sizes before publishing this site.')
  const signature=await sign(keyHash,body)
  try{
    const response=await publicFetch(binding,'https://'+host+'/_foldmark/release',{method:'POST',body,
      headers:{'User-Agent':userAgent,'Content-Type':'application/json','X-Foldmark-Signature':signature},
      credentials:'omit',redirect:'manual',signal:AbortSignal.timeout(22000)})
    await response.body?.cancel()
    return response.ok
  }catch{return false}
}
export async function syncRelease(db,email,data,current,row,binding){
  if(!row.host||target(row.host)!==row.host||row.host!==current.host)stale()
  const checked=await marker(row.host,row.keyHash,binding)
  if(!checked)fail(409,'Your hosting connection couldn’t be verified. No update was sent.')
  // Validate the ZIP before moving the release pointer. Failed transfers
  // leave the existing site up and a retryable archive in the workspace.
  let files=data.action==='deliveryPublish'?await launchFiles(data.archive):null
  const {status:next,hook}=await deliveryAction(db,email,data.action,{...data,proof:row.proof,host:row.host})
  if(hook!==automatic||next.host!==row.host)stale()
  const release=next.release.id
  if(checked.deployed===release)return {...await launchStatus(next,row,binding,checked),triggered:true}
  if(!files)files=await storedFiles(db,row,release)
  const triggered=await send(row,release,checked.deployed,files,binding)
  const result=await launchStatus(next,row,binding)
  return {...result,triggered:triggered||result.deployed===release}
}
