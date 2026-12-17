import {zipSync,strToU8} from 'fflate'
import {restoreLayout} from './layoutProject.js'
import {buildArchive} from './preserveExport.js'
import {orgAPI} from './workspace.js'
import {saveFile} from './data.js'
import {isSite} from './stageLinks.js'
import script from '../hosting/build.mjs?text'
import manifest from '../hosting/package.json?text'
import instructions from '../hosting/SETUP.md?text'

export function downloadKit(id){
  if(!isSite(id))throw Error('Open an approved workspace to set up hosting.')
  const files={'build.mjs':strToU8(script.replaceAll('__FOLDMARK_SITE_ID__',id)),
    'package.json':strToU8(manifest),'SETUP.md':strToU8(instructions)}
  saveFile('Foldmark-hosting-kit.zip',zipSync(files),'application/zip')
}
export async function prepareDelivery(id,current,progress){
  const source=await orgAPI('deliverySource',{id,expected:current})
  if(!isSite(current)||source.snapshot!==current)throw Error('Staging changed. Refresh before publishing.')
  const {pages}=restoreLayout(source.project)
  const {bytes,local,external}=await buildArchive(pages,progress)
  if(bytes.length>9_000_000)throw Error('This ZIP is above the 9 MB publishing limit. Reduce large photos, or export the ZIP for a manual deployment.')
  const parts=[]
  for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
  return {archive:parts.join(''),external,local,count:pages.length,version:source.version}
}
export function downloadRelease(archive){
  const binary=atob(archive)
  const bytes=new Uint8Array(binary.length)
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i)
  saveFile('Foldmark-site.zip',bytes,'application/zip')
}
