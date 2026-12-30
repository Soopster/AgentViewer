import { pluginService } from '../pluginServices'
import type { PluginSpecKitService } from '../../../lib/plugins/specKit'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'

const query = (values: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => !!entry[1])).toString()

export const tuiSpecKit: PluginSpecKitService = {
  async read(cwd, session, signal) {
    signal?.throwIfAborted()
    if (isRemoteAttached()) return remoteJson(`/api/spec-kit?${query({ cwd, session })}`)
    return pluginService('specKit').readSpecKit(cwd, session, signal)
  },
  async artifact(cwd, path, signal) {
    signal?.throwIfAborted()
    if (isRemoteAttached()) return remoteJson(`/api/spec-kit?${query({ cwd, path })}`)
    return pluginService('specKit').readSpecArtifact(cwd, path, signal)
  },
  async act(cwd, action) {
    if (isRemoteAttached())
      return remoteJson('/api/spec-kit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, action }) })
    return pluginService('specKit').actSpecKit(cwd, action)
  },
  async teamPlan(cwd, feature) {
    if (isRemoteAttached()) return remoteJson(`/api/spec-kit?${query({ cwd, team: feature })}`)
    return pluginService('specKit').specTeamPlan(cwd, feature)
  },
}
