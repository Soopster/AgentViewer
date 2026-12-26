import assert from 'node:assert/strict'
import { GET } from '../app/api/sessions/running/route'
import { beginPiActivity, completePiActivity } from '../lib/piActivity'
import { registerProviderPendingTurnPayloadReader } from '../lib/sessionActivity'
import { clearRunningSession, setRunningSession } from '../lib/sessionRuntime'

const url = 'http://localhost/api/sessions/running'
const sessionId = 'activity-stream-smoke'
const abort = new AbortController()
const stream = await GET(new Request(`${url}?stream=1`, { signal: abort.signal }))
assert.match(stream.headers.get('Content-Type') ?? '', /^text\/event-stream/)
const reader = stream.body!.getReader()
const decode = new TextDecoder()
const read = async () => decode.decode((await reader.read()).value)
let piToken: string | undefined
try {
  const initial = await read()
  assert.match(initial, /event: runtime\ndata: \{"running":\[\]/)
  assert.match(initial, /event: activity\ndata: .*"stage":"idle"/)

  registerProviderPendingTurnPayloadReader('codex', {
    listPendingPrompts: () => [],
    listPendingPermissions: () => [{ id: 'fixture-approval' }],
  })
  setRunningSession(sessionId, { provider: 'codex', providerInstanceId: 'work', interrupt: async () => {} })
  piToken = beginPiActivity('fixture-pi', 'Starting Pi')
  const active = await read()
  assert.match(active, /"providerInstanceId":"work"/)
  assert.match(active, /"pendingPermissions":\[\{"id":"fixture-approval"\}\]/)
  assert.match(active, /event: activity\ndata: .*"headline":"Starting Pi"/)

  const json = await (await GET(new Request(url))).json()
  assert.equal(json.running[0].sessionId, sessionId, 'the old JSON read remains available')

  abort.abort()
  assert.equal((await reader.read()).done, true)
} finally {
  abort.abort()
  if (piToken) completePiActivity(piToken)
  clearRunningSession(sessionId)
}
console.log('Web session activity stream: runtime, qualified approvals, Pi updates, JSON compatibility, and abort passed')
