// The editor and Analytics each start a worker, an engine with a heap of its own. Closing the panel must end it:
// nothing on screen shows one left behind, and it stays for the life of the app.
import assert from 'node:assert/strict'
import { WORKER_IDLE_MS } from '../../lib/idleWorker'

const live = new Set<FakeWorker>()
class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror = null
  constructor(readonly url: string | URL) {
    live.add(this)
  }
  postMessage(data: { id: number; type?: string }) {
    if (String(this.url).includes('analytics')) queueMicrotask(() => this.onmessage?.({ data: { id: data.id, ok: true, analytics: {} } } as MessageEvent))
  }
  unref() {}
  terminate() {
    live.delete(this)
  }
}
Object.assign(globalThis, { Worker: FakeWorker })
const { attachEditorHighlightBuffer } = await import('../../plugins/editor/tui/editorHighlightWorkerClient')
const { computeAnalyticsAsync } = await import('../../plugins/analytics/tui/analyticsWorkerClient')
const idle = () => new Promise((resolve) => setTimeout(resolve, WORKER_IDLE_MS + 200))
const attach = (id: number) =>
  attachEditorHighlightBuffer(
    id,
    () => {},
    () => {},
  )!

const first = attach(1)
const second = attach(2)
first.detach()
await computeAnalyticsAsync(null)
assert.equal(live.size, 2)
await idle()
assert.equal(live.size, 1, "the analytics worker outlived its answer, or the editor's was stopped with a file open")
second.detach()
const third = attach(3) // another file opened straight after
await idle()
assert.equal(live.size, 1, 'the highlighter was stopped under an open file')
third.detach()
await idle()
assert.equal(live.size, 0, 'the highlighter outlived the editor')
attach(4)
assert.equal(live.size, 1, 'the editor could not start its highlighter again')
console.log('Panel workers smoke passed (editor highlighter, analytics)')
process.exit(0)
