import assert from 'node:assert/strict'
import type { ObservedTranscript } from '../../lib/plugins/observedTranscripts'
import type { ThreadedMessage } from '../../lib/threading'
import { taskActivities } from '../../plugins/dynamic-island/taskActivities'
import { sendTaskSnapshot } from '../../plugins/dynamic-island/tui/taskTransfer'

const worker = new Worker(new URL('../../plugins/dynamic-island/tui/taskWorker.ts', import.meta.url), { type: 'module' })
let previous: readonly ObservedTranscript[] = []
async function check(current: ObservedTranscript[], expectedCopies: number) {
  let copies = 0
  const reply = new Promise((resolve, reject) => {
    worker.onmessage = event => resolve(event.data)
    worker.onerror = reject
  })
  await sendTaskSnapshot(current, previous, message => {
    if (message.kind === 'batch') {
      assert(message.messages.length <= 256)
      copies += message.messages.length
    }
    worker.postMessage(message)
  }, () => false)
  assert.equal(copies, expectedCopies)
  assert.deepEqual(await reply, { items: taskActivities(current) })
  previous = current
}

const task = (uuid: string, subtype: string): ThreadedMessage => ({
  role: 'system', uuid, provider: 'claude', blocks: [{ type: 'claude_system', payload: {
    type: 'system', subtype, task_id: 'background', description: 'Build', ...(subtype === 'task_notification' ? { status: 'completed' } : {}),
  } }],
} as unknown as ThreadedMessage)
const first = {
  owner: 'reader', target: { provider: 'claude' as const, sessionId: 'first' },
  persisted: Array.from({ length: 600 }, (_, i) => task(String(i), 'task_started')), live: { messages: [] },
}
const second = { ...first, owner: 'split', target: { ...first.target, sessionId: 'second' }, persisted: first.persisted.slice(0, 1) }
try {
  assert.equal(taskActivities([first, second]).length, 2)
  let stopped = false
  let batches = 0
  setImmediate(() => { stopped = true })
  await sendTaskSnapshot([first], [], message => {
    assert.notEqual(message.kind, 'finish')
    if (message.kind === 'batch') batches++
    worker.postMessage(message)
  }, () => stopped)
  assert.equal(batches, 1, 'a cancelled transfer yields before the second batch')
  await check([first, second], 601)
  await check([second, first], 0)
  await check([{ ...first, live: { messages: [task('done', 'task_notification')] } }], 1)
  await check([{ ...first, persisted: [] }], 0)
  const bash: ThreadedMessage = { uuid: 'cmd', role: 'assistant', provider: 'claude', blocks: [
    { type: 'tool_thread', toolUse: { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'build' } },
      result: { type: 'tool_result', tool_use_id: 't', content: 'Running in background with ID: job-1' } },
  ] }
  const text: ThreadedMessage = { uuid: 'replace', role: 'assistant', provider: 'claude', blocks: [{ type: 'text', text: 'unused'.repeat(20000) }] }
  const history = [text, task('end', 'task_notification'), bash]
  const pane = { ...first, persisted: history }
  await sendTaskSnapshot([pane], [], message => {
    if (message.kind === 'batch') assert.ok(JSON.stringify(message).length < 1500, 'unrelated text crossed the worker boundary')
  }, () => false)
  let projected = 0
  await sendTaskSnapshot([{ ...pane, get persisted(): never { throw Error('opened full history') },
    taskSnapshot: [bash] }], [], message => {
    if (message.kind === 'batch') projected += message.messages.length
  }, () => false)
  assert.equal(projected, 1)
  await check([pane], 3)
  await check([{ ...pane, live: { messages: [task('replace', 'task_started')] } }], 1)
  await check([], 0)
  console.log('Activity worker batches, history reuse, pane order, live updates and empty reset passed')
} finally {
  worker.terminate()
}
