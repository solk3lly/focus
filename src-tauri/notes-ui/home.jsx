import { useMemo, useState } from 'react'
import {
  Search,
  Plus,
  Zap,
  Inbox,
  FolderOpen,
  Pin,
  Star,
  Clock3,
  Folder,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  FileText,
  Layers,
  Sparkles,
  Check,
  ListChecks,
  Tag,
  X,
  Menu,
  Square,
  AlertTriangle,
} from 'lucide-react'
import { matchesNote, fuzzyScore } from './search.mjs'
import { fileKindIcon } from './tab-bar.jsx'
import {
  DEFAULT_HOME,
  WIDGET_META,
  normalizeHome,
  setWidgetEnabled,
  moveVisibleWidget,
} from './home-model.mjs'

export { DEFAULT_HOME, WIDGET_META, normalizeHome, setWidgetEnabled, moveVisibleWidget }

const TAG_COLORS = ['#4382f4', '#f29b36', '#8b64e7', '#19ac88', '#ef6489', '#1998b3']

function greetingText() {
  const h = new Date().getHours()
  if (h < 5) return 'Good late night'
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

const stemOf = (path) => {
  const name = path.split('/').pop() || path
  return name.replace(/\.(?:md|markdown)$/i, '')
}

const folderOf = (path) => {
  const idx = path.lastIndexOf('/')
  return idx >= 0 ? path.slice(0, idx) : ''
}

const leafFolder = (path) => (path ? path.split('/').pop() : '')

function DotDashMark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="32"
      height="32"
      viewBox="0 0 32 32"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#18181b" />
      <circle cx="9.5" cy="16" r="3" fill="#e25a34" />
      <rect x="15" y="13" width="11" height="6" rx="3" fill="#f7f5f0" />
    </svg>
  )
}

export function HomePage({
  workspaceName = 'Dot & Dash',
  userName = '',
  files,
  docs,
  library,
  recentPaths = [],
  trashCount = 0,
  homeConfig,
  quickCapture = false,
  scanFailedCount = 0,
  onOpenScanReport,
  showSidebarButton = false,
  onShowSidebar,
  onNewNote,
  onOpenFile,
  onOpenFolderView,
  onOpenTagView,
  onToggleQuickCapture,
  onOpenFolderDialog,
  onUpdateHome,
  onOpenStartupSettings,
}) {
  const home = normalizeHome(homeConfig)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const [customizing, setCustomizing] = useState(false)
  const [dismissedError, setDismissedError] = useState(false)

  const fileList = useMemo(() => {
    const src = files instanceof Map ? [...files.values()] : Object.values(files || {})
    return src.filter((e) => e && !e.dir)
  }, [files])

  const folders = useMemo(() => {
    const set = new Map()
    const src = files instanceof Map ? [...files.values()] : Object.values(files || {})
    for (const e of src) {
      if (e?.dir) {
        if (!set.has(e.path)) set.set(e.path, 0)
      } else if (e?.path) {
        const dir = folderOf(e.path)
        if (dir) set.set(dir, (set.get(dir) || 0) + 1)
      }
    }
    return [...set.entries()].sort(([a], [b]) =>
      a === 'Inbox' ? -1 : b === 'Inbox' ? 1 : a.localeCompare(b),
    )
  }, [files])

  const tagCounts = useMemo(() => {
    const counts = new Map()
    if (docs instanceof Map) {
      for (const d of docs.values()) {
        for (const tag of d?.tags || []) counts.set(tag, (counts.get(tag) || 0) + 1)
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14)
  }, [docs,docs?.size,files])

  const mdNotes = useMemo(
    () => fileList.filter((e) => (e.kind || 'markdown') === 'markdown'),
    [fileList],
  )
  const pins = useMemo(
    () => (library?.pins || []).filter((p) => (files instanceof Map ? files.has(p) : true)).slice(0, 6),
    [library, files],
  )
  const favorites = useMemo(
    () =>
      (library?.favorites || [])
        .filter((p) => (files instanceof Map ? files.has(p) : true))
        .slice(0, 6),
    [library, files],
  )
  const inboxItems = useMemo(
    () => mdNotes.filter((e) => e.path.startsWith('Inbox/')).slice(0, 5),
    [mdNotes],
  )
  const inboxCount = useMemo(
    () => mdNotes.filter((e) => e.path.startsWith('Inbox/')).length,
    [mdNotes],
  )
  const recent = useMemo(() => {
    const seen = new Set()
    const items = []
    for (const p of recentPaths) {
      if (seen.has(p)) continue
      const entry = files instanceof Map ? files.get(p) : files?.[p]
      if (entry && !entry.dir) {
        seen.add(p)
        items.push(entry)
      }
      if (items.length >= 6) break
    }
    if (items.length < 6) {
      for (const e of mdNotes) {
        if (seen.has(e.path)) continue
        seen.add(e.path)
        items.push(e)
        if (items.length >= 6) break
      }
    }
    return items
  }, [recentPaths, files, mdNotes])

  const openTasks = useMemo(() => {
    const out = []
    if (docs instanceof Map) {
      for (const [path, doc] of docs.entries()) {
        for (const text of doc?.openTasks || []) {
          out.push({ path, title: stemOf(path), folder: folderOf(path), text })
          if (out.length >= 6) return out
        }
      }
    }
    return out
  }, [docs,docs?.size,files])

  const searchResults = useMemo(() => {
    const q = query.trim()
    if (!q) return []
    const scored = []
    for (const entry of fileList) {
      const doc = docs instanceof Map ? docs.get(entry.path) : docs?.[entry.path]
      const fScore = fuzzyScore(entry.path, q)
      if (fScore > 0 || matchesNote(entry, doc, q)) {
        scored.push({ entry, score: fScore || 50 })
      }
    }
    return scored
      .sort((a, b) => b.score - a.score || a.entry.path.localeCompare(b.entry.path))
      .slice(0, 12)
      .map((s) => s.entry)
  }, [query, fileList, docs])

  function patchHome(next) {
    onUpdateHome?.(normalizeHome(next))
  }

  function onSearchKeyDown(e) {
    if (e.key === 'Escape') {
      setQuery('')
      setActiveIdx(0)
      return
    }
    if (searchResults.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIdx((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + searchResults.length) % searchResults.length)
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        const target = searchResults[activeIdx] || searchResults[0]
        if (target) onOpenFile?.(target.path, target.kind)
        return
      }
    } else if (e.key === 'Enter' && !query.trim()) {
      e.preventDefault()
      onNewNote?.()
    }
  }

  function renderFileCard(entry) {
    const path = typeof entry === 'string' ? entry : entry.path
    const kind =
      typeof entry === 'string'
        ? (files instanceof Map ? files.get(path)?.kind : 'markdown') || 'markdown'
        : entry.kind || 'markdown'
    const Icon = fileKindIcon(kind)
    const dir = folderOf(path)
    const fav = library?.favorites?.includes?.(path)
    return (
      <button
        key={path}
        type="button"
        className="homeNoteCard"
        onClick={() => onOpenFile?.(path, kind)}
      >
        <div className="homeNoteTop">
          <Icon aria-hidden="true" />
          <strong className="clip">{stemOf(path)}</strong>
          {fav && <Star className="goldSvg" aria-hidden="true" />}
        </div>
        {dir && (
          <span className="homeNoteFolder" title={dir}>
            <Folder aria-hidden="true" />
            {leafFolder(dir)}
          </span>
        )}
      </button>
    )
  }

  const enabledWidgets = home.widgets.filter((w) => w.enabled)
  const hiddenWidgets = home.widgets.filter((w) => !w.enabled)
  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })

  function widgetControls(id, visIndex) {
    if (!customizing) return null
    const label = WIDGET_META[id]?.label || id
    return (
      <div className="homeWidgetControls">
        <button
          type="button"
          aria-label={`Move ${label} up`}
          disabled={visIndex === 0}
          onClick={() => patchHome(moveVisibleWidget(home, id, -1))}
        >
          <ArrowUp aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={`Move ${label} down`}
          disabled={visIndex === enabledWidgets.length - 1}
          onClick={() => patchHome(moveVisibleWidget(home, id, 1))}
        >
          <ArrowDown aria-hidden="true" />
        </button>
        <button
          type="button"
          className="danger"
          aria-label={`Remove ${label}`}
          title={`Remove ${label}`}
          onClick={() => patchHome(setWidgetEnabled(home, id, false))}
        >
          <X aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <div className="homeSurface">
      <div className="homeInner">
        <div className="homeTopBar">
          <div className="homeTopLeft">
            {showSidebarButton && (
              <button
                type="button"
                className="homeMenuBtn"
                aria-label="Show sidebar"
                title="Show sidebar"
                onClick={onShowSidebar}
              >
                <Menu aria-hidden="true" />
              </button>
            )}
            <span className="homeDate">{todayLabel}</span>
          </div>
          <div className="homeTopRight">
            {customizing && (
              <>
                <button type="button" className="link" onClick={() => patchHome(DEFAULT_HOME)}>
                  <RotateCcw aria-hidden="true" />
                  Reset
                </button>
                <button type="button" className="link" onClick={onOpenStartupSettings}>
                  Startup settings
                </button>
              </>
            )}
            <button
              type="button"
              className={customizing ? 'primary homeCustomizeBtn' : 'lineButton homeCustomizeBtn'}
              onClick={() => setCustomizing((v) => !v)}
            >
              {customizing ? (
                <>
                  <Check aria-hidden="true" />
                  Done
                </>
              ) : (
                <>
                  <SlidersHorizontal aria-hidden="true" />
                  Customize Home
                </>
              )}
            </button>
          </div>
        </div>

        {scanFailedCount > 0 && !dismissedError && (
          <div className="homeWarningBanner" role="alert">
            <AlertTriangle aria-hidden="true" />
            <span>
              {scanFailedCount} {scanFailedCount === 1 ? 'file could not' : 'files could not'} be
              read during the last scan.
            </span>
            {onOpenScanReport && (
              <button type="button" className="link" onClick={onOpenScanReport}>
                View details
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss warning"
              onClick={() => setDismissedError(true)}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        )}

        {customizing && (
          <div className="homeEditBar">
            <label className="homeEditCheck">
              <input
                type="checkbox"
                checked={home.greeting}
                onChange={(e) => patchHome({ ...home, greeting: e.target.checked })}
              />
              <span>Show greeting</span>
            </label>
            <input
              type="text"
              maxLength={140}
              value={home.subtitle}
              onChange={(e) => patchHome({ ...home, subtitle: e.target.value })}
              placeholder="Custom subtitle (default: Your tools should respect your attention.)"
              aria-label="Home subtitle"
            />
            <small>Saved locally in your profile.</small>
          </div>
        )}

        {home.greeting && (
          <div className="homeHero">
            <div className="homeMark">
              <DotDashMark />
              <span>Dot &amp; Dash</span>
            </div>
            <h1>
              {greetingText()}
              {userName ? ', ' + userName : workspaceName ? '' : ''}
            </h1>
            <p>{home.subtitle || 'Your tools should respect your attention.'}</p>
          </div>
        )}

        <div className="homeFocal">
          <div className="homeSearchWrap">
            <Search aria-hidden="true" />
            <input
              id="homeSearch"
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActiveIdx(0)
              }}
              onKeyDown={onSearchKeyDown}
              placeholder="Jump to a note, or press Enter to start writing…"
              aria-label="Jump to a note"
            />
            <button type="button" className="primary homeStartBtn" onClick={onNewNote}>
              <Plus aria-hidden="true" />
              Start writing
            </button>
          </div>
          {query.trim() && (
            <div className="homeJumpResults" role="listbox" aria-label="Matching files">
              {searchResults.length ? (
                searchResults.map((entry, i) => {
                  const Icon = fileKindIcon(entry.kind)
                  const dir = folderOf(entry.path)
                  return (
                    <button
                      key={entry.path}
                      type="button"
                      role="option"
                      aria-selected={i === activeIdx}
                      className={'homeJumpItem' + (i === activeIdx ? ' active' : '')}
                      onMouseEnter={() => setActiveIdx(i)}
                      onClick={() => onOpenFile?.(entry.path, entry.kind)}
                    >
                      <Icon aria-hidden="true" />
                      <strong className="clip">{stemOf(entry.path)}</strong>
                      {dir && (
                        <small title={dir}>
                          <Folder aria-hidden="true" />
                          {leafFolder(dir)}
                        </small>
                      )}
                    </button>
                  )
                })
              ) : (
                <p className="homeEmptyHint">
                  No matching files. Press “Start writing” to create a note in Inbox.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="homeGrid">
          {enabledWidgets.map((w, visIndex) => {
            if (w.id === 'quick-actions') {
              return (
                <section
                  key={w.id}
                  className={'homeWidget homeWidgetWide' + (customizing ? ' editing' : '')}
                >
                  <div className="homeWidgetHead">
                    <h2>
                      <Sparkles aria-hidden="true" />
                      Quick actions
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  <div className="homeQuickActions">
                    <button type="button" onClick={onNewNote}>
                      <Plus aria-hidden="true" />
                      <span>
                        <strong>New note</strong>
                        <small>Instant draft in Inbox</small>
                      </span>
                      <kbd>Alt N</kbd>
                    </button>
                    <button type="button" onClick={onToggleQuickCapture}>
                      <Zap aria-hidden="true" />
                      <span>
                        <strong>{quickCapture ? 'Exit Quick Capture' : 'Quick Capture'}</strong>
                        <small>
                          {quickCapture ? 'Show formatting toolbar' : 'Toolbar-free keyboard mode'}
                        </small>
                      </span>
                      <kbd>Ctrl Shift Q</kbd>
                    </button>
                    <button type="button" onClick={() => onOpenFolderView?.('Inbox')}>
                      <Inbox aria-hidden="true" />
                      <span>
                        <strong>Open Inbox</strong>
                        <small>
                          {inboxCount.toLocaleString('en-US')}{' '}
                          {inboxCount === 1 ? 'note' : 'notes'} waiting
                        </small>
                      </span>
                    </button>
                    <button type="button" onClick={onOpenFolderDialog}>
                      <FolderOpen aria-hidden="true" />
                      <span>
                        <strong>Open Folder</strong>
                        <small>Switch or open a local folder</small>
                      </span>
                    </button>
                  </div>
                </section>
              )
            }
            if (w.id === 'recent') {
              return (
                <section key={w.id} className={'homeWidget' + (customizing ? ' editing' : '')}>
                  <div className="homeWidgetHead">
                    <h2>
                      <Clock3 aria-hidden="true" />
                      Recent notes
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  {recent.length ? (
                    <div className="homeNoteList">{recent.map(renderFileCard)}</div>
                  ) : (
                    <p className="homeEmptyHint">
                      No notes yet. Start writing to capture your first thought.
                    </p>
                  )}
                </section>
              )
            }
            if (w.id === 'pinned') {
              return (
                <section key={w.id} className={'homeWidget' + (customizing ? ' editing' : '')}>
                  <div className="homeWidgetHead">
                    <h2>
                      <Pin aria-hidden="true" />
                      Pinned
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  {pins.length ? (
                    <div className="homeNoteList">{pins.map(renderFileCard)}</div>
                  ) : (
                    <p className="homeEmptyHint">Pin important notes to keep them here.</p>
                  )}
                </section>
              )
            }
            if (w.id === 'inbox') {
              return (
                <section key={w.id} className={'homeWidget' + (customizing ? ' editing' : '')}>
                  <div className="homeWidgetHead">
                    <h2>
                      <Inbox aria-hidden="true" />
                      Inbox
                    </h2>
                    <div className="homeWidgetHeadRight">
                      <button
                        type="button"
                        className="link"
                        onClick={() => onOpenFolderView?.('Inbox')}
                      >
                        View all ({inboxCount})
                      </button>
                      {widgetControls(w.id, visIndex)}
                    </div>
                  </div>
                  {inboxItems.length ? (
                    <div className="homeNoteList">{inboxItems.map(renderFileCard)}</div>
                  ) : (
                    <p className="homeEmptyHint">Inbox is clear.</p>
                  )}
                </section>
              )
            }
            if (w.id === 'tasks') {
              return (
                <section key={w.id} className={'homeWidget' + (customizing ? ' editing' : '')}>
                  <div className="homeWidgetHead">
                    <h2>
                      <ListChecks aria-hidden="true" />
                      Open tasks
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  {openTasks.length ? (
                    <div className="homeNoteList">
                      {openTasks.map((t, i) => (
                        <button
                          key={t.path + '-' + i}
                          type="button"
                          className="homeNoteCard"
                          onClick={() => onOpenFile?.(t.path, 'markdown')}
                        >
                          <div className="homeNoteTop">
                            <Square aria-hidden="true" />
                            <strong className="clip">{t.text}</strong>
                          </div>
                          <span className="homeNoteFolder" title={t.path}>
                            <FileText aria-hidden="true" />
                            {t.title}
                            {t.folder ? ' · ' + leafFolder(t.folder) : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="homeEmptyHint">No open checklist items.</p>
                  )}
                </section>
              )
            }
            if (w.id === 'favorites') {
              return (
                <section key={w.id} className={'homeWidget' + (customizing ? ' editing' : '')}>
                  <div className="homeWidgetHead">
                    <h2>
                      <Star aria-hidden="true" />
                      Favorites
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  {favorites.length ? (
                    <div className="homeNoteList">{favorites.map(renderFileCard)}</div>
                  ) : (
                    <p className="homeEmptyHint">Star notes you want to revisit quickly.</p>
                  )}
                </section>
              )
            }
            if (w.id === 'tags') {
              return (
                <section key={w.id} className={'homeWidget' + (customizing ? ' editing' : '')}>
                  <div className="homeWidgetHead">
                    <h2>
                      <Tag aria-hidden="true" />
                      Tags
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  {tagCounts.length ? (
                    <div className="homeFolderChips">
                      {tagCounts.map(([tag, count], i) => (
                        <button key={tag} type="button" onClick={() => onOpenTagView?.(tag)}>
                          <i className="dot" style={{ '--c': TAG_COLORS[i % 6] }} />
                          <span className="clip">{tag}</span>
                          <small>{count}</small>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="homeEmptyHint">
                      Add tags to notes to group related ideas here.
                    </p>
                  )}
                </section>
              )
            }
            if (w.id === 'folders') {
              return (
                <section
                  key={w.id}
                  className={'homeWidget homeWidgetWide' + (customizing ? ' editing' : '')}
                >
                  <div className="homeWidgetHead">
                    <h2>
                      <Folder aria-hidden="true" />
                      Folders
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  {folders.length ? (
                    <div className="homeFolderChips">
                      {folders.slice(0, 12).map(([path, count]) => (
                        <button
                          key={path}
                          type="button"
                          title={path}
                          onClick={() => onOpenFolderView?.(path)}
                        >
                          {path === 'Inbox' ? (
                            <Inbox aria-hidden="true" />
                          ) : (
                            <Folder aria-hidden="true" />
                          )}
                          <span className="clip">{leafFolder(path)}</span>
                          <small>{count.toLocaleString('en-US')}</small>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="homeEmptyHint">
                      Create a folder in the sidebar to organize files.
                    </p>
                  )}
                </section>
              )
            }
            if (w.id === 'stats') {
              return (
                <section
                  key={w.id}
                  className={'homeWidget homeWidgetWide' + (customizing ? ' editing' : '')}
                >
                  <div className="homeWidgetHead">
                    <h2>
                      <Layers aria-hidden="true" />
                      Workspace overview
                    </h2>
                    {widgetControls(w.id, visIndex)}
                  </div>
                  <div className="homeStats">
                    <div>
                      <b>{mdNotes.length.toLocaleString('en-US')}</b>
                      <small>Notes</small>
                    </div>
                    <div>
                      <b>{inboxCount.toLocaleString('en-US')}</b>
                      <small>In Inbox</small>
                    </div>
                    <div>
                      <b>{(library?.favorites?.length || 0).toLocaleString('en-US')}</b>
                      <small>Favorites</small>
                    </div>
                    <div>
                      <b>{trashCount.toLocaleString('en-US')}</b>
                      <small>In Trash</small>
                    </div>
                  </div>
                </section>
              )
            }
            return null
          })}

          {customizing && hiddenWidgets.length > 0 && (
            <section className="homeWidget homeWidgetWide homeAddTray">
              <div className="homeWidgetHead">
                <h2>
                  <Plus aria-hidden="true" />
                  Add widgets to Home
                </h2>
                <small>Saved locally in your profile</small>
              </div>
              <div className="homeAddGrid">
                {hiddenWidgets.map((w) => {
                  const meta = WIDGET_META[w.id] || { label: w.id, desc: '' }
                  return (
                    <button
                      key={w.id}
                      type="button"
                      className="homeAddBtn"
                      onClick={() => patchHome(setWidgetEnabled(home, w.id, true))}
                    >
                      <Plus aria-hidden="true" />
                      <span>
                        <strong>{meta.label}</strong>
                        <small>{meta.desc}</small>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
