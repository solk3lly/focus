import test from 'node:test'
import assert from 'node:assert/strict'
import { projectHome, resolveDefaultProductHref } from '../src/public/core/project-routes.mjs'
import { projectHost } from '../src-tauri/ui/project-host.mjs'
test('desktop routes, aliases, unknown and legacy bookmarks', () => {
  for (const [path, target] of Object.entries({
    '/': '/',
    '/focus': '/focus/',
    '/#stats': '/focus/',
    '/dot-dash/': '/dot-dash/',
    '/dot-dash/index.html': '/dot-dash/',
    '/alien': null,
  }))
    assert.equal(projectHome(new URL(path, 'tauri://localhost')), target)
  assert.equal(
    resolveDefaultProductHref({ defaultProduct: 'last-used', lastProduct: 'dot-dash' }),
    '/dot-dash/',
  )
})
test('failed startup retries in place and refuses unsafe navigation', async () => {
  let safe = false,
    calls = 0,
    visited = []
  const host = projectHost(
    async () => {
      if (!calls++) throw Error()
      return calls === 2 ? null : { user: 'A' }
    },
    async () => safe,
    (href) => visited.push(href),
  )
  assert.equal(host.status, 'starting')
  await host.retry()
  assert.equal(host.status, 'failed')
  await host.retry()
  assert.equal(host.status, 'signed-out')
  await Promise.all([host.retry(), host.retry()])
  assert.equal(host.status, 'ready')
  assert.equal(calls, 3)
  assert.equal(await host.switchProject('focus'), false)
  safe = true
  assert.equal(await host.switchProject('unknown'), false)
  await host.switchProject('dot-dash')
  assert.deepEqual(visited, ['/dot-dash/'])
})
test('the notes shell can read the shared timer until the signed-in session ends', async (t) => {
  const { notesSession } = await import('../src-tauri/ui/project-host.mjs')
  const { createPostgresClient } = await import('../src/public/core/postgres-client.mjs')
  const lifetime = new AbortController()
  globalThis.focusSession = notesSession({ user: 'A', sessionId: 'abc' }, lifetime.signal)
  t.after(() => {
    delete globalThis.focusSession
  })
  const calls = []
  const api = createPostgresClient({
    storage: null,
    fetch: async (url, opts) => {
      calls.push([url, opts.headers['X-Focus-Session']])
      return Response.json({
        revision: '1',
        viewMeta: { view: 'timer' },
        tables: {},
        active_timer: [],
        savedSessionIds: [],
        savedBreakIds: [],
      })
    },
  })
  const data = await api.loadProgress({ view: 'timer' })
  assert.equal(data.source, 'postgres')
  assert.deepEqual(calls, [['/api/data/rpc/focus_workspace', 'abc']])
  lifetime.abort()
  await assert.rejects(api.loadProgress({ view: 'timer' }), { status: 401 })
  assert.equal(calls.length, 1)
})
test('leaving the editor waits for drafts and pending transactions', async () => {
  const { readyToLeave } = await import('../src-tauri/ui/controls.mjs')
  let clean = false
  const desktop = { flushNotes: async () => clean }
  const client = {
    flushClientState: async () => true,
    clientStateSaved: async () => true,
    getClientState: () => ({ timer_pending: [] }),
  }
  const check = () => readyToLeave(desktop, client, () => 0, { quit: true })
  assert.equal(await check(), false)
  clean = true
  assert.equal(await check(), true)
  desktop.settingsBusy = () => true
  assert.equal(await check(), false)
  desktop.settingsBusy = () => false
  desktop.timerBusy = () => true
  assert.equal(await check(), false)
})
test('unavailable study routes leave the active editor mounted and can be retried', async () => {
  let up = false
  const visits = []
  const host = projectHost(
    async () => {
      if (!up) throw Error('offline')
      return { user: 'A' }
    },
    async () => true,
    (href) => visits.push(href),
  )
  await host.retry()
  assert.equal(await host.switchProject('focus'), false)
  assert.deepEqual(visits, [])
  up = true
  assert.equal(await host.switchProject('odd-subject'), true)
  assert.deepEqual(visits, ['/'])
})
test('signed-out users switching to Focus or Odd Subject are routed to /auth', async () => {
  const visits = []
  const host = projectHost(
    async () => null,
    async () => true,
    (href) => visits.push(href),
  )
  await host.retry()
  assert.equal(host.status, 'signed-out')
  assert.equal(await host.switchProject('focus'), true)
  assert.equal(await host.switchProject('odd-subject'), true)
  assert.equal(await host.switchProject('dot-dash'), true)
  assert.deepEqual(visits, ['/auth?next=%2Ffocus%2F', '/auth?next=%2F', '/dot-dash/'])
})
