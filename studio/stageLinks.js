import {orgAPI} from './workspace.js'

export const previewHost='https://foldmark-preview.columbia-software-solutions.workers.dev'
export const studioHost='https://foldmark.columbia-software-solutions.workers.dev'
export const isSite=id=>typeof id==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
const returnKey='foldmark-open-preview'
export const teamLink=id=>previewHost+'/#site='+encodeURIComponent(id)
// Tokens stay in fragments, never in a path, referrer, query or server access log.
export const guestLink=(id,token)=>teamLink(id)+'&guest='+encodeURIComponent(token)
export async function teamPass(id){
  if(!isSite(id))throw Error('This preview link is incomplete.')
  const {token}=await orgAPI('stagePass',{id})
  if(!/^[a-f0-9]{64}$/.test(token))throw Error('Unable to open this preview.')
  return teamLink(id)+'&pass='+token
}
export async function openTeam(id){
  const tab=window.open('about:blank','_blank')
  if(!tab)throw Error('Allow pop-ups or copy the team link and open it in a new tab.')
  try{
    tab.opener=null
    tab.document.title='Opening preview…'
    tab.document.body.textContent='Opening your private preview…'
    tab.location.replace(await teamPass(id))
  }catch(e){tab.close();throw e}
}
export function previewIntent(){
  const params=new URLSearchParams(location.hash.slice(1))
  let id=params.get('preview')
  if(params.has('ticket')||params.has('signin')) {
    id=sessionStorage.getItem(returnKey)
    sessionStorage.removeItem(returnKey)
  }
  return isSite(id)?id:null
}
export function rememberPreview(id){
  if(isSite(id))sessionStorage.setItem(returnKey,id)
  else sessionStorage.removeItem(returnKey)
}
