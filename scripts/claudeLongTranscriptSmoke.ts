// The row-by-row read of a compacted Claude session gives what the SDK's own read gives (lib/claudeBulkReads.ts).
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { CLAUDE_BULK_READS, sinceCompaction } from '../lib/claudeBulkReads'

const root = mkdtempSync(path.join(tmpdir(), 'long-transcript-'))
process.env.CLAUDE_CONFIG_DIR = root
const folder = path.join(root, 'projects', '-tmp-long')
mkdirSync(folder, { recursive: true })
const sessionId = '00000000-0000-4000-8000-000000000001'
const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`
const base = (n: number, parent: number | null) => ({
  uuid: uuid(n),
  parentUuid: parent === null ? null : uuid(parent),
  sessionId,
  timestamp: new Date(1_700_000_000_000 + n * 1000).toISOString(),
  isSidechain: false,
  cwd: '/tmp/long',
  version: '2.0.0',
  userType: 'external',
})
const user = (n: number, parent: number | null, extra = {}) => ({ ...base(n, parent), type: 'user', message: { role: 'user', content: `ask ${n}` }, ...extra })
const reply = (n: number, parent: number) => ({
  ...base(n, parent),
  type: 'assistant',
  message: { id: `m${n}`, role: 'assistant', model: 'claude', content: [{ type: 'text', text: `answer ${n}` }], usage: { input_tokens: 1, output_tokens: 1 } },
})
const boundary = (n: number, kept: number[], anchor: number) => ({
  ...base(n, null),
  type: 'system',
  subtype: 'compact_boundary',
  content: 'Conversation compacted',
  compactMetadata: { trigger: 'auto', preTokens: 9, ...(kept.length ? { preservedMessages: { uuids: kept.map(uuid), anchorUuid: uuid(anchor) } } : {}) },
})
const summary = (n: number, parent: number) => user(n, parent, { isCompactSummary: true })

const rows = [
  user(1, null),
  reply(2, 1),
  user(3, 2),
  reply(4, 3),
  boundary(5, [3, 4], 6),
  summary(6, 5),
  user(7, 4),
  reply(8, 7),
  boundary(9, [], 10),
  summary(10, 9),
  user(11, 10),
  reply(12, 11),
]
try {
  for (const count of [4, 6, 8, 10, 12]) {
    writeFileSync(
      path.join(folder, `${sessionId}.jsonl`),
      rows
        .slice(0, count)
        .map((row) => JSON.stringify(row))
        .join('\n') + '\n',
    )
    const target = { sessionId }
    const [whole, streamed] = [await CLAUDE_BULK_READS.messages(target), await CLAUDE_BULK_READS.messages({ ...target, streamed: true })]
    assert.ok(whole.length > 0, `${count} rows read`)
    assert.deepEqual(streamed, whole, `${count} rows`)
    assert.deepEqual(await CLAUDE_BULK_READS.messagesCosted({ ...target, bytes: 1e9 }), { messages: whole, wholeFile: false })
  }
  const kept = sinceCompaction()
  for (const row of rows.slice(0, 8)) kept.add(row)
  assert.deepEqual(
    kept.rows().map((row) => row.uuid),
    [3, 4, 5, 6, 7, 8].map(uuid),
    'rows a compaction left behind are let go',
  )
  kept.add(rows[8]!)
  assert.equal(kept.rows().length, 1)
} finally {
  rmSync(root, { recursive: true, force: true })
}
console.log('claude long transcript smoke passed')
