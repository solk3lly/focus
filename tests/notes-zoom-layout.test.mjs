import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clampZoom } from '../src-tauri/notes-ui/zoom.mjs'
test('zoom is bounded and snaps to tens', () => {
  assert.deepEqual(
    [0, 50, 114, 120, 270].map((x) => clampZoom(x)),
    [50, 50, 110, 120, 200],
  )
})
test('live content can shrink and only has one paper inset', () => {
  const read = (p) => readFileSync('src-tauri/' + p, 'utf8')
  assert.match(read('ui/notes/style.css'), /\.cm-content\s*\{[^}]*min-width:\s*0[^}]*flex:\s*1 1 0%/)
  assert.doesNotMatch(read('notes-ui/print.css'), /\.md-block\s*\{[^}]*padding:[^;}]*%/)
  assert.match(read('notes-ui/preview.jsx'), /fontSize:\s*\(?font\s*\*\s*zoom/)
})
