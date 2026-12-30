// Hands reads that need a lot of memory once to a helper process that ends when they stop coming, so that the
// process asking never holds what they do. The terminal app and the web server each start one of their own kind.
import type { BulkReadReply, BulkReadRequest } from './bulkReadServer'

export type BulkReadChild = { send(value: BulkReadRequest): void; stop(): void }
type Events = { reply: (reply: BulkReadReply) => void; exit: () => void }
type Job = { name: string; input: unknown }
type Answer = { value: unknown } | 'heavy' | undefined
type Waiting = { resolve: (answer: Answer) => void; reject: (error: Error) => void }

/** Kept this long for the next read: opening a session asks for two or three. */
const IDLE_MS = 1_500
/** For a session the SDK would hold whole, how many more reads go row by row before that is tried again. */
const HEAVY_READS = 10

/** Answers undefined where the read could not be run at all: the caller then reads for itself. */
export function createBulkReadQueue<T extends Job>(start: (events: Events) => BulkReadChild, sessionOf: (job: T) => string | undefined) {
  let child: BulkReadChild | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  let counter = 0
  const waiting = new Map<number, Waiting>()
  const heavySessions = new Map<string, number>()
  let last: Promise<unknown> = Promise.resolve()

  function stop() {
    clearTimeout(idle)
    const previous = child
    child = undefined
    try {
      previous?.stop()
    } catch {
      /* Already gone. */
    }
    for (const { resolve } of waiting.values()) resolve(undefined)
    waiting.clear()
  }

  function startChild(): BulkReadChild {
    const current: BulkReadChild = start({
      reply({ id, value, error, heavy }) {
        if (current !== child) return
        const request = waiting.get(id)
        waiting.delete(id)
        if (heavy) {
          stop()
          request?.resolve('heavy')
          return
        }
        if (error !== undefined) request?.reject(new Error(error))
        else request?.resolve({ value })
      },
      exit() {
        if (current === child) stop()
      },
    })
    return current
  }

  async function send(job: T, streamed: boolean): Promise<Answer> {
    clearTimeout(idle)
    try {
      child ??= startChild()
      const id = ++counter
      return await new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject })
        // The account is chosen by the environment, which a read may have changed for its own duration.
        child!.send({ job, id, streamed, env: { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR } })
      })
    } finally {
      if (child) {
        clearTimeout(idle)
        idle = setTimeout(stop, IDLE_MS)
        idle.unref?.()
      }
    }
  }

  async function ask(job: T): Promise<{ value: unknown } | undefined> {
    const session = sessionOf(job) ?? ''
    const left = heavySessions.get(session) ?? 0
    heavySessions.delete(session)
    if (left > 1) heavySessions.set(session, left - 1)
    let answer = await send(job, left > 0)
    if (answer === 'heavy') {
      heavySessions.set(session, HEAVY_READS)
      answer = await send(job, true)
    }
    return answer === 'heavy' ? undefined : answer
  }

  /** One at a time: two of these side by side would be twice the memory. */
  return (job: T): Promise<{ value: unknown } | undefined> => {
    const answer = last.then(() => ask(job))
    // Not the answer itself, which would keep the last transcript read for as long as the app runs.
    last = answer.then(
      () => {},
      () => {},
    )
    return answer
  }
}
