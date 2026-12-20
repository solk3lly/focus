import test from 'node:test'
import assert from 'node:assert/strict'
import { folderJob, percent } from '../src-tauri/ui/notes/folder-job.mjs'
test('unknown, zero and partial totals', () => {
  assert.equal(percent({ total: null }), null)
  assert.equal(percent({ total: 0 }), 100)
  assert.equal(percent({ processed: 684, total: 1000 }), 68)
})
test('ignore stale jobs and preserve failed entries for retry', () => {
  const job = folderJob('B', 2)
  assert.equal(job.accept({ workspaceId: 'A', jobId: 1, phase: 'done' }), false)
  assert.equal(job.accept({ workspaceId: 'B', jobId: 2, phase: 'partial', failed: ['one'] }), true)
  assert.deepEqual(job.failed, ['one'])
  job.cancel()
  assert.equal(job.accept({ workspaceId: 'B', jobId: 2, phase: 'done' }), false)
})
