// Pure immutable tab controller for Dot & Dash desktop (modeled on original app.js:812-924).

const MAX_TABS = 24
let seq = 0
const nextId = () => `tab-${Date.now().toString(36)}-${(++seq).toString(36)}`

export const initialTabState = () => ({ tabs: [], activeTab: null })

export function activeTabOf(state) {
  return state.tabs.find((t) => t.id === state.activeTab) || null
}

export function openHomeTab(state, makeNew = false) {
  const cur = activeTabOf(state)
  const existing = !makeNew && state.tabs.find((t) => t.type === 'home')
  if (existing) {
    return { tabs: state.tabs, activeTab: existing.id }
  }
  if (!makeNew && cur && cur.type === 'view') {
    return {
      tabs: state.tabs.map((t) => (t.id === cur.id ? { id: t.id, type: 'home' } : t)),
      activeTab: cur.id,
    }
  }
  const id = nextId()
  const tabs = [...state.tabs.slice(0, MAX_TABS - 1), { id, type: 'home' }]
  return { tabs, activeTab: id }
}

export function openFileTab(state, path, kind = 'markdown', { newTab = false } = {}) {
  const existing = state.tabs.find((t) => t.type === 'file' && t.path === path)
  if (existing) {
    return { tabs: state.tabs, activeTab: existing.id }
  }
  const cur = activeTabOf(state)
  if (!newTab && cur && cur.type === 'view') {
    return {
      tabs: state.tabs.map((t) => (t.id === cur.id ? { id: t.id, type: 'file', path, kind } : t)),
      activeTab: cur.id,
    }
  }
  if (newTab || !cur) {
    const id = nextId()
    const tabs = [...state.tabs.slice(0, MAX_TABS - 1), { id, type: 'file', path, kind }]
    return { tabs, activeTab: id }
  }
  // Default when clicking from Home or another tab: open alongside Home so user can switch back and forth,
  // or add a tab up to MAX_TABS.
  const id = nextId()
  const tabs = [...state.tabs.slice(0, MAX_TABS - 1), { id, type: 'file', path, kind }]
  return { tabs, activeTab: id }
}

export function switchTab(state, tabId) {
  if (tabId === state.activeTab) return state
  if (!state.tabs.some((t) => t.id === tabId)) return state
  return { tabs: state.tabs, activeTab: tabId }
}

export function closeTab(state, tabId) {
  const idx = state.tabs.findIndex((t) => t.id === tabId)
  if (idx < 0) return state
  const remaining = state.tabs.filter((t) => t.id !== tabId)
  if (!remaining.length) {
    const id = 'tab-home'
    return { tabs: [{ id, type: 'home' }], activeTab: id }
  }
  if (tabId !== state.activeTab) {
    return { tabs: remaining, activeTab: state.activeTab }
  }
  const next = remaining[Math.min(idx, remaining.length - 1)]
  return { tabs: remaining, activeTab: next.id }
}

export function renameFileTab(state, from, to, nextKind) {
  let changed = false
  const tabs = state.tabs.map((t) => {
    if (t.type === 'file' && t.path === from) {
      changed = true
      return { ...t, path: to, kind: nextKind || t.kind }
    }
    return t
  })
  return changed ? { tabs, activeTab: state.activeTab } : state
}

export function tabShortcutAction(state, event) {
  if (!event?.altKey || event.ctrlKey || event.metaKey) return null
  const key = String(event.key || '').toLowerCase()
  if (key === 't') return { type: 'new-home' }
  if (key === 'w' && state.activeTab) return { type: 'close', tabId: state.activeTab }
  if (!state.tabs.length) return null
  const idx = state.tabs.findIndex((t) => t.id === state.activeTab)
  if (key === '[') {
    const target = state.tabs[(idx - 1 + state.tabs.length) % state.tabs.length]
    return { type: 'switch', tabId: target.id }
  }
  if (key === ']') {
    const target = state.tabs[(idx + 1) % state.tabs.length]
    return { type: 'switch', tabId: target.id }
  }
  if (/^[1-9]$/.test(key)) {
    const pos = Math.min(Number(key) - 1, state.tabs.length - 1)
    return { type: 'switch', tabId: state.tabs[pos].id }
  }
  return null
}

export function applyStartup(startup, sessionState, availableFiles) {
  const mode = startup?.mode || 'home'
  const lookup = (path) => {
    if (!availableFiles) return null
    if (availableFiles instanceof Map) return availableFiles.get(path) || null
    return availableFiles[path] || null
  }
  if (mode === 'continue' && Array.isArray(sessionState?.tabs) && sessionState.tabs.length) {
    const tabs = []
    for (const raw of sessionState.tabs.slice(0, MAX_TABS)) {
      if (raw?.type === 'home') {
        tabs.push({ id: typeof raw.id === 'string' && raw.id ? raw.id : nextId(), type: 'home' })
      } else if (raw?.type === 'file' && typeof raw.path === 'string') {
        const entry = lookup(raw.path)
        if (!entry || entry.dir) continue
        tabs.push({
          id: typeof raw.id === 'string' && raw.id ? raw.id : nextId(),
          type: 'file',
          path: raw.path,
          kind: entry.kind || raw.kind || 'markdown',
        })
      }
    }
    if (tabs.length) {
      const activeTab = tabs.some((t) => t.id === sessionState.activeTab)
        ? sessionState.activeTab
        : tabs[tabs.length - 1].id
      return { tabs, activeTab }
    }
  }
  if (mode === 'specific' && Array.isArray(startup?.pages) && startup.pages.length) {
    const tabs = []
    for (const path of startup.pages.slice(0, MAX_TABS)) {
      const entry = lookup(path)
      if (!entry || entry.dir || tabs.some((t) => t.path === path)) continue
      tabs.push({ id: nextId(), type: 'file', path, kind: entry.kind || 'markdown' })
    }
    if (tabs.length) return { tabs, activeTab: tabs[0].id }
  }
  const id = 'tab-home'
  return { tabs: [{ id, type: 'home' }], activeTab: id }
}
