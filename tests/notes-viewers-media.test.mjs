import test from 'node:test'
import assert from 'node:assert/strict'
import {
  workspaceFileUrl,
  srtToVtt,
  imageDecoderStrategy,
  subtitleFiles,
} from '../src-tauri/notes-ui/viewers/media.mjs'

test('workspace URL escapes each path segment exactly once', () => {
  assert.equal(
    workspaceFileUrl('w1', 'Attachments/My Photo (1).png'),
    'ddfile://localhost/w1/Attachments/My%20Photo%20(1).png',
  )
  assert.equal(workspaceFileUrl('ab', 'a/%#.png'), 'ddfile://localhost/ab/a/%25%23.png')
  assert.throws(() => workspaceFileUrl('ab', '../a.png'))
})
test('subtitle discovery stays with the same movie and converts only cue times', () => {
  assert.deepEqual(subtitleFiles('a/M.mp4', ['a/M.srt', 'a/M.en.vtt', 'a/More.srt', 'M.vtt']), [
    'a/M.srt',
    'a/M.en.vtt',
  ])
  assert.equal(
    srtToVtt('1\r\n00:00:01,500 --> 00:00:04,000\r\nHi, Sam'),
    'WEBVTT\n\n00:00:01.500 --> 00:00:04.000\nHi, Sam',
  )
})
test('SVG stays in an image context, special formats opt into decoders', () => {
  for (const [exts, want] of [
    ['svg', 'img-safe'],
    ['tif tiff', 'utif'],
    ['heic heif', 'heic-to'],
    ['png jpg jpeg webp gif avif bmp ico', 'img-native'],
  ]) {
    for (const ext of exts.split(' ')) assert.equal(imageDecoderStrategy('.' + ext), want)
  }
})
test('copied image Markdown round trips relative to the chosen note', async () => {
  const { imageMarkdown } = await import('../src-tauri/notes-ui/viewers/media.mjs')
  const { parseMarkdown } = await import('../src-tauri/notes-ui/markdown.mjs')
  const { localPath } = await import('../src-tauri/ui/notes/links.mjs')
  const path = 'Attachments/a #1 (copy)%.png'
  for (const note of ['Inbox/Note.md', 'Root.md', 'Attachments/nested/Note.md']) {
    const url = parseMarkdown(imageMarkdown(note, path)).images[0]
    assert.equal(localPath(note, decodeURIComponent(url)), path)
  }
})
