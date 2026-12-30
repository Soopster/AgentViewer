import { isCoordinatorProvider } from './extensions/providers/catalog'
import { coordinatorWaitingPolicy } from './coordinatorWaitingPolicy'
import { PROVIDER_COOLDOWN_SCHEMA, readProviderCooldown, deferCooldownDispatch, readCooldownDispatches } from './coordinatorProviderCooldowns'
import {
  EXECUTION_ATTEMPT_SCHEMA,
  beginExecutionAttempt,
  updateExecutionAttempt,
  readExecutionAttempts,
  executionCooldown,
  providerRetryAt,
  unresolvedExecutionAttempt,
  reconcileExecutionAttempts,
  saveExecutionSettings,
  readExecutionSettings,
} from './coordinatorExecutionAttempts'
import { coordinatorBackgroundWork, type CoordinatorDeadAgent } from './coordinatorInteractiveState'
import { markCoordinatorRejection } from './coordinatorRejection'
import { readCoordinatorCapabilities, validateCoordinatorSelection } from './coordinatorCapabilities'
import {
  checkoutContainsDependencySync,
  committedDependencySync,
  coordinatorCheckoutRevision,
  coordinatorDependencyRef,
  inheritedDependencyBase,
  readDependencyTip,
  resultGit,
  type StagedDependency,
} from './coordinatorResultGit'
// Coordinator for A2A 1.0 multi-agent runs, modeled on Claude Code agent teams:
// a LEAD session decomposes the prompt into a shared task list, named
// TEAMMATES (each in an isolated git worktree) self-claim tasks and work a
// continuous loop (claim → work → complete → claim next), a MAILBOX carries
// direct messages between agents (steered live into a running turn when
// possible), path LOCKS keep writers from overlapping, and the lead
// synthesizes everything into a run summary at the end.
//
// The ledger lives in SQLite (shared with the web API routes); the work loop
// (turn dispatch, message delivery, completion gating) runs in the process
// that started the run — the same process-local model as the running-turn
// registry.

import { execFile } from 'node:child_process'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { EventEmitter } from 'node:events'
import { link, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { jaccardSimilarity, queryOverlapScore, searchTokens } from './textSimilarity'
import { hostname } from 'node:os'
import {
  AGENT_PROTOCOL_VERSION,
  EXTERNAL_COORD_PROTOCOL_VERSION,
  MIN_EXTERNAL_COORD_PROTOCOL_VERSION,
  buildLeadInterventionPreamble,
  buildLeadPlanPreamble,
  buildLeadSynthesisPreamble,
  buildSdkToolsTickPrompt,
  buildTeammatePlanPreamble,
  buildTeammateTurnPreamble,
  fallbackTaskTemplates,
  formatSdkAssignment,
  sdkAssignmentBrief,
  formatInbox,
  formatProtocolMailboxMessage,
  interpolatePlaybookText,
  isValidPlaybookName,
  parseAgentProtocolEvents,
  parseRunPlaybook,
  playbookExpectsArgs,
  normalizeAcceptanceContract,
  taskStateFromStatus,
  type AgentProtocolEvent,
  type CreateExternalProtocolRunParams,
  type ExternalProtocolActionable,
  type ExternalProtocolCapabilities,
  type ExternalProtocolClient,
  type ExternalProtocolClaimResult,
  type ExternalProtocolCompletionResult,
  type ExternalProtocolIdentity,
  type ExternalProtocolInboxResult,
  type ExternalProtocolLockResult,
  type ExternalProtocolMessageResult,
  type ExternalProtocolMutationResult,
  type ExternalProtocolParticipant,
  type ExternalProtocolParticipantResult,
  type ExternalProtocolReleaseResult,
  type ExternalProtocolStatusResult,
  type ExternalProtocolContextResult,
  type ExternalProtocolTaskCreateResult,
  type ExternalProtocolWaitResult,
  type JoinExternalProtocolRunParams,
  type PlaybookSummary,
  type ProtocolAgent,
  type ProtocolAgentLivenessStatus,
  type ProtocolAgentRespondToMode,
  type ProtocolAgentStatus,
  type ProtocolContextMatch,
  type ProtocolDeliveryHint,
  type ProtocolLock,
  type ProtocolLockStatus,
  type ProtocolMessage,
  type ProtocolMessageKind,
  type ProtocolMessagePriority,
  type ProtocolFailureClass,
  type ProtocolPhaseRollup,
  type ProtocolRun,
  type ProtocolRunSnapshot,
  type ProtocolRunStatus,
  type ProtocolTask,
  type ProtocolTaskStatus,
  type ProtocolTaskTargetRole,
  type ProtocolAcceptanceContract,
  type ProtocolAutonomy,
  type ProtocolClaudeAgentPolicy,
  type ProtocolAttempt,
  type ProtocolNeedsDecision,
  type ProtocolLearningCandidate,
  type ProtocolPhaseReport,
  type ProtocolReviewReport,
  type ProtocolResumeCapsule,
  type ProtocolRunBudget,
  type ProtocolSeat,
  type ProtocolTaskReceipt,
  type ProtocolContextHandoff,
  type ProtocolUsageReceipt,
  type ProtocolVerificationReceipt,
  type ProtocolWorktreeCleanupResult,
  type RunPlaybook,
  type StartProtocolRunParams,
  type StartProtocolRunResult,
} from './agentProtocol'
import { permissionModeEscalation } from './claudeRuntimePolicy'
import { recordContextTransfer } from './contextTransfers'
import { computeRunRollup, describeRunRollup } from './coordinatorRollup'
import {
  unregisterCoordinatorRunTools,
  unregisterCoordinatorMcpServer,
  unregisterCoordinatorPiTools,
  unregisterCoordinatorCopilotTools,
  registerCoordinatorCodexTools,
  unregisterCoordinatorCodexTools,
  registerCoordinatorOpenCodeTools,
  unregisterCoordinatorOpenCodeTools,
  registerCoordinatorAcpTools,
  unregisterCoordinatorAcpTools,
} from './coordinatorProviderBindings'
import {
  registerCoordinatorMcpServer,
  registerCoordinatorPiTools,
  registerCoordinatorCopilotTools,
  buildCoordinatorCodexDynamicTools,
} from './coordinatorProviderBindings'

// Providers whose SDK supports registering real in-process tools for a
// pooled session (see lib/agentCoordinationSdkTools.ts) — presence in
// controller.sdkIdentities is the switch that sends the short
// buildSdkToolsTickPrompt instead of the old fenced ```a2a preamble. OpenCode
// only gets these tools when this app is hosting its own managed OpenCode
// server (lib/opencodeClient.ts's startManagedServer path) — a session
// attached to an externally-managed `opencode serve` never has the
// coordinator plugin loaded, so it silently falls back to the fenced-block
// protocol working exactly as before (no coord_* tools available).
const IN_PROCESS_TOOL_PROVIDERS = new Set<ProtocolRun['provider']>(['claude', 'pi', 'copilot', 'codex', 'opencode', 'acp'])

function registerCoordinatorToolsForProvider(
  provider: ProtocolRun['provider'],
  sessionId: string,
  identity: ExternalProtocolIdentity,
  providerInstanceId?: string,
): void {
  if (provider === 'claude') registerCoordinatorMcpServer(sessionId, identity, providerInstanceId)
  else if (provider === 'pi') registerCoordinatorPiTools(sessionId, identity, providerInstanceId)
  else if (provider === 'copilot') registerCoordinatorCopilotTools(sessionId, identity, providerInstanceId)
  else if (provider === 'codex') registerCoordinatorCodexTools(sessionId, identity, providerInstanceId)
  else if (provider === 'opencode') registerCoordinatorOpenCodeTools(sessionId, identity, providerInstanceId)
  else if (provider === 'acp') registerCoordinatorAcpTools(sessionId, identity, providerInstanceId)
}

function unregisterCoordinatorToolsForProvider(provider: ProtocolRun['provider'], sessionId: string, providerInstanceId?: string): void {
  if (provider === 'claude') unregisterCoordinatorMcpServer(sessionId, providerInstanceId)
  else if (provider === 'pi') unregisterCoordinatorPiTools(sessionId, providerInstanceId)
  else if (provider === 'copilot') unregisterCoordinatorCopilotTools(sessionId, providerInstanceId)
  else if (provider === 'codex') unregisterCoordinatorCodexTools(sessionId, providerInstanceId)
  else if (provider === 'opencode') unregisterCoordinatorOpenCodeTools(sessionId, providerInstanceId)
  else if (provider === 'acp') {
    unregisterCoordinatorAcpTools(sessionId, providerInstanceId)
    setAcpPermissionRule(sessionId, null)
  }
}

// Cleanup uses the durable run identity, so an ambient lead account cannot
// delete another team's same-native-ID binding or leave teammate aliases behind.
function unregisterCoordinatorToolsForSession(sessionId: string, runId: string, providerInstanceId?: string): void {
  unregisterCoordinatorRunTools(runId, sessionId, providerInstanceId)
}

// OpenCode's coordinator plugin only loads on a server this app spawns and
// owns (lib/opencodeClient.ts) — an attached externally-managed `opencode
// serve` never has it, so an opencode agent there must stay on the
// fenced-block path instead of being minted a token for tools that don't
// exist on that server.
async function inProcessToolsAvailable(provider: ProtocolRun['provider']): Promise<boolean> {
  if (!IN_PROCESS_TOOL_PROVIDERS.has(provider)) return false
  if (provider === 'opencode') return (await import('./opencodeClient')).isOpenCodeManagedServer()
  return true
}
import { isCoordinatorClientInvocation, writeCoordinatorSessionClient } from './coordinatorSessionClient'
import { getCoordinatorBridgeUrl } from './coordinatorBridgeServer'
import { currentProviderInstance, currentProviderInstanceId, resolveProviderInstance, withProviderInstance } from './providerInstances'
import { readCoordinatorProviderInstances } from './coordinatorCapabilities'
import { createNewViewSession, streamViewSessionTurn } from './sessionBackend'
import { setAcpPermissionRule } from './acpPermissionRules'
import { getRunningSessionInfo, readWaitingSessionObservation, interruptRunningSession, steerRunningSession } from './sessionRuntime'
import { readPendingTurnPermissions, readPendingTurnPrompts } from './sessionActivity'
import { coordinatorAttention } from './coordinatorAttention'
import {
  COORDINATION_DATA_DIR,
  COORDINATION_DB_FILE,
  parseJsonArray,
  parseJsonList,
  parseJsonObject,
  readInteractiveAttentionSync,
  readSnapshotMessagesSync,
  readSnapshotTasksSync,
  rowToLock,
  rowToMessage,
  rowToRun,
  rowToTask,
  type InteractiveAttentionSummary,
} from './coordinatorLedger'
import { COORDINATOR_START_STALL_MS } from './coordinatorInteractiveState'
import { isAgentProvider } from './provider'
import { createWorktreeTask, findRepoRoot, findWorktreeTaskForCwd, removeWorktreeTask, type WorktreeTask } from './worktreeTasks'
import type { AgentProvider } from './types'
import { createSerialQueue } from './serialQueue'

type SqliteDatabase = any
type Row = Record<string, unknown>

const DATA_DIR = COORDINATION_DATA_DIR
const DB_FILE = COORDINATION_DB_FILE
const LOCK_LEASE_MS = 20 * 60_000
// v11 → v12: protocol_push_configs table (A2A tasks/pushNotificationConfig/*)
// — a new IF-NOT-EXISTS table needs no ALTER migration, but the version bump
// keeps the meta row honest for anyone diagnosing schema drift.
// v15 → v16: last_report_at (reply guard — has this participant told the
// team anything since claiming its current task?), cancel_requested_at (lead
// can cancel a teammate's in-flight turn without releasing the task), and
// respond_to_mode/respond_to_allowlist_json (per-participant mailbox sender
// gating, mirroring buzz-acp's respond-to modes).
const SCHEMA_VERSION = 29
const EVENT_WINDOW = 300
const LOCK_HISTORY_WINDOW = 200
// Non-terminal tasks (pending/claimed/blocked) are always returned in full —
// that's exactly what claim eligibility and dependency display need. Terminal
// tasks (completed/failed/cancelled) are audit trail, windowed the same way
// LOCK_HISTORY_WINDOW bounds inactive locks, so a run that stays open for a
// long time (heavy discovered-work reuse, an autonomous loop that never
// finalizes) doesn't grow every coord_status/coord_wait payload — and the
// per-call DB/serialization cost with it — for the rest of its life.
// Bound detailed replay responses per participant. Compact operation records
// remain until run deletion so response eviction never permits re-execution.
const IDEMPOTENCY_WINDOW_PER_PARTICIPANT = Math.max(8, Number(process.env.BRUMBY_COORD_IDEMPOTENCY_WINDOW) || 512)
const LIVE_NOISE_WINDOW = Math.max(8, Number(process.env.BRUMBY_COORD_LIVE_NOISE_WINDOW) || 512)
const RUN_PRUNE_INTERVAL_MS = Math.max(100, Number(process.env.BRUMBY_COORD_PRUNE_INTERVAL_MS) || 60 * 60_000)
const PUSH_NOTIFICATION_TIMEOUT_MS = Math.max(100, Number(process.env.BRUMBY_COORD_PUSH_TIMEOUT_MS) || 5_000)
const GIT_OPERATION_TIMEOUT_MS = Math.max(1_000, Number(process.env.BRUMBY_COORD_GIT_TIMEOUT_MS) || 30_000)
const DATABASE_BUSY_TIMEOUT_MS = Math.max(100, Number(process.env.BRUMBY_COORD_DB_BUSY_TIMEOUT_MS) || 5_000)
const SESSION_INTERRUPT_TIMEOUT_MS = Math.max(100, Number(process.env.BRUMBY_COORD_SESSION_INTERRUPT_TIMEOUT_MS) || 5_000)
// In-process turns (lead/teammate sessions the TUI/web app hosts directly, as
// opposed to an external `coord worker` CLI) stream through drainAgentStream
// below. Unlike the external worker — which has always paired its provider
// tick with PROVIDER_TURN_TIMEOUT_MS/PROVIDER_INACTIVITY_TIMEOUT_MS — this
// path had no watchdog: a wedged pool subprocess that stops emitting chunks
// without closing its stream left turnInFlight set forever, and
// sweepIdleTeammates treats turnInFlight as "busy," so nothing ever reaped
// it. Same env vars as bin/brumby-coord-worker.mjs so one setting
// governs both spawn paths.
const AGENT_TURN_TIMEOUT_MS = Math.max(100, Number(process.env.BRUMBY_COORD_PROVIDER_TURN_TIMEOUT_MS) || 30 * 60_000)
const AGENT_TURN_INACTIVITY_TIMEOUT_MS = Math.max(100, Number(process.env.BRUMBY_COORD_PROVIDER_INACTIVITY_TIMEOUT_MS) || 10 * 60_000)
const EXTERNAL_AGENT_STALE_MS = Math.max(60_000, Number(process.env.BRUMBY_COORD_STALE_MS) || 5 * 60_000)
// Interactive CLI participants (an MCP-bridged chat session, not a `coord
// worker`) only reach the board between their own turns, so a single long tool
// call — a full typecheck or test suite — can outlast the worker reap window
// while the agent is very much alive and mid-task. Reaping on the worker timer
// releases its claimed task underneath running work; hold them to a longer one.
const INTERACTIVE_AGENT_STALE_MS = Math.max(EXTERNAL_AGENT_STALE_MS, Number(process.env.BRUMBY_COORD_INTERACTIVE_STALE_MS) || 20 * 60_000)
// Below this age (or an in-flight turn) an agent counts as "fresh" for
// message delivery hints; above EXTERNAL_AGENT_STALE_MS it's "dead" — same
// two-threshold shape as murmur's classify(), reusing the reap cutoff above
// as the dead boundary so the two notions of staleness stay in lockstep.
const DELIVERY_HINT_FRESH_MS = 90_000
const MAIL_SWEEP_INTERVAL_MS = 5_000
const DELIVERY_YIELD_EVERY = 25
const REPLY_ESCALATION_MS = 3 * 60_000
const STATUS_BATCH_THRESHOLD = 3
const STATUS_BATCH_MAX_WAIT_MS = 15_000
const SUPERVISION_CHECKPOINT_MS = Math.max(30_000, Number(process.env.BRUMBY_COORD_SUPERVISION_MS) || 90_000)
// One automatic re-dispatch when a teammate's turn ends mid-task; after that
// the teammate is marked blocked and the lead is notified (doc: teammates may
// stop on errors; the lead/user nudges or replaces them).
const MAX_TURN_NUDGES = 1
// A message wakes an idle recipient, and stays undelivered until the recipient
// reads its inbox. A teammate that never does — an agent with no working way to
// call coord_* — was therefore woken by the same message on every five-second
// sweep, for as long as the host stayed up. A message now buys one turn.
const MAX_MAIL_WAKES = 1
// Mid-run lead intervention turns (woken by teammate messages / stuck tasks).
// Bounded so a stuck teammate ↔ lead exchange can't ping-pong tokens forever;
// once exhausted, stuck tasks are auto-failed so the run reaches synthesis.
const MAX_LEAD_INTERVENTIONS = 3
// The whole team going idle with unfinished work on the board (see
// sweepIdleTeammates) is not a ping-pong risk — it happens at most once per
// genuine stall, and resolving it is the entire point of having a lead — so
// it draws from this small, separate budget instead of MAX_LEAD_INTERVENTIONS.
// Once this is also exhausted, the sweep fails the remaining tasks itself so
// the run always reaches synthesis instead of hanging forever.
const MAX_FORCED_INTERVENTIONS = 2
const TEAMMATE_NAMES = ['nova', 'orion', 'lyra', 'vega', 'atlas', 'rhea', 'iris', 'flint'] as const

/**
 * The first free teammate name, or undefined when every one is held.
 *
 * A retired participant does not hold its name — herdr's rule, where a name
 * follows the current pane occupant and is cleared when that agent exits, is
 * released or is replaced. Without it an interactive chat, which is long-lived
 * by design, refused its ninth delegation ("Teammate name pool exhausted")
 * with nothing running: eight stopped teammates still owned the pool.
 * `resolveRecipientsSync` already prefers the newest active holder of a name,
 * so mail follows the replacement rather than the retired one.
 *
 * A `done` teammate keeps its name while its session is still live, because
 * that is the teammate a follow-up reuses.
 */
export { availableTeammateName as __availableTeammateNameForSmoke }
function availableTeammateName(
  agents: readonly ProtocolAgent[],
  liveSessions?: ReadonlySet<string> | Map<string, string>,
): (typeof TEAMMATE_NAMES)[number] | undefined {
  const held = new Set(agents.filter((agent) => teammateHoldsName(agent, liveSessions)).map((agent) => agent.name))
  return TEAMMATE_NAMES.find((name) => !held.has(name))
}

/** Whether this participant still owns its name (see availableTeammateName). */
function teammateHoldsName(agent: ProtocolAgent, liveSessions?: ReadonlySet<string> | Map<string, string>): boolean {
  const live = liveSessions instanceof Map ? liveSessions.has(agent.id) : Boolean(liveSessions?.has(agent.id))
  return !['failed', 'stopped'].includes(agent.status) && (agent.status !== 'done' || live)
}

/**
 * Herdr's agent-name rule, `[a-z][a-z0-9_-]{0,31}`: short enough for a roster
 * row, safe to type after `@` or in `to`, and never mistaken for an agent id
 * (`agent-3`) or the reserved addresses `lead` and `all`.
 */
function normalizeTeammateName(value: string): string {
  const name = value.trim().toLowerCase()
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(name)) throw new Error('A teammate name is a lowercase letter then up to 31 letters, digits, - or _')
  if (name === 'lead' || name === 'all' || /^agent-\d+$/.test(name)) throw new Error(`${name} is reserved`)
  return name
}

let database: SqliteDatabase | null = null
let databaseOpenPromise: Promise<SqliteDatabase> | null = null
const queueWrite = createSerialQueue()

// Per-run work-loop state. Only exists in the process that started the run.
type RunController = {
  pinnedStaffingRetryAt?: Map<string, number>
  /** Human owns the lead conversation; only teammates receive automatic turns. */
  interactiveLeadId?: string
  runId: string
  prompt: string
  provider: ProtocolRun['provider']
  teammateProviders: ProtocolRun['provider'][]
  baseCwd: string
  maxAgents: number
  title?: string
  model?: string
  effort?: string
  /** Defaults belong to the account that selected them, even after lead failover. */
  modelSource?: { provider: AgentProvider; providerInstanceId: string }
  gateCommand?: string
  requirePlanApproval: boolean
  autonomy: ProtocolAutonomy
  requireReview: boolean
  acceptanceContract: ProtocolAcceptanceContract
  budget?: ProtocolRunBudget
  useWorktrees: boolean
  stopped: boolean
  synthesisStarted: boolean
  /** Highest finding rowid visible when synthesis began; older findings are not final summaries. */
  synthesisFindingFloorRowid: number
  interventionsUsed: number
  /** Separate, small budget for forced whole-team-idle wakes (see sweepIdleTeammates) — never blocked by unrelated stall/plan-review spend. */
  forcedInterventionsUsed: number
  turnInFlight: Set<string>
  /** agentId → latest (realized) session id for steering/interrupting. */
  sessionIds: Map<string, string>
  /** agentId → session still pending its first turn. */
  pendingSessions: Set<string>
  /** `${agentId}:${taskId}` → nudges used. */
  nudges: Map<string, number>
  /** message id → turns it has woken its recipient for. */
  mailWakes?: Map<string, number>
  /** agentId → coordinator note to prepend to the next dispatched turn. */
  dispatchNotes: Map<string, string>
  /** Providers that failed durably for each agent; prevents failover loops. */
  failedProviders: Map<string, Set<ProtocolRun['provider']>>
  /**
   * agentId → Coordinator identity for agents dispatched with real coord_*
   * tool calls (lib/agentCoordinationSdkTools.ts) instead of the fenced
   * ```a2a text protocol. Currently Claude-provider agents only — other
   * providers' in-process SDKs don't support in-process MCP servers, so they
   * keep using the fenced-block path. Presence in this map is the switch:
   * dispatch sends a short tick prompt instead of the full board/roster/inbox
   * preamble, and drainAgentStream's fenced-block parsing simply finds
   * nothing to parse (the agent already applied every mutation directly).
   */
  sdkIdentities: Map<string, ExternalProtocolIdentity>
  /**
   * Set once beginExecutionPhase has been entered for this run. SDK-tool
   * leads can flip protocol_runs.status from 'planning' to 'running' mid-turn
   * (createExternalProtocolTask does this on the lead's first coord_create_task
   * call, a behavior kept for external MCP leads whose turn-end isn't hooked
   * to handleLeadTurnEnd). Gating teammate spawn on this flag instead of a
   * status read means handleLeadTurnEnd still spawns teammates even when the
   * status already reads 'running' by the time the lead's first turn ends.
   */
  executionStarted: boolean
  /** agentId → same-provider retries used since its last successful turn or failover. Reset on either. */
  sameProviderRetries: Map<string, number>
  /** Latest cumulative Claude SDK result usage, used to derive per-turn deltas. */
  claudeUsageCumulative: Map<string, ProtocolUsageReceipt>
}

declare global {
  // Every other stateful singleton in this codebase (piSessionPool,
  // copilotSessionPool, the OpenCode/Codex clients, etc.) is preserved
  // across Next.js dev-mode module reloads via globalThis — this one wasn't,
  // and it is the single most consequential state in the whole coordinator
  // feature: a RunController holds every in-flight run's live session
  // bindings, turnInFlight tracking, and dispatch state, with no persistence
  // or recovery path if it's lost. A dev-mode Fast Refresh reload of this
  // module (or anything importing it) silently re-initializes `controllers`
  // to an empty Map, orphaning every in-flight run with no error surfaced
  // anywhere — the run's DB rows just stop progressing forever. Confirmed
  // via two live runs where the lead never resumed after teammates finished
  // even though nothing in the dispatch logic itself was at fault.
  // eslint-disable-next-line no-var
  var __brumbyCoordinatorControllers: Map<string, RunController> | undefined
}

const controllers = globalThis.__brumbyCoordinatorControllers ?? (globalThis.__brumbyCoordinatorControllers = new Map<string, RunController>())

// In-process change signal so coord_wait wakes in milliseconds instead of on
// its fallback poll. All ledger writes flow through this process (web routes,
// MCP bridge HTTP, internal work loop), so an emitter is sufficient; the
// fallback poll in waitForExternalProtocolChange covers anything missed.
const runNotifier = new EventEmitter()
runNotifier.setMaxListeners(0)

export { notifyRunChanged as notifyRunChangedForSmoke }
function notifyRunChanged(runId: string): void {
  runNotifier.emit(`run:${runId}`)
  runNotifier.emit('run:changed', runId)
}

/**
 * Subscribe to durable Coordinator ledger changes made in this process.
 * Consumers must still reconcile periodically because another process can
 * write the shared SQLite ledger without touching this emitter.
 */
export function subscribeProtocolRunChanges(listener: (runId: string) => void): () => void {
  runNotifier.on('run:changed', listener)
  return () => {
    runNotifier.off('run:changed', listener)
  }
}

function waitForRunSignal(runId: string, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const key = `run:${runId}`
    const done = () => {
      clearTimeout(timer)
      runNotifier.off(key, done)
      resolve()
    }
    const timer = setTimeout(done, Math.max(1, ms))
    timer.unref?.()
    runNotifier.on(key, done)
  })
}

function nowIso(): string {
  return new Date().toISOString()
}

function leaseIso(ms = LOCK_LEASE_MS): string {
  return new Date(Date.now() + ms).toISOString()
}

async function ensureDirs(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true })
}

function configureDatabase(db: SqliteDatabase): void {
  db.exec(`
    PRAGMA busy_timeout = ${DATABASE_BUSY_TIMEOUT_MS};
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
  `)
}

function initializeSchema(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protocol_runs (
      id TEXT PRIMARY KEY,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      provider TEXT NOT NULL,
      base_cwd TEXT NOT NULL,
      max_agents INTEGER NOT NULL,
      lead_agent_id TEXT,
      summary TEXT,
      gate_command TEXT,
      require_plan_approval INTEGER NOT NULL DEFAULT 0,
      use_worktrees INTEGER NOT NULL DEFAULT 1,
      autonomy TEXT NOT NULL DEFAULT 'medium',
      acceptance_contract_json TEXT NOT NULL DEFAULT '{}',
      require_review INTEGER NOT NULL DEFAULT 0,
      require_receipts INTEGER NOT NULL DEFAULT 0,
      review_json TEXT NOT NULL DEFAULT '{"status":"not_required"}',
      budget_json TEXT,
      phase_reports_json TEXT NOT NULL DEFAULT '[]',
      resume_capsule_json TEXT,
      learning_candidates_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protocol_companion_launches (
      source_key TEXT PRIMARY KEY,
      request_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      run_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protocol_agents (
      id TEXT NOT NULL,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'teammate',
      provider TEXT NOT NULL,
      session_id TEXT NOT NULL,
      worktree_path TEXT NOT NULL,
      worktree_branch TEXT NOT NULL,
      task_id TEXT,
      status TEXT NOT NULL,
      last_seen_at TEXT,
      client_name TEXT,
      client_version TEXT,
      protocol_version INTEGER NOT NULL DEFAULT 1,
      capabilities_json TEXT NOT NULL DEFAULT '{}',
      progress_json TEXT,
      pending_background_json TEXT,
      provider_instance_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (run_id, id)
    );

    CREATE INDEX IF NOT EXISTS protocol_agents_run_idx ON protocol_agents(run_id);
    CREATE INDEX IF NOT EXISTS protocol_agents_session_idx ON protocol_agents(session_id);

    CREATE TABLE IF NOT EXISTS protocol_tasks (
      id TEXT NOT NULL,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      owner_agent_id TEXT,
      claim_generation INTEGER NOT NULL DEFAULT 0,
      target_role TEXT NOT NULL DEFAULT 'teammate',
      role_name TEXT,
      role_description TEXT,
      paths_json TEXT NOT NULL,
      blocked_by_json TEXT NOT NULL,
      phase TEXT,
      result_summary TEXT,
      result_detail TEXT,
      seat TEXT NOT NULL DEFAULT 'executor',
      requested_provider TEXT,
      requested_provider_instance_id TEXT,
      requested_model TEXT,
      requested_effort TEXT,
      claude_agent_policy_json TEXT,
      verify_commands_json TEXT NOT NULL DEFAULT '[]',
      receipt_json TEXT,
      context_handoff_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (run_id, id)
    );

    CREATE INDEX IF NOT EXISTS protocol_tasks_run_idx ON protocol_tasks(run_id);

    CREATE TABLE IF NOT EXISTS protocol_context_handoffs (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS protocol_context_handoffs_run_idx ON protocol_context_handoffs(run_id, task_id);

    CREATE TABLE IF NOT EXISTS protocol_locks (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      task_id TEXT,
      path TEXT NOT NULL,
      mode TEXT NOT NULL,
      status TEXT NOT NULL,
      lease_expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS protocol_locks_run_idx ON protocol_locks(run_id);
    CREATE INDEX IF NOT EXISTS protocol_locks_agent_idx ON protocol_locks(agent_id);

    CREATE TABLE IF NOT EXISTS protocol_events (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      type TEXT NOT NULL,
      task_id TEXT,
      lock_id TEXT,
      summary TEXT,
      detail TEXT,
      paths_json TEXT NOT NULL,
      payload_json TEXT,
      timestamp TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS protocol_events_run_idx ON protocol_events(run_id, created_at);

    CREATE TABLE IF NOT EXISTS protocol_messages (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      from_agent_id TEXT NOT NULL,
      to_agent_id TEXT NOT NULL,
      body TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'request',
      priority TEXT NOT NULL DEFAULT 'normal',
      reply_required INTEGER NOT NULL DEFAULT 0,
      correlation_id TEXT,
      in_reply_to TEXT,
      created_at TEXT NOT NULL,
      delivered_at TEXT,
      resolved_at TEXT,
      escalated_at TEXT
    );

    CREATE INDEX IF NOT EXISTS protocol_messages_run_idx ON protocol_messages(run_id, to_agent_id, delivered_at);

    CREATE TABLE IF NOT EXISTS protocol_participant_tokens (
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (run_id, agent_id)
    );

    CREATE TABLE IF NOT EXISTS protocol_task_baselines (
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (run_id, task_id, agent_id)
    );

    CREATE TABLE IF NOT EXISTS protocol_idempotency (
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      action TEXT NOT NULL,
      request_id TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (run_id, agent_id, action, request_id)
    );

    -- Compact reservations outlive the bounded response cache. Completed
    -- tombstones prevent an old key from repeating work after result eviction.
    CREATE TABLE IF NOT EXISTS protocol_operation_attempts (
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      action TEXT NOT NULL,
      request_id TEXT NOT NULL,
      state TEXT NOT NULL,
      error_message TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (run_id, agent_id, action, request_id)
    );
    INSERT OR IGNORE INTO protocol_operation_attempts
      (run_id, agent_id, action, request_id, state, created_at)
      SELECT run_id, agent_id, action, request_id, 'completed', created_at
      FROM protocol_idempotency;

    CREATE TABLE IF NOT EXISTS protocol_interactive_lifecycle (
      session_id TEXT NOT NULL, provider TEXT NOT NULL, request_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL, run_id TEXT, completed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (session_id, provider, request_id)
    );

    CREATE TABLE IF NOT EXISTS protocol_interactive_hosts (
      run_id TEXT PRIMARY KEY REFERENCES protocol_runs(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL, owner_pid INTEGER NOT NULL, owner_host TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protocol_interactive_sessions (
      session_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      auto_continue INTEGER NOT NULL DEFAULT 0,
      remaining_turns INTEGER NOT NULL DEFAULT 4,
      -- JSON array of providers this chat may staff teammates from, beyond the
      -- lead's own. Null/absent means "the lead's provider only".
      teammate_providers TEXT
    );
    CREATE INDEX IF NOT EXISTS protocol_interactive_run_idx ON protocol_interactive_sessions(run_id);
    ${EXECUTION_ATTEMPT_SCHEMA}
    ${PROVIDER_COOLDOWN_SCHEMA}
    CREATE TABLE IF NOT EXISTS protocol_interactive_dispatches (
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      task_id TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (run_id, agent_id)
    );
    CREATE TABLE IF NOT EXISTS protocol_chat_delivery (
      session_id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      message_ids TEXT NOT NULL,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protocol_push_configs (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL,
      url TEXT NOT NULL,
      token TEXT,
      auth_scheme TEXT,
      auth_credentials TEXT,
      last_task_updated_at TEXT,
      created_at TEXT NOT NULL,
      fired_at TEXT
    );

    CREATE INDEX IF NOT EXISTS protocol_push_configs_task_idx ON protocol_push_configs(run_id, task_id);
  `)
  migrateSchema(db)
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('schema_version', String(SCHEMA_VERSION))
}

// v1 → v2: named agents with roles, lead + summary on runs, mailbox table
// (created above with IF NOT EXISTS). ALTERs are individually guarded so a
// partially migrated database converges.
// v2 → v3: task/agent ids are per-run (`task-1`, `lead`, `agent-1` repeat in
// every run) — the original single-column PRIMARY KEYs made every run after
// the first collide with UNIQUE constraint failures. Rebuild those tables
// with composite (run_id, id) keys.
// v3 → v4: persist run-level day-to-day guardrails (completion gate and plan
// approval) so snapshots and resumed UI panels show the actual run settings.
// v4 → v5: capability tokens let independently launched CLI processes bind
// to one registered agent identity without accepting caller-supplied ids.
// v5 → v6: claim-time worktree baselines and mutation idempotency make
// external supervisors safe to resume after dirty checkouts or transport loss.
// v6 → v7: playbook runs — tasks carry a phase label for barrier grouping and
// workflow-style progress rollups.
// v7 → v8: external client negotiation/capabilities plus typed mailbox intent,
// correlations, reply requirements, and resolution state.
// v8 → v9: persist whether locally managed teammates use isolated worktrees
// or intentionally share the run checkout.
// v9 → v10: track when a stale reply-required message was escalated, so the
// mailbox sweep nudges a silent recipient (and the lead) exactly once.
// v10 → v11: persist each task's terminal result so supervision and final
// synthesis do not depend on a bounded event-history window.
// v12 → v13: task role affinity keeps leads on supervision/integration lanes
// and teammates on execution lanes without relying on prompt interpretation.
// v13 → v14: A2A 1.0 separates a webhook verification token from HTTP
// authentication scheme/credentials.
// v14 → v15: remember the task revision last delivered to each webhook so
// every observed status change can be pushed, not only terminal completion.
// v16 → v17: structured contracts, autonomy/review policy, task receipts,
// seat/model routing, progress evidence, phase reports, and resume capsules.
// v18 → v19: durable operation reservations and compact completed-key tombstones.
// v24 → v25: portable task checkpoints and durable provider background observations.
function migrateSchema(db: SqliteDatabase): void {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as Row | undefined
  const version = row ? Number(row.value) || 0 : 0
  if (version >= SCHEMA_VERSION) return
  const alters = [
    "ALTER TABLE protocol_agents ADD COLUMN name TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE protocol_agents ADD COLUMN role TEXT NOT NULL DEFAULT 'teammate'",
    'ALTER TABLE protocol_runs ADD COLUMN lead_agent_id TEXT',
    'ALTER TABLE protocol_runs ADD COLUMN summary TEXT',
    'ALTER TABLE protocol_runs ADD COLUMN gate_command TEXT',
    'ALTER TABLE protocol_runs ADD COLUMN require_plan_approval INTEGER NOT NULL DEFAULT 0',
  ]
  for (const statement of alters) {
    try {
      db.exec(statement)
    } catch {
      // column already exists
    }
  }
  rebuildForCompositeKeys(db)
  // v7 additions run after the composite-key rebuild so pre-v3 databases get
  // the column on the rebuilt table rather than losing it in the copy.
  try {
    db.exec('ALTER TABLE protocol_tasks ADD COLUMN phase TEXT')
  } catch {
    // column already exists
  }
  const v8Alters = [
    'ALTER TABLE protocol_agents ADD COLUMN client_name TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN client_version TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN protocol_version INTEGER NOT NULL DEFAULT 1',
    "ALTER TABLE protocol_agents ADD COLUMN capabilities_json TEXT NOT NULL DEFAULT '{}'",
    "ALTER TABLE protocol_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'request'",
    "ALTER TABLE protocol_messages ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal'",
    'ALTER TABLE protocol_messages ADD COLUMN reply_required INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE protocol_messages ADD COLUMN correlation_id TEXT',
    'ALTER TABLE protocol_messages ADD COLUMN in_reply_to TEXT',
    'ALTER TABLE protocol_messages ADD COLUMN resolved_at TEXT',
  ]
  for (const statement of v8Alters) {
    try {
      db.exec(statement)
    } catch {
      // column already exists
    }
  }
  try {
    db.exec('ALTER TABLE protocol_runs ADD COLUMN use_worktrees INTEGER NOT NULL DEFAULT 1')
  } catch {
    // column already exists
  }
  try {
    db.exec('ALTER TABLE protocol_messages ADD COLUMN escalated_at TEXT')
  } catch {
    // column already exists
  }
  for (const statement of [
    'ALTER TABLE protocol_tasks ADD COLUMN result_summary TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN result_detail TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN role_name TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN role_description TEXT',
  ]) {
    try {
      db.exec(statement)
    } catch {
      // column already exists
    }
  }
  try {
    db.exec("ALTER TABLE protocol_tasks ADD COLUMN target_role TEXT NOT NULL DEFAULT 'teammate'")
  } catch {
    // column already exists
  }
  for (const statement of [
    'ALTER TABLE protocol_push_configs ADD COLUMN auth_scheme TEXT',
    'ALTER TABLE protocol_push_configs ADD COLUMN auth_credentials TEXT',
    'ALTER TABLE protocol_push_configs ADD COLUMN last_task_updated_at TEXT',
  ]) {
    try {
      db.exec(statement)
    } catch {
      // column already exists
    }
  }
  for (const statement of [
    'ALTER TABLE protocol_agents ADD COLUMN last_report_at TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN cancel_requested_at TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN respond_to_mode TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN respond_to_allowlist_json TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN progress_json TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN pending_background_json TEXT',
    'ALTER TABLE protocol_agents ADD COLUMN provider_instance_id TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN requested_provider_instance_id TEXT',
  ]) {
    try {
      db.exec(statement)
    } catch {
      // column already exists
    }
  }
  for (const statement of [
    "ALTER TABLE protocol_runs ADD COLUMN autonomy TEXT NOT NULL DEFAULT 'medium'",
    "ALTER TABLE protocol_runs ADD COLUMN acceptance_contract_json TEXT NOT NULL DEFAULT '{}'",
    'ALTER TABLE protocol_runs ADD COLUMN require_review INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE protocol_runs ADD COLUMN require_receipts INTEGER NOT NULL DEFAULT 0',
    `ALTER TABLE protocol_runs ADD COLUMN review_json TEXT NOT NULL DEFAULT '{"status":"not_required"}'`,
    'ALTER TABLE protocol_runs ADD COLUMN budget_json TEXT',
    "ALTER TABLE protocol_runs ADD COLUMN phase_reports_json TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE protocol_runs ADD COLUMN resume_capsule_json TEXT',
    "ALTER TABLE protocol_runs ADD COLUMN learning_candidates_json TEXT NOT NULL DEFAULT '[]'",
    "ALTER TABLE protocol_tasks ADD COLUMN seat TEXT NOT NULL DEFAULT 'executor'",
    'ALTER TABLE protocol_tasks ADD COLUMN requested_provider TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN requested_model TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN requested_effort TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN claude_agent_policy_json TEXT',
    "ALTER TABLE protocol_tasks ADD COLUMN verify_commands_json TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE protocol_tasks ADD COLUMN receipt_json TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN context_handoff_json TEXT',
    'ALTER TABLE protocol_tasks ADD COLUMN claim_generation INTEGER NOT NULL DEFAULT 0',
    // v23: a chat's team may staff teammates from more than one provider.
    'ALTER TABLE protocol_interactive_sessions ADD COLUMN teammate_providers TEXT',
    // v27: resuming a restarted team is a per-conversation setting, and the
    // number of automatic tries is kept on the task so it survives restarts.
    'ALTER TABLE protocol_interactive_sessions ADD COLUMN auto_resume INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE protocol_tasks ADD COLUMN auto_resume_count INTEGER NOT NULL DEFAULT 0',
  ]) {
    try {
      db.exec(statement)
    } catch {
      // column already exists
    }
  }
}

function hasSingleColumnPk(db: SqliteDatabase, table: string): boolean {
  const rows = db.prepare(`SELECT pk FROM pragma_table_info('${table}') WHERE pk > 0`).all() as Row[]
  return rows.length === 1
}

function rebuildForCompositeKeys(db: SqliteDatabase): void {
  db.exec('BEGIN IMMEDIATE')
  try {
    if (hasSingleColumnPk(db, 'protocol_agents')) {
      db.exec(`
        CREATE TABLE protocol_agents_v3 (
          id TEXT NOT NULL,
          run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
          name TEXT NOT NULL DEFAULT '',
          role TEXT NOT NULL DEFAULT 'teammate',
          provider TEXT NOT NULL,
          session_id TEXT NOT NULL,
          worktree_path TEXT NOT NULL,
          worktree_branch TEXT NOT NULL,
          task_id TEXT,
          status TEXT NOT NULL,
          last_seen_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (run_id, id)
        );
        INSERT OR IGNORE INTO protocol_agents_v3 (
          id, run_id, name, role, provider, session_id, worktree_path, worktree_branch,
          task_id, status, last_seen_at, created_at, updated_at
        ) SELECT
          id, run_id, name, role, provider, session_id, worktree_path, worktree_branch,
          task_id, status, last_seen_at, created_at, updated_at
        FROM protocol_agents;
        DROP TABLE protocol_agents;
        ALTER TABLE protocol_agents_v3 RENAME TO protocol_agents;
        CREATE INDEX IF NOT EXISTS protocol_agents_run_idx ON protocol_agents(run_id);
        CREATE INDEX IF NOT EXISTS protocol_agents_session_idx ON protocol_agents(session_id);
      `)
    }
    if (hasSingleColumnPk(db, 'protocol_tasks')) {
      db.exec(`
        CREATE TABLE protocol_tasks_v3 (
          id TEXT NOT NULL,
          run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          prompt TEXT NOT NULL,
          status TEXT NOT NULL,
          owner_agent_id TEXT,
          paths_json TEXT NOT NULL,
          blocked_by_json TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (run_id, id)
        );
        INSERT OR IGNORE INTO protocol_tasks_v3 (
          id, run_id, title, prompt, status, owner_agent_id, paths_json, blocked_by_json, created_at, updated_at
        ) SELECT
          id, run_id, title, prompt, status, owner_agent_id, paths_json, blocked_by_json, created_at, updated_at
        FROM protocol_tasks;
        DROP TABLE protocol_tasks;
        ALTER TABLE protocol_tasks_v3 RENAME TO protocol_tasks;
        CREATE INDEX IF NOT EXISTS protocol_tasks_run_idx ON protocol_tasks(run_id);
      `)
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

async function openDatabase(): Promise<SqliteDatabase> {
  let DatabaseCtor: new (file: string, options?: { timeout?: number }) => SqliteDatabase
  let nodeSqlite = false
  try {
    const sqliteMod = (await (0, eval)('import("node:sqlite")')) as typeof import('node:sqlite')
    DatabaseCtor = sqliteMod.DatabaseSync as new (file: string, options?: { timeout?: number }) => SqliteDatabase
    nodeSqlite = true
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (!/node:sqlite|No such built-in module|Cannot find/i.test(message)) throw err
    const bunSqlite = (await (0, eval)('import("bun:sqlite")')) as { Database: new (file: string) => SqliteDatabase }
    DatabaseCtor = bunSqlite.Database
  }
  await ensureDirs()
  const db = nodeSqlite ? new DatabaseCtor(DB_FILE, { timeout: DATABASE_BUSY_TIMEOUT_MS }) : new DatabaseCtor(DB_FILE)
  try {
    configureDatabase(db)
    initializeSchema(db)
    db.exec(`CREATE TABLE IF NOT EXISTS protocol_task_integrations (
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL, receipt_at TEXT NOT NULL, proof_json TEXT NOT NULL,
      PRIMARY KEY (run_id, task_id)
    )`)
    db.exec(`CREATE TABLE IF NOT EXISTS protocol_dependency_publications (
      run_id TEXT NOT NULL REFERENCES protocol_runs(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL, receipt_at TEXT NOT NULL, commit_id TEXT NOT NULL,
      target TEXT NOT NULL, proof_json TEXT NOT NULL,
      PRIMARY KEY (run_id, commit_id)
    );
    CREATE INDEX IF NOT EXISTS protocol_dependency_publications_task
      ON protocol_dependency_publications (run_id, task_id, receipt_at)`)
    pruneExpiredRunsSync(db)
    lastRunPruneAt = Date.now()
    return db
  } catch (err) {
    db.close()
    throw err
  }
}

// Terminal runs older than the retention window are pruned when the ledger
// opens; FK cascades clean their events, tasks, agents, tokens, messages,
// locks, baselines, and idempotency rows, so long-lived daemons and heavy
// playbook reuse can't grow coordination.sqlite forever.
const RUN_RETENTION_MS = Math.max(1, Number(process.env.BRUMBY_COORD_RETENTION_DAYS) || 14) * 86_400_000
let lastRunPruneAt = 0

function pruneExpiredRunsSync(db: SqliteDatabase): void {
  try {
    const cutoff = new Date(Date.now() - RUN_RETENTION_MS).toISOString()
    db.prepare("DELETE FROM protocol_runs WHERE status IN ('completed', 'failed', 'stopped') AND updated_at < ?").run(cutoff)
  } catch {
    // Best-effort: a partially migrated schema must not block opening.
  }
}

function maybePruneExpiredRunsSync(db: SqliteDatabase): void {
  if (Date.now() - lastRunPruneAt < RUN_PRUNE_INTERVAL_MS) return
  lastRunPruneAt = Date.now()
  pruneExpiredRunsSync(db)
}

async function getDatabase(): Promise<SqliteDatabase> {
  if (database) return database
  if (!databaseOpenPromise) {
    databaseOpenPromise = openDatabase()
      .then((db) => {
        database = db
        return db
      })
      .catch((err) => {
        databaseOpenPromise = null
        throw err
      })
  }
  return databaseOpenPromise
}

/**
 * Whether the keyed operation now running has written anything it cannot take
 * back. Set at every side-effect site; a keyed attempt that throws with this
 * unset wrote nothing, so its reservation is released and the same request_id
 * may be retried after the caller corrects its input.
 */
const keyedAttemptScope = new AsyncLocalStorage<{ written: boolean }>()
export function noteKeyedSideEffect(): void {
  const attempt = keyedAttemptScope.getStore()
  if (attempt) attempt.written = true
}

async function enqueueWrite<T>(fn: (db: SqliteDatabase) => T | Promise<T>): Promise<T> {
  // Marked at call time: a queued write runs later, outside the operation's context.
  noteKeyedSideEffect()
  return queueWrite(async () => {
    const db = await getDatabase()
    maybePruneExpiredRunsSync(db)
    return fn(db)
  })
}

class CoordinatorInstanceCollision extends Error {}
class CoordinatorRecoverySuperseded extends Error {}

function assertCoordinatorSessionInstanceSync(db: SqliteDatabase, sessionId: string, instanceId: string): void {
  const conflict = db
    .prepare(`SELECT 1 FROM protocol_agents WHERE session_id = ? AND COALESCE(provider_instance_id, provider) <> ? LIMIT 1`)
    .get(sessionId, instanceId)
  if (conflict)
    throw new CoordinatorInstanceCollision('Coordinator session ID is already bound to another provider instance; refusing an ambiguous runtime binding')
}

function rowToAgent(row: Row): ProtocolAgent {
  const protocolVersion = Number(row.protocol_version) || MIN_EXTERNAL_COORD_PROTOCOL_VERSION
  const capabilities = parseJsonObject<ExternalProtocolCapabilities>(row.capabilities_json)
  return {
    id: String(row.id),
    runId: String(row.run_id),
    name: typeof row.name === 'string' && row.name ? row.name : String(row.id),
    role: row.role === 'lead' ? 'lead' : 'teammate',
    provider: String(row.provider) as ProtocolAgent['provider'],
    providerInstanceId: typeof row.provider_instance_id === 'string' && row.provider_instance_id ? row.provider_instance_id : String(row.provider),
    sessionId: String(row.session_id),
    worktreePath: String(row.worktree_path),
    worktreeBranch: String(row.worktree_branch),
    taskId: typeof row.task_id === 'string' ? row.task_id : undefined,
    status: String(row.status) as ProtocolAgentStatus,
    lastSeenAt: typeof row.last_seen_at === 'string' ? row.last_seen_at : undefined,
    client:
      typeof row.client_name === 'string' && row.client_name
        ? {
            name: row.client_name,
            version: typeof row.client_version === 'string' && row.client_version ? row.client_version : undefined,
            protocolVersion,
          }
        : undefined,
    capabilities,
    progressEvidence: parseJsonObject(row.progress_json),
    lastReportAt: typeof row.last_report_at === 'string' ? row.last_report_at : undefined,
    cancelRequestedAt: typeof row.cancel_requested_at === 'string' ? row.cancel_requested_at : undefined,
    respondTo: isRespondToMode(row.respond_to_mode) ? { mode: row.respond_to_mode, allowlist: parseJsonArray(row.respond_to_allowlist_json) } : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function isRespondToMode(value: unknown): value is ProtocolAgentRespondToMode {
  return value === 'owner-only' || value === 'allowlist' || value === 'anyone' || value === 'nobody'
}

const SIMILAR_TASK_THRESHOLD = 0.3

function findSimilarTasksSync(
  db: SqliteDatabase,
  runId: string,
  title: string,
  detail: string,
  excludeTaskId?: string,
): Array<{ taskId: string; title: string; similarity: number }> {
  const queryTokens = new Set(searchTokens(`${title} ${detail}`))
  if (!queryTokens.size) return []
  const existing = listTasksSync(db, runId).filter((task) => task.id !== excludeTaskId)
  return existing
    .map((task) => ({
      taskId: task.id,
      title: task.title,
      similarity: jaccardSimilarity(queryTokens, new Set(searchTokens(`${task.title} ${task.prompt}`))),
    }))
    .filter((match) => match.similarity >= SIMILAR_TASK_THRESHOLD)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 3)
}

function rowToEvent(row: Row): AgentProtocolEvent {
  const payload =
    typeof row.payload_json === 'string'
      ? (() => {
          try {
            return JSON.parse(row.payload_json) as Record<string, unknown>
          } catch {
            return undefined
          }
        })()
      : undefined
  return {
    version: AGENT_PROTOCOL_VERSION,
    eventId: isContextSearchEventType(String(row.type)) ? String(row.id) : undefined,
    runId: String(row.run_id),
    agentId: String(row.agent_id),
    type: String(row.type) as AgentProtocolEvent['type'],
    taskId: typeof row.task_id === 'string' ? row.task_id : undefined,
    lockId: typeof row.lock_id === 'string' ? row.lock_id : undefined,
    summary: typeof row.summary === 'string' ? row.summary : undefined,
    detail: typeof row.detail === 'string' ? row.detail : undefined,
    paths: parseJsonArray(row.paths_json),
    payload,
    timestamp: String(row.timestamp),
  }
}

/**
 * Mark agents whose turn is streaming right now (best-effort, process-local —
 * accurate in the process that runs the work loop, where web routes and the
 * in-process TUI read from) and attach each agent's fresh/stale/dead liveness
 * classification, so a lead can see who is actually reachable directly from
 * coord_status/coord_wait instead of sending a probe message first.
 */
function annotateLiveTurns(runId: string, agents: ProtocolAgent[]): ProtocolAgent[] {
  const controller = controllers.get(runId)
  return agents.map((agent) => {
    const sessionId = controller?.sessionIds.get(agent.id) ?? agent.sessionId
    const turnActive = controller?.turnInFlight.has(agent.id) === true || getRunningSessionInfo(sessionId, agent).running
    const withTurn = turnActive
      ? {
          ...agent,
          turnActive,
          progressEvidence: {
            sequence: (agent.progressEvidence?.sequence ?? 0) + 1,
            signal: 'turn' as const,
            detail: 'Provider turn is actively streaming',
            observedAt: nowIso(),
          },
        }
      : agent
    return { ...withTurn, liveness: classifyAgentLiveness(withTurn) }
  })
}

function classifyAgentLiveness(agent: ProtocolAgent): { status: ProtocolAgentLivenessStatus; ageSeconds: number | null } {
  if (agent.turnActive) return { status: 'fresh', ageSeconds: 0 }
  if (!agent.lastSeenAt) return { status: 'dead', ageSeconds: null }
  const ageMs = Date.now() - new Date(agent.lastSeenAt).getTime()
  const ageSeconds = Math.max(0, Math.round(ageMs / 1000))
  if (ageMs <= DELIVERY_HINT_FRESH_MS) return { status: 'fresh', ageSeconds }
  if (ageMs <= EXTERNAL_AGENT_STALE_MS) return { status: 'stale', ageSeconds }
  return { status: 'dead', ageSeconds }
}

/** Delivery hints for coord_send_message: each resolved recipient's liveness at send time. */
function deliveryHintsSync(db: SqliteDatabase, runId: string, recipientIds: string[]): ProtocolDeliveryHint[] {
  if (recipientIds.length === 0) return []
  const placeholders = recipientIds.map(() => '?').join(',')
  const rows = db.prepare(`SELECT * FROM protocol_agents WHERE run_id = ? AND id IN (${placeholders})`).all(runId, ...recipientIds) as Row[]
  const agents = annotateLiveTurns(runId, rows.map(rowToAgent))
  return agents.map((agent) => ({ name: agent.name, ...(agent.liveness ?? classifyAgentLiveness(agent)) }))
}

/** Newest sign of life in a run: any event but a bare heartbeat, or any agent last seen. */
function lastRunActivitySync(db: SqliteDatabase, runId: string, agents: ProtocolAgent[]): string | undefined {
  const event = (db.prepare("SELECT MAX(created_at) AS at FROM protocol_events WHERE run_id = ? AND type != 'agent.heartbeat'").get(runId) as Row | undefined)
    ?.at
  const seen = agents.map((agent) => agent.lastSeenAt).filter((at): at is string => typeof at === 'string')
  return [typeof event === 'string' ? event : undefined, ...seen]
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1)
}

function readSnapshotSync(db: SqliteDatabase, runId: string): ProtocolRunSnapshot | null {
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  if (!runRow) return null
  const agents = annotateLiveTurns(runId, db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? ORDER BY created_at ASC').all(runId).map(rowToAgent))
  // Shared with the ledger-only attention summary, so both see the same window.
  const tasks = readSnapshotTasksSync(db, runId)
  const activeLocks = (
    db
      .prepare("SELECT * FROM protocol_locks WHERE run_id = ? AND status = 'active' AND lease_expires_at > ? ORDER BY created_at ASC")
      .all(runId, nowIso()) as Row[]
  ).map(rowToLock)
  const recentInactiveLocks = (
    db.prepare("SELECT * FROM protocol_locks WHERE run_id = ? AND status != 'active' ORDER BY created_at DESC LIMIT ?").all(runId, LOCK_HISTORY_WINDOW) as Row[]
  )
    .map(rowToLock)
    .reverse()
  const locks = [...recentInactiveLocks, ...activeLocks].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const messages = readSnapshotMessagesSync(db, runId)
  // Latest window, chronological — an active run must show its NEWEST events.
  const events = (db.prepare('SELECT * FROM protocol_events WHERE run_id = ? ORDER BY created_at DESC LIMIT ?').all(runId, EVENT_WINDOW) as Row[])
    .map(rowToEvent)
    .reverse()
  const eventCursor = (db.prepare('SELECT COALESCE(MAX(rowid), 0) AS cursor FROM protocol_events WHERE run_id = ?').get(runId) as Row).cursor
  const run = rowToRun(runRow)
  // Over every task, not the windowed `tasks` above: totals that forget old terminal work would shrink as the run ages.
  const rollup = computeRunRollup({
    run,
    tasks: listTasksSync(db, runId),
    agentNames: new Map(agents.map((agent) => [agent.id, agent.name])),
    usage: budgetUsageSync(db, runId),
    lastActivityAt: lastRunActivitySync(db, runId, agents),
  })
  return { run, agents, tasks, locks, messages, events, eventCursor: String(eventCursor), rollup }
}

const EVENTS_AFTER_MAX = 500

/** Events committed after `cursor` (a snapshot's `eventCursor`), oldest first; `cursor` in the result resumes from the last one returned. */
export async function readProtocolEventsAfter(
  runId: string,
  cursor: string,
  limit = 200,
): Promise<{ events: AgentProtocolEvent[]; cursor: string; hasMore: boolean }> {
  if (!/^\d+$/.test(cursor)) throw new Error('cursor must be a non-negative integer')
  const db = await getDatabase()
  const take = Math.min(Math.max(1, Math.floor(limit)), EVENTS_AFTER_MAX)
  const rows = db
    .prepare('SELECT rowid AS cursor, * FROM protocol_events WHERE run_id = ? AND rowid > ? ORDER BY rowid ASC LIMIT ?')
    .all(runId, Number(cursor), take + 1) as Row[]
  const page = rows.slice(0, take)
  const last = page.at(-1)?.cursor
  return { events: page.map(rowToEvent), cursor: last === undefined ? cursor : String(last), hasMore: rows.length > take }
}

/** Every re-attempt recorded for a task (or the whole run), oldest first. Attempt 1 is the original dispatch and is not recorded. */
export async function listProtocolAttempts(runId: string, taskId?: string): Promise<ProtocolAttempt[]> {
  const db = await getDatabase()
  const rows = (
    taskId
      ? db.prepare("SELECT * FROM protocol_events WHERE run_id = ? AND type = 'agent.attempt' AND task_id = ? ORDER BY rowid ASC").all(runId, taskId)
      : db.prepare("SELECT * FROM protocol_events WHERE run_id = ? AND type = 'agent.attempt' ORDER BY rowid ASC").all(runId)
  ) as Row[]
  return rows.map(rowToEvent).map((event) => ({
    agentId: event.agentId,
    taskId: event.taskId,
    reason: event.payload?.reason as ProtocolAttempt['reason'],
    ordinal: Number(event.payload?.ordinal),
    provider: String(event.payload?.provider),
    fromProvider: typeof event.payload?.fromProvider === 'string' ? event.payload.fromProvider : undefined,
    failureClass: typeof event.payload?.failureClass === 'string' ? event.payload.failureClass : undefined,
    timestamp: event.timestamp ?? '',
  }))
}

export async function readProtocolRun(runId: string): Promise<ProtocolRunSnapshot | null> {
  const db = await getDatabase()
  return readSnapshotSync(db, runId)
}

export async function listProtocolTasksForFacade(params: {
  runId?: string
  statuses?: ProtocolTaskStatus[]
  updatedAfter?: string
  offset: number
  limit: number
}): Promise<{ tasks: ProtocolTask[]; total: number }> {
  const db = await getDatabase()
  const where: string[] = []
  const values: Array<string | number> = []
  if (params.runId) {
    where.push('run_id = ?')
    values.push(params.runId)
  }
  if (params.statuses?.length) {
    where.push(`status IN (${params.statuses.map(() => '?').join(', ')})`)
    values.push(...params.statuses)
  }
  if (params.updatedAfter) {
    where.push('updated_at >= ?')
    values.push(params.updatedAfter)
  }
  const predicate = where.length ? ` WHERE ${where.join(' AND ')}` : ''
  const totalRow = db.prepare(`SELECT COUNT(*) AS count FROM protocol_tasks${predicate}`).get(...values) as Row | undefined
  const offset = Math.max(0, Math.trunc(params.offset))
  const limit = Math.max(1, Math.min(100, Math.trunc(params.limit)))
  const rows = db
    .prepare(`SELECT * FROM protocol_tasks${predicate} ORDER BY updated_at DESC, run_id DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...values, limit, offset) as Row[]
  return { tasks: rows.map(rowToTask), total: Number(totalRow?.count) || 0 }
}

/** Changes whenever anything is written to the ledger, by this process or another. */
export async function protocolLedgerVersion(): Promise<string> {
  const db = await getDatabase()
  const others = db.prepare('PRAGMA data_version').get() as Row
  const own = db.prepare('SELECT total_changes() AS changes').get() as Row
  return `${others.data_version}:${own.changes}`
}

export async function listProtocolRuns(limit = 20): Promise<ProtocolRun[]> {
  const db = await getDatabase()
  const rows = db.prepare('SELECT * FROM protocol_runs ORDER BY created_at DESC LIMIT ?').all(Math.max(1, Math.min(limit, 100))) as Row[]
  return rows.map(rowToRun)
}

export async function listProtocolRunsPage(offset: number, limit: number): Promise<ProtocolRun[]> {
  const db = await getDatabase()
  const safeOffset = Math.max(0, Math.trunc(offset))
  const safeLimit = Math.max(1, Math.min(Math.trunc(limit), 101))
  const rows = db.prepare('SELECT * FROM protocol_runs ORDER BY created_at DESC LIMIT ? OFFSET ?').all(safeLimit, safeOffset) as Row[]
  return rows.map(rowToRun)
}

export async function countProtocolRuns(): Promise<number> {
  const db = await getDatabase()
  const row = db.prepare('SELECT COUNT(*) AS count FROM protocol_runs').get() as Row | undefined
  return Number(row?.count) || 0
}

// ---------------------------------------------------------------------------
// External CLI participants

function normalizeParticipantName(value: string): string {
  const name = value.trim().replace(/\s+/g, ' ')
  if (!name) throw new Error('participant name is required')
  if (name.length > 80) throw new Error('participant name must be 80 characters or fewer')
  return name
}

function negotiateExternalClient(
  client: ExternalProtocolClient | undefined,
  capabilities: ExternalProtocolCapabilities | undefined,
): { client: ExternalProtocolClient; capabilities: ExternalProtocolCapabilities } {
  const protocolVersion = client?.protocolVersion ?? MIN_EXTERNAL_COORD_PROTOCOL_VERSION
  if (!Number.isInteger(protocolVersion) || protocolVersion < MIN_EXTERNAL_COORD_PROTOCOL_VERSION) {
    throw new Error(`Unsupported Coordinator protocol version: ${protocolVersion}`)
  }
  if (protocolVersion > EXTERNAL_COORD_PROTOCOL_VERSION) {
    throw new Error(`Coordinator client protocol ${protocolVersion} is newer than server protocol ${EXTERNAL_COORD_PROTOCOL_VERSION}; upgrade Brumby`)
  }
  const tools = Array.isArray(capabilities?.tools) ? [...new Set(capabilities.tools.map((entry) => entry.trim()).filter(Boolean))].slice(0, 100) : undefined
  const maxParallelTasks = capabilities?.maxParallelTasks === undefined ? undefined : Math.max(1, Math.min(32, Math.trunc(capabilities.maxParallelTasks)))
  const ahpClientId = capabilities?.ahpClientId?.trim().slice(0, 200) || undefined
  return {
    client: {
      name: client?.name.trim().slice(0, 80) || 'legacy-mcp-client',
      version: client?.version?.trim().slice(0, 80) || undefined,
      protocolVersion,
    },
    capabilities: {
      ...(ahpClientId === undefined ? {} : { ahpClientId }),
      ...(capabilities?.unattended === true ? { unattended: true } : {}),
      ...(capabilities?.sessionResume === true ? { sessionResume: true } : {}),
      ...(capabilities?.midTurnSteer === true ? { midTurnSteer: true } : {}),
      ...(capabilities?.filesystemWrite === true ? { filesystemWrite: true } : {}),
      ...(capabilities?.git === true ? { git: true } : {}),
      ...(capabilities?.browser === true ? { browser: true } : {}),
      ...(maxParallelTasks === undefined ? {} : { maxParallelTasks }),
      ...(tools === undefined ? {} : { tools }),
    },
  }
}

function hashParticipantToken(token: string): Buffer {
  return createHash('sha256').update(token).digest()
}

function participantTokenMatches(token: string, storedHex: string): boolean {
  if (!token || !/^[a-f0-9]{64}$/i.test(storedHex)) return false
  const supplied = hashParticipantToken(token)
  const stored = Buffer.from(storedHex, 'hex')
  return supplied.length === stored.length && timingSafeEqual(supplied, stored)
}

function requireExternalParticipantSync(db: SqliteDatabase, identity: ExternalProtocolIdentity): ProtocolAgent {
  const tokenRow = db.prepare('SELECT token_hash FROM protocol_participant_tokens WHERE run_id = ? AND agent_id = ?').get(identity.runId, identity.agentId) as
    Row | undefined
  if (!tokenRow || !participantTokenMatches(identity.token, String(tokenRow.token_hash ?? ''))) {
    throw new Error('Invalid Coordinator participant capability')
  }
  const agentRow = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(identity.runId, identity.agentId) as Row | undefined
  if (!agentRow) throw new Error('Coordinator participant not found')
  return rowToAgent(agentRow)
}

// External responses ride MCP tool results into a model's context; a tighter
// event window than the UI's keeps every mutation response affordable.
const EXTERNAL_EVENT_WINDOW = 20
const EXTERNAL_FINDING_WINDOW = 100
// A finding may carry 32,000 characters of evidence and a hundred of them stay
// in view, so a status call could put megabytes in front of a model that needs
// to know only that the finding exists. The full text is one coord_query_context
// away. A wait reports what just changed, which is worth reading at more length.
const EXTERNAL_STATUS_EVENT_DETAIL_CHARS = 600
const EXTERNAL_WAIT_EVENT_DETAIL_CHARS = 2_000
const CONTEXT_QUERY_DETAIL_BUDGET_CHARS = 40_000

function boundEventDetail(event: AgentProtocolEvent, limit: number): AgentProtocolEvent {
  // A task's dispatch policy rides its task.created payload too; it is the
  // server's business here for the same reason slimTasksForExternal drops it.
  const payload = event.payload as Record<string, unknown> | undefined
  if (payload && typeof payload === 'object' && 'claudeAgentPolicy' in payload) {
    const { claudeAgentPolicy: _policy, ...rest } = payload
    event = { ...event, payload: rest }
  }
  const detail = event.detail
  if (typeof detail !== 'string' || detail.length <= limit) return event
  return {
    ...event,
    detail: `${detail.slice(0, limit)}… [+${detail.length - limit} chars${event.eventId ? '; query event_id' : ''}]`,
  }
}

function statusMessageGroupKey(row: Row): string {
  return `${String(row.from_agent_id ?? '')}\0${String(row.correlation_id ?? '')}`
}

// Only informational status may be delayed or collapsed. Actionable messages
// must retain their persisted id so a recipient can answer them after delivery.
function isBatchableStatusRow(row: Row): boolean {
  return (row.priority === 'status' || row.kind === 'status') && row.priority !== 'urgent' && !row.reply_required && !row.in_reply_to
}

function isBatchableStatusMessage(message: ProtocolMessage): boolean {
  return (message.priority === 'status' || message.kind === 'status') && message.priority !== 'urgent' && !message.replyRequired && !message.inReplyTo
}

function readyStatusMessageGroups(rows: Row[], now = Date.now()): Set<string> {
  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    if (!isBatchableStatusRow(row)) continue
    const key = statusMessageGroupKey(row)
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }
  const ready = new Set<string>()
  for (const [key, group] of groups) {
    const oldest = group.reduce((value, row) => {
      const created = typeof row.created_at === 'string' ? new Date(row.created_at).getTime() : now
      return Math.min(value, created)
    }, Number.POSITIVE_INFINITY)
    if (group.length >= STATUS_BATCH_THRESHOLD || oldest <= now - STATUS_BATCH_MAX_WAIT_MS) ready.add(key)
  }
  return ready
}

/**
 * The mail a delegated teammate wakes up to. It carries the brief itself: a
 * notice saying only "read its scope" cost every teammate a round trip to find
 * out what it had been given, and a CLI teammate was not told which call does it.
 */
const DELEGATION_MAIL_DETAIL_CHARS = 1500

function delegationMailBody(taskId: string, title: string, detail: string, paths: string[], verifyCommands?: string[]): string {
  const brief =
    detail.length > DELEGATION_MAIL_DETAIL_CHARS
      ? `${detail.slice(0, DELEGATION_MAIL_DETAIL_CHARS)}… [${detail.length - DELEGATION_MAIL_DETAIL_CHARS} more characters: coord_read_task ${taskId}]`
      : detail
  return [
    `Delegated ${taskId}: ${title}. This task is already yours; continue in this session and report progress and completion through the Coordinator.`,
    brief === title ? '' : `Brief: ${brief}`,
    paths.length ? `Paths you may write: ${paths.join(', ')}` : '',
    verifyCommands?.length ? `Completion runs: ${verifyCommands.join(' && ')}` : '',
    `Full task (receipt, handoff, decisions): coord_read_task ${taskId}.`,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Names the id that missed and where real ones are listed, so the agent can correct it in one step. */
function taskNotFoundError(taskId: string): Error {
  return new Error(`Coordinator task not found: ${taskId}. Task ids look like task-3; coord_list_tasks lists this run's tasks`)
}

/**
 * An unknown `to` used to answer only "recipient not found", and the agent's
 * next move was a status call to learn the roster. Say who can be reached, and
 * say plainly when the name is the sender's own.
 */
function recipientNotFoundMessage(db: SqliteDatabase, runId: string, senderId: string, to: string): string {
  const agents = listAgentsSync(db, runId)
  const self = agents.find((agent) => agent.id === senderId)
  const wanted = to.trim().toLowerCase()
  if (self && (self.name.toLowerCase() === wanted || self.id === to.trim())) {
    return `Coordinator message recipient not found: ${to} is you. Address another participant, "lead", or "all".`
  }
  const reachable = agents.filter((agent) => agent.id !== senderId && !['done', 'failed', 'stopped'].includes(agent.status)).map((agent) => agent.name)
  const aliases = self?.role === 'lead' ? '"all" also works' : '"lead" and "all" also work'
  return `Coordinator message recipient not found: ${to}. Active participants: ${reachable.length ? reachable.join(', ') : 'none besides you'}; ${aliases}.`
}

/** Finished tasks that keep their full prompt, result and receipt in what an agent reads. */
const EXTERNAL_RECENT_FINISHED = 20

/**
 * The board an agent sees through `coord_status` / `coord_wait`. Dispatch policy
 * is the server's own business and nothing an agent acts on, and a finished
 * task from long ago is an id, a title and a one-line outcome: its prompt,
 * detail and receipt are in the run history. Each status call used to carry all
 * of them — a long run's board alone was six figures of tokens per call.
 */
function slimTasksForExternal(tasks: ProtocolTask[]): ProtocolTask[] {
  const finished = tasks.filter((task) => ['completed', 'failed', 'cancelled'].includes(task.status))
  const recent = new Set(finished.slice(-EXTERNAL_RECENT_FINISHED).map((task) => task.id))
  return tasks.map((task) => {
    const { claudeAgentPolicy: _policy, ...rest } = task
    if (!finished.includes(task) || recent.has(task.id)) return rest as ProtocolTask
    const { receipt: _receipt, resultDetail: _detail, contextHandoff: _handoff, ...old } = rest
    return { ...old, prompt: '', resultSummary: old.resultSummary?.slice(0, 200) } as ProtocolTask
  })
}

/**
 * A participant's advertised tool list is the client's handshake, not something
 * another agent acts on: 48 names per roster row, repeated on every status and
 * wait. Agents see how many it advertised; the full list stays in the ledger.
 */
function slimAgentsForExternal(agents: ProtocolAgent[]): ProtocolAgent[] {
  return agents.map((agent) => {
    // `status` is what the participant last reported; a managed teammate's turn
    // can be streaming before it says "working". Agents read the headline, and
    // "idle" beside turnActive:true read as stalled (a teammate's own friction
    // report, 2026-10-04). Only this agent-facing view is restated; recovery
    // and the sweeps keep the reported value.
    const shown =
      agent.turnActive && (agent.status === 'idle' || agent.status === 'ready') ? { ...agent, status: 'working' as const, reportedStatus: agent.status } : agent
    const tools = shown.capabilities?.tools
    if (!Array.isArray(tools)) return shown
    const { tools: _tools, ...capabilities } = shown.capabilities!
    return { ...shown, capabilities: { ...capabilities, toolCount: tools.length } }
  })
}

function externalSnapshotSync(db: SqliteDatabase, runId: string, agentId: string): ProtocolRunSnapshot {
  const snapshot = readSnapshotSync(db, runId)
  if (!snapshot) throw new Error('Coordinator run not found')
  const visibleEvents = snapshot.events.filter((event) => event.type !== 'message' || event.agentId === agentId)
  const retainedEvents = new Set([
    ...visibleEvents.filter((event) => event.type === 'finding').slice(-EXTERNAL_FINDING_WINDOW),
    ...visibleEvents.slice(-EXTERNAL_EVENT_WINDOW),
  ])
  return {
    ...snapshot,
    // Mail is consumed through the cursor-aware inbox API. Repeating up to 200
    // historical bodies on every status/wait response made context scale with
    // run age without helping the next decision.
    messages: [],
    // Context in an LLM's hands must not scale with run age either.
    tasks: slimTasksForExternal(snapshot.tasks),
    agents: slimAgentsForExternal(snapshot.agents),
    run: {
      ...snapshot.run,
      ...(snapshot.run.resumeCapsule
        ? { resumeCapsule: { ...snapshot.run.resumeCapsule, completedTasks: snapshot.run.resumeCapsule.completedTasks.slice(-EXTERNAL_RECENT_FINISHED) } }
        : {}),
    },
    // Keep other agents' direct message text out of the shared event timeline.
    // Findings are durable audit evidence rather than live noise. Preserve a
    // larger bounded finding window alongside the normal recent-event window
    // so verification lanes can actually inspect every reported issue.
    events: visibleEvents.filter((event) => retainedEvents.has(event)).map((event) => boundEventDetail(event, EXTERNAL_STATUS_EVENT_DETAIL_CHARS)),
  }
}

const ACTIONABLE_CLAIMABLE_PREVIEW = 12

function externalActionableSync(db: SqliteDatabase, runId: string, agentId: string): ExternalProtocolActionable {
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  if (!runRow) throw new Error('Coordinator run not found')
  const run = rowToRun(runRow)
  const agentRow = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(runId, agentId) as Row | undefined
  const agent = agentRow ? rowToAgent(agentRow) : null
  const agents = listAgentsSync(db, runId)
  const tasks = listTasksSync(db, runId)
  const tasksById = new Map(tasks.map((task) => [task.id, task]))
  const recoveryPending = agent ? hasUnobservedDispatchSync(db, runId, agent) : false
  const mayClaim = agent && !recoveryPending && ['planning', 'running'].includes(run.status) && !['done', 'failed', 'stopped'].includes(agent.status)
  const locks = mayClaim ? activeRunLocksSync(db, runId) : []
  const integrations: DependencyCheckCache = new Map()
  const claimable = mayClaim
    ? tasks.filter((task) => taskEligibleForClaim(db, task, tasksById, agent, agents, integrations) && !findTaskLockConflict(task, locks, agentId))
    : []
  const awaitingIntegration: NonNullable<ExternalProtocolActionable['awaitingIntegration']> = []
  if (agent?.role === 'lead') {
    for (const task of tasks) {
      if (task.status !== 'pending' || !taskDepsCompleted(task, tasksById)) continue
      const reason = dependencyIntegrationBlockerSync(db, task, tasksById, undefined, integrations)
      if (reason) awaitingIntegration.push({ taskId: task.id, reason })
      if (awaitingIntegration.length === 6) break
    }
  }
  const mailbox = db
    .prepare(
      `
    SELECT kind, priority, reply_required, in_reply_to, created_at, from_agent_id, correlation_id FROM protocol_messages
    WHERE run_id = ? AND to_agent_id = ? AND delivered_at IS NULL
  `,
    )
    .all(runId, agentId) as Row[]
  const statusRows = mailbox.filter(isBatchableStatusRow)
  const ordinaryRows = mailbox.filter((row) => !isBatchableStatusRow(row))
  const readyStatusGroups = readyStatusMessageGroups(mailbox)
  const replyRequiredCount =
    Number(
      (
        db
          .prepare(
            `
    SELECT COUNT(*) AS n FROM protocol_messages
    WHERE run_id = ? AND to_agent_id = ? AND reply_required = 1 AND resolved_at IS NULL
  `,
          )
          .get(runId, agentId) as Row | undefined
      )?.n,
    ) || 0
  const myTaskRow = agent?.taskId ? tasksById.get(agent.taskId) : undefined
  const replyGuard = agent && myTaskRow ? replyGuardCheckSync(db, runId, agent, myTaskRow.id) : null
  return {
    runStatus: run.status,
    providerCooldown:
      agent && !agent.sessionId.startsWith('external:') ? readProviderCooldown(db, agent.provider, agent.providerInstanceId ?? agent.provider) : undefined,
    ...(agent
      ? {
          waitingPolicy: coordinatorWaitingPolicy(
            agent,
            Boolean(
              controllers.get(runId)?.sdkIdentities.has(agent.id) ||
              (!agent.sessionId.startsWith('external:') && db.prepare('SELECT 1 FROM protocol_interactive_sessions WHERE run_id = ?').get(runId)),
            ),
          ),
        }
      : {}),
    claimableTasks: claimable.slice(0, ACTIONABLE_CLAIMABLE_PREVIEW).map((task) => ({
      id: task.id,
      title: task.title.length > 120 ? `${task.title.slice(0, 119)}…` : task.title,
      targetRole: task.targetRole,
    })),
    ...(claimable.length > ACTIONABLE_CLAIMABLE_PREVIEW ? { claimableTaskCount: claimable.length } : {}),
    ...(awaitingIntegration.length ? { awaitingIntegration } : {}),
    inboxCount: ordinaryRows.length + readyStatusGroups.size,
    urgentCount: ordinaryRows.filter((row) => row.priority === 'urgent').length,
    statusCount: statusRows.length,
    replyRequiredCount,
    plansAwaitingReview: agent?.role === 'lead' ? tasks.filter((task) => task.status === 'planned').map((task) => task.id) : [],
    ...(agent?.role === 'lead' && tasks.length === 0 && ['running', 'planning'].includes(run.status) ? { needsPlan: true as const } : {}),
    myTask: myTaskRow ? { id: myTaskRow.id, status: myTaskRow.status, planState: taskPlanStateSync(db, runId, myTaskRow.id) } : null,
    allTasksTerminal: tasks.length > 0 && tasks.every((task) => ['completed', 'failed', 'cancelled'].includes(task.status)),
    replyGuardDue: replyGuard?.due ?? false,
    replyGuardReminder: replyGuard?.reminder,
    ...(agent?.role === 'lead' ? leadOverlapWarnings(run, tasks, agents) : {}),
  }
}

/**
 * The lead decides who works on what, so it is the one who can still fix two
 * tasks aiming at the same files — which is why this rides every mutation
 * result it already reads, rather than waiting for someone to open a panel.
 */
function leadOverlapWarnings(run: ProtocolRun, tasks: ProtocolTask[], agents: ProtocolAgent[]): { overlapWarnings?: string[] } {
  const lines = describeRunRollup(
    computeRunRollup({
      run,
      tasks,
      agentNames: new Map(agents.map((agent) => [agent.id, agent.name])),
      usage: {},
    }),
  ).overlapLines
  return lines.length ? { overlapWarnings: lines } : {}
}

// How long a participant may hold a task while working without telling the
// team anything before the reply guard fires. Long enough that one slow
// provider tick isn't a false positive; short enough to catch a genuinely
// silent worker within a couple of tick cycles.
const REPLY_GUARD_SILENCE_MS = 3 * 60_000
// Cap consecutive reminders — advisory, not a trap, mirroring buzz-agent's
// reply guard: nag a couple of times, then let the participant work in
// peace rather than nag every single tick forever.
const REPLY_GUARD_MAX_REMINDERS = 2

/**
 * Reply guard: has this participant told the team anything (an explicit
 * report, or any event that queued a message to the lead — see
 * REPLY_GUARD_REPORT_EVENT_TYPES / appendProtocolEvent) since it claimed its
 * current task? Claim time comes from protocol_task_baselines, written at
 * claim (claimExternalProtocolTask) — the same row the outside-paths
 * completion gate already relies on, so no extra bookkeeping is needed.
 */
function replyGuardCheckSync(db: SqliteDatabase, runId: string, agent: ProtocolAgent, taskId: string): { due: boolean; reminder?: string } | null {
  if (agent.status !== 'working') return null
  const baselineRow = db
    .prepare('SELECT created_at FROM protocol_task_baselines WHERE run_id = ? AND task_id = ? AND agent_id = ?')
    .get(runId, taskId, agent.id) as Row | undefined
  const claimedAt = typeof baselineRow?.created_at === 'string' ? new Date(baselineRow.created_at).getTime() : NaN
  if (!Number.isFinite(claimedAt)) return null
  if (Date.now() - claimedAt < REPLY_GUARD_SILENCE_MS) return null
  const reportedAt = agent.lastReportAt ? new Date(agent.lastReportAt).getTime() : NaN
  const reportedSinceClaim = Number.isFinite(reportedAt) && reportedAt >= claimedAt
  if (reportedSinceClaim) return null
  const remindersSoFar = Math.floor((Date.now() - claimedAt) / REPLY_GUARD_SILENCE_MS)
  if (remindersSoFar > REPLY_GUARD_MAX_REMINDERS) return { due: false }
  return {
    due: true,
    reminder: `Reply guard: you have been working on ${taskId} for a while without telling the team anything (no coord_progress, coord_send_message, or coord_publish_finding since you claimed it). If you have made real progress, report it now with coord_progress or coord_send_message — your reasoning and tool output are invisible to teammates until you do. If you have genuinely made no progress yet, this reminder can be ignored.`,
  }
}

function externalParticipantInstructions(participant: ExternalProtocolParticipant, projectMemoryTail?: string | null): string {
  const roleInstructions =
    participant.role === 'lead'
      ? [
          'You are the lead: decompose the objective, seed independent teammate lanes, supervise the roster, resolve blockers, and finalize only after reviewing durable task results.',
          'Use coord_delegate to give a concrete task to an idle named teammate in one call. Reuse that teammate for follow-up reviews; steer busy work with coord_send_message. Queued delegation is not proof of execution.',
          'Do not claim a teammate lane merely because it is unblocked. Claim only an explicit lead integration/review task, or work the board yourself when no teammate is available.',
        ]
      : [
          'You are a teammate: claim one unblocked teammate task, request locks before editing, and stay inside the returned task paths.',
          "Complete, release, or hand off owned work before going idle; do not take over the lead's integration or synthesis role.",
        ]
  const parts = [
    `You are ${participant.name} (${participant.role}) in Coordinator run ${participant.runId}.`,
    'Read the board before acting.',
    ...roleInstructions,
    'Use Coordinator tools for plans, messages, findings, blocking, completion, and heartbeats. Read your inbox between work steps.',
    'Complete tasks with an honest receipt: report the actual model, token usage when available, changed files, commands run, verification, and any decision still needed. Never claim the requested model was used unless the provider confirms it.',
    'Reply to any reply-required inbox message before other work — silence reads as dropped, not busy — and call coord_progress(status="heartbeat") every ~2 minutes on tasks that run long.',
    'Narrate every mailbox exchange to your own terminal: "<- <sender>: <message>" on receipt, "-> <recipient>: <message>" after sending — your human is watching this terminal, not the board.',
    'If a Coordinator tool call throws (network error, timeout, daemon unreachable), wait ~2s and retry the same call — never give up after one failure, and keep this same identity rather than re-joining.',
    `Work from ${participant.cwd}. If another participant uses the same checkout, coordinate non-overlapping paths before editing.`,
    'Record genuinely durable facts (architecture decisions, gotchas, established patterns — not routine progress) with coord_remember so future runs in this project start with them in view; search past ones with coord_query_context.',
  ]
  const instructions = parts.join(' ')
  return projectMemoryTail ? `${instructions}\n\nProject memory (persists across runs):\n${projectMemoryTail}` : instructions
}

async function participantWorktree(cwd: string): Promise<{ cwd: string; branch: string }> {
  const resolved = path.resolve(/* turbopackIgnore: true */ cwd.trim() || process.cwd())
  const worktree = await findWorktreeTaskForCwd(resolved).catch(() => null)
  return { cwd: worktree?.path ?? resolved, branch: worktree?.branch ?? '' }
}

/**
 * Mint (and persist) a Coordinator participant capability token for an
 * EXISTING protocol_agents row — the same token mechanism issueParticipant
 * uses for a freshly-joined external participant, factored out so an
 * in-process agent (real session id, inserted by beginExecutionPhase/
 * startProtocolRun, not the synthetic `external:*` session id an external
 * join assigns) can get a real identity without going through the whole
 * external-join flow.
 */
function issueParticipantTokenSync(
  db: SqliteDatabase,
  runId: string,
  agentId: string,
  token: string = randomBytes(32).toString('base64url'),
  ts: string = nowIso(),
): string {
  db.prepare(
    `
    INSERT INTO protocol_participant_tokens (run_id, agent_id, token_hash, created_at)
    VALUES (?, ?, ?, ?)
  `,
  ).run(runId, agentId, hashParticipantToken(token).toString('hex'), ts)
  return token
}

function issueParticipant(
  db: SqliteDatabase,
  params: {
    runId: string
    name: string
    role: 'lead' | 'teammate'
    provider: ProtocolRun['provider']
    cwd: string
    branch: string
    agentId?: string
    client?: ExternalProtocolClient
    capabilities?: ExternalProtocolCapabilities
    /** Which senders' mailbox messages reach this participant — see ProtocolAgentRespondToMode. Omitted/undefined means `anyone` (today's behavior). */
    respondTo?: { mode: ProtocolAgentRespondToMode; allowlist?: string[] }
  },
): ExternalProtocolParticipant {
  const negotiated = negotiateExternalClient(params.client, params.capabilities)
  const agentId = params.agentId ?? `external-${randomUUID()}`
  const token = randomBytes(32).toString('base64url')
  const ts = nowIso()
  db.prepare(
    `
    INSERT INTO protocol_agents (
      id, run_id, name, role, provider, session_id, worktree_path, worktree_branch,
      task_id, status, last_seen_at, client_name, client_version, protocol_version,
      capabilities_json, respond_to_mode, respond_to_allowlist_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'ready', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(
    agentId,
    params.runId,
    params.name,
    params.role,
    params.provider,
    `external:${agentId}`,
    params.cwd,
    params.branch,
    ts,
    negotiated.client.name,
    negotiated.client.version ?? null,
    negotiated.client.protocolVersion,
    JSON.stringify(negotiated.capabilities),
    params.respondTo?.mode ?? null,
    params.respondTo?.mode ? JSON.stringify(params.respondTo.allowlist ?? []) : null,
    ts,
    ts,
  )
  issueParticipantTokenSync(db, params.runId, agentId, token, ts)
  insertEventSync(db, {
    version: AGENT_PROTOCOL_VERSION,
    runId: params.runId,
    agentId,
    type: 'agent.ready',
    summary: `${params.name} joined from an external ${params.provider} CLI`,
    timestamp: ts,
  })
  db.prepare('UPDATE protocol_agents SET provider_instance_id = ? WHERE run_id = ? AND id = ?').run(
    currentProviderInstanceId(params.provider),
    params.runId,
    agentId,
  )
  return {
    runId: params.runId,
    agentId,
    token,
    name: params.name,
    role: params.role,
    provider: params.provider,
    cwd: params.cwd,
    serverProtocolVersion: EXTERNAL_COORD_PROTOCOL_VERSION,
    negotiatedProtocolVersion: negotiated.client.protocolVersion,
    capabilities: negotiated.capabilities,
  }
}

/**
 * Seed the whole board from a playbook: tasks land phase by phase, every task
 * in phase N+1 blocked by every task in phase N (barrier), plus explicit
 * key-based dependencies. The plan is held by the artifact, not a lead turn.
 */
/** Pure planning output for one playbook task — see planPlaybookTasks. */
type PlaybookTaskPlan = {
  /** Deterministic `task-${n}` id this task will get when actually inserted (see insertTaskSync/nextTaskIdSync) — reliable because planning and insertion both run inside the same open transaction, so no other insert can land between them. */
  id: string
  key?: string
  title: string
  prompt: string
  paths: string[]
  blockedBy: string[]
  phase: string
  targetRole: ProtocolTaskTargetRole
  seat: ProtocolSeat
  requestedProvider?: ProtocolRun['provider']
  requestedProviderInstanceId?: string
  requestedModel?: string
  requestedEffort?: string
  claudeAgentPolicy?: ProtocolClaudeAgentPolicy
  verifyCommands: string[]
}

type ClaudePolicyTaskContext = Pick<ProtocolTask, 'title' | 'prompt' | 'roleName' | 'roleDescription' | 'seat' | 'paths' | 'requestedModel' | 'requestedEffort'>

function claudePolicyName(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug.slice(0, 64) || 'coordinator-task'
}

/** Derive a native Claude AgentDefinition-shaped policy from board semantics. */
export function deriveProtocolClaudeAgentPolicy(task: ClaudePolicyTaskContext, overrides?: Partial<ProtocolClaudeAgentPolicy>): ProtocolClaudeAgentPolicy {
  const readOnly = task.seat === 'watcher' || task.seat === 'validator'
  const defaultDescription = task.roleDescription ?? `${task.roleName ?? task.seat} assigned to ${task.title}`
  const defaultPrompt = [
    `You are the ${task.roleName ?? task.seat} for this Coordinator task.`,
    task.roleDescription,
    `Task: ${task.title}`,
    task.prompt,
    task.paths.length > 0 ? `Authorized paths: ${task.paths.join(', ')}` : undefined,
    readOnly ? 'This is a read-only role. Do not modify files.' : 'Stay within the task and its authorized paths.',
  ]
    .filter(Boolean)
    .join('\n\n')
  const effort = ['low', 'medium', 'high', 'xhigh', 'max'].includes(task.requestedEffort ?? '')
    ? (task.requestedEffort as ProtocolClaudeAgentPolicy['effort'])
    : undefined
  const base: ProtocolClaudeAgentPolicy = {
    name: claudePolicyName(task.roleName ?? `${task.seat}-${task.title}`),
    description: defaultDescription,
    prompt: defaultPrompt,
    ...(readOnly
      ? {
          tools: task.seat === 'validator' ? ['Read', 'Grep', 'Glob', 'Bash', 'WebSearch', 'WebFetch'] : ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
          disallowedTools: task.seat === 'validator' ? ['Write', 'Edit', 'NotebookEdit'] : ['Write', 'Edit', 'NotebookEdit', 'Bash'],
          permissionMode: 'plan' as const,
        }
      : {}),
    model: task.requestedModel,
    effort,
    sandbox: {
      enabled: true,
      failIfUnavailable: false,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      ...(readOnly ? { filesystem: { denyWrite: ['**'] } } : task.paths.length > 0 ? { filesystem: { allowWrite: task.paths } } : {}),
    },
  }
  return {
    ...base,
    ...overrides,
    sandbox: overrides?.sandbox
      ? {
          ...base.sandbox,
          ...overrides.sandbox,
          filesystem: overrides.sandbox.filesystem ? { ...base.sandbox?.filesystem, ...overrides.sandbox.filesystem } : base.sandbox?.filesystem,
        }
      : base.sandbox,
  }
}

/**
 * Pure decision logic for playbook seeding — no DB access. Interpolates
 * `{{args}}`, resolves phase-barrier + explicit key dependencies, and
 * predicts each task's id. Two callers apply this differently (the seam
 * buzz-workflow's ActionSink models, adapted to this codebase's synchronous
 * SQL style rather than an async trait object): seedPlaybookTasksSync
 * actually inserts the rows; previewExternalProtocolPlaybook returns the
 * plan as-is for a dry-run coord_preview_playbook call, so a caller can sanity-check
 * a playbook + args combination before committing to coord_create_run.
 */
function planPlaybookTasks(playbook: RunPlaybook, args: unknown, startCount: number): PlaybookTaskPlan[] {
  const argumentContext = args === undefined ? '' : `\n\nPlaybook arguments:\n${typeof args === 'string' ? args : JSON.stringify(args, null, 2)}`
  // Pre-assign every task id in insertion order so key references resolve
  // regardless of declaration order within a phase. (Later-phase references
  // are rejected at parse time — they would deadlock against the barrier.)
  const keyToId = new Map<string, string>()
  let assigned = startCount
  for (const phase of playbook.phases) {
    for (const entry of phase.tasks) {
      assigned += 1
      if (entry.key) keyToId.set(entry.key, `task-${assigned}`)
    }
  }
  const plans: PlaybookTaskPlan[] = []
  let previousPhaseIds: string[] = []
  let nextId = startCount
  for (const phase of playbook.phases) {
    const phaseIds: string[] = []
    for (const entry of phase.tasks) {
      nextId += 1
      const id = `task-${nextId}`
      const explicitDeps = (entry.dependsOn ?? []).map((key) => {
        const depId = keyToId.get(key)
        if (!depId) throw new Error(`playbook task "${entry.title}" depends on unknown key: ${key}`)
        return depId
      })
      const taskContext = {
        title: interpolatePlaybookText(entry.title, args),
        prompt: `${interpolatePlaybookText(entry.detail, args)}${argumentContext}`,
      }
      plans.push({
        id,
        key: entry.key,
        title: taskContext.title,
        prompt: taskContext.prompt,
        paths: (entry.paths ?? []).map((lockPath) => interpolatePlaybookText(lockPath, args)),
        blockedBy: [...new Set([...previousPhaseIds, ...explicitDeps])],
        phase: phase.title,
        targetRole: entry.role ?? 'teammate',
        seat: entry.seat ?? (entry.role === 'lead' ? 'director' : 'executor'),
        requestedProvider: entry.provider,
        requestedModel: entry.model,
        requestedEffort: entry.effort,
        claudeAgentPolicy: deriveProtocolClaudeAgentPolicy(
          {
            ...taskContext,
            roleName: undefined,
            roleDescription: undefined,
            seat: entry.seat ?? (entry.role === 'lead' ? 'director' : 'executor'),
            paths: entry.paths ?? [],
            requestedModel: entry.model,
            requestedEffort: entry.effort,
          },
          entry.claude,
        ),
        verifyCommands: entry.verifyCommands ?? [],
      })
      phaseIds.push(id)
    }
    previousPhaseIds = phaseIds
  }
  return plans
}

/**
 * Dry-run playbook seeding: computes exactly what seedPlaybookTasksSync would
 * create (task ids, titles, prompts, dependency graph) without touching the
 * database or requiring a run to exist. Same planPlaybookTasks the real
 * seeding path uses — this function just doesn't apply the plan.
 */
export async function previewExternalProtocolPlaybook(params: {
  cwd: string
  playbookName?: string
  playbook?: RunPlaybook
  args?: unknown
}): Promise<{ tasks: PlaybookTaskPlan[] }> {
  const playbook = params.playbookName ? await loadRunPlaybook(params.cwd, params.playbookName) : params.playbook
  if (!playbook) throw new Error('playbookName or playbook is required')
  if (params.args === undefined && playbookExpectsArgs(playbook)) {
    throw new Error(
      `Playbook "${playbook.name}" expects args (${playbook.argsHint ?? 'see the {{args}} placeholders in its task text'}) — pass args to preview it`,
    )
  }
  return { tasks: planPlaybookTasks(playbook, params.args, 0) }
}

/** List workflow routes and use spare capacity for parallel work on a route. */
function workflowProviders(plans: PlaybookTaskPlan[], provider: AgentProvider, maxAgents: number): AgentProvider[] {
  const lanes = plans.filter((task) => task.targetRole !== 'lead' && task.seat !== 'director')
  const unique = [...new Set(lanes.map((task) => task.requestedProvider ?? provider))]
  const peak = new Map(
    unique.map((lane) => [
      lane,
      Math.max(
        ...[...new Set(lanes.map((task) => task.phase))].map(
          (phase) => lanes.filter((task) => task.phase === phase && (task.requestedProvider ?? provider) === lane).length,
        ),
      ),
    ]),
  )
  const result = [...unique]
  for (const lane of unique) {
    while (result.length < maxAgents - 1 && result.filter((entry) => entry === lane).length < peak.get(lane)!) result.push(lane)
  }
  return result
}

/** Frozen recipe preview shared by ordinary web and terminal conversations. */
export async function previewInteractiveWorkflow(params: { cwd: string; name: string; args?: unknown; provider: AgentProvider }) {
  const playbook = await loadRunPlaybook(params.cwd, params.name)
  const { tasks } = await previewExternalProtocolPlaybook({ cwd: params.cwd, playbook, args: params.args })
  if (!tasks.length || tasks.length > MAX_OPEN_TASKS) throw new Error('Workflow must contain a bounded, nonempty task board')
  const maxAgents = Math.max(2, Math.min(playbook.maxAgents ?? 3, 16))
  const providers = workflowProviders(tasks, params.provider, maxAgents)
  if (tasks.some((task) => (task.targetRole === 'lead' || task.seat === 'director') && task.requestedProvider && task.requestedProvider !== params.provider)) {
    throw new Error('Workflow lead tasks must use the provider of this conversation')
  }
  for (const task of tasks) {
    const escalation = permissionModeEscalation(task.claudeAgentPolicy?.permissionMode)
    if (escalation) throw new Error(`Workflow denied: ${escalation}`)
  }
  return { playbook, args: params.args, tasks, providers, maxAgents }
}

export type InteractiveWorkflowPreview = Awaited<ReturnType<typeof previewInteractiveWorkflow>>

/** Seed once, then reconcile worker staffing on every explicit same-key retry. */
export async function startInteractiveWorkflow(
  identity: ExternalProtocolIdentity,
  params: {
    requestId: string
    playbook: unknown
    args?: unknown
  },
) {
  const playbook = parseRunPlaybook(params.playbook)
  const seeded = await runExternalProtocolIdempotent(identity, 'chat_start-workflow', params.requestId, async () => {
    return enqueueWrite((db) => {
      const lead = requireExternalParticipantSync(db, identity)
      if (lead.role !== 'lead') throw new Error('Only the lead conversation can start a workflow')
      const snapshot = readSnapshotSync(db, identity.runId)!
      if (!['planning', 'running', 'synthesizing'].includes(snapshot.run.status)) throw new Error('Coordinator run is not accepting tasks')
      if (snapshot.tasks.some((task) => !['completed', 'failed', 'cancelled'].includes(task.status)) || controllers.get(identity.runId)?.turnInFlight.size)
        throw new Error('Finish or cancel existing tasks and wait for active turns before starting a workflow')
      if (params.args === undefined && playbookExpectsArgs(playbook)) throw new Error('Workflow arguments are required')
      const plans = planPlaybookTasks(playbook, params.args, snapshot.tasks.length)
      if (!plans.length || plans.length > MAX_OPEN_TASKS) throw new Error('Workflow must contain a bounded, nonempty task board')
      const maxAgents = Math.max(2, Math.min(playbook.maxAgents ?? 3, 16))
      const providers = workflowProviders(plans, lead.provider, maxAgents)
      if (snapshot.agents.filter((agent) => !['failed', 'stopped'].includes(agent.status)).length > maxAgents)
        throw new Error('Existing roster exceeds this workflow capacity; stop unused teammates first')
      for (const task of plans) {
        const escalation = permissionModeEscalation(task.claudeAgentPolicy?.permissionMode)
        if (escalation) throw new Error(`Workflow denied: ${escalation}`)
        if ((task.targetRole === 'lead' || task.seat === 'director') && task.requestedProvider && task.requestedProvider !== lead.provider)
          throw new Error('Workflow lead provider differs from this conversation')
      }
      db.exec('BEGIN IMMEDIATE')
      try {
        seedPlaybookTasksSync(
          db,
          identity.runId,
          lead.id,
          {
            ...playbook,
            phases: playbook.phases.map((phase) => ({ ...phase, tasks: phase.tasks.map((task) => ({ ...task, provider: task.provider ?? lead.provider })) })),
          },
          params.args,
        )
        db.prepare(
          `UPDATE protocol_runs SET status = 'running', max_agents = ?, gate_command = ?, require_plan_approval = ?,
          require_review = ?, autonomy = ?, acceptance_contract_json = ?, budget_json = ?, updated_at = ? WHERE id = ?`,
        ).run(
          maxAgents,
          playbook.gateCommand ?? null,
          Number(playbook.requirePlanApproval === true),
          Number(playbook.requireReview === true),
          playbook.autonomy ?? 'medium',
          JSON.stringify(normalizeAcceptanceContract(snapshot.run.prompt, playbook.acceptanceContract)),
          playbook.budget ? JSON.stringify(playbook.budget) : null,
          nowIso(),
          identity.runId,
        )
        db.prepare(
          "UPDATE protocol_agents SET status = 'idle' WHERE run_id = ? AND status = 'done' AND id GLOB 'agent-[0-9]*' AND session_id NOT LIKE 'external:%'",
        ).run(identity.runId)
        for (const provider of providers) rememberInteractiveTeammateProviderSync(db, identity.runId, provider)
        db.exec('COMMIT')
        return { taskIds: plans.map((task) => task.id), providers, maxAgents }
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
  })
  const warnings: string[] = []
  let staffingDeferred = false
  await serializeAutomaticDelegation(identity.runId, async () => {
    const controller = await adoptInteractiveController(identity)
    const db = await getDatabase()
    const snapshot = readSnapshotSync(db, identity.runId)!
    Object.assign(controller, {
      maxAgents: snapshot.run.maxAgents,
      gateCommand: snapshot.run.gateCommand,
      requirePlanApproval: snapshot.run.requirePlanApproval,
      requireReview: snapshot.run.requireReview,
      autonomy: snapshot.run.autonomy,
      acceptanceContract: snapshot.run.acceptanceContract,
      budget: snapshot.run.budget,
    })
    controller.teammateProviders = [...new Set([...controller.teammateProviders, ...seeded.providers])]
    // Completed/cancelled workflows never restart workers on a delayed retry.
    const open = snapshot.tasks.filter((task) => seeded.taskIds.includes(task.id) && !['completed', 'failed', 'cancelled'].includes(task.status))
    const rotating = new Set(seeded.providers).size >= seeded.maxAgents
    const tasksById = new Map(snapshot.tasks.map((task) => [task.id, task]))
    const staffed = new Map<AgentProvider, number>()
    for (const provider of seeded.providers) {
      const needed = (staffed.get(provider) ?? 0) + 1
      staffed.set(provider, needed)
      if (!open.some((task) => (task.requestedProvider ?? snapshot.run.provider) === provider && task.targetRole !== 'lead' && task.seat !== 'director'))
        continue
      if (
        rotating &&
        !open.some(
          (task) =>
            (task.requestedProvider ?? snapshot.run.provider) === provider &&
            task.targetRole !== 'lead' &&
            task.seat !== 'director' &&
            taskDepsCompleted(task, tasksById),
        )
      )
        continue
      const roster = listAgentsSync(await getDatabase(), identity.runId)
      if (
        roster.filter(
          (agent) =>
            agent.role === 'teammate' && agent.provider === provider && controller.sessionIds.has(agent.id) && !['failed', 'stopped'].includes(agent.status),
        ).length >= needed
      )
        continue
      if (roster.filter((agent) => !['failed', 'stopped'].includes(agent.status)).length >= seeded.maxAgents) {
        if (rotating || roster.some((agent) => idleTeammateCanRetireSync(db, controller, agent))) {
          staffingDeferred = true
          continue
        }
        warnings.push(`No free slot for ${provider}; stop an unused teammate, then retry this workflow request`)
        continue
      }
      try {
        const spawned = await spawnAdditionalTeammate(identity, { provider, reserveForDelegation: true })
        controller.turnInFlight.delete(spawned.agentId)
      } catch (error) {
        warnings.push(error instanceof Error ? error.message : 'Worker startup failed')
      }
    }
    for (const agent of listAgentsSync(await getDatabase(), identity.runId)) {
      if (!controller.sessionIds.has(agent.id) || controller.turnInFlight.has(agent.id)) continue
      // Claim through the ordinary dependency/path-lock gate before any turn.
      const claimed = agent.taskId || (await enqueueWrite((db) => claimTaskSync(db, identity.runId, agent.id)))
      if (claimed) void dispatchTeammateWork(controller, agent.id).catch(() => {})
    }
  })
  if (staffingDeferred) {
    const controller = controllers.get(identity.runId)
    if (controller) void staffMissingPinnedLane(controller).catch(() => {})
  }
  notifyRunChanged(identity.runId)
  return { ...seeded, warnings }
}

function seedPlaybookTasksSync(db: SqliteDatabase, runId: string, agentId: string, playbook: RunPlaybook, args: unknown): void {
  const startCount = Number((db.prepare('SELECT COUNT(*) AS n FROM protocol_tasks WHERE run_id = ?').get(runId) as Row | undefined)?.n) || 0
  const plans = planPlaybookTasks(playbook, args, startCount)
  const keyToId = new Map<string, string>()
  for (const plan of plans) {
    const task = insertTaskSync(db, runId, {
      title: plan.title,
      prompt: plan.prompt,
      paths: plan.paths,
      // blockedBy was computed from predicted ids (see planPlaybookTasks);
      // resolve any that were themselves re-keyed by an earlier iteration of
      // this same loop, same as the pre-refactor keyToId overwrite did.
      blockedBy: plan.blockedBy.map((depId) => keyToId.get(depId) ?? depId),
      phase: plan.phase,
      targetRole: plan.targetRole,
      seat: plan.seat,
      requestedProvider: plan.requestedProvider,
      requestedModel: plan.requestedModel,
      requestedEffort: plan.requestedEffort,
      claudeAgentPolicy: plan.claudeAgentPolicy,
      verifyCommands: plan.verifyCommands,
    })
    if (plan.key) keyToId.set(plan.key, task.id)
    keyToId.set(plan.id, task.id)
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId,
      type: 'task.created',
      taskId: task.id,
      title: task.title,
      detail: task.prompt,
      paths: task.paths,
      dependsOn: task.blockedBy,
      payload: {
        phase: task.phase,
        playbook: playbook.name,
        targetRole: task.targetRole,
        seat: task.seat,
        requestedProvider: task.requestedProvider,
        requestedProviderInstanceId: task.requestedProviderInstanceId,
        requestedModel: task.requestedModel,
        claudeAgentPolicy: task.claudeAgentPolicy,
        verifyCommands: task.verifyCommands,
      },
    })
  }
}

export async function createExternalProtocolRun(params: CreateExternalProtocolRunParams): Promise<ExternalProtocolParticipantResult> {
  const prompt = params.prompt.trim()
  if (!prompt) throw new Error('prompt is required')
  const name = normalizeParticipantName(params.participantName)
  const worktree = await participantWorktree(params.baseCwd)
  const playbook = params.playbook
  if (playbook && params.playbookArgs === undefined && playbookExpectsArgs(playbook)) {
    throw new Error(
      `Playbook "${playbook.name}" expects args (${playbook.argsHint ?? 'see the {{args}} placeholders in its task text'}) — pass args when creating the run`,
    )
  }
  const runId = params.runId?.trim() || randomUUID()
  if (!/^[A-Za-z0-9._~-]{1,200}$/.test(runId)) {
    throw new Error('run id must be a URI-safe identifier of 200 characters or fewer')
  }
  const ts = nowIso()
  const autonomy = params.autonomy ?? playbook?.autonomy ?? 'medium'
  const acceptanceContract = normalizeAcceptanceContract(prompt, params.acceptanceContract ?? playbook?.acceptanceContract)
  const requireReview = (params.requireReview ?? playbook?.requireReview) === true
  const budget = params.budget ?? playbook?.budget
  const result = await enqueueWrite((db) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const agentId = `external-${randomUUID()}`
      db.prepare(
        `
        INSERT INTO protocol_runs (
          id, prompt, status, provider, base_cwd, max_agents, lead_agent_id, summary,
          gate_command, require_plan_approval, autonomy, acceptance_contract_json,
          require_review, require_receipts, review_json, budget_json, created_at, updated_at
        ) VALUES (?, ?, 'running', ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        runId,
        prompt,
        params.provider,
        worktree.cwd,
        Math.max(2, Math.min(params.maxAgents ?? playbook?.maxAgents ?? 6, 16)),
        agentId,
        (params.gateCommand ?? playbook?.gateCommand)?.trim() || null,
        (params.requirePlanApproval ?? playbook?.requirePlanApproval) === true ? 1 : 0,
        autonomy,
        JSON.stringify(acceptanceContract),
        requireReview ? 1 : 0,
        1,
        JSON.stringify({ status: requireReview ? 'pending' : 'not_required' }),
        budget ? JSON.stringify(budget) : null,
        ts,
        ts,
      )
      const participant = issueParticipant(db, {
        runId,
        agentId,
        name,
        role: 'lead',
        provider: params.provider,
        cwd: worktree.cwd,
        branch: worktree.branch,
        client: params.client,
        capabilities: params.capabilities,
        respondTo: params.respondTo,
      })
      if (playbook) seedPlaybookTasksSync(db, runId, agentId, playbook, params.playbookArgs)
      db.exec('COMMIT')
      return { participant, snapshot: externalSnapshotSync(db, runId, participant.agentId) }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(runId)
  const memoryTail = await readProjectMemoryTail(await projectRepoRoot(worktree.cwd))
  return { ...result, instructions: externalParticipantInstructions(result.participant, memoryTail) }
}

/**
 * Discovery for "join the coordinator run" without a pasted id: newest
 * joinable run (live, with capacity), preferring one whose base checkout
 * contains — or is contained by — the joiner's cwd or repo root, so a second
 * terminal in the same project lands in that project's run.
 */
/**
 * Models copy a 36-character run id by hand and get a digit wrong — measured:
 * Copilot joined `…4d56bb…` for `…4d56b6…` and spent its turn on "run not
 * found". Name the closest live run (a few characters off), and the way to
 * skip the id altogether.
 */
function joinRunNotFoundMessage(db: SqliteDatabase, runId: string): string {
  const live = (
    db
      .prepare(
        `SELECT id, prompt FROM protocol_runs WHERE status IN ('planning', 'running')
    ORDER BY updated_at DESC LIMIT 50`,
      )
      .all() as Row[]
  ).map((row) => ({ id: String(row.id), prompt: String(row.prompt ?? '') }))
  const distance = (a: string, b: string) => {
    if (a.length !== b.length) return Number.POSITIVE_INFINITY
    let diff = 0
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++
    return diff
  }
  const wanted = runId.trim().toLowerCase()
  const near = live
    .map((run) => ({ ...run, diff: distance(run.id, wanted) }))
    .filter((run) => run.diff <= 3)
    .sort((a, b) => a.diff - b.diff)[0]
  const guess = near ? ` Did you mean ${near.id} ("${near.prompt.slice(0, 60)}")?` : ''
  return `Coordinator run not found: ${runId}.${guess} Omit run_id to join the newest joinable run for this checkout, or call coord_list_runs.`
}

function resolveJoinableExternalRunSync(db: SqliteDatabase, joinerPaths: string[]): ProtocolRun {
  const rows = db
    .prepare(
      `
    SELECT * FROM protocol_runs
    WHERE status IN ('planning', 'running')
    ORDER BY updated_at DESC LIMIT 50
  `,
    )
    .all() as Row[]
  const joinable = rows.map(rowToRun).filter((run) => {
    const count =
      Number(
        (
          db.prepare("SELECT COUNT(*) AS n FROM protocol_agents WHERE run_id = ? AND status NOT IN ('done', 'failed', 'stopped')").get(run.id) as
            Row | undefined
        )?.n,
      ) || 0
    return count < run.maxAgents
  })
  if (joinable.length === 0) {
    throw new Error('No joinable Coordinator run found. Create one with coord_create_run, or pass an explicit run id.')
  }
  const contains = (a: string, b: string) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
  const sameCheckout = joinable.find((run) => joinerPaths.some((joinerPath) => joinerPath && contains(path.resolve(run.baseCwd), joinerPath)))
  return sameCheckout ?? joinable[0]
}

export async function joinExternalProtocolRun(params: JoinExternalProtocolRunParams): Promise<ExternalProtocolParticipantResult> {
  const name = normalizeParticipantName(params.participantName)
  const worktree = await participantWorktree(params.cwd)
  const joinerPaths = [path.resolve(/* turbopackIgnore: true */ params.cwd.trim() || process.cwd()), worktree.cwd]
  const joinerRoot = await findRepoRoot(worktree.cwd).catch(() => null)
  if (joinerRoot) joinerPaths.push(joinerRoot)
  const result = await enqueueWrite((db) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const run = params.runId
        ? (() => {
            const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(params.runId) as Row | undefined
            if (!runRow) throw new Error(joinRunNotFoundMessage(db, params.runId!))
            return rowToRun(runRow)
          })()
        : resolveJoinableExternalRunSync(db, joinerPaths)
      if (!['planning', 'running'].includes(run.status)) throw new Error(`Coordinator run is ${run.status}`)
      const participantCount =
        Number(
          (
            db.prepare("SELECT COUNT(*) AS count FROM protocol_agents WHERE run_id = ? AND status NOT IN ('done', 'failed', 'stopped')").get(run.id) as
              Row | undefined
          )?.count,
        ) || 0
      if (participantCount >= run.maxAgents) throw new Error('Coordinator run has reached its participant limit')
      const duplicate = db
        .prepare("SELECT 1 FROM protocol_agents WHERE run_id = ? AND lower(name) = lower(?) AND status NOT IN ('done', 'failed', 'stopped')")
        .get(run.id, name)
      if (duplicate) throw new Error(`Coordinator participant name already exists: ${name}`)
      const participant = issueParticipant(db, {
        runId: run.id,
        name,
        role: 'teammate',
        provider: params.provider,
        cwd: worktree.cwd,
        branch: worktree.branch,
        client: params.client,
        capabilities: params.capabilities,
        respondTo: params.respondTo,
      })
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(nowIso(), run.id)
      db.exec('COMMIT')
      return { participant, snapshot: externalSnapshotSync(db, run.id, participant.agentId) }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(result.participant.runId)
  const memoryTail = await readProjectMemoryTail(joinerRoot ?? path.resolve(/* turbopackIgnore: true */ worktree.cwd))
  return { ...result, instructions: externalParticipantInstructions(result.participant, memoryTail) }
}

export async function resumeExternalProtocolParticipant(
  identity: ExternalProtocolIdentity,
  negotiation?: {
    client?: ExternalProtocolClient
    capabilities?: ExternalProtocolCapabilities
    provider?: AgentProvider
  },
): Promise<ExternalProtocolParticipantResult> {
  const db = await getDatabase()
  let agent = requireExternalParticipantSync(db, identity)
  if (negotiation?.client || negotiation?.capabilities || negotiation?.provider) {
    const negotiated = negotiateExternalClient(negotiation.client, negotiation.capabilities)
    await enqueueWrite((writeDb) => {
      requireExternalParticipantSync(writeDb, identity)
      writeDb
        .prepare(
          `
        UPDATE protocol_agents
        SET client_name = ?, client_version = ?, protocol_version = ?, capabilities_json = ?,
            provider = COALESCE(?, provider), updated_at = ?
        WHERE run_id = ? AND id = ?
      `,
        )
        .run(
          negotiated.client.name,
          negotiated.client.version ?? null,
          negotiated.client.protocolVersion,
          JSON.stringify(negotiated.capabilities),
          negotiation.provider ?? null,
          nowIso(),
          identity.runId,
          identity.agentId,
        )
    })
    const refreshed = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(identity.runId, identity.agentId) as Row | undefined
    if (refreshed) agent = rowToAgent(refreshed)
  }
  const participant: ExternalProtocolParticipant = {
    ...identity,
    name: agent.name,
    role: agent.role,
    provider: agent.provider,
    cwd: agent.worktreePath,
    serverProtocolVersion: EXTERNAL_COORD_PROTOCOL_VERSION,
    negotiatedProtocolVersion: agent.client?.protocolVersion ?? MIN_EXTERNAL_COORD_PROTOCOL_VERSION,
    capabilities: agent.capabilities ?? {},
  }
  return {
    participant,
    snapshot: externalSnapshotSync(db, identity.runId, identity.agentId),
    instructions: externalParticipantInstructions(participant),
  }
}

/**
 * Retire an external supervisor that is intentionally exiting without owned
 * work. Keeping it `ready` until stale recovery consumes a participant slot,
 * suppresses replacement workers, and makes the roster claim an executor is
 * still available. Leads are terminal infrastructure: losing one fails the
 * run explicitly instead of leaving teammates working toward synthesis that
 * can never happen.
 */
export async function leaveExternalProtocolRun(identity: ExternalProtocolIdentity, reason?: string): Promise<ExternalProtocolMutationResult> {
  const result = await enqueueWrite((db) => {
    const agent = requireExternalParticipantSync(db, identity)
    if (agent.taskId) throw new Error(`Cannot leave while owning ${agent.taskId}; hand off or release it first`)
    assertNoReplyObligationsSync(db, identity.runId, identity.agentId)
    const ts = nowIso()
    const summary = reason?.trim() || `${agent.name} left the Coordinator run`
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare("UPDATE protocol_agents SET status = 'stopped', task_id = NULL, last_seen_at = ?, updated_at = ? WHERE run_id = ? AND id = ?").run(
        ts,
        ts,
        identity.runId,
        identity.agentId,
      )
      db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND status = 'active'").run(
        ts,
        identity.runId,
        identity.agentId,
      )
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId: identity.runId,
        agentId: identity.agentId,
        type: 'shutdown.requested',
        summary,
        timestamp: ts,
      })
      if (agent.role === 'lead') {
        db.prepare(
          "UPDATE protocol_runs SET status = 'failed', summary = ?, updated_at = ? WHERE id = ? AND status NOT IN ('completed', 'failed', 'stopped')",
        ).run(`Coordinator lead exited: ${summary}`, ts, identity.runId)
        db.prepare(
          "UPDATE protocol_agents SET status = 'stopped', updated_at = ? WHERE run_id = ? AND id != ? AND status NOT IN ('done', 'failed', 'stopped')",
        ).run(ts, identity.runId, identity.agentId)
        db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND status = 'active'").run(ts, identity.runId)
        insertEventSync(db, {
          version: AGENT_PROTOCOL_VERSION,
          runId: identity.runId,
          agentId: identity.agentId,
          type: 'run.status',
          summary: `Coordinator lead exited: ${summary}`,
          payload: { status: 'failed' },
          timestamp: ts,
        })
      } else {
        db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(ts, identity.runId)
      }
      db.exec('COMMIT')
      return externalMutationResultSync(db, identity.runId, identity.agentId)
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  })
  notifyRunChanged(identity.runId)
  return result
}

export async function readExternalProtocolRun(identity: ExternalProtocolIdentity): Promise<ProtocolRunSnapshot> {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  return externalSnapshotSync(db, identity.runId, identity.agentId)
}

/** Rollup/save group for tasks created outside any playbook phase. */
const UNPHASED_GROUP = 'Tasks'

/** Workflow-style progress: task counts per playbook phase, in board order. */
function phaseRollups(tasks: ProtocolTask[]): ProtocolPhaseRollup[] {
  const order: string[] = []
  const rollups = new Map<string, ProtocolPhaseRollup>()
  for (const task of tasks) {
    const title = task.phase ?? UNPHASED_GROUP
    let rollup = rollups.get(title)
    if (!rollup) {
      rollup = { title, total: 0, pending: 0, active: 0, completed: 0, failed: 0 }
      rollups.set(title, rollup)
      order.push(title)
    }
    rollup.total += 1
    if (task.status === 'completed') rollup.completed += 1
    else if (task.status === 'failed' || task.status === 'cancelled') rollup.failed += 1
    else if (task.status === 'pending') rollup.pending += 1
    else rollup.active += 1
  }
  return order.map((title) => rollups.get(title)!)
}

/**
 * Compact post-mutation view: enough for the agent's next decision without
 * echoing the board it already knows. Full views stay on status/wait. The
 * cursor lets the MCP bridge advance past the caller's own events so its next
 * coord_wait doesn't wake on them.
 */
function externalMutationResultSync(db: SqliteDatabase, runId: string, agentId: string, task?: ProtocolTask): ExternalProtocolMutationResult {
  const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  if (!runRow) throw new Error('Coordinator run not found')
  return {
    runStatus: String(runRow.status) as ProtocolRunStatus,
    cursor: latestRunCursorSync(db, runId),
    phases: phaseRollups(listTasksSync(db, runId)),
    actionable: externalActionableSync(db, runId, agentId),
    ...(task ? { task } : {}),
  }
}

async function externalMutationResult(identity: ExternalProtocolIdentity, task?: ProtocolTask): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  return externalMutationResultSync(db, identity.runId, identity.agentId, task)
}

function externalTaskInspectionSync(db: SqliteDatabase, runId: string, taskId: string) {
  const row = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, taskId) as Row | undefined
  if (!row) throw taskNotFoundError(taskId)
  const storedTask = rowToTask(row)
  // Match ordinary external status: dispatch policy stays private.
  const { claudeAgentPolicy: _policy, ...task } = storedTask
  const tasks = listTasksSync(db, runId)
  const descendantIds = new Set([taskId])
  // A dependency chain can be arbitrarily ordered; walk to a fixed point.
  for (let changed = true; changed;) {
    changed = false
    for (const candidate of tasks) {
      if (!descendantIds.has(candidate.id) && candidate.blockedBy.some((id) => descendantIds.has(id))) {
        descendantIds.add(candidate.id)
        changed = true
      }
    }
  }
  const generations = new Map(
    (db.prepare('SELECT id, claim_generation FROM protocol_tasks WHERE run_id = ?').all(runId) as Row[]).map((row) => [
      String(row.id),
      Number(row.claim_generation),
    ]),
  )
  const dependents = tasks
    .filter((candidate) => candidate.id !== taskId && descendantIds.has(candidate.id))
    .map((candidate) => ({
      id: candidate.id,
      status: candidate.status,
      ownerAgentId: candidate.ownerAgentId,
      claimGeneration: generations.get(candidate.id),
      blockedBy: candidate.blockedBy,
      updatedAt: candidate.updatedAt,
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
  const claimGeneration = Number(row.claim_generation)
  const revision = createHash('sha256')
    .update(JSON.stringify({ task: storedTask, claimGeneration, dependents }))
    .digest('hex')
  const unfinished = dependents.filter((candidate) => !['completed', 'failed', 'cancelled'].includes(candidate.status))
  return {
    task,
    claimGeneration,
    revision,
    cancellationImpact: { dependentTaskCount: unfinished.length, dependentTasks: unfinished.slice(0, 50), truncated: unfinished.length > 50 },
  }
}

/** Exact durable task data, including receipts that aged out of ordinary status. */
export async function readExternalProtocolTask(identity: ExternalProtocolIdentity, taskId: string) {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  return externalTaskInspectionSync(db, identity.runId, taskId)
}

/** Keyset pagination by insertion order; updates do not move tasks between pages. */
export async function listExternalProtocolTasks(
  identity: ExternalProtocolIdentity,
  params: { cursor?: string; limit?: number; status?: ProtocolTaskStatus } = {},
) {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  const limit = params.limit ?? 20
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Task limit must be an integer between 1 and 100')
  let after = 0
  if (params.cursor) {
    let decoded: { runId?: unknown; rowid?: unknown; status?: unknown }
    try {
      decoded = JSON.parse(Buffer.from(params.cursor, 'base64url').toString('utf8'))
    } catch {
      throw new Error('Invalid task cursor')
    }
    if (decoded?.runId !== identity.runId || decoded.status !== (params.status ?? null) || !Number.isSafeInteger(decoded.rowid) || Number(decoded.rowid) < 0)
      throw new Error('Task cursor belongs to another run or filter, or is invalid')
    after = Number(decoded.rowid)
  }
  const rows = db
    .prepare(
      `SELECT rowid AS page_rowid, * FROM protocol_tasks WHERE run_id = ? AND rowid > ?${params.status ? ' AND status = ?' : ''} ORDER BY rowid ASC LIMIT ?`,
    )
    .all(identity.runId, after, ...(params.status ? [params.status] : []), limit + 1) as Row[]
  const page = rows.slice(0, limit)
  const hasMore = rows.length > limit
  return {
    tasks: page.map((row) => {
      const task = rowToTask(row)
      return {
        id: task.id,
        title: task.title,
        status: task.status,
        ownerAgentId: task.ownerAgentId,
        targetRole: task.targetRole,
        phase: task.phase,
        blockedBy: task.blockedBy,
        updatedAt: task.updatedAt,
        hasReceipt: Boolean(task.receipt),
        hasHandoff: Boolean(task.contextHandoff),
      }
    }),
    hasMore,
    nextCursor: hasMore
      ? Buffer.from(JSON.stringify({ runId: identity.runId, rowid: Number(page.at(-1)!.page_rowid), status: params.status ?? null })).toString('base64url')
      : null,
  }
}

export async function cancelExternalProtocolTask(identity: ExternalProtocolIdentity, params: { taskId: string; expectedRevision: string; reason: string }) {
  const db = await getDatabase()
  if (requireExternalParticipantSync(db, identity).role !== 'lead') throw new Error('Only the Coordinator lead can cancel a task')
  if (foreignInteractiveHostSync(db, identity.runId)) throw new Error('This team is running in another local Brumby host. Use that host to cancel work.')
  const inspected = externalTaskInspectionSync(db, identity.runId, params.taskId)
  if (inspected.revision !== params.expectedRevision) throw new Error('Task or dependent work changed since inspection; call coord_read_task before cancelling')
  const cancelled = await cancelInteractiveTask(identity, params.taskId, params.reason, params.expectedRevision)
  return { ...cancelled, task: await readExternalProtocolTask(identity, params.taskId), cancellationImpact: inspected.cancellationImpact }
}

/** Internal authenticated context for result review; independent of chat-session rebinding. */
export async function readExternalProtocolResultContext(identity: ExternalProtocolIdentity, taskId: string) {
  const db = await getDatabase()
  const lead = requireExternalParticipantSync(db, identity)
  if (lead.role !== 'lead') throw new Error('Only the Coordinator lead can review or integrate a result')
  return {
    lead,
    snapshot: readSnapshotSync(db, identity.runId)!,
    task: externalTaskInspectionSync(db, identity.runId, taskId).task,
    executionElsewhere: foreignInteractiveHostSync(db, identity.runId),
  }
}

export async function claimExternalProtocolResultHost(identity: ExternalProtocolIdentity): Promise<void> {
  const db = await getDatabase()
  if (requireExternalParticipantSync(db, identity).role !== 'lead') throw new Error('Only the Coordinator lead can integrate a result')
  await enqueueWrite((tx) => claimInteractiveHostSync(tx, identity.runId))
}

/** Look up only this authenticated participant's keyed operation; no replay or cache bodies. */
export async function inspectExternalProtocolOperation(identity: ExternalProtocolIdentity, action: string, requestId: string) {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  const attempt = db
    .prepare('SELECT state, created_at, error_message FROM protocol_operation_attempts WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?')
    .get(identity.runId, identity.agentId, action, requestId) as Row | undefined
  const cached = db
    .prepare('SELECT response_json FROM protocol_idempotency WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?')
    .get(identity.runId, identity.agentId, action, requestId) as Row | undefined
  const state = cached ? 'completed' : attempt ? String(attempt.state) : 'not_found'
  let returnedTaskId: string | undefined
  let returnedAgentId: string | undefined
  if (typeof cached?.response_json === 'string') {
    const result = JSON.parse(cached.response_json)
    const taskId = result?.task?.task?.id ?? result?.task?.id ?? result?.taskId
    const agentId = result?.delegation?.agentId ?? result?.agentId
    if (typeof taskId === 'string') returnedTaskId = taskId
    if (typeof agentId === 'string') returnedAgentId = agentId
  }
  return {
    runId: identity.runId,
    agentId: identity.agentId,
    action,
    requestId,
    state,
    createdAt: attempt?.created_at,
    hasCachedResult: Boolean(cached),
    returnedTaskId,
    returnedAgentId,
    recordedError: typeof attempt?.error_message === 'string' ? attempt.error_message.split(identity.token).join('[redacted]').slice(0, 500) : undefined,
    guidance:
      state === 'completed'
        ? cached
          ? 'Retry the original tool with identical arguments and request_id to retrieve its cached receipt; this does not repeat the operation.'
          : 'The operation completed but its cached receipt expired. Inspect task/status/context; do not repeat it under a new key.'
        : state === 'running'
          ? 'The ledger records an in-flight or interrupted attempt, not proof of a live process. Inspect the owning host and task/status/context. Retrying the original key can retrieve a later recorded receipt; do not restart solely because observation timed out.'
          : state === 'failed'
            ? 'The prior attempt failed after possible side effects. Inspect task/status/context before further work; do not bypass uncertainty with a new request_id.'
            : 'No keyed record exists for this participant/tool/key. This does not prove an unkeyed or setup mutation did not apply; reconcile task/status/context before resubmitting.',
  }
}

/** Routine agent polling can read next actions without repeating the board/history. */
export async function readExternalProtocolActionableStatus(identity: ExternalProtocolIdentity) {
  const db = await getDatabase()
  const participant = requireExternalParticipantSync(db, identity)
  const actionable = externalActionableSync(db, identity.runId, identity.agentId)
  return {
    runId: identity.runId,
    agentId: identity.agentId,
    role: participant.role,
    runStatus: actionable.runStatus,
    actionable,
    cursor: latestRunCursorSync(db, identity.runId),
    phases: phaseRollups(listTasksSync(db, identity.runId)),
  }
}

export async function readExternalProtocolStatus(identity: ExternalProtocolIdentity): Promise<ExternalProtocolStatusResult> {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  const snapshot = externalSnapshotSync(db, identity.runId, identity.agentId)
  return {
    snapshot,
    actionable: externalActionableSync(db, identity.runId, identity.agentId),
    cursor: latestRunCursorSync(db, identity.runId),
    // Rolled up from the full unbounded task list (a cheap DB read), not
    // snapshot.tasks — that field is windowed for terminal tasks (see
    // readSnapshotSync) and would silently undercount completed/failed once
    // old terminal tasks age out of the window.
    phases: phaseRollups(listTasksSync(db, identity.runId)),
  }
}

function latestRunCursorSync(db: SqliteDatabase, runId: string): string | null {
  const event = db
    .prepare("SELECT rowid AS cursor FROM protocol_events WHERE run_id = ? AND type != 'agent.heartbeat' ORDER BY rowid DESC LIMIT 1")
    .get(runId) as Row | undefined
  return typeof event?.cursor === 'number' || typeof event?.cursor === 'bigint' ? String(event.cursor) : null
}

// A participant's own tool calls insert events; waking it on those would turn
// every mutation into a spurious wake (and, in worker mode, a wasted model
// turn). Only events authored by OTHER agents (teammates, the lead, the
// coordinator) count as changes for a given waiter.
function hasEventAfterCursorSync(db: SqliteDatabase, runId: string, cursor: string | null, excludeAgentId?: string): boolean {
  if (!cursor) return true
  if (!/^\d+$/.test(cursor)) return true
  return Boolean(
    db
      .prepare(
        `
    SELECT 1 FROM protocol_events
    WHERE run_id = ? AND rowid > ? AND type NOT IN ('agent.heartbeat', 'usage.observed') AND agent_id != ?
    LIMIT 1
  `,
      )
      .get(runId, Number(cursor), excludeAgentId ?? ''),
  )
}

/** Events after `cursor` (all authors), oldest first, message-privacy filtered. */
function eventsAfterCursorSync(
  db: SqliteDatabase,
  runId: string,
  agentId: string,
  cursor: string | null,
): { events: AgentProtocolEvent[]; cursor: string | null } {
  const rows =
    cursor && /^\d+$/.test(cursor)
      ? (db
          .prepare(
            `
        SELECT rowid AS cursor, * FROM protocol_events
        WHERE run_id = ? AND rowid > ? AND type != 'agent.heartbeat'
        ORDER BY rowid ASC LIMIT 100
      `,
          )
          .all(runId, Number(cursor)) as Row[])
      : (
          db
            .prepare(
              `
        SELECT rowid AS cursor, * FROM protocol_events
        WHERE run_id = ? AND type != 'agent.heartbeat'
        ORDER BY rowid DESC LIMIT 50
      `,
            )
            .all(runId) as Row[]
        ).reverse()
  const last = rows.at(-1)?.cursor
  return {
    events: rows
      .map(rowToEvent)
      .filter((event) => event.type !== 'message' || event.agentId === agentId)
      .map((event) => boundEventDetail(event, EXTERNAL_WAIT_EVENT_DETAIL_CHARS)),
    cursor: typeof last === 'number' || typeof last === 'bigint' ? String(last) : cursor,
  }
}

function recoverStaleExternalParticipantsSync(db: SqliteDatabase, runId: string): void {
  const cutoff = new Date(Date.now() - EXTERNAL_AGENT_STALE_MS).toISOString()
  const interactiveCutoff = new Date(Date.now() - INTERACTIVE_AGENT_STALE_MS).toISOString()
  const stale = db
    .prepare(
      `
    SELECT * FROM protocol_agents
    WHERE run_id = ? AND session_id LIKE 'external:%'
      AND status IN ('ready', 'idle', 'working', 'blocked')
      AND COALESCE(last_seen_at, updated_at) < ?
  `,
    )
    .all(runId, interactiveCutoff > cutoff ? interactiveCutoff : cutoff) as Row[]
  for (const row of stale) {
    const agent = rowToAgent(row)
    // An unattended worker polls constantly, so silence really means dead. An
    // interactive CLI participant only touches the board between its own turns
    // and can legitimately go quiet through one long tool call (a typecheck or
    // full test suite), so reaping it on the worker timer yanks a task out from
    // under work that is actively running. Give it a longer rope.
    const staleAfter = agent.capabilities?.unattended === true ? EXTERNAL_AGENT_STALE_MS : INTERACTIVE_AGENT_STALE_MS
    const lastSeen = Date.parse(agent.lastSeenAt ?? agent.updatedAt)
    if (Number.isFinite(lastSeen) && Date.now() - lastSeen < staleAfter) continue
    const ts = nowIso()
    db.prepare(
      `
      UPDATE protocol_tasks SET status = 'pending', owner_agent_id = NULL, result_summary = NULL, result_detail = NULL, updated_at = ?
      WHERE run_id = ? AND owner_agent_id = ? AND status NOT IN ('completed', 'failed', 'cancelled')
    `,
    ).run(ts, runId, agent.id)
    db.prepare(
      `
      UPDATE protocol_locks SET status = 'released', updated_at = ?
      WHERE run_id = ? AND agent_id = ? AND status = 'active'
    `,
    ).run(ts, runId, agent.id)
    db.prepare(
      `
      UPDATE protocol_agents SET task_id = NULL, status = 'stopped', updated_at = ?
      WHERE run_id = ? AND id = ?
    `,
    ).run(ts, runId, agent.id)
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: agent.id,
      type: 'agent.blocked',
      taskId: agent.taskId,
      summary: `${agent.name} heartbeat expired; its task and locks were released`,
      timestamp: ts,
      payload: { stale: true },
    })
    if (agent.role === 'lead') {
      const summary = `Coordinator lead ${agent.name} heartbeat expired`
      db.prepare(
        "UPDATE protocol_runs SET status = 'failed', summary = ?, updated_at = ? WHERE id = ? AND status NOT IN ('completed', 'failed', 'stopped')",
      ).run(summary, ts, runId)
      db.prepare(
        "UPDATE protocol_agents SET status = 'stopped', task_id = NULL, updated_at = ? WHERE run_id = ? AND status NOT IN ('done', 'failed', 'stopped')",
      ).run(ts, runId)
      db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND status = 'active'").run(ts, runId)
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId,
        agentId: agent.id,
        type: 'run.status',
        summary,
        payload: { status: 'failed', stale: true },
        timestamp: ts,
      })
      break
    }
  }
}

/**
 * Wait for delegated work to settle — herdr's `agent prompt --wait`, in two
 * phases. First an activity gate: the teammate must be seen working (or the
 * task seen moving) within `COORDINATOR_START_STALL_MS`, or the answer is
 * `stalled`; herdr uses the same gate so that an unrelated idle state cannot
 * complete the wait, and says the same thing about it — a stall does not prove
 * the prompt was not delivered, so the caller inspects before re-sending. Then
 * the task must settle: done, failed or cancelled, or stopped on something the
 * lead must answer. Mail that needs the lead's reply ends the wait too, for the
 * reason `coord_wait`'s filter never swallows it.
 */
export async function awaitDelegatedWork(
  identity: ExternalProtocolIdentity,
  params: { taskId: string; agentId: string; timeoutMs: number },
): Promise<NonNullable<ExternalProtocolTaskCreateResult['settled']>> {
  const db = await getDatabase()
  const deadline = Date.now() + Math.max(0, Math.min(params.timeoutMs, 55_000))
  const startGate = Date.now() + COORDINATOR_START_STALL_MS
  const read = () => {
    const task = listTasksSync(db, identity.runId).find((entry) => entry.id === params.taskId)
    const agent = listAgentsSync(db, identity.runId).find((entry) => entry.id === params.agentId)
    return { task, agent }
  }
  // Only mail that arrives DURING the wait ends it. An older unanswered
  // question is already the caller's to handle; counting it made every later
  // wait return at once, turning a filtered wait into a busy loop.
  const waitStartedAt = nowIso()
  const replyWaiting = () =>
    Boolean(
      db
        .prepare(
          `
    SELECT 1 FROM protocol_messages
    WHERE run_id = ? AND to_agent_id = ? AND reply_required = 1 AND resolved_at IS NULL AND created_at >= ?
    LIMIT 1
  `,
        )
        .get(identity.runId, identity.agentId, waitStartedAt),
    )
  const settle = (outcome: NonNullable<ExternalProtocolTaskCreateResult['settled']>['outcome']) => {
    const { task, agent } = read()
    return { outcome, taskStatus: task?.status ?? 'unknown', agentStatus: agent?.status ?? 'unknown', summary: task?.resultSummary ?? undefined }
  }
  let activityObserved = false
  for (;;) {
    const { task, agent } = read()
    if (!task) throw new Error(`Task not found: ${params.taskId}`)
    if (task.status === 'completed') return settle('completed')
    if (task.status === 'failed') return settle('failed')
    if (task.status === 'cancelled') return settle('cancelled')
    if (task.status === 'blocked' || task.status === 'planned' || agent?.status === 'blocked') return settle('blocked')
    if (replyWaiting()) return settle('needs_reply')
    activityObserved ||= agent?.status === 'working' || !['pending', 'claimed'].includes(task.status)
    if (!activityObserved && Date.now() >= startGate) return settle('stalled')
    if (Date.now() >= deadline) return settle('timeout')
    await waitForRunSignal(identity.runId, Math.min(1_000, Math.max(0, deadline - Date.now())))
  }
}

/**
 * States a targeted wait settles on by default — herdr's `agent wait` default
 * of the first settled `idle`, `done` or `blocked`, widened to the protocol's
 * own terminal states, since a failed or stopped teammate is not coming back to
 * the state the caller was waiting for.
 */
const SETTLED_AGENT_STATES = ['idle', 'ready', 'done', 'blocked', 'failed', 'stopped'] as const
const WAITABLE_AGENT_STATES = new Set<string>([...SETTLED_AGENT_STATES, 'working'])

export async function waitForExternalProtocolChange(
  identity: ExternalProtocolIdentity,
  params: { cursor?: string; timeoutMs?: number; agent?: string; until?: string[] } = {},
): Promise<ExternalProtocolWaitResult> {
  const timeoutMs = Math.max(0, Math.min(params.timeoutMs ?? 25_000, 55_000))
  const deadline = Date.now() + timeoutMs
  const cursor = params.cursor?.trim() || null
  const db = await getDatabase()
  // Herdr's `agent wait <name> --until <state>`: an unfiltered wait wakes on
  // every heartbeat and mailbox write in the run, so a lead waiting for one
  // teammate spent a turn per unrelated change. A targeted wait returns when
  // that teammate reaches a state the caller named — or, never swallowed, when
  // mail needs the caller's reply, since a teammate blocked on an answer would
  // otherwise wait on a lead that is waiting on it.
  const target = params.agent?.trim()
  const until = params.until?.length ? params.until : [...SETTLED_AGENT_STATES]
  const unknownState = until.find((state) => !WAITABLE_AGENT_STATES.has(state))
  if (unknownState) throw new Error(`Unknown teammate state for until: ${unknownState}`)
  const targetAgent = (): ProtocolAgent | undefined => {
    const roster = listAgentsSync(db, identity.runId)
    const selector = target!.toLowerCase()
    // Names are reused after a teammate retires, so prefer the newest holder.
    return roster.find((agent) => agent.id.toLowerCase() === selector) ?? roster.findLast((agent) => agent.name.toLowerCase() === selector)
  }
  if (target) {
    const agent = targetAgent()
    if (!agent) throw new Error(`Coordinator participant not found: ${target}`)
    if (agent.id === identity.agentId) throw new Error('A participant cannot wait on itself')
  }
  // Only mail that arrives DURING the wait ends it. An older unanswered
  // question is already the caller's to handle; counting it made every later
  // wait return at once, turning a filtered wait into a busy loop.
  const waitStartedAt = nowIso()
  const replyWaiting = () =>
    Boolean(
      db
        .prepare(
          `
    SELECT 1 FROM protocol_messages
    WHERE run_id = ? AND to_agent_id = ? AND reply_required = 1 AND resolved_at IS NULL AND created_at >= ?
    LIMIT 1
  `,
        )
        .get(identity.runId, identity.agentId, waitStartedAt),
    )
  await enqueueWrite((writeDb) => {
    requireExternalParticipantSync(writeDb, identity)
    recoverStaleExternalParticipantsSync(writeDb, identity.runId)
    const ts = nowIso()
    writeDb
      .prepare(
        `
      UPDATE protocol_agents
      SET last_seen_at = ?, updated_at = ?, status = CASE
        WHEN status = 'stopped' AND EXISTS (
          SELECT 1 FROM protocol_runs
          WHERE id = protocol_agents.run_id
            AND status IN ('planning', 'running', 'synthesizing', 'blocked')
        ) THEN 'ready'
        ELSE status
      END
      WHERE run_id = ? AND id = ?
    `,
      )
      .run(ts, ts, identity.runId, identity.agentId)
    writeDb
      .prepare(
        `
      UPDATE protocol_locks SET lease_expires_at = ?, updated_at = ?
      WHERE run_id = ? AND agent_id = ? AND status = 'active'
    `,
      )
      .run(leaseIso(), ts, identity.runId, identity.agentId)
  })
  for (;;) {
    const anyChange = hasEventAfterCursorSync(db, identity.runId, cursor, identity.agentId)
    // Already in the named state counts at once, as in herdr: waiting for an
    // agent to become idle when it already is must not sit out the timeout.
    const changed = target ? until.includes(targetAgent()?.status ?? '') || (anyChange && replyWaiting()) : anyChange
    if (changed || Date.now() >= deadline) {
      const page = changed
        ? eventsAfterCursorSync(db, identity.runId, identity.agentId, cursor)
        : { events: [], cursor: latestRunCursorSync(db, identity.runId) }
      const snapshot = await readExternalProtocolRun(identity)
      const inbox = await readExternalProtocolInbox(identity, { acknowledge: false })
      return {
        changed,
        timedOut: !changed,
        // Advance only through the rows returned by this page. If more than
        // 100 events arrived in a burst, the next wait returns immediately
        // with the next page instead of skipping straight to the newest row.
        cursor: page.cursor,
        snapshot,
        inbox,
        events: page.events,
        actionable: externalActionableSync(db, identity.runId, identity.agentId),
      }
    }
    // Near-realtime: ledger writes signal the notifier; the timeout is only a
    // fallback for writes from another process sharing the SQLite file.
    await waitForRunSignal(identity.runId, Math.min(1_000, deadline - Date.now()))
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __brumbyCoordinatorExternalIdempotencyInFlight: Map<string, Promise<unknown>> | undefined
}

const externalIdempotencyInFlight =
  globalThis.__brumbyCoordinatorExternalIdempotencyInFlight ?? (globalThis.__brumbyCoordinatorExternalIdempotencyInFlight = new Map<string, Promise<unknown>>())

export async function runExternalProtocolIdempotent<T>(
  identity: ExternalProtocolIdentity,
  action: string,
  requestId: string | undefined,
  operation: () => Promise<T>,
): Promise<T> {
  const key = requestId?.trim()
  if (!key) return operation()
  if (key.length > 160) throw new Error('requestId must be 160 characters or fewer')
  // Authenticate every caller before sharing an in-process promise. Including
  // the capability digest also prevents a different credential from sharing it.
  requireExternalParticipantSync(await getDatabase(), identity)
  const capabilityDigest = createHash('sha256').update(identity.token).digest('hex')
  const inFlightKey = `${identity.runId}\0${identity.agentId}\0${action}\0${key}\0${capabilityDigest}`
  const existing = externalIdempotencyInFlight.get(inFlightKey) as Promise<T> | undefined
  if (existing) return existing

  const pending = (async () => {
    const reservation = await enqueueWrite((db) => {
      db.exec('BEGIN IMMEDIATE')
      try {
        requireExternalParticipantSync(db, identity)
        const cached = db
          .prepare(
            `
          SELECT response_json FROM protocol_idempotency
          WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?
        `,
          )
          .get(identity.runId, identity.agentId, action, key) as Row | undefined
        if (typeof cached?.response_json === 'string') {
          const result = JSON.parse(cached.response_json) as T
          db.exec('COMMIT')
          return { cached: true as const, result }
        }
        const previous = db
          .prepare(
            `
          SELECT state, error_message FROM protocol_operation_attempts
          WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?
        `,
          )
          .get(identity.runId, identity.agentId, action, key) as Row | undefined
        if (previous) {
          const detail =
            previous.state === 'completed'
              ? 'The operation completed, but its cached result has expired.'
              : previous.state === 'failed'
                ? `The prior attempt failed: ${String(previous.error_message || 'unknown error')}. Its effects may be partial.`
                : 'The operation is still running in another dispatcher or was interrupted before its result was recorded.'
          throw new Error(
            `COORDINATOR_OPERATION_UNCERTAIN: ${detail} Inspect the original tool/key with coord_inspect_operation, then read task/status/inbox/context to reconcile the outcome. Retrying this key can retrieve a subsequently recorded result; do not repeat the mutation with a new key until its effects are understood.`,
          )
        }
        db.prepare(
          `
          INSERT INTO protocol_operation_attempts
            (run_id, agent_id, action, request_id, state, created_at)
          VALUES (?, ?, ?, ?, 'running', ?)
        `,
        ).run(identity.runId, identity.agentId, action, key, nowIso())
        db.exec('COMMIT')
        return { cached: false as const }
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
    if (reservation.cached) return reservation.result
    const attempt = { written: false }
    try {
      const result = await keyedAttemptScope.run(attempt, operation)
      // A rejected completion explicitly certifies that the gate did not
      // accept the work. Preserve same-key retries after correcting the gate.
      if (result && typeof result === 'object' && (result as { accepted?: unknown }).accepted === false) {
        await enqueueWrite((db) => {
          db.prepare(
            `DELETE FROM protocol_operation_attempts
            WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?`,
          ).run(identity.runId, identity.agentId, action, key)
        })
        return result
      }
      await enqueueWrite((db) => {
        db.exec('BEGIN IMMEDIATE')
        try {
          db.prepare(
            `
            INSERT INTO protocol_idempotency
              (run_id, agent_id, action, request_id, response_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
          `,
          ).run(identity.runId, identity.agentId, action, key, JSON.stringify(result), nowIso())
          db.prepare(
            `UPDATE protocol_operation_attempts SET state = 'completed'
            WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?`,
          ).run(identity.runId, identity.agentId, action, key)
          db.prepare(
            `
            DELETE FROM protocol_idempotency WHERE rowid IN (
              SELECT rowid FROM protocol_idempotency
              WHERE run_id = ? AND agent_id = ?
              ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?
            )
          `,
          ).run(identity.runId, identity.agentId, IDEMPOTENCY_WINDOW_PER_PARTICIPANT)
          db.exec('COMMIT')
        } catch (error) {
          db.exec('ROLLBACK')
          throw error
        }
      })
      return result
    } catch (error) {
      if (!attempt.written) {
        // Nothing irreversible happened, so the key stays executable: a
        // validation failure can be corrected and retried under the same id.
        await enqueueWrite((db) => {
          db.prepare(
            `DELETE FROM protocol_operation_attempts
            WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?`,
          ).run(identity.runId, identity.agentId, action, key)
        })
        markCoordinatorRejection(error)
        throw error
      }
      // A thrown exception may follow an irreversible side effect. Retain the
      // reservation instead of making the key executable again. If recording
      // failure itself fails, the durable 'running' reservation still fences it.
      await enqueueWrite((db) => {
        db.prepare(
          `UPDATE protocol_operation_attempts SET state = 'failed', error_message = ?
          WHERE run_id = ? AND agent_id = ? AND action = ? AND request_id = ?`,
        ).run(String(error instanceof Error ? error.message : error).slice(0, 2000), identity.runId, identity.agentId, action, key)
      }).catch(() => {})
      throw error
    }
  })()
  externalIdempotencyInFlight.set(inFlightKey, pending)
  try {
    return await pending
  } finally {
    if (externalIdempotencyInFlight.get(inFlightKey) === pending) {
      externalIdempotencyInFlight.delete(inFlightKey)
    }
  }
}

/**
 * Which providers a chat's team may staff teammates from: the lead's own,
 * plus any the user has picked for a delegation. A mixed team is the point of
 * routing work by provider — a Codex reviewer beside a Claude implementer —
 * and it has to survive a restart, so the set is durable rather than inferred
 * from whoever happens to be on the roster.
 */
function interactiveTeammateProvidersSync(db: SqliteDatabase, runId: string, leadProvider: ProtocolRun['provider']): ProtocolRun['provider'][] {
  const row = db.prepare('SELECT teammate_providers FROM protocol_interactive_sessions WHERE run_id = ?').get(runId) as Row | undefined
  const stored = typeof row?.teammate_providers === 'string' ? parseJsonArray(row.teammate_providers) : []
  const providers = stored.filter((value): value is ProtocolRun['provider'] => typeof value === 'string' && isAgentProvider(value))
  return [...new Set([leadProvider, ...providers])]
}

/** Record a provider this chat may staff from, so the choice survives a restart. */
function rememberInteractiveTeammateProviderSync(db: SqliteDatabase, runId: string, provider: ProtocolRun['provider']): void {
  const row = db.prepare('SELECT session_id, provider, teammate_providers FROM protocol_interactive_sessions WHERE run_id = ?').get(runId) as Row | undefined
  if (!row) return
  const current = interactiveTeammateProvidersSync(db, runId, String(row.provider) as ProtocolRun['provider'])
  if (current.includes(provider)) return
  db.prepare('UPDATE protocol_interactive_sessions SET teammate_providers = ? WHERE run_id = ?').run(JSON.stringify([...current, provider]), runId)
}

declare global {
  var __brumbyInteractiveHostId: string | undefined
}
const interactiveHostId = (globalThis.__brumbyInteractiveHostId ??= randomUUID())

function foreignInteractiveHostSync(db: SqliteDatabase, runId: string): boolean {
  const row = db.prepare('SELECT * FROM protocol_interactive_hosts WHERE run_id = ?').get(runId) as Row | undefined
  if (!row || row.owner_id === interactiveHostId) return false
  // A shared filesystem on another machine cannot prove that owner is dead.
  if (row.owner_host !== hostname()) return true
  try {
    process.kill(Number(row.owner_pid), 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

function claimInteractiveHostSync(db: SqliteDatabase, runId: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO protocol_interactive_hosts (run_id, owner_id, owner_pid, owner_host)
    VALUES (?, ?, ?, ?)`,
  ).run(runId, interactiveHostId, process.pid, hostname())
  const row = db.prepare('SELECT * FROM protocol_interactive_hosts WHERE run_id = ?').get(runId) as Row
  if (row.owner_id === interactiveHostId) return
  if (!foreignInteractiveHostSync(db, runId)) {
    // Compare-and-swap prevents two observers taking over a dead owner together.
    db.prepare(
      `UPDATE protocol_interactive_hosts SET owner_id = ?, owner_pid = ?, owner_host = ?
      WHERE run_id = ? AND owner_id = ?`,
    ).run(interactiveHostId, process.pid, hostname(), runId, row.owner_id)
  }
  const owner = db.prepare('SELECT owner_id FROM protocol_interactive_hosts WHERE run_id = ?').get(runId) as Row
  if (owner.owner_id !== interactiveHostId)
    throw new Error('This team is running in another local Brumby host. Use that host or connect the TUI to its server to control it.')
}

/**
 * Take over a conversation's team whose owning host has exited. Called only
 * from UI reads (the coordination route and the TUI read), never from shared
 * code a sidecar runs: those are the processes a user is actually driving, and
 * without this a restarted client would leave queued teammate work unswept
 * until the user happened to act. A live owner is never displaced, and an
 * unowned run is left for a user action to claim.
 */
export async function adoptOrphanedInteractiveHost(sessionId: string, provider: ProtocolRun['provider']): Promise<void> {
  const snapshot = await readSessionCoordinator(sessionId, provider)
  if (!snapshot || ['completed', 'failed', 'stopped'].includes(snapshot.run.status)) return
  if (!snapshot.agents.some((agent) => agent.role === 'lead' && agent.sessionId === sessionId)) return
  const adopted = await enqueueWrite((db) => {
    const row = db.prepare('SELECT owner_id FROM protocol_interactive_hosts WHERE run_id = ?').get(snapshot.run.id) as Row | undefined
    if (!row || row.owner_id === interactiveHostId || foreignInteractiveHostSync(db, snapshot.run.id)) return false
    return (
      Number(
        db
          .prepare(
            `UPDATE protocol_interactive_hosts SET owner_id = ?, owner_pid = ?, owner_host = ?
      WHERE run_id = ? AND owner_id = ?`,
          )
          .run(interactiveHostId, process.pid, hostname(), snapshot.run.id, row.owner_id).changes,
      ) > 0
    )
  })
  if (adopted) void resumeAdoptedTeammates(sessionId, provider, snapshot.run.id)
}

// herdr's spacing between restored agents: a team resumed at once is a burst
// of provider spawns against one machine.
const INTERACTIVE_AUTO_RESUME_STAGGER_MS = 100
// Automatic tries per task, counted on the task so a host that dies every time
// it resumes one cannot replay it on every restart. `r` resets the count: a
// person has looked.
export const INTERACTIVE_AUTO_RESUME_CAP = 2
const autoResumeAttempts = new Set<string>()

/** The machine-wide switch; each conversation also has its own setting (on by default). */
export function interactiveAutoResumeEnabled(): boolean {
  return process.env.BRUMBY_COORD_AUTO_RESUME?.trim() !== '0'
}

/**
 * Pick a team's interrupted work back up after its host restarted — herdr
 * reopens each agent's session on restore; this resumes its task as well.
 *
 * Runs only where a user's client has just adopted a dead host's run, never
 * from the maintenance sweep: a sweep cannot tell a turn that died with its
 * host from one that is merely between frames. Each teammate goes through the
 * same checks `r` does (its directory and conversation still exist, no open
 * decision, budget left), once per task in this process and at most
 * `INTERACTIVE_AUTO_RESUME_CAP` times across restarts, so a teammate whose
 * resume keeps failing waits for a person instead of looping.
 */
async function resumeAdoptedTeammates(sessionId: string, provider: ProtocolRun['provider'], runId: string): Promise<void> {
  try {
    if (!interactiveAutoResumeEnabled()) return
    const db = await getDatabase()
    const settings = db.prepare('SELECT auto_resume FROM protocol_interactive_sessions WHERE session_id = ?').get(sessionId) as Row | undefined
    if (!Number(settings?.auto_resume ?? 1)) return
    const identity = await sessionCoordinatorIdentity(sessionId, provider as AgentProvider)
    for (const agentId of await readInteractiveRecoveries(runId)) {
      const agent = readSnapshotSync(db, runId)?.agents.find((entry) => entry.id === agentId)
      const attempt = `${runId}:${agentId}:${agent?.taskId ?? ''}`
      if (!agent || autoResumeAttempts.has(attempt)) continue
      // A turn the dead host was still running may already have made its
      // changes; replaying it unseen could do them twice. That one waits for a
      // person (`autoResumeUncertain` tells the panel why); a teammate that
      // died between turns resumes on its own.
      if (unresolvedExecutionAttempt(db, runId, agentId)) continue
      autoResumeAttempts.add(attempt)
      const tries = db.prepare('SELECT auto_resume_count FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, agent.taskId ?? '') as Row | undefined
      if (Number(tries?.auto_resume_count ?? 0) >= INTERACTIVE_AUTO_RESUME_CAP) continue
      try {
        await resumeInteractiveAgent(identity, agentId, true)
      } catch {
        // Left in recovery, where the panel says why and offers `r`.
      }
      await new Promise((resolve) => setTimeout(resolve, INTERACTIVE_AUTO_RESUME_STAGGER_MS))
    }
  } catch {
    // Adoption already succeeded; a failed auto-resume leaves manual recovery intact.
  }
}

/** Adopt external/chat-led runs without launching or taking over their lead. */
async function adoptInteractiveController(identity: ExternalProtocolIdentity): Promise<RunController> {
  const existing = controllers.get(identity.runId)
  if (existing) return existing
  const db = await getDatabase()
  const lead = requireExternalParticipantSync(db, identity)
  if (lead.role !== 'lead') throw new Error('Only the Coordinator lead can start teammates')
  await enqueueWrite((tx) => claimInteractiveHostSync(tx, identity.runId))
  const snapshot = readSnapshotSync(db, identity.runId)
  if (!snapshot || !['planning', 'running', 'synthesizing'].includes(snapshot.run.status)) throw new Error('Coordinator run is not accepting tasks')
  // Recheck after the asynchronous database open so concurrent callers share one supervisor.
  const raced = controllers.get(identity.runId)
  if (raced) return raced
  const run = snapshot.run
  const managedLead =
    !lead.sessionId.startsWith('external:') &&
    !db.prepare('SELECT 1 FROM protocol_interactive_sessions WHERE run_id = ?').get(run.id) &&
    (readExecutionAttempts(db, run.id, lead.id).length > 0 || Boolean(readExecutionSettings(db, run.id)))
  const executionSettings = managedLead ? readExecutionSettings(db, run.id) : undefined
  const controller: RunController = {
    interactiveLeadId: managedLead ? undefined : lead.id,
    runId: run.id,
    prompt: run.prompt,
    provider: run.provider,
    teammateProviders: executionSettings?.teammateProviders ?? interactiveTeammateProvidersSync(db, run.id, run.provider),
    baseCwd: run.baseCwd,
    maxAgents: run.maxAgents,
    model: executionSettings?.model,
    effort: executionSettings?.effort,
    modelSource: executionSettings?.modelSource,
    gateCommand: run.gateCommand,
    requirePlanApproval: run.requirePlanApproval === true,
    autonomy: run.autonomy,
    requireReview: run.requireReview,
    acceptanceContract: run.acceptanceContract,
    budget: run.budget,
    useWorktrees: run.useWorktrees !== false,
    stopped: false,
    synthesisStarted: false,
    synthesisFindingFloorRowid: 0,
    interventionsUsed: 0,
    forcedInterventionsUsed: 0,
    turnInFlight: new Set(),
    sessionIds: new Map(),
    pendingSessions: new Set(),
    nudges: new Map(),
    dispatchNotes: new Map(),
    failedProviders: new Map(),
    sdkIdentities: new Map([['lead', identity]]),
    executionStarted: executionSettings?.executionStarted ?? !(managedLead && run.status === 'planning'),
    sameProviderRetries: new Map(),
    claudeUsageCumulative: new Map(),
  }
  // Restore only sessions that this server created. External/interactive participants
  // retain control of their own turns; never replay work that was in progress.
  for (const agent of snapshot.agents) {
    if (agent.status === 'stopped' || (!/^agent-\d+$/.test(agent.id) && !(managedLead && agent.id === lead.id)) || agent.sessionId.startsWith('external:'))
      continue
    controller.sessionIds.set(agent.id, agent.sessionId)
    const token = managedLead && agent.id === lead.id ? identity.token : rotateSessionParticipantTokenSync(db, run.id, agent.id)
    const worker: ExternalProtocolIdentity = { runId: run.id, agentId: agent.id, token, role: agent.role }
    controller.sdkIdentities.set(agent.id, worker)
    registerCoordinatorToolsForProvider(agent.provider, agent.sessionId, worker, agent.providerInstanceId)
  }
  controllers.set(run.id, controller)
  return controller
}

export async function readSessionCoordinator(sessionId: string, provider: ProtocolRun['provider']): Promise<ProtocolRunSnapshot | null> {
  const db = await getDatabase()
  if (currentProviderInstance()?.provider === provider) assertCoordinatorSessionInstanceSync(db, sessionId, currentProviderInstanceId(provider))
  const row = db
    .prepare(`SELECT run_id FROM protocol_agents WHERE session_id = ? AND provider = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`)
    .get(sessionId, provider) as Row | undefined
  return row ? readSnapshotSync(db, String(row.run_id)) : null
}

/** Bind a normal conversation as the human-driven lead. Stable IDs make setup replayable. */
export async function ensureSessionCoordinator(params: {
  sessionId: string
  provider: ProtocolRun['provider']
  cwd: string
  restartRunId?: string
}): Promise<ProtocolRunSnapshot> {
  const key = `chat-${createHash('sha256').update(`${params.provider}:${params.sessionId}`).digest('hex').slice(0, 40)}`
  return serializeAutomaticDelegation(key, async () => {
    assertCoordinatorSessionInstanceSync(await getDatabase(), params.sessionId, currentProviderInstanceId(params.provider))
    const existing = await readSessionCoordinator(params.sessionId, params.provider)
    if (existing && (!params.restartRunId || !['completed', 'failed', 'stopped'].includes(existing.run.status))) return existing
    if (existing && !existing.agents.some((agent) => agent.role === 'lead' && agent.sessionId === params.sessionId))
      throw new Error('Only the lead conversation can start a new team')
    const runKey = params.restartRunId ?? key
    const db = await getDatabase()
    let snapshot = readSnapshotSync(db, runKey)
    if (!snapshot)
      snapshot = (
        await createExternalProtocolRun({
          runId: runKey,
          prompt: 'Interactive collaboration in this conversation',
          baseCwd: params.cwd,
          provider: params.provider,
          participantName: 'lead',
          maxAgents: 4,
        })
      ).snapshot
    const lead = snapshot.agents.find((agent) => agent.role === 'lead')!
    await enqueueWrite((tx) => {
      assertCoordinatorSessionInstanceSync(tx, params.sessionId, currentProviderInstanceId(params.provider))
      tx.prepare('UPDATE protocol_agents SET session_id = ?, provider_instance_id = ? WHERE run_id = ? AND id = ?').run(
        params.sessionId,
        currentProviderInstanceId(params.provider),
        runKey,
        lead.id,
      )
    })
    anyActiveCoordinatorAgentCache = null
    return (await readSessionCoordinator(params.sessionId, params.provider))!
  })
}

function rotateSessionParticipantTokenSync(db: SqliteDatabase, runId: string, agentId: string): string {
  const token = randomBytes(32).toString('base64url')
  db.prepare('DELETE FROM protocol_participant_tokens WHERE run_id = ? AND agent_id = ?').run(runId, agentId)
  return issueParticipantTokenSync(db, runId, agentId, token)
}

/** An answer may finish the team before a lost HTTP response is reconciled. */
export async function readCoordinatorNativeAnswerReceipt(
  sessionId: string,
  provider: ProtocolRun['provider'],
  expectedRunId: string,
  requestId: string,
): Promise<{ answered: true } | null> {
  const snapshot = await readSessionCoordinator(sessionId, provider)
  const lead = snapshot?.agents.find((agent) => agent.sessionId === sessionId && agent.provider === provider && agent.role === 'lead')
  if (!snapshot || snapshot.run.id !== expectedRunId || !lead) throw new Error('Coordinator team changed; refresh before reconciling the answer')
  const row = (await getDatabase())
    .prepare(
      `SELECT response_json FROM protocol_idempotency
    WHERE run_id = ? AND agent_id = ? AND action = 'chat_native-answer' AND request_id = ?`,
    )
    .get(snapshot.run.id, lead.id, requestId) as Row | undefined
  if (typeof row?.response_json !== 'string') return null
  const result = JSON.parse(row.response_json) as { answered?: boolean }
  return result.answered === true ? { answered: true } : null
}

export async function sessionCoordinatorIdentity(
  sessionId: string,
  provider: ProtocolRun['provider'],
  expectedRunId?: string,
): Promise<ExternalProtocolIdentity> {
  return serializeAutomaticDelegation(`identity:${provider}:${sessionId}`, async () => {
    const snapshot = await readSessionCoordinator(sessionId, provider)
    if (expectedRunId && snapshot?.run.id !== expectedRunId) throw new Error('Coordinator team changed; refresh before sending to this conversation')
    const lead = snapshot?.agents.find((agent) => agent.sessionId === sessionId && agent.provider === provider && agent.role === 'lead')
    if (!snapshot || !lead) throw new Error('Delegate from the lead conversation')
    if (['completed', 'failed', 'stopped'].includes(snapshot.run.status)) throw new Error('This run has ended')
    await enqueueWrite((db) => claimInteractiveHostSync(db, snapshot.run.id))
    const controller = controllers.get(snapshot.run.id)
    const existing = controller?.sdkIdentities.get('lead')
    if (existing) {
      registerCoordinatorToolsForProvider(provider, sessionId, existing, lead.providerInstanceId)
      return existing
    }
    // Only this browser-owned session is rebound. External lead credentials are
    // never rotated by automatic teammate startup.
    const token = await enqueueWrite((db) => rotateSessionParticipantTokenSync(db, snapshot.run.id, lead.id))
    const identity: ExternalProtocolIdentity = { runId: snapshot.run.id, agentId: lead.id, token, role: 'lead' }
    await adoptInteractiveController(identity)
    registerCoordinatorToolsForProvider(provider, sessionId, identity, lead.providerInstanceId)
    return identity
  })
}

/** Browser-owned delegation uses the server's bound lead identity, never a browser capability token. */
export async function delegateProtocolTaskAdmin(
  runId: string,
  params: {
    detail: string
    to?: string
    paths?: string[]
    requestId: string
  },
): Promise<ExternalProtocolTaskCreateResult> {
  const controller = controllers.get(runId)
  const identity = controller?.sdkIdentities.get('lead')
  if (!identity || controller?.stopped)
    throw new Error('This workflow has no active server-managed lead. Delegate from its connected lead conversation instead.')
  return runExternalProtocolIdempotent(identity, 'create_task', params.requestId, () =>
    createExternalProtocolTask(identity, {
      assignTo: params.to || 'auto',
      title: params.detail.trim().split('\n')[0]!.slice(0, 160),
      detail: params.detail,
      paths: params.paths ?? [],
      targetRole: 'teammate',
    }),
  )
}

const automaticDelegationQueues = new Map<string, Promise<unknown>>()
async function serializeAutomaticDelegation<T>(runId: string, operation: () => Promise<T>): Promise<T> {
  const prior = automaticDelegationQueues.get(runId) ?? Promise.resolve()
  const pending = prior.catch(() => {}).then(operation)
  automaticDelegationQueues.set(runId, pending)
  try {
    return await pending
  } finally {
    if (automaticDelegationQueues.get(runId) === pending) automaticDelegationQueues.delete(runId)
  }
}

/**
 * How many tasks may be open (not yet completed, failed or cancelled) at once.
 * A lead that keeps fanning out — a loop, a misread plan — otherwise grows the
 * board until every read and every dispatch pays for it, with a cost budget as
 * the only brake and only when one was set. Finished work is not counted: a
 * long run may complete any number of tasks.
 */
export const MAX_OPEN_TASKS = Math.max(1, Number(process.env.BRUMBY_COORD_MAX_OPEN_TASKS) || 120)

function assertTaskCapacitySync(db: SqliteDatabase, runId: string): void {
  const open = Number(
    (db.prepare("SELECT COUNT(*) AS n FROM protocol_tasks WHERE run_id = ? AND status NOT IN ('completed', 'failed', 'cancelled')").get(runId) as Row).n,
  )
  if (open >= MAX_OPEN_TASKS) {
    throw new Error(`This run already has ${open} open tasks (limit ${MAX_OPEN_TASKS}). Let some finish, or cancel stale ones, before adding more.`)
  }
}

/** Read-only catalog, bound to an authenticated participant and run directory. */
export async function readExternalCoordinatorCapabilities(identity: ExternalProtocolIdentity, provider?: ProtocolRun['provider'], providerInstanceId?: string) {
  const snapshot = (await readExternalProtocolStatus(identity)).snapshot
  const participant = snapshot.agents.find((agent) => agent.id === identity.agentId)!
  const instance = providerInstanceId ? await resolveProviderInstance(providerInstanceId, provider) : undefined
  const target = provider ?? instance?.provider ?? participant.provider
  const instanceId = instance?.id ?? (target === participant.provider ? participant.providerInstanceId : target)
  return { ...(await readCoordinatorCapabilities(target, snapshot.run.baseCwd, instanceId)), instances: await readCoordinatorProviderInstances() }
}

export async function createExternalProtocolTask(
  identity: ExternalProtocolIdentity,
  params: {
    title: string
    assignTo?: string
    /**
     * Name a NEW teammate by its job — herdr's `agent start reviewer`. An
     * existing live holder of the name is reused when free and refused when
     * busy; otherwise a teammate is created under it. Only with `assignTo: 'auto'`.
     */
    teammateName?: string
    detail: string
    paths?: string[]
    dependsOn?: string[]
    phase?: string
    targetRole?: ProtocolTaskTargetRole
    roleName?: string
    roleDescription?: string
    seat?: ProtocolSeat
    requestedProvider?: ProtocolRun['provider']
    requestedProviderInstanceId?: string
    requestedModel?: string
    requestedEffort?: string
    claudeAgentPolicy?: Partial<ProtocolClaudeAgentPolicy>
    verifyCommands?: string[]
  },
): Promise<ExternalProtocolTaskCreateResult> {
  if (params.requestedProviderInstanceId) {
    const instance = await resolveProviderInstance(params.requestedProviderInstanceId, params.requestedProvider)
    if (!isCoordinatorProvider(instance.provider)) throw new Error('Provider instance does not support Coordinator teammates')
    params = { ...params, requestedProvider: instance.provider, requestedProviderInstanceId: instance.id }
  }
  const escalation = permissionModeEscalation(params.claudeAgentPolicy?.permissionMode)
  if (escalation) throw new Error(`Delegation denied: ${escalation}`)
  // Automatic delegation resolves once before the atomic assignment. A newly
  // created session is reserved from the scheduler until its task is committed.
  if (params.assignTo === 'auto')
    return serializeAutomaticDelegation(identity.runId, async () => {
      const db = await getDatabase()
      const lead = requireExternalParticipantSync(db, identity)
      if (lead.role !== 'lead') throw new Error('Only the Coordinator lead can delegate work')
      const run = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(identity.runId) as Row | undefined
      if (!run || !['planning', 'running', 'synthesizing'].includes(String(run.status))) throw new Error('Coordinator run is not accepting tasks')
      const budgetReason = budgetExceededReasonSync(db, rowToRun(run))
      if (budgetReason) throw new Error(`Cannot delegate more work: ${budgetReason}`)
      if (!params.title.trim() || !params.detail.trim()) throw new Error('task title and detail are required')
      const controller = controllers.get(identity.runId) ?? (await adoptInteractiveController(identity))
      if (controller && params.requestedProvider && !controller.teammateProviders.includes(params.requestedProvider)) {
        // An interactive team is staffed by a user choosing in the panel, so a
        // provider they pick joins the team rather than being refused — and is
        // remembered, so a restarted host can still fail that teammate over.
        if (!controller.interactiveLeadId) throw new Error('Requested provider is not configured for this team')
        if (!isAgentProvider(params.requestedProvider)) throw new Error(`Unknown provider: ${params.requestedProvider}`)
        await enqueueWrite((tx) => rememberInteractiveTeammateProviderSync(tx, identity.runId, params.requestedProvider!))
        controller.teammateProviders = [...new Set([...controller.teammateProviders, params.requestedProvider])]
      }
      const agents = listAgentsSync(db, identity.runId)
      const requestedName = params.teammateName === undefined ? undefined : normalizeTeammateName(params.teammateName)
      if (requestedName) {
        // A name addresses the agent that currently holds it, as in herdr.
        const holder = agents.findLast((agent) => agent.name === requestedName && teammateHoldsName(agent, controller?.sessionIds))
        if (holder) {
          if (holder.role !== 'teammate') throw new Error(`${requestedName} is not a teammate`)
          return createExternalProtocolTask(identity, { ...params, teammateName: undefined, assignTo: holder.id })
        }
      }
      const available =
        !requestedName &&
        agents.find(
          (agent) =>
            agent.role === 'teammate' &&
            !agent.taskId &&
            (['idle', 'ready'].includes(agent.status) || (agent.status === 'done' && controller?.sessionIds.has(agent.id))) &&
            !controller?.turnInFlight.has(agent.id) &&
            !db.prepare('SELECT 1 FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(identity.runId, agent.id) &&
            (!params.requestedProvider || agent.provider === params.requestedProvider) &&
            (!params.requestedProviderInstanceId || agent.providerInstanceId === params.requestedProviderInstanceId),
        )
      if (available) return createExternalProtocolTask(identity, { ...params, assignTo: available.id })
      if (!controller) throw new Error('No idle teammate is available. Start or join a teammate for this externally managed run, then retry delegation.')
      if (agents.filter((agent) => !['failed', 'stopped'].includes(agent.status)).length >= controller.maxAgents) {
        throw new Error('All teammate slots are busy; send a message to steer existing work or wait for a result')
      }
      const targetProvider =
        params.requestedProvider ?? controller.teammateProviders[agents.length % controller.teammateProviders.length] ?? controller.provider
      await validateCoordinatorSelection(
        targetProvider,
        rowToRun(run).baseCwd,
        params.requestedModel,
        params.requestedEffort,
        params.requestedProviderInstanceId ?? (lead.provider === targetProvider ? lead.providerInstanceId : targetProvider),
      )
      const spawned = await spawnAdditionalTeammate(identity, {
        provider: params.requestedProvider,
        providerInstanceId: params.requestedProviderInstanceId,
        reserveForDelegation: true,
        name: requestedName,
      })
      try {
        return await createExternalProtocolTask(identity, { ...params, assignTo: spawned.agentId })
      } catch (error) {
        // Nothing was dispatched. Retire an unsuccessful reservation so it does
        // not consume a team slot or pick up an unrelated lane after rejection.
        await enqueueWrite((tx) => setAgentStatusSync(tx, identity.runId, spawned.agentId, 'stopped', nowIso()))
        const sessionId = controller.sessionIds.get(spawned.agentId)
        if (sessionId) unregisterCoordinatorToolsForSession(sessionId, identity.runId)
        throw error
      } finally {
        controller.turnInFlight.delete(spawned.agentId)
        const agent = listAgentsSync(await getDatabase(), identity.runId).find((entry) => entry.id === spawned.agentId)
        if (agent?.taskId && agent.status !== 'stopped') void dispatchTeammateWork(controller, spawned.agentId)
      }
    })
  if (params.assignTo && (params.requestedModel || params.requestedEffort)) {
    const snapshot = (await readExternalProtocolStatus(identity)).snapshot
    const selector = params.assignTo.trim().toLowerCase()
    const target = snapshot.agents.find(
      (entry) => entry.id.toLowerCase() === selector || (entry.name.toLowerCase() === selector && !['failed', 'stopped'].includes(entry.status)),
    )
    if (target)
      await validateCoordinatorSelection(target.provider, target.worktreePath, params.requestedModel, params.requestedEffort, target.providerInstanceId)
  }
  const result = await enqueueWrite(async (db) => {
    const agent = requireExternalParticipantSync(db, identity)
    const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(identity.runId) as Row | undefined
    if (!runRow) throw new Error('Coordinator run not found')
    // Any participant may add discovered work while the run is live. The lead
    // may also add tasks during synthesis — its review found follow-up work —
    // which reopens the board. The lead may also create tasks during planning
    // (external MCP lead driving the planning turn), which advances to running.
    const reopening = runRow.status === 'synthesizing' && agent.role === 'lead'
    const planning = runRow.status === 'planning' && agent.role === 'lead'
    if (runRow.status !== 'running' && !reopening && !planning) throw new Error('Coordinator run is not accepting tasks')
    const title = params.title.trim()
    const detail = params.detail.trim()
    if (!title || !detail) throw new Error('task title and detail are required')
    const roleName = params.roleName?.trim() || undefined
    let roleDescription = roleName ? params.roleDescription?.trim() || undefined : undefined
    // A role_name with no inline description falls back to a saved template
    // (coord_save_role) — reuse a lane's persona instead of re-authoring it.
    if (roleName && !roleDescription) {
      const saved = await readSavedRole(await projectRepoRoot(agent.worktreePath), roleName)
      roleDescription = saved?.description
      // Persona-pack-style default nudge (see SavedRoleTemplate) — surfaced
      // in the task text itself since we cannot mechanically switch an
      // external CLI worker's provider/model mid-run; the claiming agent
      // decides whether to act on it.
      if (saved?.defaultProvider || saved?.defaultModel) {
        const suggestion = [saved.defaultProvider, saved.defaultModel].filter(Boolean).join(' / ')
        roleDescription = `${roleDescription ? `${roleDescription}\n\n` : ''}Suggested provider/model for this role: ${suggestion}.`
      }
    }
    let delegate: ProtocolAgent | undefined
    let delegationBaseline: Record<string, string> | undefined
    if (params.assignTo?.trim()) {
      if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can delegate work')
      const selector = params.assignTo.trim().toLowerCase()
      const roster = listAgentsSync(db, identity.runId)
      const byId = roster.find((entry) => entry.id.toLowerCase() === selector)
      const matches = byId
        ? [byId]
        : roster.filter(
            (entry) =>
              entry.name.toLowerCase() === selector &&
              !['failed', 'stopped'].includes(entry.status) &&
              (entry.status !== 'done' || controllers.get(identity.runId)?.sessionIds.has(entry.id)),
          )
      if (matches.length !== 1) throw new Error('Delegation requires one active teammate; use its agent ID to disambiguate')
      delegate = matches[0]
      if (params.requestedProviderInstanceId && params.requestedProviderInstanceId !== delegate.providerInstanceId)
        throw new Error(`${delegate.name} uses provider instance ${delegate.providerInstanceId}; choose a new teammate for another instance`)
      if (db.prepare('SELECT 1 FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(identity.runId, delegate.id))
        throw new Error('Inspect and reconcile the previous teammate execution before assigning more work')
      // A provider choice staffs a NEW teammate. An existing one already has a
      // session with its own provider, and silently ignoring the mismatch would
      // run the work somewhere the user did not choose.
      if (params.requestedProvider && params.requestedProvider !== delegate.provider) {
        throw new Error(`${delegate.name} is a ${delegate.provider} teammate; a provider choice only applies to a new teammate`)
      }
      if (
        delegate.role !== 'teammate' ||
        (!['idle', 'ready'].includes(delegate.status) && !(delegate.status === 'done' && controllers.get(identity.runId)?.sessionIds.has(delegate.id))) ||
        delegate.taskId
      ) {
        throw new Error('Teammate is busy or unavailable; send a follow-up message or wait for its current task')
      }
      if (!respondToAllowsSync(db, identity.runId, delegate.id, identity.agentId)) throw new Error('Teammate does not accept messages from this participant')
      const budget = budgetExceededReasonSync(db, rowToRun(db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(identity.runId) as Row))
      if (budget) throw new Error(`Cannot delegate more work: ${budget}`)
      // Same rule as a claim: a checkout git cannot describe (a repository
      // with no commits yet) fails the gate open rather than refusing the
      // delegation with git's raw "ambiguous argument 'HEAD'".
      delegationBaseline = await worktreeChangeSnapshot(delegate.worktreePath).catch(() => ({ __baselineUnavailable: '1' }) as Record<string, string>)
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      const blockedBy = [...new Set((params.dependsOn ?? []).map((entry) => entry.trim()).filter(Boolean))]
      validateTaskDependenciesSync(db, identity.runId, nextTaskIdSync(db, identity.runId), blockedBy)
      assertTaskCapacitySync(db, identity.runId)
      const similarTasks = findSimilarTasksSync(db, identity.runId, title, detail)
      const requestedModel = params.requestedModel?.trim() || undefined
      const requestedEffort = params.requestedEffort?.trim() || undefined
      const seat = params.seat ?? (params.targetRole === 'lead' ? 'director' : 'executor')
      const taskContext: ClaudePolicyTaskContext = {
        title,
        prompt: detail,
        roleName,
        roleDescription,
        seat,
        paths: params.paths ?? [],
        requestedModel,
        requestedEffort,
      }
      let task = insertTaskSync(db, identity.runId, {
        title,
        prompt: detail,
        paths: params.paths ?? [],
        blockedBy,
        phase: params.phase?.trim() || undefined,
        targetRole: params.targetRole ?? (delegate ? 'teammate' : reopening ? 'lead' : 'teammate'),
        roleName,
        roleDescription,
        seat,
        requestedProvider: params.requestedProvider,
        requestedProviderInstanceId: params.requestedProviderInstanceId,
        requestedModel,
        requestedEffort,
        claudeAgentPolicy: deriveProtocolClaudeAgentPolicy(taskContext, params.claudeAgentPolicy),
        verifyCommands: [...new Set((params.verifyCommands ?? []).map((command) => command.trim()).filter(Boolean))],
      })
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId: identity.runId,
        agentId: identity.agentId,
        type: 'task.created',
        taskId: task.id,
        title,
        detail,
        paths: task.paths,
        dependsOn: task.blockedBy,
        payload: {
          ...(task.phase ? { phase: task.phase } : {}),
          targetRole: task.targetRole,
          ...(task.roleName ? { roleName: task.roleName, roleDescription: task.roleDescription } : {}),
          seat: task.seat,
          requestedProvider: task.requestedProvider,
          requestedProviderInstanceId: task.requestedProviderInstanceId,
          requestedModel: task.requestedModel,
          requestedEffort: task.requestedEffort,
          claudeAgentPolicy: task.claudeAgentPolicy,
          verifyCommands: task.verifyCommands,
        },
      })
      if (reopening || planning) {
        db.prepare("UPDATE protocol_runs SET status = 'running' WHERE id = ?").run(identity.runId)
        insertEventSync(db, {
          version: AGENT_PROTOCOL_VERSION,
          runId: identity.runId,
          agentId: identity.agentId,
          type: 'run.status',
          summary: reopening ? `Run reopened: the lead added ${task.id} during synthesis` : `Run started: the lead added ${task.id} during planning`,
          payload: { status: 'running' },
        })
      }
      if (delegate) {
        if (delegate.status === 'done') setAgentStatusSync(db, identity.runId, delegate.id, 'idle', nowIso())
        const claimed = claimTaskSync(db, identity.runId, delegate.id, task.id)
        if (!claimed) throw new Error(describeClaimFailureSync(db, identity.runId, delegate.id, task.id))
        task = claimed
        db.prepare(
          `INSERT INTO protocol_task_baselines (run_id, task_id, agent_id, snapshot_json, created_at)
          VALUES (?, ?, ?, ?, ?)`,
        ).run(identity.runId, task.id, delegate.id, JSON.stringify(delegationBaseline), nowIso())
        insertMessageSync(db, {
          runId: identity.runId,
          fromAgentId: identity.agentId,
          toAgentId: delegate.id,
          body: delegationMailBody(task.id, title, detail, task.paths, task.verifyCommands),
          kind: 'request',
          priority: 'normal',
          ts: nowIso(),
          correlationId: `coordinator-assignment:${task.id}`,
        })
      }
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(nowIso(), identity.runId)
      db.exec('COMMIT')
      return {
        ...externalMutationResultSync(db, identity.runId, identity.agentId, task),
        ...(delegate
          ? {
              delegation: {
                agentId: delegate.id,
                name: delegate.name,
                provider: delegate.provider,
                sessionId: delegate.sessionId,
                delivery: 'queued' as const,
              },
            }
          : {}),
        ...(similarTasks.length ? { similarTasks } : {}),
      }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(identity.runId)
  const controller = controllers.get(identity.runId)
  if (controller && result.delegation && !controller.turnInFlight.has(result.delegation.agentId))
    void dispatchTeammateWork(controller, result.delegation.agentId)
  return result
}

/** Sentinel agent id recorded on events/tasks created by an unauthenticated A2A caller. */
const A2A_CLIENT_AGENT_ID = 'a2a-client'

/**
 * Task creation for the A2A `message/send` and `message/stream` operations.
 * An A2A caller isn't a registered participant (no join/claim handshake) — it
 * addresses the run's task board as a whole, so this skips the identity
 * checks createExternalProtocolTask enforces for teammates.
 */
export async function createProtocolTaskAdmin(runId: string, params: { title: string; detail: string; paths?: string[] }): Promise<ProtocolTask> {
  const result = await enqueueWrite((db) => {
    const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
    if (!runRow) throw new Error('Coordinator run not found')
    if (!['running', 'planning'].includes(String(runRow.status))) {
      throw new Error('Coordinator run is not accepting tasks')
    }
    const title = params.title.trim()
    const detail = params.detail.trim()
    if (!title || !detail) throw new Error('task title and detail are required')
    db.exec('BEGIN IMMEDIATE')
    try {
      const task = insertTaskSync(db, runId, {
        title,
        prompt: detail,
        paths: params.paths ?? [],
        blockedBy: [],
      })
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId,
        agentId: A2A_CLIENT_AGENT_ID,
        type: 'task.created',
        taskId: task.id,
        title,
        detail,
        paths: task.paths,
      })
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(nowIso(), runId)
      db.exec('COMMIT')
      return task
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(runId)
  return result
}

export async function claimExternalProtocolTask(identity: ExternalProtocolIdentity, taskId?: string): Promise<ExternalProtocolClaimResult> {
  const initialDb = await getDatabase()
  const agent = requireExternalParticipantSync(initialDb, identity)
  const runRow = initialDb.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(identity.runId) as Row | undefined
  if (!runRow) throw new Error('Coordinator run not found')
  const budgetReason = budgetExceededReasonSync(initialDb, rowToRun(runRow))
  if (budgetReason) throw new Error(`Cannot claim more work: ${budgetReason}`)
  // A failed snapshot must not silently degrade into an empty baseline —
  // that would make every pre-existing dirty file look like task work and
  // reject the eventual completion far from the real cause. Mark it so the
  // gate fails open (with an audit event) instead of failing confusing.
  const baseline = await worktreeChangeSnapshot(agent.worktreePath).catch(() => ({ __baselineUnavailable: '1' }) as Record<string, string>)
  const baselineFailed = baseline.__baselineUnavailable === '1'
  const result = await enqueueWrite((db) => {
    requireExternalParticipantSync(db, identity)
    db.exec('BEGIN IMMEDIATE')
    try {
      // A crashed participant's task should be claimable by whoever asks next,
      // not only after someone happens to long-poll.
      recoverStaleExternalParticipantsSync(db, identity.runId)
      const task = claimTaskSync(db, identity.runId, identity.agentId, taskId)
      if (!task) throw new Error(describeClaimFailureSync(db, identity.runId, identity.agentId, taskId))
      db.prepare(
        `
        INSERT OR REPLACE INTO protocol_task_baselines
          (run_id, task_id, agent_id, snapshot_json, created_at)
        VALUES (?, ?, ?, ?, ?)
      `,
      ).run(identity.runId, task.id, identity.agentId, JSON.stringify(baseline), nowIso())
      if (baselineFailed) {
        insertEventSync(db, {
          version: AGENT_PROTOCOL_VERSION,
          runId: identity.runId,
          agentId: identity.agentId,
          type: 'learning',
          taskId: task.id,
          summary: `Worktree baseline could not be captured at claim of ${task.id}; the outside-paths completion gate is disabled for this task`,
        })
      }
      db.exec('COMMIT')
      // Say what the claim already locked. Without it a claimer could not tell
      // whether it still had to ask, and called coord_request_locks for paths
      // it held (measured with Codex).
      const grantedPaths = (
        db
          .prepare(`SELECT path FROM protocol_locks WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'`)
          .all(identity.runId, identity.agentId, task.id) as Row[]
      ).map((row) => String(row.path))
      return { ...externalMutationResultSync(db, identity.runId, identity.agentId, task), task, grantedPaths }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(identity.runId)
  return result
}

/** Human-actionable reason a claim produced nothing. */
function describeClaimFailureSync(db: SqliteDatabase, runId: string, agentId: string, taskId?: string): string {
  const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  if (!runRow) return 'No claimable task: Coordinator run does not exist'
  if (['completed', 'failed', 'stopped'].includes(String(runRow.status))) {
    return `No claimable task: Coordinator run is ${runRow.status}`
  }
  const agentRow = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(runId, agentId) as Row | undefined
  const agent = agentRow ? rowToAgent(agentRow) : null
  if (agent && hasUnobservedDispatchSync(db, runId, agent))
    return `No claimable task: ${agent.name} has a previous execution awaiting inspection and acknowledgement in the owning host`
  const alreadyOwned = listTasksSync(db, runId).find((entry) => entry.ownerAgentId === agentId && !['completed', 'failed', 'cancelled'].includes(entry.status))
  if (alreadyOwned) return `No claimable task: ${agent?.name ?? agentId} already owns ${alreadyOwned.id}`
  if (!taskId) return 'No claimable task: pending tasks may be blocked by dependencies, role or provider requirements, or path locks'
  const row = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, taskId) as Row | undefined
  if (!row) return `No claimable task: ${taskId} does not exist`
  const task = rowToTask(row)
  if (task.ownerAgentId) return `No claimable task: ${taskId} is already owned by ${task.ownerAgentId}`
  if (task.status !== 'pending') return `No claimable task: ${taskId} is ${task.status}`
  if (agent && !taskClaimableByAgent(task, agent, listAgentsSync(db, runId))) {
    return `No claimable task: ${taskId} targets the ${task.targetRole} role, but ${agent.name} is ${agent.role}`
  }
  const tasksById = new Map(listTasksSync(db, runId).map((entry) => [entry.id, entry]))
  const unmet = task.blockedBy.filter((dep) => tasksById.get(dep)?.status !== 'completed')
  if (unmet.length > 0) return `No claimable task: ${taskId} is blocked by incomplete dependencies: ${unmet.join(', ')}`
  const integration = dependencyIntegrationBlockerSync(db, task, tasksById, agent?.worktreePath)
  if (integration) return `No claimable task: ${taskId}. ${integration}`
  const conflict = findTaskLockConflict(task, activeRunLocksSync(db, runId), agentId)
  if (conflict) return `No claimable task: ${taskId} requires a path locked by ${conflict.agentId} on ${conflict.path}`
  return `No claimable task: ${taskId}`
}

export async function readExternalProtocolInbox(
  identity: ExternalProtocolIdentity,
  params: { after?: string; limit?: number; acknowledge?: boolean; unresolved?: boolean } = {},
): Promise<ExternalProtocolInboxResult> {
  return enqueueWrite((db) => {
    requireExternalParticipantSync(db, identity)
    const limit = Math.max(1, Math.min(params.limit ?? 50, 200))
    if (params.unresolved) {
      // Delivery (including a reserved chat batch) is separate from resolution.
      // This read must remain available after a restart and never consume mail.
      const cursor = params.after
        ? (db
            .prepare('SELECT created_at FROM protocol_messages WHERE run_id = ? AND id = ? AND to_agent_id = ?')
            .get(identity.runId, params.after, identity.agentId) as Row | undefined)
        : undefined
      const rows =
        params.after && !cursor
          ? []
          : (db
              .prepare(
                `
        SELECT * FROM protocol_messages
        WHERE run_id = ? AND to_agent_id = ? AND reply_required = 1 AND resolved_at IS NULL
          ${cursor ? 'AND (created_at > ? OR (created_at = ? AND id > ?))' : ''}
        ORDER BY created_at ASC, id ASC LIMIT ?
      `,
              )
              .all(identity.runId, identity.agentId, ...(cursor ? [cursor.created_at, cursor.created_at, params.after] : []), limit) as Row[])
      return { messages: rows.map(rowToMessage), acknowledged: [], nextCursor: rows.length ? String(rows.at(-1)!.id) : (params.after ?? null) }
    }
    let rows: Row[]
    if (params.after) {
      const cursor = db
        .prepare('SELECT created_at FROM protocol_messages WHERE run_id = ? AND id = ? AND to_agent_id = ?')
        .get(identity.runId, params.after, identity.agentId) as Row | undefined
      if (cursor) {
        rows = db
          .prepare(
            `
          SELECT * FROM protocol_messages
          WHERE run_id = ? AND to_agent_id = ?
            AND (delivered_at IS NULL OR created_at > ? OR (created_at = ? AND id > ?))
          ORDER BY created_at ASC, id ASC
          LIMIT ?
        `,
          )
          .all(identity.runId, identity.agentId, cursor.created_at, cursor.created_at, params.after, limit) as Row[]
      } else {
        rows = []
      }
    } else {
      rows = db
        .prepare(
          `
        SELECT * FROM protocol_messages
        WHERE run_id = ? AND to_agent_id = ? AND delivered_at IS NULL
        ORDER BY created_at ASC, id ASC
        LIMIT ?
      `,
        )
        .all(identity.runId, identity.agentId, limit) as Row[]
    }
    const reserved = db.prepare('SELECT message_ids FROM protocol_chat_delivery WHERE run_id = ? AND agent_id = ?').get(identity.runId, identity.agentId) as
      Row | undefined
    if (reserved) {
      const ids = new Set(parseJsonArray(reserved.message_ids))
      rows = rows.filter((row) => !ids.has(String(row.id)))
    }
    const readyStatusGroups = readyStatusMessageGroups(rows)
    rows = rows.filter((row) => !isBatchableStatusRow(row) || readyStatusGroups.has(statusMessageGroupKey(row)))
    const rawMessages = rows.map(rowToMessage)
    const acknowledged = params.acknowledge !== false ? rawMessages.map((message) => message.id) : []
    if (acknowledged.length > 0) {
      const acknowledgedAt = nowIso()
      const acknowledge = db.prepare('UPDATE protocol_messages SET delivered_at = COALESCE(delivered_at, ?) WHERE run_id = ? AND id = ? AND to_agent_id = ?')
      for (const message of rawMessages) {
        acknowledge.run(acknowledgedAt, identity.runId, message.id, identity.agentId)
      }
    }
    return {
      messages: batchStatusMessages(rawMessages),
      acknowledged,
      nextCursor: rawMessages.at(-1)?.id ?? params.after ?? null,
    }
  })
}

function batchStatusMessages(messages: ProtocolMessage[]): ProtocolMessage[] {
  const groups = new Map<string, ProtocolMessage[]>()
  for (const message of messages) {
    if (!isBatchableStatusMessage(message)) continue
    const key = `${message.fromAgentId}\0${message.correlationId ?? ''}`
    const group = groups.get(key) ?? []
    group.push(message)
    groups.set(key, group)
  }
  const emitted = new Set<string>()
  const result: ProtocolMessage[] = []
  for (const message of messages) {
    if (!isBatchableStatusMessage(message)) {
      result.push(message)
      continue
    }
    const key = `${message.fromAgentId}\0${message.correlationId ?? ''}`
    if (emitted.has(key)) continue
    emitted.add(key)
    const group = groups.get(key) ?? [message]
    const latest = group.at(-1)!
    result.push({
      ...message,
      id: `status-summary:${latest.id}`,
      kind: 'status_summary',
      priority: 'normal',
      body: group.length === 1 ? message.body : `[${group.length} status updates]\n${group.map((entry) => `- ${entry.body}`).join('\n')}`,
      createdAt: latest.createdAt,
      batchedMessageIds: group.map((entry) => entry.id),
    })
  }
  return result
}

export async function sendExternalProtocolMessage(
  identity: ExternalProtocolIdentity,
  params: {
    to: string
    body: string
    kind?: ProtocolMessageKind
    priority?: ProtocolMessagePriority
    replyRequired?: boolean
    correlationId?: string
    inReplyTo?: string
  },
): Promise<ExternalProtocolMessageResult> {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  const body = params.body.trim()
  if (!body) throw new Error('message body is required')
  const resolvedRecipients = resolveRecipientsSync(db, identity.runId, identity.agentId, params.to)
  if (resolvedRecipients.length === 0) {
    throw new Error(recipientNotFoundMessage(db, identity.runId, identity.agentId, params.to))
  }
  const recipients = resolvedRecipients.filter((recipientId) => respondToAllowsSync(db, identity.runId, recipientId, identity.agentId))
  if (recipients.length === 0) {
    throw new Error(`${params.to} is not accepting messages from you right now (respond-to gate)`)
  }
  if (params.inReplyTo && recipients.length !== 1) {
    throw new Error('A correlated reply must address exactly one participant')
  }
  // Computed before the send so a recipient's own delivered_at/last_seen
  // bump (if they happen to be polling this exact instant) can't flatter
  // its own liveness reading.
  const delivery = deliveryHintsSync(db, identity.runId, recipients)
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type: 'message',
    to: params.to,
    summary: body,
    payload: {
      kind: params.kind ?? 'request',
      priority: params.priority ?? (params.kind === 'status' ? 'status' : 'normal'),
      replyRequired: params.replyRequired === true,
      correlationId: params.correlationId,
      inReplyTo: params.inReplyTo,
    },
  })
  const result = await externalMutationResult(identity)
  return { ...result, delivery }
}

export async function requestExternalProtocolLocks(identity: ExternalProtocolIdentity, paths: string[]): Promise<ExternalProtocolLockResult> {
  const requested = paths.map((entry) => entry.trim()).filter(Boolean)
  if (requested.length === 0) throw new Error('at least one lock path is required')
  const result = await enqueueWrite((db) => {
    const agent = requireExternalParticipantSync(db, identity)
    db.exec('BEGIN IMMEDIATE')
    try {
      const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(identity.runId) as Row | undefined
      if (!runRow || ['completed', 'failed', 'stopped'].includes(String(runRow.status))) {
        throw new Error(`Cannot request locks: Coordinator run is ${runRow?.status ?? 'missing'}`)
      }
      if (!agent.taskId) throw new Error('Cannot request locks without owning a Coordinator task')
      const taskRow = db.prepare('SELECT status, owner_agent_id FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, agent.taskId) as
        Row | undefined
      if (!taskRow || taskRow.owner_agent_id !== agent.id || ['completed', 'failed', 'cancelled'].includes(String(taskRow.status))) {
        throw new Error(`Cannot request locks: ${agent.taskId} is not an active task owned by this participant`)
      }
      const requestedAt = Date.now()
      const activeLocks = (db.prepare("SELECT * FROM protocol_locks WHERE run_id = ? AND status = 'active'").all(identity.runId) as Row[]).map(rowToLock)
      const allRenewals = requested.every((entry) => {
        const requestedPath = normalizeLockPath(entry)
        return activeLocks.some(
          (lock) =>
            lock.agentId === identity.agentId &&
            lock.taskId === agent.taskId &&
            lock.path === requestedPath &&
            lock.mode === 'write' &&
            new Date(lock.leaseExpiresAt).getTime() > requestedAt,
        )
      })
      if (!allRenewals) {
        insertEventSync(db, {
          version: AGENT_PROTOCOL_VERSION,
          runId: identity.runId,
          agentId: identity.agentId,
          type: 'lock.requested',
          taskId: agent.taskId,
          paths: requested,
          summary: `Requested write access for ${requested.join(', ')}`,
        })
      }
      const locks = requested.map((entry) =>
        acquireLockSync(db, {
          runId: identity.runId,
          agentId: identity.agentId,
          taskId: agent.taskId,
          path: entry,
          mode: 'write',
        }),
      )
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(nowIso(), identity.runId)
      db.exec('COMMIT')
      return {
        ...externalMutationResultSync(db, identity.runId, identity.agentId),
        granted: locks.filter((lock) => lock.status === 'active').map((lock) => ({ lockId: lock.id, path: lock.path })),
        denied: locks
          .filter((lock) => lock.status === 'denied')
          .map((lock) => ({
            path: lock.path,
            reason: lock.conflict ? `conflicts with an active lock held by ${lock.conflict.agentId} on ${lock.conflict.path}` : 'conflicts with an active lock',
          })),
      }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(identity.runId)
  return result
}

export async function reportExternalProtocolProgress(
  identity: ExternalProtocolIdentity,
  params: {
    status: 'ready' | 'working' | 'idle' | 'blocked' | 'heartbeat'
    taskId?: string
    summary?: string
    detail?: string
  },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const taskId = params.taskId ?? agent.taskId
  if ((params.status === 'working' || params.status === 'blocked') && !taskId) {
    throw new Error(`Cannot report ${params.status} without owning a Coordinator task; claim the task first`)
  }
  const type: AgentProtocolEvent['type'] =
    params.status === 'working'
      ? 'agent.start_work'
      : params.status === 'idle'
        ? 'agent.stop_work'
        : params.status === 'blocked'
          ? 'agent.blocked'
          : params.status === 'heartbeat'
            ? 'agent.heartbeat'
            : 'agent.ready'
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type,
    taskId,
    summary: params.summary,
    detail: params.detail,
  })
  return externalMutationResult(identity)
}

export async function publishExternalProtocolFinding(
  identity: ExternalProtocolIdentity,
  params: { kind: 'finding' | 'learning' | 'handoff' | 'review.requested'; summary: string; detail?: string; taskId?: string },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const summary = params.summary.trim()
  if (!summary) throw new Error('finding summary is required')
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type: params.kind,
    taskId: params.taskId ?? agent.taskId,
    summary,
    detail: params.detail?.trim() || undefined,
  })
  return externalMutationResult(identity)
}

const CONTEXT_SEARCH_EVENT_TYPES = [
  'finding',
  'learning',
  'handoff',
  'review.requested',
  'task.completed',
  'task.failed',
  'plan.approved',
  'plan.rejected',
] as const
const CONTEXT_SEARCH_EVENTS = new Set<string>(CONTEXT_SEARCH_EVENT_TYPES)

function isContextSearchEventType(type: string): type is (typeof CONTEXT_SEARCH_EVENT_TYPES)[number] {
  return CONTEXT_SEARCH_EVENTS.has(type)
}

function contextEventMatch(row: Row, score: number): ProtocolContextMatch {
  return {
    eventId: String(row.id),
    kind: row.type as (typeof CONTEXT_SEARCH_EVENT_TYPES)[number],
    taskId: typeof row.task_id === 'string' ? row.task_id : undefined,
    agentId: String(row.agent_id),
    summary: typeof row.summary === 'string' ? row.summary : '',
    detail: typeof row.detail === 'string' ? row.detail : undefined,
    timestamp: String(row.timestamp),
    score,
  }
}

function boundContextMatch(match: ProtocolContextMatch, detailChars: number): ProtocolContextMatch {
  if (match.detail === undefined || match.detail.length <= detailChars) return match
  return { ...match, detail: detailChars ? match.detail.slice(0, detailChars) : undefined, detailTruncated: true }
}

/**
 * Lexical search over this run's findings/learnings/task outcomes plus task
 * title/prompt/result text — a lightweight substitute for a vector-search
 * knowledge base. No embedding model or external dependency: a growing
 * `coord_publish_finding` list is fine to skim at a dozen entries but not at
 * a hundred, so late-joining or reawoken agents can pull relevant context on
 * demand instead of scanning the full event log via coord_status.
 */
export async function queryExternalProtocolContext(
  identity: ExternalProtocolIdentity,
  params: { query?: string; eventId?: string; limit?: number; detailChars?: number },
): Promise<ExternalProtocolContextResult> {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  const query = params.query?.trim()
  const eventId = params.eventId?.trim()
  if (Boolean(query) === Boolean(eventId)) throw new Error('Provide exactly one of query or event_id')
  const { detailChars } = params
  if (detailChars !== undefined && (!Number.isInteger(detailChars) || detailChars < 0 || detailChars > 32_000)) {
    throw new Error('detail_chars must be an integer from 0 to 32000')
  }
  if (eventId) {
    const row = db.prepare('SELECT * FROM protocol_events WHERE run_id = ? AND id = ?').get(identity.runId, eventId) as Row | undefined
    if (!row || !isContextSearchEventType(String(row.type))) return { results: [] }
    const match = contextEventMatch(row, 1)
    return { results: [detailChars === undefined ? match : boundContextMatch(match, detailChars)] }
  }
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 20)
  const queryTokens = new Set(searchTokens(query ?? ''))
  if (!queryTokens.size) return { results: [] }

  const matches: ProtocolContextMatch[] = []

  const eventRows = db
    .prepare(
      `SELECT * FROM protocol_events WHERE run_id = ? AND type IN (${CONTEXT_SEARCH_EVENT_TYPES.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 500`,
    )
    .all(identity.runId, ...CONTEXT_SEARCH_EVENT_TYPES) as Row[]
  for (const row of eventRows) {
    const docText = [row.summary, row.detail].filter(Boolean).join('\n')
    const score = queryOverlapScore(queryTokens, new Set(searchTokens(docText)))
    if (score > 0) {
      matches.push(contextEventMatch(row, score))
    }
  }

  for (const task of listTasksSync(db, identity.runId)) {
    const docText = [task.title, task.prompt, task.resultSummary, task.resultDetail].filter(Boolean).join('\n')
    const score = queryOverlapScore(queryTokens, new Set(searchTokens(docText)))
    if (score > 0) {
      matches.push({
        kind: 'task',
        taskId: task.id,
        agentId: task.ownerAgentId,
        summary: task.title,
        detail: task.resultSummary ? `${task.prompt}\n\nResult: ${task.resultSummary}` : task.prompt,
        timestamp: task.updatedAt,
        score,
      })
    }
  }

  const runRow = db.prepare('SELECT base_cwd FROM protocol_runs WHERE id = ?').get(identity.runId) as Row | undefined
  if (runRow?.base_cwd) {
    const repoRoot = await projectRepoRoot(String(runRow.base_cwd))
    for (const section of await readProjectMemorySections(repoRoot)) {
      const score = queryOverlapScore(queryTokens, new Set(searchTokens(section.body)))
      if (score > 0) {
        matches.push({
          kind: 'project_memory',
          summary: section.heading,
          detail: section.body,
          timestamp: nowIso(),
          score,
        })
      }
    }
  }

  matches.sort((a, b) => b.score - a.score)
  // The best match is returned whole — this is where an excerpt in a status
  // sends its reader — and the rest in full while the budget lasts. Twenty
  // findings of full evidence would otherwise be 640,000 characters.
  let budget = CONTEXT_QUERY_DETAIL_BUDGET_CHARS
  return {
    results: matches.slice(0, limit).map((match, index) => {
      if (detailChars !== undefined) {
        const bounded = boundContextMatch(match, Math.min(budget, detailChars))
        budget -= bounded.detail?.length ?? 0
        return bounded
      }
      const length = match.detail?.length ?? 0
      if (index === 0 || length <= budget) {
        budget -= length
        return match
      }
      return boundContextMatch(match, EXTERNAL_STATUS_EVENT_DETAIL_CHARS)
    }),
  }
}

/**
 * Record a fact into this project's durable memory (.brumby/memory.md)
 * — unlike coord_publish_finding, this outlives the run: every future
 * coordinator run in this project starts with it in view. Use sparingly for
 * genuinely durable context (architecture decisions, gotchas, established
 * patterns), not routine progress — that belongs in coord_publish_finding.
 */
export async function rememberExternalProtocolMemory(
  identity: ExternalProtocolIdentity,
  params: { summary: string; detail?: string },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const summary = params.summary.trim()
  if (!summary) throw new Error('summary is required')
  const repoRoot = await projectRepoRoot(agent.worktreePath)
  await appendProjectMemory(repoRoot, agent.name, summary, params.detail?.trim() || undefined)
  return externalMutationResult(identity)
}

export async function saveExternalProtocolRole(
  identity: ExternalProtocolIdentity,
  params: { name: string; description: string; defaultProvider?: AgentProvider; defaultModel?: string },
): Promise<{ role: SavedRoleTemplate }> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const name = params.name.trim()
  const description = params.description.trim()
  if (!name || !description) throw new Error('role name and description are required')
  const repoRoot = await projectRepoRoot(agent.worktreePath)
  const role = await writeSavedRole(repoRoot, agent.name, name, description, {
    provider: params.defaultProvider,
    model: params.defaultModel?.trim() || undefined,
  })
  return { role }
}

export async function listExternalProtocolRoles(identity: ExternalProtocolIdentity): Promise<{ roles: SavedRoleTemplate[] }> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const repoRoot = await projectRepoRoot(agent.worktreePath)
  return { roles: await listSavedRoles(repoRoot) }
}

export async function submitExternalProtocolPlan(
  identity: ExternalProtocolIdentity,
  params: { taskId: string; summary: string; detail?: string },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const task = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, params.taskId) as Row | undefined
  if (!task || rowToTask(task).ownerAgentId !== agent.id) throw new Error('You do not own that task')
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type: 'task.planned',
    taskId: params.taskId,
    summary: params.summary.trim(),
    detail: params.detail?.trim() || undefined,
  })
  return externalMutationResult(identity)
}

export async function reviewExternalProtocolPlan(
  identity: ExternalProtocolIdentity,
  params: { taskId: string; approved: boolean; summary?: string; detail?: string },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can review plans')
  const task = db.prepare('SELECT 1 FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, params.taskId)
  if (!task) throw taskNotFoundError(params.taskId)
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type: params.approved ? 'plan.approved' : 'plan.rejected',
    taskId: params.taskId,
    summary: params.summary?.trim() || undefined,
    detail: params.detail?.trim() || undefined,
  })
  return externalMutationResult(identity)
}

/** Persist authoritative provider observations before a process can lose its registry. */
export async function recordCoordinatorBackgroundObservation(sessionId: string): Promise<void> {
  const observation = readWaitingSessionObservation(sessionId)
  if (!observation) return
  const work = coordinatorBackgroundWork(observation.backgroundTasks, observation.sessionCrons)
  await enqueueWrite((db) => {
    if (!db.prepare('SELECT 1 FROM protocol_agents WHERE session_id = ? LIMIT 1').get(sessionId)) return
    db.prepare(
      `UPDATE protocol_agents SET pending_background_json = ? WHERE session_id = ? AND provider = ?
      AND run_id IN (SELECT id FROM protocol_runs WHERE status IN ('planning', 'running', 'synthesizing', 'blocked'))`,
    ).run(work ? JSON.stringify({ sessionId, observedAt: observation.updatedAt, ...work }) : null, sessionId, observation.provider)
  })
}

function assertNoPendingBackgroundSync(db: SqliteDatabase, runId: string, agentId: string): void {
  const agent = db.prepare('SELECT session_id, provider, pending_background_json FROM protocol_agents WHERE run_id = ? AND id = ?').get(runId, agentId) as
    Row | undefined
  if (!agent) return
  const observation = readWaitingSessionObservation(String(agent.session_id), { provider: String(agent.provider) as AgentProvider })
  const persisted = parseJsonObject<{ sessionId: string; observedAt: number; tasks: number; wakeups: number }>(agent.pending_background_json)
  if (observation && (!persisted || observation.updatedAt >= persisted.observedAt)) {
    const work = coordinatorBackgroundWork(observation.backgroundTasks, observation.sessionCrons)
    db.prepare('UPDATE protocol_agents SET pending_background_json = ? WHERE run_id = ? AND id = ?').run(
      work ? JSON.stringify({ sessionId: observation.sessionId, observedAt: observation.updatedAt, ...work }) : null,
      runId,
      agentId,
    )
    if (!work) return
    throw new Error(
      `Completion waits for nested/background work: ${work.tasks} tasks and ${work.wakeups} scheduled wakeups. Await a fresh provider observation before completing.`,
    )
  }
  if (persisted?.sessionId === agent.session_id)
    throw new Error(
      'Completion waits for previously observed nested/background work. Reattach the provider and obtain a fresh settled observation; an empty registry after restart is not completion.',
    )
}

function assertTaskCompletionCurrentSync(db: SqliteDatabase, runId: string, agentId: string, taskId: string, generation?: number): void {
  const row = db.prepare('SELECT status, owner_agent_id, claim_generation FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, taskId) as
    Row | undefined
  if (
    !row ||
    row.owner_agent_id !== agentId ||
    !['claimed', 'planning', 'planned', 'in_progress', 'blocked'].includes(String(row.status)) ||
    (generation !== undefined && Number(row.claim_generation) !== generation)
  ) {
    throw new Error(`Stale completion rejected for ${taskId}: ownership, active state, or claim generation changed`)
  }
  assertNoPendingBackgroundSync(db, runId, agentId)
}

function assertNoReplyObligationsSync(db: SqliteDatabase, runId: string, agentId: string): void {
  const rows = db
    .prepare('SELECT id FROM protocol_messages WHERE run_id = ? AND to_agent_id = ? AND reply_required = 1 AND resolved_at IS NULL ORDER BY created_at, id')
    .all(runId, agentId) as Row[]
  if (rows.length)
    throw new Error(
      `Unanswered reply-required messages: ${rows.map((row) => row.id).join(', ')}. Read coord_read_inbox with unresolved=true and answer using in_reply_to before completing or leaving.`,
    )
}

async function rejectExternalCompletion(identity: ExternalProtocolIdentity, taskId: string, reason: string): Promise<ExternalProtocolCompletionResult> {
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type: 'agent.blocked',
    taskId,
    summary: 'task.completed rejected',
    detail: reason,
  })
  return { accepted: false, reason, ...(await externalMutationResult(identity)) }
}

async function maybePauseAtPhaseGate(runId: string): Promise<boolean> {
  const paused = await enqueueWrite((db) => {
    const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
    if (!runRow) return false
    const run = rowToRun(runRow)
    if (run.autonomy === 'high' || run.status !== 'running') return false
    refreshRunArtifactsSync(db, runId)
    const freshRun = rowToRun(db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row)
    const reports = freshRun.phaseReports
    if (reports.length < 2) return false
    const gateIndex = reports.findIndex((report, index) => {
      if (index >= reports.length - 1 || report.status !== 'passed') return false
      if ((reports[index + 1]?.completedTaskIds.length ?? 0) > 0 || (reports[index + 1]?.failedTaskIds.length ?? 0) > 0) return false
      return !db
        .prepare(
          `
        SELECT 1 FROM protocol_events
        WHERE run_id = ? AND type = 'phase.approved' AND summary = ?
        ORDER BY created_at DESC LIMIT 1
      `,
        )
        .get(runId, report.phase)
    })
    if (gateIndex < 0) return false
    const gate = reports[gateIndex]!
    const nextReports = reports.map((report, index) =>
      index === gateIndex ? { ...report, status: 'awaiting_approval' as const, updatedAt: nowIso() } : report,
    )
    const ts = nowIso()
    db.prepare("UPDATE protocol_runs SET status = 'blocked', phase_reports_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(nextReports), ts, runId)
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: run.leadAgentId ?? 'coordinator',
      type: 'phase.reported',
      summary: gate.phase,
      detail: `Phase ${gate.phase} completed and is awaiting operator approval before ${reports[gateIndex + 1]?.phase}.`,
      payload: { report: nextReports[gateIndex], autonomy: run.autonomy },
      timestamp: ts,
    })
    if (run.leadAgentId) {
      insertMessageSync(db, {
        runId,
        fromAgentId: 'coordinator',
        toAgentId: run.leadAgentId,
        body: `Phase gate: ${gate.phase} is complete. Review its receipts and approve or reject the phase before the next phase starts.`,
        ts,
        kind: 'review_request',
        priority: 'urgent',
      })
    }
    return true
  })
  if (paused) notifyRunChanged(runId)
  return paused
}

async function maybeStartExternalSynthesis(runId: string): Promise<void> {
  if (controllers.has(runId)) return
  if (await maybePauseAtPhaseGate(runId)) return
  await enqueueWrite((db) => {
    const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
    if (!runRow) return
    const run = rowToRun(runRow)
    if (run.status !== 'running') return
    const tasks = listTasksSync(db, runId)
    if (tasks.length === 0 || tasks.some((task) => !['completed', 'failed', 'cancelled'].includes(task.status))) return
    const ts = nowIso()
    if (run.requireReview && run.review.status !== 'approved') {
      const review: ProtocolReviewReport = { status: 'pending' }
      db.prepare("UPDATE protocol_runs SET status = 'blocked', review_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(review), ts, runId)
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId,
        agentId: run.leadAgentId ?? 'coordinator',
        type: 'review.requested',
        summary: 'Mechanical validation is complete; judgment review is required',
        payload: { review },
        timestamp: ts,
      })
      return
    }
    db.prepare("UPDATE protocol_runs SET status = 'synthesizing', updated_at = ? WHERE id = ?").run(ts, runId)
    // Status transitions must land in the event log — waiters wake on events,
    // and a run that goes synthesizing silently strands every long-poll until
    // its timeout.
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: run.leadAgentId ?? 'coordinator',
      type: 'run.status',
      summary: 'All tasks are terminal; the run is synthesizing',
      payload: { status: 'synthesizing' },
      timestamp: ts,
    })
    if (run.leadAgentId) {
      insertMessageSync(db, {
        runId,
        fromAgentId: 'coordinator',
        toAgentId: run.leadAgentId,
        body: 'All tasks are terminal. Review the board and call coord_finalize_run with the final synthesis.',
        ts,
      })
    }
  })
  notifyRunChanged(runId)
}

export async function completeExternalProtocolTask(
  identity: ExternalProtocolIdentity,
  params: {
    taskId: string
    summary?: string
    detail?: string
    actualModel?: string
    usage?: ProtocolUsageReceipt
    filesChanged?: string[]
    commandsRun?: string[]
    needsDecision?: ProtocolNeedsDecision[]
  },
): Promise<ExternalProtocolCompletionResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, params.taskId) as Row | undefined
  if (!taskRow) throw taskNotFoundError(params.taskId)
  const task = rowToTask(taskRow)
  if (task.ownerAgentId !== agent.id) throw new Error('You do not own that task')
  const claimGeneration = Number(taskRow.claim_generation)
  assertTaskCompletionCurrentSync(db, identity.runId, agent.id, task.id, claimGeneration)
  assertNoReplyObligationsSync(db, identity.runId, agent.id)
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(identity.runId) as Row | undefined
  if (!runRow) throw new Error('Coordinator run not found')
  const run = rowToRun(runRow)
  if (run.requirePlanApproval && !taskPlanApprovedSync(db, identity.runId, task.id)) {
    return rejectExternalCompletion(identity, task.id, 'This run requires lead plan approval before completion.')
  }
  const uncovered = await completionGateFailure(identity.runId, identity.agentId, agent.worktreePath, task.id)
  if (uncovered) {
    return rejectExternalCompletion(identity, task.id, `Changes outside granted paths: ${uncovered.slice(0, 12).join(', ')}`)
  }
  const commands = [...new Set([...task.verifyCommands, ...run.acceptanceContract.verificationCommands, ...(run.gateCommand ? [run.gateCommand] : [])])]
  const verificationStart = commands.length ? await coordinatorCheckoutRevision(agent.worktreePath).catch(() => undefined) : undefined
  const verification: ProtocolVerificationReceipt[] = []
  for (const command of commands) verification.push(await runVerificationCommand(command, agent.worktreePath))
  const verificationEnd = verificationStart ? await coordinatorCheckoutRevision(agent.worktreePath).catch(() => undefined) : undefined
  const needsDecision = normalizeNeedsDecisions(params.needsDecision)
  const receipt: ProtocolTaskReceipt = {
    requiresIntegration: await isolatedResultRequiresIntegration(agent),
    requestedProvider: task.requestedProvider,
    requestedProviderInstanceId: task.requestedProviderInstanceId,
    requestedModel: task.requestedModel,
    actualProvider: agent.provider,
    actualProviderInstanceId: agent.providerInstanceId,
    actualModel: params.actualModel?.trim() || undefined,
    provenance: receiptProvenance(task, agent, params.actualModel?.trim() || undefined),
    stopReason: needsDecision.some((decision) => decision.status === 'open') ? 'needs_decision' : 'completed',
    usage: params.usage,
    filesChanged: [...new Set((params.filesChanged ?? []).map((file) => file.trim()).filter(Boolean))],
    commandsRun: [...new Set([...(params.commandsRun ?? []), ...commands].map((command) => command.trim()).filter(Boolean))],
    verification,
    verificationRevision: verificationStart && verificationStart === verificationEnd ? verificationEnd : undefined,
    needsDecision,
    recordedAt: nowIso(),
  }
  // Rejected receipts remain inspectable, but only on the exact claim verified.
  const persistRejectedReceipt = () =>
    enqueueWrite((tx) => {
      tx.exec('BEGIN IMMEDIATE')
      try {
        assertTaskCompletionCurrentSync(tx, identity.runId, agent.id, task.id, claimGeneration)
        tx.prepare('UPDATE protocol_tasks SET receipt_json = ?, updated_at = ? WHERE run_id = ? AND id = ?').run(
          JSON.stringify(receipt),
          nowIso(),
          identity.runId,
          task.id,
        )
        refreshRunArtifactsSync(tx, identity.runId)
        tx.exec('COMMIT')
      } catch (error) {
        tx.exec('ROLLBACK')
        throw error
      }
    })
  if (receipt.provenance !== 'ok') {
    await persistRejectedReceipt()
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId: identity.runId,
      agentId: identity.agentId,
      type: 'model.drift',
      taskId: task.id,
      summary:
        receipt.provenance === 'drift'
          ? `${task.id} model drift: requested ${task.requestedProvider ?? agent.provider}/${task.requestedModel ?? 'default'}, actual ${agent.provider}/${receipt.actualModel ?? 'unknown'}`
          : `${task.id} model provenance is unverifiable`,
      payload: { receipt },
    })
    return rejectExternalCompletion(identity, task.id, 'Model provenance must be verified before this task can complete.')
  }
  const openDecisions = needsDecision.filter((decision) => decision.status === 'open')
  if (openDecisions.length > 0) {
    await persistRejectedReceipt()
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId: identity.runId,
      agentId: identity.agentId,
      type: 'decision.raised',
      taskId: task.id,
      summary: `${task.id} raised ${openDecisions.length} open decision${openDecisions.length === 1 ? '' : 's'}`,
      payload: { decisions: openDecisions },
    })
    if (run.autonomy !== 'high') {
      return rejectExternalCompletion(identity, task.id, 'Open decisions must be answered or explicitly deferred before completion at this autonomy level.')
    }
  }
  const failedVerification = verification.find((entry) => !entry.passed)
  if (failedVerification) {
    await persistRejectedReceipt()
    return rejectExternalCompletion(
      identity,
      task.id,
      `Quality gate failed (${failedVerification.command}):\n${failedVerification.summary ?? 'command failed'}`,
    )
  }
  const budgetReason = budgetExceededReasonSync(db, run)
  if (budgetReason) return rejectExternalCompletion(identity, task.id, budgetReason)
  await recordProtocolEvent(
    {
      version: AGENT_PROTOCOL_VERSION,
      runId: identity.runId,
      agentId: identity.agentId,
      type: 'task.completed',
      taskId: task.id,
      // Optional on purpose: a model that forgot it (OpenCode's, measured twice in
      // four live runs) was otherwise left holding a task it could not finish.
      summary: params.summary?.trim() || `${task.id} completed (no summary given)`,
      detail: params.detail?.trim() || undefined,
      payload: { receipt },
    },
    claimGeneration,
  )
  const leadSession = (db.prepare("SELECT session_id FROM protocol_agents WHERE run_id = ? AND role = 'lead' LIMIT 1").get(identity.runId) as Row | undefined)
    ?.session_id
  if (agent.sessionId && typeof leadSession === 'string') {
    recordContextTransfer({
      type: 'delegation_result',
      source: { provider: agent.provider, sessionId: agent.sessionId },
      target: { sessionId: leadSession },
      strategy: 'task_result',
      runId: identity.runId,
      taskId: task.id,
    })
  }
  await maybeStartExternalSynthesis(identity.runId)
  return { accepted: true, ...(await externalMutationResult(identity)) }
}

/**
 * Return a task to the board without failing it: the owner hands back work it
 * cannot finish, or the lead repairs a wedged/failed task so another
 * participant can claim it. Claim is otherwise a one-way door.
 */
export async function releaseExternalProtocolTask(
  identity: ExternalProtocolIdentity,
  params: { taskId: string; reason?: string },
): Promise<ExternalProtocolReleaseResult> {
  const result = await enqueueWrite((db) => {
    const agent = requireExternalParticipantSync(db, identity)
    const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, params.taskId) as Row | undefined
    if (!taskRow) throw taskNotFoundError(params.taskId)
    const task = rowToTask(taskRow)
    if (task.ownerAgentId !== agent.id && agent.role !== 'lead') {
      throw new Error('Only the task owner or the Coordinator lead can release a task')
    }
    if (['completed', 'cancelled'].includes(task.status)) {
      throw new Error(`Coordinator task is already ${task.status}`)
    }
    const ts = nowIso()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        "UPDATE protocol_tasks SET status = 'pending', owner_agent_id = NULL, result_summary = NULL, result_detail = NULL, updated_at = ? WHERE run_id = ? AND id = ?",
      ).run(ts, identity.runId, task.id)
      if (task.ownerAgentId) {
        db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'").run(
          ts,
          identity.runId,
          task.ownerAgentId,
          task.id,
        )
        db.prepare(
          "UPDATE protocol_agents SET task_id = NULL, status = CASE WHEN status IN ('working', 'blocked') THEN 'idle' ELSE status END, updated_at = ? WHERE run_id = ? AND id = ? AND task_id = ?",
        ).run(ts, identity.runId, task.ownerAgentId, task.id)
      }
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId: identity.runId,
        agentId: identity.agentId,
        type: 'task.released',
        taskId: task.id,
        summary: params.reason?.trim() || `${task.id} returned to the board`,
        timestamp: ts,
      })
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(ts, identity.runId)
      db.exec('COMMIT')
      const updated = rowToTask(db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, task.id) as Row)
      return {
        ...externalMutationResultSync(db, identity.runId, identity.agentId, updated),
        task: updated,
      }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(identity.runId)
  return result
}

/**
 * Lead-only: interrupt a teammate's in-flight turn without releasing its
 * owned task — mirrors buzz-acp's owner `!cancel` (cancel only the current
 * turn, task/ownership untouched) rather than `!shutdown`/release, which
 * always relinquish work. Sets `cancel_requested_at`; the target's own
 * worker supervisor (bin/brumby-coord-worker.mjs's runCheckTimer,
 * which already polls `wait` during a tick to detect a terminal run) picks
 * this up, kills the current provider turn, and starts a fresh one — task
 * ownership and status are untouched throughout. The flag is cleared as a
 * side effect of the target's next progress report (see
 * reportExternalProtocolProgress), not here, since only the target — having
 * actually observed and acted on it — can say it was handled.
 */
export async function cancelExternalProtocolTurn(identity: ExternalProtocolIdentity, params: { agentId: string }): Promise<ExternalProtocolMutationResult> {
  const readDb = await getDatabase()
  const agent = requireExternalParticipantSync(readDb, identity)
  if (agent.role !== 'lead') throw new Error("Only the Coordinator lead can cancel another participant's turn")
  const targetId =
    resolveRecipientsSync(readDb, identity.runId, identity.agentId, params.agentId)[0] ??
    listAgentsSync(readDb, identity.runId).find((entry) => entry.id === params.agentId)?.id
  if (!targetId) throw new Error(`Coordinator participant not found: ${params.agentId}`)
  if (targetId === identity.agentId) throw new Error('Cannot cancel your own turn — just stop and report')
  await enqueueWrite((db) => {
    const targetRow = db.prepare('SELECT status FROM protocol_agents WHERE run_id = ? AND id = ?').get(identity.runId, targetId) as Row | undefined
    if (!targetRow || targetRow.status !== 'working') {
      throw new Error(`${params.agentId} has no in-flight turn to cancel (status: ${targetRow?.status ?? 'unknown'})`)
    }
    const ts = nowIso()
    db.prepare('UPDATE protocol_agents SET cancel_requested_at = ?, updated_at = ? WHERE run_id = ? AND id = ?').run(ts, ts, identity.runId, targetId)
  })
  // Delivered through the standard message pipeline (appendProtocolEvent),
  // not a bare event row, so it actually lands in the target's inbox and can
  // steer a live session the same as any other urgent status message.
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type: 'message',
    to: targetId,
    summary: 'Lead cancelled your in-flight turn — you still own your task; start a fresh turn.',
    payload: { kind: 'status', priority: 'urgent' },
  })
  const result = await externalMutationResult(identity)
  notifyRunChanged(identity.runId)
  return result
}

/**
 * Administrative cancellation for the A2A `tasks/cancel` operation. Not
 * scoped to a registered participant for the same reason as
 * createProtocolTaskAdmin — an A2A client addresses the board, not a task
 * it owns as a named teammate.
 */
export async function cancelProtocolTask(
  runId: string,
  taskId: string,
  reason?: string,
  expectedRevision?: string,
  actorId = A2A_CLIENT_AGENT_ID,
): Promise<ProtocolTask> {
  const result = await enqueueWrite((db) => {
    const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, taskId) as Row | undefined
    if (!taskRow) throw taskNotFoundError(taskId)
    const task = rowToTask(taskRow)
    if (['completed', 'failed', 'cancelled'].includes(task.status)) {
      throw new Error(`Coordinator task is already ${task.status}`)
    }
    const ts = nowIso()
    db.exec('BEGIN IMMEDIATE')
    try {
      if (expectedRevision && externalTaskInspectionSync(db, runId, taskId).revision !== expectedRevision)
        throw new Error('Task or dependent work changed since inspection; call coord_read_task before cancelling')
      db.prepare("UPDATE protocol_tasks SET status = 'cancelled', updated_at = ? WHERE run_id = ? AND id = ?").run(ts, runId, task.id)
      if (task.ownerAgentId) {
        db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'").run(
          ts,
          runId,
          task.ownerAgentId,
          task.id,
        )
        db.prepare(
          "UPDATE protocol_agents SET task_id = NULL, status = CASE WHEN status IN ('working', 'blocked') THEN 'idle' ELSE status END, updated_at = ? WHERE run_id = ? AND id = ? AND task_id = ?",
        ).run(ts, runId, task.ownerAgentId, task.id)
      }
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId,
        agentId: actorId,
        type: 'task.cancelled',
        taskId: task.id,
        summary: reason?.trim() || `${task.id} cancelled via A2A tasks/cancel`,
        timestamp: ts,
      })
      failUnfulfillableDependentsSync(db, runId, actorId, ts)
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(ts, runId)
      db.exec('COMMIT')
      return rowToTask(db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, task.id) as Row)
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(runId)
  return result
}

export type ProtocolPushConfig = {
  id: string
  runId: string
  taskId: string
  url: string
  token?: string
  authentication?: { scheme: string; credentials?: string }
  createdAt: string
}

function rowToPushConfig(row: Row): ProtocolPushConfig {
  return {
    id: String(row.id),
    runId: String(row.run_id),
    taskId: String(row.task_id),
    url: String(row.url),
    token: typeof row.token === 'string' && row.token ? row.token : undefined,
    authentication:
      typeof row.auth_scheme === 'string' && row.auth_scheme
        ? {
            scheme: String(row.auth_scheme),
            credentials: typeof row.auth_credentials === 'string' && row.auth_credentials ? row.auth_credentials : undefined,
          }
        : undefined,
    createdAt: String(row.created_at),
  }
}

/** A2A `tasks/pushNotificationConfig/set`. */
export async function setProtocolPushConfig(
  runId: string,
  taskId: string,
  params: {
    url: string
    token?: string
    id?: string
    authentication?: { scheme: string; credentials?: string }
  },
): Promise<ProtocolPushConfig> {
  const db = await getDatabase()
  const taskRow = db.prepare('SELECT id FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, taskId) as Row | undefined
  if (!taskRow) throw taskNotFoundError(taskId)
  const url = params.url.trim()
  if (!url) throw new Error('Push notification url is required')
  const id = params.id?.trim() || randomUUID()
  const ts = nowIso()
  db.prepare(
    `
    INSERT INTO protocol_push_configs (
      id, run_id, task_id, url, token, auth_scheme, auth_credentials, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      url = excluded.url,
      token = excluded.token,
      auth_scheme = excluded.auth_scheme,
      auth_credentials = excluded.auth_credentials,
      last_task_updated_at = NULL,
      fired_at = NULL
  `,
  ).run(
    id,
    runId,
    taskId,
    url,
    params.token?.trim() || null,
    params.authentication?.scheme.trim() || null,
    params.authentication?.credentials?.trim() || null,
    ts,
  )
  return rowToPushConfig(db.prepare('SELECT * FROM protocol_push_configs WHERE id = ?').get(id) as Row)
}

/** A2A `tasks/pushNotificationConfig/get`. */
export async function getProtocolPushConfig(runId: string, taskId: string, configId: string): Promise<ProtocolPushConfig | null> {
  const db = await getDatabase()
  const row = db.prepare('SELECT * FROM protocol_push_configs WHERE id = ? AND run_id = ? AND task_id = ?').get(configId, runId, taskId) as Row | undefined
  return row ? rowToPushConfig(row) : null
}

/** A2A `tasks/pushNotificationConfig/list`. */
export async function listProtocolPushConfigs(runId: string, taskId: string): Promise<ProtocolPushConfig[]> {
  const db = await getDatabase()
  return (db.prepare('SELECT * FROM protocol_push_configs WHERE run_id = ? AND task_id = ? ORDER BY created_at ASC').all(runId, taskId) as Row[]).map(
    rowToPushConfig,
  )
}

/** A2A `tasks/pushNotificationConfig/delete`. */
export async function deleteProtocolPushConfig(runId: string, taskId: string, configId: string): Promise<boolean> {
  const db = await getDatabase()
  const result = db.prepare('DELETE FROM protocol_push_configs WHERE id = ? AND run_id = ? AND task_id = ?').run(configId, runId, taskId) as {
    changes?: number
  }
  return (result?.changes ?? 0) > 0
}

/**
 * Fires each push config whenever its task's durable updated_at revision
 * changes. Piggybacks on the mailbox sweep
 * timer (see ensureMailSweep below) rather than adding a second process-wide
 * interval, and polls like the A2A SSE streams do rather than hooking every
 * task-status call site — task status changes happen across ~8 functions
 * (claim/complete/fail/release/handoff/cancel/…) with no single reducer
 * chokepoint in this schema.
 */
async function sweepPushNotifications(): Promise<void> {
  const db = await getDatabase()
  const pending = db.prepare('SELECT * FROM protocol_push_configs').all() as Row[]
  if (pending.length === 0) return
  const deliveries: Promise<void>[] = []
  for (const row of pending) {
    const config = rowToPushConfig(row)
    const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(config.runId, config.taskId) as Row | undefined
    if (!taskRow) continue
    const task = rowToTask(taskRow)
    if (row.last_task_updated_at === task.updatedAt) continue
    const payload = {
      statusUpdate: {
        taskId: `${task.runId}:${task.id}`,
        contextId: task.runId,
        status: { state: taskStateFromStatus(task.status), timestamp: task.updatedAt },
      },
    }
    deliveries.push(
      (async () => {
        const response = await fetch(config.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/a2a+json',
            ...(config.authentication
              ? { Authorization: `${config.authentication.scheme}${config.authentication.credentials ? ` ${config.authentication.credentials}` : ''}` }
              : {}),
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(PUSH_NOTIFICATION_TIMEOUT_MS),
        })
        if (!response.ok) throw new Error(`Push target returned HTTP ${response.status}`)
        db.prepare('UPDATE protocol_push_configs SET fired_at = ?, last_task_updated_at = ? WHERE id = ?').run(nowIso(), task.updatedAt, config.id)
      })(),
    )
  }
  await Promise.allSettled(deliveries)
}

/**
 * Persist a clean checkpoint and atomically return work to the board after a
 * provider-level failure. Unlike task failure, handoff preserves the task as
 * pending so a different CLI can resume it from the durable event/mailbox note.
 */
export async function handoffExternalProtocolTask(
  identity: ExternalProtocolIdentity,
  params: {
    taskId: string
    summary: string
    detail?: string
    failureClass: ProtocolFailureClass
  },
): Promise<ExternalProtocolReleaseResult> {
  const sourceDb = await getDatabase()
  const sourceAgent = requireExternalParticipantSync(sourceDb, identity)
  const sourceTask = sourceDb
    .prepare('SELECT owner_agent_id, claim_generation FROM protocol_tasks WHERE run_id = ? AND id = ?')
    .get(identity.runId, params.taskId) as Row | undefined
  if (!sourceTask || sourceTask.owner_agent_id !== sourceAgent.id) throw new Error('You do not own that task')
  const checkoutRevision = await coordinatorCheckoutRevision(sourceAgent.worktreePath).catch(() => undefined)
  const delivery: { ids: string[] } = { ids: [] }
  const result = await enqueueWrite((db) => {
    const agent = requireExternalParticipantSync(db, identity)
    const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, params.taskId) as Row | undefined
    if (!taskRow) throw taskNotFoundError(params.taskId)
    const task = rowToTask(taskRow)
    if (task.ownerAgentId !== agent.id) throw new Error('You do not own that task')
    if (Number(taskRow.claim_generation) !== Number(sourceTask.claim_generation)) throw new Error('Task claim changed while preparing the handoff')
    const summary = params.summary.trim() || `${task.id} checkpointed for handoff`
    const detail = params.detail?.trim() || undefined
    const ts = nowIso()
    const content = {
      runId: identity.runId,
      taskId: task.id,
      createdAt: ts,
      source: {
        agentId: agent.id,
        sessionId: agent.sessionId,
        provider: agent.provider,
        providerInstanceId: agent.providerInstanceId,
        claimGeneration: Number(taskRow.claim_generation),
        taskUpdatedAt: task.updatedAt,
        checkoutRevision,
      },
      summary,
      detail,
      taskPrompt: task.prompt,
      paths: task.paths,
    }
    const handoff: ProtocolContextHandoff = { id: randomUUID(), ...content, digest: createHash('sha256').update(JSON.stringify(content)).digest('hex') }
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO protocol_context_handoffs (id, run_id, task_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
        handoff.id,
        identity.runId,
        task.id,
        JSON.stringify(handoff),
        ts,
      )
      db.prepare('UPDATE protocol_tasks SET context_handoff_json = ? WHERE run_id = ? AND id = ?').run(JSON.stringify(handoff), identity.runId, task.id)
      db.prepare(
        "UPDATE protocol_tasks SET status = 'pending', owner_agent_id = NULL, result_summary = NULL, result_detail = NULL, updated_at = ? WHERE run_id = ? AND id = ?",
      ).run(ts, identity.runId, task.id)
      db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'").run(
        ts,
        identity.runId,
        agent.id,
        task.id,
      )
      const nextAgentStatus = params.failureClass === 'supervisor_stopped' ? 'stopped' : 'blocked'
      db.prepare('UPDATE protocol_agents SET task_id = NULL, status = ?, last_seen_at = ?, updated_at = ? WHERE run_id = ? AND id = ?').run(
        nextAgentStatus,
        ts,
        ts,
        identity.runId,
        agent.id,
      )
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId: identity.runId,
        agentId: agent.id,
        type: 'handoff',
        taskId: task.id,
        summary,
        detail,
        payload: { failureClass: params.failureClass, provider: agent.provider, checkpoint: true, contextHandoffId: handoff.id, contextDigest: handoff.digest },
        timestamp: ts,
      })
      for (const leadId of resolveRecipientsSync(db, identity.runId, agent.id, 'lead')) {
        delivery.ids.push(
          insertMessageSync(db, {
            runId: identity.runId,
            fromAgentId: agent.id,
            toAgentId: leadId,
            body: [summary, detail, `Failure class: ${params.failureClass}`, `${task.id} is available for reassignment.`].filter(Boolean).join('\n\n'),
            kind: 'handoff',
            priority: 'urgent',
            ts,
          }),
        )
      }
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(ts, identity.runId)
      db.exec('COMMIT')
      const updated = rowToTask(db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, task.id) as Row)
      return { ...externalMutationResultSync(db, identity.runId, identity.agentId, updated), task: updated }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(identity.runId)
  if (delivery.ids.length > 0) void deliverMessagesLive(identity.runId, delivery.ids).catch(() => {})
  return result
}

/** Immutable history is accessible independently of bounded event/snapshot windows. */
export async function readExternalContextHandoff(identity: ExternalProtocolIdentity, id: string): Promise<ProtocolContextHandoff> {
  const db = await getDatabase()
  requireExternalParticipantSync(db, identity)
  const row = db.prepare('SELECT payload_json FROM protocol_context_handoffs WHERE id = ? AND run_id = ?').get(id, identity.runId) as Row | undefined
  const handoff = parseJsonObject<ProtocolContextHandoff>(row?.payload_json)
  if (!handoff) throw new Error('Context handoff not found in this run')
  return handoff
}

export async function failExternalProtocolTask(
  identity: ExternalProtocolIdentity,
  params: { taskId: string; summary: string; detail?: string },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, params.taskId) as Row | undefined
  if (!taskRow || rowToTask(taskRow).ownerAgentId !== agent.id) throw new Error('You do not own that task')
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: identity.runId,
    agentId: identity.agentId,
    type: 'task.failed',
    taskId: params.taskId,
    summary: params.summary.trim() || `${params.taskId} failed`,
    detail: params.detail?.trim() || undefined,
  })
  await maybeStartExternalSynthesis(identity.runId)
  return externalMutationResult(identity)
}

async function setProtocolPhaseDecision(
  runId: string,
  actorId: string,
  params: { phase: string; approved: boolean; summary?: string; detail?: string },
): Promise<ProtocolRunSnapshot> {
  const result = await enqueueWrite((db) => {
    const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
    if (!runRow) throw new Error('Coordinator run not found')
    const run = rowToRun(runRow)
    const index = run.phaseReports.findIndex((report) => report.phase === params.phase && report.status === 'awaiting_approval')
    if (index < 0) throw new Error(`Phase is not awaiting approval: ${params.phase}`)
    const ts = nowIso()
    const phaseReports = run.phaseReports.map((report, reportIndex) =>
      reportIndex === index ? { ...report, status: params.approved ? ('passed' as const) : ('blocked' as const), updatedAt: ts } : report,
    )
    db.prepare('UPDATE protocol_runs SET status = ?, phase_reports_json = ?, updated_at = ? WHERE id = ?').run(
      params.approved ? 'running' : 'blocked',
      JSON.stringify(phaseReports),
      ts,
      runId,
    )
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: actorId,
      type: params.approved ? 'phase.approved' : 'phase.rejected',
      summary: params.phase,
      detail: [params.summary, params.detail].filter(Boolean).join('\n\n') || undefined,
      payload: { approved: params.approved },
      timestamp: ts,
    })
    refreshRunArtifactsSync(db, runId)
    const snapshot = readSnapshotSync(db, runId)
    if (!snapshot) throw new Error('Coordinator run not found')
    return snapshot
  })
  notifyRunChanged(runId)
  if (params.approved) void sweepIdleTeammates(runId).catch(() => {})
  return result
}

export async function reviewExternalProtocolPhase(
  identity: ExternalProtocolIdentity,
  params: { phase: string; approved: boolean; summary?: string; detail?: string },
): Promise<ProtocolRunSnapshot> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can review a phase gate')
  return setProtocolPhaseDecision(identity.runId, identity.agentId, params)
}

export async function reviewProtocolPhaseAdmin(
  runId: string,
  params: { phase: string; approved: boolean; summary?: string; detail?: string },
): Promise<ProtocolRunSnapshot> {
  return setProtocolPhaseDecision(runId, 'operator', params)
}

async function setProtocolRunReview(
  runId: string,
  actorId: string,
  params: { approved: boolean; summary: string; detail?: string },
): Promise<ProtocolRunSnapshot> {
  const result = await enqueueWrite((db) => {
    const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
    if (!runRow) throw new Error('Coordinator run not found')
    const run = rowToRun(runRow)
    if (!run.requireReview) throw new Error('This run does not require judgment review')
    const tasks = listTasksSync(db, runId)
    if (tasks.some((task) => !['completed', 'failed', 'cancelled'].includes(task.status))) {
      throw new Error('Judgment review requires every task to be terminal')
    }
    const invalid = run.requireReceipts
      ? tasks.filter(
          (task) =>
            task.status === 'completed' && (!task.receipt || task.receipt.provenance !== 'ok' || task.receipt.verification.some((entry) => !entry.passed)),
        )
      : []
    if (params.approved && invalid.length > 0) {
      throw new Error(`Cannot approve review: ${invalid.map((task) => task.id).join(', ')} lack valid receipts`)
    }
    const ts = nowIso()
    const review: ProtocolReviewReport = {
      status: params.approved ? 'approved' : 'rejected',
      reviewerAgentId: actorId,
      summary: params.summary.trim(),
      detail: params.detail?.trim() || undefined,
      reviewedAt: ts,
    }
    db.prepare('UPDATE protocol_runs SET status = ?, review_json = ?, updated_at = ? WHERE id = ?').run(
      params.approved ? 'synthesizing' : 'blocked',
      JSON.stringify(review),
      ts,
      runId,
    )
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: actorId,
      type: 'review.completed',
      summary: params.summary.trim() || (params.approved ? 'Judgment review approved' : 'Judgment review rejected'),
      detail: params.detail?.trim() || undefined,
      payload: { review },
      timestamp: ts,
    })
    refreshRunArtifactsSync(db, runId)
    const snapshot = readSnapshotSync(db, runId)
    if (!snapshot) throw new Error('Coordinator run not found')
    return snapshot
  })
  notifyRunChanged(runId)
  if (params.approved) {
    const controller = controllers.get(runId)
    if (controller) void maybeStartSynthesis(controller).catch(() => {})
  }
  return result
}

export async function reviewExternalProtocolRun(
  identity: ExternalProtocolIdentity,
  params: { approved: boolean; summary: string; detail?: string },
): Promise<ProtocolRunSnapshot> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can submit judgment review')
  return setProtocolRunReview(identity.runId, identity.agentId, params)
}

export async function reviewProtocolRunAdmin(runId: string, params: { approved: boolean; summary: string; detail?: string }): Promise<ProtocolRunSnapshot> {
  return setProtocolRunReview(runId, 'operator', params)
}

async function setProtocolDecision(
  runId: string,
  actorId: string,
  params: { taskId: string; decisionId: string; answer: string; deferred?: boolean },
): Promise<ExternalProtocolMutationResult> {
  const result = await enqueueWrite((db) => {
    const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, params.taskId) as Row | undefined
    if (!taskRow) throw taskNotFoundError(params.taskId)
    const task = rowToTask(taskRow)
    if (!task.receipt) throw new Error('Task has no receipt decisions')
    let found = false
    const decisions = task.receipt.needsDecision.map((decision) => {
      if (decision.id !== params.decisionId) return decision
      found = true
      return { ...decision, status: params.deferred ? ('deferred' as const) : ('answered' as const), answer: params.answer.trim() }
    })
    if (!found) throw new Error(`Decision not found: ${params.decisionId}`)
    const receipt = { ...task.receipt, needsDecision: decisions }
    const ts = nowIso()
    db.prepare('UPDATE protocol_tasks SET receipt_json = ?, updated_at = ? WHERE run_id = ? AND id = ?').run(JSON.stringify(receipt), ts, runId, task.id)
    if (params.deferred) {
      const run = rowToRun(db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row)
      const decision = decisions.find((entry) => entry.id === params.decisionId)!
      const contract = {
        ...run.acceptanceContract,
        assumptions: [
          ...run.acceptanceContract.assumptions,
          {
            id: decision.id,
            text: decision.assumed || params.answer.trim(),
            impactIfWrong: decision.impactIfWrong,
            status: 'deferred' as const,
            source: `decision ${decision.id}`,
          },
        ],
      }
      db.prepare('UPDATE protocol_runs SET acceptance_contract_json = ? WHERE id = ?').run(JSON.stringify(contract), runId)
    }
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: actorId,
      type: 'decision.resolved',
      taskId: task.id,
      summary: `${params.decisionId}: ${params.deferred ? 'deferred' : 'answered'}`,
      detail: params.answer.trim(),
      timestamp: ts,
    })
    refreshRunArtifactsSync(db, runId)
    return externalMutationResultSync(
      db,
      runId,
      actorId,
      rowToTask(db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(runId, task.id) as Row),
    )
  })
  notifyRunChanged(runId)
  return result
}

export async function resolveExternalProtocolDecision(
  identity: ExternalProtocolIdentity,
  params: { taskId: string; decisionId: string; answer: string; deferred?: boolean },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can resolve open decisions')
  return setProtocolDecision(identity.runId, identity.agentId, params)
}

export async function resolveProtocolDecisionAdmin(
  runId: string,
  params: { taskId: string; decisionId: string; answer: string; deferred?: boolean },
): Promise<ExternalProtocolMutationResult> {
  return setProtocolDecision(runId, 'operator', params)
}

async function setLearningCandidatePromotion(
  runId: string,
  actorId: string,
  params: { candidateId: string; target: 'playbook' | 'role' | 'project_memory' },
): Promise<ExternalProtocolMutationResult> {
  const result = await enqueueWrite((db) => {
    const run = rowToRun(db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row)
    const candidate = run.learningCandidates.find((entry) => entry.id === params.candidateId)
    if (!candidate) throw new Error(`Learning candidate not found: ${params.candidateId}`)
    const next = run.learningCandidates.map((entry) =>
      entry.id === candidate.id ? { ...entry, status: 'promoted' as const, suggestedTarget: params.target } : entry,
    )
    const ts = nowIso()
    db.prepare('UPDATE protocol_runs SET learning_candidates_json = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(next), ts, runId)
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: actorId,
      type: 'learning.promoted',
      summary: candidate.summary,
      payload: { candidateId: candidate.id, target: params.target },
      timestamp: ts,
    })
    return externalMutationResultSync(db, runId, actorId)
  })
  notifyRunChanged(runId)
  return result
}

export async function promoteExternalLearningCandidate(
  identity: ExternalProtocolIdentity,
  params: { candidateId: string; target: 'playbook' | 'role' | 'project_memory' },
): Promise<ExternalProtocolMutationResult> {
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can promote learning candidates')
  return setLearningCandidatePromotion(identity.runId, identity.agentId, params)
}

export async function promoteLearningCandidateAdmin(
  runId: string,
  params: { candidateId: string; target: 'playbook' | 'role' | 'project_memory' },
): Promise<ExternalProtocolMutationResult> {
  return setLearningCandidatePromotion(runId, 'operator', params)
}

export async function finalizeExternalProtocolRun(identity: ExternalProtocolIdentity, summary: string): Promise<ProtocolRunSnapshot> {
  const result = await enqueueWrite((db) => {
    const agent = requireExternalParticipantSync(db, identity)
    if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can finalize a run')
    const finalSummary = summary.trim()
    if (!finalSummary) throw new Error('final synthesis is required')
    const unfinished = listTasksSync(db, identity.runId).filter((task) => !['completed', 'failed', 'cancelled'].includes(task.status))
    if (unfinished.length > 0) throw new Error(`Coordinator run still has ${unfinished.length} unfinished task(s)`)
    for (const participant of listAgentsSync(db, identity.runId)) assertNoPendingBackgroundSync(db, identity.runId, participant.id)
    const run = rowToRun(db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(identity.runId) as Row)
    if (run.requireReview && run.review.status !== 'approved') throw new Error('Coordinator run requires an approved judgment review before finalization')
    const invalidReceipts = run.requireReceipts
      ? listTasksSync(db, identity.runId).filter(
          (task) =>
            task.status === 'completed' && (!task.receipt || task.receipt.provenance !== 'ok' || task.receipt.verification.some((entry) => !entry.passed)),
        )
      : []
    if (invalidReceipts.length > 0) throw new Error(`Completed tasks lack valid receipts: ${invalidReceipts.map((task) => task.id).join(', ')}`)
    const ts = nowIso()
    db.prepare("UPDATE protocol_runs SET status = 'completed', summary = ?, updated_at = ? WHERE id = ?").run(finalSummary, ts, identity.runId)
    db.prepare("UPDATE protocol_agents SET status = 'done', updated_at = ? WHERE run_id = ? AND status NOT IN ('failed', 'stopped')").run(ts, identity.runId)
    db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND status = 'active'").run(ts, identity.runId)
    // Wake every waiting participant so their CLIs exit near-realtime instead
    // of on the long-poll timeout.
    insertEventSync(db, {
      version: AGENT_PROTOCOL_VERSION,
      runId: identity.runId,
      agentId: identity.agentId,
      type: 'run.status',
      summary: 'Run finalized by the lead',
      payload: { status: 'completed' },
      timestamp: ts,
    })
    return externalSnapshotSync(db, identity.runId, identity.agentId)
  })
  notifyRunChanged(identity.runId)
  // Finalize is still a terminal transition — mirror stopProtocolRun/
  // deleteProtocolRun's guaranteed teardown instead of trusting every
  // external CLI to notice run.status and self-exit. Any in-app-spawned
  // teammate session must not be left registered/running just because the
  // run ended cooperatively rather than via /stop or /delete.
  const controller = controllers.get(identity.runId)
  if (controller) controller.stopped = true
  controllers.delete(identity.runId)
  unregisterCoordinatorRunTools(identity.runId)
  const db = await getDatabase()
  const agents = listAgentsSync(db, identity.runId)
  // Never interrupt the caller's own session. The lead (or teammate) that
  // invoked coord_finalize_run is executing this very call from its live
  // in-process session; interrupting it aborts the in-flight tool call
  // ("opencode provider_failure: Aborted"), which the supervision loop then
  // misreads as a lead provider failure and flips the just-committed
  // 'completed' run to 'failed'. Teammates and every other live session are
  // still interrupted so no in-app agent is left registered/running.
  const callerSessionIds = new Set<string>()
  if (controller) {
    const callerSessionId = controller.sessionIds.get(identity.agentId)
    if (callerSessionId) callerSessionIds.add(callerSessionId)
  }
  const callerAgent = agents.find((agent) => agent.id === identity.agentId)
  if (callerAgent?.sessionId) callerSessionIds.add(callerAgent.sessionId)
  await Promise.allSettled(
    agents.flatMap((agent) => {
      const ids = new Set([agent.sessionId, controller?.sessionIds.get(agent.id)].filter((id): id is string => Boolean(id)))
      return [...ids]
        .filter((id) => !callerSessionIds.has(id))
        .map((id) =>
          Promise.race([
            interruptRunningSession(id, undefined, false, agent).catch(() => {}),
            new Promise<void>((resolve) => setTimeout(resolve, SESSION_INTERRUPT_TIMEOUT_MS)),
          ]),
        )
    }),
  )
  return result
}

// ---------------------------------------------------------------------------
// Cross-run project memory + role templates — unlike protocol_findings
// (scoped to one run_id, gone once the run ends), these live as files at the
// repo root under .brumby/ so every future coordinator run in this
// project — and every worktree checkout any participant works from — reads
// the same durable state. Resolved via findRepoRoot (git-common-dir), not
// the caller's raw cwd, because teammates run from separate `git worktree`
// checkouts that would otherwise each see their own on-disk copy.

async function projectRepoRoot(cwd: string): Promise<string> {
  return (await findRepoRoot(cwd).catch(() => null)) ?? path.resolve(cwd)
}

function projectMemoryFilePath(repoRoot: string): string {
  return path.join(repoRoot, '.brumby', 'memory.md')
}

const PROJECT_MEMORY_HEADER =
  '# Coordinator project memory\n\nDurable facts, decisions, and gotchas coordinator agents have recorded for this project. Persists across every run — edit freely.\n'
// Bounds how much of the file rides into a fresh participant's initial
// instructions; the full file is still readable (and, once query_context
// searches it too, findable) even past this tail.
const PROJECT_MEMORY_INJECT_CHARS = 3000

async function readProjectMemoryTail(repoRoot: string): Promise<string | null> {
  let content: string
  try {
    content = await readFile(projectMemoryFilePath(repoRoot), 'utf8')
  } catch {
    return null
  }
  const body = content.trim()
  if (!body) return null
  if (body.length <= PROJECT_MEMORY_INJECT_CHARS) return body
  return `…(truncated; read .brumby/memory.md for the full history)\n${body.slice(-PROJECT_MEMORY_INJECT_CHARS)}`
}

async function appendProjectMemory(repoRoot: string, authorName: string, summary: string, detail?: string): Promise<void> {
  const file = projectMemoryFilePath(repoRoot)
  let existing = ''
  try {
    existing = await readFile(file, 'utf8')
  } catch {
    existing = PROJECT_MEMORY_HEADER
  }
  const entry = `\n## ${nowIso()} — ${authorName}\n${summary}\n${detail ? `\n${detail}\n` : ''}`
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${existing.replace(/\s+$/, '')}\n${entry}`, 'utf8')
}

/** Parse memory.md into its `## <date> — <author>` sections for query_context search. */
async function readProjectMemorySections(repoRoot: string): Promise<Array<{ heading: string; body: string }>> {
  let content: string
  try {
    content = await readFile(projectMemoryFilePath(repoRoot), 'utf8')
  } catch {
    return []
  }
  const sections: Array<{ heading: string; body: string }> = []
  const parts = content.split(/^## /m).slice(1)
  for (const part of parts) {
    const newline = part.indexOf('\n')
    if (newline === -1) continue
    sections.push({ heading: part.slice(0, newline).trim(), body: part.slice(newline + 1).trim() })
  }
  return sections
}

function slugifyRoleName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

function rolesDir(repoRoot: string): string {
  return path.join(repoRoot, '.brumby', 'roles')
}

/**
 * Persona-pack-style defaults: a role can suggest a provider/model a task in
 * that role is best worked by (mirrors buzz's Persona Pack `defaults` object
 * — model/temperature/triggers a persona inherits and can override). We have
 * no "pack" grouping to inherit from, so this is single-level: a role either
 * sets its own defaults or doesn't, no fallback chain. Applied as a nudge in
 * the task prompt text (see createExternalProtocolTask), not a mechanical
 * override — an external CLI worker's provider/model is fixed for its
 * process lifetime, so the claiming agent (human or automated) is the one
 * who decides whether to act on the suggestion, e.g. by running its own
 * native model-switch command.
 */
type SavedRoleTemplate = {
  name: string
  description: string
  defaultProvider?: AgentProvider
  defaultModel?: string
  createdBy: string
  createdAt: string
  updatedAt: string
}

async function readSavedRole(repoRoot: string, name: string): Promise<SavedRoleTemplate | null> {
  const slug = slugifyRoleName(name)
  if (!slug) return null
  try {
    const raw = await readFile(path.join(rolesDir(repoRoot), `${slug}.json`), 'utf8')
    return JSON.parse(raw) as SavedRoleTemplate
  } catch {
    return null
  }
}

async function writeSavedRole(
  repoRoot: string,
  authorName: string,
  name: string,
  description: string,
  defaults: { provider?: AgentProvider; model?: string } = {},
): Promise<SavedRoleTemplate> {
  const slug = slugifyRoleName(name)
  if (!slug) throw new Error('role name must contain at least one letter or digit')
  const existing = await readSavedRole(repoRoot, name)
  const ts = nowIso()
  const template: SavedRoleTemplate = {
    name: name.trim(),
    description,
    // Omitting provider/model on an update keeps the existing defaults
    // rather than clearing them — matches how updating description alone
    // shouldn't silently drop a previously-set persona default.
    defaultProvider: defaults.provider ?? existing?.defaultProvider,
    defaultModel: defaults.model ?? existing?.defaultModel,
    createdBy: existing?.createdBy ?? authorName,
    createdAt: existing?.createdAt ?? ts,
    updatedAt: ts,
  }
  const dir = rolesDir(repoRoot)
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, `${slug}.json`), `${JSON.stringify(template, null, 2)}\n`, 'utf8')
  return template
}

async function listSavedRoles(repoRoot: string): Promise<SavedRoleTemplate[]> {
  let entries: string[]
  try {
    entries = await readdir(rolesDir(repoRoot))
  } catch {
    return []
  }
  const templates: SavedRoleTemplate[] = []
  for (const entry of entries.sort()) {
    if (!entry.endsWith('.json')) continue
    try {
      templates.push(JSON.parse(await readFile(path.join(rolesDir(repoRoot), entry), 'utf8')) as SavedRoleTemplate)
    } catch {
      // Skip a corrupt file rather than failing the whole listing.
    }
  }
  return templates
}

// ---------------------------------------------------------------------------
// Lifecycle webhooks — observer-only external notification, human-configured
// (not a coord_* tool: like playbooks/roles, this is infra a lead sets up
// once, not something an agent calls). A project opts in by creating
// .brumby/hooks.json:
//   { "webhooks": [ { "url": "https://...", "events"?: [...], "secret"?: "..." } ] }
// Omitting `events` subscribes to every kind below. Delivery is fire-and-
// forget with no retry — a broken webhook must never affect coordinator
// correctness, so failures are swallowed. Driven by a single global cursor
// over protocol_events (not per-run) on the existing mailbox sweep timer, so
// a run transitioning to a terminal status still gets its final event even
// though sweepMailboxes itself stops polling that run afterward.

type ProjectWebhookConfig = { url: string; events?: string[]; secret?: string }

function webhooksFilePath(repoRoot: string): string {
  return path.join(repoRoot, '.brumby', 'hooks.json')
}

async function readProjectWebhooks(repoRoot: string): Promise<ProjectWebhookConfig[]> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(webhooksFilePath(repoRoot), 'utf8'))
  } catch {
    return []
  }
  const list =
    parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).webhooks)
      ? ((parsed as Record<string, unknown>).webhooks as unknown[])
      : []
  return list.filter(
    (entry): entry is ProjectWebhookConfig =>
      Boolean(entry) &&
      typeof entry === 'object' &&
      typeof (entry as Record<string, unknown>).url === 'string' &&
      ((entry as Record<string, unknown>).url as string).trim().length > 0,
  )
}

/** Event kinds a webhook may subscribe to — a curated subset of protocol_events types, not every event. */
const WEBHOOK_EVENT_KINDS = new Set(['run.completed', 'run.failed', 'task.completed', 'task.failed', 'handoff', 'review.requested'])

async function dispatchProjectWebhook(webhook: ProjectWebhookConfig, payload: Record<string, unknown>): Promise<void> {
  if (webhook.events && !webhook.events.includes(String(payload.kind))) return
  try {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (webhook.secret) {
      headers['x-brumby-signature'] = createHash('sha256')
        .update(`${webhook.secret}.${JSON.stringify(payload)}`)
        .digest('hex')
    }
    await fetch(webhook.url, { method: 'POST', headers, body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) })
  } catch {
    // Best-effort, no retry — see the section comment above.
  }
}

let lastWebhookEventCursor: number | null = null

async function dispatchNewProjectWebhookEvents(): Promise<void> {
  const db = await getDatabase()
  if (lastWebhookEventCursor === null) {
    // First tick after (re)start: start from "now" rather than replaying
    // this project's entire event history through every configured webhook.
    const latest = db.prepare('SELECT COALESCE(MAX(rowid), 0) AS cursor FROM protocol_events').get() as Row
    lastWebhookEventCursor = Number(latest.cursor) || 0
    return
  }
  const rows = db.prepare('SELECT rowid AS cursor, * FROM protocol_events WHERE rowid > ? ORDER BY rowid ASC LIMIT 200').all(lastWebhookEventCursor) as Row[]
  if (!rows.length) return
  lastWebhookEventCursor = Number(rows.at(-1)!.cursor)
  const repoRootByRun = new Map<string, string>()
  for (const row of rows) {
    const event = rowToEvent(row)
    let kind: string = event.type
    if (kind === 'run.status') {
      const status = (event.payload as Record<string, unknown> | undefined)?.status
      if (status === 'completed') kind = 'run.completed'
      else if (status === 'failed') kind = 'run.failed'
      else continue
    }
    if (!WEBHOOK_EVENT_KINDS.has(kind)) continue
    let repoRoot = repoRootByRun.get(event.runId)
    if (!repoRoot) {
      const runRow = db.prepare('SELECT base_cwd FROM protocol_runs WHERE id = ?').get(event.runId) as Row | undefined
      if (!runRow?.base_cwd) continue
      repoRoot = await projectRepoRoot(String(runRow.base_cwd))
      repoRootByRun.set(event.runId, repoRoot)
    }
    const payload = {
      kind,
      runId: event.runId,
      agentId: event.agentId,
      taskId: event.taskId,
      summary: event.summary,
      detail: event.detail,
      timestamp: event.timestamp,
    }
    // The user's own command hooks see the same events as the project's webhooks.
    void import('./coordinatorCommandHooks').then(({ dispatchCommandHooks }) => dispatchCommandHooks(payload, repoRoot!)).catch(() => {})
    for (const webhook of await readProjectWebhooks(repoRoot)) void dispatchProjectWebhook(webhook, payload)
  }
}

// ---------------------------------------------------------------------------
// Playbook storage — the coordinator analog of .claude/workflows/: reusable
// run definitions live in the repo at .brumby/playbooks/<name>.json so
// everyone who clones the checkout can run them.

function playbooksDir(cwd: string): string {
  return path.join(path.resolve(cwd), '.brumby', 'playbooks')
}

export async function loadRunPlaybook(cwd: string, name: string): Promise<RunPlaybook> {
  if (!isValidPlaybookName(name)) {
    throw new Error('playbook name must be a lowercase slug (a-z, 0-9, hyphens, max 64 chars)')
  }
  const file = path.join(playbooksDir(cwd), `${name}.json`)
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch {
    throw new Error(`Playbook not found: ${name} (looked in ${playbooksDir(cwd)})`)
  }
  try {
    return parseRunPlaybook(JSON.parse(raw))
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'invalid playbook'
    throw new Error(`Playbook "${name}" (${file}) is invalid: ${reason}`)
  }
}

export type RunPlaybookListing = {
  playbooks: PlaybookSummary[]
  /** Files present but unusable — surfaced so a typo'd playbook doesn't silently vanish. */
  invalid: Array<{ file: string; error: string }>
}

export async function listRunPlaybooks(cwd: string): Promise<RunPlaybookListing> {
  const dir = playbooksDir(cwd)
  let entries: string[]
  try {
    entries = await readdir(dir)
  } catch {
    return { playbooks: [], invalid: [] }
  }
  const playbooks: PlaybookSummary[] = []
  const invalid: Array<{ file: string; error: string }> = []
  for (const entry of entries.sort()) {
    if (!entry.endsWith('.json')) continue
    const file = path.join(dir, entry)
    try {
      const playbook = parseRunPlaybook(JSON.parse(await readFile(file, 'utf8')))
      playbooks.push({
        name: playbook.name,
        description: playbook.description,
        argsHint: playbook.argsHint,
        path: file,
        phaseCount: playbook.phases.length,
        taskCount: playbook.phases.reduce((total, phase) => total + phase.tasks.length, 0),
        expectsArgs: playbookExpectsArgs(playbook),
        maxAgents: playbook.maxAgents,
        gateCommand: playbook.gateCommand,
        requirePlanApproval: playbook.requirePlanApproval,
        autonomy: playbook.autonomy,
        requireReview: playbook.requireReview,
        budget: playbook.budget,
      })
    } catch (error) {
      invalid.push({ file, error: error instanceof Error ? error.message : 'invalid playbook' })
    }
  }
  return { playbooks, invalid }
}

export async function writeRunPlaybook(cwd: string, value: unknown, previousName?: string): Promise<{ playbook: RunPlaybook; path: string }> {
  const playbook = parseRunPlaybook(value)
  if (previousName !== undefined && !isValidPlaybookName(previousName)) {
    throw new Error('previous playbook name must be a lowercase slug (a-z, 0-9, hyphens, max 64 chars)')
  }
  const dir = playbooksDir(cwd)
  const file = path.join(dir, `${playbook.name}.json`)
  const previousFile = previousName ? path.join(dir, `${previousName}.json`) : null
  const targetExists = await lstat(file)
    .then(() => true)
    .catch(() => false)
  if (!previousName && targetExists) throw new Error(`Playbook already exists: ${playbook.name}`)
  if (previousName && previousName !== playbook.name && targetExists) {
    throw new Error(`Playbook already exists: ${playbook.name}`)
  }
  if (
    previousFile &&
    !(await lstat(previousFile)
      .then(() => true)
      .catch(() => false))
  ) {
    throw new Error(`Playbook not found: ${previousName}`)
  }
  await mkdir(dir, { recursive: true })
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(playbook, null, 2)}\n`, 'utf8')
    if (!previousName) {
      await link(temporary, file)
      await rm(temporary, { force: true })
    } else await rename(temporary, file)
    if (previousFile && previousFile !== file) await rm(previousFile, { force: true })
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
  return { playbook, path: file }
}

export async function deleteRunPlaybook(cwd: string, name: string): Promise<{ deleted: true; name: string }> {
  if (!isValidPlaybookName(name)) {
    throw new Error('playbook name must be a lowercase slug (a-z, 0-9, hyphens, max 64 chars)')
  }
  const file = path.join(playbooksDir(cwd), `${name}.json`)
  if (
    !(await lstat(file)
      .then(() => true)
      .catch(() => false))
  )
    throw new Error(`Playbook not found: ${name}`)
  await rm(file)
  return { deleted: true, name }
}

/**
 * Snapshot a run's board into a reusable playbook (the doc's save-for-reuse):
 * tasks grouped by phase in board order, task ids becoming stable keys.
 * Explicit dependencies are preserved; phase barriers re-derive on replay.
 */
export async function saveExternalProtocolPlaybook(
  identity: ExternalProtocolIdentity,
  params: { name: string; description?: string; argsHint?: string },
): Promise<{ playbook: RunPlaybook; path: string }> {
  if (!isValidPlaybookName(params.name)) {
    throw new Error('playbook name must be a lowercase slug (a-z, 0-9, hyphens, max 64 chars)')
  }
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can save a playbook')
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(identity.runId) as Row | undefined
  if (!runRow) throw new Error('Coordinator run not found')
  const run = rowToRun(runRow)
  const tasks = listTasksSync(db, identity.runId)
  if (tasks.length === 0) throw new Error('Nothing to save: the run has no tasks')
  const phaseOrder: string[] = []
  const grouped = new Map<string, ProtocolTask[]>()
  for (const task of tasks) {
    const phase = task.phase ?? UNPHASED_GROUP
    let bucket = grouped.get(phase)
    if (!bucket) {
      bucket = []
      grouped.set(phase, bucket)
      phaseOrder.push(phase)
    }
    bucket.push(task)
  }
  const playbook = parseRunPlaybook({
    name: params.name,
    description: params.description?.trim() || run.prompt.slice(0, 200),
    argsHint: params.argsHint?.trim() || undefined,
    maxAgents: run.maxAgents,
    gateCommand: run.gateCommand,
    requirePlanApproval: run.requirePlanApproval || undefined,
    autonomy: run.autonomy,
    requireReview: run.requireReview || undefined,
    acceptanceContract: run.acceptanceContract,
    budget: run.budget,
    phases: phaseOrder.map((title, phaseIndex) => {
      const previousPhaseTasks = phaseIndex > 0 ? (grouped.get(phaseOrder[phaseIndex - 1]) ?? []) : []
      const phaseTasks = grouped.get(title) ?? []
      const previousPhaseIds = new Set(previousPhaseTasks.map((task) => task.id))
      return {
        title,
        tasks: phaseTasks.map((task) => {
          // blockedBy contains both model-authored edges and the implicit
          // previous-phase barrier. Export only the former: replay derives the
          // barrier again, so serializing it as explicit dependsOn data makes
          // saved playbooks misleading and needlessly noisy.
          const explicitDependencies = task.blockedBy.filter((dependency) => !previousPhaseIds.has(dependency))
          return {
            key: task.id,
            title: task.title,
            detail: task.prompt,
            paths: task.paths.length > 0 ? task.paths : undefined,
            role: task.targetRole,
            dependsOn: explicitDependencies.length > 0 ? explicitDependencies : undefined,
            seat: task.seat,
            provider: task.requestedProvider,
            model: task.requestedModel,
            effort: task.requestedEffort,
            claude: task.claudeAgentPolicy,
            verifyCommands: task.verifyCommands.length > 0 ? task.verifyCommands : undefined,
          }
        }),
      }
    }),
  })
  const dir = playbooksDir(run.baseCwd)
  await mkdir(dir, { recursive: true })
  const file = path.join(dir, `${playbook.name}.json`)
  await writeFile(file, `${JSON.stringify(playbook, null, 2)}\n`, 'utf8')
  return { playbook, path: file }
}

// ---------------------------------------------------------------------------
// Locks

function normalizeLockPath(input: string): string {
  const trimmed = input.trim()
  if (!trimmed || trimmed === '.') return '**'
  const normalized = trimmed
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/\/+/g, '/')
  return normalized || '**'
}

function pathHasGlob(value: string): boolean {
  return value.includes('*') || value.includes('?') || value.includes('[')
}

function globPrefix(value: string): string {
  const idx = value.search(/[*?[]/)
  const prefix = idx === -1 ? value : value.slice(0, idx)
  return prefix.replace(/\/+$/, '')
}

function lockPathsOverlap(aRaw: string, bRaw: string): boolean {
  const a = normalizeLockPath(aRaw)
  const b = normalizeLockPath(bRaw)
  if (a === '**' || b === '**') return true
  if (a === b) return true
  if (!pathHasGlob(a) && !pathHasGlob(b)) {
    return a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
  }
  const ap = globPrefix(a)
  const bp = globPrefix(b)
  if (!ap || !bp) return true
  return ap === bp || ap.startsWith(`${bp}/`) || bp.startsWith(`${ap}/`)
}

function writeLocksConflict(existing: ProtocolLock, requestedPath: string, requesterAgentId: string): boolean {
  if (existing.agentId === requesterAgentId) return false
  if (existing.status !== 'active') return false
  if (new Date(existing.leaseExpiresAt).getTime() <= Date.now()) return false
  return lockPathsOverlap(existing.path, requestedPath)
}

function activeRunLocksSync(db: SqliteDatabase, runId: string): ProtocolLock[] {
  return (db.prepare("SELECT * FROM protocol_locks WHERE run_id = ? AND status = 'active'").all(runId) as Row[]).map(rowToLock)
}

function findTaskLockConflict(task: ProtocolTask, locks: ProtocolLock[], agentId: string): ProtocolLock | undefined {
  for (const path of task.paths) {
    const conflict = locks.find((lock) => writeLocksConflict(lock, path, agentId))
    if (conflict) return conflict
  }
}

function acquireLockSync(
  db: SqliteDatabase,
  params: {
    runId: string
    agentId: string
    taskId?: string
    path: string
    mode: 'read' | 'write'
  },
): ProtocolLock & { conflict?: ProtocolLock } {
  const requestedPath = normalizeLockPath(params.path)
  const expiredAt = nowIso()
  db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND status = 'active' AND lease_expires_at <= ?").run(
    expiredAt,
    params.runId,
    expiredAt,
  )
  const activeRows = db.prepare('SELECT * FROM protocol_locks WHERE run_id = ? AND status = ?').all(params.runId, 'active') as Row[]
  const active = activeRows.map(rowToLock)
  const equivalent = active
    .filter(
      (lock) =>
        lock.agentId === params.agentId &&
        lock.taskId === params.taskId &&
        lock.path === requestedPath &&
        lock.mode === params.mode &&
        new Date(lock.leaseExpiresAt).getTime() > Date.now(),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  if (equivalent.length > 0) {
    const [keeper, ...duplicates] = equivalent
    const ts = nowIso()
    const leaseExpiresAt = leaseIso()
    db.prepare('UPDATE protocol_locks SET lease_expires_at = ?, updated_at = ? WHERE id = ?').run(leaseExpiresAt, ts, keeper.id)
    if (duplicates.length > 0) {
      const release = db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE id = ?")
      for (const duplicate of duplicates) release.run(ts, duplicate.id)
    }
    return { ...keeper, leaseExpiresAt, updatedAt: ts }
  }
  const conflict = params.mode === 'write' ? active.find((lock) => writeLocksConflict(lock, requestedPath, params.agentId)) : undefined
  const id = randomUUID()
  const ts = nowIso()
  const status: ProtocolLockStatus = conflict ? 'denied' : 'active'
  const lock: ProtocolLock = {
    id,
    runId: params.runId,
    agentId: params.agentId,
    taskId: params.taskId,
    path: requestedPath,
    mode: params.mode,
    status,
    leaseExpiresAt: leaseIso(),
    createdAt: ts,
    updatedAt: ts,
  }
  db.prepare(
    `
    INSERT INTO protocol_locks (
      id, run_id, agent_id, task_id, path, mode, status, lease_expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(lock.id, lock.runId, lock.agentId, lock.taskId ?? null, lock.path, lock.mode, lock.status, lock.leaseExpiresAt, lock.createdAt, lock.updatedAt)
  insertEventSync(db, {
    version: AGENT_PROTOCOL_VERSION,
    runId: params.runId,
    agentId: params.agentId,
    type: conflict ? 'lock.denied' : 'lock.granted',
    taskId: params.taskId,
    lockId: id,
    paths: [requestedPath],
    summary: conflict ? `Lock denied; conflicts with ${conflict.agentId} on ${conflict.path}` : `Lock granted for ${requestedPath}`,
    timestamp: ts,
  })
  return conflict ? { ...lock, conflict } : lock
}

// ---------------------------------------------------------------------------
// Event application

function insertEventSync(db: SqliteDatabase, event: AgentProtocolEvent, eventId: string = randomUUID()): void {
  const ts = event.timestamp ?? nowIso()
  db.prepare(
    `
    INSERT INTO protocol_events (
      id, run_id, agent_id, type, task_id, lock_id, summary, detail,
      paths_json, payload_json, timestamp, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(
    eventId,
    event.runId,
    event.agentId,
    event.type,
    event.taskId ?? null,
    event.lockId ?? null,
    event.summary ?? null,
    event.detail ?? null,
    JSON.stringify(event.paths ?? []),
    event.payload ? JSON.stringify(event.payload) : null,
    ts,
    ts,
  )
}

function setAgentStatusSync(db: SqliteDatabase, runId: string, agentId: string, status: ProtocolAgentStatus, ts: string): void {
  db.prepare('UPDATE protocol_agents SET status = ?, updated_at = ? WHERE id = ? AND run_id = ?').run(status, ts, agentId, runId)
}

function listAgentsSync(db: SqliteDatabase, runId: string): ProtocolAgent[] {
  return (db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? ORDER BY created_at ASC').all(runId) as Row[]).map(rowToAgent)
}

function listTasksSync(db: SqliteDatabase, runId: string): ProtocolTask[] {
  return (db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? ORDER BY created_at ASC').all(runId) as Row[]).map(rowToTask)
}

function addUsage(target: ProtocolUsageReceipt, usage?: ProtocolUsageReceipt): ProtocolUsageReceipt {
  if (!usage) return target
  for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'totalTokens', 'costUsd', 'durationMs'] as const) {
    const value = usage[key]
    if (typeof value === 'number' && Number.isFinite(value)) target[key] = (target[key] ?? 0) + value
  }
  return target
}

function subtractUsage(current: ProtocolUsageReceipt, prior?: ProtocolUsageReceipt): ProtocolUsageReceipt {
  const reset = prior && ((current.totalTokens ?? 0) < (prior.totalTokens ?? 0) || (current.costUsd ?? 0) < (prior.costUsd ?? 0))
  if (reset) prior = undefined
  const delta: ProtocolUsageReceipt = {}
  for (const key of ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'totalTokens', 'costUsd'] as const) {
    const value = current[key]
    if (typeof value === 'number' && Number.isFinite(value)) delta[key] = Math.max(0, value - (prior?.[key] ?? 0))
  }
  if (typeof current.durationMs === 'number' && Number.isFinite(current.durationMs)) delta.durationMs = current.durationMs
  return delta
}

// Summing usage walks every usage event the run has ever logged, and it runs on
// every snapshot, every dispatch and every completion — so its cost grew with the
// length of the run. The total only changes when an event is appended or a task's
// receipt is rewritten, and both leave a mark this key reads in O(tasks): the
// newest event rowid (table-wide, so another run's writes merely cost a miss) and
// the run's task stamps. A copy is returned so a caller cannot edit the cached one.
const usageMemo = new Map<string, { key: string; usage: ProtocolUsageReceipt }>()
const USAGE_MEMO_RUNS = 64

function budgetUsageSync(db: SqliteDatabase, runId: string): ProtocolUsageReceipt {
  const events = db.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM protocol_events').get() as Row
  const tasks = db
    .prepare("SELECT COUNT(*) AS n, COALESCE(MAX(updated_at), '') AS at, COALESCE(SUM(LENGTH(receipt_json)), 0) AS bytes FROM protocol_tasks WHERE run_id = ?")
    .get(runId) as Row
  const key = `${events.n}:${tasks.n}:${tasks.at}:${tasks.bytes}`
  const hit = usageMemo.get(runId)
  if (hit?.key === key) return { ...hit.usage }
  const usage = computeBudgetUsageSync(db, runId)
  usageMemo.delete(runId)
  usageMemo.set(runId, { key, usage })
  if (usageMemo.size > USAGE_MEMO_RUNS) usageMemo.delete(usageMemo.keys().next().value as string)
  return { ...usage }
}

function computeBudgetUsageSync(db: SqliteDatabase, runId: string): ProtocolUsageReceipt {
  const nativeByTask = new Map<string, ProtocolUsageReceipt>()
  const nativeTotal: ProtocolUsageReceipt = {}
  const rows = db.prepare("SELECT task_id, payload_json FROM protocol_events WHERE run_id = ? AND type = 'usage.observed'").all(runId) as Row[]
  for (const row of rows) {
    const payload = parseJsonObject<{ delta?: ProtocolUsageReceipt }>(row.payload_json)
    addUsage(nativeTotal, payload?.delta)
    if (typeof row.task_id === 'string') {
      const taskUsage = nativeByTask.get(row.task_id) ?? {}
      addUsage(taskUsage, payload?.delta)
      nativeByTask.set(row.task_id, taskUsage)
    }
  }
  // External participants do not have an observed SDK stream. Count their
  // submitted receipts, while avoiding double-counting internal tasks whose
  // receipts were automatically enriched from usage.observed events.
  for (const task of listTasksSync(db, runId)) {
    if (!nativeByTask.has(task.id)) addUsage(nativeTotal, task.receipt?.usage)
  }
  return nativeTotal
}

function nativeTaskUsageSync(db: SqliteDatabase, runId: string, taskId: string): ProtocolUsageReceipt | undefined {
  const usage: ProtocolUsageReceipt = {}
  let observed = false
  const rows = db.prepare("SELECT payload_json FROM protocol_events WHERE run_id = ? AND task_id = ? AND type = 'usage.observed'").all(runId, taskId) as Row[]
  for (const row of rows) {
    const delta = parseJsonObject<{ delta?: ProtocolUsageReceipt }>(row.payload_json)?.delta
    if (delta) {
      observed = true
      addUsage(usage, delta)
    }
  }
  return observed ? usage : undefined
}

function budgetExceededReasonSync(db: SqliteDatabase, run: ProtocolRun): string | null {
  const usage = run.budget?.maxTokens || run.budget?.maxCostUsd ? budgetUsageSync(db, run.id) : undefined
  if (run.budget?.maxTokens && (usage?.totalTokens ?? 0) >= run.budget.maxTokens) {
    return `Run token budget exhausted (${usage?.totalTokens ?? 0}/${run.budget.maxTokens}).`
  }
  if (run.budget?.maxCostUsd && (usage?.costUsd ?? 0) >= run.budget.maxCostUsd) {
    return `Run cost budget exhausted ($${(usage?.costUsd ?? 0).toFixed(4)}/$${run.budget.maxCostUsd.toFixed(4)}).`
  }
  if (run.budget?.maxDurationMinutes && Date.now() - Date.parse(run.createdAt) >= run.budget.maxDurationMinutes * 60_000) {
    return `Run duration budget exhausted (${run.budget.maxDurationMinutes} minutes).`
  }
  const paused = db
    .prepare(
      "SELECT payload_json FROM protocol_events WHERE run_id = ? AND type = 'run.status' AND json_extract(payload_json, '$.budgetPaused') IS NOT NULL ORDER BY rowid DESC LIMIT 1",
    )
    .get(run.id) as Row | undefined
  const state = parseJsonObject<{ budgetPaused?: boolean; reason?: string }>(paused?.payload_json)
  return state?.budgetPaused ? (state.reason ?? 'Provider budget limit reached; review the limits before resuming') : null
}

function remainingTokenBudgetSync(db: SqliteDatabase, run: ProtocolRun): number | undefined {
  if (!run.budget?.maxTokens) return undefined
  return Math.max(0, Math.floor(run.budget.maxTokens - (budgetUsageSync(db, run.id).totalTokens ?? 0)))
}

function remainingCostBudgetSync(db: SqliteDatabase, run: ProtocolRun): number | undefined {
  if (!run.budget?.maxCostUsd) return undefined
  return Math.max(0, run.budget.maxCostUsd - (budgetUsageSync(db, run.id).costUsd ?? 0))
}

function buildPhaseReportsSync(tasks: ProtocolTask[], prior: ProtocolPhaseReport[]): ProtocolPhaseReport[] {
  const priorByPhase = new Map(prior.map((report) => [report.phase, report]))
  const grouped = new Map<string, ProtocolTask[]>()
  for (const task of tasks) {
    const phase = task.phase ?? 'Unphased'
    grouped.set(phase, [...(grouped.get(phase) ?? []), task])
  }
  return [...grouped.entries()].map(([phase, phaseTasks]) => {
    const usage = phaseTasks.reduce((total, task) => addUsage(total, task.receipt?.usage), {} as ProtocolUsageReceipt)
    const failedTaskIds = phaseTasks.filter((task) => task.status === 'failed').map((task) => task.id)
    const completedTaskIds = phaseTasks.filter((task) => task.status === 'completed').map((task) => task.id)
    const openDecisionIds = phaseTasks
      .flatMap((task) => task.receipt?.needsDecision ?? [])
      .filter((decision) => decision.status === 'open')
      .map((decision) => decision.id)
    const priorStatus = priorByPhase.get(phase)?.status
    const allTerminal = phaseTasks.every((task) => ['completed', 'failed', 'cancelled'].includes(task.status))
    const status: ProtocolPhaseReport['status'] =
      priorStatus === 'awaiting_approval' || priorStatus === 'blocked'
        ? priorStatus
        : !allTerminal
          ? 'active'
          : failedTaskIds.length > 0
            ? 'failed'
            : openDecisionIds.length > 0
              ? 'blocked'
              : 'passed'
    return {
      phase,
      status,
      requestedModels: [...new Set(phaseTasks.map((task) => task.requestedModel).filter((value): value is string => Boolean(value)))],
      actualModels: [...new Set(phaseTasks.map((task) => task.receipt?.actualModel).filter((value): value is string => Boolean(value)))],
      usage,
      driftTaskIds: phaseTasks.filter((task) => task.receipt?.provenance !== undefined && task.receipt.provenance !== 'ok').map((task) => task.id),
      openDecisionIds,
      completedTaskIds,
      failedTaskIds,
      updatedAt:
        phaseTasks
          .map((task) => task.updatedAt)
          .toSorted()
          .at(-1) ?? nowIso(),
    }
  })
}

function buildLearningCandidatesSync(db: SqliteDatabase, runId: string, prior: ProtocolLearningCandidate[]): ProtocolLearningCandidate[] {
  const rows = db
    .prepare(
      `
    SELECT type, summary, COUNT(*) AS occurrences
    FROM protocol_events
    WHERE run_id = ? AND type IN ('task.failed', 'model.drift', 'agent.blocked', 'decision.raised', 'review.completed')
    GROUP BY type, summary
    ORDER BY occurrences DESC, MAX(created_at) DESC
    LIMIT 40
  `,
    )
    .all(runId) as Row[]
  const promoted = new Set(prior.filter((candidate) => candidate.status === 'promoted').map((candidate) => candidate.id))
  return rows.map((row) => {
    const summary = String(row.summary ?? row.type)
    const id = createHash('sha256').update(`${row.type}\0${summary}`).digest('hex').slice(0, 16)
    const occurrences = Number(row.occurrences) || 1
    const kind: ProtocolLearningCandidate['kind'] =
      row.type === 'model.drift'
        ? 'provenance'
        : row.type === 'decision.raised'
          ? 'decision'
          : row.type === 'review.completed'
            ? 'review'
            : row.type === 'agent.blocked'
              ? 'liveness'
              : 'validation'
    return {
      id,
      kind,
      summary,
      occurrences,
      status: promoted.has(id) ? 'promoted' : occurrences >= 2 ? 'recurring' : 'observed',
      suggestedTarget: kind === 'liveness' || kind === 'provenance' ? 'project_memory' : kind === 'review' ? 'role' : 'playbook',
    }
  })
}

function refreshRunArtifactsSync(db: SqliteDatabase, runId: string): void {
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  if (!runRow) return
  const run = rowToRun(runRow)
  const tasks = listTasksSync(db, runId)
  const phaseReports = buildPhaseReportsSync(tasks, run.phaseReports)
  const completedTasks = tasks.filter((task) => task.status === 'completed').map((task) => ({ id: task.id, summary: task.resultSummary }))
  const activeTasks = tasks
    .filter((task) => !['completed', 'failed', 'cancelled'].includes(task.status))
    .map((task) => ({ id: task.id, title: task.title, ownerAgentId: task.ownerAgentId, status: task.status }))
  const openDecisions = tasks.flatMap((task) => task.receipt?.needsDecision ?? []).filter((decision) => decision.status === 'open')
  const currentPhase = phaseReports.find((report) => report.status !== 'passed')?.phase ?? phaseReports.at(-1)?.phase
  const nextAction =
    run.status === 'blocked'
      ? openDecisions.length > 0
        ? 'Resolve open decisions or approve the current phase.'
        : 'Review the blocked run and approve, revise, or add follow-up work.'
      : activeTasks.length > 0
        ? `Continue ${activeTasks[0]?.id ?? 'the next active task'}.`
        : run.requireReview && run.review.status !== 'approved'
          ? 'Submit the terminal run for judgment review.'
          : run.status === 'synthesizing'
            ? 'Finalize the run synthesis.'
            : 'No action required.'
  const capsule: ProtocolResumeCapsule = {
    runId,
    status: run.status,
    currentPhase,
    completedTasks,
    activeTasks,
    openDecisions,
    assumptions: run.acceptanceContract.assumptions,
    nextAction,
    createdAt: nowIso(),
  }
  const learningCandidates = buildLearningCandidatesSync(db, runId, run.learningCandidates)
  db.prepare(
    `
    UPDATE protocol_runs
    SET phase_reports_json = ?, resume_capsule_json = ?, learning_candidates_json = ?
    WHERE id = ?
  `,
  ).run(JSON.stringify(phaseReports), JSON.stringify(capsule), JSON.stringify(learningCandidates), runId)
}

function taskDepsCompleted(task: ProtocolTask, tasksById: Map<string, ProtocolTask>): boolean {
  return task.blockedBy.every((dep) => tasksById.get(dep)?.status === 'completed')
}

async function isolatedResultRequiresIntegration(agent: ProtocolAgent): Promise<true | undefined> {
  if (!agent.worktreeBranch) return
  try {
    const checkout = await findWorktreeTaskForCwd(agent.worktreePath)
    if (!checkout) return true
    const [targetHead, dependencyTip] = await Promise.all([
      resultGit(checkout.repoRoot, ['rev-parse', 'HEAD']),
      readReviewedDependencyTip(agent.runId, checkout.repoRoot),
    ])
    const mainBase = (await resultGit(checkout.path, ['merge-base', 'HEAD', targetHead.trim()])).trim()
    const base = await inheritedDependencyBase(checkout.path, 'HEAD', mainBase, dependencyTip)
    const [tracked, untracked] = await Promise.all([
      resultGit(checkout.path, ['diff', '--name-only', base, '--']),
      resultGit(checkout.path, ['ls-files', '--others', '--exclude-standard']),
    ])
    return tracked.trim() || untracked.trim() ? true : undefined
  } catch {
    return true
  }
}

type DependencyCheckCache = Map<string, { commits: { commit: string; proof: StagedDependency }[]; checkouts: Map<string, boolean> }>

export async function readReviewedDependencyTip(runId: string, target: string): Promise<string | undefined> {
  const tip = await readDependencyTip(target, coordinatorDependencyRef(runId))
  if (!tip) return
  const db = await getDatabase()
  if (!db.prepare('SELECT 1 FROM protocol_dependency_publications WHERE run_id = ? AND commit_id = ? AND target = ?').get(runId, tip, target)) {
    throw new Error('The run dependency branch points to an unrecognized commit. Inspect its Git ref before continuing.')
  }
  return tip
}

function integrationDependencies(task: ProtocolTask, tasksById: Map<string, ProtocolTask>): ProtocolTask[] {
  const pending = new Set(task.blockedBy)
  const dependencies: ProtocolTask[] = []
  for (const id of pending) {
    const dependency = tasksById.get(id)
    if (!dependency) continue
    if (dependency.receipt?.requiresIntegration) dependencies.push(dependency)
    for (const prerequisite of dependency.blockedBy) pending.add(prerequisite)
  }
  return dependencies
}

function dependencyIntegrationBlockerSync(
  db: SqliteDatabase,
  task: ProtocolTask,
  tasksById: Map<string, ProtocolTask>,
  cwd?: string,
  cache?: DependencyCheckCache,
): string | undefined {
  for (const dependency of integrationDependencies(task, tasksById)) {
    const id = dependency.id
    const receiptAt = dependency.receipt!.recordedAt
    let state = cache?.get(id)
    if (!state) {
      const row = db.prepare('SELECT receipt_at, proof_json FROM protocol_task_integrations WHERE run_id = ? AND task_id = ?').get(task.runId, id) as
        Row | undefined
      const published = db
        .prepare('SELECT proof_json FROM protocol_dependency_publications WHERE run_id = ? AND task_id = ? AND receipt_at = ?')
        .all(task.runId, id, receiptAt) as Row[]
      const proofs = (row?.receipt_at === receiptAt ? [...published, row] : published).flatMap(
        (entry) => parseJsonObject<StagedDependency>(entry.proof_json) ?? [],
      )
      const commits = proofs.flatMap((proof) => {
        const commit = committedDependencySync(proof)
        return commit ? [{ commit, proof }] : []
      })
      state = { commits, checkouts: new Map() }
      cache?.set(id, state)
    }
    if (!state.commits.length) {
      const run = db.prepare('SELECT require_review, review_json FROM protocol_runs WHERE id = ?').get(task.runId) as Row | undefined
      if (Number(run?.require_review) && parseJsonObject<{ status?: string }>(run?.review_json)?.status !== 'approved') {
        return `Awaiting reviewed integration of ${id}. Use destination=dependencies with coord_read_result, coord_read_result_diff and coord_integrate_result while run-wide review is pending.`
      }
      return `Awaiting reviewed integration of ${id}. Publish to the run dependency branch or commit the reviewed staged tree in the target checkout.`
    }
    if (!cwd) continue
    const contains = state.checkouts.get(cwd) ?? state.commits.some(({ commit }) => checkoutContainsDependencySync(cwd, commit))
    state.checkouts.set(cwd, contains)
    if (!contains) return `This checkout lacks the committed integration of ${id}. Use a checkout based on the integrated target.`
  }
}

function dependencyWorktreeBaseSync(db: SqliteDatabase, task: ProtocolTask, tasksById: Map<string, ProtocolTask>, cwd: string): string | undefined {
  const cache: DependencyCheckCache = new Map()
  const blocker = dependencyIntegrationBlockerSync(db, task, tasksById, undefined, cache)
  if (blocker) throw new Error(blocker)
  const required = [...cache.values()]
  if (!required.length) return
  const containsAll = (revision: string) => required.every(({ commits }) => commits.some(({ commit }) => checkoutContainsDependencySync(cwd, commit, revision)))
  if (containsAll('HEAD')) return
  for (const { commits } of required) {
    const base = commits.find(({ commit, proof }) => proof.ref && containsAll(commit))
    if (base) return base.commit
  }
  throw new Error('No reviewed checkout contains all prerequisite results. Publish their results to the same run dependency branch.')
}

function assertIntegrationReceiptSync(db: SqliteDatabase, identity: ExternalProtocolIdentity, taskId: string, receiptAt: string): void {
  const lead = requireExternalParticipantSync(db, identity)
  const task = externalTaskInspectionSync(db, identity.runId, taskId).task
  if (lead.role !== 'lead' || task.status !== 'completed' || task.receipt?.recordedAt !== receiptAt || foreignInteractiveHostSync(db, identity.runId))
    throw new Error('The result changed while recording its integration')
}

export async function recordStagedTaskIntegration(
  identity: ExternalProtocolIdentity,
  taskId: string,
  receiptAt: string,
  proof: StagedDependency,
): Promise<void> {
  await enqueueWrite((db) => {
    assertIntegrationReceiptSync(db, identity, taskId, receiptAt)
    db.prepare('INSERT OR REPLACE INTO protocol_task_integrations (run_id, task_id, receipt_at, proof_json) VALUES (?, ?, ?, ?)').run(
      identity.runId,
      taskId,
      receiptAt,
      JSON.stringify(proof),
    )
  })
  notifyRunChanged(identity.runId)
}

export async function publishTaskDependency(
  identity: ExternalProtocolIdentity,
  taskId: string,
  receiptAt: string,
  proof: StagedDependency & { ref: string; commit: string },
  previousTip?: string,
): Promise<void> {
  // A recorded candidate is usable only once the Git ref contains its commit.
  // This ordering leaves an inspectable proof if the process stops after the CAS.
  await enqueueWrite((db) => {
    assertIntegrationReceiptSync(db, identity, taskId, receiptAt)
    db.prepare(
      'INSERT OR IGNORE INTO protocol_dependency_publications (run_id, task_id, receipt_at, commit_id, target, proof_json) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(identity.runId, taskId, receiptAt, proof.commit, proof.target, JSON.stringify(proof))
  })
  await resultGit(proof.target, ['update-ref', proof.ref, proof.commit, previousTip ?? '0'.repeat(proof.commit.length)])
  notifyRunChanged(identity.runId)
}

type TaskPlanState = 'none' | 'awaiting' | 'approved' | 'rejected'

function taskPlanStateSync(db: SqliteDatabase, runId: string, taskId: string): TaskPlanState {
  const row = db
    .prepare(
      `
    SELECT type FROM protocol_events
    WHERE run_id = ?
      AND task_id = ?
      AND type IN ('task.planned', 'plan.approved', 'plan.rejected')
    ORDER BY created_at DESC
    LIMIT 1
  `,
    )
    .get(runId, taskId) as Row | undefined
  if (!row) return 'none'
  if (row.type === 'plan.approved') return 'approved'
  if (row.type === 'plan.rejected') return 'rejected'
  return 'awaiting'
}

function taskPlanApprovedSync(db: SqliteDatabase, runId: string, taskId: string): boolean {
  return taskPlanStateSync(db, runId, taskId) === 'approved'
}

function shouldPlanTaskSync(db: SqliteDatabase, run: RunController, task: ProtocolTask): boolean {
  return run.requirePlanApproval && !taskPlanApprovedSync(db, run.runId, task.id)
}

function taskClaimableByAgent(task: ProtocolTask, agent: ProtocolAgent, agents: ProtocolAgent[]): boolean {
  if (task.requestedProviderInstanceId && task.requestedProviderInstanceId !== agent.providerInstanceId) return false
  if (task.requestedProvider && task.requestedProvider !== agent.provider) return false
  if (task.seat === 'director' && agent.role !== 'lead') return false
  if (task.targetRole === 'any' || task.targetRole === agent.role) return true
  if (agent.role !== 'lead' || task.targetRole !== 'teammate') return false
  // A lone lead can still execute a saved playbook end to end. Once a live
  // teammate exists, teammate lanes stay delegated and cannot be absorbed by
  // the lead merely because they are currently unclaimed.
  return !agents.some(
    (entry) =>
      entry.role === 'teammate' &&
      entry.status !== 'stopped' &&
      entry.status !== 'failed' &&
      (Boolean(entry.taskId) ||
        ['working', 'blocked', 'idle'].includes(entry.status) ||
        (entry.status === 'ready' &&
          entry.capabilities?.unattended === true &&
          Date.now() - Date.parse(entry.lastSeenAt ?? entry.updatedAt) < EXTERNAL_AGENT_STALE_MS)),
  )
}

function taskEligibleForClaim(
  db: SqliteDatabase,
  task: ProtocolTask,
  tasksById: Map<string, ProtocolTask>,
  agent: ProtocolAgent,
  agents: ProtocolAgent[],
  integrations?: DependencyCheckCache,
): boolean {
  return (
    task.status === 'pending' &&
    !task.ownerAgentId &&
    taskDepsCompleted(task, tasksById) &&
    taskClaimableByAgent(task, agent, agents) &&
    !dependencyIntegrationBlockerSync(db, task, tasksById, agent.worktreePath, integrations)
  )
}

function hasUnobservedDispatchSync(db: SqliteDatabase, runId: string, agent: ProtocolAgent): boolean {
  return (
    Boolean(db.prepare('SELECT 1 FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(runId, agent.id)) &&
    !controllers.get(runId)?.turnInFlight.has(agent.id) &&
    !getRunningSessionInfo(agent.sessionId, agent).running
  )
}

/** Atomic claim: only a role-compatible pending task with completed deps and no owner can be taken. */
function claimTaskSync(db: SqliteDatabase, runId: string, agentId: string, taskId?: string): ProtocolTask | null {
  const agentRow = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(runId, agentId) as Row | undefined
  if (!agentRow) return null
  const agent = rowToAgent(agentRow)
  // Assignment must pass the same recovery gate as dispatch. Otherwise an
  // unavailable session repeatedly takes released work it cannot execute.
  if (hasUnobservedDispatchSync(db, runId, agent)) return null
  const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  if (!runRow || !['planning', 'running'].includes(String(runRow.status))) return null
  if (['done', 'failed', 'stopped'].includes(agent.status)) return null
  const agents = listAgentsSync(db, runId)
  const tasks = listTasksSync(db, runId)
  const alreadyOwned = tasks.find((task) => task.ownerAgentId === agentId && !['completed', 'failed', 'cancelled'].includes(task.status))
  if (alreadyOwned) return null
  const tasksById = new Map(tasks.map((task) => [task.id, task]))
  const candidates = taskId ? tasks.filter((task) => task.id === taskId) : tasks
  const locks = activeRunLocksSync(db, runId)
  const integrations: DependencyCheckCache = new Map()
  const claimable = candidates.find(
    (task) => taskEligibleForClaim(db, task, tasksById, agent, agents, integrations) && !findTaskLockConflict(task, locks, agentId),
  )
  if (!claimable) return null
  const ts = nowIso()
  db.prepare(
    "UPDATE protocol_tasks SET status = 'claimed', owner_agent_id = ?, claim_generation = claim_generation + 1, receipt_json = NULL, updated_at = ? WHERE id = ? AND run_id = ? AND status = 'pending' AND owner_agent_id IS NULL",
  ).run(agentId, ts, claimable.id, runId)
  db.prepare('UPDATE protocol_agents SET task_id = ?, updated_at = ? WHERE id = ? AND run_id = ?').run(claimable.id, ts, agentId, runId)
  insertEventSync(db, {
    version: AGENT_PROTOCOL_VERSION,
    runId,
    agentId,
    type: 'task.claimed',
    taskId: claimable.id,
    summary: `${agentId} claimed ${claimable.id}`,
    payload: claimable.contextHandoff
      ? {
          contextHandoffId: claimable.contextHandoff.id,
          contextDigest: claimable.contextHandoff.digest,
          targetSessionId: agent.sessionId,
          targetProvider: agent.provider,
        }
      : undefined,
    timestamp: ts,
  })
  for (const lockPath of claimable.paths) {
    acquireLockSync(db, { runId, agentId, taskId: claimable.id, path: lockPath, mode: 'write' })
  }
  return { ...claimable, status: 'claimed', ownerAgentId: agentId }
}

function insertTaskSync(
  db: SqliteDatabase,
  runId: string,
  params: {
    title: string
    prompt: string
    paths: string[]
    blockedBy: string[]
    phase?: string
    targetRole?: ProtocolTaskTargetRole
    roleName?: string
    roleDescription?: string
    seat?: ProtocolSeat
    requestedProvider?: ProtocolRun['provider']
    requestedProviderInstanceId?: string
    requestedModel?: string
    requestedEffort?: string
    claudeAgentPolicy?: ProtocolClaudeAgentPolicy
    verifyCommands?: string[]
  },
): ProtocolTask {
  const ts = nowIso()
  const seat = params.seat ?? (params.targetRole === 'lead' ? 'director' : 'executor')
  const claudeAgentPolicy =
    params.claudeAgentPolicy ??
    deriveProtocolClaudeAgentPolicy({
      title: params.title,
      prompt: params.prompt,
      roleName: params.roleName,
      roleDescription: params.roleDescription,
      seat,
      paths: params.paths,
      requestedModel: params.requestedModel,
      requestedEffort: params.requestedEffort,
    })
  const task: ProtocolTask = {
    id: nextTaskIdSync(db, runId),
    runId,
    title: params.title,
    prompt: params.prompt,
    status: 'pending',
    targetRole: params.targetRole ?? 'teammate',
    roleName: params.roleName,
    roleDescription: params.roleName ? params.roleDescription : undefined,
    paths: params.paths.map(normalizeLockPath).filter((entry) => entry !== '**' || params.paths.length === 1),
    blockedBy: params.blockedBy,
    phase: params.phase,
    seat,
    requestedProvider: params.requestedProvider,
    requestedProviderInstanceId: params.requestedProviderInstanceId,
    requestedModel: params.requestedModel,
    requestedEffort: params.requestedEffort,
    claudeAgentPolicy,
    verifyCommands: params.verifyCommands ?? [],
    createdAt: ts,
    updatedAt: ts,
  }
  db.prepare(
    `
    INSERT INTO protocol_tasks (
      id, run_id, title, prompt, status, owner_agent_id, target_role, role_name, role_description,
      paths_json, blocked_by_json, phase, seat, requested_provider, requested_provider_instance_id, requested_model, requested_effort,
      claude_agent_policy_json, verify_commands_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
  ).run(
    task.id,
    runId,
    task.title,
    task.prompt,
    'pending',
    null,
    task.targetRole,
    task.roleName ?? null,
    task.roleDescription ?? null,
    JSON.stringify(task.paths),
    JSON.stringify(task.blockedBy),
    task.phase ?? null,
    task.seat,
    task.requestedProvider ?? null,
    task.requestedProviderInstanceId ?? null,
    task.requestedModel ?? null,
    task.requestedEffort ?? null,
    task.claudeAgentPolicy ? JSON.stringify(task.claudeAgentPolicy) : null,
    JSON.stringify(task.verifyCommands),
    ts,
    ts,
  )
  return task
}

function nextTaskIdSync(db: SqliteDatabase, runId: string): string {
  const rows = db.prepare('SELECT id FROM protocol_tasks WHERE run_id = ?').all(runId) as Row[]
  const max = rows.reduce((highest, row) => {
    const match = /^task-(\d+)$/.exec(String(row.id))
    return match ? Math.max(highest, Number(match[1])) : highest
  }, 0)
  return `task-${max + 1}`
}

function validateTaskDependenciesSync(db: SqliteDatabase, runId: string, taskId: string, blockedBy: string[]): void {
  const tasks = listTasksSync(db, runId)
  const graph = new Map(tasks.map((task) => [task.id, task.blockedBy]))
  graph.set(taskId, blockedBy)
  for (const dependency of blockedBy) {
    if (!graph.has(dependency) || dependency === taskId) {
      throw new Error(`Invalid dependency for ${taskId}: ${dependency} does not identify an existing task`)
    }
  }
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error(`Invalid dependency graph for ${taskId}: cycle detected at ${id}`)
    if (visited.has(id)) return
    visiting.add(id)
    for (const dependency of graph.get(id) ?? []) {
      if (!graph.has(dependency)) {
        throw new Error(`Invalid dependency graph for ${taskId}: ${id} references missing task ${dependency}`)
      }
      visit(dependency)
    }
    visiting.delete(id)
    visited.add(id)
  }
  visit(taskId)
}

/**
 * A terminally unsuccessful prerequisite makes every pending dependent
 * impossible to claim. Fail that downstream chain atomically so the board can
 * synthesize; unlike cancellation, failed tasks remain explicitly releasable
 * by the lead if the prerequisite is later repaired/retried.
 */
function failUnfulfillableDependentsSync(db: SqliteDatabase, runId: string, actorAgentId: string, ts: string): string[] {
  const tasks = listTasksSync(db, runId)
  const statuses = new Map(tasks.map((task) => [task.id, task.status]))
  const failed: string[] = []
  let changed = true
  while (changed) {
    changed = false
    for (const task of tasks) {
      if (['completed', 'failed', 'cancelled'].includes(statuses.get(task.id) ?? task.status)) continue
      const terminalDependency = task.blockedBy.find((dependency) => {
        const status = statuses.get(dependency)
        return status === 'failed' || status === 'cancelled'
      })
      if (!terminalDependency) continue
      const summary = `${task.id} cannot run because dependency ${terminalDependency} did not complete`
      db.prepare("UPDATE protocol_tasks SET status = 'failed', result_summary = ?, result_detail = ?, updated_at = ? WHERE run_id = ? AND id = ?").run(
        summary,
        'Release the failed prerequisite and this task to retry the dependency chain.',
        ts,
        runId,
        task.id,
      )
      if (task.ownerAgentId) {
        db.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'").run(
          ts,
          runId,
          task.ownerAgentId,
          task.id,
        )
        db.prepare(
          "UPDATE protocol_agents SET task_id = NULL, status = CASE WHEN status IN ('working', 'blocked') THEN 'idle' ELSE status END, updated_at = ? WHERE run_id = ? AND id = ? AND task_id = ?",
        ).run(ts, runId, task.ownerAgentId, task.id)
      }
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId,
        agentId: actorAgentId,
        type: 'task.failed',
        taskId: task.id,
        summary,
        payload: { dependencyTaskId: terminalDependency, cascaded: true },
        timestamp: ts,
      })
      statuses.set(task.id, 'failed')
      failed.push(task.id)
      changed = true
    }
  }
  return failed
}

/** Bound high-frequency, low-value live-run telemetry without discarding task,
 * finding, review, or ordinary mailbox evidence. Undelivered status mail is
 * retained; acknowledged status rows and their timeline events keep a recent
 * replay window for diagnostics. */
function pruneLiveNoiseSync(db: SqliteDatabase, runId: string): void {
  db.prepare(
    `
    DELETE FROM protocol_events WHERE rowid IN (
      SELECT rowid FROM protocol_events
      WHERE run_id = ? AND type = 'agent.heartbeat'
      ORDER BY rowid DESC LIMIT -1 OFFSET ?
    )
  `,
  ).run(runId, LIVE_NOISE_WINDOW)
  db.prepare(
    `
    DELETE FROM protocol_events WHERE rowid IN (
      SELECT rowid FROM protocol_events
      WHERE run_id = ? AND type = 'message' AND payload_json LIKE '%"priority":"status"%'
      ORDER BY rowid DESC LIMIT -1 OFFSET ?
    )
  `,
  ).run(runId, LIVE_NOISE_WINDOW)
  db.prepare(
    `
    DELETE FROM protocol_messages WHERE rowid IN (
      SELECT rowid FROM protocol_messages
      WHERE run_id = ? AND delivered_at IS NOT NULL
        AND (kind = 'status' OR priority = 'status')
      ORDER BY rowid DESC LIMIT -1 OFFSET ?
    )
  `,
  ).run(runId, LIVE_NOISE_WINDOW)
}

/** Resolve a `message.to` target ('all', 'lead', a name, or an agent id) to agent ids. */
function resolveRecipientsSync(db: SqliteDatabase, runId: string, fromAgentId: string, to: string | undefined): string[] {
  const agents = listAgentsSync(db, runId)
  const active = agents.filter((agent) => !['done', 'failed', 'stopped'].includes(agent.status))
  const target = (to ?? 'lead').trim().toLowerCase()
  if (target === 'all') {
    return active.filter((agent) => agent.id !== fromAgentId).map((agent) => agent.id)
  }
  if (target === 'lead') {
    return active.filter((agent) => agent.role === 'lead' && agent.id !== fromAgentId).map((agent) => agent.id)
  }
  // Names may be reused after a participant retires. Prefer the newest active
  // exact match so mail reaches the replacement rather than stale history.
  const match = active.findLast((agent) => agent.name.toLowerCase() === target || agent.id.toLowerCase() === target)
  return match && match.id !== fromAgentId ? [match.id] : []
}

/**
 * Respond-to gate (see ProtocolAgentRespondToMode) — mirrors buzz-acp's
 * owner-only/allowlist/anyone/nobody inbound author gate. `owner-only` means
 * only this run's lead; `allowlist` means the lead plus the recipient's own
 * allowlist (owner always implicitly included, same as buzz); unset/`anyone`
 * (today's default) and `nobody` are exactly what they say. Only used for
 * participant-to-participant sends — see appendProtocolEvent's 'message'
 * branch and sendExternalProtocolMessage.
 */
function respondToAllowsSync(db: SqliteDatabase, runId: string, recipientAgentId: string, fromAgentId: string): boolean {
  if (recipientAgentId === fromAgentId) return true
  const row = db.prepare('SELECT respond_to_mode, respond_to_allowlist_json FROM protocol_agents WHERE run_id = ? AND id = ?').get(runId, recipientAgentId) as
    Row | undefined
  const mode = row?.respond_to_mode
  if (!isRespondToMode(mode)) return true // unset — today's default behavior
  if (mode === 'anyone') return true
  if (mode === 'nobody') return false
  const isLead = listAgentsSync(db, runId).find((agent) => agent.id === fromAgentId)?.role === 'lead'
  if (mode === 'owner-only') return isLead
  // allowlist: lead is always implicitly included, matching buzz's "owner is
  // always implicitly included even in allowlist mode".
  if (isLead) return true
  const allowlist = parseJsonArray(row?.respond_to_allowlist_json).map((entry) => entry.toLowerCase())
  const fromAgent = listAgentsSync(db, runId).find((agent) => agent.id === fromAgentId)
  return allowlist.includes(fromAgentId.toLowerCase()) || Boolean(fromAgent && allowlist.includes(fromAgent.name.toLowerCase()))
}

function insertMessageSync(
  db: SqliteDatabase,
  params: {
    runId: string
    fromAgentId: string
    toAgentId: string
    body: string
    ts: string
    kind?: ProtocolMessageKind
    priority?: ProtocolMessagePriority
    replyRequired?: boolean
    correlationId?: string
    inReplyTo?: string
  },
): string {
  const id = randomUUID()
  let correlationId = params.correlationId
  if (params.inReplyTo) {
    const original = db
      .prepare(
        `
      SELECT * FROM protocol_messages
      WHERE id = ? AND run_id = ? AND to_agent_id = ? AND from_agent_id = ?
    `,
      )
      .get(params.inReplyTo, params.runId, params.fromAgentId, params.toAgentId) as Row | undefined
    if (!original) throw new Error(`Reply target not found or not addressed to this participant: ${params.inReplyTo}`)
    correlationId ||= typeof original.correlation_id === 'string' ? original.correlation_id : String(original.id)
    db.prepare('UPDATE protocol_messages SET resolved_at = COALESCE(resolved_at, ?) WHERE id = ?').run(params.ts, params.inReplyTo)
  }
  const kind = params.kind ?? 'request'
  const priority = params.priority ?? (kind === 'status' ? 'status' : 'normal')
  db.prepare(
    `
    INSERT INTO protocol_messages (
      id, run_id, from_agent_id, to_agent_id, body, kind, priority, reply_required,
      correlation_id, in_reply_to, created_at, delivered_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
  `,
  ).run(
    id,
    params.runId,
    params.fromAgentId,
    params.toAgentId,
    params.body,
    kind,
    priority,
    params.replyRequired ? 1 : 0,
    correlationId ?? (params.replyRequired ? id : null),
    params.inReplyTo ?? null,
    params.ts,
  )
  return id
}

/** Event types that always count as "told the team something" for the reply guard, regardless of whether they happened to queue a message. */
const REPLY_GUARD_REPORT_EVENT_TYPES = new Set<AgentProtocolEvent['type']>(['message', 'finding', 'learning', 'handoff', 'review.requested'])

/**
 * Apply one protocol event to the ledger. All state effects (agent status,
 * task lifecycle, claims, locks, mailbox rows) happen in one transaction;
 * newly created undelivered messages are then pushed live (steered into the
 * recipient's running turn) outside the transaction.
 */
/**
 * Events that cannot change anything the run artifacts (phase reports, resume
 * capsule, learning candidates) are built from: telemetry, mail, locks, usage.
 * Rebuilding the artifacts re-reads and re-parses every task, so doing it per
 * heartbeat or finding made the cost of one event grow with the size of the run.
 */
const ARTIFACT_NEUTRAL_EVENTS: ReadonlySet<string> = new Set([
  'agent.heartbeat',
  'finding',
  'learning',
  'usage.observed',
  'message',
  'agent.attempt',
  'lock.requested',
  'lock.granted',
  'lock.denied',
  'lock.released',
  'checkpoint.created',
  'task.child.progress',
])

/** Append an event and return the run's snapshot after it (the events HTTP route answers with it). */
export async function appendProtocolEvent(event: AgentProtocolEvent): Promise<ProtocolRunSnapshot | null> {
  return writeProtocolEvent(event, true)
}

/** Append an event without reading the snapshot back — every in-process caller that ignores the result. */
export async function recordProtocolEvent(event: AgentProtocolEvent, expectedClaimGeneration?: number): Promise<void> {
  await writeProtocolEvent(event, false, expectedClaimGeneration)
}

async function writeProtocolEvent(event: AgentProtocolEvent, wantSnapshot: boolean, expectedClaimGeneration?: number): Promise<ProtocolRunSnapshot | null> {
  const result = await enqueueWrite((db) => {
    const ts = event.timestamp ?? nowIso()
    db.exec('BEGIN IMMEDIATE')
    try {
      if (event.type === 'task.completed' && event.taskId) {
        assertTaskCompletionCurrentSync(db, event.runId, event.agentId, event.taskId, expectedClaimGeneration)
        assertNoReplyObligationsSync(db, event.runId, event.agentId)
      }
      // Progress is descriptive, never an alternate claim primitive. Enforce
      // ownership inside the same transaction that applies the event so a
      // stale or racing participant cannot steal/reopen another agent's task.
      if ((event.type === 'agent.start_work' || event.type === 'agent.blocked') && event.taskId) {
        const taskRow = db.prepare('SELECT status, owner_agent_id FROM protocol_tasks WHERE id = ? AND run_id = ?').get(event.taskId, event.runId) as
          Row | undefined
        if (!taskRow) throw new Error(`Coordinator task not found: ${event.taskId}`)
        if (taskRow.owner_agent_id !== event.agentId) {
          throw new Error(`Cannot report progress for ${event.taskId}: this participant does not own the task`)
        }
        if (['completed', 'failed', 'cancelled'].includes(String(taskRow.status))) {
          throw new Error(`Cannot report progress for ${event.taskId}: the task is already ${taskRow.status}`)
        }
      }
      const priorActorRow = db.prepare('SELECT status FROM protocol_agents WHERE id = ? AND run_id = ?').get(event.agentId, event.runId) as Row | undefined
      const priorActorStatus = typeof priorActorRow?.status === 'string' ? priorActorRow.status : undefined
      // Empty heartbeats renew liveness/leases below; persisting one event per
      // worker every 45 seconds adds no decision evidence and grows the live
      // ledger forever. Descriptive heartbeats remain durable progress.
      if (event.type !== 'agent.heartbeat' || event.summary || event.detail) {
        insertEventSync(db, { ...event, timestamp: ts })
      }
      // Any event this agent produces (heartbeat included) proves it is
      // actively running a turn again, so a pending cancel_requested_at from
      // before that turn started has definitionally been observed and acted
      // on — clear it here rather than requiring a dedicated ack call.
      const priorProgress = parseJsonObject<{ sequence?: number }>(
        (db.prepare('SELECT progress_json FROM protocol_agents WHERE id = ? AND run_id = ?').get(event.agentId, event.runId) as Row | undefined)?.progress_json,
      )
      db.prepare('UPDATE protocol_agents SET last_seen_at = ?, updated_at = ?, cancel_requested_at = NULL, progress_json = ? WHERE id = ? AND run_id = ?').run(
        ts,
        ts,
        JSON.stringify({
          sequence: (priorProgress?.sequence ?? 0) + 1,
          signal: event.type === 'agent.heartbeat' ? 'heartbeat' : 'task_event',
          detail: event.summary?.slice(0, 500),
          observedAt: ts,
        }),
        event.agentId,
        event.runId,
      )
      if (event.type === 'agent.heartbeat') {
        db.prepare(
          `
          UPDATE protocol_locks SET lease_expires_at = ?, updated_at = ?
          WHERE run_id = ? AND agent_id = ? AND status = 'active'
        `,
        ).run(leaseIso(), ts, event.runId, event.agentId)
      }
      const newMessageIds: string[] = []
      const interactiveRun = Boolean(db.prepare('SELECT 1 FROM protocol_interactive_sessions WHERE run_id = ?').get(event.runId))
      const queueLeadStatus = (body: string) => {
        for (const recipient of resolveRecipientsSync(db, event.runId, event.agentId, 'lead')) {
          newMessageIds.push(
            insertMessageSync(db, {
              runId: event.runId,
              fromAgentId: event.agentId,
              toAgentId: recipient,
              body,
              ts,
              kind: interactiveRun ? 'status' : 'review_request',
            }),
          )
        }
      }

      if (event.type === 'agent.heartbeat') {
        if (event.summary || event.detail) {
          queueLeadStatus([`Progress on ${event.taskId ?? 'current work'}: ${event.summary ?? 'heartbeat'}`, event.detail].filter(Boolean).join('\n\n'))
        }
      } else if (event.type === 'agent.ready') {
        setAgentStatusSync(db, event.runId, event.agentId, 'ready', ts)
      } else if (event.type === 'agent.start_work') {
        setAgentStatusSync(db, event.runId, event.agentId, 'working', ts)
        if (event.taskId) {
          db.prepare("UPDATE protocol_tasks SET status = 'in_progress', updated_at = ? WHERE id = ? AND run_id = ? AND owner_agent_id = ?").run(
            ts,
            event.taskId,
            event.runId,
            event.agentId,
          )
        }
        if (priorActorStatus !== 'working' || event.summary || event.detail) {
          queueLeadStatus([`${event.taskId ?? 'Work'} started${event.summary ? `: ${event.summary}` : '.'}`, event.detail].filter(Boolean).join('\n\n'))
        }
      } else if (event.type === 'agent.stop_work') {
        setAgentStatusSync(db, event.runId, event.agentId, 'idle', ts)
        if (priorActorStatus !== 'idle' || event.summary || event.detail) {
          queueLeadStatus(
            [`${event.taskId ?? 'Work'} paused or stopped${event.summary ? `: ${event.summary}` : '.'}`, event.detail].filter(Boolean).join('\n\n'),
          )
        }
      } else if (event.type === 'agent.blocked') {
        setAgentStatusSync(db, event.runId, event.agentId, 'blocked', ts)
        if (event.taskId) {
          db.prepare("UPDATE protocol_tasks SET status = 'blocked', updated_at = ? WHERE id = ? AND run_id = ?").run(ts, event.taskId, event.runId)
        }
        // Blocking is itself a coordination event. Relying on a separate
        // model-authored message can strand the run forever when it is omitted:
        // blocked agents count as active, so neither idle-recovery sweep wakes
        // the lead. Make
        // the state transition reliably actionable and let live delivery wake
        // the lead immediately. Teammates may still message a specific peer
        // when that peer is better placed to resolve the blocker.
        const blocker = [event.summary, event.detail].filter(Boolean).join(' — ') || 'No blocker detail was provided.'
        for (const recipient of resolveRecipientsSync(db, event.runId, event.agentId, 'lead')) {
          newMessageIds.push(
            insertMessageSync(db, {
              runId: event.runId,
              fromAgentId: event.agentId,
              toAgentId: recipient,
              body: `${event.taskId ? `${event.taskId} is blocked` : 'I am blocked'}: ${blocker}\nCoordinate an unblock, reassignment, or failure decision.`,
              ts,
              kind: 'request',
              priority: 'urgent',
            }),
          )
        }
      } else if (event.type === 'agent.unblocked') {
        setAgentStatusSync(db, event.runId, event.agentId, 'working', ts)
        if (event.taskId) {
          db.prepare("UPDATE protocol_tasks SET status = 'in_progress', updated_at = ? WHERE id = ? AND run_id = ?").run(ts, event.taskId, event.runId)
        }
        queueLeadStatus([`${event.taskId ?? 'Work'} resumed${event.summary ? `: ${event.summary}` : '.'}`, event.detail].filter(Boolean).join('\n\n'))
      } else if (event.type === 'task.created') {
        const runRow = db.prepare('SELECT status, lead_agent_id FROM protocol_runs WHERE id = ?').get(event.runId) as Row | undefined
        const reopening = runRow?.status === 'synthesizing' && String(runRow.lead_agent_id ?? 'lead') === event.agentId
        const blockedBy = [...new Set(event.dependsOn ?? [])]
        validateTaskDependenciesSync(db, event.runId, nextTaskIdSync(db, event.runId), blockedBy)
        insertTaskSync(db, event.runId, {
          title: event.title ?? event.summary ?? 'Untitled task',
          prompt: event.detail ?? event.summary ?? 'No prompt provided.',
          paths: event.paths ?? [],
          blockedBy,
          targetRole: reopening ? 'lead' : 'teammate',
        })
        // A lead may discover follow-up work during synthesis, or a terminal
        // event from earlier in this same streamed turn may race ahead of the
        // replacement task. In either case, task creation reopens the board;
        // otherwise handleLeadTurnEnd can mistake this intervention for the
        // synthesis turn and complete a run that still has pending work.
        if (reopening) {
          db.prepare("UPDATE protocol_runs SET status = 'running', updated_at = ? WHERE id = ?").run(ts, event.runId)
          insertEventSync(db, {
            version: AGENT_PROTOCOL_VERSION,
            runId: event.runId,
            agentId: event.agentId,
            type: 'run.status',
            summary: `Run reopened: the lead added ${event.taskId ?? 'follow-up work'} during synthesis`,
            payload: { status: 'running' },
            timestamp: ts,
          })
        }
      } else if (event.type === 'task.planned') {
        const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(event.runId) as Row | undefined
        const run = runRow ? rowToRun(runRow) : null
        const taskRow = event.taskId
          ? (db.prepare('SELECT * FROM protocol_tasks WHERE id = ? AND run_id = ?').get(event.taskId, event.runId) as Row | undefined)
          : undefined
        if (taskRow && run?.requirePlanApproval) {
          const task = rowToTask(taskRow)
          db.prepare("UPDATE protocol_tasks SET status = 'planned', updated_at = ? WHERE id = ? AND run_id = ?").run(ts, task.id, event.runId)
          setAgentStatusSync(db, event.runId, event.agentId, 'idle', ts)
          const body = [
            `${task.id} plan is ready for approval.`,
            event.summary,
            event.detail,
            interactiveRun ? 'Await human review in Teammates.' : 'Lead: approve with `plan.approved` or reject with `plan.rejected`.',
          ]
            .filter(Boolean)
            .join('\n\n')
          for (const recipient of resolveRecipientsSync(db, event.runId, event.agentId, 'lead')) {
            newMessageIds.push(
              insertMessageSync(db, {
                runId: event.runId,
                fromAgentId: event.agentId,
                toAgentId: recipient,
                body,
                ts,
                kind: interactiveRun ? 'status' : 'request',
              }),
            )
          }
        } else if (!event.taskId) {
          const blockedBy = [...new Set(event.dependsOn ?? [])]
          validateTaskDependenciesSync(db, event.runId, nextTaskIdSync(db, event.runId), blockedBy)
          insertTaskSync(db, event.runId, {
            title: event.title ?? event.summary ?? 'Untitled task',
            prompt: event.detail ?? event.summary ?? 'No prompt provided.',
            paths: event.paths ?? [],
            blockedBy,
          })
        }
      } else if (event.type === 'task.claim') {
        const claimed = claimTaskSync(db, event.runId, event.agentId, event.taskId)
        if (!claimed) {
          insertEventSync(db, {
            version: AGENT_PROTOCOL_VERSION,
            runId: event.runId,
            agentId: event.agentId,
            type: 'lock.denied',
            taskId: event.taskId,
            summary: `Claim denied for ${event.taskId ?? 'next task'} (not pending, owned, or blocked by dependencies)`,
            timestamp: ts,
          })
        }
      } else if (event.type === 'task.completed') {
        setAgentStatusSync(db, event.runId, event.agentId, 'idle', ts)
        if (event.taskId) {
          const resultSummary = event.summary?.trim() || `${event.taskId} completed`
          const resultDetail = event.detail?.trim() || null
          const receipt = event.payload?.receipt && typeof event.payload.receipt === 'object' ? event.payload.receipt : undefined
          db.prepare(
            "UPDATE protocol_tasks SET status = 'completed', result_summary = ?, result_detail = ?, receipt_json = COALESCE(?, receipt_json), updated_at = ? WHERE id = ? AND run_id = ?",
          ).run(resultSummary, resultDetail, receipt ? JSON.stringify(receipt) : null, ts, event.taskId, event.runId)
          db.prepare('UPDATE protocol_agents SET task_id = NULL, updated_at = ? WHERE id = ? AND run_id = ? AND task_id = ?').run(
            ts,
            event.agentId,
            event.runId,
            event.taskId,
          )
          db.prepare(
            "UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'",
          ).run(ts, event.runId, event.agentId, event.taskId)
          const unfinished =
            Number(
              (
                db
                  .prepare(
                    `
            SELECT COUNT(*) AS n FROM protocol_tasks
            WHERE run_id = ? AND status NOT IN ('completed', 'failed', 'cancelled')
          `,
                  )
                  .get(event.runId) as Row | undefined
              )?.n,
            ) || 0
          // Intermediate results are actionable supervision input. Wake the
          // lead exactly once with the durable result while other work remains;
          // the all-terminal path instead includes every persisted result in
          // the synthesis prompt and avoids racing an intervention turn.
          if (unfinished > 0 || interactiveRun) {
            for (const recipient of resolveRecipientsSync(db, event.runId, event.agentId, 'lead')) {
              newMessageIds.push(
                insertMessageSync(db, {
                  runId: event.runId,
                  fromAgentId: event.agentId,
                  toAgentId: recipient,
                  body: [
                    `${event.taskId} completed: ${resultSummary}`,
                    resultDetail,
                    (receipt as ProtocolTaskReceipt | undefined)?.requiresIntegration
                      ? 'Dependent tasks require reviewing this result, staging it with coord_integrate_result, and committing the staged changes to the target.'
                      : undefined,
                  ]
                    .filter(Boolean)
                    .join('\n\n'),
                  ts,
                  kind: 'handoff',
                }),
              )
            }
          }
        }
      } else if (event.type === 'task.failed') {
        // A failed task must not pin its locks or its owner: release both so
        // the paths free up immediately and the participant can claim other
        // work. External CLIs outlive a single failed task (idle); internal
        // teammates are retired by the work loop (failed).
        const agentRow = db.prepare('SELECT session_id FROM protocol_agents WHERE run_id = ? AND id = ?').get(event.runId, event.agentId) as Row | undefined
        const isExternal = String(agentRow?.session_id ?? '').startsWith('external:')
        setAgentStatusSync(db, event.runId, event.agentId, isExternal ? 'idle' : 'failed', ts)
        if (event.taskId) {
          const resultSummary = event.summary?.trim() || `${event.taskId} failed`
          const resultDetail = event.detail?.trim() || null
          const receipt = event.payload?.receipt && typeof event.payload.receipt === 'object' ? event.payload.receipt : undefined
          db.prepare(
            "UPDATE protocol_tasks SET status = 'failed', result_summary = ?, result_detail = ?, receipt_json = COALESCE(?, receipt_json), updated_at = ? WHERE id = ? AND run_id = ?",
          ).run(resultSummary, resultDetail, receipt ? JSON.stringify(receipt) : null, ts, event.taskId, event.runId)
          db.prepare(
            "UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'",
          ).run(ts, event.runId, event.agentId, event.taskId)
          db.prepare('UPDATE protocol_agents SET task_id = NULL, updated_at = ? WHERE id = ? AND run_id = ? AND task_id = ?').run(
            ts,
            event.agentId,
            event.runId,
            event.taskId,
          )
          failUnfulfillableDependentsSync(db, event.runId, event.agentId, ts)
          const unfinished =
            Number(
              (
                db
                  .prepare(
                    `
            SELECT COUNT(*) AS n FROM protocol_tasks
            WHERE run_id = ? AND status NOT IN ('completed', 'failed', 'cancelled')
          `,
                  )
                  .get(event.runId) as Row | undefined
              )?.n,
            ) || 0
          if (unfinished > 0 || interactiveRun) {
            for (const recipient of resolveRecipientsSync(db, event.runId, event.agentId, 'lead')) {
              newMessageIds.push(
                insertMessageSync(db, {
                  runId: event.runId,
                  fromAgentId: event.agentId,
                  toAgentId: recipient,
                  body: [`${event.taskId} failed: ${resultSummary}`, resultDetail, 'Review dependencies and reassign, replace, or accept the failure.']
                    .filter(Boolean)
                    .join('\n\n'),
                  ts,
                  kind: 'handoff',
                  priority: 'urgent',
                }),
              )
            }
          }
        }
      } else if (event.type === 'task.released' && event.taskId) {
        const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(event.runId, event.taskId) as Row | undefined
        const task = taskRow ? rowToTask(taskRow) : null
        if (task && !['completed', 'cancelled'].includes(task.status)) {
          db.prepare(
            "UPDATE protocol_tasks SET status = 'pending', owner_agent_id = NULL, result_summary = NULL, result_detail = NULL, updated_at = ? WHERE run_id = ? AND id = ?",
          ).run(ts, event.runId, task.id)
          if (task.ownerAgentId) {
            db.prepare(
              "UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status = 'active'",
            ).run(ts, event.runId, task.ownerAgentId, task.id)
            db.prepare(
              "UPDATE protocol_agents SET task_id = NULL, status = CASE WHEN status IN ('working', 'blocked') THEN 'idle' ELSE status END, updated_at = ? WHERE run_id = ? AND id = ? AND task_id = ?",
            ).run(ts, event.runId, task.ownerAgentId, task.id)
          }
          const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(event.runId) as Row | undefined
          if (runRow?.status === 'synthesizing') {
            db.prepare("UPDATE protocol_runs SET status = 'running', updated_at = ? WHERE id = ?").run(ts, event.runId)
            insertEventSync(db, {
              version: AGENT_PROTOCOL_VERSION,
              runId: event.runId,
              agentId: event.agentId,
              type: 'run.status',
              summary: `Run reopened: ${task.id} was requeued for another attempt`,
              payload: { status: 'running' },
              timestamp: ts,
            })
          }
        }
      } else if (event.type === 'lock.requested' && event.paths && event.paths.length > 0) {
        for (const requested of event.paths) {
          acquireLockSync(db, {
            runId: event.runId,
            agentId: event.agentId,
            taskId: event.taskId,
            path: requested,
            mode: 'write',
          })
        }
      } else if (event.type === 'lock.released' && event.lockId) {
        db.prepare('UPDATE protocol_locks SET status = ?, updated_at = ? WHERE id = ? AND run_id = ? AND agent_id = ?').run(
          'released',
          ts,
          event.lockId,
          event.runId,
          event.agentId,
        )
      } else if (event.type === 'message') {
        const body = [event.summary, event.detail].filter(Boolean).join(' — ') || '(empty message)'
        const messageKind = typeof event.payload?.kind === 'string' ? (event.payload.kind as ProtocolMessageKind) : 'request'
        const messagePriority = typeof event.payload?.priority === 'string' ? (event.payload.priority as ProtocolMessagePriority) : undefined
        const resolvedRecipients = resolveRecipientsSync(db, event.runId, event.agentId, event.to)
        const target = (event.to ?? 'lead').trim()
        // Respond-to gating (see ProtocolAgentRespondToMode) applies only to
        // participant-to-participant sends, not the coordinator-authored
        // system messages elsewhere in this function (cancel notices, blocked
        // alerts, plan reviews, ...) — those always reach their target.
        const recipients = resolvedRecipients.filter((recipientId) => respondToAllowsSync(db, event.runId, recipientId, event.agentId))
        const gatedOut = resolvedRecipients.filter((id) => !recipients.includes(id))
        if (recipients.length === 0 && target.toLowerCase() !== 'all') {
          // A typo'd or stale teammate name must not vanish a message with no
          // trace — tell the sender delivery failed instead of silently
          // dropping it (the external send path already throws on this).
          const reason =
            gatedOut.length > 0
              ? `${target} is not accepting messages from you right now (respond-to gate)`
              : `no teammate named "${target}" in this run. Check the roster and resend`
          newMessageIds.push(
            insertMessageSync(db, {
              runId: event.runId,
              fromAgentId: 'coordinator',
              toAgentId: event.agentId,
              body: `Delivery failed: ${reason}.`,
              ts,
              kind: 'status',
            }),
          )
        }
        for (const recipient of recipients) {
          newMessageIds.push(
            insertMessageSync(db, {
              runId: event.runId,
              fromAgentId: event.agentId,
              toAgentId: recipient,
              body,
              ts,
              kind: messageKind,
              priority: messagePriority,
              replyRequired: event.payload?.replyRequired === true,
              correlationId: typeof event.payload?.correlationId === 'string' ? event.payload.correlationId : undefined,
              inReplyTo: typeof event.payload?.inReplyTo === 'string' ? event.payload.inReplyTo : undefined,
            }),
          )
        }
      } else if (event.type === 'plan.approved' || event.type === 'plan.rejected') {
        const taskRow = event.taskId
          ? (db.prepare('SELECT * FROM protocol_tasks WHERE id = ? AND run_id = ?').get(event.taskId, event.runId) as Row | undefined)
          : undefined
        const task = taskRow ? rowToTask(taskRow) : null
        if (task?.ownerAgentId) {
          db.prepare('UPDATE protocol_tasks SET status = ?, updated_at = ? WHERE id = ? AND run_id = ?').run('claimed', ts, task.id, event.runId)
          setAgentStatusSync(db, event.runId, task.ownerAgentId, 'idle', ts)
          const body =
            event.type === 'plan.approved'
              ? [`${task.id} plan approved. Begin implementation now.`, event.summary, event.detail].filter(Boolean).join('\n\n')
              : [`${task.id} plan rejected. Revise the plan before editing.`, event.summary, event.detail].filter(Boolean).join('\n\n')
          newMessageIds.push(
            insertMessageSync(db, {
              runId: event.runId,
              fromAgentId: event.agentId,
              toAgentId: task.ownerAgentId,
              body,
              ts,
            }),
          )
        }
      } else if (event.type === 'shutdown.requested') {
        setAgentStatusSync(db, event.runId, event.agentId, 'stopped', ts)
      }

      // Reply guard bookkeeping: this event counted as "telling the team
      // something" if it's an explicit report type, or if it queued at least
      // one message to the lead above (a heartbeat/start_work/stop_work with
      // real content, a blocked report, a submitted plan, ...). A bare
      // content-less heartbeat does neither and correctly does not count.
      if (REPLY_GUARD_REPORT_EVENT_TYPES.has(event.type) || newMessageIds.length > 0) {
        db.prepare('UPDATE protocol_agents SET last_report_at = ? WHERE id = ? AND run_id = ?').run(ts, event.agentId, event.runId)
      }

      if (newMessageIds.length > 0 || event.type === 'agent.heartbeat' || event.type === 'message') pruneLiveNoiseSync(db, event.runId)
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(ts, event.runId)
      if (!ARTIFACT_NEUTRAL_EVENTS.has(event.type)) refreshRunArtifactsSync(db, event.runId)
      db.exec('COMMIT')
      const runStatus = (db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(event.runId) as Row | undefined)?.status
      return {
        snapshot: wantSnapshot ? readSnapshotSync(db, event.runId) : null,
        runStatus: runStatus === undefined ? undefined : String(runStatus),
        newMessageIds,
      }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(event.runId)
  if (result.newMessageIds.length > 0) {
    void deliverMessagesLive(event.runId, result.newMessageIds).catch(() => {})
  }
  if ((event.type === 'task.created' || event.type === 'task.released') && result.runStatus === 'running') {
    const controller = controllers.get(event.runId)
    if (controller?.synthesisStarted) {
      controller.synthesisStarted = false
      controller.synthesisFindingFloorRowid = 0
    }
  }
  if (event.type === 'task.released') {
    void sweepIdleTeammates(event.runId).catch(() => {})
  }
  // Terminal task events can arrive from outside the work loop (board's
  // manual task repair, API posts) — they may have just finished the board.
  if (event.type === 'task.completed' || event.type === 'task.failed') {
    const controller = controllers.get(event.runId)
    if (controller) void maybeStartSynthesis(controller).catch(() => {})
  }
  return result.snapshot
}

// ---------------------------------------------------------------------------
// Mailbox delivery: steer live turns; anything undelivered rides the
// recipient's next dispatched turn (marked delivered at dispatch).

// Initial insert delivery, the mailbox sweep, and pending-session realization
// can race in the same process. Only one may steer a given durable message at
// a time; otherwise a slow successful steer can be duplicated before it gets
// a chance to stamp delivered_at. External participants are pull-based, so
// their cross-process durability remains in SQLite rather than this set.
declare global {
  // eslint-disable-next-line no-var
  var __brumbyCoordinatorLiveDeliveryInFlight: Set<string> | undefined
  // eslint-disable-next-line no-var
  var __brumbyCoordinatorInboxDispatchInFlight: Set<string> | undefined
}

const liveDeliveryInFlight = globalThis.__brumbyCoordinatorLiveDeliveryInFlight ?? (globalThis.__brumbyCoordinatorLiveDeliveryInFlight = new Set<string>())
const inboxDispatchInFlight = globalThis.__brumbyCoordinatorInboxDispatchInFlight ?? (globalThis.__brumbyCoordinatorInboxDispatchInFlight = new Set<string>())

async function deliverMessagesLive(runId: string, messageIds: string[]): Promise<void> {
  const db = await getDatabase()
  const agents = listAgentsSync(db, runId)
  const agentsById = new Map(agents.map((agent) => [agent.id, agent]))
  const controller = controllers.get(runId)
  const wake = new Set<string>()
  const wakeMessages = new Map<string, string[]>()
  const supervisionWake = new Set<string>()
  for (const [index, id] of messageIds.entries()) {
    // Each message is several synchronous queries; a large batch must not
    // hold the event loop (in the TUI, the render thread) in one piece.
    if (index > 0 && index % DELIVERY_YIELD_EVERY === 0) await new Promise((resolve) => setImmediate(resolve))
    // A new provider turn already contains this message in its preamble. Do
    // not also steer it into that turn while startup is awaiting acceptance.
    if (liveDeliveryInFlight.has(id) || inboxDispatchInFlight.has(id)) continue
    liveDeliveryInFlight.add(id)
    try {
      const row = db.prepare('SELECT * FROM protocol_messages WHERE id = ?').get(id) as Row | undefined
      if (!row) continue
      const message = rowToMessage(row)
      if (message.deliveredAt) continue
      // Interactive delivery owns a durable batch until its stream settles.
      // Never race it with steering or consume its mail through another turn.
      const reserved = db.prepare('SELECT message_ids FROM protocol_chat_delivery WHERE run_id = ? AND agent_id = ?').get(runId, message.toAgentId) as
        Row | undefined
      if (reserved && parseJsonArray(reserved.message_ids).includes(id)) continue
      if (
        db
          .prepare('SELECT 1 FROM protocol_interactive_sessions WHERE run_id = ? AND session_id = ?')
          .get(runId, agentsById.get(message.toAgentId)?.sessionId ?? '')
      )
        continue
      const recipient = agentsById.get(message.toAgentId)
      if (!recipient) continue
      const sessionId = controller?.sessionIds.get(recipient.id) ?? recipient.sessionId
      const text = formatProtocolMailboxMessage(message, agentsById.get(message.fromAgentId)?.name ?? message.fromAgentId)
      // External MCP participants do not have a native provider session for the
      // coordinator to steer. Their mailbox stays queued until coord_read_inbox
      // acknowledges it in that CLI's bridge process.
      const delivered = sessionId.startsWith('external:')
        ? false
        : await steerRunningSession(sessionId, text, undefined, recipient)
            .then((result) => result.delivered)
            .catch(() => false)
      if (delivered) {
        await enqueueWrite((tx) => {
          tx.prepare('UPDATE protocol_messages SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL').run(nowIso(), id)
        })
      } else if (controller && (controller.mailWakes?.get(id) ?? 0) >= MAX_MAIL_WAKES) {
        // Still unread after the turns it already bought: it rides whatever
        // turn the recipient gets next, and wakes it for nothing more.
      } else {
        wake.add(recipient.id)
        wakeMessages.set(recipient.id, [...(wakeMessages.get(recipient.id) ?? []), id])
        if (message.kind === 'handoff' || message.kind === 'review_request' || message.kind === 'review_result') {
          supervisionWake.add(recipient.id)
        }
      }
    } finally {
      liveDeliveryInFlight.delete(id)
    }
  }
  // A message WAKES an idle recipient (doc: a message from the lead or another
  // teammate wakes a teammate) — dispatch a turn that carries the inbox.
  // Without this, mail to an agent between turns is a dead letter until the
  // work loop happens to re-dispatch it, and a blocked teammate never hears
  // the advice that would unblock it.
  if (!controller || controller.stopped) return
  for (const agentId of wake) {
    if (controller.turnInFlight.has(agentId)) continue
    const recipient = agentsById.get(agentId)
    if (!recipient || recipient.status === 'stopped' || recipient.status === 'failed') continue
    controller.mailWakes ??= new Map()
    for (const id of wakeMessages.get(agentId) ?? []) controller.mailWakes.set(id, (controller.mailWakes.get(id) ?? 0) + 1)
    if (recipient.role === 'lead') {
      void dispatchLeadIntervention(controller, { supervision: supervisionWake.has(agentId) })
    } else {
      // Fresh advice deserves fresh patience: reset the stall counter so the
      // woken teammate gets its continuation nudge again.
      for (const key of [...controller.nudges.keys()]) {
        if (key.startsWith(`${agentId}:`)) controller.nudges.delete(key)
      }
      void dispatchTeammateWork(controller, agentId)
    }
  }
}

async function deliverQueuedMessagesForAgent(runId: string, agentId: string): Promise<void> {
  const db = await getDatabase()
  const rows = db
    .prepare(
      `
    SELECT id FROM protocol_messages
    WHERE run_id = ? AND to_agent_id = ? AND delivered_at IS NULL
    ORDER BY created_at ASC
  `,
    )
    .all(runId, agentId) as Row[]
  if (rows.length > 0) {
    await deliverMessagesLive(
      runId,
      rows.map((row) => String(row.id)),
    )
  }
}

/**
 * A message nobody has answered gets exactly one fresh, visible nudge: a
 * reminder to the original recipient plus a status ping to the run's lead.
 * `escalated_at` is stamped up front so a message is only ever escalated
 * once — this is a safety net for mail that was handed off (delivered) but
 * never actually acted on (recipient crashed, forgot, or its CLI process
 * was compacted before it replied), not a repeating nag loop.
 */
async function escalateStaleReplyRequiredMessages(runId: string): Promise<string[]> {
  const cutoff = new Date(Date.now() - REPLY_ESCALATION_MS).toISOString()
  const newMessageIds: string[] = []
  const staleRows = (db: SqliteDatabase) =>
    db
      .prepare(
        `
      SELECT * FROM protocol_messages
      WHERE run_id = ? AND reply_required = 1 AND resolved_at IS NULL
        AND escalated_at IS NULL AND delivered_at IS NOT NULL AND created_at < ?
    `,
      )
      .all(runId, cutoff) as Row[]
  // Asked first without a write: this runs for every active run on every sweep.
  if (staleRows(await getDatabase()).length === 0) return newMessageIds
  await enqueueWrite((db) => {
    const stale = staleRows(db)
    if (stale.length === 0) return
    const agents = listAgentsSync(db, runId)
    const agentsById = new Map(agents.map((agent) => [agent.id, agent]))
    const lead = agents.find((agent) => agent.role === 'lead')
    const ts = nowIso()
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of stale) {
        const message = rowToMessage(row)
        db.prepare('UPDATE protocol_messages SET escalated_at = ? WHERE id = ?').run(ts, message.id)
        const recipient = agentsById.get(message.toAgentId)
        if (!recipient) continue
        newMessageIds.push(
          insertMessageSync(db, {
            runId,
            fromAgentId: 'coordinator',
            toAgentId: recipient.id,
            body: `Reminder: reply required — you have not answered "${message.body.slice(0, 160)}" (sent ${message.createdAt}).`,
            ts,
            kind: 'request',
            priority: 'urgent',
            correlationId: message.correlationId ?? message.id,
          }),
        )
        if (lead && lead.id !== recipient.id) {
          const fromName = agentsById.get(message.fromAgentId)?.name ?? 'a teammate'
          newMessageIds.push(
            insertMessageSync(db, {
              runId,
              fromAgentId: 'coordinator',
              toAgentId: lead.id,
              body: `${recipient.name} has not replied to a reply-required message from ${fromName} in over ${Math.round(REPLY_ESCALATION_MS / 60_000)}m.`,
              ts,
              kind: 'status',
            }),
          )
        }
      }
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  if (newMessageIds.length > 0) notifyRunChanged(runId)
  return newMessageIds
}

/**
 * Self-healing task assignment: reunite an idle teammate with claimable work
 * the moment there is any, independent of whether its own turn-end happened
 * to run the self-claim check at the right moment. When NOBODY can claim
 * anything and the whole team has gone idle with unfinished work on the
 * board, force a bounded lead intervention — this is exactly the "lead
 * should be coordinating as tasks complete" gap: `dispatchLeadIntervention`
 * shares one small MAX_LEAD_INTERVENTIONS budget across every stall/plan
 * wake in the run, so a run with a few earlier nudges could exhaust it long
 * before the last teammate finishes, leaving the lead permanently unreachable
 * even though real work remains. `force` draws from the separate
 * MAX_FORCED_INTERVENTIONS budget so this can't happen; once that is also
 * spent, the remaining tasks are auto-failed so the run still reaches
 * synthesis instead of hanging forever with everyone idle.
 */
async function sweepIdleTeammates(runId: string): Promise<void> {
  const controller = controllers.get(runId)
  if (!controller || controller.stopped || controller.synthesisStarted) return
  const db = await getDatabase()
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  if (!runRow) return
  const run = rowToRun(runRow)
  if (run.status !== 'running' || budgetExceededReasonSync(db, run)) return
  const agents = listAgentsSync(db, runId)
  let claimedAny = false
  for (const agent of agents) {
    if (agent.role !== 'teammate' || agent.taskId || controller.turnInFlight.has(agent.id)) continue
    // Cooperative and external participants own their turns and claims. A
    // server-managed lead does not grant control of every session in its room.
    if (!controller.sessionIds.has(agent.id)) continue
    if (agent.status !== 'done' && agent.status !== 'idle' && agent.status !== 'ready') continue
    const claimed = await enqueueWrite((tx) => {
      if (agent.status === 'done' && controller.sessionIds.has(agent.id)) {
        tx.prepare("UPDATE protocol_agents SET status = 'idle' WHERE run_id = ? AND id = ? AND status = 'done' AND task_id IS NULL").run(runId, agent.id)
      }
      return claimTaskSync(tx, runId, agent.id)
    })
    if (claimed) {
      claimedAny = true
      void dispatchTeammateWork(controller, agent.id)
    }
  }
  if (claimedAny) return
  if (await staffMissingPinnedLane(controller)) return

  const tasks = listTasksSync(db, runId)
  const unfinished = tasks.filter((task) => !['completed', 'failed', 'cancelled'].includes(task.status))
  if (!unfinished.length || controller.interactiveLeadId) return
  const tasksById = new Map(tasks.map((task) => [task.id, task]))
  if (unfinished.some((task) => taskDepsCompleted(task, tasksById) && dependencyIntegrationBlockerSync(db, task, tasksById))) return
  // Waiting for approval, cooldown or execution reconciliation is not a stall.
  if (
    run.phaseReports.some((phase) => phase.status === 'awaiting_approval') ||
    unfinished.some(
      (task) => task.status === 'planned' || task.status === 'blocked' || task.receipt?.needsDecision?.some((decision) => decision.status === 'open'),
    )
  )
    return
  if (
    listAgentsSync(db, runId).some(
      (agent) =>
        controller.turnInFlight.has(agent.id) ||
        getRunningSessionInfo(agent.sessionId, agent).running ||
        unresolvedExecutionAttempt(db, runId, agent.id) ||
        (agent.taskId && readProviderCooldown(db, agent.provider, agent.providerInstanceId ?? agent.provider)?.active) ||
        (agent.sessionId.startsWith('external:') && agent.taskId && Date.now() - Date.parse(agent.lastSeenAt ?? agent.updatedAt) < EXTERNAL_AGENT_STALE_MS) ||
        (agent.role === 'teammate' && (agent.status === 'working' || agent.status === 'blocked')),
    )
  )
    return

  if (controller.forcedInterventionsUsed < MAX_FORCED_INTERVENTIONS) {
    await dispatchLeadIntervention(controller, { force: true }).catch(() => {})
    return
  }
  for (const task of unfinished) {
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: task.ownerAgentId ?? 'coordinator',
      type: 'task.failed',
      taskId: task.id,
      summary: `${task.id} auto-failed: the whole team went idle with unfinished work and the lead intervention budget is exhausted`,
    }).catch(() => {})
  }
  await maybeStartSynthesis(controller).catch(() => {})
}

function idleTeammateCanRetireSync(db: SqliteDatabase, controller: RunController, agent: ProtocolAgent): boolean {
  const runId = controller.runId
  if (
    agent.role !== 'teammate' ||
    !['idle', 'ready', 'done'].includes(agent.status) ||
    agent.taskId ||
    controller.sessionIds.get(agent.id) !== agent.sessionId ||
    controller.turnInFlight.has(agent.id) ||
    getRunningSessionInfo(agent.sessionId, agent).running ||
    unresolvedExecutionAttempt(db, runId, agent.id) ||
    readPendingTurnPermissions(agent.sessionId, agent.provider).length ||
    readPendingTurnPrompts(agent.sessionId, agent.provider).length
  )
    return false
  if (db.prepare('SELECT 1 FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(runId, agent.id)) return false
  if (
    db
      .prepare(
        `SELECT 1 FROM protocol_messages WHERE run_id = ? AND to_agent_id = ?
    AND ((delivered_at IS NULL AND kind NOT IN ('status', 'status_summary')) OR (reply_required = 1 AND resolved_at IS NULL))
    LIMIT 1`,
      )
      .get(runId, agent.id)
  )
    return false
  if (
    db
      .prepare(
        `SELECT 1 FROM protocol_locks WHERE run_id = ? AND agent_id = ?
    AND status = 'active' AND lease_expires_at > ? LIMIT 1`,
      )
      .get(runId, agent.id, nowIso())
  )
    return false
  try {
    assertNoPendingBackgroundSync(db, runId, agent.id)
  } catch {
    return false
  }
  return true
}

function retireIdleTeammateSync(db: SqliteDatabase, controller: RunController, expected: ProtocolAgent): void {
  const row = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(controller.runId, expected.id) as Row | undefined
  if (!row || row.session_id !== expected.sessionId || !idleTeammateCanRetireSync(db, controller, rowToAgent(row))) {
    throw new Error('The idle teammate changed during staffing')
  }
  setAgentStatusSync(db, controller.runId, expected.id, 'stopped', nowIso())
  db.prepare('DELETE FROM protocol_participant_tokens WHERE run_id = ? AND agent_id = ?').run(controller.runId, expected.id)
  insertEventSync(db, {
    version: AGENT_PROTOCOL_VERSION,
    runId: controller.runId,
    agentId: expected.id,
    type: 'learning',
    summary: `${expected.name} freed a teammate slot. Its session, checkout, and results are retained.`,
  })
}

/** Staff one ready provider pin that the current roster cannot execute. */
async function staffMissingPinnedLane(controller: RunController): Promise<boolean> {
  if (!controller.executionStarted) return false
  const runId = controller.runId
  const db = await getDatabase()
  if (
    !db
      .prepare(
        `SELECT 1 FROM protocol_tasks WHERE run_id = ? AND status = 'pending'
    AND (requested_provider IS NOT NULL OR blocked_by_json != '[]') AND COALESCE(target_role, 'teammate') != 'lead'
    AND COALESCE(seat, 'executor') != 'director' LIMIT 1`,
      )
      .get(runId)
  )
    return false
  return serializeAutomaticDelegation(runId, async () => {
    const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
    if (!runRow || controller.stopped || controllers.get(runId) !== controller) return false
    const run = rowToRun(runRow)
    if (run.status !== 'running' || foreignInteractiveHostSync(db, runId) || budgetExceededReasonSync(db, run)) return false
    const roster = listAgentsSync(db, runId)
    const active = roster.filter((agent) => !['failed', 'stopped'].includes(agent.status))
    const workers = active.filter((agent) => agent.role === 'teammate')
    const lead = active.find((agent) => agent.role === 'lead')
    const tasks = listTasksSync(db, runId)
    const tasksById = new Map(tasks.map((task) => [task.id, task]))
    const locks = activeRunLocksSync(db, runId)
    const integrations: DependencyCheckCache = new Map()
    const ready = tasks.filter(
      (task) =>
        task.status === 'pending' &&
        !task.ownerAgentId &&
        task.targetRole !== 'lead' &&
        task.seat !== 'director' &&
        taskDepsCompleted(task, tasksById) &&
        !dependencyIntegrationBlockerSync(db, task, tasksById, undefined, integrations) &&
        !findTaskLockConflict(task, locks, ''),
    )
    const missing = ready.filter(
      (task) =>
        (task.requestedProvider || integrationDependencies(task, tasksById).length) &&
        !workers.some((agent) => taskEligibleForClaim(db, task, tasksById, agent, active, integrations)),
    )
    if (!missing.length) return false
    const retire =
      active.length < run.maxAgents
        ? undefined
        : workers.find(
            (agent) =>
              !ready.some((task) => task.requestedProvider && taskEligibleForClaim(db, task, tasksById, agent, active, integrations)) &&
              idleTeammateCanRetireSync(db, controller, agent),
          )
    if (active.length >= run.maxAgents && !retire) return true
    const name = availableTeammateName(roster, controller.sessionIds)
    if (!name) return true
    controller.pinnedStaffingRetryAt ??= new Map()
    const retryAt = controller.pinnedStaffingRetryAt
    for (const [id, until] of retryAt) if (until <= Date.now()) retryAt.delete(id)
    for (const task of missing) {
      const provider = task.requestedProvider ?? retire?.provider ?? lead?.provider ?? controller.provider
      const instance =
        task.requestedProviderInstanceId ??
        (retire?.provider === provider ? retire.providerInstanceId : lead?.provider === provider ? lead.providerInstanceId : undefined) ??
        provider
      if (retryAt.has(instance) || readProviderCooldown(db, provider, instance)?.active) continue
      const agentId = `agent-${Math.max(0, ...roster.map((agent) => Number(/^agent-(\d+)$/.exec(agent.id)?.[1]) || 0)) + 1}`
      const spawned = await spawnTeammateSession(controller, name, agentId, provider, false, instance, { taskId: task.id, retire })
      if (spawned.ok) {
        notifyRunChanged(runId)
        void dispatchTeammateWork(controller, agentId)
      } else {
        retryAt.set(instance, Date.now() + 30_000)
      }
      break
    }
    return true
  })
}

const TEAM_IDLE_PING_PREFIX = 'Team idle:'
const TEAM_IDLE_PING_COOLDOWN_MS = 2 * 60_000
/**
 * Claiming a task is itself an async round-trip (join → ready → claim), and
 * this check runs on the 5s mailbox sweep — without a grace window, a team
 * that just reached `ready` reads as "idle with unfinished work" and gets
 * pinged before it has had a realistic chance to claim anything.
 */
const TEAM_IDLE_GRACE_MS = Math.max(0, Number(process.env.BRUMBY_COORD_TEAM_IDLE_GRACE_MS) || 20_000)
const SUPERVISION_PING_PREFIX = 'Supervision checkpoint:'

/**
 * Whether a reminder of this kind was sent since `cutoff`, or is still waiting to be read. The
 * second half is for a run this process does not host: nothing here can wake its lead, and a run
 * abandoned mid-task was sent one every 90 seconds for months (19,884 unread in one ledger).
 */
function leadAlreadyPinged(db: SqliteDatabase, runId: string, leadId: string, prefix: string, cutoff: string): boolean {
  return Boolean(
    db
      .prepare(
        `
    SELECT 1 FROM protocol_messages
    WHERE run_id = ? AND to_agent_id = ? AND from_agent_id = 'coordinator' AND body LIKE ?
      AND (created_at > ? OR (? AND delivered_at IS NULL))
    LIMIT 1
  `,
      )
      .get(runId, leadId, `${prefix}%`, cutoff, controllers.has(runId) ? 0 : 1),
  )
}

/**
 * sweepIdleTeammates only reaches internal (in-process) teammates — it needs
 * a live RunController to dispatch a turn. External CLI participants are
 * pull-based: their worker loop only wakes for a new provider tick when
 * `coord_wait`'s actionable digest shows inbox mail, a claimable task, or a
 * plan to review (`shouldTick` in bin/brumby-coord-worker.mjs). If the
 * whole external team finishes and nobody happens to message the lead about
 * it (nothing in the protocol requires that — it's model discretion), the
 * lead's own digest stays quiet forever and its worker never ticks again,
 * even though the lead is the one who's supposed to notice, reassign, or
 * finalize. This is the run-agnostic half of the fix: purely DB-driven (no
 * controller needed), so it covers external and internal runs alike. A
 * cooldown avoids re-pinging every sweep tick while the lead catches up.
 */
async function pingLeadIfTeamIdle(runId: string): Promise<void> {
  const db = await getDatabase()
  if (!db.prepare("SELECT 1 FROM protocol_runs WHERE id = ? AND status = 'running'").get(runId)) return
  const agents = listAgentsSync(db, runId)
  const lead = agents.find((agent) => agent.role === 'lead')
  if (!lead) return
  const teammates = agents.filter((agent) => agent.role === 'teammate')
  if (teammates.length === 0) return
  const anyActive = teammates.some((agent) => Boolean(agent.taskId) || agent.status === 'working' || agent.status === 'blocked')
  if (anyActive) return
  const mostRecentActivity = Math.max(...teammates.map((agent) => Date.parse(agent.lastSeenAt ?? agent.updatedAt) || 0))
  if (Date.now() - mostRecentActivity < TEAM_IDLE_GRACE_MS) return
  const tasks = listTasksSync(db, runId)
  const unfinished = tasks.filter((task) => !['completed', 'failed', 'cancelled'].includes(task.status))
  if (unfinished.length === 0) return
  const cutoff = new Date(Date.now() - TEAM_IDLE_PING_COOLDOWN_MS).toISOString()
  if (leadAlreadyPinged(db, runId, lead.id, TEAM_IDLE_PING_PREFIX, cutoff)) return
  const previewLimit = 8
  const summary = unfinished
    .slice(0, previewLimit)
    .map((task) => `${task.id} "${task.title.slice(0, 80)}" (${task.status})`)
    .join(', ')
  const more = unfinished.length > previewLimit ? ` and ${unfinished.length - previewLimit} more` : ''
  const messageId = await enqueueWrite((tx) =>
    insertMessageSync(tx, {
      runId,
      fromAgentId: 'coordinator',
      toAgentId: lead.id,
      body: `${TEAM_IDLE_PING_PREFIX} the whole team is idle with ${unfinished.length} unfinished task${unfinished.length === 1 ? '' : 's'} (${summary}${more}). Inspect status and unblock or route work as appropriate.`,
      ts: nowIso(),
      kind: 'request',
      priority: 'urgent',
    }),
  )
  notifyRunChanged(runId)
  await deliverMessagesLive(runId, [messageId]).catch(() => {})
}

/**
 * Keep a long-running lead informed even when every teammate is healthy and no
 * blocker/mailbox event would otherwise wake it. The checkpoint is durable,
 * rate-limited, and only exists while owned work is active. Internal leads get
 * a budget-free supervision turn; external lead workers wake through the same
 * event/inbox path and receive the latest authoritative snapshot.
 */
async function checkpointLeadSupervision(runId: string): Promise<void> {
  const db = await getDatabase()
  // Interactive readers already observe live state; a healthy checkpoint must
  // not spend a lead turn or consume the user's continuation allowance.
  if (db.prepare('SELECT 1 FROM protocol_interactive_sessions WHERE run_id = ?').get(runId)) return
  if (!db.prepare("SELECT 1 FROM protocol_runs WHERE id = ? AND status = 'running'").get(runId)) return
  const agents = listAgentsSync(db, runId)
  const lead = agents.find((agent) => agent.role === 'lead')
  if (!lead) return
  const teammates = agents.filter((agent) => agent.role === 'teammate')
  const active = teammates.filter(
    (agent) => Boolean(agent.taskId) || agent.status === 'working' || agent.status === 'blocked' || controllers.get(runId)?.turnInFlight.has(agent.id) === true,
  )
  if (active.length === 0) return
  const tasks = listTasksSync(db, runId)
  if (!tasks.some((task) => !['completed', 'failed', 'cancelled'].includes(task.status))) return
  const cutoff = new Date(Date.now() - SUPERVISION_CHECKPOINT_MS).toISOString()
  // A newly claimed lane has had no opportunity to make progress. In-process
  // leads already receive blockers and handoffs independently of checkpoints.
  if (controllers.has(runId) && !tasks.some((task) => task.updatedAt <= cutoff && active.some((agent) => agent.taskId === task.id))) return
  if (leadAlreadyPinged(db, runId, lead.id, SUPERVISION_PING_PREFIX, cutoff)) return
  const summary = active
    .map((agent) => {
      const task = agent.taskId ? ` on ${agent.taskId}` : ''
      const turn = controllers.get(runId)?.turnInFlight.has(agent.id) ? ', turn active' : ''
      return `${agent.name}: ${agent.status}${task}${turn}, last update ${agent.lastSeenAt ?? agent.updatedAt}`
    })
    .join('; ')
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId,
    agentId: 'coordinator',
    type: 'message',
    to: lead.id,
    summary: `${SUPERVISION_PING_PREFIX} ${summary}. Review current status; leave healthy work running, and unblock or reassign only where the board requires it.`,
    payload: { kind: 'review_request', priority: 'normal' },
  })
}

/**
 * The mailbox's only durability guarantee: every active run gets retried
 * delivery attempts and reply-required escalation for its whole lifetime,
 * independent of whether the original insert's fire-and-forget delivery
 * succeeded. Cheap when idle (one indexed query per run, no active runs is
 * one query total) so it just runs for the life of the process. Also drives
 * pingLeadIfTeamIdle and sweepIdleTeammates — same interval, same "keep
 * trying for the run's whole lifetime" guarantee, for task assignment
 * instead of message delivery.
 */
async function sweepMailboxes(): Promise<void> {
  await flushProviderCooldownDispatches()
  const db = await getDatabase()
  const runs = db
    .prepare(
      `
    SELECT id FROM protocol_runs WHERE status IN ('planning', 'running', 'synthesizing', 'blocked')
  `,
    )
    .all() as Row[]
  for (const row of runs) {
    const runId = String(row.id)
    if (foreignInteractiveHostSync(db, runId)) continue
    // Mail to an external participant waits for its coord_read_inbox: there is
    // no session to steer, and only this run's controller could wake it. A run
    // this process does not host would walk every such message for nothing —
    // thousands on a long-lived ledger, synchronously, on the TUI's render
    // thread every sweep.
    const undelivered = (
      controllers.has(runId)
        ? db.prepare('SELECT id FROM protocol_messages WHERE run_id = ? AND delivered_at IS NULL')
        : db.prepare(`
          SELECT m.id FROM protocol_messages m
          JOIN protocol_agents a ON a.run_id = m.run_id AND a.id = m.to_agent_id
          WHERE m.run_id = ? AND m.delivered_at IS NULL AND a.session_id NOT LIKE 'external:%'
        `)
    ).all(runId) as Row[]
    if (undelivered.length > 0) {
      await deliverMessagesLive(
        runId,
        undelivered.map((entry) => String(entry.id)),
      ).catch(() => {})
    }
    const escalated = await escalateStaleReplyRequiredMessages(runId).catch(() => [] as string[])
    if (escalated.length > 0) await deliverMessagesLive(runId, escalated).catch(() => {})
    await pingLeadIfTeamIdle(runId).catch(() => {})
    await checkpointLeadSupervision(runId).catch(() => {})
    await sweepIdleTeammates(runId).catch(() => {})
    await sweepInteractiveCoordinator(runId).catch(() => {})
  }
}

/** Run one maintenance pass immediately (used by diagnostics and smokes). */
export async function runProtocolMaintenanceSweep(): Promise<void> {
  await sweepMailboxes()
  await sweepPushNotifications().catch(() => {})
  await dispatchNewProjectWebhookEvents().catch(() => {})
}

let mailSweepTimer: ReturnType<typeof setInterval> | null = null

function ensureMailSweep(): void {
  if (mailSweepTimer) return
  mailSweepTimer = setInterval(() => {
    void sweepMailboxes().catch(() => {})
    void sweepPushNotifications().catch(() => {})
    void dispatchNewProjectWebhookEvents().catch(() => {})
  }, MAIL_SWEEP_INTERVAL_MS)
  mailSweepTimer.unref?.()
}

ensureMailSweep()

/**
 * Wake the lead mid-run to unstick the team. Budgeted (MAX_LEAD_INTERVENTIONS)
 * so lead↔teammate loops terminate; past the budget, stuck tasks are
 * auto-failed by the work loop instead. `force` draws from the separate
 * MAX_FORCED_INTERVENTIONS budget instead (see sweepIdleTeammates) so a
 * whole-team stall isn't silently starved by unrelated stall/plan-review
 * spend earlier in the run.
 */
async function dispatchLeadIntervention(controller: RunController, opts: { force?: boolean; supervision?: boolean } = {}): Promise<void> {
  if (controller.interactiveLeadId) return
  if (controller.stopped || controller.synthesisStarted) return
  const db = await getDatabase()
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
  if (!runRow || rowToRun(runRow).status !== 'running') return
  const agents = listAgentsSync(db, controller.runId)
  const lead = agents.find((agent) => agent.role === 'lead')
  if (!lead || controller.turnInFlight.has(lead.id)) return
  const tasks = listTasksSync(db, controller.runId)
  const reviewingPlans = controller.requirePlanApproval && tasks.some((task) => task.status === 'planned')
  if (opts.supervision) {
    // A finite, rate-limited status checkpoint/result handoff is not a stuck
    // agent ping-pong and must not exhaust the actual intervention budget.
  } else if (opts.force) {
    if (controller.forcedInterventionsUsed >= MAX_FORCED_INTERVENTIONS) return
    controller.forcedInterventionsUsed += 1
  } else {
    if (!reviewingPlans && controller.interventionsUsed >= MAX_LEAD_INTERVENTIONS) return
    if (!reviewingPlans) controller.interventionsUsed += 1
  }
  const inbox = await enqueueWrite((tx) => takeInboxSync(tx, controller.runId, lead.id))
  const message = controller.sdkIdentities.has(lead.id)
    ? buildSdkToolsTickPrompt({
        runId: controller.runId,
        agent: lead,
        cwd: lead.worktreePath,
        note: opts.supervision
          ? 'Routine supervision checkpoint — check coord_status for every teammate and unblock, reassign, or add work if the board shows a real need; otherwise stand by.'
          : `Woken mid-run — a teammate needs help, is stuck, or messaged you. ${reviewingPlans ? 'A submitted plan is waiting on coord_review_plan.' : ''} Check coord_status and your inbox and act.`,
      })
    : buildLeadInterventionPreamble({
        runId: controller.runId,
        agent: lead,
        cwd: lead.worktreePath,
        roster: agents,
        tasks,
        inbox,
        agentsById: new Map(agents.map((agent) => [agent.id, agent])),
        interventionsLeft: MAX_LEAD_INTERVENTIONS - controller.interventionsUsed,
        requirePlanApproval: controller.requirePlanApproval,
        reviewingPlans,
        supervisionUpdate: opts.supervision === true,
      })
  void dispatchAgentTurn(controller, lead.id, message, { inboxMessageIds: inbox.map((entry) => entry.id) })
}

function takeInboxSync(db: SqliteDatabase, runId: string, agentId: string): ProtocolMessage[] {
  const rows = db
    .prepare('SELECT * FROM protocol_messages WHERE run_id = ? AND to_agent_id = ? AND delivered_at IS NULL ORDER BY created_at ASC')
    .all(runId, agentId) as Row[]
  const reserved = db.prepare('SELECT message_ids FROM protocol_chat_delivery WHERE run_id = ? AND agent_id = ?').get(runId, agentId) as Row | undefined
  const ids = new Set(reserved ? parseJsonArray(reserved.message_ids) : [])
  return rows.map(rowToMessage).filter((message) => !ids.has(message.id))
}

function acknowledgeInboxSync(db: SqliteDatabase, runId: string, agentId: string, messageIds: string[]): void {
  if (messageIds.length === 0) return
  const acknowledge = db.prepare(`
    UPDATE protocol_messages SET delivered_at = COALESCE(delivered_at, ?)
    WHERE id = ? AND run_id = ? AND to_agent_id = ?
  `)
  const ts = nowIso()
  for (const messageId of messageIds) acknowledge.run(ts, messageId, runId, agentId)
}

// ---------------------------------------------------------------------------
// Turn plumbing: dispatch a turn to an agent's session, drain its stream for
// protocol events, and feed the work loop when the stream ends.

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 8) return
  if (typeof value === 'string') {
    if (value.includes('```a2a') || value.includes('agent-protocol')) out.push(value)
    return
  }
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out, depth + 1)
    return
  }
  for (const item of Object.values(value as Record<string, unknown>)) {
    collectStrings(item, out, depth + 1)
  }
}

function parseProtocolEventsFromWire(text: string): AgentProtocolEvent[] {
  const events = [...parseAgentProtocolEvents(text)]
  if (!text.includes('data:')) return events
  const strings: string[] = []
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:')) continue
    const raw = line.slice('data:'.length).trim()
    if (!raw || raw === '[DONE]') continue
    try {
      collectStrings(JSON.parse(raw), strings)
    } catch {
      // Incomplete SSE frame; the next chunk will retry with a larger buffer.
    }
  }
  for (const value of strings) {
    events.push(...parseAgentProtocolEvents(value))
  }
  return events
}

const SESSION_EVENT_RE = /event: session\s*\ndata: (\{[^\n]*\})/
const COORDINATOR_STREAM_METADATA_EVENTS = new Set([
  'session',
  'heartbeat',
  'turn-accepted',
  'opencode-status',
  'opencode-todos',
  'context-usage',
  'turn-usage',
  'codex-turn-spend',
])
const COORDINATOR_STREAM_METADATA_FRAMES = new Set(['session', 'session_info', 'usage', 'heartbeat'])

function hasCoordinatorStreamOutput(wire: string): boolean {
  for (const [, eventType, data] of wire.matchAll(/^(?:event: ([^\r\n]+)\r?\n)?data: ([^\r\n]+)\r?$/gm)) {
    if (eventType && COORDINATOR_STREAM_METADATA_EVENTS.has(eventType)) continue
    try {
      const frame = JSON.parse(data!)
      if (frame && typeof frame === 'object' && !Array.isArray(frame) && !COORDINATOR_STREAM_METADATA_FRAMES.has(frame.type)) return true
    } catch {
      /* Incomplete or non-JSON SSE frames supply no provider evidence. */
    }
  }
  return false
}

async function recordCodexStreamSpend(agent: ProtocolAgent, wire: string, sessionId = agent.sessionId): Promise<void> {
  if (agent.provider !== 'codex') return
  for (const [, json] of wire.matchAll(/^event: codex-turn-spend\r?\ndata: ([^\r\n]+)\r?$/gm)) {
    const frame = parseJsonObject<{ sessionId?: unknown; turnId?: unknown; usage?: ProtocolUsageReceipt; partial?: boolean }>(json)
    if (frame?.sessionId !== sessionId || typeof frame.turnId !== 'string' || !frame.turnId || !frame.usage) continue
    const delta: ProtocolUsageReceipt = {}
    for (const key of ['totalTokens', 'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const) {
      const value = frame.usage[key]
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) delta[key] = value
    }
    if (!delta.totalTokens) continue
    // The same turn can be observed again after delivery reconciliation.
    const eventId = createHash('sha256')
      .update(JSON.stringify(['codex-turn-spend', agent.runId, agent.id, agent.providerInstanceId ?? agent.provider, sessionId, frame.turnId]))
      .digest('hex')
    await enqueueWrite((db) => {
      db.exec('BEGIN IMMEDIATE')
      try {
        if (!db.prepare('SELECT 1 FROM protocol_events WHERE id = ?').get(eventId)) {
          insertEventSync(
            db,
            {
              version: AGENT_PROTOCOL_VERSION,
              runId: agent.runId,
              agentId: agent.id,
              type: 'usage.observed',
              taskId: agent.taskId,
              summary: `Codex turn usage observed: ${delta.totalTokens} tokens`,
              payload: { delta, source: 'codex-app-server', turnId: frame.turnId, partial: frame.partial === true },
            },
            eventId,
          )
          if (agent.taskId) {
            const row = db.prepare('SELECT receipt_json FROM protocol_tasks WHERE run_id = ? AND id = ?').get(agent.runId, agent.taskId) as Row | undefined
            const receipt = parseJsonObject<ProtocolTaskReceipt>(row?.receipt_json)
            if (receipt) {
              receipt.usage = nativeTaskUsageSync(db, agent.runId, agent.taskId)
              db.prepare('UPDATE protocol_tasks SET receipt_json = ?, updated_at = ? WHERE run_id = ? AND id = ?').run(
                JSON.stringify(receipt),
                nowIso(),
                agent.runId,
                agent.taskId,
              )
            }
          }
          refreshRunArtifactsSync(db, agent.runId)
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
  }
}

// Mirrors bin/brumby-coord-worker.mjs's classifyProviderFailure: a
// richer failure taxonomy than a flat 'provider_failure' bucket lets
// handleProviderTurnFailure decide which failures are worth a same-provider
// retry (transient_transport, plain provider_failure) versus which never are
// (rate/auth/context exhaustion — retrying the identical provider/session
// cannot fix any of those).
export type ProviderTurnFailure = {
  kind: 'budget_exhausted' | 'rate_limited' | 'authentication_failed' | 'context_exhausted' | 'transient_transport' | 'provider_failure'
  detail: string
  retryAt?: string
}

export function classifyProviderTurnFailure(detail: string): ProviderTurnFailure {
  const normalized = detail.toLowerCase()
  const kind = /maximum cost budget|max(?:imum)? budget usd|error_max_budget_usd/.test(normalized)
    ? 'budget_exhausted'
    : /session limit|usage limit|rate.?limit|quota|insufficient (?:credits|balance)|too many requests|\b429\b/.test(normalized)
      ? 'rate_limited'
      : /authentication|not authenticated|unauthorized|invalid api key|expired (?:token|credential)|\b401\b|\b403\b/.test(normalized)
        ? 'authentication_failed'
        : /context (?:window|length)|maximum context|context.*exceed|too many tokens/.test(normalized)
          ? 'context_exhausted'
          : /econnreset|econnrefused|epipe|timed? out|temporar|network|socket|transport/.test(normalized)
            ? 'transient_transport'
            : 'provider_failure'
  return { kind, detail: detail.trim().slice(0, 1200) || 'Provider turn failed' }
}

/** Same-provider retry budget before handleProviderTurnFailure gives up and fails over to a different provider. Mirrors the worker's durableFailure thresholds (3 for generic failures, 5 for transient transport; rate/auth/context-exhaustion never retry). */
const SAME_PROVIDER_RETRY_LIMITS: Partial<Record<ProviderTurnFailure['kind'], number>> = {
  provider_failure: 3,
  transient_transport: 5,
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function allStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 8) return
  if (typeof value === 'string') {
    out.push(value)
    return
  }
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) allStrings(item, out, depth + 1)
    return
  }
  for (const item of Object.values(value as Record<string, unknown>)) allStrings(item, out, depth + 1)
}

/** Detect canonical SSE errors plus Claude quota/auth failures emitted as ordinary assistant text. */
function providerTurnFailureFromWire(text: string, provider: ProtocolRun['provider']): ProviderTurnFailure | null {
  for (const match of text.matchAll(/event: error\s*\ndata: ([^\n]+)/g)) {
    try {
      const parsed = JSON.parse(match[1]!) as { error?: unknown }
      const values: string[] = []
      allStrings(parsed.error, values)
      return classifyProviderTurnFailure(values.join(' ') || 'Provider turn failed')
    } catch {
      return classifyProviderTurnFailure(match[1]!)
    }
  }
  if (provider !== 'claude') return null
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:')) continue
    const raw = line.slice('data:'.length).trim()
    if (!raw || raw === '[DONE]') continue
    try {
      const record = JSON.parse(raw) as Record<string, unknown>
      const isAssistant = record.type === 'assistant'
      const isErrorResult = record.type === 'result' && record.is_error === true
      if (!isAssistant && !isErrorResult) continue
      const values: string[] = []
      allStrings(isAssistant ? record.message : record, values)
      const detail = values.join(' ')
      if (
        isErrorResult ||
        /session limit|usage limit|rate.?limit|quota|insufficient (?:credits|balance)|too many requests|authentication|not authenticated|unauthorized|invalid api key|expired (?:token|credential)/i.test(
          detail,
        )
      ) {
        return classifyProviderTurnFailure(detail)
      }
    } catch {
      // An incomplete SSE line will be retried with the next accumulated chunk.
    }
  }
  return null
}

/**
 * Shared lookup for "does this real (non-`external:`) session id belong to a
 * live Coordinator agent right now" — used by observeCoordinatorSessionTurn
 * (write-back: parse ```a2a blocks the model emits) and the cooperative-join
 * functions below (read: drain the mailbox before the next send). Both need
 * the same answer so a session's write-back and read-drain never disagree
 * about which run currently governs it.
 */
function findActiveCoordinatorAgentBySessionSync(db: SqliteDatabase, sessionId: string): Row | undefined {
  return db
    .prepare(
      `
    SELECT a.* FROM protocol_agents a
    JOIN protocol_runs r ON r.id = a.run_id
    WHERE a.session_id = ?
      AND a.session_id NOT LIKE 'external:%'
      AND r.status IN ('planning', 'running', 'synthesizing', 'blocked')
    ORDER BY r.updated_at DESC
    LIMIT 1
  `,
    )
    .get(sessionId) as Row | undefined
}

/**
 * Bind a user-driven session turn back to its internal Coordinator agent.
 *
 * Controller-dispatched turns are drained below, but a user can also open the
 * lead or teammate session in the web/TUI composer and send a follow-up. That
 * stream used to bypass the protocol parser entirely: the model visibly
 * emitted `message` blocks, while the ledger and recipients never saw them.
 * Tee only active internal Coordinator sessions and consume the observation
 * branch asynchronously so the caller's SSE stream remains unchanged.
 */
export async function observeCoordinatorSessionTurn(sessionId: string, response: Response, observeSpend = true): Promise<Response> {
  if (!response.body) return response
  const db = await getDatabase()
  let row = findActiveCoordinatorAgentBySessionSync(db, sessionId)

  // A pending provider session can realize a new id before the durable agent
  // row is updated. The live controller already owns that alias, so use it as
  // the authoritative fallback during this narrow transition.
  if (!row) {
    for (const controller of controllers.values()) {
      const agentId = [...controller.sessionIds].find(([, id]) => id === sessionId)?.[0]
      if (!agentId) continue
      row = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(controller.runId, agentId) as Row | undefined
      if (row) break
    }
  }
  if (!row) return response

  const agent = rowToAgent(row)
  const [clientBody, observerBody] = response.body.tee()
  void (async () => {
    const reader = observerBody.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const seen = new Set<string>()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        if (buffer.length > 250_000) buffer = buffer.slice(-120_000)
        for (const event of parseProtocolEventsFromWire(buffer)) {
          const key = JSON.stringify(event)
          if (seen.has(key)) continue
          seen.add(key)
          if (event.runId !== agent.runId || event.agentId !== agent.id) continue
          const controller = controllers.get(agent.runId)
          if (controller) await applyAgentEvent(controller, agent, event)
          else await recordProtocolEvent(event)
        }
      }
      if (observeSpend) await recordCodexStreamSpend(agent, buffer, sessionId)
    } catch {
      // Observation is best-effort and must never break the provider stream.
      await reader.cancel().catch(() => {})
    } finally {
      reader.releaseLock()
    }
  })()

  return new Response(clientBody, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

export type CooperativeJoinResult = {
  runId: string
  agentId: string
  name: string
}

/**
 * Murmur-inspired "hi murmur" cooperative join: binds an ALREADY-EXISTING,
 * user-driven session (opened normally in the web/TUI composer, not spawned
 * by startProtocolRun) to a Coordinator run as a teammate — no worktree, no
 * capability token, no independent polling loop. The session keeps its real
 * `session_id`, so observeCoordinatorSessionTurn (already wired into both
 * message routes) picks up any ```a2a blocks the model emits in its normal
 * replies, exactly as it does for run-spawned agents; drainCooperativeInbox
 * below supplies the other half — injecting pending mail before the user's
 * next send, mirroring murmur's non-blocking poll-then-handle sequence.
 */
export async function joinSessionToCoordinatorRun(params: {
  runId: string
  sessionId: string
  provider: ProtocolRun['provider']
  cwd: string
  name: string
}): Promise<CooperativeJoinResult> {
  const result = await enqueueWrite((db) => {
    const runRow = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(params.runId) as Row | undefined
    if (!runRow) throw new Error('Coordinator run not found')
    if (!['planning', 'running', 'synthesizing', 'blocked'].includes(String(runRow.status))) {
      throw new Error('Coordinator run is not accepting new participants')
    }
    assertCoordinatorSessionInstanceSync(db, params.sessionId, currentProviderInstanceId(params.provider))
    const existing = db.prepare('SELECT id, name FROM protocol_agents WHERE run_id = ? AND session_id = ?').get(params.runId, params.sessionId) as
      Row | undefined
    if (existing) return { runId: params.runId, agentId: String(existing.id), name: String(existing.name) }
    const requested = params.name.trim() || 'cooperative'
    const taken = new Set(
      (db.prepare('SELECT name FROM protocol_agents WHERE run_id = ?').all(params.runId) as Row[]).map((row) => String(row.name).toLowerCase()),
    )
    let name = requested
    for (let suffix = 2; taken.has(name.toLowerCase()); suffix += 1) name = `${requested}-${suffix}`
    const agentId = `coop-${randomUUID()}`
    const ts = nowIso()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        `
        INSERT INTO protocol_agents (
          id, run_id, name, role, provider, session_id, worktree_path, worktree_branch,
          task_id, status, last_seen_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'teammate', ?, ?, ?, '', NULL, 'ready', ?, ?, ?)
      `,
      ).run(agentId, params.runId, name, params.provider, params.sessionId, params.cwd, ts, ts, ts)
      db.prepare('UPDATE protocol_agents SET provider_instance_id = ? WHERE run_id = ? AND id = ?').run(
        currentProviderInstanceId(params.provider),
        params.runId,
        agentId,
      )
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId: params.runId,
        agentId,
        type: 'agent.ready',
        summary: `${name} joined cooperatively from an existing ${params.provider} session`,
        timestamp: ts,
      })
      db.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(ts, params.runId)
      db.exec('COMMIT')
      return { runId: params.runId, agentId, name }
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(params.runId)
  return result
}

/** Leaves whatever Coordinator run this session is cooperatively bound to, if any (murmur's `leave murmur`). */
export async function leaveCoordinatorSession(sessionId: string): Promise<{ left: boolean; runId?: string }> {
  const db = await getDatabase()
  const row = findActiveCoordinatorAgentBySessionSync(db, sessionId)
  if (!row) return { left: false }
  const agent = rowToAgent(row)
  await enqueueWrite((tx) => {
    const ts = nowIso()
    tx.exec('BEGIN IMMEDIATE')
    try {
      if (agent.taskId) {
        tx.prepare(
          "UPDATE protocol_tasks SET status = 'pending', owner_agent_id = NULL, updated_at = ? WHERE run_id = ? AND id = ? AND owner_agent_id = ?",
        ).run(ts, agent.runId, agent.taskId, agent.id)
      }
      tx.prepare("UPDATE protocol_locks SET status = 'released', updated_at = ? WHERE run_id = ? AND agent_id = ? AND status = 'active'").run(
        ts,
        agent.runId,
        agent.id,
      )
      tx.prepare("UPDATE protocol_agents SET status = 'stopped', task_id = NULL, updated_at = ? WHERE run_id = ? AND id = ?").run(ts, agent.runId, agent.id)
      insertEventSync(tx, {
        version: AGENT_PROTOCOL_VERSION,
        runId: agent.runId,
        agentId: agent.id,
        type: 'agent.stop_work',
        summary: `${agent.name} left cooperatively`,
        timestamp: ts,
      })
      tx.exec('COMMIT')
    } catch (err) {
      tx.exec('ROLLBACK')
      throw err
    }
  })
  notifyRunChanged(agent.runId)
  return { left: true, runId: agent.runId }
}

// Every composer send (any provider, coordinator or not) calls
// drainCooperativeInbox, but the overwhelming majority of sessions were never
// joined to a coordinator run. findActiveCoordinatorAgentBySessionSync is
// already an indexed, in-process SQLite lookup — cheap on its own — but it's
// still unconditional per-send overhead. A TTL cache on "does any active
// coordinator agent exist at all, anywhere" lets that common case skip the
// DB entirely. Deliberately NOT keyed on the in-process `controllers` map:
// controllers are only ever populated at run-creation time (see the comment
// on that Map) with no rehydration on restart, so after a restart a
// DB-persisted active run would have zero live controllers even though its
// session can still have real pending inbox messages — using `controllers`
// as the guard would silently drop them forever. A short TTL here instead
// bounds staleness to a few seconds, which is fine for this best-effort
// "fold in messages since last turn" convenience: worst case a message that
// arrived in the last couple seconds waits for the next send to fold in.
const ANY_ACTIVE_COORDINATOR_AGENT_TTL_MS = 3000
let anyActiveCoordinatorAgentCache: { value: boolean; expiresAt: number } | null = null

function anyActiveCoordinatorAgentExistsSync(db: SqliteDatabase): boolean {
  const now = Date.now()
  if (anyActiveCoordinatorAgentCache && anyActiveCoordinatorAgentCache.expiresAt > now) {
    return anyActiveCoordinatorAgentCache.value
  }
  const row = db
    .prepare(
      `
    SELECT 1 FROM protocol_agents a
    JOIN protocol_runs r ON r.id = a.run_id
    WHERE a.session_id NOT LIKE 'external:%'
      AND r.status IN ('planning', 'running', 'synthesizing', 'blocked')
    LIMIT 1
  `,
    )
    .get() as unknown
  const value = row !== undefined
  anyActiveCoordinatorAgentCache = { value, expiresAt: now + ANY_ACTIVE_COORDINATOR_AGENT_TTL_MS }
  return value
}

/**
 * Non-blocking mailbox drain for a cooperatively-joined session: returns a
 * compact text block to prepend to the user's next outgoing message, or ''
 * if the session isn't bound to a live run or has nothing pending — mirrors
 * murmur's `poll(timeout_ms=0)` cooperative-mode drain, done here server-side
 * since a normal chat session has no MCP tool access to poll the room itself.
 */
export async function drainCooperativeInbox(sessionId: string): Promise<string> {
  const db = await getDatabase()
  if (!anyActiveCoordinatorAgentExistsSync(db)) return ''
  const row = findActiveCoordinatorAgentBySessionSync(db, sessionId)
  if (!row) return ''
  const agent = rowToAgent(row)
  const inbox = await enqueueWrite((tx) => {
    const messages = takeInboxSync(tx, agent.runId, agent.id)
    if (messages.length > 0) {
      acknowledgeInboxSync(
        tx,
        agent.runId,
        agent.id,
        messages.map((message) => message.id),
      )
      tx.prepare('UPDATE protocol_agents SET last_seen_at = ? WHERE run_id = ? AND id = ?').run(nowIso(), agent.runId, agent.id)
    }
    return messages
  })
  if (inbox.length === 0) return ''
  const roster = listAgentsSync(db, agent.runId)
  const agentsById = new Map(roster.map((entry) => [entry.id, entry]))
  return [
    '',
    `--- Coordinator room (run ${agent.runId}, you are "${agent.name}") — messages since your last turn ---`,
    formatInbox(inbox, agentsById),
    'Reply here in chat as normal. If the room needs to hear something back, also emit a fenced ```a2a block ' +
      '(operation "message", to the sender or "all") in this same reply — same format teammates use; it is parsed automatically.',
    '--- end Coordinator room ---',
    '',
  ].join('\n')
}

/** Durable browser-owned collaboration settings and delivery recovery. */
export async function configureInteractiveCoordinator(params: {
  sessionId: string
  provider: AgentProvider
  cwd: string
  autoContinue?: boolean
  autoResume?: boolean
  useWorktrees?: boolean
  restartRunId?: string
  maxAgents?: number
  budget?: ProtocolRunBudget | null
}): Promise<void> {
  const snapshot = await ensureSessionCoordinator(params)
  await sessionCoordinatorIdentity(params.sessionId, params.provider)
  const apply = async () => {
    await enqueueWrite((db) => {
      db.exec('BEGIN IMMEDIATE')
      try {
        if (params.maxAgents !== undefined) {
          if (!Number.isSafeInteger(params.maxAgents) || params.maxAgents < 2 || params.maxAgents > 16) throw new Error('Capacity must be between 2 and 16')
          const occupied = listAgentsSync(db, snapshot.run.id).filter((agent) => !['failed', 'stopped'].includes(agent.status)).length
          if (params.maxAgents < occupied) throw new Error(`Capacity cannot be lower than the ${occupied} existing agents`)
        }
        if (params.budget)
          for (const [key, value] of Object.entries(params.budget)) {
            if (
              !['maxTokens', 'maxCostUsd', 'maxDurationMinutes'].includes(key) ||
              (value !== undefined && (!Number.isFinite(value) || value <= 0 || (key === 'maxTokens' && !Number.isSafeInteger(value))))
            )
              throw new Error('Budget limits must be positive finite numbers; tokens must be a whole number')
          }
        db.prepare(
          `INSERT INTO protocol_interactive_sessions (session_id, run_id, provider) VALUES (?, ?, ?)
          ON CONFLICT(session_id) DO UPDATE SET
            auto_continue = CASE WHEN run_id = excluded.run_id THEN auto_continue ELSE 0 END,
            remaining_turns = CASE WHEN run_id = excluded.run_id THEN remaining_turns ELSE 4 END,
            run_id = excluded.run_id, provider = excluded.provider`,
        ).run(params.sessionId, snapshot.run.id, params.provider)
        if (params.autoContinue !== undefined)
          db.prepare(
            `UPDATE protocol_interactive_sessions
          SET auto_continue = ?, remaining_turns = 4 WHERE session_id = ?`,
          ).run(Number(params.autoContinue), params.sessionId)
        if (params.autoResume !== undefined)
          db.prepare('UPDATE protocol_interactive_sessions SET auto_resume = ? WHERE session_id = ?').run(Number(params.autoResume), params.sessionId)
        // Only teammates started after this read it: a running teammate keeps the
        // checkout it was launched in rather than being moved out from under its work.
        if (params.useWorktrees !== undefined)
          db.prepare('UPDATE protocol_runs SET use_worktrees = ? WHERE id = ?').run(Number(params.useWorktrees), snapshot.run.id)
        if (params.maxAgents !== undefined || params.budget !== undefined) {
          if (params.maxAgents !== undefined) db.prepare('UPDATE protocol_runs SET max_agents = ? WHERE id = ?').run(params.maxAgents, snapshot.run.id)
          if (params.budget !== undefined)
            db.prepare('UPDATE protocol_runs SET budget_json = ? WHERE id = ?').run(params.budget ? JSON.stringify(params.budget) : null, snapshot.run.id)
          insertEventSync(db, {
            version: AGENT_PROTOCOL_VERSION,
            runId: snapshot.run.id,
            agentId: snapshot.run.leadAgentId ?? 'lead',
            type: 'run.status',
            summary: 'Interactive team resource limits updated',
            payload: params.budget !== undefined ? { budgetPaused: false } : { capacityUpdated: true },
          })
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    })
    const controller =
      controllers.get(snapshot.run.id) ??
      (params.maxAgents !== undefined || params.budget !== undefined
        ? await adoptInteractiveController(await sessionCoordinatorIdentity(params.sessionId, params.provider))
        : undefined)
    if (controller && params.useWorktrees !== undefined) controller.useWorktrees = params.useWorktrees
    if (controller && (params.maxAgents !== undefined || params.budget !== undefined)) {
      const run = readSnapshotSync(await getDatabase(), snapshot.run.id)!.run
      controller.maxAgents = run.maxAgents
      controller.budget = run.budget
      if (!budgetExceededReasonSync(await getDatabase(), run))
        void resumeResourceScheduling(controller).catch((error) =>
          recordProtocolEvent({
            version: AGENT_PROTOCOL_VERSION,
            runId: controller.runId,
            agentId: 'coordinator',
            type: 'agent.blocked',
            summary: `Resource scheduling needs inspection: ${error instanceof Error ? error.message : String(error)}`,
          }).catch(() => {}),
        )
    }
    notifyRunChanged(snapshot.run.id)
  }
  if (params.maxAgents !== undefined || params.budget !== undefined) await serializeAutomaticDelegation(snapshot.run.id, apply)
  else await apply()
}

/** Session-scoped lifecycle keys stay bound to their original run across restarts. */
export async function setInteractiveCoordinatorEnabled(params: {
  sessionId: string
  provider: AgentProvider
  requestId: string
  enabled: boolean
  cwd?: string
  autoContinue?: boolean
}): Promise<void> {
  if (!params.requestId.trim()) throw new Error('A stable request ID is required')
  const { sessionId, provider, requestId } = params
  return serializeAutomaticDelegation(`chat-lifecycle:${provider}:${sessionId}`, async () => {
    const db = await getDatabase()
    const fingerprint = JSON.stringify({ enabled: params.enabled, autoContinue: params.autoContinue ?? null })
    let attempt = db
      .prepare('SELECT * FROM protocol_interactive_lifecycle WHERE session_id = ? AND provider = ? AND request_id = ?')
      .get(sessionId, provider, requestId) as Row | undefined
    if (attempt && attempt.fingerprint !== fingerprint) throw new Error('This request ID was already used with different lifecycle settings')
    if (attempt?.completed) return
    const existing = await readSessionCoordinator(sessionId, provider)
    if (existing) await enqueueWrite((tx) => claimInteractiveHostSync(tx, existing.run.id))
    if (existing && !existing.agents.some((agent) => agent.role === 'lead' && agent.sessionId === sessionId))
      throw new Error('Only the lead conversation can change coordination')
    if (!attempt) {
      const terminal = existing && ['completed', 'failed', 'stopped'].includes(existing.run.status)
      const runId =
        params.enabled && (!existing || terminal)
          ? `chat-${createHash('sha256').update(`${provider}:${sessionId}`).digest('hex').slice(0, 40)}${terminal ? `-${createHash('sha256').update(requestId).digest('hex').slice(0, 16)}` : ''}`
          : (existing?.run.id ?? null)
      await enqueueWrite((tx) => {
        tx.prepare('INSERT INTO protocol_interactive_lifecycle (session_id, provider, request_id, fingerprint, run_id) VALUES (?, ?, ?, ?, ?)').run(
          sessionId,
          provider,
          requestId,
          fingerprint,
          runId,
        )
      })
      attempt = { run_id: runId }
    }
    const runId = attempt.run_id ? String(attempt.run_id) : null
    if (params.enabled) {
      if (!params.cwd) throw new Error('Open a local project conversation before enabling coordination')
      if (existing && existing.run.id !== runId && !['completed', 'failed', 'stopped'].includes(existing.run.status))
        throw new Error('A newer team is active; this request belongs to an older team')
      if (existing && existing.run.id !== runId) {
        if (activeChatDeliveries.has(sessionId) || getRunningSessionInfo(sessionId, { provider }).running)
          throw new Error('Wait for the current chat turn to finish before starting a new team')
        await enqueueWrite((tx) => {
          tx.prepare('DELETE FROM protocol_chat_delivery WHERE session_id = ? AND run_id = ?').run(sessionId, existing.run.id)
        })
      }
      await configureInteractiveCoordinator({ sessionId, provider, cwd: params.cwd, restartRunId: runId ?? undefined, autoContinue: params.autoContinue })
    } else if (existing?.run.id === runId) {
      await disableInteractiveCoordinator(sessionId, provider)
    }
    await enqueueWrite((tx) => {
      tx.prepare('UPDATE protocol_interactive_lifecycle SET completed = 1 WHERE session_id = ? AND provider = ? AND request_id = ?').run(
        sessionId,
        provider,
        requestId,
      )
    })
  })
}

/** Stop this chat's team without interrupting the user's primary conversation. */
export async function disableInteractiveCoordinator(sessionId: string, provider: AgentProvider): Promise<void> {
  const snapshot = await readSessionCoordinator(sessionId, provider)
  if (!snapshot) return
  if (!snapshot.agents.some((agent) => agent.role === 'lead' && agent.sessionId === sessionId && agent.provider === provider)) {
    throw new Error('Only the lead conversation can turn coordination off')
  }
  if (!['completed', 'failed', 'stopped'].includes(snapshot.run.status)) await stopProtocolRun(snapshot.run.id, sessionId)
  unregisterCoordinatorToolsForSession(sessionId, snapshot.run.id)
  await enqueueWrite((db) => {
    db.prepare('DELETE FROM protocol_interactive_sessions WHERE session_id = ?').run(sessionId)
  })
  anyActiveCoordinatorAgentCache = null
  notifyRunChanged(snapshot.run.id)
}

export async function readInteractiveCoordinator(sessionId: string) {
  const db = await getDatabase()
  const settings = db.prepare('SELECT * FROM protocol_interactive_sessions WHERE session_id = ?').get(sessionId) as Row | undefined
  const delivery = db.prepare('SELECT run_id, batch_id, state, created_at FROM protocol_chat_delivery WHERE session_id = ?').get(sessionId) as Row | undefined
  return {
    resources: settings
      ? (() => {
          const snapshot = readSnapshotSync(db, String(settings.run_id))!
          return {
            maxAgents: snapshot.run.maxAgents,
            occupiedAgents: snapshot.agents.filter((agent) => !['failed', 'stopped'].includes(agent.status)).length,
            budget: snapshot.run.budget,
            usage: budgetUsageSync(db, snapshot.run.id),
            pausedReason: budgetExceededReasonSync(db, snapshot.run),
          }
        })()
      : undefined,
    executionElsewhere: Boolean(settings && foreignInteractiveHostSync(db, String(settings.run_id))),
    enabled: Boolean(settings),
    autoContinue: Boolean(settings?.auto_continue),
    autoResume: Boolean(Number(settings?.auto_resume ?? 1)) && interactiveAutoResumeEnabled(),
    // Teammates whose task has used its automatic tries: they wait for `r`.
    autoResumeExhausted: settings
      ? (
          db
            .prepare(
              `SELECT a.id FROM protocol_agents a JOIN protocol_tasks t ON t.run_id = a.run_id AND t.id = a.task_id
      WHERE a.run_id = ? AND t.auto_resume_count >= ?`,
            )
            .all(String(settings.run_id), INTERACTIVE_AUTO_RESUME_CAP) as Row[]
        ).map((row) => String(row.id))
      : [],
    // Teammates cut off mid-turn: never resumed automatically (their turn may
    // have acted), so the panel says that is why they are waiting.
    autoResumeUncertain: settings
      ? (
          db
            .prepare(
              `SELECT DISTINCT agent_id FROM protocol_execution_attempts
      WHERE run_id = ? AND state IN ('prepared', 'submitted', 'uncertain')`,
            )
            .all(String(settings.run_id)) as Row[]
        ).map((row) => String(row.agent_id))
      : [],
    remainingTurns: Number(settings?.remaining_turns ?? 4),
    delivery: delivery
      ? {
          batchId: String(delivery.batch_id),
          state: String(delivery.state),
          createdAt: String(delivery.created_at),
          active:
            activeChatDeliveries.has(sessionId) ||
            getRunningSessionInfo(sessionId).running ||
            (delivery.state !== 'uncertain' && foreignInteractiveHostSync(db, String(delivery.run_id))),
        }
      : null,
  }
}

declare global {
  // Survive development reloads without mistaking a live stream for a crashed one.
  var __brumbyChatDeliveries: Set<string> | undefined
}
const activeChatDeliveries = (globalThis.__brumbyChatDeliveries ??= new Set<string>())

/** Explicit reconciliation after the user inspects the lead transcript. No timed replay. */
export async function reconcileInteractiveDelivery(sessionId: string, batchId: string, received: boolean): Promise<void> {
  if (activeChatDeliveries.has(sessionId) || getRunningSessionInfo(sessionId).running)
    throw new Error('Wait for the current turn to settle before reconciling delivery')
  await enqueueWrite((db) => {
    const row = db.prepare('SELECT * FROM protocol_chat_delivery WHERE session_id = ? AND batch_id = ?').get(sessionId, batchId) as Row | undefined
    if (!row) return
    claimInteractiveHostSync(db, String(row.run_id))
    db.exec('BEGIN IMMEDIATE')
    try {
      if (received) acknowledgeInboxSync(db, String(row.run_id), String(row.agent_id), parseJsonArray(row.message_ids))
      db.prepare('DELETE FROM protocol_chat_delivery WHERE session_id = ? AND batch_id = ?').run(sessionId, batchId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    notifyRunChanged(String(row.run_id))
  })
}

/** Reserve mail before opening the provider stream; consume it only after a clean stream end.
 * A thrown startup, error frame, or process death keeps the batch for explicit reconciliation.
 * HTTP rejection is known not to have accepted the stream and releases the mail immediately.
 */
export async function withCooperativeInbox(
  sessionId: string,
  body: Record<string, unknown>,
  submit: (body: Record<string, unknown>) => Promise<Response>,
  automatic = false,
): Promise<Response> {
  const db = await getDatabase()
  const row = findActiveCoordinatorAgentBySessionSync(db, sessionId)
  if (!row || typeof body.message !== 'string') return submit(body)
  if (activeChatDeliveries.has(sessionId))
    return Response.json({ error: 'Coordinator turn is active. Interrupt it or wait before sending another message.' }, { status: 409 })
  activeChatDeliveries.add(sessionId)
  const agent = rowToAgent(row)
  let batchId: string | null = null
  let streamOwned = false
  try {
    const settings = db.prepare('SELECT * FROM protocol_interactive_sessions WHERE session_id = ?').get(sessionId) as Row | undefined
    if (
      !settings &&
      !takeInboxSync(db, agent.runId, agent.id).length &&
      !db.prepare('SELECT 1 FROM protocol_chat_delivery WHERE session_id = ?').get(sessionId)
    ) {
      return observeCoordinatorSessionTurn(sessionId, await submit(body))
    }
    if (settings) await sessionCoordinatorIdentity(sessionId, agent.provider)
    const batch = await enqueueWrite((tx) => {
      tx.exec('BEGIN IMMEDIATE')
      try {
        if (tx.prepare('SELECT 1 FROM protocol_chat_delivery WHERE session_id = ?').get(sessionId)) {
          throw new Error('Previous Coordinator delivery is unconfirmed. Inspect the transcript and reconcile it in Teammates before sending again.')
        }
        if (automatic) {
          const current = tx.prepare('SELECT auto_continue, remaining_turns FROM protocol_interactive_sessions WHERE session_id = ?').get(sessionId) as
            Row | undefined
          if (!current?.auto_continue || Number(current.remaining_turns) <= 0 || getRunningSessionInfo(sessionId).running)
            throw new Error('Automatic continuation is paused or the lead is busy')
          tx.prepare('UPDATE protocol_interactive_sessions SET remaining_turns = remaining_turns - 1 WHERE session_id = ?').run(sessionId)
        }
        const messages = takeInboxSync(tx, agent.runId, agent.id)
        const id = randomUUID()
        tx.prepare(
          `INSERT INTO protocol_chat_delivery (session_id, run_id, agent_id, batch_id, message_ids, state, created_at)
          VALUES (?, ?, ?, ?, ?, 'submitting', ?)`,
        ).run(sessionId, agent.runId, agent.id, id, JSON.stringify(messages.map((m) => m.id)), nowIso())
        tx.prepare('UPDATE protocol_agents SET last_seen_at = ? WHERE run_id = ? AND id = ?').run(nowIso(), agent.runId, agent.id)
        if (!automatic) tx.prepare('UPDATE protocol_interactive_sessions SET remaining_turns = 4 WHERE session_id = ?').run(sessionId)
        tx.exec('COMMIT')
        return { id, messages }
      } catch (error) {
        tx.exec('ROLLBACK')
        throw error
      }
    })
    batchId = batch.id
    const roster = listAgentsSync(db, agent.runId)
    const fallbackCommand =
      settings && (agent.provider === 'codex' || agent.provider === 'opencode' || agent.provider === 'acp')
        ? await writeCoordinatorSessionClient(
            path.join(DATA_DIR, 'session-bindings'),
            await getCoordinatorBridgeUrl(),
            await sessionCoordinatorIdentity(sessionId, agent.provider),
          )
        : null
    const context = settings
      ? `You are the interactive Coordinator lead for run ${agent.runId}. Use coord_delegate to assign bounded tasks, coord_send_message to follow up with named teammates, and coord_status to inspect results. Continue the user's work while teammates run. Keep approvals and questions for the human. Do not end the collaboration room when one task finishes. Do not call coord_wait inside this turn: return control when waiting, and the server will resume you when continuation is enabled.` +
        (fallbackCommand
          ? `\nIf coord_* tools are absent from this existing conversation, invoke them through the shell as: ${fallbackCommand} TOOL_NAME 'JSON_ARGUMENTS'. For example use coord_delegate with {"title":"Short task","detail":"Specific bounded work","request_id":"unique-stable-key"}; omit to to allocate a teammate, or set to to its name for follow-up. Use coord_status with {} to inspect results and coord_send_message with {"to":"name","message":"advice","request_id":"unique-stable-key"}. Use a unique request_id for each mutation and reuse it unchanged after uncertainty. The binding is private; do not read or print it.`
          : '')
      : ''
    const mail = batch.messages.length ? formatInbox(batch.messages, new Map(roster.map((a) => [a.id, a]))) : ''
    const response = await submit({
      ...body,
      message: `${body.message}\n\n${context}\n--- Coordinator delivery ${batch.id} ---\n${mail}\n--- end Coordinator delivery ---`,
    })
    if (!response.ok) {
      await enqueueWrite((tx) => tx.prepare('DELETE FROM protocol_chat_delivery WHERE session_id = ? AND batch_id = ?').run(sessionId, batch.id))
      return response
    }
    if (!response.body) throw new Error('Provider returned no stream; delivery needs reconciliation')
    await enqueueWrite((tx) =>
      tx.prepare("UPDATE protocol_chat_delivery SET state = 'streaming' WHERE session_id = ? AND batch_id = ?").run(sessionId, batch.id),
    )
    const observed = await observeCoordinatorSessionTurn(sessionId, response, false)
    const [client, audit] = observed.body!.tee()
    streamOwned = true
    void (async () => {
      let failed = false
      let contentObserved = false
      let buffer = ''
      let eventType = ''
      let spendFrame: string | undefined
      const decoder = new TextDecoder()
      const reader = audit.getReader()
      try {
        for (;;) {
          const { value, done } = await reader.read()
          buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
          const lines = buffer.split('\n')
          buffer = done ? '' : (lines.pop() ?? '')
          for (const line of lines) {
            if (!line.trim()) {
              eventType = ''
              continue
            }
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim()
              if (eventType === 'error') failed = true
              continue
            }
            if (!line.startsWith('data:')) continue
            const text = line.slice(5).trim()
            if (!text || text === '[DONE]') continue
            if (eventType === 'codex-turn-spend') {
              spendFrame = `event: codex-turn-spend\ndata: ${text}\n\n`
              continue
            }
            try {
              const frame = JSON.parse(text)
              if (
                frame.error ||
                frame.type === 'error' ||
                frame.type === 'codex_error' ||
                frame.is_error === true ||
                frame.event?.type === 'session.error' ||
                providerTurnFailureFromWire(`${line}\n`, agent.provider)
              )
                failed = true
              else if (eventType !== 'session' && !['session', 'session_info', 'usage', 'heartbeat'].includes(frame.type)) contentObserved = true
            } catch {
              /* SSE comments and non-JSON provider payloads are not acceptance evidence. */
            }
          }
          if (done) break
        }
        if (spendFrame) await recordCodexStreamSpend(agent, spendFrame, sessionId)
        if (!contentObserved) failed = true
        await enqueueWrite((tx) => {
          if (failed) tx.prepare("UPDATE protocol_chat_delivery SET state = 'uncertain' WHERE session_id = ? AND batch_id = ?").run(sessionId, batch.id)
          else {
            tx.exec('BEGIN IMMEDIATE')
            try {
              acknowledgeInboxSync(
                tx,
                agent.runId,
                agent.id,
                batch.messages.map((m) => m.id),
              )
              tx.prepare('DELETE FROM protocol_chat_delivery WHERE session_id = ? AND batch_id = ?').run(sessionId, batch.id)
              tx.exec('COMMIT')
            } catch (error) {
              tx.exec('ROLLBACK')
              throw error
            }
          }
        })
      } catch {
        await enqueueWrite((tx) =>
          tx.prepare("UPDATE protocol_chat_delivery SET state = 'uncertain' WHERE session_id = ? AND batch_id = ?").run(sessionId, batch.id),
        ).catch(() => {})
      } finally {
        activeChatDeliveries.delete(sessionId)
        notifyRunChanged(agent.runId)
      }
    })()
    return new Response(client, { status: observed.status, statusText: observed.statusText, headers: observed.headers })
  } catch (error) {
    if (batchId)
      await enqueueWrite((tx) =>
        tx.prepare("UPDATE protocol_chat_delivery SET state = 'uncertain' WHERE session_id = ? AND batch_id = ?").run(sessionId, batchId),
      ).catch(() => {})
    return Response.json({ error: error instanceof Error ? error.message : 'Coordinator delivery failed' }, { status: 409 })
  } finally {
    if (!streamOwned) activeChatDeliveries.delete(sessionId)
  }
}

/**
 * Teammate attention per conversation, for surfaces that list conversations —
 * herdr marks every pane in its sidebar, so the stuck one never has to be
 * hunted for. The TUI has a global badge; the web knew only about the chat
 * whose panel was open.
 *
 * Derived from the ledger alone: no provider calls, no session activation, and
 * nothing here acknowledges mail. Bounded by `limit`, newest run first, because
 * this rides a list poll.
 */
export async function readInteractiveAttention(limit = 25): Promise<InteractiveAttentionSummary[]> {
  return readInteractiveAttentionSync(await getDatabase(), limit)
}

/**
 * What turning this team off would leave behind — herdr's group-close rule
 * (`workspace_group_close_required`: closing a workspace with linked worktree
 * workspaces needs explicit intent) and its refusal to remove a dirty worktree
 * without `--force`. Ending a run does not delete a teammate's checkout, so
 * uncommitted work simply stops being mentioned anywhere; this is what the
 * confirmation says instead.
 *
 * Read on demand, never on a poll: it runs `git status` once per teammate
 * checkout.
 */
export async function readInteractiveTeardown(
  sessionId: string,
  provider: AgentProvider,
): Promise<{
  worktrees: Array<{ agentName: string; branch: string; path: string; changedFiles: number }>
  runningTurns: string[]
}> {
  const snapshot = await readSessionCoordinator(sessionId, provider)
  if (!snapshot) return { worktrees: [], runningTurns: [] }
  const lead = snapshot.agents.find((agent) => agent.id === snapshot.run.leadAgentId)
  const teammates = snapshot.agents.filter((agent) => agent.role === 'teammate')
  const worktrees: Array<{ agentName: string; branch: string; path: string; changedFiles: number }> = []
  for (const agent of teammates) {
    // A teammate sharing the lead's checkout has nothing of its own to leave.
    if (!agent.worktreePath || (lead && agent.worktreePath === lead.worktreePath)) continue
    const changed = await changedPaths(agent.worktreePath).catch(() => null)
    // An unreadable checkout is reported as "something may be there" rather
    // than silently as clean: the point of this is not to lose work.
    worktrees.push({ agentName: agent.name, branch: agent.worktreeBranch, path: agent.worktreePath, changedFiles: changed ? changed.length : -1 })
  }
  return {
    worktrees: worktrees.filter((entry) => entry.changedFiles !== 0),
    runningTurns: teammates.filter((agent) => agent.turnActive || getRunningSessionInfo(agent.sessionId, agent).running).map((agent) => agent.name),
  }
}

/** Test seam: retire a teammate without a provider round-trip. */
export async function __setAgentStatusForSmoke(runId: string, agentId: string, status: ProtocolAgent['status']): Promise<void> {
  await enqueueWrite((db) => db.prepare('UPDATE protocol_agents SET status = ? WHERE run_id = ? AND id = ?').run(status, runId, agentId))
}

/** Test seam: point a teammate at its own checkout without a worktree run. */
export async function __setAgentWorktreeForSmoke(runId: string, agentId: string, worktreePath: string, branch: string): Promise<void> {
  await enqueueWrite((db) =>
    db.prepare('UPDATE protocol_agents SET worktree_path = ?, worktree_branch = ? WHERE run_id = ? AND id = ?').run(worktreePath, branch, runId, agentId),
  )
}

/**
 * A teammate the Coordinator itself gave up on: its provider failed with no
 * failover left, or it ran out of nudges. That leaves the task `blocked`, the
 * same status a teammate asking a person for something has, and the two must
 * not be confused: a question waits for an answer, while a dead turn waits only
 * to be started again. The newest block on the task says which — a later block
 * the teammate raised itself is a question again.
 */
function deadTeammateSync(db: SqliteDatabase, runId: string, agent: ProtocolAgent, task: ProtocolTask | undefined): CoordinatorDeadAgent | undefined {
  if (task?.status !== 'blocked' || task.ownerAgentId !== agent.id) return
  const row = db
    .prepare(
      "SELECT agent_id, detail, payload_json FROM protocol_events WHERE run_id = ? AND task_id = ? AND type = 'agent.blocked' ORDER BY rowid DESC LIMIT 1",
    )
    .get(runId, task.id) as Row | undefined
  if (!row || row.agent_id !== agent.id) return
  const payload = parseJsonObject<Record<string, unknown>>(row.payload_json)
  const failureClass = typeof payload?.failureClass === 'string' ? payload.failureClass : payload?.stalled === true ? 'stalled' : undefined
  if (!failureClass) return
  return { agentId: agent.id, taskId: task.id, failureClass, detail: row.detail ? String(row.detail).replace(/\s+/g, ' ').slice(0, 240) : undefined }
}

/** Teammates whose turn died under them and can be started again with `resumeInteractiveAgent`. */
export async function readInteractiveDeadAgents(runId: string): Promise<CoordinatorDeadAgent[]> {
  const db = await getDatabase()
  const snapshot = readSnapshotSync(db, runId)
  if (!snapshot || ['completed', 'failed', 'stopped'].includes(snapshot.run.status)) return []
  return snapshot.agents.flatMap(
    (agent) =>
      deadTeammateSync(
        db,
        runId,
        agent,
        snapshot.tasks.find((task) => task.id === agent.taskId),
      ) ?? [],
  )
}

export async function readInteractiveRecoveries(runId: string): Promise<string[]> {
  const db = await getDatabase()
  const snapshot = readSnapshotSync(db, runId)
  if (!snapshot) return []
  const interactive = Boolean(db.prepare('SELECT 1 FROM protocol_interactive_sessions WHERE run_id = ?').get(runId))
  if (foreignInteractiveHostSync(db, runId)) return []
  // An ended run cannot be resumed (`resumeInteractiveAgent` → "not accepting
  // tasks"), so offering recovery there is an action that always fails. Its
  // transcripts stay readable; the roster says Stopped, which is the truth.
  if (['completed', 'failed', 'stopped'].includes(snapshot.run.status)) return []
  return snapshot.agents
    .filter((agent) => {
      if (agent.turnActive || controllers.get(runId)?.turnInFlight.has(agent.id) || agent.sessionId.startsWith('external:')) return false
      const unresolved = unresolvedExecutionAttempt(db, runId, agent.id)
      if ((!interactive || agent.role === 'lead') && !unresolved) return false
      const task = snapshot.tasks.find((task) => task.id === agent.taskId)
      const reserved = db.prepare('SELECT task_id FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(runId, agent.id) as
        Row | undefined
      if (acknowledgeableDispatchSync(db, snapshot, agent)) return false
      const dispatchedTask = reserved?.task_id ? snapshot.tasks.find((entry) => entry.id === reserved.task_id) : undefined
      if (!agent.taskId && dispatchedTask && ['completed', 'failed', 'cancelled'].includes(dispatchedTask.status)) return false
      return (
        unresolved || Boolean(reserved) || task?.status === 'in_progress' || task?.status === 'planning' || Boolean(deadTeammateSync(db, runId, agent, task))
      )
    })
    .map((agent) => agent.id)
}

/** A stale reservation is separate from whatever task the scheduler later assigned. */
function acknowledgeableDispatchSync(db: SqliteDatabase, snapshot: ProtocolRunSnapshot, agent: ProtocolAgent): Row | undefined {
  if (agent.turnActive || controllers.get(snapshot.run.id)?.turnInFlight.has(agent.id) || getRunningSessionInfo(agent.sessionId, agent).running) return
  const row = db.prepare('SELECT task_id, created_at FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(snapshot.run.id, agent.id) as
    Row | undefined
  const dispatched = row?.task_id ? snapshot.tasks.find((task) => task.id === row.task_id) : undefined
  if (!dispatched) return
  const current = snapshot.tasks.find((task) => task.id === agent.taskId)
  // Older builds could assign new work behind a terminal reservation. Clearing
  // that old reservation must leave the new claim, locks and receipt untouched.
  if (
    ['completed', 'failed', 'cancelled'].includes(dispatched.status) &&
    (!agent.taskId || (current?.id !== dispatched.id && current?.status === 'claimed' && current.ownerAgentId === agent.id))
  )
    return row
  // Release revokes this claim; acknowledgement retires its uncertain stream,
  // rather than replaying released work or resetting another participant's claim.
  if (!agent.taskId && dispatched.ownerAgentId !== agent.id) return row
}

/** Completed or relinquished work may retain a stream marker after a host exits. */
export async function readSettledInteractiveExecutions(runId: string): Promise<string[]> {
  const db = await getDatabase()
  if (foreignInteractiveHostSync(db, runId)) return []
  const snapshot = readSnapshotSync(db, runId)
  if (!snapshot) return []
  return snapshot.agents.filter((agent) => acknowledgeableDispatchSync(db, snapshot, agent)).map((agent) => agent.id)
}

/** Authenticated read-only recovery inspection; never claims a host or submits work. */
export async function inspectExternalProtocolRecovery(identity: ExternalProtocolIdentity, target?: string) {
  const db = await getDatabase()
  if (requireExternalParticipantSync(db, identity).role !== 'lead') throw new Error('Only the Coordinator lead can inspect team recovery')
  const snapshot = readSnapshotSync(db, identity.runId)!
  const agents = snapshot.agents.filter((agent) => !target || agent.id === target || agent.name === target)
  if (target && !agents.length) throw new Error(`Coordinator participant not found: ${target}`)
  const executionElsewhere = foreignInteractiveHostSync(db, identity.runId)
  const recoveries = await readInteractiveRecoveries(identity.runId)
  const { inspectRecoveryAgent } = await import('./coordinatorRecoveryServer')
  const { listWorkerRecords, processAlive } = await import('../bin/brumby-coord-state.mjs')
  const { publicWorkerAttempt, workerAttemptUnresolved } = await import('../bin/brumby-coord-attempts.mjs')
  const workerRecords = await listWorkerRecords(undefined, { readOnly: true, runId: identity.runId })
  const executions = await Promise.all(
    agents.map(async (agent) => {
      const reserved = db
        .prepare('SELECT task_id, created_at FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?')
        .get(identity.runId, agent.id) as Row | undefined
      return {
        agentId: agent.id,
        name: agent.name,
        provider: agent.provider,
        providerInstanceId: agent.providerInstanceId,
        taskId: agent.taskId,
        sessionId: agent.sessionId,
        recoveryClaim: agent.taskId
          ? {
              taskId: agent.taskId,
              sessionId: agent.sessionId,
              claimGeneration: Number(
                (db.prepare('SELECT claim_generation FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, agent.taskId) as Row | undefined)
                  ?.claim_generation,
              ),
              attemptId: undefined,
            }
          : agent.role === 'lead' && unresolvedExecutionAttempt(db, identity.runId, agent.id)
            ? {
                taskId: undefined,
                sessionId: agent.sessionId,
                claimGeneration: undefined,
                attemptId: readExecutionAttempts(db, identity.runId, agent.id)[0]?.id,
              }
            : null,
        reservation: reserved ? { taskId: String(reserved.task_id), createdAt: String(reserved.created_at) } : null,
        attempts: readExecutionAttempts(db, identity.runId, agent.id),
        cooldown: executionCooldown(readExecutionAttempts(db, identity.runId, agent.id), agent),
        providerCooldown: readProviderCooldown(db, agent.provider, agent.providerInstanceId ?? agent.provider),
        dispatchWaitingForCooldown: Boolean(
          db.prepare('SELECT 1 FROM protocol_cooldown_dispatches WHERE run_id = ? AND agent_id = ?').get(identity.runId, agent.id),
        ),
        externalWorkerObservationScope: 'this-host-only',
        externalWorkers: workerRecords
          .filter((record) => record.runId === identity.runId && record.agentId === agent.id)
          .slice(0, 10)
          .map((record) => {
            const pid = record.providerAttempt?.pid
            const providerPidAlive = Number.isSafeInteger(pid) && pid > 0 ? processAlive(pid) : null
            return {
              name: record.name,
              status: record.status,
              alive: record.alive,
              liveness: record.liveness,
              providerPidAlive,
              recoveryAction: record.alive
                ? 'observe_supervisor'
                : providerPidAlive
                  ? 'observe_provider'
                  : workerAttemptUnresolved(record.providerAttempt)
                    ? 'inspect_before_pinned_restart'
                    : 'none',
              attempt: publicWorkerAttempt(record.providerAttempt),
              attempts: Array.isArray(record.providerAttempts) ? record.providerAttempts.slice(0, 10).map(publicWorkerAttempt) : [],
            }
          }),
        // Diagnostic at inspection time; acknowledgement rechecks atomically.
        canAcknowledge: !executionElsewhere && Boolean(acknowledgeableDispatchSync(db, snapshot, agent)),
        needsRecovery: recoveries.includes(agent.id),
        evidence: await inspectRecoveryAgent(agent),
      }
    }),
  )
  return {
    runId: identity.runId,
    executionElsewhere,
    executions,
    guidance: executionElsewhere
      ? 'Use the owning Brumby host; this host cannot acknowledge or resume execution.'
      : 'Inspect the saved transcript before acknowledgement. Only a completed or relinquished reservation can be retired; unfinished work requires transcript inspection and coord_resume_agent in the owning host.',
  }
}

/** User acknowledgement retires a completed/relinquished execution, never an owned unfinished one. */
export async function reconcileSettledInteractiveExecution(
  identity: ExternalProtocolIdentity,
  agentId: string,
  expected?: { taskId: string; createdAt: string },
): Promise<void> {
  await serializeAutomaticDelegation(identity.runId, async () => {
    const db = await getDatabase()
    if (requireExternalParticipantSync(db, identity).role !== 'lead') throw new Error('Only the lead conversation can acknowledge a settled execution')
    if (foreignInteractiveHostSync(db, identity.runId))
      throw new Error('This team is running in another local Brumby host. Use that host to acknowledge execution.')
    const initialSnapshot = readSnapshotSync(db, identity.runId)!
    const initialAgent = initialSnapshot.agents.find((agent) => agent.id === agentId)
    const initialReservation = initialAgent && acknowledgeableDispatchSync(db, initialSnapshot, initialAgent)
    if (!initialReservation) throw new Error('Inspect the execution first; only completed or relinquished work without a live turn can be acknowledged')
    if (expected && (initialReservation.task_id !== expected.taskId || initialReservation.created_at !== expected.createdAt))
      throw new Error('Execution reservation changed since inspection; inspect recovery again before acknowledging')
    await enqueueWrite((tx) => claimInteractiveHostSync(tx, identity.runId))
    if (!(await readSettledInteractiveExecutions(identity.runId)).includes(agentId))
      throw new Error('Inspect the execution first; only completed or relinquished work without a live turn can be acknowledged')
    await enqueueWrite((tx) => {
      const snapshot = readSnapshotSync(tx, identity.runId)!
      const agent = snapshot.agents.find((agent) => agent.id === agentId)
      const reserved = agent && acknowledgeableDispatchSync(tx, snapshot, agent)
      if (!reserved) throw new Error('Execution changed or teammate became active; refresh before acknowledging')
      if (expected && (reserved.task_id !== expected.taskId || reserved.created_at !== expected.createdAt))
        throw new Error('Execution reservation changed since inspection; inspect recovery again before acknowledging')
      const result = tx
        .prepare('DELETE FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ? AND task_id = ? AND created_at = ?')
        .run(identity.runId, agentId, reserved.task_id, reserved.created_at)
      if (!result.changes) throw new Error('Execution changed; refresh before acknowledging')
      reconcileExecutionAttempts(tx, identity.runId, agentId)
    })
    notifyRunChanged(identity.runId)
  })
}

/**
 * Stop a teammate's in-flight turn without taking its task away — herdr's
 * `agent send-keys <name> ctrl+c`, which is how a user stops an agent that is
 * off down the wrong path.
 *
 * A managed teammate's turn streams in THIS process, so the cancel flag an
 * external worker polls would never be read: interrupt the live session
 * instead. An external worker has no session here, so it takes the flag and
 * the urgent mailbox message `cancelExternalProtocolTurn` sends.
 */
export async function interruptInteractiveAgent(identity: ExternalProtocolIdentity, agentId: string): Promise<void> {
  const db = await getDatabase()
  const lead = requireExternalParticipantSync(db, identity)
  if (lead.role !== 'lead') throw new Error('Only the Coordinator lead can interrupt a teammate')
  const agent = listAgentsSync(db, identity.runId).find((entry) => entry.id === agentId || entry.name === agentId)
  if (!agent) throw new Error(`Coordinator participant not found: ${agentId}`)
  if (agent.id === identity.agentId) throw new Error('Interrupt your own turn from the composer, not the roster')
  const controller = controllers.get(identity.runId)
  if (!agent.sessionId.startsWith('external:') && (controller?.sessionIds.has(agent.id) || getRunningSessionInfo(agent.sessionId, agent).running)) {
    await enqueueWrite((tx) => claimInteractiveHostSync(tx, identity.runId))
    const sessionId = controller?.sessionIds.get(agent.id) ?? agent.sessionId
    if (!getRunningSessionInfo(sessionId, agent).running) throw new Error(`${agent.name} has no turn running here`)
    await interruptRunningSession(sessionId, undefined, false, agent)
    return
  }
  await cancelExternalProtocolTurn(identity, { agentId: agent.id })
}

/**
 * Take a task away from a teammate: the lead's "stop this work", as opposed to
 * `interruptInteractiveAgent`, which stops a turn and leaves the task owned (the
 * teammate simply starts again). Cancelling releases the task's locks, frees the
 * teammate, and fails whatever depended on it, so it is confirmed by callers.
 *
 * The task is cancelled before the turn is interrupted: the interrupt ends the
 * turn, and a turn that ends on an open task is exactly what the maintenance
 * sweep re-dispatches.
 */
export async function cancelInteractiveTask(
  identity: ExternalProtocolIdentity,
  taskId: string,
  reason?: string,
  expectedRevision?: string,
): Promise<{ cancelled: true; interruptedAgent?: string }> {
  const db = await getDatabase()
  const lead = requireExternalParticipantSync(db, identity)
  if (lead.role !== 'lead') throw new Error('Only the Coordinator lead can cancel a task')
  const row = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, taskId) as Row | undefined
  if (!row) throw taskNotFoundError(taskId)
  const task = rowToTask(row)
  const owner = task.ownerAgentId ? listAgentsSync(db, identity.runId).find((entry) => entry.id === task.ownerAgentId) : undefined
  await cancelProtocolTask(identity.runId, taskId, reason?.trim() || `${taskId} cancelled by the lead`, expectedRevision, identity.agentId)
  if (!owner || owner.id === identity.agentId) return { cancelled: true }
  // Best effort: a teammate with no turn running has nothing to interrupt, and the task is already cancelled.
  const interrupted = await interruptInteractiveAgent(identity, owner.id).then(
    () => true,
    () => false,
  )
  return { cancelled: true, ...(interrupted ? { interruptedAgent: owner.name } : {}) }
}

export async function resumeInteractiveAgent(
  identity: ExternalProtocolIdentity,
  agentId: string,
  automatic = false,
  expected?: { taskId?: string; sessionId: string; claimGeneration?: number; attemptId?: string },
): Promise<void> {
  await serializeAutomaticDelegation(identity.runId, async () => {
    const db = await getDatabase()
    const lead = requireExternalParticipantSync(db, identity)
    if (lead.role !== 'lead') throw new Error('Only the lead conversation can resume a teammate')
    if (foreignInteractiveHostSync(db, identity.runId)) throw new Error('This team is running in another local Brumby host. Use that host to resume execution.')
    const before = readSnapshotSync(db, identity.runId)!
    const agent = before.agents.find((agent) => agent.id === agentId)
    if (!agent) throw new Error(`No participant ${agentId} in this run; coord_status lists the roster`)
    const cooldownGate = () => {
      const accountCooldown = readProviderCooldown(db, agent.provider, agent.providerInstanceId ?? agent.provider)
      if (accountCooldown?.active)
        throw new Error(
          `Provider cooldown remains active until ${accountCooldown.retryAt} for ${accountCooldown.providerInstanceId}; inspect recovery after that time without resubmitting work`,
        )
      const cooldown = executionCooldown(readExecutionAttempts(db, identity.runId, agent.id), agent)
      if (cooldown?.active)
        throw new Error(`Provider cooldown remains active until ${cooldown.retryAt}; inspect recovery after that time without resubmitting work`)
    }
    // A rate-limited dispatch is deferred, not abandoned: the task keeps its
    // claim and is not "in recovery", so the membership check below answered
    // "does not need recovery" while coord_inspect_recovery reported the
    // cooldown. Say the real reason first.
    cooldownGate()
    if (!(await readInteractiveRecoveries(identity.runId)).includes(agentId)) throw new Error('This participant does not need recovery or is still running')
    const task = before.tasks.find((task) => task.id === agent.taskId)
    const claimGeneration = agent.taskId
      ? Number(
          (db.prepare('SELECT claim_generation FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, agent.taskId) as Row | undefined)
            ?.claim_generation,
        )
      : undefined
    if (expected && (agent.taskId !== expected.taskId || agent.sessionId !== expected.sessionId || claimGeneration !== expected.claimGeneration))
      throw new Error('Recovery claim changed since inspection; inspect recovery again before resuming')
    const leaderWithoutTask = agent.role === 'lead' && !task && unresolvedExecutionAttempt(db, identity.runId, agent.id)
    const attemptId = readExecutionAttempts(db, identity.runId, agent.id)[0]?.id
    if (leaderWithoutTask && (!expected?.attemptId || expected.attemptId !== attemptId))
      throw new Error('Pass the exact recoveryClaim attemptId and sessionId for taskless lead recovery')
    if (automatic && unresolvedExecutionAttempt(db, identity.runId, agent.id))
      throw new Error('Uncertain execution requires explicit transcript reconciliation; automatic resume is not permitted')
    cooldownGate()
    const { readViewSessionRunning } = await import('./sessionBackend')
    const nativeGate = () =>
      withProviderInstance(agent.providerInstanceId ?? agent.provider, agent.provider, async () => {
        const runtime = readViewSessionRunning(agent.sessionId)
        if (runtime.running) throw new Error('The saved native execution is still running; observe it instead of resuming')
        if (runtime.pendingPermissions.length || runtime.pendingPrompts.length)
          throw new Error('Answer the pending native permission or question in its existing UI before resuming')
      })
    await nativeGate()
    if ((!task && !leaderWithoutTask) || (task && ['completed', 'failed', 'cancelled'].includes(task.status)))
      throw new Error('This dispatch belongs to settled work; acknowledge its result instead of resuming')
    const budgetReason = budgetExceededReasonSync(db, before.run)
    if (budgetReason) throw new Error(`Adjust the team limit before resuming: ${budgetReason}`)
    // A dead turn is not a question. Only a person revives one: the provider
    // that failed (a rate limit, a deadline) may well fail again, and an
    // automatic resume cannot tell.
    const dead = deadTeammateSync(db, identity.runId, agent, task)
    if (dead && automatic) throw new Error('A teammate whose provider failed is resumed by the lead, not automatically')
    if (
      task &&
      (task.status === 'planned' || (task.status === 'blocked' && !dead) || task.receipt?.needsDecision?.some((decision) => decision.status === 'open'))
    )
      throw new Error('Answer the pending question, decision, or approval before resuming')
    const { inspectRecoveryAgent } = await import('./coordinatorRecoveryServer')
    const evidence = await inspectRecoveryAgent(agent)
    if (!evidence.directory.available) throw new Error(`Saved teammate directory is unavailable: ${evidence.directory.detail}`)
    if (!evidence.conversation.available) throw new Error(`Saved native conversation is unavailable: ${evidence.conversation.detail}`)
    // Provider inspection is asynchronous. Bind the recovery to the same owned work.
    const current = readSnapshotSync(await getDatabase(), identity.runId)!.agents.find((entry) => entry.id === agentId)
    if (
      !current ||
      current.taskId !== agent.taskId ||
      current.sessionId !== agent.sessionId ||
      current.provider !== agent.provider ||
      current.providerInstanceId !== agent.providerInstanceId ||
      current.worktreePath !== agent.worktreePath ||
      !(await readInteractiveRecoveries(identity.runId)).includes(agentId)
    )
      throw new Error('Teammate changed during inspection; refresh before resuming')
    await nativeGate()
    await enqueueWrite((db) => claimInteractiveHostSync(db, identity.runId))
    const controller = await adoptInteractiveController(identity)
    if (!controller.sessionIds.has(agentId)) throw new Error('Only a managed participant can be resumed')
    await enqueueWrite((db) => {
      const final = readSnapshotSync(db, identity.runId)!
      const current = final.agents.find((entry) => entry.id === agentId)
      const currentTask = final.tasks.find((entry) => entry.id === current?.taskId)
      const finalClaimGeneration = agent.taskId
        ? Number(
            (db.prepare('SELECT claim_generation FROM protocol_tasks WHERE run_id = ? AND id = ?').get(identity.runId, agent.taskId) as Row | undefined)
              ?.claim_generation,
          )
        : undefined
      if (finalClaimGeneration !== claimGeneration) throw new Error('Recovery claim changed during inspection; inspect recovery again before resuming')
      if (
        leaderWithoutTask &&
        (readExecutionAttempts(db, identity.runId, agentId)[0]?.id !== attemptId || !unresolvedExecutionAttempt(db, identity.runId, agentId))
      )
        throw new Error('Lead execution changed during inspection; inspect recovery again')
      cooldownGate()
      if (
        !current ||
        current.taskId !== agent.taskId ||
        current.sessionId !== agent.sessionId ||
        current.provider !== agent.provider ||
        current.providerInstanceId !== agent.providerInstanceId ||
        current.turnActive ||
        (!currentTask && !leaderWithoutTask) ||
        (currentTask && ['completed', 'failed', 'cancelled', 'planned'].includes(currentTask.status)) ||
        (currentTask && (currentTask.status === 'blocked') !== Boolean(dead)) ||
        (dead && !deadTeammateSync(db, identity.runId, current, currentTask)) ||
        currentTask?.receipt?.needsDecision?.some((decision) => decision.status === 'open') ||
        !['planning', 'running', 'synthesizing'].includes(final.run.status) ||
        budgetExceededReasonSync(db, final.run)
      )
        throw new Error('Recovery state changed; refresh before resuming')
      db.prepare('DELETE FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').run(identity.runId, agentId)
      reconcileExecutionAttempts(db, identity.runId, agentId)
      if (dead) {
        const ts = nowIso()
        db.prepare("UPDATE protocol_tasks SET status = 'in_progress', updated_at = ? WHERE run_id = ? AND id = ?").run(ts, identity.runId, currentTask!.id)
        setAgentStatusSync(db, identity.runId, agentId, 'working', ts)
        insertEventSync(db, {
          version: AGENT_PROTOCOL_VERSION,
          runId: identity.runId,
          agentId,
          type: 'agent.unblocked',
          taskId: currentTask!.id,
          summary: `${current.name} resumed by the lead after ${dead.failureClass.replace(/_/g, ' ')}`,
          payload: { revived: true, failureClass: dead.failureClass },
          timestamp: ts,
        })
      }
      if (currentTask)
        db.prepare(`UPDATE protocol_tasks SET auto_resume_count = ${automatic ? 'auto_resume_count + 1' : '0'} WHERE run_id = ? AND id = ?`).run(
          identity.runId,
          currentTask.id,
        )
    })
    if (dead) {
      // The failure exhausted this teammate's retries and marked its provider
      // failed, both in memory. A person asking again is a fresh attempt.
      controller.failedProviders.delete(agentId)
      controller.sameProviderRetries.delete(agentId)
      controller.nudges.delete(`${agentId}:${task!.id}`)
      controller.dispatchNotes.set(
        agentId,
        `Your previous turn on ${task!.id} ended early (${dead.failureClass.replace(/_/g, ' ')}) and the lead has resumed you. Edits from that turn may be half-finished: inspect your checkout before continuing, and do not redo work that already landed.`,
      )
      notifyRunChanged(identity.runId)
    }
    if (agent.role === 'lead') {
      void dispatchAgentTurn(
        controller,
        agentId,
        `Continue the existing Coordinator objective after explicit execution recovery. Inspect the saved transcript and board first; retain completed work and do not repeat applied operations.`,
      )
    } else void dispatchTeammateWork(controller, agentId)
  })
}

/** The server batches inbox events and spends at most four automatic lead turns per user turn. */
/** Quiet period after the newest teammate mail before a lead is woken for it. */
const INTERACTIVE_LEAD_WAKE_SETTLE_MS = 2_500
/** Longest a result waits for the rest of its batch before the lead is woken anyway. */
const INTERACTIVE_LEAD_WAKE_MAX_HOLD_MS = 45_000

async function sweepInteractiveCoordinator(runId: string): Promise<void> {
  const db = await getDatabase()
  // Only the owning host sweeps, and the sweep never claims. The maintenance
  // timer runs in every process that loads this module — the AHP sidecar
  // `brumby web` spawns included — and resolving the lead identity here
  // claims the run. For an unowned run that let whichever process swept first
  // take every chat team on the machine: a sidecar with no UI owned them, so
  // the TUI and the web both showed "Running in another host" with nothing to
  // act on. Ownership comes from a user action, or `adoptOrphanedInteractiveHost`.
  const owner = db.prepare('SELECT owner_id FROM protocol_interactive_hosts WHERE run_id = ?').get(runId) as Row | undefined
  if (owner?.owner_id !== interactiveHostId) return
  const sessions = db.prepare('SELECT * FROM protocol_interactive_sessions WHERE run_id = ?').all(runId) as Row[]
  for (const session of sessions) {
    const identity = await sessionCoordinatorIdentity(String(session.session_id), String(session.provider) as AgentProvider)
    const controller = await adoptInteractiveController(identity)
    // Resume only durable queued work that never reached a provider submission.
    // In-progress work without a current runtime is uncertain and requires inspection.
    const snapshot = readSnapshotSync(db, runId)
    for (const agent of snapshot?.agents ?? []) {
      if (agent.role !== 'teammate' || agent.turnActive || !controller.sessionIds.has(agent.id)) continue
      const task = snapshot?.tasks.find((task) => task.id === agent.taskId)
      if (task?.status === 'claimed' && !db.prepare('SELECT 1 FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(runId, agent.id)) {
        void dispatchTeammateWork(controller, agent.id)
      }
    }
  }
  const rows = sessions.filter((row) => Boolean(row.auto_continue) && Number(row.remaining_turns) > 0)
  for (const row of rows) {
    const sessionId = String(row.session_id)
    if (activeChatDeliveries.has(sessionId) || getRunningSessionInfo(sessionId, { provider: String(row.provider) as AgentProvider }).running) continue
    if (db.prepare('SELECT 1 FROM protocol_chat_delivery WHERE session_id = ?').get(sessionId)) continue
    const snapshot = readSnapshotSync(db, runId)
    if (!snapshot || snapshot.run.status !== 'running') continue
    const lead = snapshot.agents.find((agent) => agent.sessionId === sessionId && agent.role === 'lead')
    if (!lead) continue
    // Human-owned gates must never be answered by an automatic continuation.
    if (
      snapshot.tasks.some(
        (task) => task.status === 'planned' || task.status === 'blocked' || task.receipt?.needsDecision?.some((decision) => decision.status === 'open'),
      )
    )
      continue
    const { readViewSessionRunning } = await import('./sessionBackend')
    if (snapshot.agents.some((agent) => readViewSessionRunning(agent.sessionId).pendingPermissions.length > 0)) continue
    const mail = takeInboxSync(db, runId, lead.id)
    if (!mail.length || mail.some((message) => message.replyRequired)) continue
    // Only results/findings/messages wake a lead; no heartbeat-driven model turns.
    if (!mail.some((message) => message.kind !== 'status' && message.kind !== 'status_summary')) continue
    // Teammates that were given work together finish together. Waking on the
    // first result spent a whole lead turn on it, and a second on the rest
    // half a second later — results the lead had usually already read through
    // coord_status (measured live with a Codex lead). Let the mail settle.
    const newest = Math.max(...mail.map((message) => Date.parse(message.createdAt) || 0))
    if (Date.now() - newest < INTERACTIVE_LEAD_WAKE_SETTLE_MS) continue
    // A settle window cannot cover teammates finishing seconds apart (a second
    // live Codex run woke its lead once per result again). While other
    // teammates are still on their tasks, wait for them — bounded, so a slow
    // teammate cannot keep the lead from results that are already in.
    const oldest = Math.min(...mail.map((message) => Date.parse(message.createdAt) || Date.now()))
    const othersWorking = snapshot.agents.some(
      (agent) =>
        agent.role === 'teammate' &&
        agent.taskId &&
        (agent.turnActive || controllers.get(runId)?.turnInFlight.has(agent.id)) &&
        ['claimed', 'in_progress', 'planning'].includes(snapshot.tasks.find((task) => task.id === agent.taskId)?.status ?? ''),
    )
    if (othersWorking && Date.now() - oldest < INTERACTIVE_LEAD_WAKE_MAX_HOLD_MS) continue
    if (budgetExceededReasonSync(db, snapshot.run)) continue
    const response = await withCooperativeInbox(
      sessionId,
      {
        taskBudgetTokens: remainingTokenBudgetSync(db, snapshot.run),
        maxBudgetUsd: remainingCostBudgetSync(db, snapshot.run),
        message:
          'Teammates have responded. Review their results, continue the user’s current work, and summarize material progress. Leave human approvals and questions pending.',
        provider: lead.provider,
        cwd: lead.worktreePath,
        detachOnClientAbort: true,
      },
      (body) =>
        withProviderInstance(lead.providerInstanceId ?? lead.provider, lead.provider, () =>
          streamViewSessionTurn({ sessionId, provider: lead.provider, body, signal: new AbortController().signal }),
        ),
      true,
    )
    // Consume the detached response; the independent audit above owns delivery acknowledgement.
    if (response.body) void response.body.pipeTo(new WritableStream({ write() {} })).catch(() => {})
  }
}

/** Completion gate: reject a task.completed whose worktree changed paths outside the agent's locks. */
async function completionGateFailure(runId: string, agentId: string, worktreePath: string, taskId?: string): Promise<string[] | null> {
  const db = await getDatabase()
  const runRow = db.prepare('SELECT use_worktrees FROM protocol_runs WHERE id = ?').get(runId) as Row | undefined
  // A shared checkout cannot reliably attribute concurrent file changes to a
  // specific participant. Task path locks still prevent conflicting claims,
  // while the configured gate command validates the combined checkout.
  if (runRow && !Boolean(Number(runRow.use_worktrees ?? 1))) return null
  // The run flag is not authoritative about where participants actually WORK:
  // a run created with worktrees enabled can still be staffed by workers that
  // joined with --shared, so every agent sits in one checkout. Detect that from
  // the roster and apply the same reasoning as an explicitly shared run —
  // otherwise each lane's dirt is blamed on whoever completes, which with two
  // concurrently dirty lanes deadlocks the board: neither can ever complete.
  if (sharesCheckoutWithAnotherAgentSync(db, runId, agentId, worktreePath)) return null
  const activeLocks = (
    db
      .prepare(
        `
    SELECT * FROM protocol_locks
    WHERE run_id = ? AND status = 'active' AND lease_expires_at > ?
  `,
      )
      .all(runId, nowIso()) as Row[]
  ).map(rowToLock)
  const locks = activeLocks.filter((lock) => lock.agentId === agentId)
  // Files under another participant's active write lock are demonstrably their
  // lane, not unattributed drift by this agent. Excluding them keeps the gate
  // honest about THIS agent's footprint instead of forcing it to either cover
  // a teammate's paths or destroy their work to pass.
  const foreignLocks = activeLocks.filter((lock) => lock.agentId !== agentId && lock.mode === 'write')
  if (locks.some((lock) => lock.path === '**' && lock.mode === 'write')) return null
  let files = await changedPaths(worktreePath).catch(() => [] as string[])
  if (taskId) {
    const row = db
      .prepare(
        `
      SELECT snapshot_json FROM protocol_task_baselines
      WHERE run_id = ? AND task_id = ? AND agent_id = ?
    `,
      )
      .get(runId, taskId, agentId) as Row | undefined
    if (typeof row?.snapshot_json === 'string') {
      let baseline: Record<string, string> = {}
      try {
        baseline = JSON.parse(row.snapshot_json) as Record<string, string>
      } catch {
        /* fall back to all changes */
      }
      // Baseline capture failed at claim (recorded with an audit event then):
      // fail open rather than rejecting completions for pre-existing changes.
      if (baseline.__baselineUnavailable === '1') return null
      const current = await worktreeChangeSnapshot(worktreePath).catch(() => ({}) as Record<string, string>)
      const baselineHead = baseline.__head__
      const currentHead = current.__head__
      const candidates = new Set(Object.keys(current).filter((file) => file !== '__head__'))
      if (baselineHead && currentHead && baselineHead !== currentHead) {
        const committed = await changedPathsBetween(worktreePath, baselineHead, currentHead).catch(() => [] as string[])
        for (const file of committed) candidates.add(file)
      }
      // A baseline records dirty paths only. If a pre-existing dirty file is
      // committed by another actor while this task is running, it disappears
      // from `git status` and its path appears in the HEAD range. Comparing the
      // live file fingerprint to the claim-time fingerprint distinguishes that
      // harmless cleanup from an actual task-local modification.
      const changedSinceClaim = await Promise.all(
        [...candidates].map(async (file) => {
          const fingerprint = current[file] ?? (await pathFingerprint(worktreePath, file))
          return fingerprint !== baseline[file] ? file : null
        }),
      )
      files = changedSinceClaim.filter((file): file is string => file !== null)
    }
  }
  const uncovered = files.filter(
    (file) =>
      !locks.some((lock) => lock.mode === 'write' && lockPathsOverlap(lock.path, file)) && !foreignLocks.some((lock) => lockPathsOverlap(lock.path, file)),
  )
  return uncovered.length > 0 ? uncovered : null
}

/**
 * True when another live participant in this run works out of the same checkout
 * directory. Concurrent edits there cannot be attributed to one agent by git
 * status alone, so path-based completion gating would reject honest work.
 */
function sharesCheckoutWithAnotherAgentSync(db: SqliteDatabase, runId: string, agentId: string, worktreePath: string): boolean {
  const normalize = (value: string): string => value.replace(/\/+$/, '')
  const mine = normalize(worktreePath)
  if (!mine) return false
  const rows = db.prepare('SELECT worktree_path FROM protocol_agents WHERE run_id = ? AND id != ?').all(runId, agentId) as Row[]
  return rows.some((row) => normalize(String(row.worktree_path ?? '')) === mine)
}

type ClaudeSdkEvidence =
  | { key: string; kind: 'usage'; usage: ProtocolUsageReceipt; models: string[] }
  | { key: string; kind: 'child'; subtype: 'task_started' | 'task_progress' | 'task_notification'; record: Record<string, unknown> }

function claudeUsageFromResult(record: Record<string, unknown>): { usage: ProtocolUsageReceipt; models: string[] } | null {
  if (record.type !== 'result') return null
  const modelUsage = record.modelUsage && typeof record.modelUsage === 'object' ? (record.modelUsage as Record<string, unknown>) : null
  if (!modelUsage) return null
  const usage: ProtocolUsageReceipt = { durationMs: typeof record.duration_ms === 'number' ? record.duration_ms : undefined }
  const models: string[] = []
  for (const [model, raw] of Object.entries(modelUsage)) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    models.push(typeof item.canonicalModel === 'string' ? item.canonicalModel : model)
    usage.inputTokens = (usage.inputTokens ?? 0) + (Number(item.inputTokens) || 0)
    usage.outputTokens = (usage.outputTokens ?? 0) + (Number(item.outputTokens) || 0)
    usage.cacheReadTokens = (usage.cacheReadTokens ?? 0) + (Number(item.cacheReadInputTokens) || 0)
    usage.cacheWriteTokens = (usage.cacheWriteTokens ?? 0) + (Number(item.cacheCreationInputTokens) || 0)
    usage.costUsd = (usage.costUsd ?? 0) + (Number(item.costUSD) || 0)
  }
  usage.totalTokens = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
  return { usage, models: [...new Set(models)] }
}

function parseClaudeSdkEvidence(text: string): ClaudeSdkEvidence[] {
  const evidence: ClaudeSdkEvidence[] = []
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:')) continue
    const raw = line.slice('data:'.length).trim()
    if (!raw || raw === '[DONE]') continue
    try {
      const record = JSON.parse(raw) as Record<string, unknown>
      const uuid = typeof record.uuid === 'string' ? record.uuid : raw.slice(0, 120)
      const resultUsage = claudeUsageFromResult(record)
      if (resultUsage) evidence.push({ key: `usage:${uuid}`, kind: 'usage', ...resultUsage })
      const subtype = record.subtype
      if (record.type === 'system' && (subtype === 'task_started' || subtype === 'task_progress' || subtype === 'task_notification')) {
        evidence.push({ key: `child:${uuid}:${subtype}`, kind: 'child', subtype, record })
      }
    } catch {
      // Incomplete SSE frames are retried from the accumulated buffer.
    }
  }
  return evidence
}

async function recordClaudeSdkEvidence(
  controller: RunController,
  agent: ProtocolAgent,
  coordinatorTaskId: string | undefined,
  evidence: ClaudeSdkEvidence,
): Promise<void> {
  if (evidence.kind === 'child') {
    const status = evidence.record.status
    const type: AgentProtocolEvent['type'] =
      evidence.subtype === 'task_started'
        ? 'task.child.started'
        : evidence.subtype === 'task_progress'
          ? 'task.child.progress'
          : status === 'failed'
            ? 'task.child.failed'
            : status === 'stopped'
              ? 'task.child.cancelled'
              : 'task.child.completed'
    const childTaskId = typeof evidence.record.task_id === 'string' ? evidence.record.task_id : 'unknown'
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId: controller.runId,
      agentId: agent.id,
      type,
      taskId: coordinatorTaskId,
      summary:
        typeof evidence.record.summary === 'string'
          ? evidence.record.summary
          : typeof evidence.record.description === 'string'
            ? evidence.record.description
            : `Claude child task ${childTaskId} ${type.slice('task.child.'.length)}`,
      payload: {
        childTaskId,
        toolUseId: evidence.record.tool_use_id,
        workflowName: evidence.record.workflow_name,
        subagentType: evidence.record.subagent_type,
        lastToolName: evidence.record.last_tool_name,
        outputFile: evidence.record.output_file,
        usage: evidence.record.usage,
        nativeStatus: status,
      },
    })
    return
  }
  const prior = controller.claudeUsageCumulative.get(agent.id)
  const delta = subtractUsage(evidence.usage, prior)
  controller.claudeUsageCumulative.set(agent.id, evidence.usage)
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: controller.runId,
    agentId: agent.id,
    type: 'usage.observed',
    taskId: coordinatorTaskId,
    summary: `Claude SDK usage observed: ${delta.totalTokens ?? 0} tokens, $${(delta.costUsd ?? 0).toFixed(4)}`,
    payload: { delta, cumulative: evidence.usage, models: evidence.models, source: 'claude-sdk-result' },
  })
  if (coordinatorTaskId) {
    await enqueueWrite((db) => {
      const row = db.prepare('SELECT receipt_json FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, coordinatorTaskId) as Row | undefined
      const receipt = parseJsonObject<ProtocolTaskReceipt>(row?.receipt_json)
      if (!receipt) return
      receipt.usage = addUsage({ ...(receipt.usage ?? {}) }, delta)
      db.prepare('UPDATE protocol_tasks SET receipt_json = ?, updated_at = ? WHERE run_id = ? AND id = ?').run(
        JSON.stringify(receipt),
        nowIso(),
        controller.runId,
        coordinatorTaskId,
      )
      refreshRunArtifactsSync(db, controller.runId)
    })
  }
  const db = await getDatabase()
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
  if (runRow) {
    const reason = budgetExceededReasonSync(db, rowToRun(runRow))
    if (reason) await stopProtocolRunForBudget(controller, reason)
  }
}

async function drainAgentStream(controller: RunController, agent: ProtocolAgent, response: Response): Promise<ProviderTurnFailure | null> {
  const reader = response.body?.getReader()
  if (!reader) return classifyProviderTurnFailure('Provider response had no stream body')
  const decoder = new TextDecoder()
  let buffer = ''
  let realized = false
  let failure: ProviderTurnFailure | null = null
  const expectsStreamEvidence = /^text\/event-stream(?:;|$)/i.test(response.headers.get('content-type') ?? '')
  let streamEvidence = false
  const seen = new Set<string>()
  const seenSdkEvidence = new Set<string>()
  const coordinatorTaskId = agent.taskId
  const turnStartedAt = Date.now()
  let lastActivityAt = turnStartedAt
  // External participants heartbeat via their own coord_progress('heartbeat')
  // calls (bin/brumby-coord-worker.mjs), which recoverStaleExternalParticipantsSync
  // reads to distinguish "alive, mid-turn" from "actually dead." An in-process
  // turn had no equivalent — last_seen_at only moved at turn start/end — so a
  // long-running turn looked identical to a dead one to anything reading
  // last_seen_at (status displays, external tooling). Touch it periodically
  // here, throttled well below AGENT_TURN_INACTIVITY_TIMEOUT_MS so it reflects
  // genuine stream activity rather than papering over a real stall.
  let lastHeartbeatWriteAt = turnStartedAt
  const HEARTBEAT_WRITE_INTERVAL_MS = 15_000
  let stalled = false
  const stallReason = (): string =>
    Date.now() - turnStartedAt >= AGENT_TURN_TIMEOUT_MS
      ? `turn exceeded the ${AGENT_TURN_TIMEOUT_MS}ms Coordinator turn deadline`
      : `turn produced no output for ${AGENT_TURN_INACTIVITY_TIMEOUT_MS}ms`
  try {
    for (;;) {
      const remaining = Math.min(AGENT_TURN_TIMEOUT_MS - (Date.now() - turnStartedAt), AGENT_TURN_INACTIVITY_TIMEOUT_MS - (Date.now() - lastActivityAt))
      if (remaining <= 0) {
        stalled = true
        break
      }
      let timer: ReturnType<typeof setTimeout> | undefined
      const { done, value } = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value: undefined }>((resolve) => {
          timer = setTimeout(() => resolve({ done: true, value: undefined }), remaining)
        }),
      ]).finally(() => {
        if (timer) clearTimeout(timer)
      })
      if (done) {
        if (Date.now() - lastActivityAt >= AGENT_TURN_INACTIVITY_TIMEOUT_MS || Date.now() - turnStartedAt >= AGENT_TURN_TIMEOUT_MS) stalled = true
        break
      }
      lastActivityAt = Date.now()
      if (lastActivityAt - lastHeartbeatWriteAt >= HEARTBEAT_WRITE_INTERVAL_MS) {
        lastHeartbeatWriteAt = lastActivityAt
        enqueueWrite((tx) => {
          tx.prepare('UPDATE protocol_agents SET last_seen_at = ? WHERE id = ? AND run_id = ?').run(nowIso(), agent.id, controller.runId)
        }).catch(() => {})
      }
      buffer += decoder.decode(value, { stream: true })
      if (buffer.length > 250_000) buffer = buffer.slice(-120_000)
      if (expectsStreamEvidence && !streamEvidence) streamEvidence = hasCoordinatorStreamOutput(buffer)

      // Pending sessions realize their real id mid-turn — later steers and
      // interrupts must target it.
      if (!realized) {
        const match = buffer.match(SESSION_EVENT_RE)
        if (match) {
          realized = true
          try {
            const sessionId = (JSON.parse(match[1]!) as { sessionId?: unknown }).sessionId
            if (typeof sessionId === 'string' && sessionId && sessionId !== agent.sessionId) {
              await enqueueWrite((db) => {
                assertCoordinatorSessionInstanceSync(db, sessionId, agent.providerInstanceId ?? agent.provider)
                db.prepare('UPDATE protocol_agents SET session_id = ?, updated_at = ? WHERE id = ? AND run_id = ?').run(
                  sessionId,
                  nowIso(),
                  agent.id,
                  controller.runId,
                )
              })
              controller.sessionIds.set(agent.id, sessionId)
              // A lead message can land after the draft session starts but
              // before the provider reports its realized id. The initial
              // steer correctly fails against the draft id and stays queued;
              // flush it now that the running-session registry and controller
              // agree on the real target instead of waiting for the sweep.
              await deliverQueuedMessagesForAgent(controller.runId, agent.id)
            }
          } catch (error) {
            if (error instanceof CoordinatorInstanceCollision) return classifyProviderTurnFailure(error.message)
            // malformed session frame — keep the draft id
          }
        }
      }

      const events = parseProtocolEventsFromWire(buffer)
      for (const event of events) {
        const key = JSON.stringify(event)
        if (seen.has(key)) continue
        seen.add(key)
        if (event.runId !== controller.runId || event.agentId !== agent.id) continue
        try {
          await applyAgentEvent(controller, agent, event)
        } catch (error) {
          // A malformed or out-of-order model control event is not a provider
          // outage. Reject that event and keep draining the healthy turn; the
          // normal work loop will redispatch the authoritative board state.
          await recordProtocolEvent({
            version: AGENT_PROTOCOL_VERSION,
            runId: controller.runId,
            agentId: agent.id,
            type: 'agent.blocked',
            summary: `Coordinator rejected ${event.type}`,
            detail: error instanceof Error ? error.message : String(error),
          }).catch(() => {})
          continue
        }
      }
      if (agent.provider === 'claude') {
        for (const evidence of parseClaudeSdkEvidence(buffer)) {
          if (seenSdkEvidence.has(evidence.key)) continue
          seenSdkEvidence.add(evidence.key)
          await recordClaudeSdkEvidence(controller, agent, coordinatorTaskId, evidence)
        }
      }
      failure ??= providerTurnFailureFromWire(buffer, agent.provider)
    }
  } catch (err) {
    failure = classifyProviderTurnFailure(err instanceof Error ? err.message : 'Worker stream failed')
  }
  if (stalled) {
    failure ??= classifyProviderTurnFailure(`Provider ${stallReason()}`)
    // The abandoned reader.read() may still resolve later against a stream
    // that never ends; cancel it so the underlying connection actually closes
    // instead of leaking. Race the session interrupt the same way
    // stopProtocolRun does — a wedged provider SDK/socket must not block
    // reporting the failure back to the work loop.
    await reader.cancel().catch(() => {})
    const sessionId = controller.sessionIds.get(agent.id) ?? agent.sessionId
    if (sessionId) {
      await Promise.race([
        interruptRunningSession(sessionId, undefined, false, agent).catch(() => {}),
        new Promise<void>((resolve) => setTimeout(resolve, SESSION_INTERRUPT_TIMEOUT_MS)),
      ])
    }
  }
  if (!failure && expectsStreamEvidence && !streamEvidence) {
    failure = classifyProviderTurnFailure('Provider stream closed without turn output after submission')
  }
  await recordCodexStreamSpend(agent, buffer, controller.sessionIds.get(agent.id) ?? agent.sessionId)
  return failure
}

/** Event application with coordinator-side gating (doc: TaskCompleted hook semantics). */
async function applyAgentEvent(controller: RunController, agent: ProtocolAgent, event: AgentProtocolEvent): Promise<void> {
  let appliedEvent = event
  let expectedClaimGeneration: number | undefined
  if (event.type === 'task.completed' && event.taskId) {
    const completionDb = await getDatabase()
    const initial = completionDb.prepare('SELECT claim_generation FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, event.taskId) as
      Row | undefined
    expectedClaimGeneration = Number(initial?.claim_generation)
    assertTaskCompletionCurrentSync(completionDb, controller.runId, agent.id, event.taskId, expectedClaimGeneration)
    assertNoReplyObligationsSync(completionDb, controller.runId, agent.id)
    if (agent.role === 'teammate' && controller.requirePlanApproval) {
      const db = await getDatabase()
      if (!taskPlanApprovedSync(db, controller.runId, event.taskId)) {
        const note = `Completion of ${event.taskId} was REJECTED: this run requires lead plan approval before implementation. Emit \`task.planned\` with your approach and wait for \`plan.approved\` before completing.`
        controller.dispatchNotes.set(agent.id, note)
        await recordProtocolEvent({
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId: agent.id,
          type: 'agent.blocked',
          taskId: event.taskId,
          summary: `task.completed rejected — plan approval required`,
          detail: note,
        })
        return
      }
    }
    const uncovered = agent.role === 'teammate' ? await completionGateFailure(controller.runId, agent.id, agent.worktreePath) : null
    if (uncovered) {
      const note = `Completion of ${event.taskId} was REJECTED: your worktree has changes outside your locked paths (${uncovered.slice(0, 6).join(', ')}). Request the locks with \`lock.requested\` or revert those files, then complete again.`
      controller.dispatchNotes.set(agent.id, note)
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: agent.id,
        type: 'agent.blocked',
        taskId: event.taskId,
        paths: uncovered,
        summary: `task.completed rejected — changes outside granted locks`,
        detail: note,
      })
      return
    }
    const db = await getDatabase()
    const taskRow = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, event.taskId) as Row | undefined
    const task = taskRow ? rowToTask(taskRow) : undefined
    if (task) {
      const actualModel = typeof event.payload?.actualModel === 'string' ? event.payload.actualModel.trim() : undefined
      const needsDecision = normalizeNeedsDecisions(
        Array.isArray(event.payload?.needsDecision) ? (event.payload.needsDecision as ProtocolNeedsDecision[]) : undefined,
      )
      const provenance = receiptProvenance(task, agent, actualModel)
      if (provenance !== 'ok') {
        const note = `Completion of ${event.taskId} was REJECTED: model provenance is ${provenance}; requested ${task.requestedProvider ?? agent.provider}/${task.requestedModel ?? 'default'}, actual ${agent.provider}/${actualModel ?? 'unknown'}.`
        controller.dispatchNotes.set(agent.id, note)
        await recordProtocolEvent({
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId: agent.id,
          type: 'model.drift',
          taskId: event.taskId,
          summary: `task.completed rejected — ${provenance} model provenance`,
          detail: note,
        })
        return
      }
      const openDecisions = needsDecision.filter((decision) => decision.status === 'open')
      if (openDecisions.length > 0 && controller.autonomy !== 'high') {
        const note = `Completion of ${event.taskId} was REJECTED: ${openDecisions.length} open decision${openDecisions.length === 1 ? '' : 's'} must be answered or deferred.`
        controller.dispatchNotes.set(agent.id, note)
        await recordProtocolEvent({
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId: agent.id,
          type: 'decision.raised',
          taskId: event.taskId,
          summary: note,
          payload: { decisions: openDecisions },
        })
        return
      }
      const commands = [
        ...new Set([
          ...task.verifyCommands,
          ...controller.acceptanceContract.verificationCommands,
          ...(controller.gateCommand ? [controller.gateCommand] : []),
        ]),
      ]
      const verificationStart = commands.length ? await coordinatorCheckoutRevision(agent.worktreePath).catch(() => undefined) : undefined
      const verification: ProtocolVerificationReceipt[] = []
      for (const command of commands) verification.push(await runVerificationCommand(command, agent.worktreePath))
      const verificationEnd = verificationStart ? await coordinatorCheckoutRevision(agent.worktreePath).catch(() => undefined) : undefined
      const failed = verification.find((entry) => !entry.passed)
      if (failed) {
        const note = `Completion of ${event.taskId} was REJECTED by the quality gate \`${failed.command}\` in your checkout:\n${failed.summary ?? 'command failed'}\nFix the failures, re-run the gate yourself, then complete again.`
        controller.dispatchNotes.set(agent.id, note)
        await recordProtocolEvent({
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId: agent.id,
          type: 'agent.blocked',
          taskId: event.taskId,
          summary: 'task.completed rejected — quality gate failed',
          detail: note,
        })
        return
      }
      const receipt: ProtocolTaskReceipt = {
        requiresIntegration: await isolatedResultRequiresIntegration(agent),
        requestedProvider: task.requestedProvider,
        requestedProviderInstanceId: task.requestedProviderInstanceId,
        requestedModel: task.requestedModel,
        actualProvider: agent.provider,
        actualProviderInstanceId: agent.providerInstanceId,
        actualModel,
        provenance,
        stopReason: openDecisions.length > 0 ? 'needs_decision' : 'completed',
        usage:
          nativeTaskUsageSync(db, controller.runId, task.id) ??
          (event.payload?.usage && typeof event.payload.usage === 'object' ? (event.payload.usage as ProtocolUsageReceipt) : undefined),
        filesChanged: Array.isArray(event.payload?.filesChanged)
          ? event.payload.filesChanged.filter((value): value is string => typeof value === 'string')
          : [],
        commandsRun: commands,
        verification,
        verificationRevision: verificationStart && verificationStart === verificationEnd ? verificationEnd : undefined,
        needsDecision,
        recordedAt: nowIso(),
      }
      appliedEvent = { ...event, payload: { ...event.payload, receipt } }
    }
  }
  await recordProtocolEvent(appliedEvent, expectedClaimGeneration)
}

/** Run the gate in a worktree; null = pass, otherwise the failure output tail. */
function runGateCommand(command: string, cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      '/bin/sh',
      ['-c', command],
      {
        cwd,
        encoding: 'utf8',
        timeout: 5 * 60_000,
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve(null)
          return
        }
        const output = `${String(stdout ?? '')}\n${String(stderr ?? '')}`.trim()
        resolve(output.slice(-1500) || (err instanceof Error ? err.message : 'gate command failed'))
      },
    )
  })
}

function runVerificationCommand(command: string, cwd: string): Promise<ProtocolVerificationReceipt> {
  return new Promise((resolve) => {
    execFile(
      '/bin/sh',
      ['-c', command],
      {
        cwd,
        encoding: 'utf8',
        timeout: 5 * 60_000,
        maxBuffer: 4 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        const output = `${String(stdout ?? '')}\n${String(stderr ?? '')}`.trim()
        const code = err && typeof err === 'object' && 'code' in err && typeof err.code === 'number' ? err.code : err ? 1 : 0
        resolve({
          command,
          passed: !err,
          exitCode: code,
          summary: output.slice(-1500) || (!err ? 'passed' : err instanceof Error ? err.message : 'command failed'),
        })
      },
    )
  })
}

function receiptProvenance(task: ProtocolTask, agent: ProtocolAgent, actualModel?: string): ProtocolTaskReceipt['provenance'] {
  if (task.requestedProviderInstanceId && task.requestedProviderInstanceId !== agent.providerInstanceId) return 'drift'
  if (task.requestedProvider && task.requestedProvider !== agent.provider) return 'drift'
  if (!task.requestedModel) return 'ok'
  if (!actualModel) return 'unverifiable'
  return task.requestedModel === actualModel ? 'ok' : 'drift'
}

function normalizeNeedsDecisions(value: ProtocolNeedsDecision[] | undefined): ProtocolNeedsDecision[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 20).flatMap((entry, index) => {
    if (!entry || typeof entry.question !== 'string' || !entry.question.trim()) return []
    return [
      {
        id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `Q-${index + 1}`,
        question: entry.question.trim(),
        options: Array.isArray(entry.options) ? entry.options.filter((option) => typeof option === 'string' && option.trim()).slice(0, 6) : [],
        assumed: typeof entry.assumed === 'string' && entry.assumed.trim() ? entry.assumed.trim() : undefined,
        impactIfWrong: typeof entry.impactIfWrong === 'string' ? entry.impactIfWrong.trim() : '',
        status: entry.status === 'answered' || entry.status === 'deferred' ? entry.status : 'open',
        answer: typeof entry.answer === 'string' && entry.answer.trim() ? entry.answer.trim() : undefined,
      } satisfies ProtocolNeedsDecision,
    ]
  })
}

async function handleProviderTurnFailure(
  controller: RunController,
  agent: ProtocolAgent,
  failure: ProviderTurnFailure,
  opts: { allowSameProviderRetry?: boolean } = {},
): Promise<'retry' | 'terminal'> {
  if (controller.stopped) return 'terminal'
  if (failure.kind === 'budget_exhausted') {
    await stopProtocolRunForBudget(controller, failure.detail)
    return 'terminal'
  }
  if (opts.allowSameProviderRetry === false) {
    const db = await getDatabase()
    const current = db.prepare('SELECT task_id FROM protocol_agents WHERE run_id = ? AND id = ?').get(controller.runId, agent.id) as Row | undefined
    const owned = current?.task_id
      ? (db.prepare('SELECT id, status, owner_agent_id FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, current.task_id) as
          Row | undefined)
      : undefined
    const taskId = owned?.owner_agent_id === agent.id && !['completed', 'failed', 'cancelled'].includes(String(owned.status)) ? String(owned.id) : undefined
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId: controller.runId,
      agentId: agent.id,
      taskId,
      type: agent.role === 'teammate' && !taskId ? 'learning' : 'agent.blocked',
      summary: `${agent.name} execution observation is uncertain; inspect and reconcile the saved conversation before recovery`,
      detail: failure.detail,
      payload: { failureClass: failure.kind, executionUncertain: true },
    })
    if (agent.role !== 'lead') await dispatchLeadIntervention(controller, { force: true })
    return 'terminal'
  }
  // Same-provider retry resends the identical message text to the SAME
  // session — safe only when the turn never produced any output, since a
  // coord_* tool call already executes (mutates the board) the moment the
  // model calls it, independent of whether the turn later fails. A retry
  // after real output happened (a mid-drainAgentStream stall, or an
  // ambiguous exception that might be mid-turn) risks the model re-issuing a
  // non-idempotent call like coord_create_task a second time. Only the
  // turn-never-started path (HTTP failed to accept the turn at all) can
  // prove that didn't happen. Ambiguous accepted executions are retained above;
  // neither a same-provider retry nor a fresh-session failover resolves them.
  const retryLimit = SAME_PROVIDER_RETRY_LIMITS[failure.kind]
  if (retryLimit !== undefined) {
    const used = controller.sameProviderRetries.get(agent.id) ?? 0
    if (used < retryLimit) {
      controller.sameProviderRetries.set(agent.id, used + 1)
      const delayMs = Math.min(30_000, 1_000 * 2 ** used)
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: agent.id,
        type: 'learning',
        summary: `${agent.name} hit a ${failure.kind} error on ${agent.provider}; retrying the same provider (${used + 1}/${retryLimit}) in ${delayMs}ms`,
        detail: failure.detail,
        payload: { failureClass: failure.kind, provider: agent.provider, attempt: used + 1, retryLimit },
      }).catch(() => {})
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: agent.id,
        type: 'agent.attempt',
        taskId: agent.taskId ?? undefined,
        summary: `${agent.name} retry ${used + 1}/${retryLimit} on ${agent.provider}`,
        payload: { reason: 'retry', ordinal: used + 2, provider: agent.provider, failureClass: failure.kind },
      }).catch(() => {})
      await sleep(delayMs)
      return 'retry'
    }
  }
  const failed = controller.failedProviders.get(agent.id) ?? new Set<ProtocolRun['provider']>()
  failed.add(agent.provider)
  controller.failedProviders.set(agent.id, failed)
  const recoveryDb = await getDatabase()
  const taskRow = agent.taskId
    ? (recoveryDb.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, agent.taskId) as Row | undefined)
    : undefined
  const task = taskRow ? rowToTask(taskRow) : undefined
  const recoveryClaimGeneration = Number(taskRow?.claim_generation)
  const selectionPinned = Boolean(task && (task.requestedProviderInstanceId || task.requestedProvider || task.requestedModel || task.requestedEffort))
  const candidates = selectionPinned
    ? []
    : [...new Set([...controller.teammateProviders, controller.provider])].filter((provider) => provider !== agent.provider && !failed.has(provider))

  for (const provider of candidates) {
    try {
      noteKeyedSideEffect()
      const session = await withProviderInstance(provider, provider, () =>
        createNewViewSession({
          provider,
          cwd: agent.worktreePath,
          title: `${controller.title ?? 'Coordinated run'} · ${agent.name} failover`,
          codexDynamicTools: provider === 'codex' ? buildCoordinatorCodexDynamicTools(agent.role) : undefined,
        }),
      )
      assertCoordinatorSessionInstanceSync(await getDatabase(), session.sessionId, provider)
      const oldSessionId = controller.sessionIds.get(agent.id)
      const canUseInProcessTools = await inProcessToolsAvailable(provider)
      const token = await enqueueWrite((tx) => {
        tx.exec('BEGIN IMMEDIATE')
        try {
          const ts = nowIso()
          const run = tx.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
          const current = tx.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(controller.runId, agent.id) as Row | undefined
          const currentTask = agent.taskId
            ? (tx.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, agent.taskId) as Row | undefined)
            : undefined
          if (
            controller.stopped ||
            !run ||
            !['planning', 'running', 'synthesizing'].includes(String(run.status)) ||
            !current ||
            current.session_id !== (oldSessionId ?? agent.sessionId) ||
            current.provider !== agent.provider ||
            (current.provider_instance_id ?? current.provider) !== (agent.providerInstanceId ?? agent.provider) ||
            (current.task_id ?? undefined) !== agent.taskId ||
            (agent.taskId &&
              (!currentTask ||
                currentTask.owner_agent_id !== agent.id ||
                Number(currentTask.claim_generation) !== recoveryClaimGeneration ||
                ['completed', 'failed', 'cancelled', 'blocked', 'planned'].includes(String(currentTask.status))))
          ) {
            throw new CoordinatorRecoverySuperseded('Recovery no longer owns the current run/session/task')
          }
          assertCoordinatorSessionInstanceSync(tx, session.sessionId, provider)
          tx.prepare(
            'UPDATE protocol_agents SET provider = ?, provider_instance_id = ?, session_id = ?, status = ?, updated_at = ? WHERE id = ? AND run_id = ?',
          ).run(provider, provider, session.sessionId, 'working', ts, agent.id, controller.runId)
          if (agent.role === 'lead') {
            tx.prepare('UPDATE protocol_runs SET provider = ?, updated_at = ? WHERE id = ?').run(provider, ts, controller.runId)
          }
          insertEventSync(tx, {
            version: AGENT_PROTOCOL_VERSION,
            runId: controller.runId,
            agentId: agent.id,
            type: 'learning',
            summary: `${agent.name} failed over from ${agent.provider} to ${provider}`,
            detail: failure.detail,
            payload: { failureClass: failure.kind, fromProvider: agent.provider, toProvider: provider },
            timestamp: ts,
          })
          const priorAttempts = Number(
            (
              tx
                .prepare("SELECT COUNT(*) AS n FROM protocol_events WHERE run_id = ? AND type = 'agent.attempt' AND task_id IS ?")
                .get(controller.runId, agent.taskId ?? null) as Row
            ).n,
          )
          insertEventSync(tx, {
            version: AGENT_PROTOCOL_VERSION,
            runId: controller.runId,
            agentId: agent.id,
            type: 'agent.attempt',
            taskId: agent.taskId ?? undefined,
            summary: `${agent.name} recovered on ${provider} after ${agent.provider} ${failure.kind}`,
            payload: {
              reason: 'provider_recovery',
              ordinal: priorAttempts + 2,
              provider,
              fromProvider: agent.provider,
              failureClass: failure.kind,
            },
            timestamp: ts,
          })
          // Replace the old credential in the same transaction as the agent and
          // attempt records. A duplicate insert used to fail after partial recovery.
          const token = canUseInProcessTools ? rotateSessionParticipantTokenSync(tx, controller.runId, agent.id) : undefined
          if (!canUseInProcessTools) tx.prepare('DELETE FROM protocol_participant_tokens WHERE run_id = ? AND agent_id = ?').run(controller.runId, agent.id)
          tx.exec('COMMIT')
          return token
        } catch (error) {
          tx.exec('ROLLBACK')
          throw error
        }
      })
      // Rebind only after the durable handoff committed. Failed credentials
      // leave the original session, tools, and controller identity intact.
      if (oldSessionId) unregisterCoordinatorToolsForProvider(agent.provider, oldSessionId, agent.providerInstanceId)
      controller.sdkIdentities.delete(agent.id)
      controller.sessionIds.set(agent.id, session.sessionId)
      if (session.isPending) controller.pendingSessions.add(agent.id)
      else controller.pendingSessions.delete(agent.id)
      if (agent.role === 'lead') controller.provider = provider
      if (token) {
        const identity: ExternalProtocolIdentity = { runId: controller.runId, agentId: agent.id, token, role: agent.role }
        registerCoordinatorToolsForProvider(provider, session.sessionId, identity, provider)
        controller.sdkIdentities.set(agent.id, identity)
      }
      recordContextTransfer({
        type: 'failover',
        source: { provider: agent.provider, sessionId: oldSessionId ?? agent.sessionId ?? '' },
        target: { provider, sessionId: session.sessionId },
        strategy: 'fresh_session',
        runId: controller.runId,
        taskId: agent.taskId ?? undefined,
      })
      controller.sameProviderRetries.delete(agent.id)
      return 'retry'
    } catch (error) {
      if (error instanceof CoordinatorRecoverySuperseded) return 'terminal'
      failed.add(provider)
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: agent.id,
        type: 'learning',
        summary: `Provider failover to ${provider} could not start`,
        detail: error instanceof Error ? error.message : String(error),
        payload: { failureClass: 'provider_failure', fromProvider: agent.provider, toProvider: provider },
      }).catch(() => {})
    }
  }

  const detail = `${agent.provider} ${failure.kind}: ${failure.detail}`
  if (agent.role === 'lead') {
    controller.stopped = true
    await enqueueWrite((tx) => {
      const ts = nowIso()
      tx.prepare("UPDATE protocol_runs SET status = 'failed', summary = ?, updated_at = ? WHERE id = ?").run(
        `Lead provider failed and no configured failover was available. ${detail}`,
        ts,
        controller.runId,
      )
      tx.prepare("UPDATE protocol_agents SET status = CASE WHEN id = ? THEN 'failed' ELSE 'stopped' END, updated_at = ? WHERE run_id = ?").run(
        agent.id,
        ts,
        controller.runId,
      )
      insertEventSync(tx, {
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: agent.id,
        type: 'run.status',
        summary: 'Run failed: lead provider unavailable and failover exhausted',
        detail,
        payload: { status: 'failed', failureClass: failure.kind },
        timestamp: ts,
      })
    })
    controllers.delete(controller.runId)
    return 'terminal'
  }

  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: controller.runId,
    agentId: agent.id,
    type: 'agent.blocked',
    taskId: agent.taskId,
    summary: selectionPinned
      ? `${agent.name} provider failed; task has explicit provider/model/effort selection. Explicitly reassign to change that selection.`
      : `${agent.name} provider failed and no configured failover was available`,
    detail,
    payload: { failureClass: failure.kind },
  })
  await dispatchLeadIntervention(controller, { force: true })
  return 'terminal'
}

async function dispatchAgentTurn(
  controller: RunController,
  agentId: string,
  message: string,
  opts: { permissionMode?: 'plan'; inboxMessageIds?: string[] } = {},
): Promise<void> {
  if (controller.stopped || controller.interactiveLeadId === agentId || controller.turnInFlight.has(agentId)) return
  controller.turnInFlight.add(agentId)
  let retryAfterFailover = false
  let providerFailureHandled = false
  let activeAgent: ProtocolAgent | null = null
  let durableDispatch = false
  let dispatchSettled = false
  let executionAttemptId: string | undefined
  for (const messageId of opts.inboxMessageIds ?? []) inboxDispatchInFlight.add(messageId)
  try {
    const db = await getDatabase()
    const agentRow = db.prepare('SELECT * FROM protocol_agents WHERE id = ? AND run_id = ?').get(agentId, controller.runId) as Row | undefined
    if (!agentRow) return
    const agent = rowToAgent(agentRow)
    if (agent.sessionId.startsWith('external:') && !controller.sessionIds.has(agentId)) return
    activeAgent = agent
    if (unresolvedExecutionAttempt(db, controller.runId, agentId)) {
      providerFailureHandled = true
      return
    }
    const activeTaskRow = agent.taskId
      ? (db.prepare('SELECT * FROM protocol_tasks WHERE id = ? AND run_id = ?').get(agent.taskId, controller.runId) as Row | undefined)
      : undefined
    const task = activeTaskRow ? rowToTask(activeTaskRow) : null
    if (task?.blockedBy.length) {
      const tasksById = new Map(listTasksSync(db, controller.runId).map((entry) => [entry.id, entry]))
      const integration = dependencyIntegrationBlockerSync(db, task, tasksById, agent.worktreePath)
      if (integration) {
        providerFailureHandled = true
        await recordProtocolEvent({
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId: agent.id,
          type: 'agent.blocked',
          taskId: task.id,
          summary: integration,
        })
        return
      }
    }
    const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
    if (!runRow) return
    const run = rowToRun(runRow)
    const budgetReason = budgetExceededReasonSync(db, run)
    if (budgetReason) {
      providerFailureHandled = true
      await stopProtocolRunForBudget(controller, budgetReason)
      return
    }
    const inheritsSelection =
      agent.provider === controller.modelSource?.provider && (agent.providerInstanceId ?? agent.provider) === controller.modelSource.providerInstanceId
    const model = task?.requestedModel ?? (inheritsSelection ? controller.model : undefined)
    const effort =
      task?.requestedEffort ?? (inheritsSelection && (!task?.requestedModel || task.requestedModel === controller.model) ? controller.effort : undefined)
    const taskBudgetTokens = remainingTokenBudgetSync(db, run)
    const maxBudgetUsd = remainingCostBudgetSync(db, run)
    const sessionId = controller.sessionIds.get(agent.id) ?? agent.sessionId
    const deferForCooldown = async () => {
      const result = await enqueueWrite((tx) => {
        const cooldown = readProviderCooldown(tx, agent.provider, agent.providerInstanceId ?? agent.provider)
        if (!cooldown?.active) return null
        const inserted = deferCooldownDispatch(tx, {
          runId: controller.runId,
          agentId,
          sessionId,
          taskId: agent.taskId ?? null,
          claimGeneration: activeTaskRow ? Number(activeTaskRow.claim_generation) : null,
          provider: agent.provider,
          providerInstanceId: agent.providerInstanceId ?? agent.provider,
          message,
          options: opts,
        })
        return { cooldown, inserted }
      })
      if (!result) return false
      if (result.inserted)
        await recordProtocolEvent({
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId,
          taskId: agent.taskId,
          type: 'learning',
          summary: `${agent.name} dispatch deferred until provider cooldown ${result.cooldown.retryAt}`,
          payload: { providerCooldown: result.cooldown, dispatchDeferred: true },
        })
      return true
    }
    if (await deferForCooldown()) {
      providerFailureHandled = true
      return
    }
    {
      const reserved = await enqueueWrite((tx) =>
        tx
          .prepare(
            `INSERT OR IGNORE INTO protocol_interactive_dispatches
        (run_id, agent_id, task_id, created_at) VALUES (?, ?, ?, ?)`,
          )
          .run(controller.runId, agentId, agent.taskId ?? null, nowIso()),
      )
      if (!reserved.changes) {
        providerFailureHandled = true
        return
      }
      durableDispatch = true
    }
    await resolveProviderInstance(agent.providerInstanceId ?? agent.provider, agent.provider)
    // An ACP agent is offered its coord_* tools as an MCP server and is free to
    // ignore it — GitHub Copilot's ACP mode never starts a stdio server it is
    // handed. Codex can also encounter an unbound external MCP client. The
    // shell fallback reaches the bridge as this exact managed participant.
    let renderedMessage = message
    const sdkIdentity = agent.provider === 'acp' || agent.provider === 'codex' ? controller.sdkIdentities.get(agent.id) : undefined
    if (sdkIdentity) {
      const client = await getCoordinatorBridgeUrl()
        .then((url) => writeCoordinatorSessionClient(path.join(DATA_DIR, 'session-bindings'), url, sdkIdentity))
        .catch(() => null)
      if (client) {
        // ACP permission is scoped to the exact authenticated client invocation.
        if (agent.provider === 'acp') {
          setAcpPermissionRule(
            sessionId,
            (request) =>
              request.toolCall.kind === 'execute' &&
              isCoordinatorClientInvocation((request.toolCall.rawInput as { command?: unknown } | null | undefined)?.command, client),
          )
        }
        renderedMessage += `\nHost-supplied session client, for when coord_* tools are absent or unbound: ${client} TOOL_NAME 'JSON_ARGUMENTS'. For example coord_status with {"view":"actionable"}, or coord_complete_task with {"task_id":"…","summary":"…","request_id":"unique-stable-key"}. Reuse the same request_id after an uncertain result. The binding is private; do not read or print it.`
      }
    }
    const isPending = controller.pendingSessions.has(agent.id)
    controller.pendingSessions.delete(agent.id)
    executionAttemptId = await enqueueWrite((tx) =>
      beginExecutionAttempt(tx, {
        runId: controller.runId,
        agentId: agent.id,
        taskId: agent.taskId ?? null,
        sessionId,
        provider: agent.provider,
        providerInstanceId: agent.providerInstanceId ?? agent.provider,
        claimGeneration: activeTaskRow ? Number(activeTaskRow.claim_generation) : null,
      }),
    )
    noteKeyedSideEffect()
    // Persist submission before calling the provider: a crash across this call
    // is uncertain even when no response was observed locally.
    await enqueueWrite((tx) => updateExecutionAttempt(tx, executionAttemptId!, 'submitted'))
    let embeddedAssignmentMail: string[] = []
    if (agent.role === 'teammate' && task && activeTaskRow && controller.sdkIdentities.has(agent.id)) {
      const current = db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, task.id) as Row | undefined
      if (
        current?.owner_agent_id === agent.id &&
        current.claim_generation === activeTaskRow.claim_generation &&
        ['claimed', 'planning', 'in_progress', 'blocked'].includes(String(current.status))
      ) {
        const grantedPaths = (
          db
            .prepare(
              `SELECT path FROM protocol_locks WHERE run_id = ? AND task_id = ?
          AND agent_id = ? AND status = 'active' AND mode = 'write' AND lease_expires_at > ? ORDER BY path`,
            )
            .all(controller.runId, task.id, agent.id, nowIso()) as Row[]
        ).map((lock) => String(lock.path))
        const currentTask = rowToTask(current)
        const brief = sdkAssignmentBrief(currentTask, grantedPaths, opts.permissionMode === 'plan')
        const coveredBody =
          brief && currentTask.paths.every((path) => grantedPaths.includes(path))
            ? delegationMailBody(task.id, currentTask.title, currentTask.prompt, currentTask.paths, currentTask.verifyCommands)
            : null
        const mailbox = db
          .prepare(
            `SELECT id, delivered_at IS NULL AS unread,
          reply_required = 1 AND resolved_at IS NULL AS reply_owed,
          delivered_at IS NULL AND kind = 'request' AND reply_required = 0 AND
          correlation_id = ? AND body = ? AS embedded
          FROM protocol_messages WHERE run_id = ? AND to_agent_id = ?
          AND (delivered_at IS NULL OR (reply_required = 1 AND resolved_at IS NULL))`,
          )
          .all(`coordinator-assignment:${task.id}`, coveredBody, controller.runId, agent.id) as Row[]
        embeddedAssignmentMail = mailbox.filter((row) => row.embedded).map((row) => String(row.id))
        renderedMessage +=
          '\n\n' +
          formatSdkAssignment({
            task: currentTask,
            brief,
            unread: mailbox.some((row) => row.unread && !row.embedded),
            deliveredReplyRequired: mailbox.some((row) => row.reply_owed && !row.unread),
          })
      }
    }
    const response = await withProviderInstance(agent.providerInstanceId ?? agent.provider, agent.provider, () =>
      streamViewSessionTurn({
        sessionId,
        signal: new AbortController().signal,
        provider: agent.provider,
        body: {
          message: renderedMessage,
          provider: agent.provider,
          cwd: agent.worktreePath,
          isPendingSession: isPending ? true : undefined,
          model,
          effort,
          taskBudgetTokens,
          maxBudgetUsd,
          ...(agent.provider === 'claude' && task?.claudeAgentPolicy ? { claudeAgentPolicy: task.claudeAgentPolicy } : {}),
          detachOnClientAbort: true,
          ...(opts.permissionMode && agent.provider === 'claude' ? { permissionMode: opts.permissionMode } : {}),
        },
      }),
    )
    if (!response.ok) {
      const failure = {
        ...classifyProviderTurnFailure(`Failed to start turn: HTTP ${response.status} ${response.statusText}`),
        retryAt: providerRetryAt(response.headers.get('retry-after')),
      }
      await enqueueWrite((tx) => updateExecutionAttempt(tx, executionAttemptId!, 'rejected', failure))
      dispatchSettled = true
      providerFailureHandled = true
      if (failure.kind === 'rate_limited' && (await deferForCooldown())) return
      retryAfterFailover = (await handleProviderTurnFailure(controller, agent, failure)) === 'retry'
      return
    }
    // Legacy preambles contain this exact inbox batch, so acceptance delivers
    // it. SDK prompts leave regular mail for the inbox tool or live steering.
    // Their embedded assignment notices are acknowledged only after settlement.
    if (opts.inboxMessageIds?.length && !controller.sdkIdentities.has(agent.id)) {
      await enqueueWrite((tx) => acknowledgeInboxSync(tx, controller.runId, agent.id, opts.inboxMessageIds!))
    }
    const failure = await drainAgentStream(controller, agent, response)
    if (failure) {
      await enqueueWrite((tx) => updateExecutionAttempt(tx, executionAttemptId!, 'uncertain', failure))
      providerFailureHandled = true
      retryAfterFailover = (await handleProviderTurnFailure(controller, agent, failure, { allowSameProviderRetry: false })) === 'retry'
    } else {
      await enqueueWrite((tx) => {
        updateExecutionAttempt(tx, executionAttemptId!, 'settled')
        acknowledgeInboxSync(tx, controller.runId, agent.id, embeddedAssignmentMail)
      })
      dispatchSettled = true
      controller.sameProviderRetries.delete(agent.id)
    }
  } catch (error) {
    if (executionAttemptId)
      await enqueueWrite((tx) =>
        updateExecutionAttempt(tx, executionAttemptId!, 'uncertain', classifyProviderTurnFailure(error instanceof Error ? error.message : String(error))),
      ).catch(() => {})
    if (activeAgent && !providerFailureHandled) {
      providerFailureHandled = true
      try {
        retryAfterFailover =
          (await handleProviderTurnFailure(
            controller,
            activeAgent,
            classifyProviderTurnFailure(error instanceof Error ? error.message : String(error)),
            // Ambiguous origin — could be a pre-stream setup failure (safe to
            // retry) or an exception thrown mid-drainAgentStream after real
            // output (unsafe). Default conservative; see the allowSameProviderRetry
            // doc comment on handleProviderTurnFailure.
            { allowSameProviderRetry: false },
          )) === 'retry'
      } catch (failoverError) {
        await recordProtocolEvent({
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId,
          type: 'agent.blocked',
          summary: `Coordinator dispatch and failover failed: ${failoverError instanceof Error ? failoverError.message : String(failoverError)}`,
        }).catch(() => {})
      }
    }
  } finally {
    if (durableDispatch && dispatchSettled)
      await enqueueWrite((tx) => tx.prepare('DELETE FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').run(controller.runId, agentId))
    if (durableDispatch && !dispatchSettled) {
      retryAfterFailover = false
      providerFailureHandled = true
    }
    for (const messageId of opts.inboxMessageIds ?? []) inboxDispatchInFlight.delete(messageId)
    controller.turnInFlight.delete(agentId)
    if (retryAfterFailover && !controller.stopped) {
      void dispatchAgentTurn(controller, agentId, message, { permissionMode: opts.permissionMode })
    } else if (!providerFailureHandled) {
      await handleAgentTurnEnd(controller, agentId).catch(() => {})
    }
  }
}

/** A settings change is explicit permission to resume only safely observed work. */
async function flushProviderCooldownDispatches(): Promise<void> {
  const db = await getDatabase()
  for (const controller of controllers.values()) {
    if (controller.stopped || foreignInteractiveHostSync(db, controller.runId)) continue
    for (const deferred of readCooldownDispatches(db, controller.runId)) {
      if (readProviderCooldown(db, deferred.provider, deferred.providerInstanceId)?.active || controller.turnInFlight.has(deferred.agentId)) continue
      const run = db.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
      const agent = db.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(controller.runId, deferred.agentId) as Row | undefined
      const task = deferred.taskId
        ? (db.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, deferred.taskId) as Row | undefined)
        : undefined
      const current =
        run &&
        ['planning', 'running', 'synthesizing'].includes(String(run.status)) &&
        agent &&
        agent.session_id === deferred.sessionId &&
        agent.provider === deferred.provider &&
        (agent.provider_instance_id ?? agent.provider) === deferred.providerInstanceId &&
        (agent.task_id ?? null) === deferred.taskId &&
        (!deferred.taskId ||
          (task &&
            task.owner_agent_id === agent.id &&
            Number(task.claim_generation) === deferred.claimGeneration &&
            !['completed', 'failed', 'cancelled'].includes(String(task.status))))
      if (!current) {
        await enqueueWrite((tx) =>
          tx
            .prepare(
              `DELETE FROM protocol_cooldown_dispatches WHERE run_id = ? AND agent_id = ?
          AND session_id = ? AND task_id IS ? AND claim_generation IS ? AND provider = ? AND provider_instance_id = ? AND message = ? AND options_json = ?`,
            )
            .run(
              controller.runId,
              deferred.agentId,
              deferred.sessionId,
              deferred.taskId,
              deferred.claimGeneration,
              deferred.provider,
              deferred.providerInstanceId,
              deferred.message,
              JSON.stringify(deferred.options),
            ),
        )
        continue
      }
      if (
        agent.turn_active ||
        unresolvedExecutionAttempt(db, controller.runId, deferred.agentId) ||
        (task && ['blocked', 'planned'].includes(String(task.status)))
      )
        continue
      const { readViewSessionRunning } = await import('./sessionBackend')
      const native = await withProviderInstance(deferred.providerInstanceId, deferred.provider as AgentProvider, () =>
        readViewSessionRunning(deferred.sessionId),
      )
      if (native.running || native.pendingPermissions.length || native.pendingPrompts.length) continue
      const removed = await enqueueWrite((tx) => {
        if (readProviderCooldown(tx, deferred.provider, deferred.providerInstanceId)?.active) return false
        const freshRun = tx.prepare('SELECT status FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
        const freshAgent = tx.prepare('SELECT * FROM protocol_agents WHERE run_id = ? AND id = ?').get(controller.runId, deferred.agentId) as Row | undefined
        const freshTask = deferred.taskId
          ? (tx.prepare('SELECT * FROM protocol_tasks WHERE run_id = ? AND id = ?').get(controller.runId, deferred.taskId) as Row | undefined)
          : undefined
        const stillCurrent =
          freshRun &&
          ['planning', 'running', 'synthesizing'].includes(String(freshRun.status)) &&
          freshAgent &&
          freshAgent.session_id === deferred.sessionId &&
          freshAgent.provider === deferred.provider &&
          (freshAgent.provider_instance_id ?? freshAgent.provider) === deferred.providerInstanceId &&
          (freshAgent.task_id ?? null) === deferred.taskId &&
          (!deferred.taskId ||
            (freshTask &&
              freshTask.owner_agent_id === freshAgent.id &&
              Number(freshTask.claim_generation) === deferred.claimGeneration &&
              !['completed', 'failed', 'cancelled', 'blocked', 'planned'].includes(String(freshTask.status)))) &&
          !freshAgent.turn_active &&
          !unresolvedExecutionAttempt(tx, controller.runId, deferred.agentId)
        if (!stillCurrent) return false
        return Boolean(
          tx
            .prepare(
              `DELETE FROM protocol_cooldown_dispatches WHERE run_id = ? AND agent_id = ?
          AND session_id = ? AND task_id IS ? AND claim_generation IS ? AND provider = ? AND provider_instance_id = ? AND message = ? AND options_json = ?`,
            )
            .run(
              controller.runId,
              deferred.agentId,
              deferred.sessionId,
              deferred.taskId,
              deferred.claimGeneration,
              deferred.provider,
              deferred.providerInstanceId,
              deferred.message,
              JSON.stringify(deferred.options),
            ).changes,
        )
      })
      if (removed) void dispatchAgentTurn(controller, deferred.agentId, deferred.message, deferred.options)
    }
  }
}

async function resumeResourceScheduling(controller: RunController): Promise<void> {
  if (controller.stopped) return
  const db = await getDatabase()
  const run = readSnapshotSync(db, controller.runId)?.run
  if (!run || budgetExceededReasonSync(db, run)) return
  for (const agent of listAgentsSync(db, controller.runId)) {
    if (
      !controller.sessionIds.has(agent.id) ||
      controller.turnInFlight.has(agent.id) ||
      db.prepare('SELECT 1 FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(controller.runId, agent.id)
    )
      continue
    const owned = agent.taskId ? listTasksSync(db, controller.runId).find((task) => task.id === agent.taskId) : undefined
    if (owned && (['blocked', 'planned'].includes(owned.status) || owned.receipt?.needsDecision?.some((decision) => decision.status === 'open'))) continue
    const task = agent.taskId || (await enqueueWrite((tx) => claimTaskSync(tx, controller.runId, agent.id)))
    if (task) void dispatchTeammateWork(controller, agent.id).catch(() => {})
  }
}

async function stopProtocolRunForBudget(controller: RunController, reason: string): Promise<void> {
  if (controller.stopped) return
  if (controller.interactiveLeadId) {
    await enqueueWrite((db) => {
      const previous = db
        .prepare(
          "SELECT payload_json FROM protocol_events WHERE run_id = ? AND type = 'run.status' AND json_extract(payload_json, '$.budgetPaused') IS NOT NULL ORDER BY rowid DESC LIMIT 1",
        )
        .get(controller.runId) as Row | undefined
      const state = parseJsonObject<{ budgetPaused?: boolean; reason?: string }>(previous?.payload_json)
      if (state?.budgetPaused && state.reason === reason) return
      insertEventSync(db, {
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: 'coordinator',
        type: 'run.status',
        summary: `Coordinator paused further provider scheduling: ${reason}`,
        payload: { budgetPaused: true, reason },
      })
    })
    notifyRunChanged(controller.runId)
    return
  }
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: controller.runId,
    agentId: 'coordinator',
    type: 'run.status',
    summary: `Coordinator stopped further provider spend: ${reason}`,
    payload: { status: 'stopped', budgetExceeded: true },
  }).catch(() => {})
  await stopProtocolRun(controller.runId)
}

/** Compose and dispatch an assigned work turn (teammate or explicit lead task). */
async function dispatchTeammateWork(controller: RunController, agentId: string): Promise<void> {
  const db = await getDatabase()
  if (
    controller.interactiveLeadId &&
    db.prepare('SELECT 1 FROM protocol_interactive_dispatches WHERE run_id = ? AND agent_id = ?').get(controller.runId, agentId)
  )
    return
  const agents = listAgentsSync(db, controller.runId)
  const agentsById = new Map(agents.map((entry) => [entry.id, entry]))
  const agent = agentsById.get(agentId)
  if (!agent || (agent.sessionId.startsWith('external:') && !controller.sessionIds.has(agentId))) return
  if (agent.role === 'teammate' && !controller.sessionIds.has(agentId)) return
  const tasks = listTasksSync(db, controller.runId)
  // Blocked tasks stay dispatchable: a woken teammate resumes the task its
  // inbox advice is about, rather than being told to claim something else.
  const task =
    tasks.find(
      (entry) =>
        entry.id === agent.taskId &&
        (entry.status === 'claimed' ||
          entry.status === 'planning' ||
          entry.status === 'planned' ||
          entry.status === 'in_progress' ||
          entry.status === 'blocked'),
    ) ?? null
  const note = controller.dispatchNotes.get(agentId)

  if (task && agent.role === 'teammate' && shouldPlanTaskSync(db, controller, task)) {
    const planState = taskPlanStateSync(db, controller.runId, task.id)
    if (planState === 'awaiting' || task.status === 'planned') return
    const inbox = await enqueueWrite((tx) => takeInboxSync(tx, controller.runId, agentId))
    controller.dispatchNotes.delete(agentId)
    await enqueueWrite((tx) => {
      const ts = nowIso()
      tx.prepare("UPDATE protocol_tasks SET status = 'planning', updated_at = ? WHERE id = ? AND run_id = ?").run(ts, task.id, controller.runId)
      setAgentStatusSync(tx, controller.runId, agent.id, 'working', ts)
    })
    const message = controller.sdkIdentities.has(agentId)
      ? buildSdkToolsTickPrompt({
          runId: controller.runId,
          agent,
          cwd: agent.worktreePath,
          note: `THIS TURN IS PLAN-ONLY for ${task.id} — ${task.title}. Do not edit files. Study the repo read-only, then call coord_submit_plan with your approach; wait for lead approval before implementing.${note ? ` ${note}` : ''}`,
        })
      : buildTeammatePlanPreamble({
          runId: controller.runId,
          agent,
          cwd: agent.worktreePath,
          roster: agents,
          task,
          allTasks: tasks,
          inbox,
          agentsById,
          note,
          useWorktrees: controller.useWorktrees,
        })
    void dispatchAgentTurn(controller, agentId, message, {
      permissionMode: 'plan',
      inboxMessageIds: inbox.map((entry) => entry.id),
    })
    return
  }

  const inbox = await enqueueWrite((tx) => takeInboxSync(tx, controller.runId, agentId))
  if (
    !task &&
    !note &&
    !inbox.length &&
    !db
      .prepare(
        `SELECT 1 FROM protocol_messages
      WHERE run_id = ? AND to_agent_id = ? AND reply_required = 1 AND resolved_at IS NULL LIMIT 1`,
      )
      .get(controller.runId, agentId)
  )
    return
  controller.dispatchNotes.delete(agentId)
  const message = controller.sdkIdentities.has(agentId)
    ? buildSdkToolsTickPrompt({ runId: controller.runId, agent, cwd: agent.worktreePath, note })
    : buildTeammateTurnPreamble({
        runId: controller.runId,
        agent,
        cwd: agent.worktreePath,
        roster: agents,
        task,
        allTasks: tasks,
        inbox,
        agentsById,
        note,
        gateCommand: controller.gateCommand,
        requirePlanApproval: controller.requirePlanApproval,
        useWorktrees: controller.useWorktrees,
      })
  void dispatchAgentTurn(controller, agentId, message, { inboxMessageIds: inbox.map((entry) => entry.id) })
}

/**
 * Work loop: when a teammate's turn ends — finished mid-task (nudge once, then
 * block + tell the lead), or between tasks (self-claim the next unblocked one)
 * — and kick off synthesis when the whole board is terminal.
 */
async function handleAgentTurnEnd(controller: RunController, agentId: string): Promise<void> {
  if (controller.stopped) return
  const db = await getDatabase()
  if (controller.interactiveLeadId) {
    const run = readSnapshotSync(db, controller.runId)?.run
    const reason = run && budgetExceededReasonSync(db, run)
    if (reason) {
      await stopProtocolRunForBudget(controller, reason)
      return
    }
  }
  const agents = listAgentsSync(db, controller.runId)
  const agent = agents.find((entry) => entry.id === agentId)
  if (!agent) return

  if (agent.role === 'lead') {
    await handleLeadTurnEnd(controller)
    return
  }

  const tasks = listTasksSync(db, controller.runId)
  const owned = tasks.find(
    (task) =>
      task.ownerAgentId === agentId && (task.status === 'claimed' || task.status === 'planning' || task.status === 'in_progress' || task.status === 'blocked'),
  )

  if (owned) {
    // Explicitly waiting for input is not a stalled turn. Mail delivery wakes
    // this same task when advice arrives; nudging now would spend a turn with
    // no new information and can eventually replace the real blocker.
    if (owned.status === 'blocked') return
    const nudgeKey = `${agentId}:${owned.id}`
    const used = controller.nudges.get(nudgeKey) ?? 0
    if (used < MAX_TURN_NUDGES) {
      controller.nudges.set(nudgeKey, used + 1)
      if (!controller.dispatchNotes.has(agentId)) {
        controller.dispatchNotes.set(
          agentId,
          `Your previous turn ended while ${owned.id} was still open. Continue the task, or emit task.failed / agent.blocked with the reason.`,
        )
      }
      await dispatchTeammateWork(controller, agentId)
      return
    }
    if (controller.interventionsUsed >= MAX_LEAD_INTERVENTIONS) {
      // Intervention budget spent — fail the task so the run can still reach
      // synthesis instead of stalling forever on one stuck teammate.
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId,
        type: 'task.failed',
        taskId: owned.id,
        summary: `${owned.id} auto-failed: ${agent.name} stalled and the lead intervention budget is exhausted`,
      })
      await maybeStartSynthesis(controller)
      return
    }
    // Out of nudges: surface it (doc: idle teammates notify the lead). The
    // message wakes the lead for an intervention turn.
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId: controller.runId,
      agentId,
      type: 'agent.blocked',
      taskId: owned.id,
      summary: `${agent.name} stalled on ${owned.id} after ${MAX_TURN_NUDGES + 1} turns`,
      payload: { stalled: true },
    })
    return
  }

  const awaitingPlanApproval = tasks.find((task) => task.ownerAgentId === agentId && task.status === 'planned' && controller.requirePlanApproval)
  if (awaitingPlanApproval) {
    await dispatchLeadIntervention(controller)
    return
  }

  // Between tasks: self-claim the next pending unblocked task.
  const claimed = await enqueueWrite((tx) => claimTaskSync(tx, controller.runId, agentId))
  if (claimed) {
    await dispatchTeammateWork(controller, agentId)
    return
  }

  // Nothing left for this teammate.
  await enqueueWrite((tx) => {
    setAgentStatusSync(tx, controller.runId, agentId, 'done', nowIso())
  })
  if (!(await staffMissingPinnedLane(controller))) {
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId: controller.runId,
      agentId,
      type: 'message',
      to: 'lead',
      summary: `${agent.name} finished — no claimable tasks remain.`,
      payload: { kind: controller.interactiveLeadId ? 'status' : 'request' },
    })
  }
  await dispatchClaimableLeadTask(controller)
  await maybeStartSynthesis(controller)
}

/** Claim and run a playbook's explicit lead lane once its phase barrier opens. */
async function dispatchClaimableLeadTask(controller: RunController): Promise<boolean> {
  if (controller.interactiveLeadId || controller.stopped || controller.synthesisStarted || controller.turnInFlight.has('lead')) return false
  const db = await getDatabase()
  const lead = listAgentsSync(db, controller.runId).find((agent) => agent.role === 'lead')
  if (!lead) return false
  const task = await enqueueWrite((tx) => claimTaskSync(tx, controller.runId, lead.id))
  if (!task) return false
  await dispatchTeammateWork(controller, lead.id)
  return true
}

async function maybeStartSynthesis(controller: RunController): Promise<void> {
  if (controller.interactiveLeadId) return
  if (controller.stopped || controller.synthesisStarted) return
  const db = await getDatabase()
  const lead = listAgentsSync(db, controller.runId).find((agent) => agent.role === 'lead')
  if (!lead) return
  // A lead can fail obsolete tasks and create replacements in one streamed
  // intervention. Starting synthesis between those events races the stream
  // and turns the intervention itself into a bogus final synthesis turn.
  if (controller.turnInFlight.has(lead.id)) return
  const tasks = listTasksSync(db, controller.runId)
  if (await maybePauseAtPhaseGate(controller.runId)) return
  const unfinished = tasks.some((task) => task.status !== 'completed' && task.status !== 'failed' && task.status !== 'cancelled')
  if (tasks.length === 0 || unfinished) return
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
  if (!runRow) return
  const run = rowToRun(runRow)
  if (run.requireReview && run.review.status !== 'approved') {
    const ts = nowIso()
    await enqueueWrite((tx) => {
      const review: ProtocolReviewReport = { status: 'pending' }
      tx.prepare("UPDATE protocol_runs SET status = 'blocked', review_json = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(review), ts, controller.runId)
      insertEventSync(tx, {
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: lead.id,
        type: 'review.requested',
        summary: 'Mechanical validation is complete; judgment review is required',
        timestamp: ts,
      })
      refreshRunArtifactsSync(tx, controller.runId)
    })
    const reviewPrompt = buildSdkToolsTickPrompt({
      runId: controller.runId,
      agent: lead,
      cwd: lead.worktreePath,
      note: 'All tasks are terminal and mechanically validated. Perform judgment review against the acceptance contract and receipts, then call coord_review_run with approved=true or approved=false and concrete findings.',
    })
    void dispatchAgentTurn(controller, lead.id, reviewPrompt)
    return
  }
  const findingFloor =
    Number(
      (
        db
          .prepare("SELECT COALESCE(MAX(rowid), 0) AS rowid FROM protocol_events WHERE run_id = ? AND agent_id = ? AND type = 'finding'")
          .get(controller.runId, lead.id) as Row | undefined
      )?.rowid,
    ) || 0
  controller.synthesisStarted = true
  controller.synthesisFindingFloorRowid = findingFloor
  await enqueueWrite((tx) => {
    tx.prepare('UPDATE protocol_runs SET status = ?, updated_at = ? WHERE id = ?').run('synthesizing', nowIso(), controller.runId)
  })
  const agents = listAgentsSync(db, controller.runId)
  const agentsById = new Map(agents.map((agent) => [agent.id, agent]))
  const knowledgeRows = db
    .prepare("SELECT * FROM protocol_events WHERE run_id = ? AND type IN ('finding', 'learning') ORDER BY created_at ASC LIMIT 120")
    .all(controller.runId) as Row[]
  const message = controller.sdkIdentities.has(lead.id)
    ? buildSdkToolsTickPrompt({
        runId: controller.runId,
        agent: lead,
        cwd: lead.worktreePath,
        note: `All tasks are terminal. Review coord_status (task results and every finding/learning) against the original objective — "${run.prompt}" — reconcile findings, run any final integration checks, then call coord_finalize_run with a concise synthesis: what was done, what was learned, what remains, and any risks.`,
      })
    : buildLeadSynthesisPreamble({
        runId: controller.runId,
        agent: lead,
        cwd: lead.worktreePath,
        prompt: run.prompt,
        tasks,
        knowledge: knowledgeRows.map((row) => ({
          agentId: String(row.agent_id),
          type: String(row.type),
          summary: typeof row.summary === 'string' ? row.summary : undefined,
          detail: typeof row.detail === 'string' ? row.detail : undefined,
        })),
        agentsById,
        useWorktrees: controller.useWorktrees,
      })
  void dispatchAgentTurn(controller, lead.id, message)
}

async function handleLeadTurnEnd(controller: RunController): Promise<void> {
  if (controller.interactiveLeadId) return
  const db = await getDatabase()
  const runRow = db.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
  if (!runRow) return
  const run = rowToRun(runRow)

  if (run.status === 'planning' || (!controller.executionStarted && run.status === 'running')) {
    await beginExecutionPhase(controller)
    return
  }

  if (run.status === 'running') {
    const leadId = run.leadAgentId ?? 'lead'
    const owned = listTasksSync(db, controller.runId).find(
      (task) => task.ownerAgentId === leadId && ['claimed', 'in_progress', 'blocked'].includes(task.status),
    )
    if (owned) {
      const nudgeKey = `${leadId}:${owned.id}`
      const used = controller.nudges.get(nudgeKey) ?? 0
      if (used < MAX_TURN_NUDGES) {
        controller.nudges.set(nudgeKey, used + 1)
        controller.dispatchNotes.set(
          leadId,
          `Your previous turn ended while explicit lead task ${owned.id} was still open. Complete it, or emit task.failed / agent.blocked with the exact reason.`,
        )
        await dispatchTeammateWork(controller, leadId)
        return
      }
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId: controller.runId,
        agentId: leadId,
        type: 'task.failed',
        taskId: owned.id,
        summary: `${owned.id} auto-failed: the lead integration task stalled after ${MAX_TURN_NUDGES + 1} turns`,
      })
    }
    if (await dispatchClaimableLeadTask(controller)) return
    // An intervention turn ended: the lead goes back to standby, and its
    // decisions (task.failed / task.created) may have finished the board.
    await enqueueWrite((tx) => {
      setAgentStatusSync(tx, controller.runId, run.leadAgentId ?? 'lead', 'idle', nowIso())
    })
    await maybeStartSynthesis(controller)
    return
  }

  if (run.status === 'synthesizing') {
    const tasks = listTasksSync(db, controller.runId)
    const unfinished = tasks.filter((task) => !['completed', 'failed', 'cancelled'].includes(task.status))
    if (unfinished.length > 0) {
      // Completion is a last-line invariant, not an assumption inherited from
      // when synthesis was scheduled. Follow-up tasks may have landed while
      // the lead turn was in flight, so reopen instead of completing them out
      // from under their owners.
      await enqueueWrite((tx) => {
        const ts = nowIso()
        tx.prepare("UPDATE protocol_runs SET status = 'running', updated_at = ? WHERE id = ?").run(ts, controller.runId)
        setAgentStatusSync(tx, controller.runId, run.leadAgentId ?? 'lead', 'idle', ts)
        insertEventSync(tx, {
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId: run.leadAgentId ?? 'lead',
          type: 'run.status',
          summary: `Run reopened: ${unfinished.length} task${unfinished.length === 1 ? '' : 's'} remain unfinished after synthesis`,
          payload: { status: 'running' },
          timestamp: ts,
        })
      })
      controller.synthesisStarted = false
      controller.synthesisFindingFloorRowid = 0
      void sweepIdleTeammates(controller.runId).catch(() => {})
      return
    }
    // The lead's final `finding` is the run summary.
    const findingRow = db
      .prepare("SELECT * FROM protocol_events WHERE run_id = ? AND agent_id = ? AND type = 'finding' AND rowid > ? ORDER BY rowid DESC LIMIT 1")
      .get(controller.runId, run.leadAgentId ?? 'lead', controller.synthesisFindingFloorRowid) as Row | undefined
    const summary = findingRow ? [findingRow.summary, findingRow.detail].filter((part) => typeof part === 'string' && part).join('\n\n') : undefined
    const completed = Boolean(summary)
    const finalSummary = summary || 'Lead synthesis ended without a final finding; the run was not completed.'
    await enqueueWrite((tx) => {
      const ts = nowIso()
      tx.prepare('UPDATE protocol_runs SET status = ?, summary = ?, updated_at = ? WHERE id = ?').run(
        completed ? 'completed' : 'failed',
        finalSummary,
        ts,
        controller.runId,
      )
      if (completed) {
        tx.prepare("UPDATE protocol_agents SET status = 'done', updated_at = ? WHERE run_id = ? AND status NOT IN ('failed', 'stopped')").run(
          ts,
          controller.runId,
        )
      } else {
        tx.prepare(
          "UPDATE protocol_agents SET status = CASE WHEN id = ? THEN 'failed' ELSE 'stopped' END, updated_at = ? WHERE run_id = ? AND status NOT IN ('failed', 'stopped')",
        ).run(run.leadAgentId ?? 'lead', ts, controller.runId)
        insertEventSync(tx, {
          version: AGENT_PROTOCOL_VERSION,
          runId: controller.runId,
          agentId: run.leadAgentId ?? 'lead',
          type: 'run.status',
          summary: 'Run failed: lead synthesis produced no final finding',
          payload: { status: 'failed' },
          timestamp: ts,
        })
      }
    })
    controllers.delete(controller.runId)
    if (completed) void cleanupProtocolRunWorktrees(controller.runId).catch(() => {})
  }
}

// ---------------------------------------------------------------------------
// Run lifecycle

/**
 * Spawn one teammate session, register its board row + coordinator tools,
 * and track it on the controller. Shared by beginExecutionPhase's initial
 * roster loop and spawnAdditionalTeammate's on-demand mid-run path — the two
 * differ only in how they pick `name`/`agentId`/`teammateProvider`.
 */
async function spawnTeammateSession(
  controller: RunController,
  name: string,
  agentId: string,
  teammateProvider: ProtocolRun['provider'],
  reserveForDelegation = false,
  requestedInstanceId?: string,
  assignment?: { taskId: string; retire?: ProtocolAgent },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await getDatabase()
  const lead = listAgentsSync(db, controller.runId).find((agent) => agent.role === 'lead')
  const ts = nowIso()
  let instance: Awaited<ReturnType<typeof resolveProviderInstance>>
  let workspace: WorktreeTask | { path: string; branch: string } | null = null
  let session: Awaited<ReturnType<typeof createNewViewSession>>
  let prepared: { sessionId: string; provider: AgentProvider; instanceId: string } | undefined
  let token: string | undefined
  try {
    instance = await resolveProviderInstance(
      requestedInstanceId ?? (lead?.provider === teammateProvider ? lead.providerInstanceId : teammateProvider),
      teammateProvider,
    )
    let startPoint: string | undefined
    if (controller.useWorktrees && assignment) {
      const tasks = new Map(listTasksSync(db, controller.runId).map((task) => [task.id, task]))
      const task = tasks.get(assignment.taskId)
      if (task && integrationDependencies(task, tasks).length) {
        const repo = await findRepoRoot(controller.baseCwd)
        if (!repo) throw new Error('Cannot find the repository for prerequisite integration.')
        startPoint = dependencyWorktreeBaseSync(db, task, tasks, repo)
      }
    }
    noteKeyedSideEffect()
    workspace = controller.useWorktrees
      ? await createWorktreeTask(controller.baseCwd, `${controller.title ?? 'coord'}-${name}`, startPoint)
      : { path: controller.baseCwd, branch: '' }
    session = await withProviderInstance(instance.id, teammateProvider, () =>
      createNewViewSession({
        provider: teammateProvider,
        cwd: workspace!.path,
        title: `${controller.title ?? 'Coordinated run'} · ${name}`,
        codexDynamicTools: teammateProvider === 'codex' ? buildCoordinatorCodexDynamicTools('teammate') : undefined,
      }),
    )
    prepared = { sessionId: session.sessionId, provider: session.provider, instanceId: instance.id }
    assertCoordinatorSessionInstanceSync(db, session.sessionId, instance.id)
    const canUseInProcessTools = await inProcessToolsAvailable(session.provider)
    token = await enqueueWrite((tx) => {
      tx.exec('BEGIN IMMEDIATE')
      try {
        if (assignment) {
          const row = tx.prepare('SELECT * FROM protocol_runs WHERE id = ?').get(controller.runId) as Row | undefined
          if (!row || controller.stopped || controllers.get(controller.runId) !== controller) throw new Error('The run changed during staffing')
          const run = rowToRun(row)
          if (
            run.status !== 'running' ||
            foreignInteractiveHostSync(tx, run.id) ||
            budgetExceededReasonSync(tx, run) ||
            readProviderCooldown(tx, teammateProvider, instance.id)?.active
          )
            throw new Error('The run or provider is paused')
          if (assignment.retire) retireIdleTeammateSync(tx, controller, assignment.retire)
          const count = Number(
            (tx.prepare("SELECT COUNT(*) AS n FROM protocol_agents WHERE run_id = ? AND status NOT IN ('stopped', 'failed')").get(run.id) as Row).n,
          )
          if (count >= run.maxAgents) throw new Error('A teammate filled this slot during startup')
        }
        assertCoordinatorSessionInstanceSync(tx, session.sessionId, instance.id)
        tx.prepare(
          `INSERT INTO protocol_agents (
          id, run_id, name, role, provider, provider_instance_id, session_id, worktree_path, worktree_branch,
          task_id, status, last_seen_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'teammate', ?, ?, ?, ?, ?, NULL, 'idle', NULL, ?, ?)`,
        ).run(agentId, controller.runId, name, session.provider, instance.id, session.sessionId, workspace!.path, workspace!.branch, ts, ts)
        const claim = reserveForDelegation ? null : claimTaskSync(tx, controller.runId, agentId, assignment?.taskId)
        if (assignment && !claim) throw new Error('The pinned task is no longer claimable')
        const credential = canUseInProcessTools ? issueParticipantTokenSync(tx, controller.runId, agentId, undefined, ts) : undefined
        tx.exec('COMMIT')
        return credential
      } catch (error) {
        tx.exec('ROLLBACK')
        throw error
      }
    })
  } catch (err) {
    if (assignment && prepared && !db.prepare('SELECT 1 FROM protocol_agents WHERE session_id = ? LIMIT 1').get(prepared.sessionId)) {
      const candidate = prepared
      const backend = await import('./sessionBackend')
      await withProviderInstance(candidate.instanceId, candidate.provider, () => backend.closeViewSession(candidate.sessionId, candidate.provider)).catch(
        () => {},
      )
    }
    // Session creation happens after the isolated checkout is registered.
    // If the provider cannot create a session, tear that checkout back down
    // here because no protocol_agents row exists for the normal run cleanup
    // sweep to discover later.
    if (workspace && 'repoRoot' in workspace) {
      await removeWorktreeTask(workspace, { force: true }).catch(() => {})
    }
    const error = err instanceof Error ? err.message : String(err)
    await recordProtocolEvent({
      version: AGENT_PROTOCOL_VERSION,
      runId: controller.runId,
      agentId: 'lead',
      type: 'agent.blocked',
      summary: `Failed to spawn teammate ${name}: ${error}`,
    }).catch(() => {})
    return { ok: false, error }
  }
  const retired = assignment?.retire
  if (retired) {
    unregisterCoordinatorToolsForProvider(retired.provider, retired.sessionId, retired.providerInstanceId)
    controller.sessionIds.delete(retired.id)
    controller.sdkIdentities.delete(retired.id)
    controller.pendingSessions.delete(retired.id)
    controller.dispatchNotes.delete(retired.id)
  }
  if (token) {
    const identity: ExternalProtocolIdentity = { runId: controller.runId, agentId, token, role: 'teammate' }
    registerCoordinatorToolsForProvider(session.provider, session.sessionId, identity, instance.id)
    controller.sdkIdentities.set(agentId, identity)
  }
  if (session.isPending) controller.pendingSessions.add(agentId)
  controller.sessionIds.set(agentId, session.sessionId)
  return { ok: true }
}

/** Spawn teammates against the (lead-authored or fallback) task board and start the loop. */
async function beginExecutionPhase(controller: RunController): Promise<void> {
  if (controller.stopped || controller.executionStarted) return
  controller.executionStarted = true
  const db = await getDatabase()
  if (readExecutionSettings(db, controller.runId))
    await enqueueWrite((tx) =>
      saveExecutionSettings(tx, controller.runId, {
        teammateProviders: controller.teammateProviders,
        model: controller.model,
        effort: controller.effort,
        modelSource: controller.modelSource,
        executionStarted: true,
      }),
    )
  let tasks = listTasksSync(db, controller.runId)
  if (tasks.length === 0) {
    // Lead produced nothing usable — fall back to role lanes so the run still works.
    await enqueueWrite((tx) => {
      for (const template of fallbackTaskTemplates(controller.prompt, Math.max(1, controller.maxAgents - 1))) {
        insertTaskSync(tx, controller.runId, { ...template, blockedBy: [] })
      }
    })
    tasks = listTasksSync(db, controller.runId)
  }

  const teammateTasks = tasks.filter(
    (task) => task.targetRole !== 'lead' && task.seat !== 'director' && !['completed', 'failed', 'cancelled'].includes(task.status),
  )
  const teammateCount = Math.min(controller.maxAgents - 1, teammateTasks.length)
  const activeRoster = listAgentsSync(db, controller.runId).filter((agent) => !['failed', 'stopped'].includes(agent.status))
  const existingTeammates = activeRoster.filter((agent) => agent.role === 'teammate')
  const lead = activeRoster.find((agent) => agent.role === 'lead')
  const defaultInstance = (provider: AgentProvider) => (provider === lead?.provider ? (lead.providerInstanceId ?? provider) : provider)
  const occupiedRoutes = new Set(existingTeammates.map((agent) => agent.providerInstanceId ?? agent.provider))
  const tasksById = new Map(tasks.map((task) => [task.id, task]))
  const locks = activeRunLocksSync(db, controller.runId)
  const ready = teammateTasks.filter(
    (task) => task.status === 'pending' && !task.ownerAgentId && taskDepsCompleted(task, tasksById) && !findTaskLockConflict(task, locks, ''),
  )
  const readyIds = new Set(ready.map((task) => task.id))
  const ranked = [...ready, ...teammateTasks]
  const pinnedInstances = new Map<AgentProvider, string>()
  for (const task of ranked) {
    if (task.requestedProvider && task.requestedProviderInstanceId && !pinnedInstances.has(task.requestedProvider)) {
      pinnedInstances.set(task.requestedProvider, task.requestedProviderInstanceId)
    }
  }
  const routes = new Map<string, AgentProvider>()
  for (const task of ranked) {
    const provider = task.requestedProvider
    if (!provider || (!task.requestedProviderInstanceId && existingTeammates.some((agent) => agent.provider === provider))) continue
    const instanceId = task.requestedProviderInstanceId ?? pinnedInstances.get(provider) ?? defaultInstance(provider)
    if (!occupiedRoutes.has(instanceId)) routes.set(instanceId, provider)
  }
  const missingRoutes = [...routes.entries()]
  for (let index = existingTeammates.length; index < teammateCount; index += 1) {
    if (controller.stopped) return
    const roster = listAgentsSync(db, controller.runId)
    const name = availableTeammateName(roster, controller.sessionIds)
    if (!name) break
    const pinned = missingRoutes.shift()
    // After reserving distinct pins, repeat a ready lane's provider if the
    // remaining runnable work calls for more capacity on that route.
    const next = listTasksSync(db, controller.runId).find((task) => readyIds.has(task.id) && task.status === 'pending' && !task.ownerAgentId)
    const teammateProvider =
      pinned?.[1] ?? next?.requestedProvider ?? controller.teammateProviders[index % controller.teammateProviders.length] ?? controller.provider
    const usedNumbers = roster.map((agent) => Number(/^agent-(\d+)$/.exec(agent.id)?.[1]) || 0)
    const agentId = `agent-${Math.max(0, ...usedNumbers) + 1}`
    await spawnTeammateSession(controller, name, agentId, teammateProvider, false, pinned?.[0] ?? next?.requestedProviderInstanceId)
  }

  await enqueueWrite((tx) => {
    tx.prepare('UPDATE protocol_runs SET status = ?, updated_at = ? WHERE id = ?').run('running', nowIso(), controller.runId)
  })
  // Planning is over — the lead stands by for interventions and synthesis.
  await enqueueWrite((tx) => {
    setAgentStatusSync(tx, controller.runId, 'lead', 'idle', nowIso())
  })
  const spawned = listAgentsSync(db, controller.runId).filter((agent) => agent.role === 'teammate')
  for (const agent of spawned) {
    await dispatchTeammateWork(controller, agent.id)
  }
  await dispatchClaimableLeadTask(controller)
}

/**
 * On-demand mid-run teammate spawn — the coord_spawn_teammate tool's
 * implementation. Lets the lead fill team capacity when it discovers more
 * parallelizable work within the configured `maxAgents` capacity,
 * instead of only ever getting the fixed roster beginExecutionPhase spawned
 * once at the start of the run.
 *
 * Only meaningful for runs with a live in-process controller — a run driven
 * entirely by external CLIs that joined via coord_join_run has no process
 * this server can spawn on their behalf; those teammates must be started by
 * a human running another CLI and joining.
 */
export async function spawnAdditionalTeammate(
  identity: ExternalProtocolIdentity,
  params: { provider?: ProtocolRun['provider']; providerInstanceId?: string; reserveForDelegation?: boolean; name?: string } = {},
): Promise<{ agentId: string; name: string }> {
  // Reserved callers already hold the automatic-delegation serialization key.
  if (!params.reserveForDelegation) return serializeAutomaticDelegation(identity.runId, () => spawnAdditionalTeammateReserved(identity, params))
  return spawnAdditionalTeammateReserved(identity, params)
}

async function spawnAdditionalTeammateReserved(
  identity: ExternalProtocolIdentity,
  params: { provider?: ProtocolRun['provider']; providerInstanceId?: string; reserveForDelegation?: boolean; name?: string },
): Promise<{ agentId: string; name: string }> {
  const controller = controllers.get(identity.runId)
  if (!controller) {
    throw new Error(
      'No in-process controller for this run — externally-run Coordinator sessions must add teammates by starting another CLI and calling coord_join_run',
    )
  }
  if (controller.stopped) throw new Error('Run is stopped')
  const db = await getDatabase()
  const agent = requireExternalParticipantSync(db, identity)
  if (agent.role !== 'lead') throw new Error('Only the Coordinator lead can spawn teammates')
  const existing = listAgentsSync(db, controller.runId)
  const run = readSnapshotSync(db, controller.runId)!.run
  if (!['planning', 'running', 'synthesizing'].includes(run.status)) throw new Error('Coordinator run is not accepting teammates')
  const reason = budgetExceededReasonSync(db, run)
  if (reason) throw new Error(`Cannot start a teammate: ${reason}`)
  if (existing.filter((entry) => !['failed', 'stopped'].includes(entry.status)).length >= run.maxAgents)
    throw new Error('All teammate slots are busy; adjust team capacity before adding a teammate')
  if (params.name && existing.some((entry) => entry.name === params.name && teammateHoldsName(entry, controller.sessionIds))) {
    throw new Error(`${params.name} is already a live teammate in this run`)
  }
  const name = params.name ?? availableTeammateName(existing, controller.sessionIds)
  if (!name) throw new Error(`Teammate name pool exhausted — a run supports at most ${TEAMMATE_NAMES.length} live teammates; stop one before adding another`)
  const teammateNumbers = existing
    .map((a) => /^agent-(\d+)$/.exec(a.id)?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number)
  const agentId = `agent-${(teammateNumbers.length > 0 ? Math.max(...teammateNumbers) : 0) + 1}`
  const teammateProvider =
    params.provider && controller.teammateProviders.includes(params.provider)
      ? params.provider
      : (controller.teammateProviders[existing.length % controller.teammateProviders.length] ?? controller.provider)
  if (params.reserveForDelegation) controller.turnInFlight.add(agentId)
  let result: Awaited<ReturnType<typeof spawnTeammateSession>>
  try {
    result = await spawnTeammateSession(controller, name, agentId, teammateProvider, params.reserveForDelegation, params.providerInstanceId)
  } catch (error) {
    controller.turnInFlight.delete(agentId)
    throw error
  }
  if (!result.ok) controller.turnInFlight.delete(agentId)
  if (!result.ok) throw new Error(`Failed to spawn teammate: ${result.error}`)
  await recordProtocolEvent({
    version: AGENT_PROTOCOL_VERSION,
    runId: controller.runId,
    agentId: name,
    type: 'agent.ready',
    summary: `Lead spawned additional teammate ${name} (${agentId}, ${teammateProvider})`,
  }).catch(() => {})
  notifyRunChanged(controller.runId)
  if (!params.reserveForDelegation) void dispatchTeammateWork(controller, agentId)
  return { agentId, name }
}

type CompanionLaunch = { sourceKey: string; requestId: string; fingerprint: string }

export async function readProtocolCompanionRun(source: { provider: AgentProvider; providerInstanceId: string; sessionId: string }, sourceKey: string) {
  const db = await getDatabase()
  const direct = db
    .prepare(
      `SELECT run_id FROM protocol_agents WHERE provider = ? AND
    COALESCE(provider_instance_id, provider) = ? AND session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .get(source.provider, source.providerInstanceId, source.sessionId) as Row | undefined
  if (direct) return { runId: String(direct.run_id), launchPending: false }
  const link = db
    .prepare(
      `SELECT launch.run_id, run.id IS NOT NULL AS accepted
    FROM protocol_companion_launches launch LEFT JOIN protocol_runs run ON run.id = launch.run_id WHERE launch.source_key = ?`,
    )
    .get(sourceKey) as Row | undefined
  return { runId: link?.accepted ? String(link.run_id) : undefined, launchPending: Boolean(link && !link.accepted) }
}

function recoveredCompanionLaunch(db: SqliteDatabase, runId: string): StartProtocolRunResult | null {
  const snapshot = readSnapshotSync(db, runId)
  const lead = snapshot?.agents.find((agent) => agent.role === 'lead')
  if (!snapshot || !lead) return null
  return {
    snapshot,
    sessions: [
      {
        sessionId: lead.sessionId,
        provider: lead.provider,
        providerInstanceId: lead.providerInstanceId,
        cwd: lead.worktreePath,
        summary: 'Team lead',
        isPending: controllers.get(runId)?.pendingSessions.has(lead.sessionId) ?? false,
      },
    ],
  }
}

export async function readProtocolCompanionLaunch(companion: CompanionLaunch): Promise<StartProtocolRunResult | null> {
  const db = await getDatabase()
  const row = db
    .prepare('SELECT run_id, fingerprint FROM protocol_companion_launches WHERE source_key = ? AND request_id = ?')
    .get(companion.sourceKey, companion.requestId) as Row | undefined
  if (!row) return null
  if (row.fingerprint !== companion.fingerprint)
    throw new Error('This request already submitted different workflow settings. Check the linked team before changing them.')
  return recoveredCompanionLaunch(db, String(row.run_id))
}

/**
 * Start a coordinated run: create the LEAD session immediately (returned so
 * the UI can open its tab), then asynchronously run the phases — lead plans
 * the task board, teammates spawn into their configured checkouts and work the claim loop,
 * lead synthesizes when the board is done.
 */
export async function startProtocolRun(params: StartProtocolRunParams, companion?: CompanionLaunch): Promise<StartProtocolRunResult> {
  // Validate before creating a provider session, worktree or durable run. Existing
  // SDK callers may already be explicitly bound; otherwise use the provider default.
  if (params.providerInstanceId !== undefined && !params.providerInstanceId.trim()) {
    throw new Error('providerInstanceId must be a non-empty string')
  }
  const instance = await resolveProviderInstance(params.providerInstanceId ?? currentProviderInstanceId(params.provider), params.provider)
  return withProviderInstance(instance.id, params.provider, () => startBoundProtocolRun(params, instance.id, companion))
}

async function startBoundProtocolRun(params: StartProtocolRunParams, providerInstanceId: string, companion?: CompanionLaunch): Promise<StartProtocolRunResult> {
  const playbook = params.playbookName ? await loadRunPlaybook(params.baseCwd, params.playbookName) : undefined
  if (playbook && params.playbookArgs === undefined && playbookExpectsArgs(playbook)) {
    throw new Error(`Playbook "${playbook.name}" expects args (${playbook.argsHint ?? 'see the {{args}} placeholders in its task text'})`)
  }
  const prompt = params.prompt.trim() || (playbook ? `Playbook run: ${playbook.name}` : '')
  if (!prompt) throw new Error('prompt is required')
  const runId = randomUUID()
  const ts = nowIso()
  const maxAgents = Math.max(2, Math.min(params.maxAgents ?? playbook?.maxAgents ?? 3, 6))
  const teammateProviders = [...new Set(params.teammateProviders?.filter(Boolean) ?? [])]
  if (teammateProviders.length === 0) teammateProviders.push(params.provider)
  const autonomy = params.autonomy ?? playbook?.autonomy ?? 'medium'
  const acceptanceContract = normalizeAcceptanceContract(prompt, params.acceptanceContract ?? playbook?.acceptanceContract)
  const requireReview = (params.requireReview ?? playbook?.requireReview) === true
  const budget = params.budget ?? playbook?.budget

  if (companion) {
    // The reservation precedes provider creation across processes. A crash in that
    // interval leaves an uncertain launch instead of replaying a possible side effect.
    const recovered = await enqueueWrite((db) => {
      const reservation = db
        .prepare('INSERT OR IGNORE INTO protocol_companion_launches (source_key, request_id, fingerprint, run_id) VALUES (?, ?, ?, ?)')
        .run(companion.sourceKey, companion.requestId, companion.fingerprint, runId)
      if (Number(reservation.changes) > 0) return null
      const prior = db.prepare('SELECT run_id, request_id, fingerprint FROM protocol_companion_launches WHERE source_key = ?').get(companion.sourceKey) as Row
      if (prior.request_id === companion.requestId && prior.fingerprint !== companion.fingerprint) {
        throw new Error('This request already submitted different workflow settings. Check the linked team before changing them.')
      }
      const result = recoveredCompanionLaunch(db, String(prior.run_id))
      if (result) return result
      throw new Error('Team launch is pending or its result is uncertain. Refresh the Herdr conversation before trying again.')
    })
    if (recovered) return recovered
  }

  noteKeyedSideEffect()
  const leadSession = await createNewViewSession({
    provider: params.provider,
    cwd: params.baseCwd,
    title: `${params.title ?? playbook?.name ?? 'Coordinated run'} · lead`,
    codexDynamicTools: params.provider === 'codex' ? buildCoordinatorCodexDynamicTools('lead') : undefined,
  })

  const controller: RunController = {
    runId,
    prompt,
    provider: params.provider,
    teammateProviders,
    baseCwd: params.baseCwd,
    maxAgents,
    title: params.title ?? playbook?.name,
    model: params.model,
    effort: params.effort,
    modelSource: { provider: params.provider, providerInstanceId },
    gateCommand: (params.gateCommand ?? playbook?.gateCommand)?.trim() || undefined,
    requirePlanApproval: (params.requirePlanApproval ?? playbook?.requirePlanApproval) === true,
    autonomy,
    requireReview,
    acceptanceContract,
    budget,
    useWorktrees: params.useWorktrees !== false,
    stopped: false,
    synthesisStarted: false,
    synthesisFindingFloorRowid: 0,
    interventionsUsed: 0,
    forcedInterventionsUsed: 0,
    turnInFlight: new Set(),
    sessionIds: new Map([['lead', leadSession.sessionId]]),
    pendingSessions: new Set(leadSession.isPending ? ['lead'] : []),
    nudges: new Map(),
    dispatchNotes: new Map(),
    failedProviders: new Map(),
    sdkIdentities: new Map(),
    executionStarted: false,
    sameProviderRetries: new Map(),
    claudeUsageCumulative: new Map(),
  }
  // Claude/Pi/Copilot/Codex/OpenCode SDKs each support in-process (no
  // subprocess) custom tools — see lib/agentCoordinationSdkTools.ts.
  let leadToken: string | undefined
  const leadCanUseInProcessTools = await inProcessToolsAvailable(params.provider)
  const snapshot = await enqueueWrite((db) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(
        `
        INSERT INTO protocol_runs (
          id, prompt, status, provider, base_cwd, max_agents, lead_agent_id, summary,
          gate_command, require_plan_approval, use_worktrees, autonomy, acceptance_contract_json,
          require_review, require_receipts, review_json, budget_json, created_at, updated_at
        )
        VALUES (?, ?, 'planning', ?, ?, ?, 'lead', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        runId,
        prompt,
        params.provider,
        params.baseCwd,
        maxAgents,
        controller.gateCommand ?? null,
        controller.requirePlanApproval ? 1 : 0,
        controller.useWorktrees ? 1 : 0,
        autonomy,
        JSON.stringify(acceptanceContract),
        requireReview ? 1 : 0,
        1,
        JSON.stringify({ status: requireReview ? 'pending' : 'not_required' }),
        budget ? JSON.stringify(budget) : null,
        ts,
        ts,
      )
      assertCoordinatorSessionInstanceSync(db, leadSession.sessionId, providerInstanceId)
      saveExecutionSettings(db, runId, {
        teammateProviders,
        model: controller.model,
        effort: controller.effort,
        modelSource: controller.modelSource,
        executionStarted: false,
      })
      db.prepare(
        `
        INSERT INTO protocol_agents (
          id, run_id, name, role, provider, session_id, worktree_path, worktree_branch, task_id, status, last_seen_at, created_at, updated_at
        ) VALUES ('lead', ?, 'lead', 'lead', ?, ?, ?, '', NULL, 'working', NULL, ?, ?)
      `,
      ).run(runId, leadSession.provider, leadSession.sessionId, params.baseCwd, ts, ts)
      db.prepare('UPDATE protocol_agents SET provider_instance_id = ? WHERE run_id = ? AND id = ?').run(providerInstanceId, runId, 'lead')
      if (playbook) seedPlaybookTasksSync(db, runId, 'lead', playbook, params.playbookArgs)
      if (leadCanUseInProcessTools) leadToken = issueParticipantTokenSync(db, runId, 'lead', undefined, ts)
      db.exec('COMMIT')
      const next = readSnapshotSync(db, runId)
      if (!next) throw new Error('Failed to read created run')
      return next
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })

  controllers.set(runId, controller)
  if (leadToken) {
    const identity: ExternalProtocolIdentity = { runId, agentId: 'lead', token: leadToken, role: 'lead' }
    registerCoordinatorToolsForProvider(leadSession.provider, leadSession.sessionId, identity, providerInstanceId)
    controller.sdkIdentities.set('lead', identity)
  }

  if (playbook) {
    void beginExecutionPhase(controller).catch(async (err) => {
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId,
        agentId: 'lead',
        type: 'agent.blocked',
        summary: err instanceof Error ? err.message : 'Failed to launch playbook teammates',
      }).catch(() => {})
    })
  } else {
    const planMessage = leadToken
      ? buildSdkToolsTickPrompt({
          runId,
          agent: { id: 'lead', name: 'lead', role: 'lead' },
          cwd: leadSession.cwd,
          note: `THIS TURN IS PLAN-ONLY: decompose this objective into ${Math.max((maxAgents - 1) * 2, 4)}-${(maxAgents - 1) * 5} small, self-contained tasks with coord_create_task (non-overlapping write paths). Do not call coord_claim_task or implement anything yourself this turn — teammates are spawned right after this turn ends specifically to claim these tasks, and a task you grab now is one they can't. End your turn once the board is decomposed; you'll be dispatched again later for lead-only integration work. Objective: ${prompt}`,
        })
      : buildLeadPlanPreamble({
          runId,
          agent: { id: 'lead', name: 'lead' },
          cwd: leadSession.cwd,
          prompt,
          teammateCount: maxAgents - 1,
          useWorktrees: controller.useWorktrees,
        })
    void dispatchAgentTurn(controller, 'lead', planMessage).catch(async (err) => {
      await recordProtocolEvent({
        version: AGENT_PROTOCOL_VERSION,
        runId,
        agentId: 'lead',
        type: 'agent.blocked',
        summary: err instanceof Error ? err.message : 'Failed to launch lead',
      }).catch(() => {})
    })
  }

  return {
    snapshot,
    sessions: [
      {
        sessionId: leadSession.sessionId,
        provider: leadSession.provider,
        providerInstanceId,
        cwd: leadSession.cwd,
        summary: 'Team lead',
        isPending: leadSession.isPending,
      },
    ],
  }
}

/** Stop the run: halt the loop, interrupt every agent's live turn, release locks. */
export async function stopProtocolRun(runId: string, preserveSessionId?: string): Promise<ProtocolRunSnapshot | null> {
  const db = await getDatabase()
  if (db.prepare('SELECT 1 FROM protocol_interactive_hosts WHERE run_id = ?').get(runId)) {
    await enqueueWrite((tx) => claimInteractiveHostSync(tx, runId))
  }
  const controller = controllers.get(runId)
  if (controller) controller.stopped = true
  const agents = listAgentsSync(db, runId)
  controllers.delete(runId)
  unregisterCoordinatorRunTools(runId)
  const snapshot = await enqueueWrite((tx) => {
    const ts = nowIso()
    const updated = tx.prepare('UPDATE protocol_runs SET status = ?, updated_at = ? WHERE id = ?').run('stopped', ts, runId) as
      { changes?: number | bigint } | undefined
    if (Number(updated?.changes ?? 0) === 0) return null
    tx.prepare("UPDATE protocol_agents SET status = ?, updated_at = ? WHERE run_id = ? AND status NOT IN ('done', 'failed', 'stopped')").run(
      'stopped',
      ts,
      runId,
    )
    tx.prepare("UPDATE protocol_locks SET status = ?, updated_at = ? WHERE run_id = ? AND status = 'active'").run('released', ts, runId)
    insertEventSync(tx, {
      version: AGENT_PROTOCOL_VERSION,
      runId,
      agentId: 'coordinator',
      type: 'run.status',
      summary: 'Coordinator run stopped',
      payload: { status: 'stopped' },
      timestamp: ts,
    })
    return readSnapshotSync(tx, runId)
  })
  notifyRunChanged(runId)
  // The durable terminal state is authoritative and must not wait behind a
  // provider SDK/socket that never resolves its interrupt call. Supervisors
  // wake from the event above; local session interrupts are bounded best effort.
  await Promise.allSettled(
    agents.flatMap((agent) => {
      const ids = new Set([agent.sessionId, controller?.sessionIds.get(agent.id)].filter((id): id is string => Boolean(id)))
      return [...ids]
        .filter((id) => id !== preserveSessionId)
        .map((id) =>
          Promise.race([
            interruptRunningSession(id, undefined, false, agent).catch(() => {}),
            new Promise<void>((resolve) => setTimeout(resolve, SESSION_INTERRUPT_TIMEOUT_MS)),
          ]),
        )
    }),
  )
  return snapshot
}

/**
 * Delete a run outright: halt its loop, interrupt live turns, sweep worktrees
 * (force-removing only clean/retired ones — worktrees with uncommitted agent
 * work are KEPT and reported, since deleting them silently would destroy the
 * only copy; they remain manageable as ordinary worktree tasks), then
 * cascade-delete the ledger rows (agents/tasks/locks/events/messages).
 */
export async function deleteProtocolRun(runId: string): Promise<{ deleted: boolean; keptWorktrees: string[] }> {
  const db = await getDatabase()
  if (db.prepare('SELECT 1 FROM protocol_interactive_hosts WHERE run_id = ?').get(runId)) {
    await enqueueWrite((tx) => claimInteractiveHostSync(tx, runId))
  }
  const controller = controllers.get(runId)
  if (controller) controller.stopped = true
  const agents = listAgentsSync(db, runId)
  controllers.delete(runId)
  unregisterCoordinatorRunTools(runId)
  // Remove the durable run first. External supervisors treat the missing run
  // as terminal and can stop their provider process even when an in-process
  // SDK interrupt is wedged. Cleanup below remains bounded and best effort.
  const deleted = await enqueueWrite((tx) => {
    const result = tx.prepare('DELETE FROM protocol_runs WHERE id = ?').run(runId) as { changes?: number | bigint } | undefined
    if (!Number(result?.changes ?? 0)) return false
    tx.prepare('DELETE FROM protocol_companion_launches WHERE run_id = ?').run(runId)
    return true
  })
  notifyRunChanged(runId)
  await Promise.allSettled(
    agents.flatMap((agent) => {
      const ids = new Set([agent.sessionId, controller?.sessionIds.get(agent.id)].filter((id): id is string => Boolean(id)))
      return [...ids].map((id) =>
        Promise.race([
          interruptRunningSession(id, undefined, false, agent).catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, SESSION_INTERRUPT_TIMEOUT_MS)),
        ]),
      )
    }),
  )
  // Sweep worktrees regardless of agent status, but only remove pristine ones
  // (no dirty files, no unmerged commits) — never destroy the only copy of an
  // agent's work as a side effect of tidying the board.
  const keptWorktrees: string[] = []
  for (const agent of agents) {
    if (agent.role !== 'teammate' || !agent.worktreePath || !agent.worktreeBranch) continue
    const worktree = await findWorktreeTaskForCwd(agent.worktreePath).catch(() => null)
    if (!worktree) continue
    if (worktree.dirtyFiles === 0 && worktree.aheadCommits === 0) {
      await removeWorktreeTask(worktree, { force: true }).catch(() => keptWorktrees.push(worktree.path))
    } else {
      keptWorktrees.push(worktree.path)
    }
  }
  return { deleted, keptWorktrees }
}

// ---------------------------------------------------------------------------
// Worktree merge gate (used by the worktree merge flow)

function execGit(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
        timeout: GIT_OPERATION_TIMEOUT_MS,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(String(stderr ?? '') || (err instanceof Error ? err.message : String(err))))
          return
        }
        resolve(String(stdout ?? '').trim())
      },
    )
  })
}

async function changedPaths(cwd: string): Promise<string[]> {
  const out = await new Promise<string>((resolve, reject) => {
    execFile(
      'git',
      ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
        timeout: GIT_OPERATION_TIMEOUT_MS,
      },
      (err, stdout, stderr) => {
        if (err) reject(new Error(String(stderr ?? '') || (err instanceof Error ? err.message : String(err))))
        else resolve(String(stdout ?? ''))
      },
    )
  })
  if (!out) return []
  const entries = out.split('\0').filter(Boolean)
  const paths: string[] = []
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!
    const status = entry.slice(0, 2)
    const file = entry.slice(3)
    if (file) paths.push(normalizeLockPath(file.includes(' -> ') ? (file.split(' -> ').at(-1) ?? file) : file))
    if (status.includes('R') || status.includes('C')) index += 1
  }
  return paths
}

async function pathFingerprint(cwd: string, file: string): Promise<string> {
  const absolute = path.join(cwd, file)
  try {
    const stats = await lstat(absolute)
    if (stats.isSymbolicLink()) return `symlink:${await readFile(absolute, 'utf8').catch(() => '')}`
    if (!stats.isFile()) return `other:${stats.mode}:${stats.size}:${stats.mtimeMs}`
    return `file:${createHash('sha256')
      .update(await readFile(absolute))
      .digest('hex')}`
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'missing' : `error:${String(error)}`
  }
}

async function worktreeChangeSnapshot(cwd: string): Promise<Record<string, string>> {
  const files = await changedPaths(cwd)
  const snapshot = Object.fromEntries(await Promise.all(files.map(async (file) => [file, await pathFingerprint(cwd, file)])))
  snapshot.__head__ = await execGit(cwd, ['rev-parse', 'HEAD'])
  return snapshot
}

async function changedPathsBetween(cwd: string, from: string, to: string): Promise<string[]> {
  const output = await execGit(cwd, ['diff', '--name-only', '-z', `${from}..${to}`])
  return output.split('\0').map(normalizeLockPath).filter(Boolean)
}

export async function cleanupProtocolRunWorktrees(
  runId: string,
  opts: { force?: boolean } = {},
): Promise<{ results: ProtocolWorktreeCleanupResult[]; snapshot: ProtocolRunSnapshot | null }> {
  const db = await getDatabase()
  const snapshot = readSnapshotSync(db, runId)
  if (!snapshot) return { results: [], snapshot: null }
  const teammateAgents = snapshot.agents.filter(
    (agent) => agent.role === 'teammate' && (agent.status === 'done' || (opts.force && (agent.status === 'stopped' || agent.status === 'failed'))),
  )
  const results: ProtocolWorktreeCleanupResult[] = []
  for (const agent of teammateAgents) {
    const base = {
      agentId: agent.id,
      agentName: agent.name,
      path: agent.worktreePath,
      branch: agent.worktreeBranch,
    }
    if (!agent.worktreeBranch) {
      results.push({ ...base, status: 'skipped', reason: 'agent used the shared checkout' })
      continue
    }
    const task = await findWorktreeTaskForCwd(agent.worktreePath).catch(() => null)
    if (!task) {
      results.push({ ...base, status: 'missing', reason: 'worktree already removed' })
      continue
    }
    if (!opts.force && task.dirtyFiles !== 0) {
      results.push({
        ...base,
        status: 'skipped',
        reason: 'worktree has uncommitted changes',
        dirtyFiles: task.dirtyFiles,
        aheadCommits: task.aheadCommits,
      })
      continue
    }
    if (!opts.force && task.aheadCommits !== 0) {
      results.push({
        ...base,
        status: 'skipped',
        reason: 'branch has unmerged commits',
        dirtyFiles: task.dirtyFiles,
        aheadCommits: task.aheadCommits,
      })
      continue
    }
    try {
      await removeWorktreeTask(task, { force: opts.force })
      results.push({
        ...base,
        status: 'removed',
        dirtyFiles: task.dirtyFiles,
        aheadCommits: task.aheadCommits,
      })
    } catch (err) {
      results.push({
        ...base,
        status: 'failed',
        reason: err instanceof Error ? err.message : String(err),
        dirtyFiles: task.dirtyFiles,
        aheadCommits: task.aheadCommits,
      })
    }
  }

  const removed = results.filter((result) => result.status === 'removed')
  if (removed.length > 0) {
    await enqueueWrite((tx) => {
      const ts = nowIso()
      for (const result of removed) {
        insertEventSync(tx, {
          version: AGENT_PROTOCOL_VERSION,
          runId,
          agentId: result.agentId,
          type: 'handoff',
          summary: `Cleaned up worktree ${result.branch}`,
          detail: result.path,
          timestamp: ts,
        })
      }
      tx.prepare('UPDATE protocol_runs SET updated_at = ? WHERE id = ?').run(ts, runId)
    })
  }
  return { results, snapshot: await readProtocolRun(runId) }
}

export async function validateWorktreeTaskLocks(
  task: WorktreeTask,
  result?: { completedTaskId: string; changedFiles: string[] },
): Promise<{ ok: true } | { ok: false; message: string; paths: string[] }> {
  const db = await getDatabase()
  const agentRow = db.prepare('SELECT * FROM protocol_agents WHERE worktree_path = ? ORDER BY created_at DESC LIMIT 1').get(task.path) as Row | undefined
  if (!agentRow) return result ? { ok: false, paths: result.changedFiles, message: 'Cannot identify the completed task checkout owner.' } : { ok: true }
  const agent = rowToAgent(agentRow)
  const completed = result
    ? db
        .prepare("SELECT id FROM protocol_tasks WHERE run_id = ? AND id = ? AND owner_agent_id = ? AND status = 'completed'")
        .get(agent.runId, result.completedTaskId, agent.id)
    : null
  if (result && !completed) return { ok: false, paths: [], message: 'Only the completed task owner can integrate this result.' }
  // Completion releases locks. The reviewed result may use that task's durable
  // grants, including released grants, rather than requiring it to reclaim work.
  const locks = (
    (result
      ? db
          .prepare("SELECT * FROM protocol_locks WHERE run_id = ? AND agent_id = ? AND task_id = ? AND status IN ('active', 'released')")
          .all(agent.runId, agent.id, result.completedTaskId)
      : db.prepare("SELECT * FROM protocol_locks WHERE run_id = ? AND agent_id = ? AND status = 'active'").all(agent.runId, agent.id)) as Row[]
  ).map(rowToLock)
  if (locks.some((lock) => lock.path === '**' && lock.mode === 'write')) return { ok: true }
  const files = result?.changedFiles ?? (await changedPaths(task.path))
  const uncovered = files.filter((file) => !locks.some((lock) => lock.mode === 'write' && lockPathsOverlap(lock.path, file)))
  if (uncovered.length === 0) return { ok: true }
  return {
    ok: false,
    paths: uncovered,
    message: `Worktree has changes outside ${agent.name}'s granted protocol locks: ${uncovered.slice(0, 6).join(', ')}`,
  }
}
