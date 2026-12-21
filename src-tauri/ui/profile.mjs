const registry = await import(
  typeof window === 'undefined' ? '../../src/shared/settings-registry.mjs' : '/shared/settings-registry.mjs'
)
const {
  SETTINGS_REGISTRY,
  validatePreferencesImport,
  buildRegistryPatch,
  resolveEffectiveSettings,
  getSettingDefinition,
} = registry
registry.registerNotesPreferences()
const { detectShortcutConflicts } = await import(
  typeof window === 'undefined' ? '../../src/public/core/shortcuts.mjs' : '/core/shortcuts.mjs'
)
const groups = ['shared', 'focus', 'oddSubject', 'dotDash']
const notes = new Set([
  'notesWrap',
  'notesFontSize',
  'folderProgress',
  'dailyCalendar',
  'notesHome',
  'notesStartup',
  'notesZoom',
  'notesQuickCapture',
])
const group = (d) =>
  notes.has(d.key)
    ? 'dotDash'
    : d.section === 'reading' || d.key.startsWith('oddTheme')
      ? 'oddSubject'
      : ['timer', 'goals', 'calendar', 'statistics'].includes(d.section)
        ? 'focus'
        : 'shared'
const study = (k) => getSettingDefinition(k)?.storage.kind === 'userSettings'
const object = (x) => x && typeof x === 'object' && !Array.isArray(x)
export function encodeProfile(values) {
  const preferences = Object.fromEntries(groups.map((key) => [key, {}]))
  for (const d of SETTINGS_REGISTRY) {
    if (!d.webOnly && Object.hasOwn(values, d.key)) preferences[group(d)][d.key] = values[d.key]
  }
  return { version: 2, preferences }
}
export function decodeProfile(raw) {
  const size = new TextEncoder().encode(typeof raw === 'string' ? raw : JSON.stringify(raw)).length
  if (size > 262144) throw Error('Maximum profile size is 256 KiB')
  const bundle = typeof raw === 'string' ? JSON.parse(raw) : raw
  if (!object(bundle?.preferences) || ![1, 2].includes(bundle.version))
    throw Error('Invalid settings file or version')
  const entries = Object.create(null)
  if (bundle.version === 1) Object.assign(entries, bundle.preferences)
  else
    for (const [section, options] of Object.entries(bundle.preferences)) {
      if (!groups.includes(section) || !object(options)) throw Error('Invalid settings group')
      for (const [key, value] of Object.entries(options)) {
        const def = getSettingDefinition(key)
        if (def && section !== group(def)) throw Error('Misplaced setting: ' + key)
        entries[key] = value
      }
    }
  if (entries.progress && !entries.folderProgress) {
    entries.folderProgress = entries.progress
    delete entries.progress
  }
  const warnings = []
  if (
    'shortcutBindings' in entries &&
    (!registry.validateSettingValue('shortcutBindings', entries.shortcutBindings).valid ||
      detectShortcutConflicts(entries.shortcutBindings).length)
  ) {
    delete entries.shortcutBindings
    warnings.push('Unavailable or conflicting shortcuts skipped')
  }
  const result = validatePreferencesImport({ version: 1, preferences: { ...entries } })
  if (!result.ok) throw Error(result.errors.join(' · '))
  warnings.push(...result.skippedKeys)
  const preferences = result.preferences
  delete preferences.browserNotifications
  return { version: 2, preferences, warnings }
}
export function overlay(client, values) {
  const p = buildRegistryPatch(values, client)
  return {
    ...client,
    ...p.columnPatch,
    study_options: { ...client?.study_options, ...p.studyOptionsPatch },
    reading_preferences: { ...client?.reading_preferences, ...p.readingPatch },
    ui_preferences: { ...client?.ui_preferences, ...p.uiPreferencesPatch },
  }
}
export function profileStore(io) {
  let values = {},
    revision = '',
    project,
    reloadGoals,
    owner,
    pending = false,
    damaged = false,
    seeded = false
  let queue = Promise.resolve(),
    account = '',
    hasFile = false
  const fileIO = (op, args) => io(op, { ...args, account })
  const serial = (fn) => {
    const result = queue.then(fn)
    queue = result.catch(() => {})
    return result
  }
  async function write(next) {
    const data = encodeProfile(next)
    const clean = decodeProfile(data).preferences
    data.preferences = encodeProfile(clean).preferences
    const result = await fileIO('write', {
      revision,
      text: JSON.stringify({ ...data, device: { owner, pending, seeded } }, null, 2),
      recover: damaged,
    })
    values = clean
    revision = result.revision
    damaged = false
    hasFile = true
  }
  async function retry(fn = project) {
    if (!pending || !fn || !owner) return
    try {
      if (!seeded) {
        const goals = await reloadGoals?.()
        if (goals == null) return
        const restored = resolveEffectiveSettings({ userSettings: goals }).values
        const next = { ...values }
        for (const [key, v] of Object.entries(restored)) if (study(key) && !(key in next)) next[key] = v
        seeded = true
        try {
          await write(next)
        } catch (error) {
          seeded = false
          throw error
        }
      }
      if ((await fn(values, owner)) === false) return
      pending = false
      await write(values)
    } catch {
      pending = true
    }
  }
  const store = {
    get values() {
      return values
    },
    get revision() {
      return revision
    },
    get pendingStudy() {
      return pending
    },
    get damaged() {
      return damaged
    },
    get hasFile() {
      return hasFile
    },
    get owner() {
      return owner
    },
    settled: () => queue,
    saveDirect(patch) {
      return serial(async () => {
        if (damaged) throw Error('Restore the damaged profile first')
        if (Object.entries(patch).some(([k, v]) => JSON.stringify(values[k]) !== JSON.stringify(v)))
          await write({ ...values, ...patch })
      })
    },
    get goals() {
      return buildRegistryPatch(values).userSettingsPatch
    },
    async load() {
      const state = await fileIO('read', {})
      revision = state.revision
      hasFile = Boolean(state.text)
      if (state.text)
        try {
          const raw = JSON.parse(state.text)
          values = decodeProfile(raw).preferences
          owner = raw.device?.owner
          pending = !!raw.device?.pending
          seeded = raw.device?.seeded ?? Boolean(owner)
          damaged = false
          return
        } catch {
          // Keep the revision for recovery, but drop the previous account's state.
        }
      values = {}
      owner = undefined
      pending = false
      seeded = false
      damaged = hasFile
      project = undefined
      reloadGoals = undefined
    },
    backup: async () => decodeProfile((await fileIO('backup', {})).text).preferences,
    export: () =>
      io('export', {
        text: JSON.stringify(encodeProfile({ ...resolveEffectiveSettings().values, ...values }), null, 2),
      }),
    bind(user, client, goals, save, reload) {
      return serial(async () => {
        if (damaged) return
        const previous = owner
        if (previous && previous !== user) {
          // Do not replay another account's failed goal change into this account.
          project = undefined
          account = user
          owner = undefined
          values = {}
          seeded = false
          pending = false
          await store.load()
          if (damaged || (owner && owner !== user)) throw Error('Account profile mismatch')
        }
        if (!seeded) {
          const legacy = resolveEffectiveSettings({ clientState: client, userSettings: goals }).values
          const seed = { ...legacy, ...values }
          if (goals == null)
            for (const k of Object.keys(seed)) if (study(k) && !Object.hasOwn(values, k)) delete seed[k]
          owner = user
          seeded = goals != null
          try {
            await write(seed)
          } catch (error) {
            seeded = false
            throw error
          }
        }
        project = save
        reloadGoals = reload
        await retry()
      })
    },
    retry: (fn) => serial(() => retry(fn)),
    applyProfile(changes, expectedRevision, save) {
      return serial(async () => {
        if (expectedRevision !== revision) throw Error('Settings changed. Reopen Settings.')
        const updateStudy = Object.keys(changes).some(study)
        const wasPending = pending
        if (updateStudy) pending = true
        try {
          await write({ ...values, ...changes })
        } catch (e) {
          pending = wasPending
          throw e
        }
        if (updateStudy && project) await retry(save || project)
        return { revision, pendingStudy: pending }
      })
    },
  }
  return store
}

// Direct theme/Reader controls use the same file as Settings. Only operational
// fields (active timer, handoffs, recents etc.) continue to the study backend.
export function splitPatch(patch, client) {
  const remote = structuredClone(patch),
    local = {}
  const stores = {
    column: remote,
    uiPreferences: remote.ui_preferences,
    readingPreferences: remote.reading_preferences,
    studyOptions: remote.study_options,
    studyOptionsDesktop: remote.study_options?.desktop,
  }
  if (Array.isArray(remote.ui_preferences_unset)) {
    remote.ui_preferences_unset = remote.ui_preferences_unset.filter((full) => {
      const [key] = full.split('.')
      const def = SETTINGS_REGISTRY.find(
        (d) => d.storage.kind === 'uiPreferences' && d.storage.path === key,
      )
      if (!def || def.webOnly) return true
      local[def.key] = client.ui_preferences?.[key] ?? def.default
      return false
    })
    if (!remote.ui_preferences_unset.length) delete remote.ui_preferences_unset
  }
  for (const def of SETTINGS_REGISTRY) {
    const { kind, path } = def.storage,
      store = stores[kind]
    if (!store || !Object.hasOwn(store, path) || def.webOnly) continue
    const value =
      store[path] === null
        ? def.default
        : kind === 'uiPreferences'
          ? (client.ui_preferences?.[path] ?? store[path])
          : store[path]
    if (registry.validateSettingValue(def.key, value).valid) local[def.key] = value
    delete store[path]
  }
  for (const [obj, key] of [
    [remote.study_options, 'desktop'],
    [remote, 'study_options'],
    [remote, 'reading_preferences'],
    [remote, 'ui_preferences'],
  ]) {
    if (object(obj?.[key]) && !Object.keys(obj[key]).length) delete obj[key]
  }
  return { remote, local }
}
