// The archive in the TUI: reports are read in process; a scan runs in its own
// worker so deriving hundreds of transcripts never holds the render thread.
import type { ArchiveService, SessionExportService } from '../../../lib/plugins/archive'
import { requestArchiveScan, archiveScanStatus } from './archiveScanClient'

export const tuiArchive: ArchiveService = {
  async read(request, signal) {
    signal?.throwIfAborted()
    const { readArchiveReport } = await import('../../../lib/archive/service')
    const document = await readArchiveReport(request, { scan: () => requestArchiveScan(false) })
    return { ...document, scan: archiveScanStatus(document.scan) }
  },
  async insight(request) {
    const { generateArchiveInsight } = await import('../../../lib/archive/service')
    return generateArchiveInsight(request)
  },
  async rescan(full) { requestArchiveScan(full === true) },
}

export const tuiSessionExport: SessionExportService = {
  async export(request, signal) {
    signal?.throwIfAborted()
    const { exportSession } = await import('../../../lib/archive/export')
    return exportSession(request)
  },
}
