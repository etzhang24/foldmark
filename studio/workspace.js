const auth='https://foldmark-login.columbia-software-solutions.workers.dev'
const api='https://foldmark-reader.columbia-software-solutions.workers.dev/api/'
const sessionKey='foldmark-session-v1', proofKey='foldmark-proof-v1'
const hex = bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
export const hostedWorkspace = typeof location !== 'undefined' &&
  location.origin === 'https://foldmark.columbia-software-solutions.workers.dev'
export async function signIn() {
  const verifier=hex(crypto.getRandomValues(new Uint8Array(32)))
  const challenge=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))))
  sessionStorage.setItem(proofKey,verifier)
  location.assign(auth+'/verify?challenge='+challenge)
}
export function clearLogin(){sessionStorage.removeItem(sessionKey)}
export async function signOut(){
  try{await orgAPI('logout')}finally{
    clearLogin()
    location.replace(auth+'/cdn-cgi/access/logout')
  }
}
async function call(path,body,signal,guest=false) {
  const token=!guest && sessionStorage.getItem(sessionKey)
  if(!token && !guest)throw Object.assign(Error('Sign in to continue.'),{status:401})
  const response=await fetch(api+path,{
    method:'POST',redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json','X-Foldmark':'studio',...(token?{Authorization:'Bearer '+token}:{})},
    body:JSON.stringify(body),signal:signal || AbortSignal.timeout(40000)
  })
  const result=await response.json().catch(()=>({error:'The workspace is unavailable. Try again soon.'}))
  if(!response.ok || result.error){
    if(response.status===401 && token===sessionStorage.getItem(sessionKey))clearLogin()
    throw Object.assign(Error(result.error || 'Unable to complete this request.'),{status:response.status,reader:true})
  }
  return result
}
export const orgAPI=(action,data={},signal)=>call('org',{...data,action},signal)
export const orgPage=(id,url,render,signal)=>call('read',{id,url,render},signal)
export async function resumeLogin(){
  const q = new URLSearchParams(location.hash.slice(1))
  if(q.has('ticket')||q.has('signin')){
    history.replaceState(null,'',location.pathname)
    const ticket=q.get('ticket'),verifier=sessionStorage.getItem(proofKey)
    sessionStorage.removeItem(proofKey)
    clearLogin()
    if(!ticket||!verifier)throw Error('Sign-in could not finish. Start again here in the same tab.')
    const {token}=await call('org',{action:'exchange',ticket,verifier},undefined,true)
    sessionStorage.setItem(sessionKey,token)
  }
  return sessionStorage.getItem(sessionKey)?orgAPI('me'):null
}
