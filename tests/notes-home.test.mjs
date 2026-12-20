import test from 'node:test'
import assert from 'node:assert/strict'
import { splitSearch, matchesNote, fuzzyScore } from '../src-tauri/notes-ui/search.mjs'
import {
  DEFAULT_HOME,
  normalizeHome,
  WIDGET_META,
  moveVisibleWidget,
  setWidgetEnabled,
} from '../src-tauri/notes-ui/home-model.mjs'
import { parseMarkdown } from '../src-tauri/notes-ui/markdown.mjs'

test('splitSearch and matchesNote handle Unicode NFC, multi-term tokens, C++/C#, and tags', () => {
  assert.deepEqual(splitSearch('C++ belajar #algoritma'), {
    literals: ['c++'],
    words: ['belajar', 'algoritma'],
    symbols: [],
  })
  const entry = { path: 'Notes/Café/Belajar C++.md', kind: 'markdown' }
  const doc = { title: 'Belajar C++ Dasar', tags: ['algoritma', 'kuliah'], outline: [{ title: 'Pointer' }] }
  // NFD decomposed e + combining acute matches NFC.
  assert.equal(matchesNote(entry, doc, 'caf\u0065\u0301 C++ #algoritma'), true)
  assert.equal(matchesNote(entry, doc, 'C#'), false)
  assert.equal(matchesNote(entry, doc, 'tidak-ada'), false)
  assert.equal(matchesNote(entry, doc, 'pointer dasar'), true)
  assert.equal(matchesNote({ path: 'Notes/Body.md' }, { text: 'quantum entanglement' }, 'entanglement'), true)
})

test('fuzzyScore ranks stem matches higher than deep parent folder substrings', () => {
  const stemMatch = fuzzyScore('Notes/Ekonomi/SpaceX and Capitalism.md', 'spcx')
  const folderMatch = fuzzyScore('SpaceX/Archive/Unrelated.md', 'spacex')
  const stemExact = fuzzyScore('Archive/SpaceX.md', 'spacex')
  assert.ok(stemMatch > 0)
  assert.ok(stemExact > folderMatch)
  assert.equal(fuzzyScore('Notes/Random.md', 'zzzz'), 0)
})

test('parseMarkdown extracts unchecked openTasks labels (skipping checked, max 6)', () => {
  const md = [
    '# Checklist',
    '- [ ] First open task',
    '- [x] Already done task',
    '- [ ] Second task',
    '- [ ] Third task',
    '- [ ] Fourth task',
    '- [ ] Fifth task',
    '- [ ] Sixth task',
    '- [ ] Seventh task ignored',
  ].join('\n')
  const parsed = parseMarkdown(md, { indexOnly: true })
  assert.equal(parsed.tasks.length, 8)
  assert.deepEqual(parsed.openTasks, [
    'First open task',
    'Second task',
    'Third task',
    'Fourth task',
    'Fifth task',
    'Sixth task',
  ])
})

test('normalizeHome defaults, toggles, reorders, and removes/re-adds all 9 widgets', () => {
  const def = normalizeHome(undefined)
  assert.equal(def.greeting, true)
  assert.equal(def.widgets.length, 9)
  assert.equal(Object.keys(WIDGET_META).length, 9)
  assert.deepEqual(
    def.widgets.map((w) => w.id),
    DEFAULT_HOME.widgets.map((w) => w.id),
  )

  const partial = normalizeHome({
    greeting: false,
    subtitle: 'Quiet space',
    widgets: [{ id: 'pinned', enabled: true }, { id: 'invalid', enabled: true }],
  })
  assert.equal(partial.greeting, false)
  assert.equal(partial.subtitle, 'Quiet space')
  assert.equal(partial.widgets[0].id, 'pinned')
  assert.equal(partial.widgets.length, 9)

  const hidden = setWidgetEnabled(def, 'recent', false)
  assert.equal(hidden.widgets.find((w) => w.id === 'recent').enabled, false)
  const restored = setWidgetEnabled(hidden, 'recent', true)
  assert.equal(restored.widgets.find((w) => w.id === 'recent').enabled, true)

  const moved = moveVisibleWidget(def, 'pinned', -1)
  assert.equal(moved.widgets[1].id, 'pinned')
  assert.equal(moved.widgets[2].id, 'recent')
})
