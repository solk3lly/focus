export const pdfRoot = '/dot-dash/pdfjs/'
export function pdfDocumentOptions(url) {
  return {
    url,
    cMapUrl: pdfRoot + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: pdfRoot + 'standard_fonts/',
    wasmUrl: pdfRoot + 'wasm/',
    iccUrl: pdfRoot + 'iccs/',
    isEvalSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
  }
}
export function computePdfScale(w, h, width, height, mode) {
  if (mode === 'fit-width' || mode === 'fit-page') {
    if (w <= 0 || width <= 0 || (mode === 'fit-page' && (h <= 0 || height <= 0))) return 1
    const scale = mode === 'fit-width' ? width / w : Math.min(width / w, height / h)
    return Number.isFinite(scale) && scale > 0 ? scale : 1
  }
  if (!Number.isFinite(mode)) return 1
  return Math.max(0.5, Math.min(4, mode / 100))
}
export function foliateSandboxPolicy() {
  return 'allow-same-origin'
}
export function rememberPosition(positions, path, cfi) {
  const next = { ...positions }
  delete next[path]
  next[path] = cfi
  return Object.fromEntries(Object.entries(next).slice(-48))
}
