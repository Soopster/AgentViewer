import { killProcessTree } from './processTree.mjs'
import { readAcpPermissionRule } from './acpPermissionRules'
import { registerProviderDiagnostics } from './providerDiagnostics'
// Persistent ACP (Agent Client Protocol) subprocess pool for the main
// session backend — the Brumby-facing counterpart to lib/claudePool.ts.
//
// Unlike bin/brumby-acp-client.mjs (one fresh `session/new` per
// coordinator tick, auto-approved, torn down immediately after), sessions
// here are long-lived: one subprocess + one ACP session survives across the
// web/TUI's repeated polling requests, and permission/elicitation requests
// are queued for a real UI round-trip instead of auto-approved.
//
// ACP's session/update is push-based (ActiveSession.nextUpdate() yields
// notifications as they arrive), while sessionBackend.ts's message-window
// API is poll+offset based. This pool bridges the two: a background loop
// drains nextUpdate() into a per-session append-only, monotonically
// indexed buffer that listViewSessionMessageWindow can slice by offset.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ActiveSession,
  type ActiveSessionMessage,
  type ClientContext,
  type CreateElicitationRequest,
  type CreateElicitationResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
} from '@agentclientprotocol/sdk/unstable'
import { acpAgentKey, resolveAcpAgentSpawn, type AcpAgentKind } from './acpAgentSpawn'
import { currentProviderEnvironment } from './providerInstances'
import { selectIdleProviderPoolEvictions } from './providerPoolPolicy'
import { DEFAULT_PROVIDER_STARTUP_TIMEOUT_MS } from './providerWarmup'

// Buffered updates the poll+offset window can never realistically approach
// in one session's lifetime; caps memory for an abandoned/runaway session.
const BUFFER_CAP = 5000
// No activity (no prompt in flight, no update received) for this long ->
// the subprocess is considered abandoned and reaped.
const IDLE_TTL_MS = 15 * 60 * 1000
// A prompt is in flight but no session/update has arrived for this long ->
// treat the subprocess as hung, kill it, and let the next acquire respawn.
const STALL_TTL_MS = 5 * 60 * 1000
const SWEEP_INTERVAL_MS = 60 * 1000
const MAX_POOL_SIZE = 8
const TURN_STOP_FALLBACK_MS = 250
const acpRecentErrors = new Map<string, string>()

export function selectAcpPoolEvictions(
  entries: readonly { sessionId: string; lastActivityAt: number; inTurn: boolean }[],
  maxEntries = MAX_POOL_SIZE,
  protectedSessionId?: string,
): string[] {
  return selectIdleProviderPoolEvictions(
    entries.map((entry) => ({
      key: entry.sessionId,
      lastUsed: entry.lastActivityAt,
      active: entry.inTurn,
    })),
    maxEntries,
    protectedSessionId,
  )
}

export function getAcpSessionError(sessionId: string): string | null {
  return acpRecentErrors.get(sessionId) ?? null
}

export type AcpBufferedMessage = {
  index: number
  receivedAt: number
  message: ActiveSessionMessage
}

export type AcpPendingRequest = {
  id: string
  sessionId: string
  method: 'session/request_permission' | 'elicitation/create'
  params: RequestPermissionRequest | CreateElicitationRequest
  createdAt: number
}

type PendingResolver =
  | { method: 'session/request_permission'; resolve: (v: RequestPermissionResponse) => void; reject: (e: unknown) => void }
  | { method: 'elicitation/create'; resolve: (v: CreateElicitationResponse) => void; reject: (e: unknown) => void }

/** An MCP server declared to the agent in `session/new` (stdio transport). */
export type AcpMcpServer = { name: string; command: string; args: string[]; env: Array<{ name: string; value: string }> }

type AcpPoolEntry = {
  sessionId: string
  agentKind: AcpAgentKind
  /** Which agent this is: two configured `acp` agents share a kind, not a subprocess. */
  agentKey: string
  cwd: string
  child: ChildProcess
  stderrTail: string
  ctx: ClientContext
  session: ActiveSession
  buffer: AcpBufferedMessage[]
  nextIndex: number
  pendingRequests: Map<string, AcpPendingRequest>
  pendingResolvers: Map<string, PendingResolver>
  alive: boolean
  inTurn: boolean
  lastActivityAt: number
  activityWaiters: Set<() => void>
  turnStopFallback: ReturnType<typeof setTimeout> | null
  closedDeferred: { promise: Promise<void>; resolve: () => void }
  lastError: string | null
  /** What the agent said it can be configured with, kept current as it changes. */
  configOptions: SessionConfigOption[]
}

/** A selectable model the agent advertised: `session/new`'s `model` config option. */
export type AcpModelChoice = { value: string; name: string; description?: string }
export type AcpModelState = { current: string | null; models: AcpModelChoice[] }

function modelOption(options: SessionConfigOption[]): Extract<SessionConfigOption, { type: 'select' }> | undefined {
  const selects = options.filter((option): option is Extract<SessionConfigOption, { type: 'select' }> => option.type === 'select')
  // The category is what the protocol says to key on; the id is the fallback for
  // an agent that sets none.
  return selects.find((option) => option.category === 'model') ?? selects.find((option) => option.id === 'model')
}

function modelStateOf(options: SessionConfigOption[]): AcpModelState | null {
  const option = modelOption(options)
  if (!option) return null
  const models = option.options
    .flatMap((choice) => ('options' in choice ? choice.options : [choice]))
    .map((choice) => ({ value: choice.value, name: choice.name, ...(choice.description ? { description: choice.description } : {}) }))
  return { current: option.currentValue ?? null, models }
}

// The model list belongs to the agent, not to a session, and a session only
// exists once a turn has started — so the last list an agent gave is kept to
// offer a choice for the turn that will start one.
const lastModelStateByAgent = new Map<string, AcpModelState>()

/** Recursively lists live descendant pids of `pid` via pgrep (macOS/Linux only). */
function collectDescendantPids(pid: number): number[] {
  try {
    const out = execFileSync('pgrep', ['-P', String(pid)], { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
    if (!out) return []
    const children = out.split('\n').map(Number).filter(Number.isFinite)
    return children.flatMap((childPid) => [childPid, ...collectDescendantPids(childPid)])
  } catch {
    return []
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

/** Only ever a single use: a rule never selects an "always" option. */
function ruleApproval(sessionId: string, request: RequestPermissionRequest): RequestPermissionResponse | null {
  const rule = readAcpPermissionRule(sessionId)
  const once = request.options.find((option) => option.kind === 'allow_once')
  if (!rule || !once) return null
  try {
    return rule(request) ? { outcome: { outcome: 'selected', optionId: once.optionId } } : null
  } catch {
    return null
  }
}

/**
 * Plugins answer an ACP approval before a person sees it (lib/plugins/permissionBridge.ts).
 * The agent offers its own option ids, so a decision picks the matching kind.
 */
async function pluginApproval(agentKind: AcpAgentKind, sessionId: string, request: RequestPermissionRequest): Promise<RequestPermissionResponse | null> {
  const { askPluginsAboutPermission } = await import('./plugins/permissionBridge')
  const call = request.toolCall as { title?: string | null; kind?: string | null; rawInput?: unknown; locations?: Array<{ path?: string }> | null }
  const input = call.rawInput && typeof call.rawInput === 'object' && !Array.isArray(call.rawInput) ? (call.rawInput as Record<string, unknown>) : undefined
  const kind =
    call.kind === 'execute'
      ? 'command'
      : call.kind === 'edit' || call.kind === 'delete' || call.kind === 'move'
        ? 'file'
        : call.kind === 'fetch'
          ? 'network'
          : 'tool'
  const provider = agentKind === 'claude' ? 'claude-acp' : agentKind === 'codex' ? 'codex-acp' : 'acp'
  const decided = await askPluginsAboutPermission(provider, sessionId, {
    kind,
    ...(call.title ? { title: call.title, toolName: call.title } : {}),
    ...(input ? { input } : {}),
    ...(typeof input?.command === 'string'
      ? { command: input.command }
      : Array.isArray(input?.command)
        ? { command: (input.command as unknown[]).join(' ') }
        : {}),
    ...(call.locations?.length ? { paths: call.locations.flatMap((location) => (location.path ? [location.path] : [])) } : {}),
  })
  if (!decided) return null
  const option = request.options.find((entry) => entry.kind === (decided.decision === 'allow' ? 'allow_once' : 'reject_once'))
  return option ? { outcome: { outcome: 'selected', optionId: option.optionId } } : null
}

let requestCounter = 0
function nextRequestId(): string {
  requestCounter += 1
  return `acp-req-${Date.now()}-${requestCounter}`
}

class AcpClientPool {
  private entries = new Map<string, AcpPoolEntry>()
  private inflight = new Map<string, Promise<AcpPoolEntry>>()
  private cleaningChildren = new WeakSet<ChildProcess>()
  private sweepHandle: ReturnType<typeof setInterval> | null = null

  get size(): number {
    return this.entries.size
  }

  private ensureSweep(): void {
    if (this.sweepHandle) return
    this.sweepHandle = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS)
    this.sweepHandle.unref?.()
  }

  private sweep(): void {
    const now = Date.now()
    for (const entry of this.entries.values()) {
      if (!entry.alive) continue
      const idleFor = now - entry.lastActivityAt
      if (entry.inTurn && idleFor > STALL_TTL_MS) {
        // A human-facing permission or elicitation is an active wait, not a
        // stalled provider. Keep it alive until the UI answers or closes it.
        if (entry.pendingResolvers.size > 0) continue
        this.terminate(entry, 'stall-evict')
      } else if (!entry.inTurn && idleFor > IDLE_TTL_MS) {
        this.terminate(entry, 'idle-evict')
      }
    }
    if (this.entries.size === 0 && this.sweepHandle) {
      clearInterval(this.sweepHandle)
      this.sweepHandle = null
    }
  }

  private reuseCompatibleEntry(entry: AcpPoolEntry, agentKind: AcpAgentKind, cwd: string): AcpPoolEntry | null {
    if (!entry.alive) return null
    if (entry.agentKey === acpAgentKey(agentKind) && entry.cwd === cwd) {
      entry.lastActivityAt = Date.now()
      this.ensureSweep()
      return entry
    }
    if (entry.inTurn) {
      throw new Error(`ACP session ${entry.sessionId} is active with ${entry.agentKind} in ${entry.cwd}; ` + `it cannot be reused as ${agentKind} in ${cwd}.`)
    }
    this.terminate(entry, 'incompatible-acquire')
    return null
  }

  private enforceCapacity(protectedSessionId?: string): void {
    const evictions = selectAcpPoolEvictions(
      Array.from(this.entries.values(), (entry) => ({
        sessionId: entry.sessionId,
        lastActivityAt: entry.lastActivityAt,
        inTurn: entry.inTurn,
      })),
      MAX_POOL_SIZE,
      protectedSessionId,
    )
    for (const sessionId of evictions) {
      const entry = this.entries.get(sessionId)
      if (!entry || entry.inTurn) continue
      this.terminate(entry, 'lru-evict')
    }
  }

  /** Returns the existing live entry for sessionId, if any (no spawn). */
  peek(sessionId: string): AcpPoolEntry | null {
    const entry = this.entries.get(sessionId)
    return entry && entry.alive ? entry : null
  }

  /** Spawn-or-reuse a persistent ACP subprocess+session for sessionId. */
  async acquire(sessionId: string, agentKind: AcpAgentKind, cwd: string, mcpServers: AcpMcpServer[] = []): Promise<AcpPoolEntry> {
    const existing = this.entries.get(sessionId)
    if (existing) {
      const reused = this.reuseCompatibleEntry(existing, agentKind, cwd)
      if (reused) return reused
    }
    const pending = this.inflight.get(sessionId)
    if (pending) {
      const pendingEntry = await pending
      const reused = this.reuseCompatibleEntry(pendingEntry, agentKind, cwd)
      if (reused) return reused
    }
    const build = this.spawnEntry(sessionId, agentKind, cwd, mcpServers)
    this.inflight.set(sessionId, build)
    try {
      return await build
    } finally {
      if (this.inflight.get(sessionId) === build) this.inflight.delete(sessionId)
    }
  }

  private async spawnEntry(sessionId: string, agentKind: AcpAgentKind, cwd: string, mcpServers: AcpMcpServer[]): Promise<AcpPoolEntry> {
    this.ensureSweep()
    const { command, args } = resolveAcpAgentSpawn(agentKind)
    const agentKey = acpAgentKey(agentKind)
    // detached so the agent (codex-acp in particular) gets its own process
    // group — its own sandboxed exec helpers are then reachable by signaling
    // the group, not just the direct child, on close/reap.
    const child = spawn(command, args, { cwd, env: currentProviderEnvironment(), stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    let stderrTail = ''
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-4000)
      if (entryRef.current) entryRef.current.stderrTail = stderrTail
    })

    let startupCancelled = false
    let resolveStarted!: (entry: AcpPoolEntry) => void
    let rejectStarted!: (error: unknown) => void
    const started = new Promise<AcpPoolEntry>((resolve, reject) => {
      resolveStarted = resolve
      rejectStarted = reject
    })
    child.once('error', rejectStarted)

    const stream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout) as ReadableStream)
    const closedDeferred = deferred()
    const pendingRequests = new Map<string, AcpPendingRequest>()
    const pendingResolvers = new Map<string, PendingResolver>()

    const entryRef: { current: AcpPoolEntry | null } = { current: null }

    function queueClientRequest<Method extends AcpPendingRequest['method']>(
      method: Method,
      params: AcpPendingRequest['params'],
    ): Promise<Method extends 'session/request_permission' ? RequestPermissionResponse : CreateElicitationResponse> {
      const id = nextRequestId()
      pendingRequests.set(id, { id, sessionId, method, params, createdAt: Date.now() })
      if (entryRef.current) entryRef.current.lastActivityAt = Date.now()
      return new Promise((resolve, reject) => {
        pendingResolvers.set(id, { method, resolve, reject } as PendingResolver)
      }) as never
    }

    const clientApp = client({ name: 'brumby' })
      .onRequest(
        'session/request_permission',
        async (reqCtx) =>
          ruleApproval(sessionId, reqCtx.params) ??
          (await pluginApproval(agentKind, sessionId, reqCtx.params)) ??
          queueClientRequest('session/request_permission', reqCtx.params),
      )
      .onRequest('elicitation/create', async (reqCtx) => queueClientRequest('elicitation/create', reqCtx.params))
      .onRequest('fs/read_text_file', async () => {
        throw new Error('brumby does not expose client-side filesystem access over ACP')
      })
      .onRequest('fs/write_text_file', async () => {
        throw new Error('brumby does not expose client-side filesystem access over ACP')
      })

    const connectPromise = clientApp.connectWith(stream, async (ctx) => {
      await ctx.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
        clientInfo: { name: 'brumby', title: 'Brumby', version: '0.1.0' },
      })
      // Servers are declared at session/new and cannot be added later, so a
      // session that predates its Coordinator binding keeps whatever it had.
      const session = await (mcpServers.length ? ctx.buildSession({ cwd, mcpServers }) : ctx.buildSession(cwd)).start()
      if (startupCancelled) throw new Error(`ACP startup for ${agentKind} was cancelled`)

      const entry: AcpPoolEntry = {
        sessionId,
        agentKind,
        agentKey,
        cwd,
        child,
        stderrTail,
        ctx,
        session,
        buffer: [],
        nextIndex: 0,
        pendingRequests,
        pendingResolvers,
        alive: true,
        inTurn: false,
        lastActivityAt: Date.now(),
        activityWaiters: new Set(),
        turnStopFallback: null,
        closedDeferred,
        lastError: null,
        configOptions: session.newSessionResponse.configOptions ?? [],
      }
      this.rememberModels(entry)
      entryRef.current = entry
      this.entries.set(sessionId, entry)
      this.enforceCapacity(sessionId)
      resolveStarted(entry)

      void this.pumpUpdates(entry)

      await closedDeferred.promise
    })

    void connectPromise
      .then(
        () => {
          if (!entryRef.current) {
            rejectStarted(new Error(`ACP agent process for ${agentKind} exited before session/new completed`))
          }
        },
        (err) => {
          const detail = stderrTail.trim()
          const failure = detail ? new Error(`${err instanceof Error ? err.message : String(err)}: ${detail}`) : err
          acpRecentErrors.set(sessionId, failure instanceof Error ? failure.message : String(failure))
          rejectStarted(failure)
          const entry = entryRef.current
          if (entry) {
            entry.alive = false
            entry.lastError = failure instanceof Error ? failure.message : String(failure)
            this.notifyActivity(entry)
          }
        },
      )
      .finally(() => {
        this.cleanupChild(child)
        const entry = entryRef.current
        if (entry && this.entries.get(sessionId) === entry) this.entries.delete(sessionId)
      })

    const startupTimer = setTimeout(() => {
      startupCancelled = true
      const error = new Error(`ACP ${agentKind} session startup produced no ready session within ${DEFAULT_PROVIDER_STARTUP_TIMEOUT_MS / 1000}s`)
      rejectStarted(error)
      const entry = entryRef.current
      if (entry) this.terminate(entry, 'startup-timeout')
      else this.cleanupChild(child)
    }, DEFAULT_PROVIDER_STARTUP_TIMEOUT_MS)
    startupTimer.unref?.()
    try {
      return await started
    } finally {
      clearTimeout(startupTimer)
    }
  }

  private record(entry: AcpPoolEntry, message: ActiveSessionMessage): void {
    entry.buffer.push({ index: entry.nextIndex, receivedAt: Date.now(), message })
    entry.nextIndex += 1
    if (entry.buffer.length > BUFFER_CAP) entry.buffer.splice(0, entry.buffer.length - BUFFER_CAP)
  }

  private async pumpUpdates(entry: AcpPoolEntry): Promise<void> {
    try {
      for (;;) {
        if (!entry.alive) return
        const message = await entry.session.nextUpdate()
        entry.lastActivityAt = Date.now()
        // The prompt was recorded when it was sent; an agent that repeats it adds nothing.
        if (entry.inTurn && message.kind === 'session_update' && message.update.sessionUpdate === 'user_message_chunk') continue
        this.record(entry, message)
        if (message.kind === 'session_update' && message.update.sessionUpdate === 'config_option_update') {
          entry.configOptions = message.update.configOptions
          this.rememberModels(entry)
        }
        if (message.kind === 'stop') {
          if (entry.turnStopFallback) clearTimeout(entry.turnStopFallback)
          entry.turnStopFallback = null
          entry.inTurn = false
          this.enforceCapacity(entry.sessionId)
        }
        this.notifyActivity(entry)
      }
    } catch (err) {
      entry.alive = false
      const detail = entry.stderrTail.trim()
      entry.lastError = detail ? `${err instanceof Error ? err.message : String(err)}: ${detail}` : err instanceof Error ? err.message : String(err)
      acpRecentErrors.set(entry.sessionId, entry.lastError)
      this.notifyActivity(entry)
      entry.closedDeferred.resolve()
    }
  }

  private notifyActivity(entry: AcpPoolEntry): void {
    for (const notify of entry.activityWaiters) notify()
    entry.activityWaiters.clear()
  }

  async waitForActivity(sessionId: string, afterIndex: number, timeoutMs: number, signal?: AbortSignal): Promise<void> {
    const entry = this.entries.get(sessionId)
    if (!entry || !entry.alive || !entry.inTurn || entry.nextIndex - 1 > afterIndex || signal?.aborted) return
    await new Promise<void>((resolve) => {
      let settled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const finish = () => {
        if (settled) return
        settled = true
        entry.activityWaiters.delete(finish)
        if (timer) clearTimeout(timer)
        signal?.removeEventListener('abort', finish)
        resolve()
      }
      entry.activityWaiters.add(finish)
      timer = setTimeout(finish, Math.max(1, timeoutMs))
      timer.unref?.()
      signal?.addEventListener('abort', finish, { once: true })
      // Close the check/register race if an update landed between the initial
      // condition above and adding this waiter.
      if (!entry.alive || !entry.inTurn || entry.nextIndex - 1 > afterIndex || signal?.aborted) finish()
    })
  }

  private cleanupChild(child: ChildProcess): void {
    if (this.cleaningChildren.has(child)) return
    this.cleaningChildren.add(child)
    if (child.exitCode !== null || child.signalCode !== null) return
    const pid = child.pid
    if (typeof pid !== 'number') return
    if (process.platform === 'win32') {
      killProcessTree(child, 'SIGKILL')
      return
    }
    // Both agents spawn their real worker in its own session, escaping this
    // process's group (the actual `claude` CLI for claude-agent-acp; codex
    // app-server's sandboxed exec helper for codex-acp) — a plain group
    // signal (even with detached: true) never reaches it, so walk the live
    // tree via pgrep and signal every descendant directly. codex-acp's
    // sandbox worker can also appear *after* the initial signal (spawned in
    // reaction to session/cancel or its own shutdown sequence), so this
    // polls and re-kills newly discovered descendants across the whole
    // escalation window instead of a single snapshot-then-kill.
    const killTree = (sig: NodeJS.Signals) => {
      for (const descendantPid of collectDescendantPids(pid)) {
        try {
          process.kill(descendantPid, sig)
        } catch {
          /* already exited */
        }
      }
      killProcessTree(child, sig)
    }
    killTree('SIGTERM')
    let ticks = 0
    const interval = setInterval(() => {
      ticks += 1
      killTree(ticks >= 6 ? 'SIGKILL' : 'SIGTERM')
      if (ticks >= 6) clearInterval(interval)
    }, 500)
    interval.unref?.()
  }

  private terminate(entry: AcpPoolEntry, _reason: string): void {
    entry.alive = false
    if (entry.turnStopFallback) clearTimeout(entry.turnStopFallback)
    entry.turnStopFallback = null
    for (const [id, resolver] of entry.pendingResolvers) {
      resolver.reject(new Error('ACP session closed'))
      entry.pendingResolvers.delete(id)
      entry.pendingRequests.delete(id)
    }
    // Resolving closedDeferred unblocks the spawnEntry connectPromise's
    // .finally(), which owns the actual subprocess-group kill — don't
    // duplicate it here (a second signal after the group's pid is reaped
    // can hit a since-recycled pid and throw EPERM/ESRCH).
    entry.closedDeferred.resolve()
    this.entries.delete(entry.sessionId)
    this.notifyActivity(entry)
  }

  /** Sends a prompt; resolves once queued (not once the turn completes). */
  sendPrompt(sessionId: string, text: string): void {
    const entry = this.entries.get(sessionId)
    if (!entry || !entry.alive) throw new Error(`No live ACP session: ${sessionId}`)
    if (entry.inTurn) throw new Error(`ACP session ${sessionId} is still finishing the previous message.`)
    if (entry.turnStopFallback) clearTimeout(entry.turnStopFallback)
    entry.turnStopFallback = null
    entry.lastError = null
    entry.inTurn = true
    entry.lastActivityAt = Date.now()
    let prompt: Promise<unknown>
    try {
      prompt = entry.session.prompt(text)
    } catch (err) {
      entry.inTurn = false
      entry.lastError = err instanceof Error ? err.message : String(err)
      this.notifyActivity(entry)
      throw err
    }
    // Agents do not send a prompt back, and this buffer is the live session's transcript.
    this.record(entry, { kind: 'session_update', update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text } } } as ActiveSessionMessage)
    void prompt.then(
      () => {
        // Prefer the ordered `stop` update as the terminal boundary. A short
        // fallback prevents a provider that resolves prompt() without emitting
        // stop from pinning the turn forever, while still giving the update pump
        // time to append final frames before the composer stream closes.
        if (!entry.alive || !entry.inTurn) return
        entry.turnStopFallback = setTimeout(() => {
          entry.turnStopFallback = null
          if (!entry.alive || !entry.inTurn) return
          entry.inTurn = false
          entry.lastActivityAt = Date.now()
          this.notifyActivity(entry)
          this.enforceCapacity(entry.sessionId)
        }, TURN_STOP_FALLBACK_MS)
        entry.turnStopFallback.unref?.()
      },
      (err) => {
        entry.lastError = err instanceof Error ? err.message : String(err)
        entry.inTurn = false
        entry.lastActivityAt = Date.now()
        this.notifyActivity(entry)
        this.enforceCapacity(entry.sessionId)
      },
    )
  }

  async interrupt(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId)
    if (!entry || !entry.alive) return
    await entry.ctx.notify('session/cancel', { sessionId: entry.session.sessionId })
  }

  async close(sessionId: string): Promise<void> {
    // Selection-time prewarm and close can overlap. Await the single-flight
    // startup so a late completion cannot resurrect a session the user closed.
    await this.inflight.get(sessionId)?.catch(() => {})
    const entry = this.entries.get(sessionId)
    if (!entry) return
    this.terminate(entry, 'closed')
  }

  /** Buffered messages strictly after `offset` (offset = last-seen index, -1 for none seen). */
  readSince(sessionId: string, offset: number): { messages: AcpBufferedMessage[]; latestIndex: number } {
    const entry = this.entries.get(sessionId)
    if (!entry) return { messages: [], latestIndex: -1 }
    const firstIndex = entry.buffer[0]?.index ?? entry.nextIndex
    const start = Math.max(0, Math.min(entry.buffer.length, offset - firstIndex + 1))
    const messages = entry.buffer.slice(start)
    const latestIndex = entry.nextIndex - 1
    return { messages, latestIndex }
  }

  pendingRequestsFor(sessionId: string): AcpPendingRequest[] {
    const entry = this.entries.get(sessionId)
    if (!entry) return []
    return [...entry.pendingRequests.values()]
  }

  resolvePermission(sessionId: string, requestId: string, response: RequestPermissionResponse): void {
    const entry = this.entries.get(sessionId)
    if (!entry) return
    const resolver = entry.pendingResolvers.get(requestId)
    if (!resolver || resolver.method !== 'session/request_permission') return
    entry.pendingResolvers.delete(requestId)
    entry.pendingRequests.delete(requestId)
    entry.lastActivityAt = Date.now()
    resolver.resolve(response)
  }

  resolveElicitation(sessionId: string, requestId: string, response: CreateElicitationResponse): void {
    const entry = this.entries.get(sessionId)
    if (!entry) return
    const resolver = entry.pendingResolvers.get(requestId)
    if (!resolver || resolver.method !== 'elicitation/create') return
    entry.pendingResolvers.delete(requestId)
    entry.pendingRequests.delete(requestId)
    entry.lastActivityAt = Date.now()
    resolver.resolve(response)
  }

  /**
   * Translates the shared cross-provider 'once'|'always'|'reject' vocabulary
   * (lib/permissions.ts's PermissionResponse) into the ACP outcome for this
   * specific request, by matching against the option kinds the agent
   * actually offered in its session/request_permission call — mirrors
   * lib/acpAgent.ts's resolvePermission, direction reversed (there,
   * brumby issues the request; here, it answers one).
   */
  respondPermissionDecision(sessionId: string, requestId: string, decision: 'once' | 'always' | 'reject'): void {
    const entry = this.entries.get(sessionId)
    const pending = entry?.pendingRequests.get(requestId)
    if (!entry || !pending || pending.method !== 'session/request_permission') return
    const request = pending.params as RequestPermissionRequest
    const wantKind = decision === 'always' ? 'allow_always' : decision === 'once' ? 'allow_once' : 'reject_once'
    const fallbackKind = decision === 'reject' ? 'reject_always' : 'allow_once'
    const option = request.options.find((o) => o.kind === wantKind) ?? request.options.find((o) => o.kind === fallbackKind)
    const outcome: RequestPermissionResponse['outcome'] = option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' }
    this.resolvePermission(sessionId, requestId, { outcome })
  }

  /** Declines an elicitation — used for questions/elicitations, which this
   * transport surfaces but doesn't yet answer with structured content (see
   * lib/acpAgent.ts's declineQuestion for the equivalent reverse-direction
   * fallback). */
  declineElicitation(sessionId: string, requestId: string): void {
    this.resolveElicitation(sessionId, requestId, { action: 'decline' })
  }

  isAlive(sessionId: string): boolean {
    return this.entries.get(sessionId)?.alive ?? false
  }

  private rememberModels(entry: AcpPoolEntry): void {
    const state = modelStateOf(entry.configOptions)
    if (state) lastModelStateByAgent.set(entry.agentKey, state)
  }

  modelState(sessionId: string): AcpModelState | null {
    const entry = this.entries.get(sessionId)
    return entry?.alive ? modelStateOf(entry.configOptions) : null
  }

  /**
   * Selects a model the agent advertised. A model it did not advertise is
   * refused here rather than sent: an agent may accept an unknown value and
   * fail the prompt instead, which reads as the turn breaking for no reason.
   */
  async setModel(sessionId: string, model: string): Promise<void> {
    const entry = this.entries.get(sessionId)
    if (!entry?.alive) return
    const option = modelOption(entry.configOptions)
    if (!option || option.currentValue === model) return
    const state = modelStateOf(entry.configOptions)!
    if (!state.models.some((choice) => choice.value === model)) {
      throw new Error(`This agent does not offer the model "${model}". It offers ${state.models.length} others; pick one from the model list.`)
    }
    const response = await entry.ctx.request('session/set_config_option', { sessionId: entry.session.sessionId, configId: option.id, value: model })
    entry.configOptions = response.configOptions
    this.rememberModels(entry)
  }
}

declare global {
  // ACP entries own subprocess groups, update pumps, and pending UI requests.
  // Preserve the pool across Next.js development reloads so a module refresh
  // cannot orphan live agent processes behind an unreachable local singleton.
  // eslint-disable-next-line no-var
  var __brumbyAcpClientPool: AcpClientPool | undefined
}

function getPool(): AcpClientPool {
  if (!globalThis.__brumbyAcpClientPool) {
    globalThis.__brumbyAcpClientPool = new AcpClientPool()
  }
  return globalThis.__brumbyAcpClientPool
}

export function acquireAcpSession(sessionId: string, agentKind: AcpAgentKind, cwd: string, mcpServers?: AcpMcpServer[]): Promise<AcpPoolEntry> {
  return getPool().acquire(sessionId, agentKind, cwd, mcpServers)
}

export function peekAcpSession(sessionId: string): AcpPoolEntry | null {
  return getPool().peek(sessionId)
}

export function sendAcpPrompt(sessionId: string, text: string): void {
  getPool().sendPrompt(sessionId, text)
}

export function interruptAcpSession(sessionId: string): Promise<void> {
  return getPool().interrupt(sessionId)
}

export function closeAcpSession(sessionId: string): Promise<void> {
  return getPool().close(sessionId)
}

export function readAcpMessagesSince(sessionId: string, offset: number): { messages: AcpBufferedMessage[]; latestIndex: number } {
  return getPool().readSince(sessionId, offset)
}

export function waitForAcpActivity(sessionId: string, afterIndex: number, timeoutMs: number, signal?: AbortSignal): Promise<void> {
  return getPool().waitForActivity(sessionId, afterIndex, timeoutMs, signal)
}

export function acpPendingRequests(sessionId: string): AcpPendingRequest[] {
  return getPool().pendingRequestsFor(sessionId)
}

export function resolveAcpPermission(sessionId: string, requestId: string, response: RequestPermissionResponse): void {
  getPool().resolvePermission(sessionId, requestId, response)
}

export function respondAcpPermissionDecision(sessionId: string, requestId: string, decision: 'once' | 'always' | 'reject'): void {
  getPool().respondPermissionDecision(sessionId, requestId, decision)
}

export function declineAcpElicitation(sessionId: string, requestId: string): void {
  getPool().declineElicitation(sessionId, requestId)
}

export function resolveAcpElicitation(sessionId: string, requestId: string, response: CreateElicitationResponse): void {
  getPool().resolveElicitation(sessionId, requestId, response)
}

/** The live session's models, else the last list this agent gave, else null. */
export function acpModelState(sessionId: string, agentKind: AcpAgentKind): AcpModelState | null {
  return getPool().modelState(sessionId) ?? lastModelStateByAgent.get(acpAgentKey(agentKind)) ?? null
}

export function setAcpSessionModel(sessionId: string, model: string): Promise<void> {
  return getPool().setModel(sessionId, model)
}

export function isAcpSessionAlive(sessionId: string): boolean {
  return getPool().isAlive(sessionId)
}

export function acpPoolSize(): number {
  return getPool().size
}

registerProviderDiagnostics('acp:client', () => ({ acpPool: acpPoolSize() }))
