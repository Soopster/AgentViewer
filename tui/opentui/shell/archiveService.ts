// The archive in the TUI: reports are read, and a scan derives hundreds of transcripts, out of the app.
import { pluginService } from '../pluginServices'
import type { ArchiveService, SessionExportService } from '../../../lib/plugins/archive'
import { requestArchiveScan, archiveScanStatus } from './archiveScanClient'

export const tuiArchive: ArchiveService = {
  async read(request, signal) {
    signal?.throwIfAborted()
    const { document, stale } = await pluginService('archive').report(request, signal)
    if (stale) requestArchiveScan(false)
    return { ...document, scan: archiveScanStatus(document.scan) }
  },
  insight: (request) => pluginService('archive').insight(request),
  async rescan(full) {
    requestArchiveScan(full === true)
  },
}

export const tuiSessionExport: SessionExportService = {
  async export(request, signal) {
    signal?.throwIfAborted()
    return pluginService('archive').exportSession(request, signal)
  },
}
