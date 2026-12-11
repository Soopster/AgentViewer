import type { readViewRuntimeActivity } from '../sessionActivity'
import { createSharedPoll, sharedJson } from './poll'

type RuntimeActivity = ReturnType<typeof readViewRuntimeActivity>
const registry = createSharedPoll(async () => {
  const result = await sharedJson('/api/sessions/running')
  if (!result.ok || !Array.isArray((result.body as RuntimeActivity | null)?.running)) {
    throw new Error('Could not read running sessions')
  }
  return result.body as RuntimeActivity
}, 2500, { maxMs: 5000, hiddenMs: 10_000 }, body => body.running.length > 0)

/** Sidebar, Spaces, plugin observers and transcript reattach share one registry poll. */
export const subscribeSessionsRunning = registry.subscribe
