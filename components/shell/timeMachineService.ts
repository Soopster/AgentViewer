import type { TimeMachineService } from '../../lib/plugins/timeMachine'

export const webTimeMachine: TimeMachineService = async (cwd, action, input, signal) => {
  const res = await fetch('/api/time-machine', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cwd, action, input }),
    signal,
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'Time Machine unavailable')
  return data.result
}
