import { useEffect, useState, useRef } from 'react'
import { makeBook } from '../vendor/foliate-js/view.js'
import { workspaceFileUrl, readBlob } from './media.mjs'
import { safeDocument, sanitizeOfficeHtml } from './safe-html.mjs'
import { useViewerKeys } from './viewer-hooks.jsx'
import { ZoomControls } from '../zoom.jsx'

function protectSections(book, signal) {
  const urls = new Set()
  signal.addEventListener('abort', () => {
    for (const url of urls) URL.revokeObjectURL(url)
  })
  for (const section of book.sections) {
    const { load, unload } = section
    let previous
    section.load = async () => {
      const source = await load.call(section)
      if (!source.startsWith('blob:')) throw Error('External book resource blocked')
      const raw = await readBlob(source, signal)
      const html = raw.type.startsWith('image/') ? '<img src="' + source + '">' : await raw.text()
      signal.throwIfAborted()
      const safe = safeDocument(sanitizeOfficeHtml(html, true), 'img{max-width:100%;max-height:100vh}')
      const url = URL.createObjectURL(new Blob([safe], { type: 'text/html' }))
      urls.add(url)
      previous = url
      return url
    }
    section.unload = () => {
      if (previous) {
        URL.revokeObjectURL(previous)
        urls.delete(previous)
      }
      unload?.call(section)
    }
  }
}
function Contents({ items, go }) {
  return items?.map((item, i) => (
    <div key={i} style={{ paddingLeft: 8 }}>
      <button onClick={() => go(item.href)}>{item.label}</button>
      <Contents items={item.subitems} go={go} />
    </div>
  ))
}
export default function EpubViewer({
  workspaceId,
  path,
  zoom,
  font,
  onZoom,
  onOpenExternal,
  position,
  onPosition,
}) {
  const host = useRef(),
    reader = useRef(),
    searchId = useRef(0)
  const [book, setBook] = useState(null),
    [panel, show] = useState(''),
    [results, setResults] = useState([])
  const [scroll, setScroll] = useState(false),
    [error, fail] = useState('')
  useEffect(() => {
    const v = document.createElement('foliate-view')
    const controller = new AbortController()
    const { signal } = controller
    reader.current = v
    host.current.append(v)
    v.addEventListener('external-link', (e) => e.preventDefault())
    v.addEventListener('relocate', ({ detail }) => {
      if (detail.cfi && !signal.aborted) onPosition(detail.cfi)
    })
    async function load() {
      const blob = await readBlob(workspaceFileUrl(workspaceId, path), signal)
      const model = await makeBook(new File([blob], path, { type: blob.type }))
      if (signal.aborted) {
        model.destroy?.()
        return
      }
      protectSections(model, signal)
      await v.open(model)
      if (signal.aborted) {
        v.close()
        return
      }
      setBook(model)
      await v.init({ lastLocation: position, showTextStart: true })
    }
    load().catch((e) => {
      if (!signal.aborted) fail(e.message)
    })
    return () => {
      searchId.current++
      controller.abort()
      v.close()
      v.book?.destroy?.()
      v.remove()
    }
  }, [workspaceId, path])
  useEffect(() => {
    if (!book) return
    const renderer = reader.current.renderer
    renderer.setAttribute('flow', scroll ? 'scrolled' : 'paginated')
    const theme = () => {
      const css = getComputedStyle(host.current)
      renderer.setStyles?.(
        'html,body{color:' +
          css.color +
          '!important;background:' +
          css.getPropertyValue('--panel') +
          '!important;font-size:' +
          (font * zoom) / 100 +
          'px!important;line-height:1.65}',
      )
    }
    theme()
    const observer = new MutationObserver(theme)
    observer.observe(document.documentElement, { attributes: true })
    return () => observer.disconnect()
  }, [book, scroll, zoom, font])
  useViewerKeys((e) => {
    if (!book) return
    if (e.key === 'ArrowLeft') reader.current.goLeft()
    else if (e.key === 'ArrowRight') reader.current.goRight()
    else return
    return true
  })
  async function search(e) {
    e.preventDefault()
    const id = ++searchId.current
    const query = e.currentTarget.elements.query.value.trim()
    if (!query) return
    show('results')
    setResults([])
    try {
      for await (const group of reader.current.search({ query })) {
        if (searchId.current !== id) return
        if (group.subitems) setResults((old) => old.concat(group.subitems))
      }
    } catch (e) {
      fail(e.message)
    }
  }
  return (
    <>
      <header className="edit-tools">
        <button onClick={() => show(panel === 'toc' ? '' : 'toc')}>Contents</button>
        <button onClick={() => setScroll(!scroll)} disabled={reader.current?.isFixedLayout}>
          {scroll ? 'Paginated' : 'Scrolled'}
        </button>
        <form onSubmit={search}>
          <input type="search" name="query" placeholder="Search book" size={16} />
          <button disabled={!book}>Find</button>
        </form>
        <button onClick={onOpenExternal}>Open externally</button>
      </header>
      {error && <p role="alert">{error}</p>}
      <div className="dd-reader">
        {panel && (
          <aside className="dd-drawer">
            <button onClick={() => show('')}>Close</button>
            {panel === 'toc' ? (
              <Contents items={book?.toc} go={(href) => reader.current.goTo(href)} />
            ) : results.length ? (
              results.map(({ cfi, excerpt }, i) => (
                <button key={i} onClick={() => reader.current.goTo(cfi)}>
                  {excerpt.pre}
                  {excerpt.match}
                  {excerpt.post}
                </button>
              ))
            ) : (
              'No results'
            )}
          </aside>
        )}
        <div className="dd-paper" ref={host} />
      </div>
      <footer>
        <span>{path}</span>
        <button disabled={!book} onClick={() => reader.current.prev()}>
          Previous
        </button>
        <button disabled={!book} onClick={() => reader.current.next()}>
          Next
        </button>
        <ZoomControls zoom={zoom} onChange={onZoom} />
      </footer>
    </>
  )
}
