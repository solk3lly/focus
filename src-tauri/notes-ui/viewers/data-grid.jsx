import { useState, useMemo, useEffect, useRef } from 'react'
import { getCoreRowModel, useReactTable } from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import CodeEditor from './code-editor.jsx'
import { cell } from './tabular.mjs'
import { workspaceFileUrl } from './media.mjs'
import { command } from '../../ui/notes/files.mjs'

function Grid({ doc, sheet, fail }) {
  const viewport = useRef(),
    worker = useRef(),
    seq = useRef(0)
  const [page, setPage] = useState({ headers: [], rows: [], totalRows: 0, offset: 0 })
  const [sorting, sort] = useState([]),
    [filters, filter] = useState([]),
    [query, search] = useState('')
  const [offset, move] = useState(0),
    [copied, status] = useState('')
  const options = useMemo(() => ({ sorting, filters, query }), [sorting, filters, query])
  const spreadsheet = doc.kind === 'spreadsheet'
  useEffect(() => {
    if (spreadsheet) return
    const w = new Worker('/dot-dash/viewers/grid-worker.js', { type: 'module' })
    worker.current = w
    w.onerror = (e) => fail(e.message || 'Table worker unavailable')
    return () => w.terminate()
  }, [doc, spreadsheet])
  useEffect(() => {
    viewport.current.scrollTop = 0
    move(0)
  }, [options])
  useEffect(() => {
    const id = ++seq.current
    const limit = 500
    let active = true
    const accept = (result) => {
      if (!active || id !== seq.current) return
      if (result.error) fail(result.error)
      else setPage({ ...result, offset })
    }
    const timer = setTimeout(
      () => {
        if (spreadsheet) {
          command('spreadsheet-rows', { ...doc.handle, sheet, ...options, offset, limit })
            .then(accept)
            .catch((e) => {
              if (active) fail(String(e))
            })
        } else {
          worker.current.onmessage = (e) => {
            if (e.data.id === id) accept(e.data)
          }
          const initial = !worker.current.started
          worker.current.postMessage({
            id,
            offset,
            limit,
            options,
            ext: doc.path.split('.').pop().toLowerCase(),
            url: workspaceFileUrl(doc.handle.id, doc.path),
            text: initial ? doc.writer?.text : undefined,
          })
          worker.current.started = true
        }
      },
      query || filters.length ? 100 : 0,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [doc, sheet, options, offset, spreadsheet, fail])
  const columns = useMemo(
    () =>
      page.headers.map((label, i) => ({
        id: String(i),
        header: label || 'Column ' + (i + 1),
        accessorFn: (row) => row[i],
        size: 170,
        minSize: 72,
      })),
    [page.headers],
  )
  const table = useReactTable({
    data: page.rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    state: { sorting, columnFilters: filters },
    manualFiltering: true,
    manualSorting: true,
    onSortingChange: sort,
    onColumnFiltersChange: filter,
    columnResizeMode: 'onChange',
    autoResetPageIndex: false,
  })
  const rows = useVirtualizer({
    count: page.totalRows,
    getScrollElement: () => viewport.current,
    estimateSize: () => 34,
    overscan: 12,
  })
  const visible = rows.getVirtualItems()
  const first = visible[0]?.index ?? 0
  useEffect(() => {
    move(Math.max(0, Math.floor(first / 200) * 200 - 100))
  }, [first])
  const model = table.getRowModel().rows
  const width = table.getTotalSize() + 76
  function copy(text) {
    navigator.clipboard.writeText(text).then(
      () => status('Copied'),
      () => status('Clipboard unavailable'),
    )
  }
  return (
    <>
      <div className="tools dd-query">
        <input
          type="search"
          placeholder="Filter all columns"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <small>
          {page.totalRows.toLocaleString()} rows · {columns.length} columns
        </small>
        <small role="status">{copied}</small>
      </div>
      <div className="dd-grid" role="grid" ref={viewport}>
        <div role="row" className="dd-head" style={{ width }}>
          <div style={{ width: 76 }}>#</div>
          {table.getFlatHeaders().map((h) => (
            <div key={h.id} role="columnheader" style={{ width: h.getSize(), position: 'relative' }}>
              <button
                title="Sort · Shift-click for multiple columns"
                onClick={h.column.getToggleSortingHandler()}
              >
                {h.column.columnDef.header} {{ asc: '↑', desc: '↓' }[h.column.getIsSorted()]}
              </button>
              <input
                placeholder="Filter"
                aria-label={'Filter ' + h.column.columnDef.header}
                value={h.column.getFilterValue() ?? ''}
                onChange={(e) => h.column.setFilterValue(e.target.value)}
              />
              <div
                className="dd-resize"
                onMouseDown={h.getResizeHandler()}
                onTouchStart={h.getResizeHandler()}
              />
            </div>
          ))}
        </div>
        <div style={{ height: rows.getTotalSize(), position: 'relative', width }}>
          {visible.map((v) => {
            const row = model[v.index - page.offset]
            return (
              <div
                role="row"
                key={v.key}
                style={{ position: 'absolute', top: v.start, height: v.size, width }}
              >
                <button
                  title="Copy row"
                  style={{ width: 76 }}
                  disabled={!row}
                  onClick={() => copy(row.original.map(cell).join('\t'))}
                >
                  {v.index + 1}
                </button>
                {row?.getVisibleCells().map((c) => {
                  const text = cell(c.getValue())
                  return (
                    <button
                      role="gridcell"
                      key={c.id}
                      title={text}
                      style={{ width: c.column.getSize() }}
                      onClick={() => copy(text)}
                    >
                      {text}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

export default function DataGrid(props) {
  const { doc, onOpenExternal } = props
  const [sheets, set] = useState([]),
    [sheet, select] = useState(''),
    [raw, toggle] = useState(false),
    [error, fail] = useState('')
  useEffect(() => {
    if (doc.kind !== 'spreadsheet') return
    let active = true
    command('spreadsheet-meta', doc.handle)
      .then(({ sheets }) => {
        if (!active) return
        set(sheets)
        select(sheets[0]?.name)
        if (!sheets.length) fail('No sheets found')
      })
      .catch((e) => fail(String(e)))
    return () => {
      active = false
    }
  }, [doc])
  if (raw)
    return (
      <CodeEditor {...props}>
        <button onClick={() => toggle(false)}>Table</button>
      </CodeEditor>
    )
  return (
    <>
      <header className="edit-tools">
        <strong>{doc.path}</strong>
        {doc.writer && <button onClick={() => toggle(true)}>Raw text</button>}
        <button onClick={onOpenExternal}>Open externally</button>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : doc.kind === 'tabular' || sheet ? (
        <Grid key={sheet} doc={doc} sheet={sheet} fail={fail} />
      ) : (
        <p>Reading workbook…</p>
      )}
      {!!sheets.length && (
        <footer>
          {sheets.map((s) => (
            <button
              key={s.name}
              onClick={() => {
                fail('')
                select(s.name)
              }}
              className={sheet === s.name ? 'selected' : ''}
            >
              {s.name}
            </button>
          ))}
        </footer>
      )}
    </>
  )
}
