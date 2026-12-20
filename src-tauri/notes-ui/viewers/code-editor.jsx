import { useEffect, useState } from 'react'
import { EditorState } from '@codemirror/state'
import { foldGutter, bracketMatching, foldKeymap } from '@codemirror/language'
import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { keymap, rectangularSelection } from '@codemirror/view'
import { openSearchPanel } from '@codemirror/search'
import { indentationMarkers } from '@replit/codemirror-indentation-markers'
import { Editor } from '../editor.jsx'
import { resolveCodeLanguage } from './languages.mjs'
import { ZoomControls } from '../zoom.jsx'
export { resolveCodeLanguage }

const tools = [
  foldGutter(),
  bracketMatching(),
  closeBrackets(),
  autocompletion(),
  rectangularSelection(),
  EditorState.allowMultipleSelections.of(true),
  indentationMarkers(),
  keymap.of([...closeBracketsKeymap, ...foldKeymap]),
]

export default function CodeEditor({
  doc,
  zoom,
  wrap,
  changed,
  onSave,
  onOpenVSCode,
  onZoom,
  font = 16,
  children,
}) {
  const [language, set] = useState(null)
  const [wrapped, toggle] = useState(wrap)
  useEffect(() => {
    let active = true
    resolveCodeLanguage(doc.path)
      .catch(() => ({ name: 'Plain text · language unavailable' }))
      .then((result) => {
        if (active) set({ ...result, extensions: [tools, result.support || []] })
      })
    return () => {
      active = false
    }
  }, [doc.path])
  return (
    <>
      <header className="edit-tools">
        <strong>{doc.path}</strong>
        {children}
        <button className={wrapped ? 'selected' : ''} onClick={() => toggle(!wrapped)}>
          Wrap
        </button>
        <button onClick={() => doc.view && openSearchPanel(doc.view)}>Find / Replace</button>
        <button onClick={onOpenVSCode}>Open in VS Code</button>
        <button onClick={onSave}>Save</button>
      </header>
      <div className="panes dd-code">
        {language ? (
          <Editor
            slot={0}
            doc={doc}
            changed={changed}
            wrap={wrapped}
            font={(font * zoom) / 100}
            code={language.extensions}
          />
        ) : (
          <p>Loading editor…</p>
        )}
      </div>
      <footer>
        <span>{language?.name}</span>
        {doc.conflict ? 'Conflict' : doc.writer.dirty ? 'Unsaved' : 'Saved'}
        <ZoomControls
          zoom={zoom}
          onChange={(value, fit) => {
            if (fit) toggle(true)
            onZoom(value, fit)
          }}
        />
      </footer>
    </>
  )
}
