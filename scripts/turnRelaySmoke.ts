// A running turn can be watched from its start by anyone, and outlives whoever sent it (lib/turnRelay.ts).
import assert from 'node:assert/strict'
import { sessionActivityStream } from '../lib/sessionActivityStream'
import { clearRunningSession, setRunningSession } from '../lib/sessionRuntime'
import { joinTurn, relaySteer, relayTurn, TURN_RELAY_MAX_BYTES } from '../lib/turnRelay'

const encoder = new TextEncoder()
const target = { provider: 'claude' as const, sessionId: 'one' }
function start(sessionId = 'one') {
  let turn!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      turn = controller
    },
  })
  const sender = relayTurn(
    new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    { ...target, sessionId },
    { turnRequestId: 'r1', message: 'hello', startedAt: 5 },
  )
  return {
    sender,
    say: async (text: string) => {
      turn.enqueue(encoder.encode(text))
      await tick()
    },
    end: async () => {
      turn.close()
      await tick()
    },
    fail: async () => {
      turn.error(new Error('broke'))
      await tick()
    },
  }
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 2))
const joined = 'event: turn-joined\ndata: {"turnRequestId":"r1","startedAt":5,"message":"hello"}\n\n'
const live = 'event: turn-live\ndata: {}\n\n'

{
  const turn = start()
  await turn.say('data: 1\n\n')
  const watcher = joinTurn(target)!
  assert.equal(joinTurn({ ...target, sessionId: 'two' }), null)
  assert.equal(joinTurn({ ...target, providerInstanceId: 'work' }), null, 'another account has its own sessions')
  // The sender leaves. The turn, and everyone else, carries on.
  await turn.sender.body!.cancel()
  await turn.say('data: 2\n\n')
  relaySteer(target, 'also this', 'u1')
  const late = joinTurn(target)!
  await turn.say('data: 3\n\n')
  await turn.end()
  const steer = 'event: turn-steer\ndata: {"text":"also this","messageUuid":"u1"}\n\n'
  assert.equal(await watcher.text(), `${joined}data: 1\n\n${live}data: 2\n\n${steer}data: 3\n\n`)
  assert.equal(await late.text(), `${joined}data: 1\n\ndata: 2\n\n${steer}${live}data: 3\n\n`)
  assert.equal(joinTurn(target), null, 'a finished turn is in the transcript')
}
{
  const turn = start('pending')
  await turn.say('event: session\ndata: {"sessionId":"real"}\n\n')
  assert.ok(joinTurn({ ...target, sessionId: 'real' }), 'a new session is found by the id it was given')
  assert.equal(joinTurn({ ...target, sessionId: 'pending' }), null)
  await turn.end()
  assert.equal(joinTurn({ ...target, sessionId: 'real' }), null)
}
{
  // An earlier turn ending late does not take the next one's place.
  const first = start(),
    second = start()
  await first.end()
  assert.ok(joinTurn(target))
  await second.fail()
  assert.equal(joinTurn(target), null)
  await assert.rejects(second.sender.text())
}
{
  const turn = start()
  const text = turn.sender.text()
  await turn.say('x'.repeat(TURN_RELAY_MAX_BYTES + 1))
  assert.equal(joinTurn(target), null, 'a turn too long to keep is not joined halfway')
  await turn.end()
  assert.equal((await text).length, TURN_RELAY_MAX_BYTES + 1, 'and its sender still gets all of it')
}
{
  // Watchers hear of a turn when it starts and ends, not at the next sample seconds later.
  const watching = new AbortController()
  const reader = sessionActivityStream(watching.signal).body!.getReader()
  const running = async () => {
    const { value } = await Promise.race([reader.read(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('not told in time')), 1000))])
    return new TextDecoder().decode(value).includes('"sessionId":"told"')
  }
  assert.equal(await running(), false)
  setRunningSession('told', { provider: 'claude', interrupt: async () => {} })
  assert.equal(await running(), true)
  clearRunningSession('told')
  assert.equal(await running(), false)
  watching.abort()
}
console.log('Turn relay: a turn is watched from its start, outlives its sender, follows its session id, and stays within its size')
