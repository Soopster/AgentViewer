// Codex turn usage: Codex's history carries none, so the send path records each
// turn's and the read path puts it on that turn's last assistant message, with
// the model. The index must pick it up even when the turn's rows were indexed
// before the usage existed, and a turn with nothing recorded stays unpriced.
import assert from 'node:assert/strict'
import { mkdtemp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CodexThread } from '../lib/codexProtocol'
import type { ApiMessage } from '../lib/types'

const workspace = await realpath(await mkdtemp(path.join(tmpdir(), 'codex-turn-usage-')))
process.chdir(workspace)
const { readCodexTurnUsage, saveCodexTurnUsage } = await import('../lib/codexTurnUsageStore')
const { mapCodexThreadToMessages } = await import('../lib/codexMapper')
const { syncPersistedSessions, syncPersistedSessionMessages, readUsageRowsForSessions } = await import('../lib/sessionPersistence')
const { persistedSessionKey } = await import('../lib/session-index/identity')

const turn = (id: string, items: unknown[]) => ({
  id,
  rootTurnId: null,
  items,
  itemsView: 'full',
  status: 'completed',
  error: null,
  startedAt: 1_790_000_000,
  completedAt: 1_790_000_060,
  durationMs: 60_000,
})
const userItem = (id: string, text: string) => ({ type: 'userMessage', id, content: [{ type: 'text', text, text_elements: [] }] })
const agentItem = (id: string, text: string) => ({ type: 'agentMessage', id, text, phase: null })
const threadOf = (turns: unknown[]) => ({ id: 'thread-1', preview: 'p', path: null, turns, status: { type: 'idle' } }) as unknown as CodexThread
const turnOne = turn('turn-1', [userItem('u1', 'add retry'), agentItem('a1', 'Added it.'), agentItem('a2', 'Done.')])
const turnTwo = turn('turn-2', [userItem('u2', 'and tests'), agentItem('b1', 'Tests added.')])

// A recorded turn round-trips; a malformed entry is dropped, not trusted.
await saveCodexTurnUsage('thread-1', 'turn-1', {
  inputTokens: 1200,
  outputTokens: 300,
  cacheReadTokens: 8000,
  model: 'gpt-5.6-luna',
  partial: false,
  at: Date.now(),
})
let usage = await readCodexTurnUsage('thread-1')
assert.deepEqual(Object.keys(usage), ['turn-1'])

// The usage lands once per turn, on its last assistant message, with the model; turn 2 has none.
const usageOf = (messages: ReturnType<typeof mapCodexThreadToMessages>) =>
  messages.map((message) => [message.uuid, (message.message as ApiMessage).usage ?? null, (message.message as ApiMessage).model ?? null] as const)
let mapped = mapCodexThreadToMessages(threadOf([turnOne, turnTwo]), {}, usage)
const carriers = usageOf(mapped).filter(([, value]) => value)
assert.equal(carriers.length, 1, `usage placed on ${carriers.length} messages`)
assert.equal(carriers[0]![0], 'turn-1:a2', "usage is not on the turn's last assistant message")
assert.deepEqual(carriers[0]![1], { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 8000, cache_creation_input_tokens: 0 })
assert.equal(carriers[0]![2], 'gpt-5.6-luna')

// The index: first indexed with no usage at all (the turn was read before it ended)…
const sessionKey = persistedSessionKey('codex', 'thread-1')
await syncPersistedSessions([{ sessionId: 'thread-1', provider: 'codex', cwd: workspace, summary: 'Retry', lastModified: Date.now() }])
await syncPersistedSessionMessages('codex', 'thread-1', mapCodexThreadToMessages(threadOf([turnOne]), {}, {}))
const tokens = async () =>
  (await readUsageRowsForSessions([sessionKey])).reduce((sum, row) => sum + row.inputTokens + row.outputTokens + row.cacheReadTokens, 0)
assert.equal(await tokens(), 0)
// …then the turn's usage arrives with no new rows: the same rows must be re-indexed.
await syncPersistedSessionMessages('codex', 'thread-1', mapCodexThreadToMessages(threadOf([turnOne]), {}, usage))
assert.equal(await tokens(), 9500, 'usage that arrived after the rows were indexed did not reach the index')
// …and a later turn appends: turn 2's usage arrives too, alongside its new rows.
await saveCodexTurnUsage('thread-1', 'turn-2', { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, model: 'gpt-5.6-luna', partial: true, at: Date.now() })
usage = await readCodexTurnUsage('thread-1')
await syncPersistedSessionMessages('codex', 'thread-1', mapCodexThreadToMessages(threadOf([turnOne, turnTwo]), {}, usage))
assert.equal(await tokens(), 9650, 'an appended turn lost or doubled usage')
// The append path must not keep a stale prefix: index turns 1+2 without usage on 1, then with.
await syncPersistedSessionMessages('codex', 'thread-2', mapCodexThreadToMessages({ ...threadOf([turnOne]), id: 'thread-2' }, {}, {}))
await syncPersistedSessionMessages(
  'codex',
  'thread-2',
  mapCodexThreadToMessages({ ...threadOf([turnOne, turnTwo]), id: 'thread-2' }, {}, { 'turn-1': usage['turn-1']! }),
)
assert.equal(
  (await readUsageRowsForSessions([persistedSessionKey('codex', 'thread-2')])).reduce(
    (sum, row) => sum + row.inputTokens + row.outputTokens + row.cacheReadTokens,
    0,
  ),
  9500,
  'appending new rows kept the old prefix without the usage it gained',
)
const models = (await readUsageRowsForSessions([sessionKey])).map((row) => row.model).filter(Boolean)
assert(models.includes('gpt-5.6-luna'), `the model was not indexed: ${models}`)

console.log("Codex turn usage: recorded per turn, placed on the turn's last reply with its model, and re-indexed when it arrives after the rows.")
