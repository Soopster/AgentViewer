// What Brumby itself keeps about a session. A new per-session store adds its removal here.
import type { AgentProvider, ProviderInstanceId } from './types'

/** Runs after the provider has deleted the session, so a store that fails is logged and the rest still go. */
export async function removeSessionLocalData(provider: AgentProvider, sessionId: string, providerInstanceId?: ProviderInstanceId): Promise<void> {
  const target = { provider, sessionId, providerInstanceId }
  const removals: Record<string, () => Promise<unknown>> = {
    bookmarks: async () => (await import('./messageBookmarks')).removeSessionBookmarks(provider, sessionId),
    'bridge messages': async () => (await import('./bridgeMessages')).clearBridgeMessagesForSession(provider, sessionId, providerInstanceId),
    // A goal or a watch left behind would go on sending turns to a session that is gone.
    goal: async () => (await import('./sessionGoalStore')).removeSessionGoal(target),
    'pull request watch': async () => {
      const { findPrWatch, stopPrWatch } = await import('./github/watchStore')
      if (findPrWatch(target)) stopPrWatch(target)
    },
    recap: async () => (await import('./sessionRecapStore')).removeSessionRecap(target),
    'inbox state': async () => (await import('./sessionInbox')).removeSessionInboxState(provider, sessionId, providerInstanceId),
  }
  await Promise.all(
    Object.entries(removals).map(async ([name, remove]) => {
      try {
        await remove()
      } catch (error) {
        console.error(`[session-delete] Failed to remove ${name}:`, error)
      }
    }),
  )
}
