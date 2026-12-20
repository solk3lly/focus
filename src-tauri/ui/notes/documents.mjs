// CodeMirror offsets refer to LF text. Keep the original terminator for each untouched break.
export function documentText(input) {
  const bom = input.startsWith('\ufeff') ? '\ufeff' : ''
  let endings = input.match(/\r\n|\r|\n/g) || []
  const preferred = endings[0] || '\n'
  let text = input.slice(bom.length).replace(/\r\n?/g, '\n')
  return {
    get text() {
      return text
    },
    source() {
      let index = 0
      return bom + text.replace(/\n/g, () => endings[index++])
    },
    change(from, to, insert) {
      const at = text.slice(0, from).split('\n').length - 1
      const count = text.slice(from, to).split('\n').length - 1
      const add = insert.split('\n').length - 1
      const breaks = endings.slice(at, at + Math.min(count, add))
      endings = endings
        .slice(0, at)
        .concat(breaks, Array(add - breaks.length).fill(preferred), endings.slice(at + count))
      text = text.slice(0, from) + insert + text.slice(to)
    },
  }
}
export function documentWriter(input, revision, save, recovered = input) {
  const data = documentText(recovered)
  let version = recovered === input ? 0 : 1,
    confirmed = 0,
    inFlight
  return {
    get text() {
      return data.text
    },
    get dirty() {
      return version !== confirmed
    },
    get revision() {
      return revision
    },
    source: data.source,
    change(from, to, insert) {
      data.change(from, to, insert)
      version++
    },
    flush() {
      if (!inFlight)
        inFlight = (async () => {
          while (version !== confirmed) {
            const current = version
            revision = await save(data.source(), revision)
            confirmed = current
          }
        })().finally(() => {
          inFlight = null
        })
      return inFlight
    },
  }
}
