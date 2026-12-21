import { validNotesPath } from '../../src/shared/notes-path.mjs'
import {
  Heading1,
  Heading2,
  Heading3,
  Bold,
  Italic,
  Strikethrough,
  ListChecks,
  List,
  ListOrdered,
  Quote,
  Code,
  Link2,
  ExternalLink,
  Save,
  FolderOpen,
  FileUp,
  Settings,
  Inbox,
  Search,
  Calendar,
  LayoutTemplate,
  User,
  Plus,
  FolderPlus,
  History,
  Trash2,
  Printer,
  PanelRight,
  Image,
  Timer,
  Columns2,
  Zap,
  Undo,
  Redo,
} from 'lucide-react'
import { splitSearch, fuzzyScore } from './search.mjs'

export const COMMAND_DEFS = [
  ['folder', 'Open Folder', FolderOpen, 'Workspace', 'Ctrl Shift O'],
  ['file', 'Open File', FileUp, 'Workspace', 'Ctrl O'],
  ['quick', 'Quick Open', Search, 'Workspace', 'Ctrl K', 'find'],
  ['new', 'New note', Plus, 'Workspace', 'Ctrl N', 'inbox create'],
  ['mkdir', 'New folder', FolderPlus, 'Workspace'],
  ['daily', 'Daily Note', Calendar, 'Workspace'],
  ['capture', 'Quick Capture to Inbox', Inbox, 'Workspace'],
  ['templates', 'Templates', LayoutTemplate, 'Workspace'],
  ['drafts', 'Recover drafts', History, 'Workspace'],
  ['trash', 'Trash', Trash2, 'Workspace'],
  ['pair', 'Pair account', User, 'Workspace'],
  ['settings', 'Settings', Settings, 'Workspace'],
  ['task', 'Checklist', ListChecks, 'Format', 'Ctrl Shift 9', 'task todo', '- [ ] '],
  ['h1', 'Heading 1', Heading1, 'Format', 'Ctrl Alt 1', 'header title', '# '],
  ['h2', 'Heading 2', Heading2, 'Format', 'Ctrl Alt 2', 'header section', '## '],
  ['h3', 'Heading 3', Heading3, 'Format', 'Ctrl Alt 3', 'header', '### '],
  ['bold', 'Bold', Bold, 'Format', 'Ctrl B', 'strong', '**', '**'],
  ['italic', 'Italic', Italic, 'Format', 'Ctrl I', 'emphasis', '*', '*'],
  ['strike', 'Strikethrough', Strikethrough, 'Format', 'Ctrl Shift X', 'cross', '~~', '~~'],
  ['bullets', 'Bullet list', List, 'Format', '', 'unordered', '- '],
  ['numbers', 'Numbered list', ListOrdered, 'Format', '', 'ordered', '1. '],
  ['quote', 'Quote', Quote, 'Format', '', 'blockquote', '> '],
  ['code', 'Inline code', Code, 'Format', '', 'monospace', '\x60', '\x60'],
  ['wiki', 'Internal note link', Link2, 'Insert', 'Ctrl Shift K', 'wiki reference'],
  ['link', 'Web link', ExternalLink, 'Insert', 'Alt L', 'url https'],
  ['minimal', 'Toggle Quick Capture', Zap, 'View', 'Ctrl Shift Q', 'minimal toolbar'],
  ['details', 'Outline and backlinks', PanelRight, 'View', '', 'inspector'],
  ['split', 'Split view', Columns2, 'View'],
  ['undo', 'Undo', Undo, 'Actions', 'Ctrl Z'],
  ['redo', 'Redo', Redo, 'Actions', 'Ctrl Shift Z'],
  ['save', 'Save', Save, 'Actions', 'Ctrl S'],
  ['pdf', 'Export PDF', Printer, 'Actions', 'Ctrl P', 'print'],
  ['history', 'Version history', History, 'Actions'],
  ['image', 'Recover pasted image', Image, 'Actions'],
  ['study', 'Link active Focus session', Timer, 'Actions'],
].map(([id, label, icon, group, shortcut, keywords, left, right = '']) => ({
  id,
  label,
  icon,
  group,
  shortcut,
  keywords,
  left,
  right,
}))

export function filterCommands(defs, query) {
  const terms = query.toLowerCase().trim().split(/\s+/)
  return defs.filter((c) => {
    const text = [c.label, c.group, c.keywords, c.shortcut].join(' ').toLowerCase()
    return terms.every((t) => text.includes(t))
  })
}

export function inlineTrigger(before) {
  const match = before.match(/(\[\[[^\[\]\n]{0,100}|(?<!\S)\/[\w-]{0,40})$/u)
  if (!match) return null
  const [token] = match
  const wiki = token.startsWith('[[')
  return { type: wiki ? 'wiki' : 'slash', query: token.slice(wiki ? 2 : 1), length: token.length }
}

export function rankQuickOpen(
  files,
  docs,
  { query = '', recentPaths = [], openPaths = [], pins = [] } = {},
) {
  const terms = Object.values(splitSearch(query)).flat()
  const priority = new Map([...new Set([...openPaths, ...recentPaths, ...pins])].map((p, i) => [p, i]))
  const results = []
  for (const file of files) {
    const { path } = file
    if (file.dir || !validNotesPath(path)) continue
    let score = 0
    if (terms.length) {
      const doc = docs.get(path)
      const fields = [
        path.split('/').pop(),
        doc?.outline?.find((h) => h.level === 1)?.title || doc?.title,
        doc?.tags?.join(' '),
        path,
      ]
      for (const term of terms) {
        let best = 0
        for (const [i, field] of fields.entries()) {
          const value = field && fuzzyScore(field, term)
          if (value) {
            best = (3 - i) * 1100 + Math.min(1099, value)
            break
          }
        }
        if (!best) {
          score = 0
          break
        }
        score += best
      }
      if (!score) continue
    }
    results.push({ file, score, order: priority.get(path) ?? Infinity })
  }
  return results
    .sort(
      (a, b) =>
        b.score - a.score || a.order - b.order || (b.file.modified || 0) - (a.file.modified || 0),
    )
    .slice(0, terms.length ? 80 : 15)
    .map((r) => r.file)
}
