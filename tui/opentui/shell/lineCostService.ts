import { pluginService } from '../pluginServices'
import type { PluginLineCostService } from '../../../lib/plugins/lineCost'

/** Read here and not through a daemon: the index and the repository are local to the TUI. */
export const tuiLineCost: PluginLineCostService = {
  async report(cwd, signal) {
    signal?.throwIfAborted()
    return pluginService('lineCost').readLineCostReport(cwd ?? process.cwd())
  },
  async file(file, cwd, signal) {
    signal?.throwIfAborted()
    return pluginService('lineCost').readFileLineCost(file, cwd)
  },
}
