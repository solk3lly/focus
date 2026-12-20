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
  return (
    <div className="dd-tabbar" role="tablist" aria-label="Open tabs">
      <div className="dd-tab-strip">
        {tabs.map((tab) => {
          const isHome = tab.type === 'home'
          const active = tab.id === activeTabId
          const Icon = isHome ? Home : fileKindIcon(tab.kind)
          const label = isHome ? 'Home' : stemLabel(tab.path)
          const dirty = !isHome && dirtyPaths?.has?.(tab.path)
          return (
            <div
              key={tab.id}
              className={'dd-tab' + (active ? ' active' : '') + (dirty ? ' dirty' : '')}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              title={isHome ? 'Home' : tab.path}
              onClick={() => onSelect(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  onClose(tab.id)
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(tab.id)
                }
              }}
            >
              <Icon className="dd-tab-icon" aria-hidden="true" />
              <span className="dd-tab-label">{label}</span>
              {dirty && <span className="dd-dirty-dot" aria-label="Unsaved changes" />}
              <button
                type="button"
                className="dd-tab-close"
                aria-label={`Close ${label}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(tab.id)
                }}
              >
                <X aria-hidden="true" />
              </button>
            </div>
          )
        })}
        <button
          type="button"
          className="dd-tab-new"
          aria-label="New Home tab (Alt+T)"
          title="New Home tab (Alt+T)"
          onClick={onNewHome}
        >
          <Plus aria-hidden="true" />
        </button>
      </div>
      {children && <div className="dd-tabbar-end">{children}</div>}
    </div>
  )
}
