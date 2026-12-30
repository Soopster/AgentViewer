// Runs one Code Graph sync off the render thread. A cold index of a large repository parses thousands of files and
// peaks well above the TUI's own footprint, so the client starts this worker per sync and terminates it afterwards.
import { syncCodeGraph } from './index'

type SyncRequest = { id: number; cwd: string; force: boolean }
type SyncResponse = { id: number; ok: true; parsed: number; removed: number; durationMs: number } | { id: number; ok: false; error: string }
declare const self: { onmessage: ((event: MessageEvent<SyncRequest>) => void) | null; postMessage: (message: SyncResponse) => void }

self.onmessage = (event) => {
  const { id, cwd, force } = event.data
  syncCodeGraph(cwd, { force }).then(
    (result) => self.postMessage({ id, ok: true, parsed: result.parsed, removed: result.removed, durationMs: result.durationMs }),
    (error) => self.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) }),
  )
}
