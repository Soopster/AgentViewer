import type { PluginLineCostService } from '../../../lib/plugins/lineCost'

/** In process: the index and the repository are local to the TUI. */
export const tuiLineCost: PluginLineCostService = {
  async report(cwd, signal) {
    signal?.throwIfAborted()
    const { readLineCostReport } = await import('../../../lib/lineCost/service')
    return readLineCostReport(cwd ?? process.cwd())
  },
  async file(file, cwd, signal) {
    signal?.throwIfAborted()
    const { readFileLineCost } = await import('../../../lib/lineCost/service')
    return readFileLineCost(file, cwd)
  },
}
