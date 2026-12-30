// Which added lines a diff view reports as read: the row shapes the TUI diffs
// draw, a raw unified diff's file headers, and the Web's text-to-file mapping.
import assert from 'node:assert/strict'
import { addedLinesOfRows, rowsOfUnifiedDiff } from '../lib/comprehension/useCodeSeen'
import { seenGroupsFor } from '../lib/comprehension/domSeen'

// Stacked rows: only additions; a context line whose own text starts with '+' is not one.
assert.deepEqual(
  addedLinesOfRows([
    { filePath: 'a.ts', tone: 'file', text: 'a.ts' },
    { filePath: 'a.ts', tone: 'context', text: '+offset' },
    { filePath: 'a.ts', tone: 'deletion', text: 'old()' },
    { filePath: 'a.ts', tone: 'addition', text: 'fresh()' },
    { filePath: 'b.ts', tone: 'addition', text: 'other()' },
  ]),
  [
    { file: 'a.ts', lines: ['fresh()'] },
    { file: 'b.ts', lines: ['other()'] },
  ],
)

// Split rows: the right side when it is an addition.
assert.deepEqual(
  addedLinesOfRows([
    { filePath: 'a.ts', tone: 'split-change', left: { kind: 'deletion', text: 'old()' }, right: { kind: 'addition', text: 'new()' } } as never,
    { filePath: 'a.ts', tone: 'split-context', right: { kind: 'context', text: '+kept' } },
  ]),
  [{ file: 'a.ts', lines: ['new()'] }],
)

// A raw unified diff: files from `+++ b/`, the '+' stripped, headers and deletions skipped, /dev/null names nothing.
const raw = [
  'diff --git a/x.ts b/x.ts',
  '--- a/x.ts',
  '+++ b/x.ts',
  '@@ -1 +1 @@',
  '-before',
  '+after',
  ' same',
  'diff --git a/gone.ts b/gone.ts',
  '--- a/gone.ts',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-bye',
  'diff --git a/n.ts b/n.ts',
  '--- /dev/null',
  '+++ b/dir/n.ts',
  '@@ -0,0 +1 @@',
  '++plus-prefixed',
]
assert.deepEqual(addedLinesOfRows(rowsOfUnifiedDiff(raw)), [
  { file: 'x.ts', lines: ['after'] },
  { file: 'dir/n.ts', lines: ['+plus-prefixed'] },
])
// A lone hunk (no headers) falls back to the file the host names.
assert.deepEqual(addedLinesOfRows(rowsOfUnifiedDiff(['@@ -1 +1 @@', '+x()']), 'h.ts'), [{ file: 'h.ts', lines: ['x()'] }])
assert.deepEqual(addedLinesOfRows(rowsOfUnifiedDiff(['@@ -1 +1 @@', '+x()'])), [], 'a line with no file was credited')

// The Web credits a visible text to the files whose additions hold it, and nothing else.
const additions = [
  { file: 'x.ts', lines: ['after', 'shared()'] },
  { file: 'y.ts', lines: ['shared()', 'unseen()'] },
]
assert.deepEqual(seenGroupsFor(additions, new Set(['shared()', 'not in the diff'])), [
  { file: 'x.ts', lines: ['shared()'] },
  { file: 'y.ts', lines: ['shared()'] },
])
assert.deepEqual(seenGroupsFor(additions, new Set()), [])

console.log('Diff seen: additions from stacked, split and raw rows, files from diff headers, Web text mapped to files.')
