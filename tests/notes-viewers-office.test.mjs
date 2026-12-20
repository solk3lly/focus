import { parseTabular } from '../src-tauri/notes-ui/viewers/tabular.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(new URL('../src-tauri/notes-ui/package.json', import.meta.url))
const { JSDOM } = require('jsdom')
globalThis.window = new JSDOM('').window
globalThis.DOMParser = window.DOMParser
const { convertOdt } = await import('../src-tauri/notes-ui/viewers/odt.mjs')
const { sanitizeOfficeHtml } = await import('../src-tauri/notes-ui/viewers/safe-html.mjs')
test('office previews retain text without executing embedded markup', () => {
  const result = sanitizeOfficeHtml(
    '<p>Hi</p><img src=x onerror=alert(1)><script>evil()</script><iframe src="https://example.org"></iframe><svg onload="evil()"></svg>',
  )
  assert.match(result, /<p>Hi<\/p>/)
  assert.doesNotMatch(result, /onerror|script|iframe|svg|onload|src=/)
})
test('ODT headings, paragraphs and cells convert as inert content', () => {
  const html = convertOdt(
    '<doc xmlns:text="text" xmlns:table="table"><text:h>Title</text:h><text:p>Hi<script>bad()</script></text:p><table:table><table:table-row><table:table-cell><text:p>&lt;img src=x&gt;</text:p></table:table-cell></table:table-row></table:table></doc>',
  )
  assert.match(html, /<h1>Title<\/h1><p>Hi<\/p>/)
  assert.match(html, /<table>.*<td>.*&lt;img/)
  assert.doesNotMatch(html, /script|bad\(|<img/)
})
test('CSV and JSON lines preserve quoted separators, missing cells and types', () => {
  assert.deepEqual(parseTabular('csv', 'A,B\r\n"one,two",3\r\n'), {
    columns: ['A', 'B'],
    rows: [['one,two', '3']],
  })
  assert.deepEqual(parseTabular('tsv', 'a\tb\n1\t2'), { columns: ['a', 'b'], rows: [['1', '2']] })
  assert.deepEqual(parseTabular('jsonl', '{"name":"a"}\n{"n":2}'), {
    columns: ['name', 'n'],
    rows: [
      ['a', ''],
      ['', 2],
    ],
  })
})
test('global and column filters apply before numeric sort across a 100k row CSV', async () => {
  const { queryRows } = await import('../src-tauri/notes-ui/viewers/tabular.mjs')
  const data = parseTabular(
    'csv',
    'Name,Number\n' +
      Array.from({ length: 100000 }, (_, i) => (i % 2 ? 'Odd' : 'Even') + ',' + i).join('\n'),
  )
  const found = queryRows(data.rows, {
    query: 'odd',
    filters: [{ id: '1', value: '999' }],
    sorting: [{ id: '1', desc: true }],
  })
  assert.deepEqual(found[0], ['Odd', '99999'])
  assert.deepEqual(found.at(-1), ['Odd', '999'])
})
test('sparse JSON lines and very wide CSVs are bounded before expanding the grid', () => {
  const sparse = Array.from({ length: 3200 }, (_, i) => JSON.stringify({ ['key' + i]: i })).join('\n')
  assert.throws(() => parseTabular('jsonl', sparse), /columns|cells/)
  assert.throws(() => parseTabular('csv', 'a,'.repeat(2000) + 'z\n1,2'), /columns/)
})
