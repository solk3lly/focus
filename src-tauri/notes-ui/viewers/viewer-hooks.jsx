import { useEffect, useState } from 'react'
export function useViewerKeys(handler) {
  useEffect(() => {
    const key = (e) => {
      if (
        document.querySelector('dialog[open]') ||
        e.target.closest('input,textarea,select,[contenteditable]')
      )
        return
      if (handler(e)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  })
}
export function useSize(ref) {
  const [size, set] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => set(e.contentRect))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return size
}
export function zoomKey(e, zoom, change, max = 200) {
  if (!e.ctrlKey && !e.metaKey) return false
  if (e.key === '0') change(100, true)
  else if (['+', '=', '-'].includes(e.key))
    change(Math.max(50, Math.min(max, zoom + (e.key === '-' ? -10 : 10))))
  else return false
  return true
}
