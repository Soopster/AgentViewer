// Small reads asked for in the same moment travel as one request. Chrome opens six connections
// to a host and two are held by event streams, so a dozen separate reads queue behind each other
// and behind the transcript. Answers arrive one by one, so a slow read holds up nothing else.
import { matchWebBatchRoute, WEB_BATCH_LIMIT, type WebBatchLine } from './batchRoutes'

export type JsonResponse = { ok: boolean; status: number; body: unknown }
type Waiting = { path: string; signal?: AbortSignal; settle: (response: JsonResponse | Promise<JsonResponse>) => void }

let waiting: Waiting[] = []

async function readAlone(path: string, signal?: AbortSignal): Promise<JsonResponse> {
  const response = await fetch(path, { cache: 'no-store', signal })
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) }
}

async function readTogether(reads: Waiting[]) {
  const open = new Set(reads)
  try {
    const response = await fetch('/api/web/batch', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paths: reads.map((read) => read.path) }),
    })
    if (!response.ok || !response.body) return
    const lines = response.body.getReader()
    const decoder = new TextDecoder()
    let text = ''
    for (;;) {
      const { done, value } = await lines.read()
      if (done) break
      text += decoder.decode(value, { stream: true })
      const complete = text.split('\n')
      text = complete.pop()!
      for (const line of complete) {
        const { index, ...answer } = JSON.parse(line) as WebBatchLine
        const read = reads[index]
        if (read && open.delete(read)) read.settle(answer)
      }
    }
  } catch {
    // Whatever is still open is asked for on its own below.
  } finally {
    for (const read of open) if (!read.signal?.aborted) read.settle(readAlone(read.path, read.signal))
  }
}

function flush() {
  const reads = waiting.filter((read) => !read.signal?.aborted)
  waiting = []
  if (reads.length === 1) return reads[0].settle(readAlone(reads[0].path, reads[0].signal))
  for (let at = 0; at < reads.length; at += WEB_BATCH_LIMIT) void readTogether(reads.slice(at, at + WEB_BATCH_LIMIT))
}

/** GET a JSON path, together with whatever else is asked for in this moment where the server allows it. */
export function fetchJson(path: string, signal?: AbortSignal): Promise<JsonResponse> {
  if (signal?.aborted) return Promise.reject(signal.reason)
  if (!matchWebBatchRoute(path)) return readAlone(path, signal)
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal!.reason)
    signal?.addEventListener('abort', abort, { once: true })
    const settle: Waiting['settle'] = (response) => {
      signal?.removeEventListener('abort', abort)
      resolve(response)
    }
    if (waiting.push({ path, signal, settle }) === 1) setTimeout(flush, 0)
  })
}

/** The same, for a service: answers the body, or throws the server's own message. */
export async function readJson<T>(path: string, failure: string, signal?: AbortSignal): Promise<T> {
  const { ok, status, body } = await fetchJson(path, signal)
  if (!ok || body === null) throw new Error((body as { error?: string } | null)?.error || `${failure} (${status})`)
  return body as T
}
