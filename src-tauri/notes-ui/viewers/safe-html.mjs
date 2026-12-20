import DOMPurify from 'dompurify'

// Frames can display embedded resources only. In books the host follows relative chapter links.
export const previewCsp =
  "default-src 'none'; style-src 'unsafe-inline'; img-src blob: data:; font-src blob: data:; form-action 'none'; base-uri 'none'"
export function sanitizeOfficeHtml(html, book = false) {
  const root = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    RETURN_DOM: true,
    FORBID_TAGS: [
      'script',
      'object',
      'embed',
      'iframe',
      'form',
      'input',
      'button',
      'link',
      'meta',
      'base',
      'video',
      'audio',
      'source',
      'template',
    ],
    FORBID_ATTR: [
      'srcset',
      'ping',
      'target',
      'download',
      'autofocus',
      'action',
      'formaction',
      'background',
    ],
    ADD_DATA_URI_TAGS: ['img'],
    ADD_URI_SAFE_ATTR: ['src'],
  })
  for (const node of root.querySelectorAll('[src]')) {
    if (node.localName !== 'img' || !/^(blob:|data:image\/)/i.test(node.getAttribute('src')))
      node.removeAttribute('src')
  }
  for (const node of root.querySelectorAll('[href]')) {
    if (!book || /^(?:[a-z][\w+.-]*:|[\\/])/i.test(node.getAttribute('href').trim()))
      node.removeAttribute('href')
  }
  return root.innerHTML
}
export function safeDocument(body, style = '') {
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
    previewCsp +
    '"><style>' +
    style +
    '</style></head><body>' +
    body +
    '</body></html>'
  )
}
