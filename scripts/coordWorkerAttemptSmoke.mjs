import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { processAlive, workerRecordPath } from '../bin/brumby-coord-state.mjs'

const root = await mkdtemp(path.join(tmpdir(), 'coord-worker-attempt-'))
const identity = path.join(root, 'identity.json')
const count = path.join(root, 'count')
const mode = path.join(root, 'mode')
await writeFile(count, '0')
await writeFile(mode, 'hang')
const provider = path.join(root, 'provider.mjs')
await writeFile(
  provider,
  `#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
const count = ${JSON.stringify(count)}
writeFileSync(count, String(Number(readFileSync(count, 'utf8')) + 1))
const mode = readFileSync(${JSON.stringify(mode)}, 'utf8')
if (mode === 'silent') process.exit(0)
console.log(JSON.stringify({ type: 'thread.started', thread_id: 'retained-native-session' }))
if (mode === 'hang') setInterval(() => {}, 1000)
`,
)
await chmod(provider, 0o700)
const actions = []
const daemon = createServer(async (request, response) => {
  let raw = ''
  for await (const chunk of request) raw += chunk
  const body = JSON.parse(raw)
  actions.push(body.action)
  response.setHeader('Content-Type', 'application/json')
  const snapshot = { run: { id: 'attempt-run', status: 'running' }, agents: [], tasks: [], locks: [], messages: [], events: [] }
  response.end(
    JSON.stringify(
      body.action === 'join_run' || body.action === 'resume'
        ? {
            participant: { runId: 'attempt-run', agentId: 'worker', name: 'worker', role: 'teammate', token: 'fixture-token', provider: 'codex', cwd: root },
            snapshot,
          }
        : { snapshot, actionable: { myTask: { id: 'owned-task', status: 'in_progress', planState: 'approved' }, inboxCount: 0 }, cursor: 'cursor' },
    ),
  )
})
daemon.listen(0, '127.0.0.1')
await once(daemon, 'listening')
const attach = `http://127.0.0.1:${daemon.address().port}`
const worker = fileURLToPath(new URL('../bin/brumby-coord-worker.mjs', import.meta.url))
const admin = fileURLToPath(new URL('../bin/brumby-coord-admin.mjs', import.meta.url))
const env = { ...process.env, CODEX_PATH: provider, BRUMBY_COORD_HOME: path.join(root, 'home'), BRUMBY_COORD_TRANSPORT: 'http' }
process.env.BRUMBY_COORD_HOME = env.BRUMBY_COORD_HOME
const children = []
const launch = (args, entry = worker) => {
  const child = spawn(process.execPath, [entry, ...args], { env, cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
  children.push(child)
  return child
}
const exited = (child) => new Promise((resolve) => child.once('exit', (code) => resolve(code)))
const until = async (check) => {
  for (let i = 0; i < 500; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail('worker attempt did not reach expected state')
}
let providerPid
try {
  const initial = launch(['--join', 'attempt-run', '--name', 'worker', '--shared', '--identity', identity, '--attach', attach])
  await until(async () => {
    try {
      const state = JSON.parse(await readFile(identity, 'utf8'))
      providerPid = state.providerAttempt?.pid
      return providerPid && state.providerSessionId === 'retained-native-session'
    } catch {
      return false
    }
  })
  const original = JSON.parse(await readFile(identity, 'utf8')).providerAttempt
  const stopped = exited(initial)
  initial.kill('SIGKILL')
  await stopped
  assert.equal(processAlive(providerPid), true, 'crashed supervisor leaves its detached provider observable')
  for (const args of [[], ['--provider', 'claude'], ['--reconcile-attempt', original.id]]) {
    const rejected = launch(['--identity', identity, '--attach', attach, ...args])
    assert.equal(await exited(rejected), 1)
    assert.equal(await readFile(count, 'utf8'), '1', 'restart may not start a second provider while the old child lives')
  }
  for (const args of [[], ['--reconcile-attempt', original.id]]) {
    const rejected = launch(['restart', identity, ...args], admin)
    assert.equal(await exited(rejected), 1, 'admin restart must reject an orphaned live provider before launching a supervisor')
    assert.equal(await readFile(count, 'utf8'), '1')
  }
  process.kill(providerPid, 'SIGKILL')
  await until(() => !processAlive(providerPid))
  const stale = launch(['--identity', identity, '--attach', attach, '--reconcile-attempt', 'stale-pin'])
  assert.equal(await exited(stale), 1)
  await writeFile(mode, 'finish')
  const recovered = launch(['--identity', identity, '--attach', attach, '--reconcile-attempt', original.id, '--once'])
  assert.equal(await exited(recovered), 0)
  assert.equal(await readFile(count, 'utf8'), '2', 'exact explicit reconciliation permits one provider turn')
  const record = JSON.parse(await readFile(workerRecordPath(identity), 'utf8'))
  assert.equal(record.providerAttempts.find((attempt) => attempt.id === original.id).state, 'reconciled')
  assert.equal(record.providerAttempt.state, 'closed')
  assert.equal(record.providerAttempt.sessionId, 'retained-native-session')
  assert.equal(record.providerAttempt.providerInstanceId, null, 'unobserved provider account remains unknown')
  assert.ok(record.providerAttempts.length <= 10)
  actions.length = 0
  await writeFile(mode, 'silent')
  const silent = launch(['--identity', identity, '--attach', attach])
  assert.equal(await exited(silent), 1)
  const silentRecord = JSON.parse(await readFile(workerRecordPath(identity), 'utf8'))
  assert.equal(silentRecord.status, 'needs_recovery')
  assert.equal(silentRecord.providerAttempt.state, 'uncertain')
  assert.equal(silentRecord.providerAttempt.exitCode, 0)
  assert.equal(silentRecord.providerAttempt.failureClass, 'provider_evidence_missing')
  assert.equal(silentRecord.providerAttempt.sessionId, 'retained-native-session')
  assert.ok(!actions.includes('handoff_task') && !actions.includes('leave_run'), 'uncertain output retains ownership')
  const rejected = launch(['--identity', identity, '--attach', attach])
  assert.equal(await exited(rejected), 1)
  assert.equal(await readFile(count, 'utf8'), '3', 'silent success must never trigger an automatic replay')
  console.log(
    'Worker attempts passed: killed supervisor retains a live detached child; default/provider-change/pinned restarts refuse duplicates, stale pins reject, exact post-stop reconciliation starts one turn and preserves history/session.',
  )
} finally {
  for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  if (providerPid && processAlive(providerPid))
    try {
      process.kill(providerPid, 'SIGKILL')
    } catch {}
  daemon.close()
}
