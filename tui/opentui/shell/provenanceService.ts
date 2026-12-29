import { pluginService } from '../pluginServices'
import type { PluginProvenanceService } from '../../../lib/plugins/provenance'

/** Read here and not through a daemon: the provenance index is local to the TUI. */
export const tuiProvenance: PluginProvenanceService = {
  async sessionFiles(session, signal) {
    signal?.throwIfAborted()
    return pluginService('provenance').sessionProvenanceSummary(session.provider, session.sessionId)
  },
  async blame(file, cwd, signal) {
    signal?.throwIfAborted()
    return pluginService('provenance').blameFileProvenance({ file, cwd })
  },
}
