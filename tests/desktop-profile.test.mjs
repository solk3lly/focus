import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeProfile, encodeProfile, profileStore } from '../src-tauri/ui/profile.mjs'
test('v1 migration, v2 round trip and no runtime fields', () => {
  const { preferences, warnings } = decodeProfile({
    version: 1,
    preferences: { appearance: 'dark', retired: 1 },
  })
  assert.ok(warnings.length)
  const data = encodeProfile({
    ...preferences,
    folderProgress: { style: 'Wave' },
    defaultProduct: 'dot-dash',
    timer_pending: [1],
    token: 'secret',
    path: '/private',
  })
  assert.deepEqual(Object.keys(data.preferences), ['shared', 'focus', 'oddSubject', 'dotDash'])
  assert.doesNotMatch(JSON.stringify(data), /private|secret|timer_pending/)
  const flat = decodeProfile(JSON.stringify(data)).preferences
  assert.equal(flat.folderProgress.style, 'Wave')
  assert.equal(flat.appearance, 'dark')
  assert.equal(flat.defaultProduct, 'dot-dash')
  for (const raw of [
    '{',
    { version: 4 },
    { version: 1, preferences: { appearance: 'bogus' } },
    { version: 2, preferences: { dotDash: { folderProgress: { style: 'wrong' } } } },
  ])
    assert.throws(() => decodeProfile(raw))
})
test('offline preferences survive first account and failed projection, editor changes never use SQL', async () => {
  let file = null,
    rev = 0,
    calls = 0
  const store = profileStore(async (op, args) => {
    if (op === 'write') {
      file = args.text
      rev++
    }
    return { text: file, revision: String(rev) }
  })
  await store.load()
  await store.applyProfile({ appearance: 'dark' }, '0')
  await store.bind('A', { appearance: 'light', locale: 'id-ID' }, { dailyGoalMinutes: 300 }, async () => {
    calls++
    throw Error()
  })
  assert.equal(store.values.appearance, 'dark')
  assert.equal(store.values.dailyGoalMinutes, 300)
  await store.applyProfile({ folderProgress: { style: 'Classic' } }, store.revision)
  assert.equal(calls, 0)
  await assert.rejects(store.applyProfile({ appearance: 'light' }, '0'))
  const result = await store.applyProfile({ dailyGoalMinutes: 380 }, store.revision)
  assert.ok(result.pendingStudy)
  await store.retry(async () => {
    calls++
  })
  assert.equal(calls, 2)
  assert.equal(store.pendingStudy, false)
})
test('portable changes outside Settings stay local while transactions still reach Focus', async () => {
  const { splitPatch } = await import('../src-tauri/ui/profile.mjs')
  const { local, remote } = splitPatch(
    {
      appearance: 'dark',
      reading_preferences: { fontSize: 19 },
      study_options: { lastProduct: 'focus' },
      timer_pending: [{ id: 'a' }],
    },
    {},
  )
  assert.equal(local.appearance, 'dark')
  assert.equal(local['reading.fontSize'], 19)
  assert.deepEqual(remote, { study_options: { lastProduct: 'focus' }, timer_pending: [{ id: 'a' }] })
})
test('legacy progress, profile corruption and shortcuts', async () => {
  const { warnings, preferences } = decodeProfile({
    version: 1,
    preferences: {
      progress: { style: 'Wave', direction: 'alternate' },
      shortcutBindings: { toggleTimer: 's', toggleBreak: 's' },
    },
  })
  assert.equal(preferences.folderProgress.style, 'Wave')
  assert.ok(warnings.length)
  assert.equal(preferences.shortcutBindings, undefined)
  let stored = 'bad json'
  const store = profileStore(async (op, args) => {
    if (op === 'write') throw Error('Disk full')
    return { revision: 'r', text: stored }
  })
  await store.load()
  assert.equal(store.damaged, true)
  await assert.rejects(store.applyProfile({ appearance: 'dark' }, 'r'))
  assert.equal(store.revision, 'r')
  assert.deepEqual(store.values, {})
})
test('switching accounts cannot replay queued settings onto another owner', async () => {
  let writes = 0,
    owner = ''
  const store = profileStore(async (op, args) => ({ revision: String(++writes), text: null }))
  await store.load()
  await store.bind('A', {}, { dailyGoalMinutes: 200 }, async () => {
    throw Error('offline')
  })
  await store.applyProfile({ dailyGoalMinutes: 220 }, store.revision)
  assert.ok(store.pendingStudy)
  await store.bind('B', {}, { dailyGoalMinutes: 300 }, async (_, id) => {
    owner = id
  })
  assert.equal(owner, '')
  assert.equal(store.values.dailyGoalMinutes, 300)
  await store.applyProfile({ dailyGoalMinutes: 320 }, store.revision)
  assert.equal(owner, 'B')
})
test('account without a settings row still owns its pending changes', async () => {
  const files = new Map()
  const store = profileStore(async (op, { account, text }) => {
    if (op === 'write') files.set(account, text)
    return { text: files.get(account), revision: String(files.size) }
  })
  await store.load()
  await store.bind('A', {}, {}, async () => false)
  await store.applyProfile({ dailyGoalMinutes: 220 }, store.revision)
  assert.ok(store.pendingStudy)
  assert.equal(JSON.parse(files.get('')).device.owner, 'A')
  const writes = []
  await store.bind('B', {}, { dailyGoalMinutes: 300 }, async (values) => writes.push(values))
  assert.deepEqual(writes, [])
  assert.equal(store.values.dailyGoalMinutes, 300)
})
test('a conflict with a built-in shortcut or unsupported key preserves other preferences', () => {
  for (const binding of [{ toggleTimer: 'b' }, { toggleTimer: 'Alt+5' }, { obsolete: 'x' }]) {
    const { preferences, warnings } = decodeProfile({
      version: 1,
      preferences: { appearance: 'light', shortcutBindings: binding },
    })
    assert.equal(preferences.appearance, 'light')
    assert.ok(warnings.length)
    assert.equal(preferences.shortcutBindings, undefined)
  }
})
test('Settings controller saves and cancels offline, then exports and restores the portable registry', async (t) => {
  const { SETTINGS_REGISTRY, resolveEffectiveSettings } =
    await import('../src/shared/settings-registry.mjs')
  const { createSettingsController } = await import('../src/public/core/settings-controller.mjs')
  const { resetClientState } = await import('../src/public/core/client-state.mjs')
  const { overlay } = await import('../src-tauri/ui/profile.mjs')
  let file,
    exported,
    sql = 0
  const io = async (op, args) => {
    if (op === 'write') file = args.text
    if (op === 'export') exported = args.text
    return { revision: String(file?.length || 0), text: file }
  }
  const profile = profileStore(io)
  await profile.load()
  globalThis.focusDesktop = { profile, applyPreferences: (c) => overlay(c, profile.values) }
  t.after(() => {
    delete globalThis.focusDesktop
    resetClientState()
  })
  resetClientState()
  const c = createSettingsController({
    saveUserSettings: () => {
      sql++
    },
  })
  c.open()
  c.setValue('notesFontSize', 19)
  c.discard()
  assert.equal(file, undefined)
  c.open()
  c.batchSet({
    notesFontSize: 20,
    notesWrap: false,
    folderProgress: { style: 'Segments' },
    appearance: 'dark',
    'reading.fontSize': 21,
    defaultProduct: 'dot-dash',
  })
  assert.equal((await c.save()).ok, true)
  assert.equal(sql, 0)
  await profile.export()
  const restored = decodeProfile(exported)
  assert.equal(restored.warnings.length, 0)
  const portable = SETTINGS_REGISTRY.filter((d) => !d.webOnly)
  assert.equal(Object.keys(restored.preferences).length, portable.length)
  assert.equal(portable.length, 105)
  assert.doesNotMatch(exported, /device|timer_pending|sessionId|\/home\//)
  assert.equal(restored.preferences.notesZoom, 100)
  assert.equal(restored.preferences.notesQuickCapture, false)
  assert.equal(restored.preferences.notesStartup.mode, 'home')
  assert.equal(restored.preferences.notesHome.widgets.length, 9)
  assert.throws(() =>
    decodeProfile({
      version: 2,
      preferences: { dotDash: { notesStartup: { mode: 'bogus', pages: [] } } },
    }),
  )
  assert.throws(() => decodeProfile({ version: 2, preferences: { dotDash: { notesZoom: 999 } } }))
  file = null
  const other = profileStore(io)
  await other.load()
  await other.applyProfile(restored.preferences, other.revision)
  const restart = profileStore(io)
  await restart.load()
  const resolved = resolveEffectiveSettings({
    clientState: overlay({}, restart.values),
    userSettings: restart.goals,
  }).values
  assert.equal(resolved.notesFontSize, 20)
  assert.equal(resolved.notesWrap, false)
  assert.equal(resolved.folderProgress.style, 'Segments')
  assert.equal(resolved['reading.fontSize'], 21)
  assert.equal(resolved.defaultProduct, 'dot-dash')
  assert.equal(resolved.appearance, 'dark')
})
test('a failed settings read defers writing until the remaining study fields can be recovered', async () => {
  const store = profileStore(async () => ({ revision: 'a' }))
  await store.load()
  const writes = []
  let restored = null
  await store.bind(
    'A',
    {},
    null,
    async (v) => writes.push(v),
    async () => restored,
  )
  await store.applyProfile({ dailyGoalMinutes: 260 }, store.revision)
  assert.equal(writes.length, 0)
  assert.equal(store.pendingStudy, true)
  restored = { dailyGoalMinutes: 120, dayStartHour: 6, timeZone: 'Asia/Jakarta', streakMinMinutes: 20 }
  await store.retry()
  assert.equal(writes.length, 1)
  assert.equal(writes[0].dailyGoalMinutes, 260)
  assert.equal(writes[0].dayStartHour, 6)
  assert.equal(writes[0].timeZone, 'Asia/Jakarta')
  assert.equal(store.pendingStudy, false)
})
test('resetting and amending a nested visual control never sends preference fields to SQL', async () => {
  const { splitPatch } = await import('../src-tauri/ui/profile.mjs')
  const { local, remote } = splitPatch(
    {
      ui_preferences: { folderProgress: { speed: 1 } },
      ui_preferences_unset: ['notesWrap', 'folderProgress.radius'],
    },
    { ui_preferences: { folderProgress: { style: 'Wave', speed: 1 } } },
  )
  assert.deepEqual(remote, {})
  assert.equal(local.notesWrap, true)
  assert.deepEqual(local.folderProgress, { style: 'Wave', speed: 1 })
})
test('profile.load resets stale in-memory state when the next profile file is absent', async () => {
  let text = JSON.stringify({
    version: 2,
    preferences: { shared: { appearance: 'dark' }, focus: {}, oddSubject: {}, dotDash: {} },
    device: { owner: 'user-a', pending: true, seeded: true },
  })
  const store = profileStore(async () => ({ text, revision: text ? 'r1' : 'r0' }))
  await store.load()
  assert.equal(store.values.appearance, 'dark')
  assert.equal(store.pendingStudy, true)
  text = null
  await store.load()
  assert.deepEqual(store.values, {})
  assert.equal(store.pendingStudy, false)
  assert.equal(store.damaged, false)
  assert.equal(store.hasFile, false)
})
