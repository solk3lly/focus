import test from 'node:test'
import assert from 'node:assert/strict'
import { extractAutoTitle, sanitizeFileStem } from '../src-tauri/notes-ui/auto-title.mjs'

test('extractAutoTitle strips markdown syntax and preserves Indonesian abbreviations', () => {
  assert.equal(extractAutoTitle('# Judul Catatan'), 'Judul Catatan')
  assert.equal(extractAutoTitle('- [ ] Kirim revisi hari ini'), 'Kirim revisi hari ini')
  assert.equal(
    extractAutoTitle(
      'Dr. Budi datang ke kantor pagi ini untuk membahas jadwal rapat kuartal pertama bersama seluruh tim.',
      { maxLen: 55 },
    ),
    'Dr. Budi datang ke kantor pagi ini untuk membahas',
  )
  assert.equal(
    extractAutoTitle('https://github.com/solk3lly/focus-web'),
    'github.com/solk3lly/focus-web',
  )
  assert.equal(
    extractAutoTitle('https://example.com/articles/deep-work-guide.html'),
    'example.com — deep work guide',
  )
  assert.equal(extractAutoTitle(''), '')
  assert.equal(extractAutoTitle('---\n   \n```\n'), '')
  assert.equal(extractAutoTitle('  - [ ]  '), '')
})

test('extractAutoTitle does not split emoji grapheme clusters', () => {
  const line = 'Catatan ' + '👨‍👩‍👧‍👦 '.repeat(20)
  const title = extractAutoTitle(line, { maxLen: 25 })
  assert.ok(title.length > 0)
  assert.ok(!title.includes('\uFFFD'))
})

test('sanitizeFileStem removes illegal filename chars and leading dots', () => {
  assert.equal(sanitizeFileStem('a/b\\c:d*e?f"g<h>i|j'), 'a b c d e f g h i j')
  assert.equal(sanitizeFileStem('.hidden'), 'hidden')
  assert.equal(sanitizeFileStem('...env'), 'env')
  assert.equal(sanitizeFileStem('   '), '')
  assert.equal(sanitizeFileStem('Judul: Rencana'), 'Judul Rencana')
})
