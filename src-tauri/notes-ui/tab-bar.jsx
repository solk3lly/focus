import {
  Home,
  FileText,
  FileCode,
  Image,
  BookOpen,
  FileSpreadsheet,
  Presentation,
  Film,
  Music,
  File,
  Plus,
  X,
} from 'lucide-react'

const KIND_ICON = {
  markdown: FileText,
  code: FileCode,
  image: Image,
  pdf: BookOpen,
  epub: BookOpen,
  docx: FileText,
  odt: FileText,
  rtf: FileText,
  spreadsheet: FileSpreadsheet,
  tabular: FileSpreadsheet,
  pptx: Presentation,
  video: Film,
  audio: Music,
  binary: File,
}

export function fileKindIcon(kind) {
  return KIND_ICON[kind] || FileText
}

const stemLabel = (path) => {
  const name = path.split('/').pop() || path
  return name.replace(/\.(?:md|markdown)$/i, '')
}

export function TabBar({
  tabs,
  activeTabId,
  dirtyPaths,
  onSelect,
  onClose,
  onNewHome,
  children,
}) {
  function onTabListKeyDown(e, index) {
    if (!tabs.length) return
    let targetIdx = -1
    if (e.key === 'ArrowRight') targetIdx = (index + 1) % tabs.length
    else if (e.key === 'ArrowLeft') targetIdx = (index - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') targetIdx = 0
    else if (e.key === 'End') targetIdx = tabs.length - 1
    if (targetIdx < 0) return
    e.preventDefault()
    const target = tabs[targetIdx]
    onSelect(target.id)
    e.currentTarget
      .closest('[role="tablist"]')
      ?.querySelectorAll('[role="tab"]')
      ?.[targetIdx]?.focus()
  }

  return (
    <div className="dd-tabbar">
      <div className="dd-tab-strip" role="tablist" aria-label="Open tabs">
        {tabs.map((tab, index) => {
          const isHome = tab.type === 'home'
          const active = tab.id === activeTabId
          const Icon = isHome ? Home : fileKindIcon(tab.kind)
          const label = isHome ? 'Home' : stemLabel(tab.path)
          const dirty = !isHome && dirtyPaths?.has?.(tab.path)
          return (
            <div
              key={tab.id}
              className={'dd-tab' + (active ? ' active' : '') + (dirty ? ' dirty' : '')}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  onClose(tab.id)
                }
              }}
            >
              <button
                type="button"
                className="dd-tab-main"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                title={isHome ? 'Home' : tab.path}
                onClick={() => onSelect(tab.id)}
                onKeyDown={(e) => onTabListKeyDown(e, index)}
              >
                <Icon className="dd-tab-icon" aria-hidden="true" />
                <span className="dd-tab-label">{label}</span>
                {dirty && <span className="dd-dirty-dot" aria-label="Unsaved changes" />}
              </button>
              <button
                type="button"
                className="dd-tab-close"
                aria-label={`Close ${label}`}
                onClick={() => onClose(tab.id)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          )
        })}
      </div>
      <button
        type="button"
        className="dd-tab-new"
        aria-label="New Home tab (Alt+T)"
        title="New Home tab (Alt+T)"
        onClick={onNewHome}
      >
        <Plus aria-hidden="true" />
      </button>
      {children && <div className="dd-tabbar-end">{children}</div>}
    </div>
  )
}
