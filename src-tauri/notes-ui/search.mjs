// Unicode/NFC + code-symbol search tokenizer (ported from original Dot & Dash src/search.mjs)
// plus weighted fuzzy scoring for Quick Open & Home Jump bar.

const tokenRe = /[\p{L}\p{M}\p{N}_+#]+/gu
const codePattern =
  /^(?:c|(?:(?=[\p{L}\p{M}\p{N}_+#]*[+#])(?=[\p{L}\p{M}\p{N}_+#]*[\p{L}\p{N}_])[\p{L}\p{M}\p{N}_+#]+))$/iu
const openWrapRe = /^[\p{Ps}\p{Pi}"'`<]+/gu
const closeWrapRe = /[\p{Pe}\p{Pf}"'`>.,:;!?]+$/gu
const hasWordCharRe = /[\p{L}\p{N}]/u
const delimiterOnlyRe = /^[\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Pd}/\\,:;!?."'·•|&]+$/u

export function splitSearch(query) {
  const norm = String(query || '').normalize('NFC').trim()
  if (!norm) return { literals: [], words: [], symbols: [] }
  const literals = [],
    words = [],
    symbols = [],
    delimiters = []
  for (const raw of norm.split(/\s+/)) {
    if (!raw) continue
    const bare = raw.replace(openWrapRe, '').replace(closeWrapRe, '')
    const cleanBare = bare.replace(/^#+/, '')
    if (raw.startsWith('#') && cleanBare && hasWordCharRe.test(cleanBare)) {
      words.push(cleanBare.toLowerCase())
      continue
    }
    if (bare && codePattern.test(bare)) {
      literals.push(bare.toLowerCase())
      continue
    }
    const subtokens = bare ? [...bare.matchAll(tokenRe)].map((m) => m[0]) : []
    if (subtokens.some((t) => codePattern.test(t))) {
      if (bare.includes('@') || bare.includes('://')) {
        for (const t of subtokens) if (codePattern.test(t)) literals.push(t.toLowerCase())
        words.push(bare.toLowerCase())
        continue
      }
      for (const t of subtokens) {
        if (codePattern.test(t)) literals.push(t.toLowerCase())
        else if (hasWordCharRe.test(t)) words.push(t.toLowerCase())
        else if (t) symbols.push(t.toLowerCase())
      }
      continue
    }
    if (hasWordCharRe.test(raw)) words.push((bare || raw).toLowerCase())
    else if (delimiterOnlyRe.test(raw)) delimiters.push(raw.toLowerCase())
    else symbols.push(raw.toLowerCase())
  }
  if (!literals.length && !words.length && !symbols.length && delimiters.length) {
    symbols.push(...delimiters)
  }
  return { literals, words, symbols }
}

function codeTerms(text, end = text.length) {
  if (!/[c+#]/i.test(text)) return new Set()
  const terms = new Set()
  for (const match of text.matchAll(tokenRe)) {
    const token = match[0]
    if (match.index + token.length > end) break
    if (token.length <= 1024 && codePattern.test(token)) terms.add(token.toLowerCase())
  }
  return terms
}

export function matchesNote(entry, doc, query, { phrase = false } = {}) {
  const q = String(query || '').normalize('NFC').trim()
  if (!q) return true
  const { literals, words, symbols } = splitSearch(q)
  const terms =
    phrase && !literals.length && !symbols.length ? [q.toLowerCase()] : [...words, ...symbols]
  const path = typeof entry === 'string' ? entry : entry?.path || ''
  const headings = (doc?.outline || []).map((h) => (typeof h === 'string' ? h : h?.title || ''))
  const haystack = [
    path,
    doc?.title || '',
    ...(doc?.tags || []),
    ...headings,
    doc?.text || doc?.body || '',
  ]
    .filter(Boolean)
    .join(' ')
    .normalize('NFC')
    .toLowerCase()
  if (!terms.every((term) => haystack.includes(term))) return false
  if (!literals.length) return true
  const codes = codeTerms(haystack)
  return literals.every((term) => codes.has(term))
}

function subsequenceScore(text, needle) {
  if (!needle) return 0
  let ti = 0,
    score = 0,
    streak = 0
  for (let ni = 0; ni < needle.length; ni++) {
    const ch = needle[ni]
    const found = text.indexOf(ch, ti)
    if (found < 0) return 0
    const atBoundary = found === 0 || /[\s/_.-]/.test(text[found - 1])
    score += 10 + (found === ti ? 12 + streak * 4 : 0) + (atBoundary ? 18 : 0)
    streak = found === ti ? streak + 1 : 0
    ti = found + 1
  }
  return score
}

export function fuzzyScore(target, query) {
  const q = String(query || '').normalize('NFC').trim().toLowerCase()
  if (!q) return 0
  const full = String(target || '').normalize('NFC').toLowerCase()
  const slash = full.lastIndexOf('/')
  const name = slash >= 0 ? full.slice(slash + 1) : full
  const stem = name.replace(/\.(?:md|markdown)$/i, '')
  const terms = q.split(/\s+/).filter(Boolean)
  let total = 0
  for (const term of terms) {
    let best = 0
    if (stem === term) best = 1000
    else if (stem.startsWith(term)) best = 700 + Math.max(0, 40 - (stem.length - term.length))
    else if (stem.includes(term)) best = 420
    else {
      const stemSub = subsequenceScore(stem, term)
      if (stemSub > 0) best = 180 + stemSub
    }
    if (best === 0) {
      if (name.includes(term)) best = 240
      else if (full.includes(term)) best = 110
      else {
        const pathSub = subsequenceScore(full, term)
        if (pathSub > 0) best = 25 + Math.min(80, pathSub)
      }
    }
    if (best === 0) return 0
    total += best
  }
  return Math.max(1, Math.round(total - Math.min(40, full.length / 4)))
}
