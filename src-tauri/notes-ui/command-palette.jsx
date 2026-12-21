import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { filterCommands, rankQuickOpen } from './commands.mjs'
import { fileKindIcon } from './tab-bar.jsx'

export function fileOption(file) {
  const parts = file.path.split('/')
  const label = parts.pop().replace(/\.(md|markdown)$/i, '')
  return { id: file.path, label, group: parts.join('/') || '/', icon: fileKindIcon(file.kind) }
}

export function Options({ label, items, onSelect, onDismiss, inline = false }) {
  const [active, setActive] = useState(0)
  const list = useRef()
  useEffect(() => {
    list.current.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  useEffect(() => {
    function key(e) {
      if (e.isComposing || (inline && !e.target.closest('.cm-content'))) return
      if (e.key === 'Escape') onDismiss()
      else if (!items.length) return
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
        setActive((active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
      else if (e.key === 'Enter' || (inline && e.key === 'Tab')) onSelect(items[active] || items[0])
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [items, active, onSelect, onDismiss, inline])
  return (
    <div className="dd-options" role="listbox" aria-label={label} ref={list}>
      {items.length ? (
        items.map(({ id, label, group, icon: Icon, shortcut }, i) => (
          <button
            type="button"
            role="option"
            key={id}
            title={id}
            aria-selected={active === i}
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => setActive(i)}
            onClick={() => onSelect(items[i])}
          >
            <Icon />
            <strong>{label}</strong>
            <small>{group}</small>
            {shortcut && <kbd>{shortcut}</kbd>}
          </button>
        ))
      ) : (
        <p>No matches</p>
      )}
    </div>
  )
}

export function Picker({ label, onClose, children }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
    ref.current.querySelector('input')?.focus()
  }, [])
  return (
    <dialog ref={ref} className="notes-dialog dd-picker" aria-label={label} onCancel={onClose}>
      <header>
        <Search />
        <strong>{label}</strong>
        <button aria-label="Close" onClick={onClose}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export function CommandPalette({ commands, onRun, onClose, quickCapture }) {
  const [query, set] = useState('')
  return (
    <Picker label={quickCapture ? 'Commands · Quick Capture' : 'Commands'} onClose={onClose}>
      <input
        type="search"
        placeholder="Find a command or shortcut"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      <Options
        label="Commands"
        key={query}
        items={filterCommands(commands, query)}
        onSelect={(c) => onRun(c.id)}
        onDismiss={onClose}
      />
    </Picker>
  )
}

export function InlineEditorMenu({ trigger, items, onSelect, onDismiss }) {
  const { left, bottom, top } = trigger.rect
  const style = {
    left: Math.max(4, Math.min(left, innerWidth - 354)),
    top: bottom + 290 < innerHeight ? bottom + 5 : Math.max(5, top - 290),
  }
  return (
    <div className="dd-inline" style={style}>
      <Options
        label={trigger.type === 'wiki' ? 'Notes' : 'Commands'}
        inline
        key={trigger.query}
        items={items}
        onSelect={onSelect}
        onDismiss={onDismiss}
      />
    </div>
  )
}

export function LinkDialog({ initialTab = 'web', files, docs, onInsertWeb, onInsertInternal, onClose }) {
  const [tab, setTab] = useState(initialTab)
  const [query, set] = useState('')
  return (
    <Picker label="Insert link" onClose={onClose}>
      {['web', 'internal'].map((t) => (
        <button key={t} className={t === tab ? 'selected' : ''} onClick={() => setTab(t)}>
          {t === 'web' ? 'Web URL' : 'Internal note'}
        </button>
      ))}
      {tab === 'web' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onInsertWeb(new URL(e.currentTarget.elements.url.value).href)
          }}
        >
          <input type="url" name="url" required pattern="https?://.+" placeholder="https://" autoFocus />
          <button>Insert</button>
        </form>
      ) : (
        <>
          <input
            type="search"
            autoFocus
            placeholder="Find a note"
            value={query}
            onChange={(e) => set(e.target.value)}
          />
          <Options
            label="Internal notes"
            key={query}
            items={rankQuickOpen(files, docs, { query }).map(fileOption)}
            onSelect={(c) => onInsertInternal(c.id)}
            onDismiss={onClose}
          />
        </>
      )}
    </Picker>
  )
}
