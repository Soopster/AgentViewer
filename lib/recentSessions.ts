// The newest sessions of every account, for whoever addresses one by name. Reading them must not load what sends a turn.
import type { Session } from './types'

const MAX_PER_INSTANCE = 30

export async function listRecentSessions(): Promise<Session[]> {
  // On demand: Claude's integrated MCP server imports messaging while the provider modules are still being wired up.
  const [{ listViewSessions }, { listProviderInstances }] = await Promise.all([import('./sessionReads'), import('./providerInstances')])
  // The built-in ACP transports mirror native sessions; match the unified catalog's discovery policy.
  const instances = (await listProviderInstances()).filter((instance) => instance.provider !== 'claude-acp' && instance.provider !== 'codex-acp')
  const results = await Promise.allSettled(
    instances.map((instance) => listViewSessions({ provider: instance.provider, providerInstanceId: instance.id, limit: MAX_PER_INSTANCE, offset: 0 })),
  )
  return results.flatMap((result, index) =>
    result.status === 'fulfilled'
      ? result.value.map((session) => ({ ...session, provider: instances[index].provider, providerInstanceId: instances[index].id }))
      : [],
  )
}
