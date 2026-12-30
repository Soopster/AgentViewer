import assert from 'node:assert/strict'
// @ts-ignore Bun standalone smoke
import { mock } from 'bun:test'
import { windowForParams } from '../../lib/sessionReads'
import type { Session, SessionMessage } from '../../lib/types'
import type { MessageListParams } from '../../lib/adapters/types'
import { TranscriptPages } from './transcriptPages'
import { buildDisplayRows } from './transcriptDisplay'

const session = { sessionId: 'long', provider: 'codex', providerInstanceId: 'test' } as Session
const message = (i: number): SessionMessage => ({
  session_id: session.sessionId,
  type: 'user',
  uuid: 'id-' + i,
  parent_tool_use_id: null,
  message: { role: 'user', content: i % 5 ? 'row ' + i : 'repeated prompt' },
})
const count = Number(process.env.TUI_HISTORY_MESSAGES ?? 10_003)
assert.ok(Number.isSafeInteger(count) && count > 2007)
let source = Array.from({ length: count }, (_, i) => message(i))
let remote = false
let rewrite = false
let stall = false
let reads = 0
const local = await import('../../lib/sessionReads')
mock.module('../../lib/sessionReads', () => ({
  ...local,
  readViewSessionInfo: async () => null,
  listViewSessionMessageWindow: async (_: string, params: MessageListParams) => windowForParams(source, params),
}))
const transport = await import('../../lib/tui/remote')
mock.module('../../lib/tui/remote', () => ({
  ...transport,
  isRemoteAttached: () => remote,
  remoteJson: async (path: string) => {
    const url = new URL(path, 'http://localhost')
    if (!url.pathname.endsWith('/messages')) return { info: null }
    const q = url.searchParams
    assert.equal(q.get('providerInstanceId'), 'test')
    const offset = Number(q.get('offset'))
    if (offset && rewrite) {
      source = source.slice(7)
      rewrite = false
    }
    reads++
    const page = windowForParams(source, {
      offset,
      limit: Math.min(Number(q.get('limit')), 2000),
      tail: q.get('tail') === '1',
      expectUuid: q.get('expectUuid') ?? undefined,
    })
    return { ...page, externalWriter: true, messages: stall && offset ? [] : page.messages }
  },
}))
const { readTuiSessionDetailSource } = await import('../../lib/tui/reads')
const check = async () => {
  const result = await readTuiSessionDetailSource(session)
  assert.equal(result.rawMessages.length, source.length)
  assert.deepEqual(result.rawMessages, source)
  if (remote) assert.ok(result.externalWriter)
  return result.rawMessages
}
await check()
assert.deepEqual((await readTuiSessionDetailSource(session, 2000)).rawMessages, source.slice(-2000))
remote = true
await check()
assert.deepEqual((await readTuiSessionDetailSource(session, 2000)).rawMessages, source.slice(-2000))
rewrite = true
await check()
assert.equal(rewrite, false)
stall = true
await assert.rejects(readTuiSessionDetailSource(session), /history/i)
stall = false
const cache = new TranscriptPages()
const query = {
  session,
  density: 'balanced' as const,
  revision: 1,
  generation: 0,
  count: 127,
  scrollback: { showThinking: true, showSubagents: true },
  showToolCalls: true,
}
const build = async () => buildDisplayRows(await check(), query)
const first = await cache.read('v1', query, build)
assert.equal(first.total, source.length)
const before = reads
for (let offset = 0; offset < source.length; offset += query.count) {
  const page = await cache.read('v1', { ...query, offset, knownDirectory: first.directoryId }, build)
  assert.equal(page.start, Math.min(offset, source.length - query.count))
  assert.equal(page.rows.length, query.count)
  for (const [i, { card }] of page.rows.entries()) {
    const expected = source[page.start + i]!
    assert.equal(card.key, expected.uuid)
    assert.equal(card.expandedLines[0]?.text, (expected.message as { content: string }).content)
  }
}
assert.equal(reads, before, 'moving through cached pages fetched another snapshot')
cache.clear()
source = source.concat(message(count))
const oldest = await cache.read('v2', { ...query, offset: 0 }, build)
assert.equal(oldest.rows[0]!.card.key, source[0]!.uuid)
assert.equal((await cache.read('v2', query, build)).rows.at(-1)!.card.key, source.at(-1)!.uuid)
cache.clear()
console.log('Local and attached history passed for all pages, stale cursors, repeated prompts, eviction and append')
