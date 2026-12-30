// ⌃E on a transcript card opens the editor at the card's file: the files its
// tool calls changed, the files its reads returned and a diff card's file, each
// once, cycling on repeated presses on the same card and starting over on another.
import assert from 'node:assert/strict'
import { cardFilePaths, nextCardFile } from '../tui/opentui/app/cardFiles'
import type { TuiTranscriptCard } from '../tui/format'

const card = (key: string, extra: Partial<TuiTranscriptCard>): TuiTranscriptCard =>
  ({ key, category: 'technical', role: 'assistant', label: 'tools', bodyLines: [], expandedLines: [], ...extra }) as unknown as TuiTranscriptCard
const edits = card('a', {
  fileEdits: [
    { path: '/repo/src/a.ts', added: 3, removed: 1 },
    { path: '/repo/src/b.ts', added: 1, removed: 0 },
  ],
  codeBlocks: [
    { key: 'k', lang: 'ts', content: 'x', filePath: '/repo/src/a.ts' },
    { key: 'l', lang: 'ts', content: 'y', filePath: '/repo/README.md' },
  ],
})
assert.deepEqual(cardFilePaths(edits), ['/repo/src/a.ts', '/repo/src/b.ts', '/repo/README.md'], 'files are each listed once, edits first')
const diff = card('d', { category: 'diff', expandedLines: [{ text: 'UPDATE /repo/lib/c.ts', tone: 'diff_meta' }] as never })
assert.deepEqual(cardFilePaths(diff), ['/repo/lib/c.ts'], 'a diff card names its file')
assert.equal(nextCardFile(card('n', {})), null, 'a card with no file opens nothing')
assert.equal(nextCardFile(edits)?.path, '/repo/src/a.ts')
assert.equal(nextCardFile(edits)?.path, '/repo/src/b.ts', 'a second press on the same card did not move to its next file')
assert.equal(nextCardFile(edits)?.path, '/repo/README.md')
assert.equal(nextCardFile(edits)?.path, '/repo/src/a.ts', 'cycling did not wrap')
assert.equal(nextCardFile(diff)?.path, '/repo/lib/c.ts')
assert.equal(nextCardFile(edits)?.path, '/repo/src/a.ts', 'another card did not start over at its first file')
console.log("Card files: edits, reads and diffs named once; ⌃E cycles a card's files and starts over on another card.")
