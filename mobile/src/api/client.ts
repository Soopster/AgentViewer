// HTTP to one paired computer. No Nitro imports: the smoke runs it under Bun.
import type { Machine } from './pairing'
import { createSseParser, type SseFrame } from './sse'

export type Response = {
  ok: boolean
  status: number
  headers: { getSetCookie(): string[] }
  body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<unknown> } } | null
  json(): Promise<unknown>
  text(): Promise<string>
  arrayBuffer(): Promise<ArrayBuffer>
}
export type Fetch = (
  url: string,
  init?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
    headers?: Record<string, string>
    body?: string | ArrayBuffer
    signal?: AbortSignal
    credentials?: 'omit'
  },
) => Promise<Response>

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function errorFrom(response: Response): Promise<ApiError> {
  let body: { error?: unknown; code?: unknown } = {}
  try {
    body = JSON.parse(await response.text()) as typeof body
  } catch {
    /* a proxy's HTML page */
  }
  const message = typeof body?.error === 'string' ? body.error : `The computer answered with an error (${response.status})`
  return new ApiError(message, response.status, typeof body?.code === 'string' ? body.code : undefined)
}

const REQUEST_TIMEOUT_MS = 30_000

export type RequestOptions = { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal; timeoutMs?: number }

export type Client = ReturnType<typeof createClient>

export function createClient(machine: Pick<Machine, 'origin' | 'credential'>, fetch: Fetch) {
  const init = (options: RequestOptions, signal: AbortSignal) => ({
    method: options.method ?? 'GET',
    headers: {
      // The computer's own simulator reaches it over loopback, with no credential.
      ...(machine.credential ? { Authorization: `Bearer ${machine.credential}` } : {}),
      ...(options.body === undefined ? {} : { 'Content-Type': options.body instanceof ArrayBuffer ? 'application/octet-stream' : 'application/json' }),
    },
    ...(options.body === undefined ? {} : { body: options.body instanceof ArrayBuffer ? options.body : JSON.stringify(options.body) }),
    signal,
    // The credential is the header; iOS would otherwise keep a second copy in its cookie store.
    credentials: 'omit' as const,
  })

  async function json<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const abort = new AbortController()
    const forward = () => abort.abort()
    if (options.signal?.aborted) abort.abort()
    options.signal?.addEventListener('abort', forward)
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      abort.abort()
    }, options.timeoutMs ?? REQUEST_TIMEOUT_MS)
    try {
      const response = await fetch(machine.origin + path, init(options, abort.signal))
      if (!response.ok) throw await errorFrom(response)
      return (await response.json()) as T
    } catch (error) {
      if (timedOut) throw new Error('The computer did not answer in time.')
      throw error
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', forward)
    }
  }

  /** Reads an event stream to its end. `onFrame` sees heartbeats too, so a caller can tell quiet from dead. */
  async function stream(path: string, options: RequestOptions & { signal: AbortSignal }, onFrame: (frame: SseFrame) => void): Promise<void> {
    const response = await fetch(machine.origin + path, init(options, options.signal))
    if (!response.ok) throw await errorFrom(response)
    if (!response.body) throw new Error('The computer sent no stream.')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    const parse = createSseParser(onFrame)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      if (value) parse(decoder.decode(value, { stream: true }))
    }
  }

  async function bytes(path: string): Promise<ArrayBuffer> {
    const response = await fetch(machine.origin + path, init({}, AbortSignal.timeout?.(REQUEST_TIMEOUT_MS) ?? new AbortController().signal))
    if (!response.ok) throw await errorFrom(response)
    return response.arrayBuffer()
  }

  return { origin: machine.origin, json, stream, bytes }
}
