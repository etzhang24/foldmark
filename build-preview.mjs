import {build} from 'esbuild'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
const result=await build({
  entryPoints:['studio/viewer.jsx'],bundle:true,write:false,minify:true,legalComments:'inline',
  target:'es2022',loader:{'.css':'text'},define:{'process.env.NODE_ENV':'"production"'}
})
const source=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
const hash=createHash('sha256').update(source).digest('base64')
const licenses=await Promise.all(['react','react-dom','scheduler'].map(async n=>n+'\n'+await readFile('node_modules/'+n+'/LICENSE','utf8')))
const policy="default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline' https:; frame-src 'self' about:; base-uri 'none'; form-action 'none'; connect-src https://foldmark-reader.columbia-software-solutions.workers.dev; img-src https: data:; media-src https: data:; font-src https: data:"
await mkdir('preview-dist',{recursive:true})
await writeFile('preview-dist/index.html','<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><title>Foldmark · Website preview</title></head><body><div id="root"></div><script>'+source+'</script><template>'+licenses.join('\n').replaceAll('&','&amp;').replaceAll('<','&lt;')+'</template></body></html>')
await writeFile('preview-dist/_headers',"/*\n  Content-Security-Policy: frame-ancestors 'none'\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Robots-Tag: noindex, nofollow, noarchive\n  Cache-Control: no-store\n")
