// Deterministic, zero-AI structural & linguistic auto-title engine for Dot & Dash.
// Ported from original Dot & Dash (src/auto-title.mjs) with pure Markdown/text handling.

// Keep joiners inside emoji sequences when sanitizing filenames.
const INVISIBLE_STEM_RE =
  /[\u00AD\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFE0E\uFE0F\uFEFF]/g
const STRAY_JOINER_RE =
  /(?<!\p{Extended_Pictographic}\p{Emoji_Modifier}?)\u200D|\u200D(?!\p{Extended_Pictographic})/gu
const DIVIDER_RE = /^\s*(?:[-*_=\u2014\u2013~]{3,}|\u2500{2,})\s*$/
const CODE_FENCE_RE = /^\s*(?:`{3,}|~{3,})[a-zA-Z0-9_+#.-]*\s*$/
const EMPTY_TASK_RE = /^\s*(?:[-*+]\s*)?\[[\sxX]?\]\s*$/
const BARE_URL_RE = /^https?:\/\/\S+$/i

const ABBREVIATIONS = new Set([
  'dr', 'mr', 'mrs', 'ms', 'prof', 'st', 'sr', 'jr', 'vs', 'etc', 'eg', 'ie', 'fig', 'vol', 'no',
  'ch', 'pp', 'ed', 'al', 'jl', 'jln', 'rt', 'rw', 'kec', 'kab', 'kel', 'prov', 'yth', 'dkk',
  'dll', 'dsb', 'dst', 'spt', 'tgl', 'hlm', 'hal', 'pt', 'cv', 'tbk', 'ud', 'drg', 'drs', 'ir',
  'sh', 'se', 'mm', 'mt', 'spd', 'mpd', 'skm', 'spsi', 'sthi', 'skom', 'mkom', 'sd', 'an', 'ttd',
])

const graphemeSegmenter =
  typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null

const utf8 = new TextEncoder()

function titleWindow(text, maxLen, byteLimit = Infinity) {
  let count = 0,
    points = 0,
    bytes = 0,
    end = 0
  const segments = graphemeSegmenter ? graphemeSegmenter.segment(text) : text
  for (const item of segments) {
    if (count >= maxLen) break
    const cluster = graphemeSegmenter ? item.segment : item
    if (cluster.length > 1024) break
    points += [...cluster].length
    if (points > 512) break
    if (byteLimit !== Infinity) {
      bytes += utf8.encode(cluster).length
      if (bytes > byteLimit) break
    }
    end += cluster.length
    count++
  }
  return text.slice(0, end)
}

function formatUrlTitle(raw) {
  try {
    const url = new URL(raw)
    const host = url.hostname.replace(/^www\./i, '')
    const segments = url.pathname.split('/').filter(Boolean)
    if (!segments.length) return host
    if (host === 'github.com' && segments.length >= 2) {
      return `${host}/${decodeURIComponent(segments[0])}/${decodeURIComponent(segments[1])}`
    }
    let slug = segments[segments.length - 1]
    if (/^\d+$/.test(slug) && segments.length >= 2) slug = segments[segments.length - 2]
    let decoded = slug
    try {
      decoded = decodeURIComponent(slug)
    } catch {}
    decoded = decoded
      .replace(/\.(html?|php|aspx?|md|txt)$/i, '')
      .replace(/[-_+]+/g, ' ')
      .trim()
    if (!decoded) return host
    return `${host} — ${decoded}`
  } catch {
    return raw
  }
}

// Scan each incomplete label or URL once, even on long unfinished Markdown lines.
function unwrapLinks(text, image) {
  const opener = image ? '![' : '['
  const parts = []
  let copied = 0
  let cursor = 0
  while (cursor < text.length) {
    const start = text.indexOf(opener, cursor)
    if (start < 0) break
    const label = start + opener.length
    const end = text.indexOf(']', label)
    if (end < 0) break
    cursor = end + 1
    if (text[cursor] !== '(' || (!image && label === end)) continue
    const close = text.indexOf(')', cursor + 1)
    if (close < 0) break
    if (close === cursor + 1) continue
    const name = text.slice(label, end)
    parts.push(text.slice(copied, start), image ? name.trim() : name)
    copied = cursor = close + 1
  }
  return parts.length ? parts.join('') + text.slice(copied) : text
}

function cleanLine(line) {
  let s = String(line || '')
    .replace(/[\u200B\u2060\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim()
  if (
    !s.replace(INVISIBLE_STEM_RE, '').replaceAll('\u200D', '').trim() ||
    DIVIDER_RE.test(s) ||
    CODE_FENCE_RE.test(s) ||
    EMPTY_TASK_RE.test(s)
  )
    return ''

  let prev
  do {
    prev = s
    s = s
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>+\s*/, '')
      .replace(/^[-*+]\s+\[[\sxX]?\]\s+/, '')
      .replace(/^\[[\sxX]?\]\s+/, '')
      .replace(/^[-*+\u2022]\s+/, '')
      .replace(/^\d{1,3}[.)]\s+/, '')
      .trim()
  } while (s !== prev)

  s = s.replace(/(?<=\s)#{1,6}$/, '').trimEnd()
  if (!s) return ''
  if (BARE_URL_RE.test(s)) return formatUrlTitle(s)

  s = unwrapLinks(unwrapLinks(s, true), false)
  s = s
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*\s][^*]*?)\*(?=\s|[.,!?;:]|$)/g, '$1$2')
    .replace(/(^|\s)_([^_\s][^_]*?)_(?=\s|[.,!?;:]|$)/g, '$1$2')
  s = s.replace(/\s+/g, ' ').trim()

  if (s.length > 3 && s.endsWith(':') && !/\d:\d/.test(s.slice(-4))) {
    s = s.slice(0, -1).trim()
  }
  return s
}

function isAbbreviationBefore(text, dotIndex) {
  const before = text.slice(0, dotIndex)
  if (/\d$/.test(before) && /^\d/.test(text.slice(dotIndex + 1))) return true
  if (/(?:^|\s)[A-Z]$/.test(before)) return true
  const wordMatch = before.match(/([A-Za-z]+(?:\.[A-Za-z]+)*)$/)
  if (!wordMatch) return false
  return ABBREVIATIONS.has(wordMatch[1].replaceAll('.', '').toLowerCase())
}

function graphemeCount(text) {
  if (!text) return 0
  if (!graphemeSegmenter) return [...text].length
  let count = 0
  for (const _ of graphemeSegmenter.segment(text)) count++
  return count
}

function shapeBoundary(text, maxLen) {
  const windowStr = titleWindow(text, maxLen)
  if (windowStr === text) return text

  const sentenceRe = /([.!?。！？])(?=\s|$)/g
  let m
  while ((m = sentenceRe.exec(windowStr)) !== null) {
    const idx = m.index
    if (graphemeCount(windowStr.slice(0, idx)) < 18) continue
    if (m[1] === '.' && isAbbreviationBefore(windowStr, idx)) continue
    const candidate = windowStr.slice(0, idx + (m[1] === '.' ? 0 : 1)).trim()
    if (graphemeCount(candidate) >= 12) return candidate
  }

  const clauseRe = /\s(?:\u2014|\u2013|-|\|)\s|[;:]\s/g
  let bestClause = -1
  while ((m = clauseRe.exec(windowStr)) !== null) {
    if (graphemeCount(windowStr.slice(0, m.index)) >= 24) bestClause = m.index
  }
  if (bestClause >= 0) {
    const candidate = windowStr.slice(0, bestClause).trim()
    if (graphemeCount(candidate) >= 16) return candidate
  }

  let cut = windowStr
  const lastSpace = cut.lastIndexOf(' ')
  if (lastSpace >= 0 && graphemeCount(cut.slice(0, lastSpace)) >= Math.floor(maxLen * 0.45)) {
    cut = cut.slice(0, lastSpace)
  }
  return cut.replace(/[,;:\-—–\s]+$/, '').trim()
}

export function extractAutoTitle(markdownSource, { maxLen = 80 } = {}) {
  if (typeof markdownSource !== 'string' || !markdownSource) return ''
  let source = markdownSource.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (source.startsWith('---\n')) {
    const end = /\n---(?:\n|$)/.exec(source)
    if (end) source = source.slice(end.index + end[0].length)
  }
  for (const raw of source.split('\n')) {
    const cleaned = cleanLine(raw)
    if (!cleaned) continue
    const title = shapeBoundary(cleaned, maxLen)
    if (title) return title
  }
  return ''
}

export function sanitizeFileStem(title, maxLen = 120) {
  let s = String(title || '')
    .replace(INVISIBLE_STEM_RE, '')
    .replace(STRAY_JOINER_RE, '')
    .replace(/[/\\:*?"<>|\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  s = s.replace(/\.(?:md|markdown)$/i, '').trim()
  s = s.replace(/^[. ]+/, '').replace(/[. ]+$/, '').trim()
  if (!s) return ''
  // Match the backend's 255-byte component limit, including " 999.md".
  return titleWindow(s, maxLen, 248).replace(/[. ]+$/, '').trim()
}
