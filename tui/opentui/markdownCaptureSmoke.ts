import assert from 'node:assert/strict'
import type { SimpleHighlight } from '@opentui/core'
import { highlightCode } from '../../lib/codeHighlight'
import { highlightDisplayCodeAsync, highlightMarkdownChunksAsync } from './markdownBlocksWorkerClient'
import { markdownCodeChunks, type MarkdownCodeChunk } from './markdownStructure'

// Compare the real worker transfer and lazy chunk boundaries to the original
// whole-file tokenizer and general-purpose partitioner, including UTF-16 offsets.
const samples = [
  '',
  '   \n',
  'const café = "😀"\r\n// next\r\n',
  'const a = `first\n' + 'middle\n'.repeat(70) + 'last`\nreturn 2',
  '/* header\n' + ' * repeated\r\n'.repeat(63) + ' */\n',
  'export const value = (n: number) => n + 1\n'.repeat(1024),
]
for (const source of samples) {
  const reference = await highlightCode(source, 'ts')
  assert.ok(reference)
  const expected: SimpleHighlight[] = []
  for (const line of reference.lines)
    for (const token of line) {
      if (token.scope && token.scope !== 'foreground') expected.push([token.offset, token.offset + token.content.length, token.scope])
    }
  assert.deepEqual(await highlightDisplayCodeAsync(source, 'ts'), expected)
  const result = await highlightMarkdownChunksAsync(source, 'ts')
  assert.ok(result && !Array.isArray(result))
  const chunks = markdownCodeChunks(source, 32, expected)
  assert.equal(result.chunks.length, chunks.length)
  for (let i = chunks.length - 1; i >= 0; i--) {
    const chunk: MarkdownCodeChunk = result.chunks[i]!
    assert.ok(Object.getOwnPropertyDescriptor(chunk, 'highlights')?.get)
    assert.deepEqual(chunk, chunks[i])
    assert.deepEqual(chunk.highlights, chunks[i]!.highlights)
  }
}
assert.equal(await highlightMarkdownChunksAsync('raw', 'unsupported-lexer'), null)
assert.equal(await highlightDisplayCodeAsync('raw', 'unsupported-lexer'), null)
console.log('Packed display captures and lazy Markdown slices match whole-source highlighting')
