import { useEffect, useState, useRef } from 'react'
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch'
import { imageMarkdown, workspaceFileUrl, imageDecoderStrategy, readBlob, sizeLabel } from './media.mjs'
import { useViewerKeys, useSize, zoomKey } from './viewer-hooks.jsx'
import { ZoomControls } from '../zoom.jsx'

export default function ImageViewer({ workspaceId, path, size, notePaths = [], onOpenExternal }) {
  const url = workspaceFileUrl(workspaceId, path)
  const decoder = imageDecoderStrategy(path)
  const stage = useRef(),
    controls = useRef(),
    canvas = useRef()
  const box = useSize(stage)
  const [src, setSrc] = useState(decoder.startsWith('img-') ? url : null)
  const [error, fail] = useState('')
  const [dim, setDim] = useState([0, 0])
  const [rotation, rotate] = useState(0),
    [x, flipX] = useState(1),
    [y, flipY] = useState(1)
  const [checker, toggle] = useState(false),
    [pages, setPages] = useState(null),
    [page, go] = useState(0)
  const [zoom, setZoom] = useState(100),
    [fit, setFit] = useState(true)
  const [copied, copy] = useState('')
  const [target, choose] = useState(notePaths[0] || '')
  const note = notePaths.includes(target) ? target : ''
  const [width, height] = rotation % 180 ? [dim[1], dim[0]] : dim
  useEffect(() => {
    if (decoder.startsWith('img-')) return
    const controller = new AbortController()
    let object
    async function decode() {
      const blob = await readBlob(url, controller.signal)
      if (decoder === 'utif') {
        const { default: utif } = await import('utif')
        const buffer = await blob.arrayBuffer()
        const frames = utif.decode(buffer).filter((f) => f.t256 && f.t257)
        if (!frames.length) throw Error('No TIFF pages')
        setPages({ utif, buffer, frames })
      } else {
        const { heicTo } = await import('heic-to/csp')
        const result = await heicTo({ blob, type: 'image/png' })
        if (!controller.signal.aborted) setSrc((object = URL.createObjectURL(result)))
      }
    }
    decode().catch((e) => fail(e.message))
    return () => {
      controller.abort()
      if (object) URL.revokeObjectURL(object)
    }
  }, [url, decoder])
  useEffect(() => {
    if (!pages) return
    try {
      const { utif, buffer, frames } = pages
      const frame = { ...frames[page] }
      if (frame.t256[0] * frame.t257[0] > 64000000) throw Error('TIFF page too large')
      utif.decodeImage(buffer, frame)
      const c = canvas.current
      c.width = frame.width
      c.height = frame.height
      c.getContext('2d').putImageData(
        new ImageData(new Uint8ClampedArray(utif.toRGBA8(frame)), c.width, c.height),
        0,
        0,
      )
      setDim([c.width, c.height])
    } catch (e) {
      fail(e.message)
    }
  }, [pages, page])
  function change(value, auto = false) {
    setFit(auto)
    const scale = auto ? Math.min(1, box.width / width, box.height / height) : value / 100
    if (width && box.width) controls.current?.centerView(scale, 0)
  }
  useEffect(() => {
    if (fit) change(100, true)
  }, [width, height, box, fit])
  useViewerKeys((e) => zoomKey(e, zoom, change, 800))
  return (
    <>
      <header className="edit-tools">
        <button onClick={() => rotate(rotation + 90)}>Rotate 90°</button>
        <button onClick={() => flipX(-x)}>Flip H</button>
        <button onClick={() => flipY(-y)}>Flip V</button>
        <button aria-pressed={checker} onClick={() => toggle(!checker)}>
          Checkerboard
        </button>
        {pages && (
          <select aria-label="TIFF page" value={page} onChange={(e) => go(+e.target.value)}>
            {pages.frames.map((_, i) => (
              <option key={i} value={i}>
                Page {i + 1}
              </option>
            ))}
          </select>
        )}
        {!!notePaths.length && (
          <select
            aria-label="Copy relative to note"
            value={note}
            onChange={(e) => {
              choose(e.target.value)
              copy('')
            }}
          >
            <option value="">Workspace root</option>
            {notePaths.map((path) => (
              <option key={path} value={path}>
                {path}
              </option>
            ))}
          </select>
        )}
        <button
          onClick={() =>
            navigator.clipboard.writeText(imageMarkdown(note, path)).then(
              () => copy('Copied'),
              () => copy('Clipboard unavailable'),
            )
          }
        >
          {copied || 'Copy Markdown'}
        </button>
        <button onClick={onOpenExternal}>Open externally</button>
      </header>
      {error && <p role="alert">{error}</p>}
      <div ref={stage} className={'dd-stage' + (checker ? ' checker' : '')}>
        <TransformWrapper
          ref={controls}
          minScale={0.001}
          maxScale={8}
          onZoomStart={() => setFit(false)}
          onTransform={(_, state) => setZoom(Math.round(state.scale * 100))}
        >
          <TransformComponent wrapperStyle={{ width: '100%', height: '100%' }}>
            <div style={{ width, height, display: 'grid', placeItems: 'center' }}>
              <div
                style={{
                  transform: 'rotate(' + rotation + 'deg) scale(' + x + ',' + y + ')',
                  display: 'flex',
                  position: 'absolute',
                }}
              >
                {decoder === 'utif' ? (
                  <canvas ref={canvas} />
                ) : (
                  src && (
                    <img
                      draggable={false}
                      alt={path}
                      style={{ maxWidth: 'none' }}
                      src={src}
                      onLoad={(e) => setDim([e.target.naturalWidth, e.target.naturalHeight])}
                      onError={() => fail('Image unavailable or unsupported')}
                    />
                  )
                )}
              </div>
            </div>
          </TransformComponent>
        </TransformWrapper>
      </div>
      <footer>
        <span>
          {path} · {dim.join(' × ')} · {sizeLabel(size)}
        </span>
        <ZoomControls zoom={zoom} max={800} autoFit={fit} onChange={change} />
      </footer>
    </>
  )
}
