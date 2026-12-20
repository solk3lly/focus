import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCodeLanguage } from '../src-tauri/notes-ui/viewers/languages.mjs'
test('official and legacy languages load real parsers and cache support', async () => {
  for (const filename of [
    'app.py',
    'index.tsx',
    'main.rs',
    'query.sql',
    'config.yaml',
    'data.json',
    'style.scss',
    'page.html',
    'script.sh',
    'main.go',
    'Dockerfile',
    'main.cpp',
    'Makefile',
    'data.toml',
    'main.cjs',
    'main.mjs',
  ]) {
    const { support } = await resolveCodeLanguage('src/' + filename)
    assert.ok(support?.language.parser, filename)
    assert.equal((await resolveCodeLanguage(filename)).support, support)
  }
  assert.equal((await resolveCodeLanguage('notes.txt')).name, 'Plain text')
})
