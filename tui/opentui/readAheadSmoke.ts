// Read-ahead (the session list's next session) must run as shipped, and follow the way the list is walked.
import assert from 'node:assert/strict'
import { runOverlaySettleEffect } from './app/effects/session'
import { prefetchesNextOnly } from './app/behavior'
import { NEXT_PREFETCH_DELAY_MS } from './app/timing'
import { sessionKey } from './app/sessionList'
import type { Session } from '../../lib/types'

assert.ok(prefetchesNextOnly(), 'read-ahead is off as shipped')
const sessions = ['a', 'b', 'c', 'd'].map((sessionId) => ({ sessionId, provider: 'claude', cwd: '/x', summary: '', lastModified: 1 }) as Session)
async function settle(index: number, { busy = false, left = false } = {}) {
  const asked: string[] = []
  const key = sessionKey(sessions[index]!)
  const stop = runOverlaySettleEffect({
    bootstrapped: true,
    committedSessionKey: key,
    sidebarSessionEntriesRef: { current: sessions },
    foregroundLoadInFlightRef: { current: busy },
    pendingForegroundLoadRef: { current: null },
    selectedSessionKeyRef: { current: left ? 'elsewhere' : key },
    prefetchSessionDetail: async (session) => {
      asked.push(session.sessionId)
    },
  })
  await new Promise((resolve) => setTimeout(resolve, NEXT_PREFETCH_DELAY_MS + 30))
  stop?.()
  return asked
}
assert.deepEqual(await settle(1), ['c'], 'the first session settled on did not make the one below ready')
assert.deepEqual(await settle(2), ['d'], 'moving down did not look down')
assert.deepEqual(await settle(1), ['a'], 'moving up did not look up')
assert.deepEqual(await settle(0), [], 'there is nothing above the first session')
assert.deepEqual(await settle(1, { busy: true }), [], 'read-ahead ran during an open')
assert.deepEqual(await settle(2, { left: true }), [], 'read-ahead ran for a session already left')
console.log('read-ahead smoke passed')
process.exit(0)
