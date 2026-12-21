import { parseTabular, normalizeObjects, queryRows } from './tabular.mjs'
import { readBlob } from './media.mjs'

// Keep row materialization, sorting and filtering outside the WebView UI thread.
let source, selection, key
async function load({ ext, url, text }) {
  if (ext !== 'parquet') return parseTabular(ext, text ?? (await (await readBlob(url)).text()))
  const { parquetReadObjects } = await import('hyparquet')
  const head = await fetch(url, { method: 'HEAD' })
  const byteLength = Number(head.headers.get('Content-Length'))
  if (!head.ok || !Number.isSafeInteger(byteLength) || byteLength <= 0) throw Error('Unable to read Parquet metadata')
  const file = {
    byteLength,
    async slice(start, end = byteLength) {
      const bytes = new Uint8Array(end - start)
      for (let offset = start; offset < end; offset += 2097152) {
        const stop = Math.min(offset + 2097152, end)
        const r = await fetch(url, { headers: { Range: 'bytes=' + offset + '-' + (stop - 1) } })
        if (r.status !== 206) throw Error('Parquet range unavailable')
        const chunk = await r.arrayBuffer()
        if (chunk.byteLength !== stop - offset) throw Error('Invalid Parquet range length')
        bytes.set(new Uint8Array(chunk), offset - start)
      }
      return bytes.buffer
    },
  }
  return normalizeObjects(await parquetReadObjects({ file }))
}
self.onmessage = async ({ data }) => {
  const { id, offset, limit, options } = data
  try {
    source ??= load(data)
    const { columns, rows } = await source
    const next = JSON.stringify(options)
    if (key !== next) {
      selection = queryRows(rows, options)
      key = next
    }
    self.postMessage({
      id,
      headers: columns,
      rows: selection.slice(offset, offset + limit),
      totalRows: selection.length,
    })
  } catch (e) {
    self.postMessage({ id, error: e.message })
  }
}
