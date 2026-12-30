// Standalone architecture experiment. Run full and paged in fresh Bun
// processes. Use verify separately so the parity check does not skew RSS.
import assert from 'node:assert/strict'
import { deferTranscriptCardSearchText } from '../format'
import type { Page, Delivery } from './pagedTranscriptProbe'

const mode = process.env.PAGE_MODE
assert.ok(mode === 'full' || mode === 'paged' || mode === 'verify', 'Set PAGE_MODE=full, paged or verify')
const count = Number(process.env.TUI_MEMORY_SESSIONS ?? 5)
assert.ok(Number.isSafeInteger(count) && count > 0)
const worker = new Worker(new URL('./pagedTranscriptProbe.ts', import.meta.url).href)
type Index = { count: number; pages: number; prompts: Uint32Array; bytes: number }
type Reply = Page & { ok: boolean; error?: string; index?: Index; rawMessages?: Delivery['rawMessages'] }
function request(message?: object) {
  return new Promise<Reply>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Worker stalled')), 30000)
    worker.onerror = (event) => {
      clearTimeout(timeout)
      reject(new Error(event.message))
    }
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      clearTimeout(timeout)
      if (!data.ok) return reject(new Error(data.error))
      if (data.transcriptCards) data.transcriptCards.forEach((card, i) => deferTranscriptCardSearchText(card, data.threadedMessages[i]!.blocks))
      resolve(data)
    }
    if (message) worker.postMessage(message)
  })
}

const held: Reply[] = []
const opens: number[] = []
const jumps: number[] = []
function percentile(values: number[], fraction: number) {
  return values.length ? Number([...values].sort((a, b) => a - b)[Math.ceil(fraction * values.length) - 1]!.toFixed(2)) : null
}
function sample(stage: string) {
  const { rss, heapUsed } = process.memoryUsage()
  console.log(
    JSON.stringify({
      stage,
      mode,
      sessions: held.length,
      rssMiB: Math.round(rss / 1048576),
      heapMiB: Math.round(heapUsed / 1048576),
      rows: held.reduce((n, v) => n + (v.index?.count ?? v.transcriptCards.length), 0),
      residentCards: held.reduce((n, v) => n + v.transcriptCards.length, 0),
      packedBytes: held.reduce((n, v) => n + (v.index?.bytes ?? 0), 0),
      openMedianMs: percentile(opens, 0.5),
      pageP95Ms: percentile(jumps, 0.95),
    }),
  )
}
try {
  await request()
  for (let id = 0; id < count; id++) {
    const session = { provider: 'claude', sessionId: 'held-' + id }
    worker.postMessage({ kind: 'retain', session, retain: true })
    const start = performance.now()
    const reply = await request({ kind: 'detail', id, session, density: 'balanced', showToolCalls: true })
    opens.push(performance.now() - start)
    if (mode === 'full') assert.ok(reply.rawMessages?.length)
    else assert.ok(reply.index && reply.transcriptCards.length <= 64)
    held.push(reply)
    if ([1, 5, 10].includes(held.length)) sample('open')
  }
  await new Promise((resolve) => setTimeout(resolve, 1500))
  sample('idle')
  if (mode !== 'full') {
    for (let i = 0; i < 100; i++) {
      const id = i % held.length
      const index = held[id]!.index!
      const start = performance.now()
      const reply = await request({ kind: 'page', id, page: (i * 17) % index.pages })
      jumps.push(performance.now() - start)
      assert.equal(reply.transcriptCards[0]!.key, reply.threadedMessages[0]!.uuid)
      held[id] = { ...reply, index }
    }
    sample('jumps')
  }
} finally {
  worker.terminate()
}
