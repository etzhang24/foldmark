// Only the CSS workers.dev subdomain needs the private binding. The helper
// uses public Internet routing so a site's Access policy still applies.
// Use fresh request options at every call, including each redirect hop.
const sibling = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.columbia-software-solutions\.workers\.dev$/
export const userAgent='Foldmark/1.0 (+https://foldmark.columbia-software-solutions.workers.dev/)'
export function publicFetch(binding,url,init){
  const dest=new URL(url)
  if(binding && sibling.test(dest.hostname)){
    if(dest.protocol!=='https:'||dest.username||dest.password||dest.port)
      throw new Error('Invalid public destination')
    return binding.fetch(new Request(url,{...init,credentials:'omit',redirect:'manual'}))
  }
  return fetch(url,init)
}
