import type { HistoryView } from '../../lib/earlierHistory'
import { fileURLToPath } from 'node:url'
import { readPluginSettings, type PluginSettings } from '../../lib/plugins/enablement'
import { isRemoteAttached } from '../../lib/tui/remote'
import type { CompiledDisplay, PageQuery } from './transcriptPages'

export type CompileRequest = { earlier: HistoryView | undefined; settings: PluginSettings; query: PageQuery }
type Child = { send(value: CompileRequest): void; kill(): void }
type Options = {
  env: NodeJS.ProcessEnv
  stdin: 'ignore'
  stdout: 'ignore'
  stderr: 'ignore'
  ipc: (value: { document?: CompiledDisplay }) => void
  onExit: () => void
}
const runtime = (globalThis as unknown as { Bun?: { spawn(cmd: string[], options: Options): Child } }).Bun

// TranscriptPages serializes cold builds. Reuse a single compiler across
// the burst caused by opening a layout, then release its entire address space.
let child: Child | undefined
let idle: ReturnType<typeof setTimeout> | undefined
let complete: ((document?: CompiledDisplay) => void) | undefined
function stop() {
  clearTimeout(idle)
  const previous = child
  child = undefined
  try {
    previous?.kill()
  } catch {
    /* Already exited. */
  }
  complete?.()
}

export async function compileColdDisplay(query: PageQuery, signal: AbortSignal, earlier: HistoryView | undefined) {
  if (
    complete ||
    !runtime ||
    query.count === 'all' ||
    !isRemoteAttached() ||
    process.env.BRUMBY_TUI_INGEST === '0' ||
    !import.meta.url.startsWith('file:') ||
    /\$bunfs|~BUN/.test(import.meta.url)
  )
    return
  signal.throwIfAborted()
  clearTimeout(idle)
  const result = await new Promise<CompiledDisplay | undefined>((resolve) => {
    const timeout = setTimeout(stop, 15_000)
    signal.addEventListener('abort', stop, { once: true })
    complete = (document) => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', stop)
      complete = undefined
      if (child) idle = setTimeout(stop, 350)
      resolve(document)
    }
    try {
      if (!child) {
        const path = fileURLToPath(new URL('./transcriptCompiler.ts', import.meta.url))
        const current = runtime!.spawn([process.execPath, '--smol', path], {
          env: process.env,
          stdin: 'ignore',
          stdout: 'ignore',
          stderr: 'ignore',
          ipc: (reply) => {
            if (current === child) complete?.(reply.document)
          },
          onExit: () => {
            if (current === child) {
              child = undefined
              complete?.()
            }
          },
        })
        child = current
      }
      child.send({ earlier, query, settings: readPluginSettings() })
    } catch {
      stop()
    }
  })
  signal.throwIfAborted()
  return result
}
