import type { CorrectionsService, CorrectionsSnapshot } from '../../../lib/corrections/types'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
const native = async () => (await import('../../../lib/corrections/service')).nativeCorrections.service
const post = (cwd: string, body: Record<string, unknown>, signal?: AbortSignal) => remoteJson<{ result: CorrectionsSnapshot }>('/api/corrections', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, ...body }), signal }).then(json => json.result)
export const tuiCorrections: CorrectionsService = {
  read: async (cwd, signal) => isRemoteAttached() ? (await remoteJson<{ result: CorrectionsSnapshot }>(`/api/corrections?${new URLSearchParams({ cwd })}`, { signal })).result : (await native()).read(cwd, signal),
  mutate: async (cwd, operation, signal) => isRemoteAttached() ? post(cwd, { operation }, signal) : (await native()).mutate(cwd, operation, signal),
  mine: async (cwd, signal) => isRemoteAttached() ? post(cwd, { action: 'mine' }, signal) : (await native()).mine(cwd, signal),
}
