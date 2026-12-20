import { useEffect, useRef, useState } from 'react'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pdfRoot, pdfDocumentOptions, computePdfScale } from './books.mjs'
import { workspaceFileUrl } from './media.mjs'
import { useViewerKeys, zoomKey } from './viewer-hooks.jsx'
import { ZoomControls } from '../zoom.jsx'

pdf.GlobalWorkerOptions.workerSrc = pdfRoot + 'pdf.worker.mjs'

// The desktop protocol caps each range at 2 MiB. PDF.js may coalesce adjacent requests.
async function readRange(url, begin, end, signal) {
  const bytes = new Uint8Array(end - begin)
  for (let cursor = begin; cursor < end;) {
    const stop = Math.min(end, cursor + 2097152)
    const r = await fetch(url, { headers: { Range: 'bytes=' + cursor + '-' + (stop - 1) }, signal })
    if (r.status !== 206) throw Error('PDF range unavailable')
    const chunk = new Uint8Array(await r.arrayBuffer())
    if (chunk.length !== stop - cursor) throw Error('File size changed')
    bytes.set(chunk, cursor - begin)
    cursor = stop
  }
  return bytes
}
function Thumbnail({ doc, page, go }) {
  const ref = useRef()
  useEffect(() => {
    let task,
      live = true
    const observer = new IntersectionObserver(async ([entry]) => {
      if (!entry.isIntersecting || !live || task) return
      try {
        const p = await doc.getPage(page)
        if (!live) return
        const canvas = ref.current
        const viewport = p.getViewport({ scale: 116 / p.getViewport({ scale: 1 }).width })
        canvas.width = viewport.width
        canvas.height = viewport.height
        task = p.render({ canvas, viewport })
        await task.promise
        observer.disconnect()
      } catch {}
    })
    observer.observe(ref.current)
    return () => {
      live = false
      observer.disconnect()
      task?.cancel()
    }
  }, [doc, page])
  return (
    <button onClick={go}>
      <canvas ref={ref} width="116" height="150" />
      {page}
    </button>
  )
}
export function Outline({ items, go }) {
  return items?.map((item, i) => (
    <div key={i} style={{ paddingLeft: 8 }}>
      <button onClick={() => go(item)}>{item.title || item.label}</button>
      <Outline items={item.items || item.subitems} go={go} />
    </div>
  ))
}
export default function PdfViewer({ workspaceId, path, onOpenExternal }) {
  const container = useRef(),
    api = useRef(),
    input = useRef()
  const [doc, setDoc] = useState(null),
    [page, setPage] = useState(1),
    [outline, setOutline] = useState([])
  const [mode, setMode] = useState('fit-width'),
    [zoom, setZoom] = useState(100)
  const [panel, show] = useState(''),
    [count, setCount] = useState(''),
    [error, fail] = useState('')
  useEffect(() => {
    const ctrl = new AbortController(),
      signal = ctrl.signal
    let task, viewer
    const style = document.createElement('link')
    style.rel = 'stylesheet'
    style.href = pdfRoot + 'pdf_viewer.css'
    document.head.append(style)
    async function load() {
      const { PDFViewer, EventBus, PDFLinkService, PDFFindController } =
        await import('pdfjs-dist/legacy/web/pdf_viewer.mjs')
      const url = workspaceFileUrl(workspaceId, path)
      const meta = await fetch(url, { method: 'HEAD', signal })
      const length = Number(meta.headers.get('content-length'))
      if (!meta.ok || !length) throw Error('Empty or inaccessible PDF')
      const range = new pdf.PDFDataRangeTransport(
        length,
        await readRange(url, 0, Math.min(65536, length), signal),
        true,
      )
      range.requestDataRange = (begin, end) =>
        readRange(url, begin, end, signal)
          .then((chunk) => {
            if (!signal.aborted) range.onDataRange(begin, chunk)
          })
          .catch((e) => {
            if (!signal.aborted) {
              fail(e.message)
              task.destroy()
            }
          })
      task = pdf.getDocument({ ...pdfDocumentOptions(url), range, length })
      const loaded = await task.promise
      if (signal.aborted) return
      const eventBus = new EventBus()
      const linkService = new PDFLinkService({ eventBus })
      linkService.externalLinkEnabled = false
      const findController = new PDFFindController({ eventBus, linkService })
      viewer = new PDFViewer({
        container: container.current,
        eventBus,
        linkService,
        findController,
        abortSignal: signal,
        imageResourcesPath: pdfRoot + 'images/',
        annotationMode: pdf.AnnotationMode.ENABLE,
        enableAutoLinking: false,
        maxCanvasPixels: 16777216,
      })
      linkService.setViewer(viewer)
      linkService.setDocument(loaded)
      eventBus.on('pagesinit', () => {
        viewer.currentScaleValue = 'page-width'
        setDoc(loaded)
      })
      eventBus.on('pagechanging', (e) => setPage(e.pageNumber))
      eventBus.on('scalechanging', (e) => setZoom(Math.round(e.scale * 100)))
      const matches = ({ matchesCount: m }) => {
        if (m) setCount(m.current + ' / ' + m.total)
      }
      eventBus.on('updatefindmatchescount', matches)
      eventBus.on('updatefindcontrolstate', matches)
      api.current = { viewer, linkService, eventBus }
      viewer.setDocument(loaded)
      setOutline((await loaded.getOutline()) || [])
    }
    load().catch((e) => {
      if (!signal.aborted) fail(e.message)
    })
    return () => {
      viewer?.setDocument(null)
      ctrl.abort()
      task?.destroy()
      style.remove()
    }
  }, [workspaceId, path])
  useEffect(() => {
    if (!doc) return
    const viewer = api.current.viewer
    function fit() {
      if (typeof mode === 'number') viewer.currentScale = computePdfScale(1, 1, 1, 1, mode)
      else viewer.currentScaleValue = mode === 'fit-width' ? 'page-width' : 'page-fit'
    }
    const observer = new ResizeObserver(fit)
    observer.observe(container.current)
    fit()
    return () => observer.disconnect()
  }, [doc, mode])
  function change(z, fit) {
    setMode(fit ? 'fit-width' : z)
  }
  useViewerKeys((e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
      input.current.focus()
      return true
    }
    return zoomKey(e, zoom, change, 400)
  })
  function find(prev = false) {
    const query = input.current.value
    api.current?.eventBus.dispatch('find', {
      source: input.current,
      type: 'again',
      query,
      findPrevious: prev,
      highlightAll: true,
      caseSensitive: false,
      entireWord: false,
    })
  }
  return (
    <>
      <header className="edit-tools">
        {['Outline', 'Thumbnails'].map((name) => (
          <button
            key={name}
            className={panel === name ? 'selected' : ''}
            onClick={() => show(panel === name ? '' : name)}
          >
            {name}
          </button>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            find()
          }}
        >
          <input
            ref={input}
            aria-label="Find in PDF"
            placeholder="Find in PDF"
            type="search"
            size={14}
          />
          <button type="button" onClick={() => find(true)}>
            Previous
          </button>
          <button>Next</button>
          {count}
        </form>
        <button onClick={() => setMode('fit-width')}>Fit width</button>
        <button onClick={() => setMode('fit-page')}>Fit page</button>
        <button disabled={!doc} onClick={() => (api.current.viewer.pagesRotation += 90)}>
          Rotate
        </button>
        <button onClick={onOpenExternal}>Open externally</button>
      </header>
      {error && <p role="alert">{error}</p>}
      <div className="dd-reader">
        {panel && doc && (
          <aside className="dd-drawer">
            {panel === 'Outline' ? (
              outline.length ? (
                <Outline
                  items={outline}
                  go={(item) => item.dest && api.current.linkService.goToDestination(item.dest)}
                />
              ) : (
                <p>No bookmarks</p>
              )
            ) : (
              Array.from({ length: doc.numPages }, (_, i) => (
                <Thumbnail
                  key={i}
                  page={i + 1}
                  doc={doc}
                  go={() => (api.current.viewer.currentPageNumber = i + 1)}
                />
              ))
            )}
          </aside>
        )}
        <div className="dd-paper">
          <div className="dd-pdf" ref={container}>
            <div className="pdfViewer" />
          </div>
        </div>
      </div>
      <footer>
        <span>{path}</span>
        {doc && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              api.current.viewer.currentPageNumber = +e.currentTarget.elements.page.value
            }}
          >
            <input
              key={page}
              name="page"
              aria-label="Page"
              type="number"
              min="1"
              max={doc.numPages}
              defaultValue={page}
            />{' '}
            / {doc.numPages}
          </form>
        )}
        <ZoomControls zoom={zoom} autoFit={typeof mode === 'string'} max={400} onChange={change} />
      </footer>
    </>
  )
}
