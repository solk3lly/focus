import { sanitizeOfficeHtml } from './safe-html.mjs'

export function convertOdt(source) {
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error('Invalid ODT document')
  const tags = {
    p: 'p',
    span: 'span',
    list: 'ul',
    'list-item': 'li',
    table: 'table',
    'table-row': 'tr',
    'table-cell': 'td',
    'line-break': 'br',
  }
  function render(node, depth = 0) {
    if (depth > 512) throw Error('ODT nesting exceeds 512 levels')
    if (node.nodeType === 3)
      return node.nodeValue.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    if (
      node.nodeType !== 1 ||
      ['script', 'style', 'object', 'scripts', 'automatic-styles'].includes(node.localName)
    )
      return ''
    const tag =
      node.localName === 'h'
        ? 'h' + Math.min(6, Math.max(1, Number(node.getAttribute('text:outline-level')) || 1))
        : tags[node.localName]
    const content = Array.from(node.childNodes, (child) => render(child, depth + 1)).join('')
    if (node.localName === 's') return ' '
    if (node.localName === 'tab') return '\t'
    if (tag === 'br') return '<br>'
    return typeof tag === 'string' ? '<' + tag + '>' + content + '</' + tag + '>' : content
  }
  return sanitizeOfficeHtml(render(doc.documentElement))
}
