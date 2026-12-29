// Hands whole-transcript reads, and other work that needs a lot of memory once, to a helper process, so the app never holds what they do.
import { fileURLToPath } from 'node:url'
import { installClaudeBulkRunner } from '../../lib/claudeBulkRunner'
import { readPluginSettings } from '../../lib/plugins/enablement'
import type { BulkReadReply, BulkReadRequest, HelperJob } from './bulkReadProcess'
import type { PrepareRequest } from './threadingWorker'
import type { Thumbnail, ThumbnailRequest } from './thumbnail'

export const BULK_READ_HELPER = 'BRUMBY_TUI_BULK_READ_HELPER'
/** Kept this long for the next read: opening a session asks for two or three. */
const IDLE_MS = 1_500

type Child = { send(value: BulkReadRequest): void; kill(): void; unref(): void }
type Options = {
  env: NodeJS.ProcessEnv; stdin: 'ignore'; stdout: 'ignore'; stderr: 'ignore'; serialization: 'advanced'
  ipc: (reply: BulkReadReply) => void
  onExit: () => void
}
const runtime = (globalThis as unknown as { Bun?: { spawn(command: string[], options: Options): Child } }).Bun
type Answer = { value: unknown } | 'heavy' | undefined
type Waiting = { resolve: (answer: Answer) => void; reject: (error: Error) => void }

let child: Child | undefined
let idle: ReturnType<typeof setTimeout> | undefined
let counter = 0
const waiting = new Map<number, Waiting>()
let last: Promise<unknown> = Promise.resolve()

function command(): string[] {
  // In a compiled program the build writes Bun's path where `process.execPath` is; this asks for the program's own.
  if (/\$bunfs|~BUN/.test((globalThis as unknown as { Bun: { main: string } }).Bun.main)) return [String(Reflect.get(process, 'execPath'))]
  return [process.execPath, 'run', fileURLToPath(new URL('./bulkReadProcess.ts', import.meta.url))]
}

function stop() {
  clearTimeout(idle)
  const previous = child
  child = undefined
  try { previous?.kill() } catch { /* Already gone. */ }
  // It ended without answering: the caller reads for itself.
  for (const { resolve } of waiting.values()) resolve(undefined)
  waiting.clear()
}

function start(): Child {
  const current = runtime!.spawn(command(), {
    env: { ...process.env, [BULK_READ_HELPER]: '1' }, stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', serialization: 'advanced',
    ipc: ({ id, value, error, heavy }) => {
      if (current !== child) return
      const request = waiting.get(id)
      waiting.delete(id)
      if (heavy) { stop(); request?.resolve('heavy'); return }
      if (error !== undefined) request?.reject(new Error(error))
      else request?.resolve({ value })
    },
    onExit: () => { if (current === child) stop() },
  })
  current.unref()
  return current
}

/** Sessions the SDK would hold whole, and how many more reads go row by row before that is tried again. */
const heavySessions = new Map<string, number>()
const HEAVY_READS = 10

function sessionOf({ name, input }: HelperJob): string | undefined {
  return name === 'prepare' ? input.session.sessionId : name === 'thumbnail' ? undefined : (input as { sessionId?: string }).sessionId
}

async function ask(job: HelperJob): Promise<{ value: unknown } | undefined> {
  const sessionId = sessionOf(job) ?? ''
  const left = heavySessions.get(sessionId) ?? 0
  heavySessions.delete(sessionId)
  if (left > 1) heavySessions.set(sessionId, left - 1)
  let answer = await send(job, left > 0)
  if (answer === 'heavy') {
    heavySessions.set(sessionId, HEAVY_READS)
    answer = await send(job, true)
  }
  return answer === 'heavy' ? undefined : answer
}

async function send(job: HelperJob, streamed: boolean): Promise<Answer> {
  clearTimeout(idle)
  try {
    child ??= start()
    const id = ++counter
    return await new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject })
      // The account is chosen by the environment, which a read may have changed for its own duration.
      child!.send({ ...job, id, streamed, env: { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR } })
    })
  } finally {
    if (child) { clearTimeout(idle); idle = setTimeout(stop, IDLE_MS); idle.unref?.() }
  }
}

/** One at a time: two of these side by side would be twice the memory. */
function queue(job: HelperJob) {
  const answer = last.then(() => ask(job))
  // Not the answer itself, which would keep the last transcript read for as long as the app runs.
  last = answer.then(() => {}, () => {})
  return answer
}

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
