import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'

const cache = new Map()
export async function resolveCodeLanguage(filename) {
  const name = filename.split('/').pop()
  const alias = /^makefile$|\.(makefile|zsh)$/i.test(name)
    ? 'Shell'
    : /^dockerfile(?:\.|$)|\.dockerfile$/i.test(name)
      ? 'Dockerfile'
      : /\.(cjs|mjs)$/i.test(name)
        ? 'JavaScript'
        : null
  const lang = alias
    ? LanguageDescription.matchLanguageName(languages, alias)
    : LanguageDescription.matchFilename(languages, name)
  if (!lang) return { name: 'Plain text', support: null }
  if (!cache.has(lang))
    cache.set(
      lang,
      lang.load().catch((e) => {
        cache.delete(lang)
        throw e
      }),
    )
  return { name: lang.name, support: await cache.get(lang) }
}
