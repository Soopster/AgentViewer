import assert from 'node:assert/strict'
import { createSseFrameReader } from '../lib/composerStream'
import { withStreamHeartbeat } from '../lib/streamHeartbeat'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const sse = (body: ReadableStream<Uint8Array>, init: ResponseInit = {}) => new Response(body, { headers: { 'Content-Type': 'text/event-stream' }, ...init })
const encode = (text: string) => new TextEncoder().encode(text)

let source!: ReadableStreamDefaultController<Uint8Array>
let cancelled: unknown
const open = () =>
  sse(
    new ReadableStream({
      start(controller) {
        source = controller
      },
      cancel(reason) {
        cancelled = reason
      },
    }),
  )
const events = async (reader: ReadableStreamDefaultReader<Uint8Array>, run: () => Promise<void>) => {
  const frames = createSseFrameReader()
  const seen: string[] = []
  const decoder = new TextDecoder()
  const reading = (async () => {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return
      for (const frame of frames.push(decoder.decode(value))) seen.push(frame.event === 'heartbeat' ? 'pulse' : frame.data)
    }
  })()
  await run()
  await reading
  return seen
}

const seen = await events(withStreamHeartbeat(open(), 40).body!.getReader(), async () => {
  source.enqueue(encode('data: one\n\n'))
  await wait(110)
  source.enqueue(encode('data: tw'))
  await wait(110)
  source.enqueue(encode('o\n\n'))
  source.close()
})
assert.equal(seen[0], 'pulse', 'a client is told at once to expect them')
assert.equal(seen[1], 'one')
assert.ok(seen.slice(2, -1).length >= 1 && seen.slice(2, -1).every((event) => event === 'pulse'), 'a quiet stream pulses')
assert.equal(seen.at(-1), 'two', 'and never in the middle of a frame')

// Leaving is passed on, so an interrupted turn stops; a refusal and a failure arrive unchanged.
await withStreamHeartbeat(open(), 40).body!.cancel('left')
assert.equal(cancelled, 'left')
const refused = Response.json({ error: 'no' }, { status: 400 })
assert.equal(withStreamHeartbeat(refused), refused)
const failing = withStreamHeartbeat(open(), 40).body!.getReader()
await failing.read()
source.error(new Error('lost'))
await assert.rejects(async () => {
  while (!(await failing.read()).done);
}, /lost/)
console.log('Stream heartbeat: quiet turns pulse between frames, and cancel, refusal and failure pass through')
