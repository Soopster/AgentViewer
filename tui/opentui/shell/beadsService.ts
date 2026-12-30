import type { PluginBeadsService } from '../../../lib/plugins/beads'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
const native = async () => (await import('../../../lib/beads/service')).nativeBeads
const post = async <T>(cwd: string, body: Record<string, unknown>, signal?: AbortSignal) =>
  (
    await remoteJson<{ result: T }>('/api/beads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cwd, ...body }),
      signal,
    })
  ).result
export const tuiBeads: PluginBeadsService = {
  read: async (cwd, signal) =>
    isRemoteAttached()
      ? (await remoteJson<{ result: Awaited<ReturnType<PluginBeadsService['read']>> }>(`/api/beads?${new URLSearchParams({ cwd })}`, { signal })).result
      : (await native()).read(cwd, signal),
  apply: async (cwd, operation, signal) =>
    isRemoteAttached() ? post(cwd, { action: 'apply', operation }, signal) : (await native()).apply(cwd, operation, signal),
  dispatch: async (cwd, id, provider) => (isRemoteAttached() ? post(cwd, { action: 'dispatch', id, provider }) : (await native()).dispatch(cwd, id, provider)),
  coordinate: async (cwd, id, provider, session) =>
    isRemoteAttached() ? post(cwd, { action: 'coordinate', id, provider, session }) : (await native()).coordinate(cwd, id, provider, session),
  distill: async (cwd, id, name) => (isRemoteAttached() ? post(cwd, { action: 'distill', id, name }) : (await native()).distill(cwd, id, name)),
  checkGates: async (cwd) => (isRemoteAttached() ? post(cwd, { action: 'gates' }) : (await native()).checkGates(cwd)),
}
