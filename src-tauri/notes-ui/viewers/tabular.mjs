import Papa from 'papaparse'
export function normalizeObjects(objects) {
  const keys = new Set()
  for (const o of objects) for (const k of Object.keys(o)) keys.add(k)
  const columns = [...keys]
  return {
    columns,
    rows: objects.map((o) => columns.map((k) => (Object.hasOwn(o, k) ? (o[k] ?? '') : ''))),
  }
}
export function parseTabular(ext, text) {
  if (['jsonl', 'ndjson'].includes(ext))
    return normalizeObjects(
      text
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((line) => JSON.parse(line)),
    )
  const { data, errors } = Papa.parse(text, {
    delimiter: ext === 'tsv' ? '\t' : '',
    skipEmptyLines: true,
  })
  const bad = errors.find((e) => e.type === 'Quotes')
  if (bad) throw Error(bad.message)
  const columns = data.shift() || []
  for (const row of data)
    while (columns.length < row.length) columns.push('Column ' + (columns.length + 1))
  return { columns, rows: data }
}
export function cell(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object')
    return JSON.stringify(value, (k, v) => (typeof v === 'bigint' ? String(v) : v))
  return String(value)
}
export function queryRows(rows, { sorting = [], filters = [], query = '' }) {
  const lower = query.toLowerCase()
  const match = (v, q) => cell(v).toLowerCase().includes(q)
  const out = rows.filter(
    (row) =>
      (!lower || row.some((c) => match(c, lower))) &&
      filters.every(({ id, value }) => match(row[id], value.toLowerCase())),
  )
  if (sorting.length) {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
    out.sort((a, b) => {
      for (const { id, desc } of sorting) {
        const diff = collator.compare(cell(a[id]), cell(b[id]))
        if (diff) return desc ? -diff : diff
      }
      return 0
    })
  }
  return out
}
