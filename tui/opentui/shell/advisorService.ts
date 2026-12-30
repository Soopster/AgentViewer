import type { AdvisorService } from '../../../lib/plugins/advisor'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
// In process unless attached; the service (and the provider SDK it calls) loads on first use.
const native = () => import('../../../lib/advisor/panel').then((module) => module.nativeAdvisorPanel)
const post = async <T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> =>
  (await remoteJson<{ result: T }>('/api/advisor', { method: 'POST', signal, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))
    .result
export const tuiAdvisor: AdvisorService = {
  read: async (session, signal) =>
    isRemoteAttached()
      ? (
          await remoteJson<{ result: Awaited<ReturnType<AdvisorService['read']>> }>(
            `/api/advisor?${new URLSearchParams(session ? { ...(session.provider ? { provider: session.provider } : {}), sessionId: session.sessionId } : {})}`,
            { signal },
          )
        ).result
      : (await native()).read(session, signal),
  configure: async (change) => (isRemoteAttached() ? post({ action: 'configure', change }) : (await native()).configure(change)),
  resolve: async (id, accept) => (isRemoteAttached() ? post({ action: 'resolve', id, accept }) : (await native()).resolve(id, accept)),
  ask: async (input, signal) =>
    isRemoteAttached()
      ? post({ action: 'ask', cwd: input.cwd, question: input.question, provider: input.session?.provider, sessionId: input.session?.sessionId }, signal)
      : (await native()).ask(input, signal),
}
