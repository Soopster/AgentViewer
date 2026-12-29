import { pluginService } from '../pluginServices'
import type { HistoryRequest, HistoryResults, TimeMachineService } from '../../../lib/plugins/timeMachine'

export const tuiTimeMachine: TimeMachineService = <K extends keyof HistoryRequest>(cwd: string, action: K, input: HistoryRequest[K], signal?: AbortSignal) =>
  pluginService('timeMachine').timeMachine(cwd, action, input, signal) as Promise<HistoryResults[K]>
