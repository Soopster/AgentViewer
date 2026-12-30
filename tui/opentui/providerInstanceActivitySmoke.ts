import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

process.chdir(mkdtempSync(path.join(tmpdir(), 'provider-instance-activity-')))
mkdirSync('.brumby-data')
writeFileSync(
  '.brumby-data/provider-instances.json',
  JSON.stringify({ version: 1, instances: [{ id: 'work', provider: 'codex', displayName: 'Work', environment: {} }] }),
)
const { withProviderInstance } = await import('../../lib/providerInstances')
const { setRunningSession, clearRunningSession, listRunningSessionRefs, setWaitingSession, clearWaitingSession, listWaitingSessions } =
  await import('../../lib/sessionRuntime')
const { postBrumbyAttention, dismissBrumbyAttention } = await import('../../lib/brumbyAttention')
const { readViewRuntimeActivity } = await import('../../lib/sessionActivity')
const id = 'instance-tagged-running'
let noteId = ''
try {
  await withProviderInstance('work', 'codex', async () => {
    setRunningSession(id, { provider: 'codex', interrupt: async () => {} })
    setWaitingSession({
      sessionId: id,
      provider: 'codex',
      backgroundTasks: [{ id: 'task', type: 'agent', status: 'running', description: 'Fixture' }],
      sessionCrons: [],
    })
    const note = postBrumbyAttention({ sessionId: id, provider: 'codex', title: 'Scoped attention' })
    noteId = note.id
    assert.equal(note.providerInstanceId, 'work')
  })
  const activity = readViewRuntimeActivity()
  assert.equal(
    activity.running.find((entry) => entry.sessionId === id)?.providerInstanceId,
    'work',
    'registry reads retain the identity captured at turn start',
  )
  assert.equal(activity.waiting.find((entry) => entry.sessionId === id)?.providerInstanceId, 'work')
  assert.equal(activity.attention.find((entry) => entry.id === noteId)?.providerInstanceId, 'work')
  setWaitingSession({
    sessionId: id,
    provider: 'codex',
    backgroundTasks: [{ id: 'task', type: 'agent', status: 'running', description: 'Updated outside the request context' }],
    sessionCrons: [],
  })
  assert.equal(listWaitingSessions().find((entry) => entry.sessionId === id)?.providerInstanceId, 'work', 'background observations inherit their running owner')
  assert.equal(listWaitingSessions().filter((entry) => entry.sessionId === id).length, 1, 'the observation updates the existing waiting entry')
  const startedAt = Date.now()
  setRunningSession('default-running', { provider: 'codex', startedAt, interrupt: async () => {} })
  assert.deepEqual(
    listRunningSessionRefs().find((entry) => entry.sessionId === 'default-running'),
    { sessionId: 'default-running', provider: 'codex', startedAt },
    'the default runtime omits the provider instance ID',
  )
} finally {
  clearRunningSession(id)
  clearRunningSession('default-running')
  clearWaitingSession(id)
  if (noteId) dismissBrumbyAttention(noteId)
}
console.log('Provider instance activity passed: running, waiting and attention metadata retain configured owners; defaults remain compatible')
