import test from 'node:test'
import assert from 'node:assert/strict'
import { scanUiState } from '../src-tauri/notes-ui/scan-state.mjs'
import { sortTreeEntries } from '../src-tauri/notes-ui/sidebar-tree.mjs'

test('active scan stays hidden before 300ms anti-flicker delay', () => {
  const early = scanUiState(
    { phase: 'discover', found: 5, processed: 2, failed: [] },
    { modalOpen: true, elapsedMs: 120, completionElapsedMs: 0 },
  )
  assert.equal(early.showModal, false)
  const late = scanUiState(
    { phase: 'index', found: 50, processed: 10, failed: [] },
    { modalOpen: true, elapsedMs: 400, completionElapsedMs: 0 },
  )
  assert.equal(late.showModal, true)
})

test('sortTreeEntries pins Inbox first and keeps files nested under their parent folder', () => {
  const input = [
    { path: 'Beta', dir: true },
    { path: 'Alpha/note.md' },
    { path: 'Inbox/idea.md' },
    { path: 'Alpha', dir: true },
    { path: 'Alpha/Sub', dir: true },
    { path: 'Alpha/Sub/deep.md' },
    { path: 'Inbox', dir: true },
    { path: 'root.md' },
  ]
  assert.deepEqual(
    sortTreeEntries(input).map((e) => e.path),
    [
      'Inbox',
      'Inbox/idea.md',
      'Alpha',
      'Alpha/Sub',
      'Alpha/Sub/deep.md',
      'Alpha/note.md',
      'Beta',
      'root.md',
    ],
  )
})

test('fast scans under 300ms with zero errors never pop the modal', () => {
  const ui = scanUiState(
    { phase: 'done', found: 12, processed: 12, failed: [] },
    { modalOpen: true, elapsedMs: 180, completionElapsedMs: 0 },
  )
  assert.equal(ui.showModal, false)
  assert.equal(ui.autoClose, true)
  assert.equal(ui.showMiniPill, false)
  assert.equal(ui.phaseLabel, 'Ready')
})

test('completed scan with zero errors shows brief success then auto-closes', () => {
  const fresh = scanUiState(
    { phase: 'done', found: 629, processed: 629, failed: [] },
    { modalOpen: true, elapsedMs: 2500, completionElapsedMs: 200 },
  )
  assert.equal(fresh.showModal, true)
  assert.equal(fresh.showSuccess, true)
  assert.equal(fresh.autoClose, true)
  assert.equal(fresh.showErrorReport, false)
  assert.notEqual(fresh.phaseLabel, 'done')

  const after = scanUiState(
    { phase: 'done', found: 629, processed: 629, failed: [] },
    { modalOpen: true, elapsedMs: 3300, completionElapsedMs: 800 },
  )
  assert.equal(after.showModal, false)
  assert.equal(after.autoClose, true)
})

test('scan with failed files keeps error report open and requires Finish', () => {
  const ui = scanUiState(
    { phase: 'partial', found: 100, processed: 100, failed: ['broken.md'] },
    { modalOpen: true, elapsedMs: 1500, completionElapsedMs: 1500 },
  )
  assert.equal(ui.showModal, true)
  assert.equal(ui.showErrorReport, true)
  assert.equal(ui.autoClose, false)
  assert.equal(ui.phaseLabel, 'Completed with issues')
})

test('sidebar mini pill appears only during background scan or transient flash, never stuck', () => {
  const running = scanUiState(
    { phase: 'index', found: 629, processed: 200, failed: [] },
    { modalOpen: false, elapsedMs: 1000, completionElapsedMs: 0 },
  )
  assert.equal(running.showMiniPill, true)
  assert.equal(running.showSuccess, false)
  assert.equal(running.phaseLabel, 'Reading files')

  const flash = scanUiState(
    { phase: 'done', found: 629, processed: 629, failed: [] },
    { modalOpen: false, elapsedMs: 2000, completionElapsedMs: 400 },
  )
  assert.equal(flash.showMiniPill, true)
  assert.equal(flash.showSuccess, true)

  const settled = scanUiState(
    { phase: 'done', found: 629, processed: 629, failed: [] },
    { modalOpen: false, elapsedMs: 3500, completionElapsedMs: 1500 },
  )
  assert.equal(settled.showMiniPill, false)

  const cancelled = scanUiState(
    { phase: 'cancelled', found: 629, processed: 200, failed: [] },
    { modalOpen: false, elapsedMs: 1200, completionElapsedMs: 100 },
  )
  assert.equal(cancelled.showMiniPill, false)

  const silent = scanUiState(
    { phase: 'index', found: 629, processed: 200, failed: [], silent: true },
    { modalOpen: false, elapsedMs: 1000, completionElapsedMs: 0 },
  )
  assert.equal(silent.showMiniPill, false)
})
