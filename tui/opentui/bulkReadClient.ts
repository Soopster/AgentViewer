// Hands whole-transcript reads, and other work that needs a lot of memory once, to a helper process, so the app never holds what they do.
import { fileURLToPath } from 'node:url'
import { createBulkReadQueue } from '../../lib/bulkReadQueue'
import type { BulkReadReply, BulkReadRequest } from '../../lib/bulkReadServer'
import { installClaudeBulkRunner } from '../../lib/claudeBulkRunner'
import { readPluginSettings } from '../../lib/plugins/enablement'
import type { ClipboardPicture } from './clipboardPicture'
import type { HelperJob } from './bulkReadProcess'
import type { PrepareRequest } from './threadingWorker'
import type { Thumbnail, ThumbnailRequest } from './thumbnail'

export const BULK_READ_HELPER = 'BRUMBY_TUI_BULK_READ_HELPER'

type Child = { send(value: BulkReadRequest): void; kill(): void; unref(): void }
type Options = {
  env: NodeJS.ProcessEnv
  stdin: 'ignore'
  stdout: 'ignore'
  stderr: 'ignore'
  serialization: 'advanced'
  ipc: (reply: BulkReadReply) => void
  onExit: () => void
}
const runtime = (globalThis as unknown as { Bun?: { spawn(command: string[], options: Options): Child } }).Bun

function command(): string[] {
  // In a compiled program the build writes Bun's path where `process.execPath` is; this asks for the program's own.
  if (/\$bunfs|~BUN/.test((globalThis as unknown as { Bun: { main: string } }).Bun.main)) return [String(Reflect.get(process, 'execPath'))]
  return [process.execPath, 'run', fileURLToPath(new URL('./bulkReadProcess.ts', import.meta.url))]
}

/**
 * The app's engine settings keep a process that lives for hours small, by collecting for every few MB. A pass over a
 * long transcript makes hundreds of MB of garbage, and spent three quarters of its time on that: 1.1s for one of
 * 276MB. Letting the heap double first takes 0.4s and 40MB instead of 35, in a process that then ends.
 */
const PASS_ENV = { BUN_JSC_miniVMHeapGrowthFactor: '2', BUN_JSC_numberOfGCMarkers: '4' }

const queue = createBulkReadQueue<HelperJob>(
  ({ reply, exit }) => {
    const child = runtime!.spawn(command(), {
      env: { ...process.env, ...PASS_ENV, [BULK_READ_HELPER]: '1' },
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
      serialization: 'advanced',
      ipc: reply,
      onExit: exit,
    })
    child.unref()
    return { send: (request) => child.send(request), stop: () => child.kill() }
  },
  ({ name, input }) =>
    name === 'prepare' ? input.session.sessionId : name === 'thumbnail' || name === 'clipboard' ? undefined : (input as { sessionId?: string }).sessionId,
)

const available = Boolean(runtime) && process.env.BRUMBY_TUI_BULK_READS !== '0' && process.env[BULK_READ_HELPER] !== '1'
export function installBulkReadHelper(): void {
  if (available) installClaudeBulkRunner((name, input) => queue({ name, input } as HelperJob))
}

/** Reads, threads and formats a transcript elsewhere, and leaves it where preparedDelivery.ts finds it. */
export async function prepareElsewhere(input: PrepareRequest): Promise<boolean> {
  if (!available) return false
  return (await queue({ name: 'prepare', input, settings: readPluginSettings() }).catch(() => undefined))?.value === true
}

/** Undefined where there is no helper. Rejects for a picture that cannot be read. */
export async function thumbnailElsewhere(input: ThumbnailRequest): Promise<Thumbnail | undefined> {
  if (!available) return undefined
  return (await queue({ name: 'thumbnail', input }))?.value as Thumbnail | undefined
}

/** Null where the clipboard holds no picture, undefined where there is no helper. */
export async function clipboardPictureElsewhere(): Promise<ClipboardPicture | null | undefined> {
  if (!available) return undefined
  return (await queue({ name: 'clipboard', input: null }))?.value as ClipboardPicture | null | undefined
}
