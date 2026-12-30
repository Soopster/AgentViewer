// A reader of live events is forgotten however it finishes, and one that stopped reading is let go.
import assert from 'node:assert/strict'
import { subscribeToClaudeEvents } from '../lib/claudeHarness'
import { createHarnessSubscription } from '../lib/harnessSubscription'
import { subscribeToLiveSessionEvents } from '../lib/liveSessionHarness'
import { STREAM_BACKLOG_MAX_BYTES } from '../lib/streamBacklog'
import { joinTurn, relayTurn } from '../lib/turnRelay'

const tick = () => new Promise((resolve) => setTimeout(resolve, 2))

{
  let closes = 0
  const { push, events, close } = createHarnessSubscription<number>(() => {
    closes += 1
  })
  push(1)
  push(2)
  const seen: number[] = []
  for await (const event of events) {
    seen.push(event)
    if (event === 2) break
  }
  assert.deepEqual(seen, [1, 2])
  assert.equal(closes, 1, 'leaving the loop unsubscribes')
  close()
  assert.equal(closes, 1, 'once')
}
{
  const { push, events, close } = createHarnessSubscription<number>(() => {})
  const seen: number[] = []
  const reading = (async () => {
    for await (const event of events) seen.push(event)
  })()
  await tick()
  push(1)
  await tick()
  push(2)
  push(3)
  close()
  push(4)
  await reading
  assert.deepEqual(seen, [1, 2, 3], 'what arrived before the close is delivered, nothing after')
}
{
  let closes = 0
  const { events } = createHarnessSubscription<number>(() => {
    closes += 1
  })
  await events.return(undefined)
  assert.equal(closes, 0, 'a generator that never ran has no finally, so its owner still calls close')
}

// The real harnesses: every one of these readers breaks out of its loop, as a finished turn does.
for (let i = 0; i < 50; i += 1) {
  for (const subscription of [subscribeToClaudeEvents({ sessionId: 's' }), subscribeToLiveSessionEvents({ sessionId: 's' })]) {
    for await (const event of subscription.events) if (event.type === 'connected') break
    subscription.close()
  }
}
const size = (harness: unknown) => (harness as { subscribers: Set<unknown> }).subscribers.size
assert.equal(size(globalThis.__claudeHarness), 0, 'no Claude reader is kept')
assert.equal(size(globalThis.__liveSessionHarness), 0, 'no live-session reader is kept')

{
  const target = { provider: 'claude' as const, sessionId: 'stalled' }
  let turn!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      turn = controller
    },
  })
  const sender = relayTurn(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }), target, { turnRequestId: 'r', message: 'm', startedAt: 1 })
  const reader = joinTurn(target)!.body!.getReader()
  const following = (async () => {
    let bytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return bytes
      bytes += value.length
    }
  })()
  const chunk = new Uint8Array(4 * 1024 * 1024)
  const chunks = STREAM_BACKLOG_MAX_BYTES / chunk.length + 3
  for (let i = 0; i < chunks; i += 1) {
    turn.enqueue(chunk)
    await tick()
  }
  await assert.rejects(sender.body!.getReader().read(), /stopped reading/, 'the sender never read, so it was let go')
  turn.close()
  assert.ok((await following) >= chunks * chunk.length, 'a reader that keeps up gets everything')
}
console.log('harness subscription smoke ok')
