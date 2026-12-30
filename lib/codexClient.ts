import { killProcessTree } from './processTree.mjs'
import { createServerIdle } from './providerServer'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import {
  CodexJsonRpcResponse,
  type CodexClientMethod,
  type CodexJsonRpcRequest,
  type CodexNotification,
  type CodexRequestArgs,
  type CodexResponseFor,
  type CodexServerRequest,
} from './codexProtocol'
import type { InitializeCapabilities } from './codex-schema'
import type { ThreadSearchParams, ThreadSearchResponse, ThreadSearchResult } from './codex-schema/v2'
import { currentProviderEnvironment, currentProviderExecutable, currentProviderInstanceId } from './providerInstances'

// Coordinator-owned Codex threads declare dynamicTools at thread/start. The
// app-server gates that field behind the connection-level experimentalApi
// capability, and this client is a process-wide singleton that may initialize
// on an ordinary thread before a Coordinator run starts.
export const CODEX_INITIALIZE_CAPABILITIES = {
  experimentalApi: true,
  requestAttestation: false,
} satisfies InitializeCapabilities

type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
}

type NotificationListener = (notification: CodexNotification) => void
type ServerRequestListener = (request: CodexServerRequest) => boolean
type DisconnectListener = () => void

/** Requests that leave nothing running or loaded in the app-server. */
const READS = new Set([
  'initialize',
  'thread/list',
  'thread/read',
  'thread/turns/list',
  'thread/search/stream',
  'thread/search/stream/cancel',
  'model/list',
  'skills/list',
  'hooks/list',
  'app/list',
  'plugin/list',
  'experimentalFeature/list',
  'mcpServerStatus/list',
])

class CodexAppServerClient {
  constructor(
    private readonly executable: string,
    private readonly environment: NodeJS.ProcessEnv,
  ) {}

  private child: ChildProcessWithoutNullStreams | null = null
  private nextId = 1
  private pending = new Map<string, PendingRequest>()
  private idle = this.watchIdle()
  private listeners = new Set<NotificationListener>()
  private requestListeners = new Set<ServerRequestListener>()
  private disconnectListeners = new Set<DisconnectListener>()
  /**
   * Spawned sub-agent thread → the thread that spawned it. A sub-agent asks
   * for approval under its OWN thread id, so a turn that claims approvals only
   * for its own thread let every sub-agent's ask fall through to the
   * "unsupported" reply below — the command was refused and the user never
   * asked (verified on codex-cli 0.157).
   */
  private threadParents = new Map<string, string>()
  private static readonly THREAD_PARENTS_MAX = 4_096
  private stdoutBuffer = ''
  private initializePromise: Promise<void> | null = null

  /** An app-server that was only read from is stopped once nobody asks; the next request starts another. */
  private watchIdle() {
    return createServerIdle(() => {
      if (this.child) killProcessTree(this.child, 'SIGTERM')
    })
  }

  private handleDisconnect(child: ChildProcessWithoutNullStreams, error: Error): void {
    if (this.child !== child) return
    for (const [id, pending] of this.pending) {
      this.pending.delete(id)
      pending.reject(error)
    }
    this.child = null
    this.idle.cancel()
    this.idle = this.watchIdle()
    this.initializePromise = null
    // Discard any partial line buffered from the dead process so it cannot
    // corrupt the first frame parsed from the next respawned app-server.
    this.stdoutBuffer = ''
    for (const listener of this.disconnectListeners) {
      try {
        listener()
      } catch {
        /* a listener throwing must not strand the others */
      }
    }
  }

  private ensureProcess(): ChildProcessWithoutNullStreams {
    if (this.child && !this.child.killed) return this.child

    const child = spawn(this.executable, ['app-server', '--listen', 'stdio://'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      env: this.environment,
    })

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => this.handleStdout(chunk))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', () => {
      // The app-server emits CLI warnings on stderr. Ignore them unless the process exits.
    })
    this.child = child
    child.once('error', (cause) => {
      this.handleDisconnect(child, new Error(`Failed to start Codex app-server: ${cause.message}`, { cause }))
    })
    child.once('exit', (code, signal) => {
      this.handleDisconnect(child, new Error(`Codex app-server exited (${code ?? 'null'}${signal ? `/${signal}` : ''})`))
    })
    return child
  }

  private handleStdout(chunk: string): void {
    this.stdoutBuffer += chunk

    while (true) {
      const newlineIndex = this.stdoutBuffer.indexOf('\n')
      if (newlineIndex === -1) break

      const line = this.stdoutBuffer.slice(0, newlineIndex).trim()
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1)
      if (!line) continue

      let message: CodexJsonRpcResponse
      try {
        message = JSON.parse(line) as CodexJsonRpcResponse
      } catch {
        continue
      }

      if (message.id !== undefined && message.id !== null) {
        // A message carrying BOTH an id and a method is a server→client request
        // (e.g. an exec/patch approval). The app-server blocks the turn until we
        // reply with `respond(id, result)`, so route it to request listeners
        // rather than dropping it as an unmatched response (which hangs the turn).
        if (message.method) {
          const request: CodexServerRequest = {
            id: message.id,
            method: message.method,
            params: (message.params ?? {}) as Record<string, unknown>,
          }
          if (request.method === 'currentTime/read') {
            this.respond(request.id, { currentTimeAt: Math.floor(Date.now() / 1000) })
            continue
          }
          let handled = false
          for (const listener of this.requestListeners) {
            try {
              handled = listener(request) || handled
            } catch {
              /* keep routing to other active turns */
            }
          }
          if (!handled) {
            this.respondError(request.id, -32601, `Server request method is not supported: ${request.method}`)
          }
          continue
        }
        const pending = this.pending.get(String(message.id))
        if (!pending) continue
        this.pending.delete(String(message.id))
        if (message.error) {
          pending.reject(new Error(message.error.message || 'Codex app-server request failed'))
        } else {
          pending.resolve(message.result)
        }
        continue
      }

      if (message.method) {
        const notification = { method: message.method, params: (message.params ?? {}) as Record<string, unknown> } as CodexNotification
        this.noteThreadParent(notification.params)
        for (const listener of this.listeners) listener(notification)
      }
    }
  }

  private async initialize(): Promise<void> {
    if (this.initializePromise) return this.initializePromise

    const initialization = (async () => {
      await this.request(
        'initialize',
        {
          clientInfo: {
            name: 'brumby',
            title: 'Brumby',
            version: '0.1.0',
          },
          capabilities: CODEX_INITIALIZE_CAPABILITIES,
        },
        true,
      )
    })()
    const recoverable = initialization.catch((error) => {
      // A transient initialize/auth transport failure must not poison this
      // process instance forever. The next request gets one fresh handshake.
      if (this.initializePromise === recoverable) this.initializePromise = null
      throw error
    })
    this.initializePromise = recoverable
    return recoverable
  }

  async request<M extends CodexClientMethod>(method: M, ...args: CodexRequestArgs<M>): Promise<CodexResponseFor<M>> {
    const params = args[0]
    const skipInitialize = args[1] ?? false
    this.ensureProcess()
    if (!skipInitialize) {
      await this.initialize()
    }
    return this.writeRequest(method, params) as Promise<CodexResponseFor<M>>
  }

  // Split out from request() so a write that lands on a just-dead pipe (the
  // child exited between ensureProcess() and this write — a narrow but real
  // race, since the 'exit' handler that clears `this.child` runs async) can
  // retry once against a freshly spawned process instead of surfacing a raw
  // EPIPE/ECONNRESET to the caller. Saves the full UI-level retry round-trip
  // (a failed SSE turn plus a multi-second backoff) for this specific case.
  // Untyped on the method/params pair internally (that contract is already
  // enforced at the request() call boundary) to avoid fighting the generic's
  // variance across the recursive retry call.
  private writeRequest(method: string, params: unknown, isRetry = false, requestId?: string): Promise<unknown> {
    const child = this.ensureProcess()
    const id = requestId ?? String(this.nextId++)
    const payload = {
      jsonrpc: '2.0' as const,
      id,
      method,
      params,
    }

    const answered = this.idle.begin(!READS.has(method))
    return new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject })
      child.stdin.write(`${JSON.stringify(payload)}\n`, 'utf8', (error) => {
        if (!error) return
        this.pending.delete(id)
        const dead = /epipe|econnreset|not writable/i.test(error.message)
        if (dead && !isRetry) {
          resolve(this.writeRequest(method, params, true, requestId))
          return
        }
        reject(error)
      })
    }).finally(answered)
  }

  async searchThreads(params: ThreadSearchParams, signal: AbortSignal, partial: (rows: ThreadSearchResult[]) => void): Promise<ThreadSearchResponse> {
    signal.throwIfAborted()
    const id = crypto.randomUUID()
    let child: ChildProcessWithoutNullStreams | null = null
    const unsubscribe = this.subscribe((event) => {
      if (event.method !== 'thread/search/partial' || event.params.requestId !== id) return
      if (Array.isArray(event.params.data)) partial(event.params.data as ThreadSearchResult[])
    })
    let rejectAbort!: (reason: unknown) => void
    const aborted = new Promise<never>((_, reject) => {
      rejectAbort = reject
    })
    const abort = () => {
      const pending = this.pending.get(id)
      this.pending.delete(id)
      pending?.reject(signal.reason)
      rejectAbort(signal.reason)
      if (pending && child && this.child === child && !child.killed) {
        void this.writeRequest('thread/search/stream/cancel', { requestId: id }, true).catch(() => {})
      }
    }
    signal.addEventListener('abort', abort, { once: true })
    try {
      const request = (async () => {
        await this.initialize()
        signal.throwIfAborted()
        child = this.child
        // A retry on a new process would invalidate the cancellation target.
        return this.writeRequest('thread/search/stream', params, true, id) as Promise<ThreadSearchResponse>
      })()
      return await Promise.race([request, aborted])
    } finally {
      unsubscribe()
      signal.removeEventListener('abort', abort)
    }
  }

  /**
   * Learn sub-agent parentage from any record of a spawn. codex-cli 0.157
   * reports it as a `subAgentActivity` item on the parent's thread; the
   * schema also allows a child's own `thread/started` source and a
   * `collabAgentToolCall` naming its receivers, so all three are read.
   */
  private noteThreadParent(params: Record<string, unknown>): void {
    const thread = params.thread as { id?: string; source?: unknown } | undefined
    const spawn = (thread?.source as { subAgent?: { thread_spawn?: { parent_thread_id?: string } } } | undefined)?.subAgent?.thread_spawn
    if (thread?.id && spawn?.parent_thread_id) this.rememberThreadParent(thread.id, spawn.parent_thread_id)
    const item = params.item as { type?: string; agentThreadId?: string; senderThreadId?: string; receiverThreadIds?: unknown } | undefined
    const parentThreadId = typeof params.threadId === 'string' ? params.threadId : undefined
    if (item?.type === 'subAgentActivity' && item.agentThreadId && parentThreadId && item.agentThreadId !== parentThreadId) {
      this.rememberThreadParent(item.agentThreadId, parentThreadId)
    }
    if (item?.type === 'collabAgentToolCall' && item.senderThreadId && Array.isArray(item.receiverThreadIds)) {
      for (const receiver of item.receiverThreadIds) {
        if (typeof receiver === 'string' && receiver !== item.senderThreadId && !this.threadParents.has(receiver)) {
          this.rememberThreadParent(receiver, item.senderThreadId)
        }
      }
    }
  }

  private rememberThreadParent(threadId: string, parentThreadId: string): void {
    this.threadParents.delete(threadId)
    this.threadParents.set(threadId, parentThreadId)
    // Oldest spawns first: a sub-agent still asking is one spawned recently.
    while (this.threadParents.size > CodexAppServerClient.THREAD_PARENTS_MAX) {
      this.threadParents.delete(this.threadParents.keys().next().value!)
    }
  }

  /** True when `threadId` is `rootThreadId` or was spawned, at any depth, beneath it. */
  threadDescendsFrom(threadId: string, rootThreadId: string): boolean {
    let current: string | undefined = threadId
    for (let depth = 0; current && depth < 32; depth += 1) {
      if (current === rootThreadId) return true
      current = this.threadParents.get(current)
    }
    return false
  }

  subscribe(listener: NotificationListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  // Fires when the app-server child process exits (crash or restart). Lets the
  // harness broadcast a synthetic disconnect so active turn streams unblock
  // instead of hanging on an event source that will never produce again.
  subscribeDisconnect(listener: DisconnectListener): () => void {
    this.disconnectListeners.add(listener)
    return () => {
      this.disconnectListeners.delete(listener)
    }
  }

  // Subscribe to server→client requests (approvals, elicitations, user input).
  subscribeServerRequests(listener: ServerRequestListener): () => void {
    this.requestListeners.add(listener)
    return () => {
      this.requestListeners.delete(listener)
    }
  }

  // Reply to a server→client request. `id` must be echoed verbatim from the
  // request. This unblocks the turn waiting on the approval.
  respond(id: string | number, result: unknown): void {
    const child = this.ensureProcess()
    const payload = { jsonrpc: '2.0', id, result }
    child.stdin.write(`${JSON.stringify(payload)}\n`, 'utf8', () => {
      // Best-effort: if the pipe is gone the turn has already ended.
    })
  }

  // Reply to a server→client request with a JSON-RPC error (used when we can't
  // satisfy a request type), which the app-server treats as a refusal/abort.
  respondError(id: string | number, code: number, message: string): void {
    const child = this.ensureProcess()
    const payload = { jsonrpc: '2.0', id, error: { code, message } }
    child.stdin.write(`${JSON.stringify(payload)}\n`, 'utf8', () => {})
  }
}

declare global {
  // Keep the app-server child and its live JSON-RPC subscriptions stable across
  // Next.js development module reloads. A second client would spawn a competing
  // app-server while the first still owns in-flight turns and approvals.
  // eslint-disable-next-line no-var
  var __brumbyCodexClients: Map<string, CodexAppServerClient> | undefined
}

export function getCodexClient(): CodexAppServerClient {
  const instanceId = currentProviderInstanceId('codex')
  const clients = globalThis.__brumbyCodexClients ?? (globalThis.__brumbyCodexClients = new Map<string, CodexAppServerClient>())
  const existing = clients.get(instanceId)
  if (existing) return existing
  const client = new CodexAppServerClient(currentProviderExecutable('codex'), currentProviderEnvironment())
  clients.set(instanceId, client)
  return client
}
