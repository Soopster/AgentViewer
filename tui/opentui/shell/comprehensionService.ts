import { pluginService } from '../pluginServices'
import type { PluginComprehensionService } from '../../../lib/plugins/comprehension'

/** Read here and not through a daemon: the seen store and the index are local to the TUI. */
export const tuiComprehension: PluginComprehensionService = {
  async report(cwd, signal) {
    signal?.throwIfAborted()
    return pluginService('comprehension').readComprehensionReport(cwd ?? process.cwd())
  },
  async markRead(file) {
    await pluginService('comprehension').markFileSeen(file)
  },
}
