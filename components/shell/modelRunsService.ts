import type { ModelRunsService } from '../../lib/plugins/modelRuns'

export const webModelRuns: ModelRunsService = async (cwd, action, signal) => {
  const response = await fetch('/api/model-runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...action, cwd }),
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Model run failed')
  return data
}
