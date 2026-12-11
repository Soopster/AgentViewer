// Runs one archive scan off the TUI's render thread.
import { scanArchive, scanStatus } from './scanner'
import type { ArchiveScanStatus } from './types'

declare const self: { onmessage: ((event: MessageEvent<{ full: boolean }>) => void) | null; postMessage: (status: ArchiveScanStatus) => void }

self.onmessage = (event) => {
  const timer = setInterval(() => self.postMessage(scanStatus()), 500)
  scanArchive({ full: event.data.full })
    .catch(() => {})
    .finally(() => {
      clearInterval(timer)
      self.postMessage(scanStatus())
    })
}
