import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { durableTurn, recoverTurns } from '../lib/turnRecovery'

const target = { provider: 'codex' as const, providerInstanceId: 'work', sessionId: 'pending' }
const headers = { 'content-type': 'text/event-stream' }
const accepted = 'event: turn-accepted\r\ndata: {"sessionId":"pending"}\r\n\r\nevent: session\ndata: {"sessionId":"real"}\n\n'
const dispatch = () =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(accepted.slice(0, 9)))
        controller.enqueue(new TextEncoder().encode(accepted.slice(9)))
      },
    }),
    { headers },
  )
if (process.argv.includes('--crash')) {
  const response = await durableTurn(target, 'original', 'check Bearer abc.def', 1, async () => dispatch())
  const reader = response.body!.getReader()
  await reader.read()
  await reader.read()
  assert.deepEqual(await recoverTurns(), [])
  process.exit(17)
}
const dir = await mkdtemp(join(tmpdir(), 'brumby-recovery-'))
process.env.BRUMBY_RECOVERY_DIR = dir
try {
  const child = spawnSync(process.execPath, [...(process.versions.bun ? [] : ['--import', 'tsx']), process.argv[1], '--crash'], { encoding: 'utf8' })
  assert.equal(child.status, 17, child.stderr)
  const [row] = await recoverTurns()
  assert.equal(row.sessionId, 'real')
  assert.equal(row.providerInstanceId, 'work')
  assert.equal(row.message, 'check Bearer [redacted]')
  assert.equal(row.attachments, 1)
  assert.equal(row.accepted, true)
  const duplicate = () => durableTurn(target, 'original', 'check', 0, async () => assert.fail('duplicate dispatched'))
  assert.equal((await duplicate()).status, 409)
  assert.deepEqual(await recoverTurns(row.id), [])
  assert.equal((await duplicate()).status, 409)
  const done = async () => new Response(accepted, { headers })
  const others = await Promise.all([1, 2].map(() => durableTurn({ ...target, providerInstanceId: 'home' }, 'original', 'private draft', 0, done)))
  assert.deepEqual(others.map((r) => r.status).sort(), [200, 409])
  assert.equal(await others.find((r) => r.ok)!.text(), accepted)
  const error = 'event: error\ndata: {"error":"busy"}\n\n'
  const failed = await durableTurn(target, 'retry', 'private draft', 0, async () => new Response(error, { headers }))
  assert.equal(await failed.text(), error)
  assert.equal(await (await durableTurn(target, 'retry', 'private draft', 0, done)).text(), accepted)
  for (const name of await readdir(dir)) assert.doesNotMatch(await readFile(join(dir, name), 'utf8'), /private draft|abc.def/)
  const lost = await durableTurn(target, 'lost', 'investigate', 0, async () => new Response(accepted + error, { headers }))
  assert.equal(await lost.text(), accepted + error)
  assert.equal((await recoverTurns()).length, 1)
  console.log('Turn recovery passed: process exit, session promotion, duplicate race, account isolation, retry, redaction, dismissal')
} finally {
  await rm(dir, { force: true, recursive: true })
}
