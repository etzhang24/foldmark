import { build } from 'esbuild'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
const notices = await Promise.all(
  [
    '@fontsource/geist-sans',
    '@fontsource-variable/fraunces',
    'zod',
    'fflate',
    'react',
    'react-dom',
    'scheduler',
  ].map(
    async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8')),
  ),
)
const icon=encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 30"><path fill="#254eea" d="M2 8 24 1l6 5-22 7v15l-6-5ZM10 14.5 26 9v6l-16 5.3zm0 8 11-3.7v5.9L10 28.4z"/></svg>')
const dest = process.argv.includes('--pages') ? 'pages-dist' : 'dist'
const result = await build({
  entryPoints: ['studio/main.jsx'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2022',
  legalComments: 'inline',
  loader: { '.css': 'text', '.svg': 'dataurl', '.woff2': 'dataurl' },
  plugins: [{name:'hosting-kit',setup(builder){
    builder.onLoad({filter:/[\\/]hosting[\\/](build\.mjs|SETUP\.md|package\.json)$/},async file=>{
      if(file.suffix==='?text')return {contents:await readFile(file.path,'utf8'),loader:'text'}
    })
  }}],
  define: {
    FOLDMARK_FONT_LICENSES: JSON.stringify(notices.slice(0, 2).join('\n')),
    'process.env.NODE_ENV': '"production"',
  },
})
const source = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
await mkdir(dest, { recursive: true })
await writeFile(
  dest + '/index.html',
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    (dest === 'pages-dist'
      ? '<meta name="robots" content="noindex,nofollow"><meta name="description" content="Request access for your nonprofit, then edit and save a shared copy of your website with your team.">'
      : '') +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Foldmark</title><meta name="referrer" content="no-referrer"><link rel="icon" href="data:image/svg+xml,' + icon + '"></head><body style="margin:0"><div id="root"></div><script id="foldmark-code">' +
    source +
    '</script><template id="licenses">\n' +
    notices.join('\n').replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
    '\n</template></body></html>',
)
console.log('Built ' + dest + '/index.html')
