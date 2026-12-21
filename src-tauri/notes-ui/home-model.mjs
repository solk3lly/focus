// Pure Home layout model & widget definitions (shared between home.jsx and Node tests).

export const WIDGET_META = {
  'quick-actions': {
    label: 'Quick actions',
    desc: 'New note, Quick Capture, Inbox, and Open Folder shortcuts',
    wide: true,
  },
  recent: { label: 'Recent notes', desc: 'Jump back into the notes you opened most recently' },
  pinned: { label: 'Pinned notes', desc: 'Your pinned priority notes at a glance' },
  inbox: { label: 'Inbox snapshot', desc: 'Unsorted notes waiting in your Inbox folder' },
  tasks: { label: 'Open tasks', desc: 'Up to six unchecked items across checklist notes' },
  favorites: { label: 'Favorites', desc: 'Quick access to starred notes' },
  tags: { label: 'Tags', desc: 'Jump directly to notes by tag' },
  folders: { label: 'Folders', desc: 'One-click jump chips to your workspace folders', wide: true },
  stats: {
    label: 'Workspace overview',
    desc: 'Calm counts for files, Inbox, favorites, and Trash',
    wide: true,
  },
}

export const WIDGET_IDS = Object.keys(WIDGET_META)

export const DEFAULT_HOME = {
  greeting: true,
  subtitle: '',
  widgets: WIDGET_IDS.map((id) => ({ id, enabled: true })),
}

export function normalizeHome(raw) {
  const greeting = typeof raw?.greeting === 'boolean' ? raw.greeting : true
  const subtitle = typeof raw?.subtitle === 'string' ? raw.subtitle.slice(0, 160) : ''
  const seen = new Set()
  const widgets = []
  if (Array.isArray(raw?.widgets)) {
    for (const item of raw.widgets) {
      if (!item || typeof item.id !== 'string' || !Object.hasOwn(WIDGET_META, item.id) || seen.has(item.id)) {
        continue
      }
      seen.add(item.id)
      widgets.push({ id: item.id, enabled: item.enabled !== false })
    }
  }
  for (const id of WIDGET_IDS) {
    if (!seen.has(id)) widgets.push({ id, enabled: true })
  }
  return { greeting, subtitle, widgets }
}

export function setWidgetEnabled(home, id, enabled) {
  const norm = normalizeHome(home)
  return {
    ...norm,
    widgets: norm.widgets.map((w) => (w.id === id ? { ...w, enabled: Boolean(enabled) } : w)),
  }
}

export function moveVisibleWidget(home, id, delta) {
  const norm = normalizeHome(home)
  const visibleIds = norm.widgets.filter((w) => w.enabled).map((w) => w.id)
  const vIdx = visibleIds.indexOf(id)
  const targetId = visibleIds[vIdx + delta]
  if (!targetId) return norm
  const next = [...norm.widgets]
  const i1 = next.findIndex((w) => w.id === id)
  const i2 = next.findIndex((w) => w.id === targetId)
  if (i1 < 0 || i2 < 0) return norm
  ;[next[i1], next[i2]] = [next[i2], next[i1]]
  return { ...norm, widgets: next }
}
