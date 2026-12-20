import {livePreview} from './preview.jsx'
import { useLayoutEffect, useRef } from 'react'
import { EditorState, Transaction, Compartment } from '@codemirror/state'
import { EditorView, keymap, drawSelection, highlightActiveLine, lineNumbers } from '@codemirror/view'
import { history, historyKeymap, defaultKeymap, indentWithTab, undo, redo } from '@codemirror/commands'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { searchKeymap, openSearchPanel } from '@codemirror/search'
import { Bold, Italic, Heading2, Code, SquareCheck, Undo, Redo, Search } from 'lucide-react'
const formats = [
  ['Heading', '## ', '', Heading2],
  ['Bold', '**', '**', Bold],
  ['Italic', '*', '*', Italic],
  ['Code', '`', '`', Code],
  ['Checklist', '- [ ] ', '', SquareCheck],
]
function insert(view, left, right, slash = false) {
  if (!view) return
  const { from, to } = view.state.selection.main
  const start = slash ? from - 1 : from
  view.dispatch({
    changes: { from: start, to, insert: left + view.state.sliceDoc(from, to) + right },
    selection: { anchor: start + left.length, head: start + left.length + to - from },
  })
  view.focus()
}
export function Toolbar({ active }) {
  return (
    <div className="tools">
      {formats.map(([label, l, r, Icon]) => (
        <button key={label} title={label} aria-label={label} onClick={() => insert(active.view, l, r)}>
          <Icon />
        </button>
      ))}
      {[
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
export function Editor({ doc, slot, changed, wrap, font, live, paste }) {
  doc.onPaste=paste
  const mount = useRef(),
    viewRef = useRef()
  useLayoutEffect(() => {
    const compartment = new Compartment()
    let state = doc.states[slot]
    const mode=doc.modes?.[slot]||new Compartment()
    doc.modes??=[]
    doc.modes[slot]=mode
    const extensions = [
      mode.of(live?livePreview(doc):[]),
      EditorView.domEventHandlers({paste(e,v){
        const file=Array.from(e.clipboardData?.files||[]).find(f=>f.type.startsWith('image/'))
        if(!file)return false
        e.preventDefault()
        doc.onPaste(file,v)
        return true
      }}),
      compartment.of(wrap ? EditorView.lineWrapping : []),
      lineNumbers(),
      drawSelection(),
      highlightActiveLine(),
      markdown(),
      syntaxHighlighting(defaultHighlightStyle),
      history(),
      EditorView.contentAttributes.of({ 'aria-label': doc.path, spellcheck: 'false' }),
      keymap.of([...historyKeymap, ...searchKeymap, indentWithTab, ...defaultKeymap]),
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
    view.scrollDOM.scrollTop = doc.scroll[slot] || 0
    view.dom.addEventListener('focusin', () => {
      doc.view = view
    })
    return () => {
      doc.scroll[slot] = view.scrollDOM.scrollTop
      doc.states[slot] = view.state
      doc.views.delete(view)
      if (doc.view === view) doc.view = [...doc.views][0]
      view.destroy()
    }
  }, [doc, slot])
  useLayoutEffect(() => {
    const v = viewRef.current
    v.dispatch({ effects: [doc.compartments[slot].reconfigure(wrap ? EditorView.lineWrapping : []),doc.modes[slot].reconfigure(live?livePreview(doc):[])] })
  }, [wrap, doc, slot, live])
  return (
    <div
      className="note-editor"
      ref={mount}
      style={{ fontSize: font }}
      onKeyUp={(e) => {
        const v = viewRef.current,
          at = v.state.selection.main.head
        if (e.key === '/' && v.state.doc.lineAt(at).text === '/') {
          const box = mount.current.querySelector('.slash')
          if (box) box.hidden = false
        } else if (e.key !== 'Tab') mount.current.querySelector('.slash').hidden = true
      }}
    >
      <div className="slash" hidden>
        {formats.map(([label, l, r, Icon]) => (
          <button
            key={label}
            onClick={(e) => {
              insert(viewRef.current, l, r, true)
              e.currentTarget.parentNode.hidden = true
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
