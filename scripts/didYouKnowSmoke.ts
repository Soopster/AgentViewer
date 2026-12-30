import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseFacts, transcriptEvidence } from '../lib/didYouKnow/evidence'
import { FACTS_REFRESH_ERROR, FACTS_REFRESH_MS, FactsRefreshError, factsErrorFromCode, type FactsSnapshot, type FactsTarget } from '../lib/didYouKnow/model'
import { createFactsService } from '../lib/didYouKnow/server'
import type { SessionMessage } from '../lib/types'
import { watchFacts, type FactsUpdate } from '../plugins/did-you-know/refresh'

const target: FactsTarget = { provider: 'codex', providerInstanceId: 'work', sessionId: 'same' }
const other = { ...target, providerInstanceId: 'personal' }
const quote = 'A dedicated worker owns the index.'
const fact = { title: 'Index isolation', fact: 'Index work leaves the renderer responsive.', sources: [{ messageId: 'reply', quote }] }
const reply: SessionMessage = {
  type: 'assistant',
  uuid: 'reply',
  session_id: 'same',
  parent_tool_use_id: null,
  message: { role: 'assistant', content: [{ type: 'text', text: quote }] },
}

test('transcript evidence is bounded and citations must match a supplied excerpt', () => {
  const evidence = transcriptEvidence([
    ...Array.from(
      { length: 130 },
      (_, index) => ({ ...reply, uuid: String(index), message: { role: 'assistant', content: 'x'.repeat(4000) } }) as SessionMessage,
    ),
    {
      ...reply,
      uuid: 'tool-only',
      message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'read', input: { text: 'Raw tool payload' } }] },
    },
    reply,
  ])
  assert(JSON.stringify(evidence).length <= 24_000)
  assert.equal(evidence.at(-1)?.messageId, 'reply')
  assert(!evidence.some((item) => item.messageId === 'tool-only' || item.messageId === '0'))
  assert.equal(
    transcriptEvidence(
      Array.from({ length: 121 }, (_, index) => ({
        ...reply,
        uuid: String(index),
      })),
    ).length,
    120,
  )
  assert.deepEqual(
    parseFacts(
      {
        facts: [
          { ...fact, sources: [{ messageId: 'different-session', quote }] },
          { ...fact, sources: [{ messageId: 'reply', quote: 'Invented quote' }] },
          fact,
          { ...fact, fact: 'index work leaves the renderer responsive!' },
        ],
      },
      evidence,
    ),
    [fact],
  )
  assert.deepEqual(parseFacts({ facts: [] }, evidence), [])
  assert.throws(() => parseFacts(null, evidence))
})

test('concurrent reads share generation and unchanged evidence reuses the last successful result', async () => {
  let time = 10
  let asks = 0
  let reads = 0
  let messages = [reply]
  const refresh = createFactsService({
    read: async () => {
      reads++
      return messages
    },
    ask: async () => {
      asks++
      return JSON.stringify({ facts: [] })
    },
    now: () => time,
  })
  const first = refresh(target, false)
  assert.equal(first, refresh(target, true))
  assert.deepEqual(await first, { facts: [], updatedAt: 10 })
  assert.equal(reads, 1)
  time = 20
  assert.equal((await refresh(target, false)).updatedAt, 10)
  assert.equal((await refresh(other, false)).updatedAt, 20)
  assert.equal((await refresh(target, true)).updatedAt, 20)
  messages = [{ ...reply, message: { role: 'assistant', content: 'Updated evidence.' } }]
  time = 30
  assert.equal((await refresh(target, false)).updatedAt, 30)
  assert.equal(asks, 4)
  messages = []
  assert.deepEqual(await refresh(target, false), { facts: [], updatedAt: 30 })
  assert.equal(asks, 4)
})

test('timeout and malformed output reject without poisoning the cache', async () => {
  const timeout = new AbortController()
  let mode = 'timeout'
  const refresh = createFactsService({
    read: async () => [reply],
    timeout: () => (mode === 'timeout' ? timeout.signal : new AbortController().signal),
    ask: async () => {
      if (mode === 'timeout') timeout.abort(new Error('Model timed out'))
      return mode === 'malformed' ? 'invalid' : JSON.stringify({ facts: [fact] })
    },
  })
  await assert.rejects(refresh(target, false), { code: 'timeout' })
  mode = 'malformed'
  await assert.rejects(refresh(target, false), /invalid project facts/)
  mode = 'ok'
  assert.deepEqual((await refresh(target, false)).facts, [fact])
})

test('Claude sign-in and transcript failures have distinct safe recovery messages', async () => {
  const refresh = createFactsService({
    read: async (selected) => {
      if (selected === other) throw new Error('Private provider diagnostics')
      return [reply]
    },
    ask: async () => {
      throw new Error('Not logged in · Please run /login')
    },
  })
  await assert.rejects(refresh(target, false), { code: 'claude-auth', message: /claude auth login/ })
  await assert.rejects(refresh(other, false), { code: 'transcript', message: /Reopen the session/ })
  assert.equal(factsErrorFromCode('__proto__').message, FACTS_REFRESH_ERROR)
})

test('watchers refresh every 15 minutes and ignore a late result after disposal', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] })
  const calls: Array<{ force: boolean; signal: AbortSignal }> = []
  const updates: FactsUpdate[] = []
  let complete!: (snapshot: FactsSnapshot) => void
  let fail!: (reason: Error) => void
  const watcher = watchFacts(
    target,
    (_target, force, signal) => {
      calls.push({ force, signal })
      return new Promise((resolve, reject) => {
        complete = resolve
        fail = reject
      })
    },
    (update) => updates.push(update),
  )
  await Promise.resolve()
  assert.equal(calls.length, 1)
  complete({ facts: [fact], updatedAt: 1 })
  await Promise.resolve()
  context.mock.timers.tick(FACTS_REFRESH_MS - 1)
  assert.equal(calls.length, 1)
  context.mock.timers.tick(1)
  assert.equal(calls.length, 2)
  watcher.refresh()
  assert.equal(calls.length, 2)
  fail(new Error('Offline'))
  await Promise.resolve()
  assert.equal(updates.at(-1)?.error, FACTS_REFRESH_ERROR)
  watcher.refresh()
  assert.equal(calls.at(-1)?.force, true)
  fail(new FactsRefreshError('claude-auth'))
  await Promise.resolve()
  assert.match(updates.at(-1)?.error ?? '', /claude auth login/)
  watcher.refresh()
  watcher.dispose()

  const replacement: FactsSnapshot = { facts: [], updatedAt: 2 }
  const next = watchFacts(
    other,
    async (selected) => {
      assert.equal(selected.providerInstanceId, 'personal')
      return replacement
    },
    (update) => updates.push(update),
  )
  complete({ facts: [fact], updatedAt: 3 })
  await Promise.resolve()
  await Promise.resolve()
  next.dispose()
  context.mock.timers.tick(FACTS_REFRESH_MS)
  assert.equal(calls.length, 4)
  assert(calls.at(-1)?.signal.aborted)
  assert.equal(updates.at(-1)?.snapshot, replacement)
})
