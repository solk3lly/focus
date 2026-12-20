import { useEffect, useRef, useState } from 'react'
import { workspaceFileUrl, subtitleFiles, srtToVtt, readBlob } from './media.mjs'
import { useViewerKeys } from './viewer-hooks.jsx'

function Subtitle({ src, name, first }) {
  const [url, set] = useState(null)
  useEffect(() => {
    const ctrl = new AbortController()
    let object
    readBlob(src, ctrl.signal)
      .then((b) => b.text())
      .then((text) => {
        if (ctrl.signal.aborted) return
        const vtt = /\.srt$/i.test(name) ? srtToVtt(text) : text
        set((object = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }))))
      })
      .catch(() => {})
    return () => {
      ctrl.abort()
      if (object) URL.revokeObjectURL(object)
    }
  }, [src, name])
  return url ? <track src={url} label={name} kind="captions" default={first} /> : null
}

export default function MediaPlayer({ workspaceId, path, kind, files, onOpenExternal }) {
  const media = useRef()
  const [failed, fail] = useState(false)
  const Player = kind === 'audio' ? 'audio' : 'video'
  useViewerKeys((e) => {
    const m = media.current
    if (e.ctrlKey || e.altKey || e.metaKey) return
    switch (e.key.toLowerCase()) {
      case ' ':
        if (m.paused) m.play().catch(() => fail(true))
        else m.pause()
        break
      case 'arrowright':
      case 'arrowleft':
        m.currentTime = Math.max(0, m.currentTime + (e.key === 'ArrowRight' ? 5 : -5))
        break
      case 'm':
        m.muted = !m.muted
        break
      case 'f':
        if (document.fullscreenElement) document.exitFullscreen()
        else m.requestFullscreen()
        break
      default:
        return
    }
    return true
  })
  return (
    <>
      <div className="dd-stage">
        <Player
          ref={media}
          controls
          preload="metadata"
          onError={() => fail(true)}
          src={workspaceFileUrl(workspaceId, path)}
        >
          {subtitleFiles(path, files.keys()).map((p, i) => (
            <Subtitle
              key={p}
              name={p.split('/').pop()}
              src={workspaceFileUrl(workspaceId, p)}
              first={!i}
            />
          ))}
        </Player>
      </div>
      {failed && (
        <p role="alert">Playback failed. The file may be damaged or a GStreamer codec may be missing.</p>
      )}
      <footer>
        <span>{path}</span>
        <select
          aria-label="Playback speed"
          defaultValue={1}
          onChange={(e) => (media.current.playbackRate = +e.target.value)}
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
        <button onClick={onOpenExternal}>Open in System Player</button>
      </footer>
    </>
  )
}
