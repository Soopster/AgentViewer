import type { TimeMachineService } from '../../../lib/plugins/timeMachine'

export const tuiTimeMachine: TimeMachineService = async (cwd, action, input, signal) =>
  (await import('../../../lib/timeMachine')).timeMachine(cwd, action, input, signal)
