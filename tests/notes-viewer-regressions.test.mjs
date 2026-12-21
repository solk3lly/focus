import test from 'node:test'
import a from 'node:assert/strict'
import { createRequire } from 'node:module'
import {
  parseTabular,
  normalizeObjects,
  queryRows,
  cell,
} from '../src-tauri/notes-ui/viewers/tabular.mjs'
import {
  computePdfScale,
  pdfDocumentOptions,
  rememberPosition,
} from '../src-tauri/notes-ui/viewers/books.mjs'
import {
  workspaceFileUrl,
  imageDecoderStrategy,
  srtToVtt,
  subtitleFiles,
  sizeLabel,
} from '../src-tauri/notes-ui/viewers/media.mjs'
import { resolveCodeLanguage } from '../src-tauri/notes-ui/viewers/languages.mjs'
import { languages } from '../src-tauri/notes-ui/node_modules/@codemirror/language-data/dist/index.js'
const require = createRequire(new URL('../src-tauri/notes-ui/package.json', import.meta.url))
const { JSDOM } = require('jsdom')
const dom = new JSDOM('')
globalThis.window = dom.window
globalThis.DOMParser = window.DOMParser
const { sanitizeOfficeHtml, safeDocument } = await import('../src-tauri/notes-ui/viewers/safe-html.mjs')
const { convertOdt } = await import('../src-tauri/notes-ui/viewers/odt.mjs')
test('office and book resource policy', () => {
  for (const book of [false, true]) {
    for (const tag of 'script object embed iframe form input button link meta base video audio source template'.split(
      ' ',
    )) {
      const html = sanitizeOfficeHtml('<p>ok</p><' + tag + '>no</' + tag + '>', book)
      a.equal(JSDOM.fragment(html).querySelector(tag), null, tag)
    }
    for (const attr of 'srcset ping target download autofocus action formaction background'.split(' ')) {
      a.equal(
        JSDOM.fragment(sanitizeOfficeHtml('<a ' + attr + '="value">ok</a>', book))
          .querySelector('a')
          .hasAttribute(attr),
        false,
      )
    }
    for (const value of [
      'data:image/png;base64,AA==',
      'data:text/html;base64,AA==',
      'http://example.com/',
      'blob:local',
    ]) {
      const img = JSDOM.fragment(sanitizeOfficeHtml('<img src="' + value + '">', book)).querySelector(
        'img',
      )
      a.equal(img.hasAttribute('src'), /^(blob:|data:image)/.test(value), value)
    }
    for (const value of [
      'next.xhtml#x',
      'javascript:void(0)',
      '  HTTPS://example.org',
      '//example.com',
      '\\\\server',
    ]) {
      const link = JSDOM.fragment(
        sanitizeOfficeHtml('<a href="' + value + '">link</a>', book),
      ).querySelector('a')
      a.equal(link.hasAttribute('href'), book && value.startsWith('next'), value)
    }
  }
  a.match(safeDocument('ok'), /default-src 'none'/)
})
test('ODT parses XML, escapes literal markup, omits metadata, clamps headings', () => {
  a.throws(() => convertOdt('<doc>'), /Invalid ODT/)
  const h = convertOdt(
    '<doc xmlns:text="urn:t">' +
      [0, 1, 6, 99, 'abc'].map((n) => '<text:h text:outline-level="' + n + '">x</text:h>').join('') +
      ['script', 'scripts', 'style', 'automatic-styles', 'object']
        .map((k) => '<' + k + '>skip</' + k + '>')
        .join('') +
      '<p>&lt;i&gt;&amp;copy;<text:s/>X<text:tab/>Y<text:line-break/>Z</p></doc>',
  )
  a.deepEqual(
    [...h.matchAll(/<h(\d)>/g)].map((m) => m[1]),
    ['1', '1', '6', '6', '1'],
  )
  a.doesNotMatch(h, /skip/)
  a.match(h, /&lt;i&gt;&amp;copy; X\tY<br>Z/)
  const nested =
    '<list><list-item><table><table-row><table-cell>'.repeat(40) +
    '<p>deep</p>' +
    '</table-cell></table-row></table></list-item></list>'.repeat(40)
  a.match(convertOdt(nested), /deep/)
})
test('CSV, TSV, JSONL boundaries and quoting', () => {
  a.deepEqual(parseTabular('csv', ''), { columns: [], rows: [] })
  a.deepEqual(parseTabular('csv', '\ufeffa,b\r\n"a,\r\nb","c""d"\r\n1,2,3').columns, [
    'a',
    'b',
    'Column 3',
  ])
  a.deepEqual(parseTabular('csv', 'a,b\n"a,\nb","c""d"').rows, [['a,\nb', 'c"d']])
  a.throws(() => parseTabular('csv', 'a,b\n"z,2'))
  for (const ext of ['jsonl', 'ndjson']) {
    a.throws(() => parseTabular(ext, '{}\n{bad}'))
    a.deepEqual(parseTabular(ext, ' \r\n{"b":false}\n{"n":0,"b":null}\n').rows, [
      [false, ''],
      ['', 0],
    ])
  }
  a.deepEqual(normalizeObjects([{ a: undefined, b: 0, c: false }]).rows, [['', 0, false]])
  a.equal(cell({ n: 1n }), '{"n":"1"}')
  a.equal(parseTabular('tsv', 'x\t'.repeat(511) + 'x\n1').columns.length, 512)
  a.throws(() => parseTabular('tsv', 'x\t'.repeat(512) + 'x\n1'), /512/)
  // A sparse iterator checks the bound before allocating rows.
  const obj = Object.fromEntries(Array.from({ length: 512 }, (_, i) => [i, i]))
  a.throws(
    () =>
      normalizeObjects({
        length: 19532,
        *[Symbol.iterator]() {
          yield obj
        },
        map() {
          throw Error('expanded')
        },
      }),
    /ten million/,
  )
})
test('sort ties, numeric ordering and mixed-case filters', () => {
  const rows = [
    ['Hello', '10', { key: 'API' }],
    ['hello', '2', { key: 'api' }],
    ['unknown', '3', null],
  ]
  for (const desc of [false, true]) {
    const out = queryRows(rows, {
      query: 'KEY',
      filters: [{ id: '0', value: 'HeLLo' }],
      sorting: [{ id: '0' }, { id: '1', desc }],
    })
    a.deepEqual(
      out.map((r) => r[1]),
      desc ? ['10', '2'] : ['2', '10'],
    )
  }
})
test('offline PDF defaults, fit and manual zoom', () => {
  const opts = pdfDocumentOptions('ddfile://localhost/a/a.pdf')
  a.doesNotMatch(JSON.stringify(opts), /https?:/)
  for (const k of ['isEvalSupported', 'enableXfa']) a.equal(opts[k], false)
  for (const k of ['disableAutoFetch', 'disableStream']) a.equal(opts[k], true)
  a.deepEqual(
    ['fit-width', 'fit-page', -1, 10, 999].map((m) => computePdfScale(100, 200, 300, 200, m)),
    [3, 1, 0.5, 0.5, 4],
  )
})
test('book LRU protects revisited oldest item', () => {
  let p = {}
  for (let i = 0; i < 48; i++) p = rememberPosition(p, i + '.epub', 'start')
  p = rememberPosition(p, '0.epub', 'next')
  a.equal(Object.keys(p).at(-1), '0.epub')
  p = rememberPosition(p, '48.epub', 'added')
  a.equal(Object.keys(p).length, 48)
  a.equal(p['0.epub'], 'next')
  a.equal(p['1.epub'], undefined)
})
test('URL segmentation, decoder aliases, subtitles and file sizes', () => {
  for (const p of ['a/.env', 'a\\b', 'a/../b', 'a//b']) a.throws(() => workspaceFileUrl('a', p))
  a.throws(() => workspaceFileUrl('', 'x'))
  a.equal(workspaceFileUrl('ab', 'a/% +#?語'), 'ddfile://localhost/ab/a/%25%20%2B%23%3F%E8%AA%9E')
  a.deepEqual(['photo.SVG', 'a.b.TIFF', 'HEIC', 'README'].map(imageDecoderStrategy), [
    'img-safe',
    'utif',
    'heic-to',
    'img-native',
  ])
  a.equal(
    srtToVtt('\ufeff1\r\n00:00:01,000 --> 00:00:02.000\r\nline\r\n2\r\ntext'),
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nline\n2\ntext',
  )
  a.deepEqual(
    subtitleFiles('movie.mp4', ['movie.srt', 'Movie.EN.srt', 'movie2.srt', 'sub/movie.srt', 'movie']),
    ['movie.srt', 'Movie.EN.srt'],
  )
  a.deepEqual([0, 1023, 1024, 1048575, 1048576, NaN, Infinity, -1].map(sizeLabel), [
    '0 B',
    '1023 B',
    '1 KiB',
    '1024 KiB',
    '1.0 MiB',
    '',
    '',
    '-1 B',
  ])
})
test('language load failure can be retried and successful loads are reused', async () => {
  const lang = languages.find((l) => l.name === 'JavaScript'),
    old = lang.load
  let count = 0
  lang.load = async function () {
    if (++count === 1) throw Error('offline')
    return old.call(this)
  }
  try {
    await a.rejects(resolveCodeLanguage('a.cjs'), /offline/)
    const x = await resolveCodeLanguage('lib.mjs'),
      y = await resolveCodeLanguage('dir/LIB.CJS')
    a.equal(x.name, 'JavaScript')
    a.equal(x.support, y.support)
    a.equal(count, 2)
  } finally {
    lang.load = old
  }
  for (const file of [
    'Makefile',
    'foo.makefile',
    'script.zsh',
    'Dockerfile',
    'Dockerfile.prod',
    'app.dockerfile',
    'x.unknown_zz',
  ]) {
    const r = await resolveCodeLanguage('dir/' + file)
    a.equal(
      r.name,
      file.includes('unknown') ? 'Plain text' : /docker/i.test(file) ? 'Dockerfile' : 'Shell',
    )
  }
})
