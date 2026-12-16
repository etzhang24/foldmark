// Build only a client site, without the editing interface, for a local preview or CI.
import { build } from 'esbuild'
import { readFile, writeFile, mkdir, mkdtemp, rm, rename } from 'node:fs/promises'
import { resolve, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { schema } from './studio/model.js'
import { audit } from './studio/release.js'

const input = process.argv[2] || process.env.FOLDMARK_PROJECT
if (!input) throw Error('Pass a Foldmark project JSON file or set FOLDMARK_PROJECT.')
const dest = resolve(process.argv[3] || 'public-site')
const site = schema.parse(JSON.parse(await readFile(input, 'utf8')))
for (const issue of audit(site)) console.warn(issue.level.toUpperCase(), issue.message)
const fonts = await Promise.all(
  ['@fontsource/geist-sans', '@fontsource-variable/fraunces'].map((n) =>
    readFile('node_modules/' + n + '/LICENSE', 'utf8'),
  ),
)
const staging = await mkdtemp(resolve('.foldmark-render-'))
try {
  const outfile = join(staging, 'render.cjs')
  await build({
    stdin: {
      contents: `import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Site,documentPage } from './studio/Public.jsx'
import { bundle } from './studio/release.js'
import { localDay } from './studio/data.js'
export const render = site => bundle(site,(s,page)=>documentPage(s,page,renderToStaticMarkup(<Site site={s} page={page} day={localDay()} release/>)))`,
      loader: 'jsx',
      resolveDir: process.cwd(),
    },
    outfile,
    format: 'cjs',
    platform: 'node',
    bundle: true,
    packages: 'bundle',
    target: 'node22',
    loader: { '.css': 'text', '.svg': 'dataurl', '.woff2': 'dataurl' },
    define: {
      FOLDMARK_FONT_LICENSES: JSON.stringify(fonts.join('\n')),
      'process.env.NODE_ENV': '"production"',
    },
  })
  const { render } = await import(pathToFileURL(outfile))
  const publicDir = join(staging, 'site')
  const files = unzipSync(render(site))
  for (const [filename, data] of Object.entries(files)) {
    const out = resolve(publicDir, filename)
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, data, { flag: 'wx' })
  }
  await mkdir(dirname(dest), { recursive: true })
  await rename(publicDir, dest)
  console.log('Built ' + site.pages.length + ' pages at ' + dest)
} finally {
  await rm(staging, { recursive: true, force: true })
}
