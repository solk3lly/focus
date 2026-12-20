import { useEffect, useRef, useState } from 'react'
import { File } from 'lucide-react'
import { workspaceFileUrl, readBlob, sizeLabel } from './media.mjs'
import { safeDocument, sanitizeOfficeHtml } from './safe-html.mjs'
import { convertOdt } from './odt.mjs'
import { useViewerKeys, useSize } from './viewer-hooks.jsx'
import { ZoomControls } from '../zoom.jsx'

async function renderDocument(kind, blob) {
  if (kind === 'odt') {
    const { default: Zip } = await import('jszip')
    const archive = await Zip.loadAsync(blob)
    return convertOdt(await archive.file('content.xml').async('string'))
  }
  const container = document.createElement('div')
  if (kind === 'docx') {
    const { renderAsync } = await import('docx-preview')
    await renderAsync(blob, container, container, {
      renderAltChunks: false,
      useBase64URL: true,
      ignoreFonts: true,
      inWrapper: false,
    })
  } else {
    const { RTFJS } = await import('rtf.js')
    RTFJS.loggingEnabled(false)
    const doc = new RTFJS.Document(await blob.arrayBuffer())
    container.append(...(await doc.render()))
  }
  return sanitizeOfficeHtml(container.innerHTML)
}

function Slides({ blob, fail, zoom, autoFit }) {
  const stage = useRef(),
    main = useRef(),
    thumbs = useRef()
  const [viewer, set] = useState(null),
    [index, go] = useState(0)
  const total = viewer?.getSlideCount() || 0
  useEffect(() => {
    let live = true,
      engine
    async function load() {
      const { PPTXViewer } = await import('pptxviewjs')
      if (!live) return
      engine = new PPTXViewer({
        autoRenderFirstSlide: false,
        autoChartRerenderDelayMs: 0,
        autoExposeGlobals: false,
      })
      await engine.loadFile(await blob.arrayBuffer())
      if (live) set(engine)
    }
    load().catch((e) => fail(e.message))
    return () => {
      live = false
      engine?.destroy()
    }
  }, [blob])
  useEffect(() => {
    if (!viewer) return
    let live = true
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        const canvas = entry.target
        viewer.renderSlide(+canvas.dataset.index, canvas).catch((e) => {
          if (live) fail(e.message)
        })
      }
    })
    for (const canvas of thumbs.current.querySelectorAll('canvas')) observer.observe(canvas)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [viewer])
  useEffect(() => {
    if (!viewer) return
    const canvas = main.current
    viewer.renderSlide(index, canvas).catch((e) => {
      if (canvas.isConnected) fail(e.message)
    })
    thumbs.current.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [viewer, index])
  useViewerKeys((e) => {
    if (!total) return
    if (e.key === 'ArrowLeft') go(Math.max(0, index - 1))
    else if (e.key === 'ArrowRight') go(Math.min(total - 1, index + 1))
    else return
    return true
  })
  return (
    <div className="dd-reader">
      <aside className="dd-drawer" ref={thumbs}>
        {Array.from({ length: total }, (_, i) => (
          <button className={index === i ? 'selected' : ''} key={i} onClick={() => go(i)}>
            <canvas width="160" height="90" style={{ width: '100%' }} data-index={i} />
            {i + 1}
          </button>
        ))}
      </aside>
      <div className="dd-slides" ref={stage}>
        <button
          onClick={() =>
            document.fullscreenElement ? document.exitFullscreen() : stage.current.requestFullscreen()
          }
        >
          Fullscreen
        </button>
        <canvas
          key={index}
          ref={main}
          width="1280"
          height="720"
          style={
            autoFit ? { width: '100%', height: '100%', objectFit: 'contain' } : { width: zoom + '%' }
          }
        />
      </div>
    </div>
  )
}

export default function OfficeViewer({
  workspaceId,
  path,
  kind,
  size,
  files,
  zoom,
  autoFit,
  onZoom,
  onOpenExternal,
  onReveal,
}) {
  const [content, set] = useState(null),
    [error, fail] = useState('')
  const frame = useRef()
  const box = useSize(frame)
  useEffect(() => {
    if (kind === 'binary') return
    const ctrl = new AbortController()
    readBlob(workspaceFileUrl(workspaceId, path), ctrl.signal)
      .then((blob) => (kind === 'pptx' ? blob : renderDocument(kind, blob)))
      .then(set)
      .catch((e) => fail(e.message))
    return () => ctrl.abort()
  }, [path, kind, workspaceId])
  const modified = files.get(path)?.modified
  const card = kind === 'binary' || error
  const scale = autoFit ? Math.min(1, box.width / 840) : zoom / 100
  return (
    <>
      <div ref={frame} className="dd-reader">
        {card ? (
          <section className="welcome">
            <File />
            <h2>{path.split('/').pop()}</h2>
            <p>{path}</p>
            <p>
              {sizeLabel(size)} {modified && new Date(modified).toLocaleString()}
            </p>
            {error && <p role="alert">Preview unavailable · {error}</p>}
            <button onClick={onOpenExternal}>Open with System App</button>
            <button onClick={onReveal}>Reveal in File Manager</button>
          </section>
        ) : content === null ? (
          <p role="status">Opening document…</p>
        ) : kind === 'pptx' ? (
          <Slides blob={content} fail={fail} zoom={zoom} autoFit={autoFit} />
        ) : (
          <iframe
            title={path}
            className="dd-office"
            sandbox=""
            srcDoc={safeDocument(
              content,
              'html{background:white;color:#222;zoom:' +
                scale +
                '}body{max-width:800px;margin:auto;padding:16px;font:16px/1.55 serif;overflow-wrap:anywhere}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px}img{max-width:100%}',
            )}
          />
        )}
      </div>
      {!card && (
        <footer>
          <span>{path}</span>
          <button onClick={onOpenExternal}>Open externally</button>
          <ZoomControls zoom={zoom} autoFit={autoFit} onChange={onZoom} />
        </footer>
      )}
    </>
  )
}
