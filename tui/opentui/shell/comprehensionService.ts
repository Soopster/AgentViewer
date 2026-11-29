import type { PluginComprehensionService } from '../../../lib/plugins/comprehension'

/** In process: the seen store and the index are local to the TUI. */
export const tuiComprehension: PluginComprehensionService = {
  async report(cwd, signal) {
    signal?.throwIfAborted()
    const { readComprehensionReport } = await import('../../../lib/comprehension/service')
    return readComprehensionReport(cwd ?? process.cwd())
  },
  async markRead(file) {
    const { markFileSeen } = await import('../../../lib/comprehension/service')
    await markFileSeen(file)
  },
}
