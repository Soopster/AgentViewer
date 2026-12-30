import type { ModelResult, ModelRunsService } from '../../../lib/plugins/modelRuns'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'

export const tuiModelRuns: ModelRunsService = async (cwd, action, signal) =>
  isRemoteAttached()
    ? remoteJson<ModelResult>('/api/model-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...action, cwd }),
        signal,
      })
    : (await import('../../../lib/modelRuns/service')).modelRuns(cwd, action, signal)
