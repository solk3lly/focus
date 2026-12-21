// Keep in sync with valid() and is_hidden_segment() in notes/files.rs.
export function validNotesPath(path) {
  return typeof path === 'string' && path.split('/').every((part) =>
    part.length > 0 &&
    !part.startsWith('.') &&
    part !== 'node_modules' &&
    !/^(?:desktop\.ini|thumbs\.db)$/i.test(part) &&
    !/[\\\0\r\n]/.test(part)
  )
}
