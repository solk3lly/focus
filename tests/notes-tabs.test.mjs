import test from 'node:test'
import assert from 'node:assert/strict'
import {
  initialTabState,
  openHomeTab,
  openFileTab,
  switchTab,
  closeTab,
  renameFileTab,
  applyStartup,
  tabShortcutAction,
} from '../src-tauri/notes-ui/tabs.mjs'

test('opening Home keeps note tabs open alongside it for switching back and forth', () => {
  let state = initialTabState()
  state = openFileTab(state, 'AGENTS.md', 'markdown')
  assert.equal(state.tabs.length, 1)
  assert.equal(state.tabs[0].path, 'AGENTS.md')

  state = openHomeTab(state)
  assert.equal(state.tabs.length, 2)
  const homeTab = state.tabs.find((t) => t.type === 'home')
  const noteTab = state.tabs.find((t) => t.path === 'AGENTS.md')
  assert.ok(homeTab && noteTab)
  assert.equal(state.activeTab, homeTab.id)

  // Clicking Home again focuses the existing Home tab rather than duplicating.
  state = openHomeTab(state)
  assert.equal(state.tabs.filter((t) => t.type === 'home').length, 1)

  // Switching back to noteTab works seamlessly.
  state = switchTab(state, noteTab.id)
  assert.equal(state.activeTab, noteTab.id)

  // Re-opening AGENTS.md focuses existing tab without duplicating.
  state = openFileTab(state, 'AGENTS.md', 'markdown', { newTab: true })
  assert.equal(state.tabs.filter((t) => t.path === 'AGENTS.md').length, 1)
})

test('closing the last remaining tab creates a Home tab and rename updates tab paths', () => {
  let state = openFileTab(initialTabState(), 'Inbox/Untitled 1.md', 'markdown')
  state = renameFileTab(state, 'Inbox/Untitled 1.md', 'Inbox/Meeting Notes.md')
  assert.equal(state.tabs[0].path, 'Inbox/Meeting Notes.md')

  state = closeTab(state, state.tabs[0].id)
  assert.equal(state.tabs.length, 1)
  assert.equal(state.tabs[0].type, 'home')
  assert.equal(state.activeTab, state.tabs[0].id)
})

test('tabShortcutAction handles Alt+T, Alt+W, Alt+[, Alt+], and Alt+1..9', () => {
  let state = openHomeTab(initialTabState())
  state = openFileTab(state, 'a.md', 'markdown', { newTab: true })
  state = openFileTab(state, 'b.md', 'code', { newTab: true })
  assert.equal(state.tabs.length, 3)

  assert.deepEqual(tabShortcutAction(state, { altKey: true, key: 't' }), { type: 'new-home' })
  assert.deepEqual(tabShortcutAction(state, { altKey: true, key: 'w' }), {
    type: 'close',
    tabId: state.activeTab,
  })
  assert.deepEqual(tabShortcutAction(state, { altKey: true, key: '[' }), {
    type: 'switch',
    tabId: state.tabs[1].id,
  })
  assert.deepEqual(tabShortcutAction(state, { altKey: true, key: ']' }), {
    type: 'switch',
    tabId: state.tabs[0].id,
  })
  assert.deepEqual(tabShortcutAction(state, { altKey: true, key: '2' }), {
    type: 'switch',
    tabId: state.tabs[1].id,
  })
  assert.deepEqual(tabShortcutAction(state, { altKey: true, key: '9' }), {
    type: 'switch',
    tabId: state.tabs[2].id,
  })
  assert.equal(tabShortcutAction(state, { altKey: false, key: 't' }), null)
})

test('applyStartup handles home, continue, and specific modes safely dropping deleted paths', () => {
  const available = new Map([
    ['a.md', { path: 'a.md', kind: 'markdown' }],
    ['b.py', { path: 'b.py', kind: 'code' }],
  ])
  const session = {
    tabs: [
      { id: 't1', type: 'home' },
      { id: 't2', type: 'file', path: 'a.md', kind: 'markdown' },
      { id: 't3', type: 'file', path: 'deleted.md', kind: 'markdown' },
    ],
    activeTab: 't3',
  }

  const homeMode = applyStartup({ mode: 'home', pages: [] }, session, available)
  assert.equal(homeMode.tabs.length, 1)
  assert.equal(homeMode.tabs[0].type, 'home')

  const cont = applyStartup({ mode: 'continue', pages: [] }, session, available)
  assert.equal(cont.tabs.length, 2)
  assert.deepEqual(
    cont.tabs.map((t) => t.path || 'home'),
    ['home', 'a.md'],
  )
  assert.equal(cont.activeTab, cont.tabs[1].id)

  const spec = applyStartup({ mode: 'specific', pages: ['b.py', 'gone.md'] }, session, available)
  assert.equal(spec.tabs.length, 1)
  assert.equal(spec.tabs[0].path, 'b.py')
  assert.equal(spec.tabs[0].kind, 'code')
})

test('tab limit refuses to silently drop an open tab beyond 24', () => {
  let state = initialTabState()
  for (let i = 1; i <= 24; i++) {
    state = openFileTab(state, `n${i}.md`, 'markdown', { newTab: true })
  }
  assert.equal(state.tabs.length, 24)
  const overflow = openFileTab(state, 'n25.md', 'markdown', { newTab: true })
  assert.equal(overflow.tabs.length, 24)
  assert.equal(overflow.tabs.some((t) => t.path === 'n24.md'), true)
  assert.equal(overflow.tabs.some((t) => t.path === 'n25.md'), false)
  const homeOverflow = openHomeTab(state, true)
  assert.equal(homeOverflow.tabs.length, 24)
  assert.equal(homeOverflow.tabs.some((t) => t.path === 'n24.md'), true)
})
