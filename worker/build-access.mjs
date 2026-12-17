import {build} from 'esbuild'
import {fileURLToPath} from 'node:url'
const from = s=>fileURLToPath(new URL(s,import.meta.url))
for(const [name,target] of [['signin','foldmark-login'],['workspace','foldmark-reader']]) {
  const outfile=from('./'+target+'.mjs')
  await build({entryPoints:[from('./'+name+'.mjs')],bundle:true,format:'esm',minify:true,charset:'ascii',outfile,legalComments:'none',target:'es2022'})
  console.log('Built '+outfile)
}
