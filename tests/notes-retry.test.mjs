import test from 'node:test'
import assert from 'node:assert/strict'
import { profileStore } from '../src-tauri/ui/profile.mjs'
import { projectHost } from '../src-tauri/ui/project-host.mjs'

test('a paused study retry finishes before the next profile is bound', { timeout: 5000 }, async () => {
  // One failure and one deliberately paused study write precede a queued bind.
  const raw = (owner, notesZoom, pending) =>
    JSON.stringify({
      version: 2,
      preferences: { dotDash: { notesZoom } },
      device: { owner, seeded: true, pending },
    })
  const files = new Map([
    ['', raw('A', 110, true)],
    ['B', raw('B', 180, false)],
  ])
  const events = []
  const profile = profileStore(async (op, { account, text }) => {
    if (op === 'write') {
      files.set(account, text)
      events.push(['write', JSON.parse(text).device.owner, JSON.parse(text).device.pending])
    }
    return { text: files.get(account), revision: 'fixed' }
  })
  await profile.load()
  const offline = async (_, owner) => {
    events.push(['offline', owner])
    throw Error('offline')
  }
  await profile.bind('A', {}, {}, offline)
  assert.equal(profile.pendingStudy, true)
  let release
  const paused = new Promise((resolve) => {
    release = resolve
  })
  let started
  const active = new Promise((resolve) => {
    started = resolve
  })
  const retry = profile.retry(async (values, who) => {
    events.push(['retry', who, values.notesZoom])
    started()
    await paused
    return false
  })
  await active
  const bind = profile.bind('B', {}, {}, async (_, owner) => events.push(['unexpected', owner]))
  assert.equal(profile.owner, 'A')
  release()
  await Promise.all([retry, bind, profile.settled()])
  assert.equal(profile.owner, 'B')
  assert.equal(profile.values.notesZoom, 180)
  assert.equal(profile.pendingStudy, false)
  assert.deepEqual(events, [
    ['offline', 'A'],
    ['retry', 'A', 110],
  ])
  let attempt = 0
  const host = projectHost(
    async () => {
      if (!attempt++) throw Error('offline')
      return { user: 'B' }
    },
    async () => true,
    () => {},
  )
  for (const wanted of ['failed', 'ready']) {
    await Promise.all([host.retry(), host.retry()])
    assert.equal(host.status, wanted)
  }
  assert.equal(attempt, 2)
})
