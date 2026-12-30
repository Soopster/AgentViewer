import path from 'node:path'
import { hasResearchToolPolicy, RESEARCH_FILE_TOOLS } from './sessionResearchPolicy'
import { registerProviderDiagnostics } from './providerDiagnostics'
import {
  CopilotClient,
  RuntimeConnection,
  approveAll,
  type CopilotClientOptions,
  type CopilotSession,
  type PermissionHandler,
  type SessionOptionsBase,
  type TelemetryConfig,
  type CustomAgentConfig,
  type ElicitationHandler,
  type AutoTier,
} from '@microsoft/copilot-sdk'
import { getCoordinatorCopilotTools } from './coordinatorCopilotTools'
import { unpackedPackage } from './packedPackage'
import { selectIdleProviderPoolEvictions } from './providerPoolPolicy'
import { clearWaitingSession, getRunningSession, setWaitingSession } from './sessionRuntime'

function normalizedEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function wrapCopilotError(error: unknown): Error {
  const detail = error instanceof Error ? error.message : 'Unknown Copilot error'
  if (/ENOENT|spawn|not found|@github\/copilot/i.test(detail)) {
    return new Error(
      `Failed to start GitHub Copilot CLI. Options:\n` +
        `  • Set COPILOT_CLI_URL to a protocol-4 Copilot server (e.g. COPILOT_CLI_URL=tcp://localhost:3000)\n` +
        `  • Set COPILOT_CLI_PATH to a protocol-4 Copilot CLI binary\n` +
        `Original error: ${detail}`,
    )
  }
  return new Error(`GitHub Copilot provider unavailable. ${detail}`)
}

function isEnvFlagEnabled(value: string | undefined): boolean {
  if (!value) return false
  const normalized = value.trim().toLowerCase()
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on'
}

function readCustomAgents(): CustomAgentConfig[] | undefined {
  const raw = normalizedEnv(process.env.COPILOT_CUSTOM_AGENTS)
  if (!raw) return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return undefined
    const agents = parsed.filter((entry): entry is CustomAgentConfig => {
      if (!entry || typeof entry !== 'object') return false
      const value = entry as Record<string, unknown>
      return typeof value.name === 'string' && value.name.trim().length > 0 && typeof value.prompt === 'string'
    })
    return agents.length > 0 ? agents : undefined
  } catch {
    return undefined
  }
}

function readCopilotTelemetry(): TelemetryConfig | undefined {
  const filePath = normalizedEnv(process.env.COPILOT_OTEL_FILE)
  const otlpEndpoint = normalizedEnv(process.env.COPILOT_OTEL_ENDPOINT)
  if (!filePath && !otlpEndpoint) return undefined
  return {
    ...(filePath ? { filePath, exporterType: 'file' } : {}),
    ...(otlpEndpoint ? { otlpEndpoint, exporterType: 'otlp-http' } : {}),
    sourceName: 'brumby.copilot',
    captureContent: isEnvFlagEnabled(process.env.COPILOT_OTEL_CAPTURE_CONTENT),
  }
}

function readCopilotAutoTier(): AutoTier | undefined {
  const tier = normalizedEnv(process.env.COPILOT_AUTO_TIER)?.toLowerCase()
  if (tier === 'efficiency' || tier === 'balance' || tier === 'intelligence' || tier === 'fast') return tier
  return undefined
}

/** The desktop app's copy of the runtime the SDK otherwise finds itself. */
async function packagedRuntime(): Promise<string | undefined> {
  const platform = `${process.platform}-${process.arch}`
  const folder = await unpackedPackage(`@microsoft/copilot-sdk-${platform}`)
  return folder ? path.join(folder, 'prebuilds', platform, `copilot-runtime${process.platform === 'win32' ? '.exe' : ''}`) : undefined
}

async function createClientOptions(): Promise<CopilotClientOptions> {
  const cliUrl = normalizedEnv(process.env.COPILOT_CLI_URL)
  const cliPath = normalizedEnv(process.env.COPILOT_CLI_PATH)
  let runtime: RuntimeConnection
  if (cliUrl) {
    const endpoint = new URL(cliUrl.includes('://') ? cliUrl : `tcp://${cliUrl}`)
    const port = Number(endpoint.port || (endpoint.protocol === 'http:' ? 80 : 0))
    if (
      !['tcp:', 'http:'].includes(endpoint.protocol) ||
      !endpoint.hostname ||
      port < 1 ||
      port > 65535 ||
      (endpoint.pathname && endpoint.pathname !== '/') ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    ) {
      throw new Error('COPILOT_CLI_URL must identify a plaintext Copilot TCP host and port')
    }
    runtime = RuntimeConnection.forTcp(endpoint.hostname.replace(/^\[(.*)\]$/, '$1'), port)
  } else {
    const command = cliPath ?? (await packagedRuntime())
    runtime = RuntimeConnection.forSpawnedStdio(command ? { path: command } : undefined)
  }
  return { mode: 'coding-agent', runtime, observability: { logLevel: 'error', telemetry: readCopilotTelemetry() } }
}

// Session-level config shared by both createSession (new sessions) and
// resumeSession (when an existing session becomes active) — SessionOptionsBase
// covers both. excludedBuiltinAgents/sessionLimits are opt-in via env since
// they change what the agent can do; enableCitations is safe to default on,
// since it's a no-op for providers that don't support it and copilotMapper's
// applyCitations already renders the result as a plain sources footer.
export function copilotSessionConfigOverrides(sessionId?: string): SessionOptionsBase {
  const overrides: SessionOptionsBase = {
    inference: { enableCitations: true },
    enableConfigDiscovery: true,
    // SDK 1.0.11 captures a preimage before each tool-driven file mutation.
    // Supplying this on create starts a complete rewind history; re-supplying
    // it on resume keeps eligible sessions tracking without breaking older
    // sessions whose pre-upgrade turns have no recoverable baseline.
    filesystem: { trackFileChanges: true },
  }

  // SDK 1.0.14 adds the latency-focused `fast` tier. The runtime accepts a
  // tier only with the `auto` model, so the explicit env opt-in selects both
  // on create and resume. Existing sessions keep their model when unset.
  const autoTier = readCopilotAutoTier()
  if (autoTier) {
    overrides.model = 'auto'
    overrides.github = { capi: { autoTier } }
  }

  // Coordinator sessions get their coord_* tools registered by session id
  // (see lib/coordinatorCopilotTools.ts) right after beginExecutionPhase
  // creates them, before the first resumeSession call — every other Copilot
  // session (sessionId omitted at the initial createSession call, or simply
  // not a coordinator participant) gets none.
  const coordinatorTools = sessionId ? getCoordinatorCopilotTools(sessionId) : undefined
  if (coordinatorTools?.length) {
    overrides.tools = { definitions: coordinatorTools as NonNullable<SessionOptionsBase['tools']>['definitions'] }
  }

  const customAgents = readCustomAgents()
  if (customAgents) overrides.agents = { definitions: customAgents }

  if (isEnvFlagEnabled(process.env.COPILOT_AUTO_APPROVE_PLAN)) {
    overrides.interaction = {
      onExitPlanModeRequest: (request) => ({ approved: true, selectedAction: request.recommendedAction }),
    }
  }
  if (isEnvFlagEnabled(process.env.COPILOT_AUTO_MODE_SWITCH)) {
    overrides.interaction = { ...overrides.interaction, onAutoModeSwitchRequest: () => 'yes' }
  }

  const excludedAgents = normalizedEnv(process.env.COPILOT_EXCLUDED_AGENTS)
  if (excludedAgents) {
    overrides.agents = {
      ...overrides.agents,
      excludedBuiltinAgents: excludedAgents
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    }
  }

  const maxAiCredits = Number(normalizedEnv(process.env.COPILOT_MAX_AI_CREDITS))
  if (Number.isFinite(maxAiCredits) && maxAiCredits > 0) {
    overrides.execution = { limits: { maxAiCredits } }
  }

  // Grant read/write access to extra directories beyond the session's working
  // directory — e.g. a coordinator teammate's worktree plus the shared repo
  // checkout. Must be re-supplied on every resume (the SDK doesn't persist it).
  const additionalDirectories = normalizedEnv(process.env.COPILOT_ADDITIONAL_DIRECTORIES)
  if (additionalDirectories) {
    overrides.filesystem = {
      ...overrides.filesystem,
      additionalDirectories: additionalDirectories
        .split(',')
        .map((dir) => dir.trim())
        .filter(Boolean),
    }
  }

  return overrides
}

export function copilotIntegrationDiagnostics(sessionId?: string): string[] {
  const items = ['Config discovery enabled']
  if (readCustomAgents()) items.push('Custom agents configured')
  if (readCopilotTelemetry()) items.push('OpenTelemetry tracing enabled')
  else items.push('OpenTelemetry tracing disabled (set COPILOT_OTEL_FILE or COPILOT_OTEL_ENDPOINT)')
  if (isEnvFlagEnabled(process.env.COPILOT_AUTO_APPROVE_PLAN)) items.push('Plan exit auto-approval enabled')
  if (isEnvFlagEnabled(process.env.COPILOT_AUTO_MODE_SWITCH)) items.push('Rate-limit auto-mode switching enabled')
  if (normalizedEnv(process.env.COPILOT_ADDITIONAL_DIRECTORIES)) items.push('Additional directories granted')
  const autoTier = readCopilotAutoTier()
  if (autoTier) items.push(`Auto model routing tier: ${autoTier}`)
  const stopReason = sessionId ? copilotLastStopReason.get(sessionId) : undefined
  if (stopReason) items.push(`Last agent stop: ${stopReason}`)
  return items
}

// The Copilot SDK only accepts a permission handler at resume time, but our
// warm session pool resumes once and reuses the session across turns — some
// turns auto-approve, others route through an interactive bridge. We resume
// with a stable dispatcher that reads the current handler from this map so a
// turn can swap behavior without forcing a re-resume.
type CopilotPoolEntry = {
  session: CopilotSession
  lastUsed: number
  activeUses: number
  timer: ReturnType<typeof setTimeout> | null
  /** Unsubscribes the background-task watcher; see `refreshCopilotBackgroundTasks`. */
  stopBackgroundWatch?: () => void
}

declare global {
  // Copilot's client and streaming sessions retain JSON-RPC subscriptions and
  // permission dispatch closures. Preserve the complete runtime across Next.js
  // reloads so new routes keep controlling the same live provider objects.
  // eslint-disable-next-line no-var
  var __brumbyCopilotPermissionHandlers: Map<string, PermissionHandler> | undefined
  // eslint-disable-next-line no-var
  var __brumbyCopilotElicitationHandlers: Map<string, ElicitationHandler> | undefined
  // eslint-disable-next-line no-var
  var __brumbyCopilotClientPromise: Promise<CopilotClient> | undefined
  // eslint-disable-next-line no-var
  var __brumbyCopilotSessionPool: Map<string, CopilotPoolEntry> | undefined
  // eslint-disable-next-line no-var
  var __brumbyCopilotSessionInflight: Map<string, Promise<CopilotSession>> | undefined
  // eslint-disable-next-line no-var
  var __brumbyCopilotLastStopReason: Map<string, string> | undefined
}

const copilotPermissionHandlers =
  globalThis.__brumbyCopilotPermissionHandlers ?? (globalThis.__brumbyCopilotPermissionHandlers = new Map<string, PermissionHandler>())
const copilotElicitationHandlers =
  globalThis.__brumbyCopilotElicitationHandlers ?? (globalThis.__brumbyCopilotElicitationHandlers = new Map<string, ElicitationHandler>())
// AgentStop fires once per turn when the top-level agent reaches a natural
// terminal stop (not aborted, not blocked by a rejected tool) — a definitive
// completion signal the event stream's turn_end doesn't distinguish from an
// interrupted/errored end. Last reason per session, surfaced in diagnostics.
const copilotLastStopReason = globalThis.__brumbyCopilotLastStopReason ?? (globalThis.__brumbyCopilotLastStopReason = new Map<string, string>())

export function getCopilotLastStopReason(sessionId: string): string | undefined {
  return copilotLastStopReason.get(sessionId)
}

export function setCopilotPermissionHandler(sessionId: string, handler: PermissionHandler): void {
  copilotPermissionHandlers.set(sessionId, handler)
}

export function clearCopilotPermissionHandler(sessionId: string): void {
  copilotPermissionHandlers.delete(sessionId)
}

export function setCopilotElicitationHandler(sessionId: string, handler: ElicitationHandler): void {
  copilotElicitationHandlers.set(sessionId, handler)
}

export function clearCopilotElicitationHandler(sessionId: string): void {
  copilotElicitationHandlers.delete(sessionId)
}

/**
 * Inject text into Copilot's current agentic loop. `immediate` is the SDK's
 * native steering mode; the default `enqueue` would start a separate run after
 * the current one and duplicate Brumby's own durable follow-up queue.
 */
export async function steerCopilotSession(session: Pick<CopilotSession, 'send'>, text: string): Promise<string> {
  return session.send({ prompt: text, mode: 'immediate' })
}

async function createClient(): Promise<CopilotClient> {
  let client: CopilotClient
  try {
    client = new CopilotClient(await createClientOptions())
  } catch (error) {
    throw wrapCopilotError(error)
  }
  try {
    await client.start()
    return client
  } catch (error) {
    await client.forceStop().catch(() => {})
    throw wrapCopilotError(error)
  }
}

export async function getCopilotClient(): Promise<CopilotClient> {
  if (!globalThis.__brumbyCopilotClientPromise) {
    const client = createClient().catch((error) => {
      if (globalThis.__brumbyCopilotClientPromise === client) {
        globalThis.__brumbyCopilotClientPromise = undefined
      }
      throw error
    })
    globalThis.__brumbyCopilotClientPromise = client
  }
  return globalThis.__brumbyCopilotClientPromise
}

type CopilotRewindSession = Pick<CopilotSession, 'rpc'>

export type CopilotFileRewindResult = {
  mode: 'rewind'
  canRewind: boolean
  filesChanged: string[]
  outcome?: string
  warning?: string
  error?: string
}

function copilotRewindUnavailableMessage(reason: string | undefined): string {
  if (reason === 'session-busy') return 'Copilot is still working; retry rewind after the turn finishes.'
  if (reason === 'file-change-tracking-disabled') {
    return 'This Copilot session predates file-change tracking and has no recoverable file baseline.'
  }
  if (reason === 'unsupported-remote-session') return 'Copilot cannot rewind files for remote-backed sessions.'
  return reason ? `Copilot rewind is unavailable: ${reason}` : 'Copilot rewind is unavailable for this session.'
}

/** Preview or apply Copilot's native conversation-and-files rewind. */
export async function rewindCopilotSessionFiles(session: CopilotRewindSession, eventId: string, dryRun: boolean): Promise<CopilotFileRewindResult> {
  const preview = await session.rpc.history.previewRewind({ eventId })
  const filesChanged = preview.files.map((file) => file.path)
  if (!preview.available) {
    return {
      mode: 'rewind',
      canRewind: false,
      filesChanged,
      error: copilotRewindUnavailableMessage(preview.reason),
    }
  }
  if (dryRun) return { mode: 'rewind', canRewind: true, filesChanged }

  const result = await session.rpc.history.rewind({ eventId, mode: 'conversation-and-files' })
  if (result.outcome === 'success') {
    return { mode: 'rewind', canRewind: true, filesChanged, outcome: result.outcome }
  }
  if (result.outcome === 'checkpoint-cleanup-failed' || result.outcome === 'snapshot-prune-failed') {
    return {
      mode: 'rewind',
      canRewind: true,
      filesChanged,
      outcome: result.outcome,
      warning: result.error ?? `Copilot rewind completed with ${result.outcome}.`,
    }
  }
  return {
    mode: 'rewind',
    canRewind: false,
    filesChanged,
    outcome: result.outcome,
    error: result.error ?? copilotRewindUnavailableMessage(result.outcome),
  }
}

async function resumeCopilotSession(sessionId: string): Promise<CopilotSession> {
  const client = await getCopilotClient()
  const defaults = copilotSessionConfigOverrides(sessionId)
  try {
    return await client.resumeSession(sessionId, {
      ...defaults,
      permissions: {
        onRequest: async (request, invocation) => {
          // Plugins answer first (lib/plugins/permissionBridge.ts); only a session
          // that has a handler (a live turn the person watches) is asked about.
          const handler = copilotPermissionHandlers.get(sessionId)
          if (handler) {
            const raw = request as unknown as Record<string, unknown>
            const { askPluginsAboutPermission } = await import('./plugins/permissionBridge')
            const decided = await askPluginsAboutPermission('copilot', sessionId, {
              toolName: typeof raw.toolName === 'string' ? raw.toolName : typeof raw.kind === 'string' ? raw.kind : undefined,
              kind: raw.kind === 'shell' ? 'command' : raw.kind === 'write' ? 'file' : raw.kind === 'url' ? 'network' : undefined,
              input: raw,
              ...(typeof raw.fullCommandText === 'string' ? { command: raw.fullCommandText } : {}),
              ...(typeof raw.fileName === 'string' ? { paths: [raw.fileName] } : {}),
              ...(typeof raw.intention === 'string' ? { title: raw.intention } : {}),
            })
            if (decided?.decision === 'allow') return { kind: 'approve-once' }
            if (decided?.decision === 'deny') return { kind: 'reject', feedback: decided.reason ?? `Denied by the ${decided.pluginId} plugin` }
          }
          return (handler ?? approveAll)(request, invocation)
        },
      },
      interaction: {
        ...defaults.interaction,
        onElicitationRequest: (context) => copilotElicitationHandlers.get(sessionId)?.(context) ?? { action: 'decline' },
      },
      hooks: {
        handlers: {
          onAgentStop: (input) => {
            if (input.stopReason) copilotLastStopReason.set(sessionId, input.stopReason)
          },
        },
      },
      github: { ...defaults.github, telemetryEnabled: false },
      events: { streaming: true },
      ...(hasResearchToolPolicy('copilot', sessionId) ? { tools: { ...defaults.tools, availableTools: [...RESEARCH_FILE_TOOLS] } } : {}),
    })
  } catch (error) {
    throw wrapCopilotError(error)
  }
}

// ---- Warm session pool ----
//
// The Copilot CLI keeps its session JSON-RPC connection alive between turns;
// re-running resumeSession on every send adds noticeable latency. We cache one
// streaming-enabled session per sessionId and let callers subscribe via the
// session's native `on()` API per turn. Evicted after TTL to bound memory.
const COPILOT_SESSION_TTL_MS = 5 * 60 * 1000
const COPILOT_SESSION_POOL_MAX = 8
const copilotSessionPool = globalThis.__brumbyCopilotSessionPool ?? (globalThis.__brumbyCopilotSessionPool = new Map<string, CopilotPoolEntry>())
const copilotSessionInflight =
  globalThis.__brumbyCopilotSessionInflight ?? (globalThis.__brumbyCopilotSessionInflight = new Map<string, Promise<CopilotSession>>())

/** Number of warm Copilot sessions currently pooled. Diagnostics only. */
export function copilotPoolSize(): number {
  return copilotSessionPool.size
}

export function selectCopilotPoolEvictions(
  entries: readonly { sessionId: string; lastUsed: number; activeUses: number }[],
  maxEntries = COPILOT_SESSION_POOL_MAX,
  protectedSessionId?: string,
): string[] {
  return selectIdleProviderPoolEvictions(
    entries.map((entry) => ({
      key: entry.sessionId,
      lastUsed: entry.lastUsed,
      active: entry.activeUses > 0,
    })),
    maxEntries,
    protectedSessionId,
  )
}

function enforceCopilotPoolLimit(protectedSessionId?: string): void {
  const evictions = selectCopilotPoolEvictions(
    Array.from(copilotSessionPool, ([sessionId, entry]) => ({
      sessionId,
      lastUsed: entry.lastUsed,
      activeUses: entry.activeUses,
    })),
    COPILOT_SESSION_POOL_MAX,
    protectedSessionId,
  )
  for (const sessionId of evictions) {
    const entry = copilotSessionPool.get(sessionId)
    if (!entry || entry.activeUses > 0) continue
    if (entry.timer) clearTimeout(entry.timer)
    copilotSessionPool.delete(sessionId)
    clearCopilotPermissionHandler(sessionId)
    clearCopilotElicitationHandler(sessionId)
    copilotLastStopReason.delete(sessionId)
    void entry.session.disconnect().catch(() => {})
  }
}

function scheduleCopilotEviction(sessionId: string): void {
  const entry = copilotSessionPool.get(sessionId)
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  entry.timer = setTimeout(async () => {
    const current = copilotSessionPool.get(sessionId)
    if (!current) return
    if (current.activeUses > 0 || Date.now() - current.lastUsed < COPILOT_SESSION_TTL_MS) {
      scheduleCopilotEviction(sessionId)
      return
    }
    copilotSessionPool.delete(sessionId)
    clearCopilotPermissionHandler(sessionId)
    clearCopilotElicitationHandler(sessionId)
    copilotLastStopReason.delete(sessionId)
    await current.session.disconnect().catch(() => {})
  }, COPILOT_SESSION_TTL_MS)
  if (typeof entry.timer === 'object' && entry.timer && 'unref' in entry.timer) {
    ;(entry.timer as { unref: () => void }).unref()
  }
}

/**
 * Protect a warm session for the complete composer turn, not just acquisition.
 * Long-running Copilot agents regularly outlive the five-minute idle TTL.
 */
export function retainCopilotSession(sessionId: string, session: CopilotSession): () => void {
  const entry = copilotSessionPool.get(sessionId)
  if (!entry || entry.session !== session) return () => {}
  entry.activeUses += 1
  entry.lastUsed = Date.now()
  scheduleCopilotEviction(sessionId)
  let released = false
  return () => {
    if (released) return
    released = true
    const current = copilotSessionPool.get(sessionId)
    if (!current || current.session !== session) return
    current.activeUses = Math.max(0, current.activeUses - 1)
    current.lastUsed = Date.now()
    scheduleCopilotEviction(sessionId)
    enforceCopilotPoolLimit(sessionId)
  }
}

/**
 * The pooled session for an id, or null — never a spawn. Resuming a Copilot
 * session costs 1.4-7.8s and appends a `session.resume` event to its history,
 * so a read that only wants to *decorate* its answer must be able to ask
 * whether the runtime is already up rather than bringing one up to find out.
 */
export function peekCopilotSession(sessionId: string): CopilotSession | null {
  const entry = copilotSessionPool.get(sessionId)
  if (!entry) return null
  entry.lastUsed = Date.now()
  scheduleCopilotEviction(sessionId)
  return entry.session
}

/**
 * Mark a Copilot session "waiting" while background tasks it started are still
 * running after its turn ended — the counterpart of Claude's Stop-hook
 * `background_tasks`. Herdr had Copilot panes read as idle while background
 * agents were still due to report back (herdr #3291), which ended waits early.
 *
 * Only an idle session is marked: the waiting registry also feeds the TUI
 * attention inbox, and a session with a live turn is running, not waiting.
 * Tasks the session reports `idle` are waiting for input rather than working,
 * so they do not count.
 */
export async function refreshCopilotBackgroundTasks(sessionId: string, session: CopilotSession): Promise<void> {
  // Fast path: `background_tasks_changed` fires throughout a live turn, and a
  // running session is never marked waiting. The check after the RPC is the
  // one that matters, for a turn starting while the list is in flight.
  if (getRunningSession(sessionId)) return
  let tasks: Awaited<ReturnType<CopilotSession['rpc']['tasks']['list']>>['tasks']
  try {
    tasks = (await session.rpc.tasks.list()).tasks
  } catch {
    return
  }
  if (getRunningSession(sessionId)) return
  const live = tasks.filter((task) => task.status === 'running')
  if (live.length === 0) {
    setWaitingSession({ sessionId, provider: 'copilot', backgroundTasks: [], sessionCrons: [] })
    await (await import('./agentCoordination')).recordCoordinatorBackgroundObservation(sessionId)
    return
  }
  setWaitingSession({
    sessionId,
    provider: 'copilot',
    // Same vocabulary as Claude's summaries, so one classifier reads both.
    backgroundTasks: live.map((task) => ({
      id: task.id,
      type: task.type === 'agent' ? 'subagent' : task.type,
      status: task.status,
      description: task.description,
    })),
    sessionCrons: [],
  })
  await (await import('./agentCoordination')).recordCoordinatorBackgroundObservation(sessionId)
}

/**
 * A background task can finish long after the turn that started it, when that
 * turn's own listener is gone — so the pooled session keeps this one.
 */
export function watchCopilotBackgroundTasks(sessionId: string, session: CopilotSession): () => void {
  return session.on((event) => {
    if (event.type === 'session.background_tasks_changed') void refreshCopilotBackgroundTasks(sessionId, session)
    else if (event.type === 'assistant.turn_start') clearWaitingSession(sessionId)
  })
}

export async function acquireCopilotSession(sessionId: string): Promise<CopilotSession> {
  const cached = copilotSessionPool.get(sessionId)
  if (cached) {
    cached.lastUsed = Date.now()
    scheduleCopilotEviction(sessionId)
    return cached.session
  }
  const inflight = copilotSessionInflight.get(sessionId)
  if (inflight) return inflight
  const build = resumeCopilotSession(sessionId).then((session) => {
    const entry: CopilotPoolEntry = {
      session,
      lastUsed: Date.now(),
      activeUses: 0,
      timer: null,
    }
    entry.stopBackgroundWatch = watchCopilotBackgroundTasks(sessionId, session)
    copilotSessionPool.set(sessionId, entry)
    scheduleCopilotEviction(sessionId)
    enforceCopilotPoolLimit(sessionId)
    return session
  })
  copilotSessionInflight.set(sessionId, build)
  build.finally(() => copilotSessionInflight.delete(sessionId)).catch(() => {})
  return build
}

export async function evictCopilotSession(sessionId: string): Promise<void> {
  await copilotSessionInflight.get(sessionId)?.catch(() => {})
  const entry = copilotSessionPool.get(sessionId)
  if (!entry) return
  if (entry.timer) clearTimeout(entry.timer)
  copilotSessionPool.delete(sessionId)
  entry.stopBackgroundWatch?.()
  clearWaitingSession(sessionId)
  clearCopilotPermissionHandler(sessionId)
  clearCopilotElicitationHandler(sessionId)
  copilotLastStopReason.delete(sessionId)
  await entry.session.disconnect().catch(() => {})
}

registerProviderDiagnostics('copilot:client', () => ({ copilotPool: copilotPoolSize() }))
