import { useLayoutEffect, useRef } from 'react'
import { StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { parseMarkdown, withPrintPreview } from './markdown.mjs'
import { command } from '../ui/notes/files.mjs'
import { localPath } from '../ui/notes/links.mjs'

async function images(root, doc) {
  for (const node of root.querySelectorAll('[data-image]')) {
    try {
      const path = localPath(doc.path, decodeURIComponent(node.dataset.image))
      if (!path) throw Error()
      const img = new Image()
      img.alt = node.textContent
      img.src = await command('image', { id: doc.handle.id, path })
      await img.decode()
      node.replaceChildren(img)
    } catch {
      node.textContent = 'Missing image · ' + node.dataset.image
    }
  }
}
class Block extends WidgetType {
  constructor(html, doc) {
    super()
    this.html = html
    this.doc = doc
  }
  eq(other) {
    return other.html === this.html && other.doc === this.doc
  }
  toDOM(view) {
    const div = document.createElement('div')
    div.className = 'md-body md-block'
    div.innerHTML = this.html
    images(div, this.doc)
    div.addEventListener('click', (e) => {
      if (e.target.closest('a,input')) return
      const pos = view.posAtDOM(div)
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true })
      view.focus()
    })
    return div
  }
}
export function livePreview(doc) {
  let text, blocks
  const render = (state) => {
    if (text !== state.doc) {
      text = state.doc
      blocks = parseMarkdown(text.toString()).blocks
    }
    const ranges = []
    for (const b of blocks) {
      if (state.selection.ranges.some((r) => r.from <= b.to && r.to >= b.from)) continue
      ranges.push(
        Decoration.replace({ widget: new Block(b.html, doc), block: true }).range(b.from, b.to),
      )
    }
    return Decoration.set(ranges, true)
  }
  return StateField.define({
    create: render,
    update: (val, tr) => (tr.docChanged || tr.selection ? render(tr.state) : val),
    provide: (f) => EditorView.decorations.from(f),
  })
}
export function Reading({ doc, font, zoom }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const root = ref.current
    root.innerHTML = parseMarkdown(doc.writer.text).html
    images(root, doc)
  }, [doc, doc.writer.text])
  return <article style={{ fontSize: (font * zoom) / 100 }} ref={ref} className="md-body md-reading" />
}
export async function exportPDF(doc) {
  return withPrintPreview(doc.writer.text, {
    mount(html) {
      const root = document.createElement('article')
      root.className = 'md-body md-print'
      root.innerHTML = html
      document.body.append(root)
      return root
    },
    async ready(root) {
      await images(root, doc)
      root.getBoundingClientRect()
      await document.fonts.ready
    },
    print: () => command('pdf'),
  })
}
