// The sidecar's timer reads runs only for a connected client, and still tells it about a change.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = mkdtempSync(path.join(tmpdir(), 'ahp-poll-'))
process.chdir(root)
const coord = await import('../lib/agentCoordination')
const { CoordinatorAhpHost } = await import('../lib/ahpHost')
const host = new CoordinatorAhpHost()
let refreshes = 0
const refresh = host.refresh.bind(host)
host.refresh = () => {
  refreshes += 1
  return refresh()
}
const start = (prompt: string) => coord.createExternalProtocolRun({ prompt, provider: 'codex', baseCwd: root, participantName: 'lead', maxAgents: 1 })

await start('before anyone connected')
await host.poll()
assert.equal(refreshes, 0, 'nobody is connected')

const connection = host.createConnection(() => {})
await host.poll()
assert.equal(refreshes, 1, 'a client is connected')
await host.poll()
assert.equal(refreshes, 1, 'nothing was written since')
const seen = host.currentState().runs.length
await start('written by this process')
await host.poll()
assert.equal(refreshes, 2, 'a write is noticed')
assert.equal(host.currentState().runs.length, seen + 1)

const other = spawnSync(
  'bun',
  [
    '-e',
    `
  const { Database } = require('bun:sqlite')
  const db = new Database('.brumby-data/agent-coordination/coordination.sqlite')
  db.exec("PRAGMA busy_timeout = 5000; UPDATE protocol_runs SET prompt = 'written by another process'")`,
  ],
  { cwd: root },
)
assert.equal(other.status, 0, other.stderr.toString())
await host.poll()
assert.equal(refreshes, 3, "another process's write is noticed")
connection.close()
host.close()
rmSync(root, { recursive: true, force: true })
console.log('AHP poll smoke passed')
process.exit(0)
