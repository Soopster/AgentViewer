// A run nobody is reading must not collect a reminder every cooldown for as long as it exists.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
// @ts-expect-error The app's type environment excludes Bun.
import { Database } from 'bun:sqlite'

const root = mkdtempSync(path.join(tmpdir(), 'coord-abandoned-'))
process.chdir(root)
const coord = await import('../lib/agentCoordination')
const lead = (await coord.createExternalProtocolRun({ prompt: 'x', provider: 'codex', baseCwd: root, participantName: 'lead', maxAgents: 2 })).participant
const worker = (await coord.joinExternalProtocolRun({ runId: lead.runId, provider: 'codex', cwd: root, participantName: 'w' })).participant
const task = (await coord.createExternalProtocolTask(lead, { title: 'one', detail: 'one' })).task!
await coord.claimExternalProtocolTask(worker, task.id)

const db = new Database(path.join(root, '.agent-viewer-data/agent-coordination/coordination.sqlite'))
db.exec('PRAGMA busy_timeout = 5000')
const reminders = () => (db.query("SELECT COUNT(*) AS n FROM protocol_messages WHERE body LIKE 'Supervision checkpoint:%'").get() as { n: number }).n
const pastCooldown = () => db.exec("UPDATE protocol_messages SET created_at = '2026-01-01T00:00:00.000Z' WHERE body LIKE 'Supervision checkpoint:%'")

await coord.runProtocolMaintenanceSweep()
assert.equal(reminders(), 1, 'the lead is told once')
for (let i = 0; i < 3; i++) { pastCooldown(); await coord.runProtocolMaintenanceSweep() }
assert.equal(reminders(), 1, 'an unread reminder is not repeated')
await coord.readExternalProtocolInbox(lead)
pastCooldown()
await coord.runProtocolMaintenanceSweep()
assert.equal(reminders(), 2, 'a lead that read the last one is told again')
db.close()
rmSync(root, { recursive: true, force: true })
console.log('coord abandoned run smoke passed')
process.exit(0)
