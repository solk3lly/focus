import { COMMAND_DEFS, filterCommands, inlineTrigger, rankQuickOpen } from './commands.mjs'
import { InlineEditorMenu, fileOption } from './command-palette.jsx'
import { relativePath } from '../ui/notes/links.mjs'
import { moveLineUp, moveLineDown } from '@codemirror/commands'
import { livePreview } from './preview.jsx'
import { useState, useLayoutEffect, useRef } from 'react'
import { EditorState, Transaction, Compartment } from '@codemirror/state'
import { EditorView, keymap, drawSelection, highlightActiveLine, lineNumbers } from '@codemirror/view'
import { history, historyKeymap, defaultKeymap, indentWithTab, undo, redo } from '@codemirror/commands'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { searchKeymap, openSearchPanel } from '@codemirror/search'
import { Link2, Bold, Italic, Heading2, Code, SquareCheck, Undo, Redo, Search } from 'lucide-react'
// Markdown shortcuts must run before CodeMirror's selection and delete-line commands.
const markdownKeys = COMMAND_DEFS.filter(
  (c) => c.shortcut && (c.group === 'Format' || c.group === 'Insert'),
).map((cmd) => ({
  key: cmd.shortcut
    .replace('Ctrl', 'Mod')
    .replaceAll(' ', '-')
    .replace(/[A-Z]$/, (k) => k.toLowerCase()),
  cmd,
}))
const formats = [
  ['Heading', '## ', '', Heading2],
  ['Bold', '**', '**', Bold],
  ['Italic', '*', '*', Italic],
  ['Code', '`', '`', Code],
  ['Checklist', '- [ ] ', '', SquareCheck],
]
export function insert(view, left, right, remove = 0) {
  if (!view) return
  const { from, to } = view.state.selection.main
  const start = from - remove
  view.dispatch({
    changes: { from: start, to, insert: left + view.state.sliceDoc(from, to) + right },
    selection: { anchor: start + left.length, head: start + left.length + to - from },
  })
  view.focus()
}
export function Toolbar({ active, onLink }) {
  return (
    <div className="tools">
      {formats.map(([label, l, r, Icon]) => (
        <button key={label} title={label} aria-label={label} onClick={() => insert(active.view, l, r)}>
          <Icon />
        </button>
      ))}
      {[
        [onLink, Link2, 'Insert link'],
        [undo, Undo, 'Undo'],
        [redo, Redo, 'Redo'],
        [openSearchPanel, Search, 'Find'],
      ].map(([fn, Icon, label]) => (
        <button
          key={label}
          title={label}
          aria-label={label}
          onClick={() => {
            if (active.view) fn(active.view)
          }}
        >
          <Icon />
        </button>
      ))}
    </div>
  )
}
export function insertWiki(doc, path, remove = 0) {
  let target = relativePath(doc.path, path)
  if (!target.includes('/')) target = './' + target
  insert(doc.view, '[[' + target + ']]', '', remove)
}
export function editorAction(doc, cmd, link, remove = 0) {
  const v = doc.view
  if (!v) return
  if (cmd.left) return insert(v, cmd.left, cmd.right, remove)
  if (remove) insert(v, '', '', remove)
  if (cmd.group === 'Insert') link(cmd.id)
  if (cmd.id === 'undo') undo(v)
  if (cmd.id === 'redo') redo(v)
}
export function Editor({ doc, slot, changed, wrap, font, live, paste, files, docs, onLink, code }) {
  const [trigger, setTrigger] = useState(null)
  function updateMenu(view) {
    const { head, empty } = view.state.selection.main
    const match = empty && inlineTrigger(view.state.sliceDoc(view.state.doc.lineAt(head).from, head))
    const rect = match && view.coordsAtPos(head)
    setTrigger(rect ? { ...match, rect, head } : null)
  }
  doc.onPaste = paste
  const mount = useRef(),
    viewRef = useRef()
  useLayoutEffect(() => {
    const compartment = new Compartment()
    let state = doc.states[slot]
    const mode = doc.modes?.[slot] || new Compartment()
    doc.modes ??= []
    doc.modes[slot] = mode
    const extensions = [
      mode.of(live ? livePreview(doc) : []),
      EditorView.domEventHandlers({
        paste(e, v) {
          const file = Array.from(e.clipboardData?.files || []).find((f) => f.type.startsWith('image/'))
          if (!file || code) return false
          e.preventDefault()
          doc.onPaste(file, v)
          return true
        },
      }),
      compartment.of(wrap ? EditorView.lineWrapping : []),
      lineNumbers(),
      drawSelection(),
      highlightActiveLine(),
      code || markdown({ base: markdownLanguage, codeLanguages: languages }),
      syntaxHighlighting(defaultHighlightStyle),
      history(),
      EditorView.contentAttributes.of({ 'aria-label': doc.path, spellcheck: 'false' }),
      keymap.of([
        { key: 'Alt-ArrowUp', run: moveLineUp },
        { key: 'Alt-ArrowDown', run: moveLineDown },
        ...(code
          ? []
          : markdownKeys.map(({ key, cmd }) => ({
              key,
              run(view) {
                doc.view = view
                editorAction(doc, cmd, onLink)
                return true
              },
            }))),
        ...historyKeymap,
        ...searchKeymap,
        indentWithTab,
        ...defaultKeymap,
      ]),
    ]
    if (!state || state.sliceDoc() !== doc.writer.text)
      state = EditorState.create({ doc: doc.writer.text, extensions })
    else
      state = state.update({
        effects: doc.compartments[slot].reconfigure(wrap ? EditorView.lineWrapping : []),
      }).state
    const view = new EditorView({
      parent: mount.current,
      state,
      dispatchTransactions(trs, v) {
        v.update(trs)
        if (trs.some((tr) => tr.docChanged || tr.selection)) {
          setTrigger(null)
          if (
            !code &&
            v.hasFocus &&
            trs.some((tr) => tr.isUserEvent('input.type') || tr.isUserEvent('delete.backward'))
          )
            requestAnimationFrame(() => {
              if (doc.views.has(v) && v.hasFocus) updateMenu(v)
            })
        }
        for (const tr of trs)
          if (tr.docChanged) {
            const edits = []
            tr.changes.iterChanges((from, to, a, b, ins) => edits.push([from, to, ins.toString()]))
            for (const edit of edits.reverse()) doc.writer.change(...edit)
            for (const other of doc.views)
              if (other !== v) {
                other.update([
                  other.state.update({
                    changes: tr.changes,
                    annotations: Transaction.addToHistory.of(false),
                  }),
                ])
              }
            changed(doc)
          }
      },
    })
    doc.views.add(view)
    if (!doc.view) doc.view = view
    doc.compartments[slot] = compartment.get(state) === undefined ? doc.compartments[slot] : compartment
    viewRef.current = view
    const dismiss = () => setTrigger(null)
    view.contentDOM.addEventListener('blur', dismiss)
    view.scrollDOM.addEventListener('scroll', dismiss)
    if (doc.focusNext) {
      doc.focusNext = false
      requestAnimationFrame(() => {
        if (doc.views.has(view)) view.focus()
      })
    }
    view.scrollDOM.scrollTop = doc.scroll[slot] || 0
    view.dom.addEventListener('focusin', () => {
      doc.view = view
    })
    return () => {
      doc.scroll[slot] = view.scrollDOM.scrollTop
      doc.states[slot] = view.state
      doc.views.delete(view)
      if (doc.view === view) doc.view = [...doc.views][0]
      setTrigger(null)
      view.destroy()
    }
  }, [doc, slot])
  useLayoutEffect(() => {
    const v = viewRef.current
    v.dispatch({
      effects: [
        doc.compartments[slot].reconfigure(wrap ? EditorView.lineWrapping : []),
        doc.modes[slot].reconfigure(live ? livePreview(doc) : []),
      ],
    })
  }, [wrap, doc, slot, live])
  const items = !trigger
    ? []
    : trigger.type === 'slash'
      ? filterCommands(
          COMMAND_DEFS.filter((c) => c.left || c.group === 'Insert'),
          trigger.query,
        )
      : rankQuickOpen(files(), docs, { query: trigger.query }).map(fileOption)
  return (
    <div className={'note-editor' + (live ? ' live' : '')} ref={mount} style={{ fontSize: font }}>
      {trigger && (
        <InlineEditorMenu
          trigger={trigger}
          items={items}
          onDismiss={() => setTrigger(null)}
          onSelect={(item) => {
            setTrigger(null)
            if (doc.view !== viewRef.current || doc.view.state.selection.main.head !== trigger.head)
              return
            if (trigger.type === 'wiki') insertWiki(doc, item.id, trigger.length)
            else editorAction(doc, item, onLink, trigger.length)
          }}
        />
      )}
    </div>
  )
}
