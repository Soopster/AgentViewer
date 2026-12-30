import { freezeActivitySessions } from '@/lib/plugins/applicationHost'
import { pluginRuntimeRefs } from '@/lib/plugins/runtimeActivity'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import type { PluginActivitySnapshot } from '@/lib/plugins/application'
import type { Session } from '@/lib/types'

// The runtime sends activity changes more often than the catalog changes.
// Keep only the latest ordering, scoped to this immutable catalog revision.
export function createActivityCatalog(sessions: readonly Session[]) {
  const rows = sessions.map((session) => ({
    key: sessionIdentityKey(session),
    title: session.customTitle || session.summary || session.firstPrompt || session.sessionId,
    cwd: session.cwd ?? null,
    target: { provider: session.provider ?? 'claude', providerInstanceId: session.providerInstanceId, sessionId: session.sessionId },
  }))
  let previous: string | undefined
  let ordered: PluginActivitySnapshot['sessions']
  return {
    rows,
    activityRows(runtime: unknown) {
      const refs = pluginRuntimeRefs(runtime)
      const signature = JSON.stringify([...refs])
      if (signature !== previous) {
        // Runtime-only sessions stay openable. The listing supplies titles
        // for known sessions without changing their position in the registry.
        const merged = new Map<string, PluginActivitySnapshot['sessions'][number]>()
        for (const [key, target] of refs) merged.set(key, { key, title: '', target })
        for (const row of rows) merged.set(row.key, row)
        ordered = freezeActivitySessions([...merged.values()])
        previous = signature
      }
      return ordered
    },
  }
}
