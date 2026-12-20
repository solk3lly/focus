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
  if (mode === 'fit-width') return width / w
  if (mode === 'fit-page') return Math.min(width / w, height / h)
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
