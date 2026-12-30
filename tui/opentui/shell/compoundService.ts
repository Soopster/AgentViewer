import { pluginService } from '../pluginServices'
import type { PluginCompoundService } from '../../../lib/plugins/compound'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'

const query = (values: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => !!entry[1])).toString()

export const tuiCompound: PluginCompoundService = {
  async read(cwd, session, signal) {
    signal?.throwIfAborted()
    if (isRemoteAttached()) return remoteJson(`/api/compound?${query({ cwd, session })}`)
    return pluginService('compound').readCompound(cwd, session, signal)
  },
  async artifact(cwd, path, signal) {
    signal?.throwIfAborted()
    if (isRemoteAttached()) return remoteJson(`/api/compound?${query({ cwd, path })}`)
    return pluginService('compound').readCompoundArtifact(cwd, path, signal)
  },
  async act(cwd, action) {
    if (isRemoteAttached())
      return remoteJson('/api/compound', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, action }) })
    return pluginService('compound').actCompound(cwd, action)
  },
  async teamPlan(cwd, plan) {
    if (isRemoteAttached()) return remoteJson(`/api/compound?${query({ cwd, team: plan })}`)
    return pluginService('compound').compoundTeamPlan(cwd, plan)
  },
}
