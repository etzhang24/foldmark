// A separate Pages project is operated and billed by the nonprofit.
// We can ask its production branch to rebuild, but cannot edit its code,
// access its dashboard, change its DNS or deploy arbitrary Worker scripts.
import {launchRecord,launchStatus,start,finish,syncRelease} from './launch.mjs'
import {deliveryAction,deliveryProof} from './delivery.mjs'

function problem(status,message){throw Object.assign(Error(message),{status})}
const idPattern=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const hashPattern=/^[0-9a-f]{64}$/
const deployPattern=/^https:\/\/api\.cloudflare\.com\/client\/v4\/pages\/webhooks\/deploy_hooks\/[A-Za-z0-9_-]{16,128}$/
function target(value){
  if(typeof value!=='string')return null
  const domain=value.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'')
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.pages\.dev$/.test(domain)?domain:null
}
function publisherList(values){
  if(!Array.isArray(values)||values.length>21)problem(400,'Add up to 20 individual work emails.')
  const addresses=values.map(v=>{
    if(typeof v!=='string'||v.length>254||!/^[^@\s]+@[^\s@]+\.[a-z]{2,}$/i.test(v.trim())||/[\x00-\x1f<>*,;]/.test(v))problem(400,'Use individual work email addresses.')
    return v.trim().toLowerCase()
  })
  return [...new Set(addresses)]
}
async function check(host,proof){
  if(!host||host!==target(host)||!hashPattern.test(proof))return null
  try {
    const r=await fetch('https://'+host+'/foldmark-status.json?check='+crypto.randomUUID(),{
      headers:{Accept:'application/json','Cache-Control':'no-cache'},redirect:'manual',
      credentials:'omit',signal:AbortSignal.timeout(6500)
    })
    if(!r.ok||!r.body||Number(r.headers.get('Content-Length'))>2048){
      await r.body?.cancel();return null
    }
    const stream=r.body.getReader()
    let txt='',n=0
    const decoder=new TextDecoder()
    while(true){
      const {done,value}=await stream.read()
      if(done)break
      if((n+=value.length)>2048){await stream.cancel();return null}
      txt+=decoder.decode(value,{stream:true})
    }
    const info=JSON.parse(txt+decoder.decode())
    if(info.proof!==proof || (info.release!==null && !idPattern.test(info.release)))return null
    return {deployed:info.release,checked:true}
  }catch{return null}
}

async function trigger(url){
  if(typeof url!=='string'||!deployPattern.test(url))return false
  try{
    const r=await fetch(url,{method:'POST',credentials:'omit',redirect:'manual',signal:AbortSignal.timeout(8000)})
    await r.body?.cancel()
    return r.ok
  }catch{return false}
}

export async function handleDelivery(db,email,data,binding){
  const {action,id}=data
  const status=()=>deliveryAction(db,email,'deliveryStatus',{id})
  const unverified={checked:false,deployed:null}
  if(action==='deliveryStart')return start(db,email,id)
  if(action==='deliveryCandidate'||action==='deliveryFinish'){
    const current=await status()
    if(!current.canManage)problem(403,'Ask the person who started setup to finish connecting the website.')
    const row=await launchRecord(db,id)
    if(action==='deliveryCandidate')return {candidate:row&&!row.host&&row.expires>Date.now()?row.candidate:null}
    return finish(db,email,data,current,row,publisherList(data.publishers||[]),binding)
  }
  if(action==='deliveryStatus'){
    const current=await status()
    const row=await launchRecord(db,id)
    if(row)return launchStatus(current,row,binding)
    const checked=current.connected && await check(current.host,await deliveryProof(db,id))
    return {...current,mode:current.setup?'pages':null,...(checked||unverified)}
  }
  if(['deliverySetup','deliverySource','deliveryDisconnect'].includes(action))
    return deliveryAction(db,email,action,data)
  if(action==='deliveryConnect'){
    const current=await status()
    const host=target(data.host),hook=typeof data.hook==='string'?data.hook.trim():''
    if(!current.canManage||!current.proof||current.proof!==data.proof)problem(403,'Only the person setting up this connection can verify it.')
    if(!host)problem(400,'Use the project’s main address, such as community-garden.pages.dev.')
    if(!deployPattern.test(hook))problem(400,'Paste the complete Cloudflare Pages deploy hook for the production branch.')
    const publishers=publisherList(data.publishers)
    const checked=await check(host,current.proof)
    if(!checked)problem(409,'The project hasn’t confirmed this workspace. Check the Pages address and build key, then wait for the setup build to finish.')
    const updated=await deliveryAction(db,email,action,{id,host,hook,publishers,proof:current.proof})
    return {...updated,...checked}
  }
  if(!['deliveryPublish','deliveryRollback','deliveryRetry'].includes(action))problem(400,'Unknown publishing action.')
  const current=await status()
  if(!current.canPublish||!current.connected)problem(403,'Ask your website owner for publishing access.')
  if(data.host!==current.host || (current.release?.id??null)!==data.previous)problem(409,'The release changed. Refresh and try again.')
  if(action==='deliveryPublish'){
    const zip=data.archive
    if(typeof zip!=='string'||zip.length>12000000||zip.length<100||zip.length%4||
        !zip.startsWith('UEsDB')||/[^A-Za-z0-9+/=]/.test(zip))
      problem(400,'Prepare the staged website again. The publishing ZIP must fit within 9 MB.')
  }
  const row=await launchRecord(db,id)
  if(row)return syncRelease(db,email,data,current,row,binding)
  const proof=await deliveryProof(db,id)
  const checked=await check(current.host,proof)
  if(!checked)problem(409,'The hosting connection couldn’t be verified. Check the Pages project before publishing.')
  const {status:next,hook}=await deliveryAction(db,email,action,{...data,host:current.host,proof})
  // This is only a request for a build. Verify a new release via the on-site
  // marker before presenting it as deployed. Never forward the hook to clients.
  return {...next,...checked,triggered:await trigger(hook)}
}
