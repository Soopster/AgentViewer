import type { MarkdownBlock } from './markdownBlocks'
import type { MarkdownCodeChunk } from './markdownStructure'
import type { SimpleHighlight } from '@opentui/core'
import { createIdleStop } from './idleWorker'
import { tuiWorkerUrl } from './workerUrl'
/** Triples of start, end and index into `scopes`, in the order of the text. */
export type PackedCaptures = { offsets: Uint32Array; scopes: string[] }
type Result = { blocks?: MarkdownBlock[]; chunks?: MarkdownCodeChunk[]; captures?: PackedCaptures | null; unsupported?: number[] }
export type HighlightPart = { text: string; language: string }
type Consumer = { resolve: (result: Result) => void; reject: (error: Error) => void; cleanup: () => void }
type Operation =
  | { kind: 'code'; highlights: SimpleHighlight[] }
  | { kind: 'highlight' | 'highlightChunks'; language: string }
  | { kind: 'highlightParts'; parts: readonly HighlightPart[] }
type Job = { id: number; key: string; content: string; operation?: Operation; consumers: Set<Consumer> }
let worker: Worker | undefined
let counter = 0
let active: Job | undefined
const queue: Job[] = []
const idleStop = createIdleStop(() => { worker?.terminate(); worker = undefined })
const flights = new Map<string, Job>()
function finish(job: Job, result?: Result, error?: Error) {
  if (flights.get(job.key) === job) flights.delete(job.key)
  for (const consumer of job.consumers) {
    consumer.cleanup()
    if (result && !error) consumer.resolve(result)
    else consumer.reject(error ?? new Error('Markdown worker returned no blocks'))
  }
  job.consumers.clear()
}
function dispatch() {
  if (active) return
  idleStop.busy()
  while (queue.length && !active) {
    const job = queue.shift()!
    if (!job.consumers.size) continue
    active = job
    try {
      if (!worker) {
        worker = new Worker(tuiWorkerUrl('tui/opentui/markdownBlocksWorker'), { type: 'module' })
        ;(worker as unknown as { unref(): void }).unref()
        worker.onmessage = ({ data }: MessageEvent<Result & { id: number; error?: string }>) => {
          if (!active || active.id !== data.id) return
          const current = active
          active = undefined
          finish(current, data, data.error ? new Error(data.error) : undefined)
          dispatch()
        }
        worker.onerror = event => {
          const failed = worker
          worker = undefined
          failed?.terminate()
          if (active) finish(active, undefined, new Error(event.message))
          active = undefined
          for (const queued of queue.splice(0)) finish(queued, undefined, new Error(event.message))
        }
      }
      worker.postMessage({ id: job.id, content: job.content, ...job.operation })
    } catch (error) {
      active = undefined
      finish(job, undefined, error instanceof Error ? error : new Error(String(error)))
    }
  }
  if (!active && worker) idleStop.idle()
}
/** One worker job at a time. Concurrent views share a parse, and the last
 * consumer's abort removes queued work instead of parsing discarded versions.
 * Finished blocks belong to views; there is no second completed-source cache. */
export function parseMarkdownBlocksAsync(content: string, signal?: AbortSignal): Promise<MarkdownBlock[]> {
  return enqueue(content, `markdown:${content}`, signal).then(result => result.blocks ?? [])
}

/** Partition work reuses the same bounded worker queue. Its capture array is
 * owned by a whole-code syntax request, so distinct parses never share jobs. */
export function partitionMarkdownCodeAsync(content: string, highlights: SimpleHighlight[], signal?: AbortSignal): Promise<MarkdownCodeChunk[]> {
  return enqueue(content, `code:${++counter}`, signal, { kind: 'code', highlights }).then(result => result.chunks ?? [])
}

function enqueue(content: string, key: string, signal?: AbortSignal, operation?: Operation): Promise<Result> {
  if (signal?.aborted) return Promise.reject(new Error('Markdown parse aborted'))
  let job = flights.get(key)
  if (!job) {
    job = { id: ++counter, key, content, operation, consumers: new Set() }
    flights.set(key, job)
    queue.push(job)
  }
  const current = job
  const promise = new Promise<Result>((resolve, reject) => {
    const abort = () => {
      current.consumers.delete(consumer)
      consumer.cleanup()
      reject(new Error('Markdown parse aborted'))
      if (!current.consumers.size) {
        if (flights.get(key) === current) flights.delete(key)
        const position = queue.indexOf(current)
        if (position >= 0) queue.splice(position, 1)
      }
    }
    const consumer: Consumer = { resolve, reject, cleanup: () => signal?.removeEventListener('abort', abort) }
    current.consumers.add(consumer)
    signal?.addEventListener('abort', abort, { once: true })
  })
  dispatch()
  return promise
}

function unpack({ offsets, scopes }: PackedCaptures): SimpleHighlight[] {
  const highlights = new Array<SimpleHighlight>(offsets.length / 3)
  for (let i = 0; i < offsets.length; i += 3) {
    highlights[i / 3] = [offsets[i]!, offsets[i + 1]!, scopes[offsets[i + 2]!]!]
  }
  return highlights
}

export function highlightDisplayCodeAsync(content: string, language: string, signal?: AbortSignal): Promise<SimpleHighlight[] | null> {
  return enqueue(content, JSON.stringify(['highlight', language, content]), signal, { kind: 'highlight', language })
    .then(({ captures }) => captures ? unpack(captures) : null)
}

/** Colours several texts in one trip. Offsets count through all of them joined by line breaks; `unsupported`
 * lists the ones Highlights has no lexer for. */
export async function highlightCodePartsAsync(parts: readonly HighlightPart[]): Promise<{ captures: PackedCaptures; unsupported: number[] }> {
  const { captures, unsupported } = await enqueue('', `parts:${++counter}`, undefined, { kind: 'highlightParts', parts })
  return { captures: captures ?? { offsets: new Uint32Array(0), scopes: [] }, unsupported: unsupported ?? [] }
}

// The virtual reader only needs native tuples while rendering a mounted chunk.
// Keep the packed buffer across scrolls and leave offscreen captures packed.
function attachCaptures(chunk: MarkdownCodeChunk, { offsets, scopes }: PackedCaptures) {
  chunk.styled = offsets.length > 0
  Object.defineProperty(chunk, 'highlights', {
    enumerable: true, configurable: true,
    get() {
      const highlights: SimpleHighlight[] = []
      let low = 0, high = offsets.length / 3
      while (low < high) {
        const mid = (low + high) >>> 1
        if (offsets[mid * 3 + 1]! <= chunk.from) low = mid + 1
        else high = mid
      }
      for (let i = low * 3; i < offsets.length && offsets[i]! < chunk.to; i += 3) {
        const start = Math.max(chunk.from, offsets[i]!)
        const end = Math.min(chunk.to, offsets[i + 1]!)
        if (start < end) highlights.push([start - chunk.from, end - chunk.from, scopes[offsets[i + 2]!]!, undefined])
      }
      return highlights
    },
  })
}

export async function highlightMarkdownChunksAsync(content: string, language: string) {
  const { captures, chunks } = await enqueue(content, JSON.stringify(['highlightChunks', language, content]), undefined, { kind: 'highlightChunks', language })
  if (!captures) return null
  if (!chunks) return unpack(captures)
  for (const chunk of chunks) attachCaptures(chunk, captures)
  return { chunks }
}
