import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  pdfDocumentOptions,
  computePdfScale,
  foliateSandboxPolicy,
  rememberPosition,
} from '../src-tauri/notes-ui/viewers/books.mjs'
test('PDF assets are local and dynamic evaluation disabled', () => {
  const opts = pdfDocumentOptions('ddfile://localhost/a/test.pdf')
  assert.equal(opts.isEvalSupported, false)
  assert.equal(opts.cMapUrl, '/dot-dash/pdfjs/cmaps/')
  assert.equal(opts.standardFontDataUrl, '/dot-dash/pdfjs/standard_fonts/')
  assert.doesNotMatch(JSON.stringify(opts), /https?:/)
})
test('page scale accommodates portrait pages and clamps custom zoom', () => {
  assert.equal(computePdfScale(500, 1000, 750, 600, 'fit-width'), 1.5)
  assert.equal(computePdfScale(500, 1000, 750, 600, 'fit-page'), 0.6)
  assert.equal(computePdfScale(500, 1000, 750, 600, 250), 2.5)
  assert.equal(computePdfScale(500, 1000, 750, 600, 700), 4)
})
test('book frames prohibit scripts and positions stay separate', () => {
  assert.doesNotMatch(foliateSandboxPolicy(), /allow-scripts/)
  for (const file of ['fixed-layout', 'paginator'])
    assert.doesNotMatch(
      readFileSync('src-tauri/notes-ui/vendor/foliate-js/' + file + '.js', 'utf8'),
      /allow-scripts/,
    )
  const positions = rememberPosition({ 'one.epub': 'old' }, 'two.epub', 'epubcfi(/1)')
  assert.equal(positions['one.epub'], 'old')
  assert.equal(positions['two.epub'], 'epubcfi(/1)')
})
