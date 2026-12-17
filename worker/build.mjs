import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { prompt, format } from './schema.mjs'

export async function bundleWorker() {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./index.mjs', import.meta.url))],
    bundle: true,
    format: 'esm',
    write: false,
    minify: true,
    target: 'es2022',
    charset: 'ascii',
    legalComments: 'none',
    plugins: [
      {
        name: 'foldmark-static-ops',
        setup(ctx) {
          ctx.onLoad({ filter: /worker[\\/]schema\.mjs$/ }, () => ({
            contents:
              'export const prompt=' + JSON.stringify(prompt) + ',format=' + JSON.stringify(format),
          }))
        },
      },
    ],
  })
  if (outputFiles[0].contents.length > 45_000) throw Error('Worker exceeds dashboard paste budget')
  return outputFiles[0].text
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = new URL(process.argv.includes('--release') ? './foldmark-worker.mjs' : '../../work/worker.mjs', import.meta.url)
  const code = await bundleWorker()
  await mkdir(new URL('.', out), { recursive: true })
  await writeFile(out, code)
  console.log('Built ' + fileURLToPath(out) + ' (' + code.length + ' bytes)')
}
