import { build } from 'esbuild'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const cwd = fileURLToPath(new URL('.', import.meta.url))
const result = await build({
  absWorkingDir: cwd,
  entryPoints: ['app.jsx', 'progress.jsx', 'capture.jsx', 'viewers/grid-worker.mjs'],
  outdir: '../web/dot-dash',
  bundle: true,
  jsx: 'automatic',
  platform: 'browser',
  target: 'es2022',
  format: 'esm',
  splitting: true,
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'eof',
  metafile: true,
})
const packages = new Set(
  Object.keys(result.metafile.inputs)
    .filter((s) => s.startsWith('node_modules/'))
    .map((s) =>
      s
        .split('/')
        .slice(0, s.startsWith('node_modules/@') ? 3 : 2)
        .join('/'),
    ),
)
const notices = []
notices.push('foliate-js 1.0.1\n' + readFileSync(cwd + 'vendor/foliate-js/LICENSE', 'utf8'))
for (const name of packages) {
  for (const file of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE']) {
    try {
      notices.push(name + '\n' + readFileSync(cwd + name + '/' + file, 'utf8'))
      break
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}
writeFileSync(cwd + '../web/dot-dash/notices.txt', notices.join('\n\n'))

for (const file of ['katex.min.css', 'fonts'])
  cpSync(cwd + 'node_modules/katex/dist/' + file, cwd + '../web/dot-dash/' + file, { recursive: true })
cpSync(cwd + 'print.css', cwd + '../web/dot-dash/print.css')

const pdfDir = cwd + 'node_modules/pdfjs-dist/'
const pdfOut = cwd + '../web/dot-dash/pdfjs/'
for (const file of [
  'cmaps',
  'standard_fonts',
  'wasm',
  'iccs',
  'legacy/web/images',
  'legacy/web/pdf_viewer.css',
  'legacy/build/pdf.worker.mjs',
]) {
  cpSync(pdfDir + file, pdfOut + file.split('/').pop(), { recursive: true })
}
