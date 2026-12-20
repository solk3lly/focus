import { readyToLeave, connectSharedTimer } from './controls.mjs'
import { desktopFetch } from './transport.mjs'
import * as timer from './core/timer.mjs'
import { desktopClock } from './clock.mjs'
import {
  projectHome,
  NOTES_HOME,
  FOCUS_HOME,
  ODD_HOME,
  resolveDefaultProductHref,
} from './core/project-routes.mjs'
import { registerSettings, whatsNew } from './settings.mjs'

const { invoke } = window.__TAURI__.core
let writes = 0
let quitting = false
let stateClient
import { projectHost, notesSession } from './project-host.mjs'
import { profileStore, overlay, decodeProfile, splitPatch } from './profile.mjs'
const profileIO = (op, args = {}) => invoke('settings_profile', { op, args })
const profile = profileStore(profileIO)
const root = document.documentElement
const home = projectHome(new URL(location.href))
const notes = home === NOTES_HOME
const desktop = (window.focusDesktop = {
  origin: location.protocol + '//' + location.host,
  view: (mode) => invoke('timer_view', { mode }),
  profile,
  decodeProfile,
  splitPatch,
  applyPreferences: (client) => overlay(client, profile.values),
})
const prepareLeave = async (reason) => {
  if(desktop.captureBusy?.())return false
  await profile.settled()
  return (
    !desktop.preferenceError &&
    (await readyToLeave(desktop, stateClient, () => writes, { quit: reason !== 'switch' }))
  )
}
const host = projectHost(startStudy, prepareLeave, (href) => location.assign(href), retry)
desktop.switchProject = host.switchProject
desktop.service = host
let connected = false

window.requestFocusQuit = async () => {
  if (quitting) return
  quitting = true
  try {
    if (!(await prepareLeave('quit'))) throw Error()
    await invoke('quit_after_save')
  } catch {
    await invoke('show_workspace').catch(() => {})
    window.alert('Focus is still open. Finish or retry pending saves before quitting.')
  } finally {
    quitting = false
  }
}

window.fetch = desktopFetch(
  async (command, args) => {
    if (args.request.method === 'GET') return invoke(command, args)
    writes++
    try {
      return await invoke(command, args)
    } finally {
      writes--
    }
  },
  window.fetch.bind(window),
  location,
  () => window.focusSessionId,
)

async function startStudy() {
  await invoke('start_study')
  const session = await fetch('/auth/session')
  if (session.status === 401) return null
  if (!session.ok) {
    const reason = await session.json().catch(() => ({}))
    throw Error(
      reason.error_code === 'keyring_unavailable'
        ? 'Unlock the desktop keyring'
        : 'Study service unavailable',
    )
  }
  return session.json()
}
function appearance() {
  const state = window.focusClientState
  root.lang = state.locale || 'id-ID'
  root.dataset.appearance = state.appearance || 'auto'
  root.dataset.accent = state.accent || 'spruce'
}
function syncSwitchers() {
  const signedOut = !host.info
  for (const el of document.querySelectorAll('project-switcher')) {
    if (signedOut) el.setAttribute('sign-in', '')
    else el.removeAttribute('sign-in')
  }
}
desktop.owner = () => host.info?.user || null
window.addEventListener('study-state', syncSwitchers)
async function connect(info) {
  if (!info || connected) return
  const { fetchUserSettingsAndSubjects, saveUserSettingsDirect } =
    await import('/core/settings-controller.mjs')
  Object.assign(window, {
    focusMemberId: info.user,
    focusSessionId: info.sessionId,
    focusUserEmail: info.email,
  })
  async function loadGoals() {
    const result = await fetchUserSettingsAndSubjects()
    return result.settingsAvailable ? result.userSettings : null
  }
  const offlinePrefs = { ...profile.values }
  const offlineOwner = profile.owner
  await profile.load()
  const seedState =
    !profile.hasFile &&
    (!offlineOwner || offlineOwner === info.user) &&
    Object.keys(offlinePrefs).length
      ? overlay(info.state || {}, offlinePrefs)
      : info.state || {}
  const userSettings = await loadGoals()
  await profile.bind(
    info.user,
    seedState,
    userSettings,
    async (values, owner) => {
      if (owner !== window.focusMemberId) throw Error('Account changed')
      await saveUserSettingsDirect(values)
    },
    loadGoals,
  )
  stateClient.resetClientState(info.state)
  appearance()
  root.dataset.signedIn = 'true'
  delete root.dataset.authGate
  syncSwitchers()
  const readClockPrefs = () => {
    const cs = stateClient.getClientState()
    return {
      desktop: cs.study_options?.desktop || {},
      ui: cs.ui_preferences || {},
      timeZone:
        desktop.app?.state?.snapshot?.settings?.timeZone ||
        profile.values.timeZone ||
        userSettings?.timeZone,
    }
  }
  desktop.syncTimer = desktopClock(invoke, info.sessionId, timer, () => root.lang, readClockPrefs)
  if (notes) {
    const lifetime = new AbortController()
    window.focusSession = notesSession(info, lifetime.signal)
    window.addEventListener('pagehide', () => lifetime.abort(), { once: true })
  } else await import('/session.js')
  stateClient.onClientStateChange((_, source) => {
    if (desktop.app && (source === 'remote' || source === 'local'))
      desktop.syncTimer(desktop.app.state.timer, desktop.app.state.idleGap)
  })
  connected = true
  if (home !== FOCUS_HOME) await connectSharedTimer(desktop, stateClient)
}
let reconnecting
function retry() {
  if (!reconnecting)
    reconnecting = host
      .retry()
      .then(() => host.info && connect(host.info))
      .catch(() => {
        host.status = 'failed'
        host.error = 'Study service unavailable'
      })
      .finally(() => {
        reconnecting = null
        window.dispatchEvent(new Event('study-state'))
      })
  return reconnecting
}
desktop.retryStudy = retry

async function boot() {
  const url = new URL(location.href)
  const auth = ['/auth', '/auth.html'].includes(url.pathname)
  await profile.load()
  if (url.searchParams.has('launch')) {
    url.searchParams.delete('launch')
    history.replaceState(null, '', url.pathname + url.search + url.hash)
    await host.retry()
    if (host.info) {
      await profile.load()
      const desired = resolveDefaultProductHref({
        defaultProduct: profile.values.defaultProduct || 'focus',
        lastProduct: await profileIO('recent'),
      })
      if (desired !== home) return location.replace(desired)
    }
  }
  if (home && home !== url.pathname) return location.replace(home + url.search + url.hash)
  if (!home && !auth) throw Error('Unknown project')
  window.focusClientState = desktop.applyPreferences({})
  stateClient = await import('/core/client-state.mjs')
  stateClient.resetClientState(window.focusClientState)
  appearance()
  await import('/theme-boot.js')
  await import('/views/project-switcher.mjs')
  document.addEventListener('click', async (event) => {
    const link = event.target.closest?.('a[href]')
    if (!link || event.defaultPrevented) return
    if (event.isTrusted && ['https:', 'http:'].includes(link.protocol)) {
      event.preventDefault()
      return invoke('open_resource', { url: link.href }).catch(() =>
        window.alert('Unable to open resource.'),
      )
    }
    if (
      link.protocol !== location.protocol ||
      link.host !== location.host ||
      link.pathname === location.pathname
    )
      return
    const dest = projectHome(new URL(link.href))
    if (!dest) return
    event.preventDefault()
    const id = dest === NOTES_HOME ? 'dot-dash' : dest === FOCUS_HOME ? 'focus' : 'odd-subject'
    if (!(await host.switchProject(id, link)))
      window.alert(
        host.status === 'failed' ? host.error : 'Finish pending saves before switching projects.',
      )
  })
  registerSettings(invoke, async () => {
    if (!(await prepareLeave('restart'))) return 'saving'
    return desktop.restartBlock?.()
  })
  const { mountProgress } = await import('/dot-dash/progress.js')
  desktop.mountProgress = mountProgress
  const {installNotesBridge}=await import('./integration.mjs')
  await installNotesBridge(desktop,invoke)
  if (notes) {
    await profileIO('recent', { id: 'dot-dash' })
    const { mountSettingsModal } = await import('/views/settings-modal.mjs')
    const { installCustomization } = await import('/core/customization.mjs')
    const style = installCustomization()
    function paint(values = stateClient.getClientState()) {
      root.dataset.appearance = values.appearance
      root.dataset.resolvedMode =
        values.appearance === 'auto'
          ? matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
          : values.appearance
      root.dataset.accent = values.accent
      style.preview(values)
      window.dispatchEvent(new Event('notes-preferences'))
    }
    const settings = mountSettingsModal({
      dialog: document.querySelector('#settings-dialog'),
      getClient: stateClient.getClientState,
      getUserSettings: () => profile.goals,
      onPreview: paint,
      onRevert: () => {
        paint()
        style.clearPreview()
      },
      onSaved: (values) => {
        appearance()
        paint(values)
        style.clearPreview()
      },
    })
    desktop.openSettings = () => settings.open()
    const { mount } = await import('/dot-dash/app.js')
    mount(desktop)
    syncSwitchers()
    await retry()
    syncSwitchers()
    if (!settings.isOpen()) {
      paint()
      style.clearPreview()
    }
    return
  }
  await host.retry()
  syncSwitchers()
  if (host.status === 'failed') return location.replace(NOTES_HOME)
  if (auth) return import('/auth.mjs')
  if (!host.info)
    return location.replace('/auth?next=' + encodeURIComponent(url.pathname + url.search + url.hash))
  await profileIO('recent', { id: home === FOCUS_HOME ? 'focus' : 'odd-subject' })
  await connect(host.info)
  await import(home === FOCUS_HOME ? '/app.mjs' : '/study/app.mjs')
  syncSwitchers()
  if (!host.info.seen) await whatsNew(invoke, true)
}
boot().catch((error) => {
  console.error('Desktop startup failed', error.name)
  const retry = document.createElement('button')
  retry.textContent = 'Try again'
  retry.onclick = async () => {
    if (await prepareLeave('switch')) location.reload()
  }
  if (notes && desktop.flushNotes) {
    host.status = 'failed'
    host.error = 'Study service unavailable'
    window.dispatchEvent(new Event('study-state'))
    return
  }
  const picker = document.createElement('project-switcher')
  picker.setAttribute('project', 'focus')
  if (!host.info) picker.setAttribute('sign-in', '')
  document.body.replaceChildren(picker, 'Focus could not open this workspace.', retry)
})
