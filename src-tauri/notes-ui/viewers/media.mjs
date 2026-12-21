import { validNotesPath } from '../../../src/shared/notes-path.mjs'
import { relativePath } from '../../ui/notes/links.mjs'

export function imageMarkdown(note, path) {
  const url = relativePath(note, path).split('/').map(encodeURIComponent).join('/')
  return '![](<' + url + '>)'
}

export function workspaceFileUrl(workspaceId, path) {
  if (!workspaceId || !validNotesPath(path)) throw Error('Invalid workspace path')
  const parts = path.split('/')
  return 'ddfile://localhost/' + [workspaceId, ...parts].map(encodeURIComponent).join('/')
}
export function imageDecoderStrategy(ext) {
  const name = ext.split('.').pop().toLowerCase()
  return name === 'svg'
    ? 'img-safe'
    : ['tif', 'tiff'].includes(name)
      ? 'utif'
      : ['heic', 'heif'].includes(name)
        ? 'heic-to'
        : 'img-native'
}
export function srtToVtt(srt) {
  return (
    'WEBVTT\n\n' +
    srt
      .replace(/^\ufeff/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/^\d+\n(?=\d\d:\d\d:\d\d[,.]\d{3} -->)/gm, '')
      .replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2')
  )
}
export function subtitleFiles(movie, paths) {
  const hasExtension = movie.lastIndexOf('.') > movie.lastIndexOf('/')
  const prefix = (hasExtension ? movie.slice(0, movie.lastIndexOf('.') + 1) : movie + '.').toLowerCase()
  return [...paths].filter(
    (p) => p.toLowerCase().startsWith(prefix) && /^(?:[^/]+\.)?(srt|vtt)$/i.test(p.slice(prefix.length)),
  )
}
export async function readBlob(url, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok)
    throw Error(response.status === 413 ? 'File exceeds the local preview limit' : 'Could not read file')
  return response.blob()
}
export function sizeLabel(bytes) {
  if (!Number.isFinite(bytes)) return ''
  return bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? Math.ceil(bytes / 1024) + ' KiB'
      : (bytes / 1048576).toFixed(1) + ' MiB'
}
