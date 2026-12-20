import test from 'node:test'
import assert from 'node:assert/strict'
import {
  rankQuickOpen,
  filterCommands,
  COMMAND_DEFS,
  inlineTrigger,
} from '../src-tauri/notes-ui/commands.mjs'

test('empty query prioritizes tabs, recents and pins and excludes hidden files', () => {
  const files = [
    '.private/x',
    'a',
    'b',
    'c',
    'd',
    ...Array.from({ length: 20 }, (_, i) => String(i)),
  ].map((path) => ({ path }))
  const items = rankQuickOpen(files, new Map(), { openPaths: ['d'], recentPaths: ['c'], pins: ['b'] })
  assert.deepEqual(
    items.slice(0, 3).map((f) => f.path),
    ['d', 'c', 'b'],
  )
  assert.equal(items.length, 15)
  assert.ok(!items.some((f) => f.path.startsWith('.')))
})
test('filename beats H1, tag and exact parent folder', () => {
  const files = ['Notes/spcx/foo.md', 'B.md', 'A.md', 'Notes/Ekonomi/SpaceX and Capitalism.md'].map(
    (path) => ({ path }),
  )
  const docs = new Map([
    ['A.md', { outline: [{ level: 1, title: 'spcx' }] }],
    ['B.md', { tags: ['spcx'] }],
  ])
  assert.deepEqual(rankQuickOpen(files, docs, { query: 'spcx' }), files.reverse())
})
test('commands have icons and match by label, group, keyword and shortcut', () => {
  assert.ok(COMMAND_DEFS.every((c) => c.icon))
  for (const term of ['heading', 'Format', 'header', 'ctrl alt 1'])
    assert.ok(filterCommands(COMMAND_DEFS, term).some((c) => c.id === 'h1'))
})
test('inline triggers respect URLs and completed links', () => {
  assert.equal(inlineTrigger('https://test'), null)
  assert.equal(inlineTrigger('a [[test]]'), null)
  assert.deepEqual(inlineTrigger('a [[test'), { type: 'wiki', query: 'test', length: 6 })
  assert.equal(inlineTrigger('/head').type, 'slash')
})
