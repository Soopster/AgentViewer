import { stat } from 'node:fs/promises'

/**
 * Other Codex processes don't publish notifications to our app-server.
 * Use the SDK-provided path only as a change signal. The SDK still supplies
 * every message. If metadata is unavailable, fall back to an ordinary read.
 */
export function codexTranscriptRefresh(resolvePath: () => Promise<string | null>) {
  let path: string | null = null
  let stamp: string | undefined
  let checkedAt = 0
  return async (now = Date.now()): Promise<boolean> => {
    try {
      path ??= await resolvePath()
      if (!path) return true
      const file = await stat(/* turbopackIgnore: true */ path)
      const next = `${file.ino}:${file.size}:${file.mtimeMs}:${file.ctimeMs}`
      // Recheck once after connecting to cover a write racing the initial
      // read. Keep a periodic SDK backstop for changes invisible to stat.
      if (stamp === next && now - checkedAt < 30_000) return false
      checkedAt = now
      stamp = next
      return true
    } catch {
      path = null
      stamp = undefined
      return true
    }
  }
}
