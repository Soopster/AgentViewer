import { buildPendingMessageBaseline, messagesChangedSinceBaseline, retargetPendingMessageBaseline } from '../components/message-view/threadedCompare'
import assert from 'node:assert/strict'
import { createTranscriptDelta } from '../lib/web/transcriptDelta'
import { applySessionTranscriptWindow, emptySessionTranscript } from '../components/session-reader/sessionTranscriptWindow'
import type { Session, SessionMessage } from '../lib/types'

const session: Session = { sessionId: 's', provider: 'codex', providerInstanceId: 'work' }
function row(i: number, text = 'output '.repeat(600)): SessionMessage {
  return {
    type: 'assistant',
    uuid: String(i),
    session_id: 's',
    provider: 'codex',
    providerInstanceId: 'work',
    parent_tool_use_id: null,
    message: { role: 'assistant', content: text },
  }
}
const messages = Array.from({ length: 3000 }, (_, i) => row(i))
const previous = { ...emptySessionTranscript(), messages, count: messages.length }
const delta = createTranscriptDelta(20)
assert.equal(delta(0, messages, true), 0)
const overlap = messages.slice(-20)
assert.equal(delta(2980, structuredClone(overlap)), 20)
const appended = [...overlap, row(3000)]
const skip = delta(2980, appended)
assert.equal(skip, 20)
const full = { offset: 2980, total: 3001, messages: appended }
const compact = { ...full, offset: full.offset + skip, messages: appended.slice(skip) }
const next = applySessionTranscriptWindow(previous, compact, session)
assert.deepEqual(next, applySessionTranscriptWindow(previous, full, session))
assert.equal(next.cursorUuid, '2981')
assert.equal(delta(2981, appended.slice(1)), 20, 'no redundant frame after cursor advances')
const edited = appended.slice(1)
edited[5] = row(2986, 'corrected')
assert.equal(delta(2981, edited), 5)
assert.deepEqual(
  applySessionTranscriptWindow(next, { offset: 2986, messages: edited.slice(5) }, session),
  applySessionTranscriptWindow(next, { offset: 2981, messages: edited }, session),
)
assert.equal(delta(2981, edited, true), 0)
assert.equal(delta(2981, edited.slice(0, 10)), 0)
assert.equal(delta(50, edited), 0)
assert.equal(createTranscriptDelta(20)(2981, edited), 0, 'reconnect must revalidate the entire overlap')

function medianUs(run: () => unknown) {
  const times = []
  for (let i = 0; i < 120; i++) {
    const start = performance.now()
    run()
    if (i >= 20) times.push((performance.now() - start) * 1000)
  }
  return Math.round(times.sort((a, b) => a - b)[50])
}
for (const payload of [full, compact]) {
  const text = JSON.stringify(payload)
  console.log({
    rows: payload.messages.length,
    bytes: Buffer.byteLength(text),
    stringifyUs: medianUs(() => JSON.stringify(payload)),
    parseAndApplyUs: medianUs(() => applySessionTranscriptWindow(previous, JSON.parse(text), session)),
  })
}

const baseline = buildPendingMessageBaseline(messages, 's')
assert.deepEqual(messagesChangedSinceBaseline(messages, baseline), [])
assert.deepEqual(messagesChangedSinceBaseline([structuredClone(messages[0])], baseline), [])
const corrected = row(2, 'same UUID, new content')
assert.deepEqual(messagesChangedSinceBaseline([corrected, appended[20]], baseline), [corrected, appended[20]])
assert.deepEqual(messagesChangedSinceBaseline([messages[0]], retargetPendingMessageBaseline(baseline, 'new', true)), [messages[0]])
console.log({ sendAndReconcileUs: medianUs(() => messagesChangedSinceBaseline(messages, buildPendingMessageBaseline(messages, 's'))) })
