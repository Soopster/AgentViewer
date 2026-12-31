import type { AgentProvider, Session, SessionModelInfo } from '../../lib/types'

type Metadata = Pick<typeof import('../../lib/tui/service'), 'readTuiSessionMetadata'>

// A new chat has no thread yet. Discover its provider catalog only on /model.
export async function chatModels(
  service: Metadata,
  session: Session | undefined,
  target: { provider: AgentProvider; providerInstanceId?: string; cwd?: string },
) {
  if (session) return service.readTuiSessionMetadata(session)
  const { isRemoteAttached } = await import('../../lib/tui/remote')
  if (isRemoteAttached()) return { models: [], currentModel: null }
  const { readCoordinatorCapabilities } = await import('../../lib/coordinatorCapabilities')
  const { models } = await readCoordinatorCapabilities(target.provider, target.cwd, target.providerInstanceId)
  return { models, currentModel: null }
}

export function resolveChatModel(models: SessionModelInfo[], requested: string, provider: AgentProvider) {
  const name = requested.toLowerCase()
  const exact = models.find((m) => m.value.toLowerCase() === name || m.displayName?.toLowerCase() === name)
  if (exact) return exact.value
  if (provider === 'claude') return requested
  const matches = models.filter((m) => m.value.toLowerCase().includes(name) || m.displayName?.toLowerCase().includes(name))
  if (matches.length === 1) return matches[0]!.value
  if (matches.length > 1) throw Error('Several models match · use /model to choose')
  if (!models.length) return requested
  throw Error('No model matches ' + requested + ' · use /model to choose')
}
