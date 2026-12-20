import { matchesNote } from './search.mjs'
import { useMemo, useState } from 'react'
import {
  PanelLeft,
  Plus,
  Home,
  FileText,
  Star,
  Trash2,
  Folder,
  FolderPlus,
  FolderOpen,
  FileUp,
  Inbox,
  ChevronRight,
  ChevronDown,
  Tag,
  History,
  Settings,
  RefreshCw,
} from 'lucide-react'
import { fileKindIcon } from './tab-bar.jsx'
import { SidebarScanPill } from './folder-scan.jsx'
import { sortTreeEntries } from './sidebar-tree.mjs'

const stemOf = (path) => {
  const name = path.split('/').pop() || path
  return name.replace(/\.(?:md|markdown)$/i, '')
}

export function Sidebar({
  workspace,
  files,
  docs,
  library,
  activeView = 'home',
  activePath = null,
  trashCount = 0,
  draftsCount = 0,
  scanJob,
  scanPrefs,
  scanElapsedMs = 0,
  scanCompletionMs = 0,
  onCollapse,
  onNewNote,
  onNewFolder,
  onRescan,
  onSelectHome,
  onSelectView,
  onSelectTag,
  onOpenFile,
  onMenu,
  onOpenFolderDialog,
  onOpenFileDialog,
  onOpenDrafts,
  onOpenTrash,
  onOpenSettings,
  onOpenScanModal,
  onDismissScan,
}) {
  const [collapsedDirs, setCollapsedDirs] = useState(() => new Set())
  const [query, setQuery] = useState('')

  const allEntries = useMemo(() => {
    const list = files instanceof Map ? [...files.values()] : Object.values(files || {})
    return sortTreeEntries(list)
  }, [files, files?.size])

  const fileCount = useMemo(
    () => allEntries.filter((e) => !e.dir && (e.kind || 'markdown') === 'markdown').length,
    [allEntries],
  )
  const favCount = library?.favorites?.length || 0

  const tagCounts = useMemo(() => {
    const map = new Map()
    if (docs instanceof Map) {
      for (const d of docs.values()) {
        for (const t of d?.tags || []) map.set(t, (map.get(t) || 0) + 1)
      }
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
  }, [docs, docs?.size, files])

  const visibleEntries = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q) {
      return allEntries.filter((e) => !e.dir && matchesNote(e, docs.get(e.path), q))
    }
    return allEntries.filter((e) => {
      const parts = e.path.split('/')
      for (let i = 1; i < parts.length; i++) {
        const ancestor = parts.slice(0, i).join('/')
        if (collapsedDirs.has(ancestor)) return false
      }
      return true
    })
  }, [allEntries, query, collapsedDirs, docs, docs?.size])

  function toggleDir(path) {
    setCollapsedDirs((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  return (
    <aside className="notes-side dd-sidebar" aria-label="Workspace navigation">
      <header className="dd-side-header">
        <project-switcher project="dot-dash" />
        <button
          type="button"
          className="dd-icon-btn"
          aria-label="Hide sidebar"
          title="Hide sidebar"
          onClick={onCollapse}
        >
          <PanelLeft aria-hidden="true" />
        </button>
      </header>

      <button
        type="button"
        className="dd-new-note-btn"
        disabled={!workspace || Boolean(workspace.single)}
        onClick={onNewNote}
      >
        <Plus aria-hidden="true" />
        <span>New note</span>
        <kbd>Alt N</kbd>
      </button>

      <nav className="dd-side-nav" aria-label="Views">
        <button
          type="button"
          className={'dd-nav-item' + (activeView === 'home' ? ' active' : '')}
          onClick={onSelectHome}
        >
          <Home aria-hidden="true" />
          <span>Home</span>
        </button>
        <button
          type="button"
          className={'dd-nav-item' + (activeView === 'all' ? ' active' : '')}
          onClick={() => onSelectView?.('all')}
        >
          <FileText aria-hidden="true" />
          <span>All notes</span>
          <small>{fileCount}</small>
        </button>
        <button
          type="button"
          className={'dd-nav-item' + (activeView === 'favorites' ? ' active' : '')}
          onClick={() => onSelectView?.('favorites')}
        >
          <Star aria-hidden="true" />
          <span>Favorites</span>
          <small>{favCount}</small>
        </button>
        <button
          type="button"
          className={'dd-nav-item' + (activeView === 'trash' ? ' active' : '')}
          disabled={!onOpenTrash}
          onClick={onOpenTrash}
        >
          <Trash2 aria-hidden="true" />
          <span>Trash</span>
          <small>{trashCount}</small>
        </button>
      </nav>

      {workspace && (
        <div className="dd-side-files">
          <div className="dd-side-section-head">
            <span title={workspace.name}>{workspace.name}</span>
            {!workspace.single && (
              <div className="dd-side-section-actions">
                <button type="button" aria-label="New folder" title="New folder" onClick={onNewFolder}>
                  <FolderPlus aria-hidden="true" />
                </button>
                <button type="button" aria-label="Rescan" title="Rescan" onClick={onRescan}>
                  <RefreshCw aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <input
            type="search"
            className="dd-side-filter"
            placeholder="Filter files…"
            aria-label="Filter files"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          <div className="dd-tree" role="tree" aria-label="Workspace files">
            {visibleEntries.map((entry) => {
              const depth = Math.max(0, entry.path.split('/').length - 1)
              if (entry.dir) {
                const isInbox = entry.path === 'Inbox'
                const collapsed = collapsedDirs.has(entry.path)
                const DirIcon = isInbox ? Inbox : Folder
                return (
                  <button
                    key={entry.path}
                    onContextMenu={(e) => {
                      if (onMenu) {
                        e.preventDefault()
                        onMenu(entry.path)
                      }
                    }}
                    type="button"
                    role="treeitem"
                    aria-expanded={!collapsed}
                    className="dd-tree-row is-dir"
                    style={{ paddingLeft: 8 + depth * 12 }}
                    onClick={() => toggleDir(entry.path)}
                  >
                    {collapsed ? (
                      <ChevronRight className="dd-chev" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="dd-chev" aria-hidden="true" />
                    )}
                    <DirIcon aria-hidden="true" />
                    <span className="clip">{entry.path.split('/').pop()}</span>
                  </button>
                )
              }
              const Icon = fileKindIcon(entry.kind)
              const active = activePath === entry.path
              return (
                <button
                  key={entry.path}
                  onContextMenu={(e) => {
                    if (onMenu) {
                      e.preventDefault()
                      onMenu(entry.path)
                    }
                  }}
                  type="button"
                  role="treeitem"
                  aria-selected={active}
                  className={'dd-tree-row' + (active ? ' active' : '')}
                  style={{ paddingLeft: 18 + depth * 12 }}
                  title={entry.path}
                  onClick={() => onOpenFile?.(entry.path, entry.kind)}
                >
                  <Icon aria-hidden="true" />
                  <span className="clip">{stemOf(entry.path)}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {tagCounts.length > 0 && (
        <div className="dd-side-tags">
          <div className="dd-side-section-head">
            <span>TAGS</span>
          </div>
          <div className="dd-tag-list">
            {tagCounts.map(([tag, count]) => (
              <button key={tag} type="button" onClick={() => onSelectTag?.(tag)}>
                <Tag aria-hidden="true" />
                <span className="clip">{tag}</span>
                <small>{count}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      <SidebarScanPill
        job={scanJob}
        prefs={scanPrefs}
        elapsedMs={scanElapsedMs}
        completionElapsedMs={scanCompletionMs}
        onOpenModal={onOpenScanModal}
        onDismiss={onDismissScan}
      />

      <footer className="dd-side-footer">
        <button type="button" onClick={onOpenFolderDialog}>
          <FolderOpen aria-hidden="true" />
          <span>Open Folder</span>
        </button>
        <button type="button" onClick={onOpenFileDialog}>
          <FileUp aria-hidden="true" />
          <span>Open File</span>
        </button>
        <button type="button" disabled={!onOpenDrafts} onClick={onOpenDrafts}>
          <History aria-hidden="true" />
          <span>Recover drafts</span>
          {draftsCount > 0 && <small>{draftsCount}</small>}
        </button>
        <button type="button" onClick={onOpenSettings}>
          <Settings aria-hidden="true" />
          <span>Settings</span>
        </button>
      </footer>
    </aside>
  )
}
