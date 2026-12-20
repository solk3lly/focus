import test from 'node:test'
import assert from 'node:assert/strict'
import { documentText, documentWriter } from '../src-tauri/ui/notes/documents.mjs'
test('BOM, CRLF, mixed endings, YAML and foreign syntax survive a local edit', () => {
  const text = '\ufeff---\r\na: 3 # comment\n---\r\n|項目|  \r\n[[link]]\n'
  const d = documentText(text)
  assert.equal(d.source(), text)
  d.change(4, 5, 'b')
  assert.equal(d.source(), text.replace('a:', 'b:'))
})
test('later draft survives old confirmation, conflict blocks leave', async () => {
  let resolve,
    seen = []
  const doc = documentWriter('a', 'r1', async (text, revision) => {
    seen.push([text, revision])
    if (text === 'b') await new Promise((r) => (resolve = r))
    else throw Error('conflict')
    return 'r2'
  })
  doc.change(0, 1, 'b')
  const save = doc.flush()
  await new Promise((r) => setImmediate(r))
  doc.change(0, 1, 'c')
  resolve()
  await assert.rejects(save)
  assert.ok(doc.dirty)
  assert.equal(doc.source(), 'c')
  assert.deepEqual(seen, [
    ['b', 'r1'],
    ['c', 'r2'],
  ])
})
test('recovered drafts retain their own BOM and mixed line endings before the first save', async () => {
  const source = '\ufeffone\r\ntwo\nend\r'
  let saved
  const doc = documentWriter(
    '',
    'missing',
    async (bytes) => {
      saved = bytes
      return 'new'
    },
    source,
  )
  assert.ok(doc.dirty)
  assert.equal(doc.text, 'one\ntwo\nend\n')
  await doc.flush()
  assert.equal(saved, source)
})
