// Hierarchical path comparator keeping files nested beneath their parent folder
// and pinning Inbox first at workspace root.

export function sortTreeEntries(entries) {
  const list = [...entries]
  const dirSet = new Set(list.filter((e) => e?.dir).map((e) => e.path))
  return list.sort((a, b) => {
    const aParts = String(a.path || '').split('/')
    const bParts = String(b.path || '').split('/')
    const len = Math.min(aParts.length, bParts.length)
    for (let i = 0; i < len; i++) {
      if (aParts[i] === bParts[i]) continue
      if (i === 0) {
        if (aParts[0] === 'Inbox') return -1
        if (bParts[0] === 'Inbox') return 1
      }
      const aPrefix = aParts.slice(0, i + 1).join('/')
      const bPrefix = bParts.slice(0, i + 1).join('/')
      const aIsDir = i < aParts.length - 1 || Boolean(a.dir) || dirSet.has(aPrefix)
      const bIsDir = i < bParts.length - 1 || Boolean(b.dir) || dirSet.has(bPrefix)
      if (aIsDir !== bIsDir) return aIsDir ? -1 : 1
      // Distinct NFC and NFD filenames can collate equally.
      return aParts[i].localeCompare(bParts[i]) || (aParts[i] < bParts[i] ? -1 : 1)
    }
    if (aParts.length !== bParts.length) return aParts.length - bParts.length
    return Number(Boolean(b.dir)) - Number(Boolean(a.dir))
  })
}
