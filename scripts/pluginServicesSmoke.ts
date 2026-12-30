// The contract every plugin service is called through (docs/notes/plugin-architecture.md): answers, errors, cancelling,
// what waits for what, a worker that dies, and one that is let go of when idle.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createPluginServices, type ServiceWorker } from '../lib/plugins/services/client'
import type { ServiceReply, ServiceRequest } from '../lib/plugins/services/host'

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
let started = 0,
  ended = 0
let worker!: ServiceWorker
let asked: ServiceRequest[] = []
const service = createPluginServices(() => {
  started++
  worker = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => {
      asked.push(message as ServiceRequest)
    },
    terminate: () => {
      ended++
    },
    ref() {},
    unref() {},
  }
  return worker
}, 30)
const call = (at: number) => {
  const request = asked[at]
  assert(request && 'service' in request)
  return request
}
const reply = (answer: ServiceReply) => worker.onmessage!({ data: answer } as MessageEvent)

const plans = service('pstack')
assert.equal((plans as unknown as { then?: unknown }).then, undefined, 'returned from an async function it would be called as a promise')

const first = plans.readPstack('/a')
assert.deepEqual(call(0), { id: call(0).id, service: 'pstack', method: 'readPstack', args: ['/a'] })
reply({ id: call(0).id, value: 'answer' })
assert.equal(await first, 'answer')

const refused = plans.readPstack('/b')
reply({ id: call(1).id, error: { name: 'StaleError', message: 'changed', code: 409 } })
await assert.rejects(refused, (error: Error & { code?: number }) => error.name === 'StaleError' && error.message === 'changed' && error.code === 409)

// Cancellable reads of one method go one at a time, and one nobody wants any more is never asked.
asked = []
const controllers = [new AbortController(), new AbortController(), new AbortController()]
const reads = controllers.map((controller, at) => service('mattSkills').readMattSkills(`/${at}`, controller.signal))
const slow = plans.savePstackRole('/a', 'role', 'line')
assert.deepEqual(
  asked.map((each) => 'args' in each && each.args[0]),
  ['/0', '/a'],
  'a read was not queued, or a write waited for one',
)
assert.deepEqual(call(0).args[1], { $abortSignal: true })
controllers[1]!.abort(new Error('scrolled past'))
await assert.rejects(reads[1]!, /scrolled past/)
controllers[0]!.abort(new Error('left'))
await assert.rejects(reads[0]!, /left/)
assert.deepEqual(asked.at(-1), { id: call(0).id, abort: true }, 'the worker was not told')
reply({ id: call(0).id, error: { name: 'AbortError', message: '' } })
const last = call(3)
assert.equal(last.args[0], '/2')
reply({ id: last.id, value: 2 })
assert.equal(await reads[2], 2)

// A worker that dies fails what it was doing, and the next call has another.
worker.onerror!({ message: 'gone', preventDefault() {} } as ErrorEvent)
await assert.rejects(slow, /gone/)
asked = []
const again = plans.readPstack('/c')
assert.equal(started, 2)
reply({ id: call(0).id, value: 3 })
assert.equal(await again, 3)
const before = ended
await new Promise((resolve) => setTimeout(resolve, 60))
assert.equal(ended, before + 1, 'an idle worker was kept')
await tick()

// The terminal's binding, with the real services.
const { pluginService } = await import('../tui/opentui/pluginServices')
assert(await pluginService('mattSkills').readMattSkills(process.cwd()))
await assert.rejects(pluginService('panels').act({ panel: 'language', action: 'nope' } as never), /Unknown action/)

// The web's, as a process of its own, under both runtimes: the server is Node, and a smoke that imports a route is Bun.
// The timer is the server: the process does not keep its caller alive.
const webCall =
  "setTimeout(() => {}, 25_000); import('./lib/plugins/services/web').then(async ({ pluginService }) => { const answer = await pluginService('mattSkills').readMattSkills(process.cwd()); console.log(answer ? 'answered' : 'nothing'); process.exit(0) })"
for (const [program, args] of [
  ['bun', ['-e', webCall]],
  ['node', ['--import', 'tsx', '-e', webCall]],
] as const) {
  const { stdout, stderr } = spawnSync(program, args, { encoding: 'utf8', timeout: 30_000 })
  assert.match(stdout, /answered/, `${program}: ${stderr}`)
}
console.log('plugin services: PASS')
process.exit(0)
