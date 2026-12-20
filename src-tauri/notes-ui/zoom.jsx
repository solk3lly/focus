import { Minus, Plus } from 'lucide-react'
import { clampZoom } from './zoom.mjs'

export function ZoomControls({ zoom, autoFit, onChange, max = 200 }) {
  return (
    <div className="dd-zoom">
      <button
        aria-label="Zoom out"
        disabled={zoom <= 50}
        onClick={() => onChange(clampZoom(zoom - 10, max))}
      >
        <Minus />
      </button>
      <button title="Reset zoom" onClick={() => onChange(100)}>
        {zoom}%
      </button>
      <button
        aria-label="Zoom in"
        disabled={zoom >= max}
        onClick={() => onChange(clampZoom(zoom + 10, max))}
      >
        <Plus />
      </button>
      <button className={autoFit ? 'selected' : ''} onClick={() => onChange(100, true)}>
        Fit
      </button>
    </div>
  )
}
