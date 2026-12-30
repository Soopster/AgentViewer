#!/usr/bin/env bun

import { CLIENT_CAPABILITIES_META_KEY, McpServer, ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server'
import { SkillsExtension, memorySkillFiles } from '@modelcontextprotocol/server/ext/skills'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { registerReviewTools } from './brumby-review-tools.mjs'
import { CoordinatorAhpClient, coordinatorTransport } from './brumby-ahp-client.mjs'
import { DurableMcpTaskStore, isTerminalMcpTask, taskSeed } from './brumby-mcp-task-store.mjs'
import { COORDINATOR_MCP_TOOL_NAMES, COORDINATOR_KEYED_ACTIONS } from './brumby-coordinator-tools.mjs'
import { coordinatorModelResult } from '../lib/coordinatorModelResult.mjs'
import { coordToolDescription, coordToolAllowedForRole } from '../lib/coordinatorToolContract.mjs'
import { callerAgentProvider } from '../lib/inheritedIdentityEnv.mjs'

const PROVIDERS = ['claude', 'codex', 'opencode', 'copilot', 'pi', 'acp']
const EXTERNAL_COORD_PROTOCOL_VERSION = 2
const MCP_UI_EXTENSION = 'io.modelcontextprotocol/ui'
const MCP_TASKS_EXTENSION = 'io.modelcontextprotocol/tasks'
const COORDINATOR_APP_URI = 'ui://brumby/coordinator-dashboard.html'
const COORDINATOR_SKILL_INDEX_URI = 'skill://index.json'
const COORDINATOR_SKILL_URI = 'skill://coordinate-agents/SKILL.md'
const COORDINATOR_PROTOCOL_REFERENCE_URI = 'skill://coordinate-agents/references/protocol-and-hosts.md'
const COORDINATOR_PLAYBOOK_REFERENCE_URI = 'skill://coordinate-agents/references/playbooks-and-memory.md'
const PLUGIN_SKILL_URI = 'skill://brumby-plugins/SKILL.md'
const PLUGIN_REFERENCE_URI = 'skill://brumby-plugins/references/authoring.md'
const COORDINATOR_A2A_CARD_URI = 'a2a://brumby/coordinator/agent-card.json'
const COORDINATOR_CURRENT_RUN_URI = 'coord://brumby/current-run'
const coordinatorAppHtml = await readFile(new URL('./brumby-coordinator-app.html', import.meta.url), 'utf8')
const coordinatorSkillMarkdown = await readFile(new URL('../.agents/skills/coordinate-agents/SKILL.md', import.meta.url), 'utf8')
const coordinatorProtocolReferenceMarkdown = await readFile(
  new URL('../.agents/skills/coordinate-agents/references/protocol-and-hosts.md', import.meta.url),
  'utf8',
)
const coordinatorPlaybookReferenceMarkdown = await readFile(
  new URL('../.agents/skills/coordinate-agents/references/playbooks-and-memory.md', import.meta.url),
  'utf8',
)
const pluginSkillMarkdown = await readFile(new URL('../.agents/skills/brumby-plugins/SKILL.md', import.meta.url), 'utf8')
const pluginReferenceMarkdown = await readFile(new URL('../.agents/skills/brumby-plugins/references/authoring.md', import.meta.url), 'utf8')
const pluginSkillDescription = pluginSkillMarkdown.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? 'Extend Brumby through its shared plugin system.'
const coordinatorSkillDescription =
  coordinatorSkillMarkdown.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? 'Operate a Brumby Coordinator run through the brumby MCP.'
// Publish only explicitly bundled guidance, never arbitrary workspace/user skills.
// Snapshot the exact bytes also served by the legacy resource URLs.
const coordinatorSkillCatalog = await SkillsExtension.load(
  memorySkillFiles({
    'coordinate-agents/SKILL.md': coordinatorSkillMarkdown,
    'coordinate-agents/references/protocol-and-hosts.md': coordinatorProtocolReferenceMarkdown,
    'coordinate-agents/references/playbooks-and-memory.md': coordinatorPlaybookReferenceMarkdown,
    'brumby-plugins/SKILL.md': pluginSkillMarkdown,
    'brumby-plugins/references/authoring.md': pluginReferenceMarkdown,
  }),
  { strict: true, cacheHint: { ttlMs: 60_000, cacheScope: 'public' } },
)
const DEFAULT_MCP_TASK_TTL_MS = 7 * 24 * 60 * 60 * 1000
const DEFAULT_MCP_TASK_POLL_INTERVAL_MS = 2_000
const COORD_FINDING_DETAIL_MAX_CHARS = 32_000
const MCP_TASK_METHODS = new Set(['tasks/get', 'tasks/update', 'tasks/cancel'])
const taskStores = new Map()
const taskRunners = new Map()
const pushTimers = new Map()
const pushMetaFingerprints = new Map()
const IDEMPOTENT_COORDINATOR_ACTIONS = new Set(COORDINATOR_KEYED_ACTIONS)
const requestIdField = z
  .string()
  .min(1)
  .max(160)
  .optional()
  .describe('Stable idempotency key; the bridge generates one when omitted, or reuse your explicit value across separate retries')
const baseUrl = normalizeBaseUrl(process.env.BRUMBY_MCP_URL ?? process.env.BRUMBY_ATTACH ?? 'http://127.0.0.1:3000')
// CLAUDE_PROJECT_DIR is Claude Code telling the server it spawned where the
// project is — but it is an ordinary environment variable, and a CLI started
// from a Claude Code shell passes it on. OpenCode hands its whole environment
// to MCP servers, so an OpenCode teammate launched there joined with *that*
// project as its checkout and wrote its files into the wrong repository
// (measured). So it is trusted only when the nearest agent CLI above this
// process is Claude Code — `bunx @soopster/brumby mcp` puts npx and the launcher in
// between, so the direct parent is not enough.
const bridgeCwd = (process.env.CLAUDE_PROJECT_DIR?.trim() && nearestAgentAncestor() === 'claude' ? process.env.CLAUDE_PROJECT_DIR.trim() : '') || process.cwd()

function nearestAgentAncestor() {
  let pid = process.ppid
  for (let depth = 0; depth < 8 && pid > 1; depth++) {
    const row = spawnSync('ps', ['-o', 'ppid=,command=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 })
    // No `ps` (Windows): keep the variable, as before.
    if (row.error) return 'claude'
    const match = /^\s*(\d+)\s+(.*)$/.exec(row.stdout.trim())
    if (!match) return null
    const command = match[2].split(/\s+/)[0]
    const name = path.basename(command).toLowerCase()
    for (const agent of ['opencode', 'codex', 'copilot', 'claude']) if (name.includes(agent)) return agent
    pid = Number(match[1])
  }
  return null
}
const ahpClient = new CoordinatorAhpClient({
  attachUrl: baseUrl,
  title: 'Brumby MCP bridge',
})
let coordinatorDiscoveryRole = null
const discoveryRefreshes = new Set()
function updateCoordinatorDiscoveryRole(role) {
  const next = role === 'lead' || role === 'teammate' ? role : null
  if (next === coordinatorDiscoveryRole) return
  coordinatorDiscoveryRole = next
  for (const refresh of discoveryRefreshes) refresh()
}

let coordinatorCursor = null
let coordinatorIdentityFile = process.env.BRUMBY_COORD_IDENTITY_FILE?.trim() || null
let coordinatorIdentity = (() => {
  const runId = process.env.BRUMBY_COORD_RUN_ID?.trim()
  const agentId = process.env.BRUMBY_COORD_AGENT_ID?.trim()
  const token = process.env.BRUMBY_COORD_TOKEN?.trim()
  return runId && agentId && token ? { runId, agentId, token } : null
})()

function coordinatorNegotiation() {
  return {
    client: { name: 'brumby-mcp', version: '1.3.0', protocolVersion: EXTERNAL_COORD_PROTOCOL_VERSION },
    capabilities: {
      unattended: process.env.BRUMBY_COORD_WORKER === '1',
      sessionResume: true,
      maxParallelTasks: 1,
      tools: [...COORDINATOR_MCP_TOOL_NAMES],
    },
  }
}

if (!coordinatorIdentity && coordinatorIdentityFile) {
  try {
    const saved = JSON.parse(await readFile(coordinatorIdentityFile, 'utf8'))
    if (saved?.runId && saved?.agentId && saved?.token) coordinatorIdentity = saved
  } catch {
    // coord_resume can repair a missing or invalid identity file.
  }
}

function normalizeBaseUrl(value) {
  const trimmed = String(value ?? '')
    .trim()
    .replace(/\/+$/, '')
  if (/^\d+$/.test(trimmed)) return `http://127.0.0.1:${trimmed}`
  if (!/^https?:\/\//i.test(trimmed)) return `http://${trimmed}`
  return trimmed
}

function textResult(value) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value) }],
    ...(value && typeof value === 'object' && !Array.isArray(value) ? { structuredContent: value } : {}),
  }
}

function shouldPushCoordinatorAction(runId, action) {
  if (action?.type !== 'session/metaChanged') return true
  // AHP includes a derived liveness.ageSeconds value in session metadata, so
  // the same durable board can otherwise look different on every 500ms host
  // refresh. Keep meaningful agent/task timestamps, but ignore that clock-only
  // field before deciding whether MCP subscribers need another invalidation.
  const fingerprint = JSON.stringify(action._meta, (key, value) => (key === 'liveness' ? undefined : value))
  if (pushMetaFingerprints.get(runId) === fingerprint) return false
  pushMetaFingerprints.set(runId, fingerprint)
  return true
}

function scheduleCoordinatorPush(server, runId) {
  if (pushTimers.has(runId)) return
  const timer = setTimeout(() => {
    pushTimers.delete(runId)
    void server.server.sendResourceUpdated({ uri: COORDINATOR_CURRENT_RUN_URI }).catch(() => {})
  }, 25)
  timer.unref?.()
  pushTimers.set(runId, timer)
}

function clearCoordinatorPush(runId) {
  const timer = pushTimers.get(runId)
  if (timer) clearTimeout(timer)
  pushTimers.delete(runId)
  pushMetaFingerprints.delete(runId)
}

function taskStorePath() {
  const configured = process.env.BRUMBY_MCP_TASK_FILE?.trim()
  if (configured) return path.resolve(configured)
  if (coordinatorIdentityFile) return `${coordinatorIdentityFile}.mcp-tasks.json`
  if (coordinatorIdentity) {
    return path.join(os.homedir(), '.brumby', 'coordinator', coordinatorIdentity.runId, `${coordinatorIdentity.agentId}.mcp-tasks.json`)
  }
  throw new Error('Join, create, or resume a Coordinator run before creating an MCP task')
}

async function taskStore() {
  const file = taskStorePath()
  let store = taskStores.get(file)
  if (!store) {
    store = new DurableMcpTaskStore(file)
    taskStores.set(file, store)
  }
  await store.load()
  return store
}

function supportsMcpTasks(ctx) {
  const capabilities = ctx?.mcpReq?.envelope?.[CLIENT_CAPABILITIES_META_KEY]
  return Boolean(capabilities?.extensions?.[MCP_TASKS_EXTENSION])
}

function requireMcpTasks(ctx) {
  if (supportsMcpTasks(ctx)) return
  throw new ProtocolError(ProtocolErrorCode.MissingRequiredClientCapability, 'Missing required client capability', {
    requiredCapabilities: { extensions: { [MCP_TASKS_EXTENSION]: {} } },
  })
}

function createMcpProgressReporter(ctx, total) {
  const progressToken = ctx?.mcpReq?._meta?.progressToken
  if (!((typeof progressToken === 'string' && progressToken.length > 0) || (typeof progressToken === 'number' && Number.isFinite(progressToken)))) return null

  let lastProgress = -1
  let pending = Promise.resolve()
  return {
    send: async (progress, message) => {
      if (progress <= lastProgress) return pending
      lastProgress = progress
      pending = pending
        .then(() =>
          ctx.mcpReq.notify({
            method: 'notifications/progress',
            params: { progressToken, progress, total, message },
          }),
        )
        // Progress is optional. A client that closes its notification channel
        // must not turn a successful Coordinator wait into a failed tool call.
        .catch(() => {})
      return pending
    },
    flush: () => pending,
  }
}

async function withMcpProgress(ctx, { total, startedMessage, completedMessage }, operation) {
  const reporter = createMcpProgressReporter(ctx, total)
  if (!reporter) return operation()

  const startedAt = Date.now()
  await reporter.send(0, startedMessage)
  const timer = setInterval(
    () => {
      const elapsed = Math.min(total - 1, Math.max(1, Date.now() - startedAt))
      void reporter.send(elapsed, startedMessage)
    },
    Math.min(5_000, Math.max(250, Math.floor(total / 4))),
  )
  timer.unref?.()
  try {
    const result = await operation()
    await reporter.send(total, completedMessage)
    return result
  } finally {
    clearInterval(timer)
    await reporter.flush()
  }
}

function coordinatorRunStatus(result) {
  return result?.actionable?.runStatus ?? result?.snapshot?.run?.status ?? result?.run?.status ?? null
}

function coordinatorTaskStatusMessage(result) {
  const snapshot = result?.snapshot ?? result
  const runStatus = coordinatorRunStatus(result) ?? 'unknown'
  const tasks = Array.isArray(snapshot?.tasks) ? snapshot.tasks : []
  const terminal = tasks.filter((task) => ['completed', 'failed', 'cancelled'].includes(task.status)).length
  return tasks.length > 0
    ? `Coordinator run ${runStatus}: ${terminal}/${tasks.length} tasks terminal.`
    : `Coordinator run ${runStatus}; waiting for board activity.`
}

function planReviewInput(status, taskId) {
  const snapshot = status?.snapshot ?? status
  const task = snapshot?.tasks?.find?.((entry) => entry.id === taskId)
  const plan = [...(snapshot?.events ?? [])].reverse().find((event) => event.type === 'task.planned' && event.taskId === taskId)
  const planText = [plan?.summary, plan?.detail].filter(Boolean).join('\n\n')
  return {
    method: 'elicitation/create',
    params: {
      mode: 'form',
      message: `Review the submitted plan for ${task?.title ?? taskId}.${planText ? `\n\n${planText}` : ''}`,
      requestedSchema: {
        type: 'object',
        properties: {
          approved: { type: 'boolean', title: 'Approve plan' },
          summary: { type: 'string', title: 'Review summary' },
          detail: { type: 'string', title: 'Detailed guidance' },
        },
        required: ['approved'],
        additionalProperties: false,
      },
    },
  }
}

function taskToolError(error) {
  const message = error instanceof Error ? error.message : String(error)
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  }
}

function taskBelongsToCurrentParticipant(record) {
  return Boolean(coordinatorIdentity && record?.operation?.runId === coordinatorIdentity.runId && record?.operation?.agentId === coordinatorIdentity.agentId)
}

async function updateTaskIfActive(store, taskId, update) {
  return store.update(taskId, (current) => (isTerminalMcpTask(current) ? null : typeof update === 'function' ? update(current) : update))
}

async function runCoordinatorWaitTask(store, record) {
  const operation = record.operation
  const { snapshot: _snapshot, ...compact } = await coordinatorRequest('wait', {
    cursor: operation.cursor,
    timeoutMs: operation.timeoutMs,
    agent: operation.agent,
    until: operation.until,
  })
  await updateTaskIfActive(store, record.taskId, {
    status: 'completed',
    statusMessage: compact.timedOut ? 'Coordinator wait completed without a board change.' : 'Coordinator board activity is ready.',
    result: textResult(compact),
  })
}

async function runCoordinatorAwaitTask(store, record) {
  let cursor = record.operation.cursor
  while (true) {
    const current = await store.getRecord(record.taskId)
    if (!current || isTerminalMcpTask(current)) return

    const status = await coordinatorRequest('status')
    const runStatus = coordinatorRunStatus(status)
    if (['completed', 'failed', 'stopped'].includes(runStatus)) {
      await updateTaskIfActive(store, record.taskId, {
        status: 'completed',
        statusMessage: `Coordinator run reached terminal status ${runStatus}.`,
        result: textResult(status),
      })
      return
    }

    const plansAwaitingReview = status?.actionable?.plansAwaitingReview ?? []
    if (plansAwaitingReview.length > 0) {
      const inputRequests = {}
      const planInputTasks = {}
      for (const taskId of plansAwaitingReview) {
        const key = `plan-review:${taskId}:${randomUUID()}`
        inputRequests[key] = planReviewInput(status, taskId)
        planInputTasks[key] = taskId
      }
      await updateTaskIfActive(store, record.taskId, (task) => ({
        status: 'input_required',
        statusMessage: `${plansAwaitingReview.length} Coordinator plan review${plansAwaitingReview.length === 1 ? ' requires' : 's require'} input.`,
        inputRequests,
        operation: { ...task.operation, planInputTasks },
      }))
      return
    }

    await updateTaskIfActive(store, record.taskId, (task) => ({
      statusMessage: coordinatorTaskStatusMessage(status),
      operation: { ...task.operation, cursor: status?.cursor ?? cursor },
    }))
    cursor = status?.cursor ?? cursor

    const waited = await coordinatorRequest('wait', {
      cursor,
      timeoutMs: 25_000,
    })
    cursor = waited?.cursor ?? cursor
    await updateTaskIfActive(store, record.taskId, (task) => ({
      statusMessage: coordinatorTaskStatusMessage(waited),
      operation: { ...task.operation, cursor },
    }))
  }
}

async function runMcpTask(store, record) {
  const runnerKey = `${store.filePath}\0${record.taskId}`
  if (taskRunners.has(runnerKey) || isTerminalMcpTask(record)) return
  const runner = (async () => {
    try {
      if (!taskBelongsToCurrentParticipant(record)) {
        throw new Error('The persisted MCP task belongs to a different Coordinator participant')
      }
      if (record.operation.kind === 'coord-wait') await runCoordinatorWaitTask(store, record)
      else if (record.operation.kind === 'coord-await-run') await runCoordinatorAwaitTask(store, record)
      else throw new Error(`Unsupported persisted MCP task operation: ${record.operation.kind}`)
    } catch (error) {
      await updateTaskIfActive(store, record.taskId, {
        status: 'completed',
        statusMessage: 'The asynchronous Coordinator operation returned an error.',
        result: taskToolError(error),
      })
    }
  })().finally(() => taskRunners.delete(runnerKey))
  taskRunners.set(runnerKey, runner)
}

async function createMcpTask(operation, statusMessage, { ttlMs = DEFAULT_MCP_TASK_TTL_MS } = {}) {
  const store = await taskStore()
  if (operation.kind === 'coord-await-run') {
    const existing = await store.findActive(
      (task) => task.operation?.kind === operation.kind && task.operation?.runId === operation.runId && task.operation?.agentId === operation.agentId,
    )
    if (existing) {
      void runMcpTask(store, existing)
      return taskSeed(existing)
    }
  }
  const seed = await store.create({
    operation,
    statusMessage,
    ttlMs,
    pollIntervalMs: DEFAULT_MCP_TASK_POLL_INTERVAL_MS,
  })
  const record = await store.getRecord(seed.taskId)
  if (record) void runMcpTask(store, record)
  return seed
}

function installMcpTasksHandlers(server) {
  const protocol = server.server
  const resolveCodec = protocol._negotiatedWireCodec?.bind(protocol)
  if (!resolveCodec) throw new Error('The installed MCP server does not expose the codec seam required by ext-tasks')
  const taskCodecs = new WeakMap()
  protocol._negotiatedWireCodec = () => {
    const codec = resolveCodec()
    if (codec.era !== '2026-07-28') return codec
    let extended = taskCodecs.get(codec)
    if (!extended) {
      extended = new Proxy(codec, {
        get(target, property, receiver) {
          if (property === 'hasRequestMethod') {
            return (method) => MCP_TASK_METHODS.has(method) || target.hasRequestMethod(method)
          }
          return Reflect.get(target, property, receiver)
        },
      })
      taskCodecs.set(codec, extended)
    }
    return extended
  }

  const taskIdParams = z.object({ taskId: z.string().min(1) })
  const resultSchema = z.looseObject({})
  protocol.setRequestHandler('tasks/get', { params: taskIdParams, result: resultSchema }, async ({ taskId }, ctx) => {
    requireMcpTasks(ctx)
    const store = await taskStore()
    const record = await store.getRecord(taskId)
    if (!record) throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Failed to retrieve task: Task not found')
    if (!isTerminalMcpTask(record)) void runMcpTask(store, record)
    return await store.get(taskId)
  })
  protocol.setRequestHandler(
    'tasks/update',
    {
      // MCP v2 lifts inputResponses into ctx.mcpReq before custom-method
      // validation, so keep the wire field optional here and consume the lifted
      // view when Coordinator adapters begin surfacing input_required tasks.
      params: z.object({ taskId: z.string().min(1), inputResponses: z.record(z.string(), z.unknown()).optional() }),
      result: resultSchema,
    },
    async ({ taskId, inputResponses: inlineInputResponses }, ctx) => {
      requireMcpTasks(ctx)
      const store = await taskStore()
      const record = await store.getRecord(taskId)
      if (!record) {
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Failed to update task: Task not found')
      }
      const inputResponses = ctx.mcpReq.inputResponses ?? inlineInputResponses ?? {}
      if (record.status === 'input_required') {
        const remainingRequests = { ...(record.inputRequests ?? {}) }
        const remainingPlanTasks = { ...(record.operation?.planInputTasks ?? {}) }
        for (const [key, response] of Object.entries(inputResponses)) {
          const planTaskId = remainingPlanTasks[key]
          if (!planTaskId || !remainingRequests[key]) continue
          const accepted = response?.action === 'accept'
          const content = response?.content && typeof response.content === 'object' ? response.content : {}
          await coordinatorRequest('review_plan', {
            taskId: planTaskId,
            approved: accepted && content.approved === true,
            summary: typeof content.summary === 'string' ? content.summary : undefined,
            detail: typeof content.detail === 'string' ? content.detail : undefined,
            requestId: `mcp-task-${record.taskId.slice(0, 36)}-${key.slice(-36)}`,
          })
          delete remainingRequests[key]
          delete remainingPlanTasks[key]
        }
        const hasOutstandingInput = Object.keys(remainingRequests).length > 0
        await store.update(taskId, (task) => ({
          status: hasOutstandingInput ? 'input_required' : 'working',
          statusMessage: hasOutstandingInput
            ? `${Object.keys(remainingRequests).length} Coordinator plan reviews still require input.`
            : 'Plan reviews submitted; monitoring the Coordinator run.',
          inputRequests: hasOutstandingInput ? remainingRequests : undefined,
          operation: { ...task.operation, planInputTasks: remainingPlanTasks },
        }))
        if (!hasOutstandingInput) {
          const resumed = await store.getRecord(taskId)
          if (resumed) void runMcpTask(store, resumed)
        }
      }
      // Unknown and already-satisfied keys are intentionally ignored.
      return { resultType: 'complete' }
    },
  )
  protocol.setRequestHandler('tasks/cancel', { params: taskIdParams, result: resultSchema }, async ({ taskId }, ctx) => {
    requireMcpTasks(ctx)
    const store = await taskStore()
    if (!(await store.requestCancellation(taskId))) {
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Failed to cancel task: Task not found')
    }
    return { resultType: 'complete' }
  })
}

async function requestJson(path, init, timeoutMs = 10_000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    })
    if (!response.ok) {
      const payload = await response.json().catch(() => null)
      const detail = payload && typeof payload.error === 'string' ? payload.error : `${response.status} ${response.statusText}`
      throw new Error(`Brumby request failed: ${detail}`)
    }
    return await response.json().catch(() => null)
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`Brumby did not respond at ${baseUrl}`)
    }
    if (error instanceof TypeError) {
      throw new Error(`Cannot reach Brumby at ${baseUrl}. Start \`bunx @soopster/brumby web\` first.`)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}

function resolveSessionId(value) {
  const explicit = typeof value === 'string' ? value.trim() : ''
  const configured = process.env.BRUMBY_SESSION_ID?.trim() ?? ''
  const sessionId = explicit || configured
  if (!sessionId) {
    throw new Error('session_id is required for the CLI bridge (or set BRUMBY_SESSION_ID)')
  }
  return sessionId
}

async function persistCoordinatorIdentity(participant) {
  coordinatorIdentityFile ??= path.join(os.homedir(), '.brumby', 'coordinator', participant.runId, `${participant.agentId}.json`)
  await mkdir(path.dirname(coordinatorIdentityFile), { recursive: true, mode: 0o700 })
  await writeFile(
    coordinatorIdentityFile,
    `${JSON.stringify(
      {
        runId: participant.runId,
        agentId: participant.agentId,
        token: participant.token,
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  )
  await chmod(coordinatorIdentityFile, 0o600)
}

async function bindCoordinatorParticipant(result) {
  const participant = result?.participant
  if (participant?.runId && participant?.agentId && participant?.token) {
    coordinatorIdentity = {
      runId: participant.runId,
      agentId: participant.agentId,
      token: participant.token,
    }
    coordinatorCursor = null
    updateCoordinatorDiscoveryRole(participant.role)
    await persistCoordinatorIdentity(participant)
    return {
      ...result,
      // The first model turn needs the current board, not a replay of a mature
      // run's history. Status/wait and inbox provide the incremental context.
      ...(result.snapshot
        ? {
            snapshot: { ...result.snapshot, messages: [], events: [] },
          }
        : {}),
      participant: { ...participant, token: undefined },
      identityFile: coordinatorIdentityFile,
      pushResource: coordinatorTransport() === 'ahp' ? COORDINATOR_CURRENT_RUN_URI : undefined,
      resume: `If this CLI restarts and reports it is unbound, call coord_resume with run_id ${JSON.stringify(participant.runId)} and agent_id ${JSON.stringify(participant.agentId)}; no token is needed.`,
      autonomy: `Run brumby coord worker --identity ${JSON.stringify(coordinatorIdentityFile)} --attach ${JSON.stringify(baseUrl)} for unattended operation.`,
    }
  }
  return result
}

// A bound bridge speaks for exactly one participant. A confused model that
// re-joins mid-run would fork a duplicate identity and orphan the original
// (observed live: a resumed worker created a stray teammate) — refuse instead.
// A binding to a TERMINAL run is spent, not sacred: a lead that finalized one
// run must be able to create or join the next without restarting its CLI, so
// check the run's status before refusing and auto-unbind when it is finished.
async function requireUnboundBridge(tool) {
  if (!coordinatorIdentity) return
  let runStatus = null
  try {
    const status = await coordinatorRequest('status')
    runStatus = status?.actionable?.runStatus ?? status?.snapshot?.run?.status ?? null
  } catch (error) {
    // Unknown run/participant (pruned or deleted ledger rows) is a dead
    // binding; anything else (daemon unreachable) keeps the refusal below.
    if (/unknown|not found|no such/i.test(String(error?.message ?? ''))) runStatus = 'stopped'
  }
  if (['completed', 'failed', 'stopped'].includes(runStatus)) {
    clearCoordinatorPush(coordinatorIdentity.runId)
    coordinatorIdentity = null
    coordinatorCursor = null
    if (!process.env.BRUMBY_COORD_IDENTITY_FILE?.trim()) coordinatorIdentityFile = null
    return
  }
  throw new Error(
    `This bridge is already bound to run ${coordinatorIdentity.runId} as participant ${coordinatorIdentity.agentId}. ` +
      `Use coord_status/coord_wait to continue that run; use coord_resume only to rebind explicitly. ${tool} is for unbound bridges.`,
  )
}

async function coordinatorRequest(action, payload = {}, requireIdentity = true) {
  if (requireIdentity && !coordinatorIdentity) {
    throw new Error(
      'This CLI is not bound to a Coordinator run. Call coord_join_run (teammate) or coord_create_run (lead) once, or coord_resume with credentials your host supplied; then retry.',
    )
  }
  const body = {
    ...(coordinatorIdentity ?? {}),
    ...payload,
  }
  if (IDEMPOTENT_COORDINATOR_ACTIONS.has(action) && !body.requestId) {
    body.requestId = `mcp-${randomUUID()}`
  }
  const result =
    coordinatorTransport() === 'http'
      ? await requestJson(
          '/api/agent-protocol/external',
          {
            method: 'POST',
            body: JSON.stringify({ action, ...body }),
          },
          action === 'wait' || body.waitMs ? 65_000 : 10_000,
        )
      : await ahpClient.request(action, body, action === 'wait' || body.waitMs ? 65_000 : 10_000)
  const participant =
    result?.participant ??
    result?.snapshot?.agents?.find((agent) => agent.id === coordinatorIdentity?.agentId) ??
    (result?.agentId === coordinatorIdentity?.agentId && result?.runId === coordinatorIdentity?.runId ? result : null)
  if (participant?.role) updateCoordinatorDiscoveryRole(participant.role)
  if (['completed', 'failed', 'stopped'].includes(result?.snapshot?.run?.status ?? result?.runStatus)) updateCoordinatorDiscoveryRole(null)
  // status/wait return the latest event cursor; remembering it here keeps the
  // next coord_wait from waking on state this bridge has already seen.
  if (result && typeof result.cursor === 'string' && result.cursor) {
    coordinatorCursor = result.cursor
  }
  return action === 'create_task' ? coordinatorModelResult(action, result) : result
}

// In-process sessions build their tools from the shared contract; taking each
// description from it keeps what a CLI reads and what an in-app teammate reads
// the same text. The suffix is for what only a stdio CLI needs to hear.
function bridgeDescription(name, bridgeOnly) {
  return bridgeOnly ? `${coordToolDescription(name)} ${bridgeOnly}` : coordToolDescription(name)
}

// The MCP client names itself in `initialize`, and that name is the CLI the
// agent is running in. Defaulting a missing `provider` to codex instead put
// every Claude/OpenCode/Copilot lead that omitted it on the roster as Codex —
// mislabelled, and staffed for failover as the wrong provider.
// Names measured from the real CLIs (2026-10-18): Codex 0.163 `codex-mcp-client`,
// Copilot 1.0.98 `copilot-cli`, pi-mcp-adapter `pi-mcp-<server>`, and OpenCode
// 2.0.8 the bare `cli` — matched exactly, since a substring would catch anything.
const CLIENT_PROVIDER_PATTERNS = [
  [/claude/i, 'claude'],
  [/opencode/i, 'opencode'],
  [/^cli$/i, 'opencode'],
  [/copilot/i, 'copilot'],
  [/codex/i, 'codex'],
  [/^pi(\b|[-_])/i, 'pi'],
]

function providerFromClientName(name, env = process.env) {
  const text = String(name ?? '')
  for (const [pattern, provider] of CLIENT_PROVIDER_PATTERNS) if (pattern.test(text)) return provider
  return callerAgentProvider(env) ?? null
}

// ── Tools that plugins and mods offer to agents ──────────────────────────────────────────────────────
// The app lists them (GET /api/plugins/tools) and runs them (POST); this registers each as an MCP tool so an agent
// in any CLI sees it beside the coord_* tools, and keeps the list current: a plugin turned off, or a mod reloaded,
// changes the tools on the next sync (the SDK sends `tools/list_changed` when one is added or removed).
// The app not running is not an error here: the coordinator tools still work, and the next sync tries again.
const customPluginToolSyncMs = Number(process.env.BRUMBY_PLUGIN_TOOL_SYNC_MS)
const PLUGIN_TOOL_SYNC_MS = Math.max(200, customPluginToolSyncMs || 30_000)
const PLUGIN_TOOL_IDLE_SYNC_MS = customPluginToolSyncMs ? PLUGIN_TOOL_SYNC_MS : 60_000
function pluginToolZod(field) {
  const base =
    field.t === 'string'
      ? z
          .string()
          .min(field.min ?? 0)
          .max(field.max ?? 40_000)
      : field.t === 'number'
        ? (field.int ? z.number().int() : z.number()).min(field.min ?? -Infinity).max(field.max ?? Infinity)
        : field.t === 'boolean'
          ? z.boolean()
          : z.enum(field.values)
  const described = field.description ? base.describe(field.description) : base
  return field.optional ? described.optional() : described
}
function syncPluginTools(serverInstance, taken) {
  const registered = new Map() // full name -> { handle, signature }
  const sync = async () => {
    let listed
    try {
      listed = (await requestJson('/api/plugins/tools', undefined, 5_000))?.tools
    } catch {
      return true
    }
    if (!Array.isArray(listed)) return true
    let changed = false
    const live = new Set()
    for (const tool of listed) {
      if (typeof tool?.name !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(tool.name) || taken.has(tool.name) || tool.name.startsWith('coord_')) continue
      live.add(tool.name)
      const signature = JSON.stringify([tool.description, tool.scope, tool.fields, tool.timeoutMs])
      if (registered.get(tool.name)?.signature === signature) continue
      changed = true
      registered.get(tool.name)?.handle.remove()
      const shape = Object.fromEntries(Object.entries(tool.fields ?? {}).map(([name, field]) => [name, pluginToolZod(field)]))
      const handle = serverInstance.registerTool(
        tool.name,
        {
          description: `${tool.description} (from the ${tool.pluginId} plugin)`,
          inputSchema: shape,
          annotations: tool.scope === 'read' ? { readOnlyHint: true } : { readOnlyHint: false, destructiveHint: false },
        },
        async (args) => {
          try {
            const result = await requestJson(
              '/api/plugins/tools',
              { method: 'POST', body: JSON.stringify({ name: tool.name, args, cwd: bridgeCwd }) },
              Math.min(Math.max(20_000, (Number.isFinite(tool.timeoutMs) ? tool.timeoutMs : 0) + 5_000), 245_000),
            )
            return { content: [{ type: 'text', text: String(result?.text ?? '') }], ...(result?.isError ? { isError: true } : {}) }
          } catch (error) {
            return { content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true }
          }
        },
      )
      registered.set(tool.name, { handle, signature })
    }
    for (const [name, entry] of registered) {
      if (!live.has(name)) {
        changed = true
        entry.handle.remove()
        registered.delete(name)
      }
    }
    return changed
  }
  const reconcile = async () => {
    const changed = await sync().catch(() => true)
    const timer = setTimeout(
      () => {
        void reconcile()
      },
      changed ? PLUGIN_TOOL_SYNC_MS : PLUGIN_TOOL_IDLE_SYNC_MS,
    )
    timer.unref?.()
  }
  void reconcile()
}

function createMcpServer() {
  // 2026-07-28 clients name themselves per request (the `_meta` envelope);
  // 2025-era clients only in `initialize`.
  const callerProvider = (explicit, ctx) => {
    if (explicit) return explicit
    const envelope = ctx?.mcpReq?.envelope
    const clientName = envelope?.['io.modelcontextprotocol/clientInfo']?.name ?? envelope?.clientInfo?.name ?? server.server.getClientVersion()?.name
    return providerFromClientName(clientName) ?? 'codex'
  }
  const server = new McpServer(
    {
      name: 'brumby',
      title: 'Brumby Coordinator',
      version: '2.0.0',
      description: 'Durable multi-provider task coordination, mailboxes, path locks, session search, and transcript access.',
      websiteUrl: 'https://github.com/Soopster/brumby',
    },
    {
      capabilities: {
        tools: { listChanged: true },
        resources: { subscribe: coordinatorTransport() === 'ahp' },
        extensions: {
          [MCP_UI_EXTENSION]: { mimeTypes: ['text/html;profile=mcp-app'] },
          [MCP_TASKS_EXTENSION]: {},
        },
      },
      cacheHints: {
        'server/discover': { ttlMs: 60_000, cacheScope: 'public' },
        'resources/list': { ttlMs: 60_000, cacheScope: 'public' },
        'resources/read': { ttlMs: 60_000, cacheScope: 'public' },
        'prompts/list': { ttlMs: 60_000, cacheScope: 'public' },
        'tools/list': { ttlMs: 5_000, cacheScope: 'private' },
      },
      instructions: [
        'Coordinate Claude, Codex, OpenCode, Copilot, and Pi through a shared task board and mailbox.',
        `Read ${COORDINATOR_SKILL_URI} for the workflow. Resume a bound identity; otherwise create or join once. Never disclose capability tokens.`,
        'Read status and inbox, answer reply-required mail with in_reply_to, claim one task, honor locks and approval gates, verify before completing, and release or checkpoint unfinished work.',
        'Send actionable changes to affected teammates; publish reusable findings. Keep mailbox narration concise.',
        'Leads assign with coord_delegate (coord_capabilities lists valid model and effort IDs). Rejections are specific: fix what the message names.',
        `Prefer coord worker for unattended work. Managed turns must return when idle: never coord_wait. Interactive hosts subscribe to ${COORDINATOR_CURRENT_RUN_URI} and re-read after resources/updated; use coord_wait only without subscriptions.`,
        'The AHP bridge reconnects and retries safe calls once. For retries across tool calls, supply request_id on the FIRST mutation (including acknowledging inbox reads) and reuse it with identical arguments. Generated keys cover only retries within one call.',
        'After a transport error, retry reads or explicitly keyed mutations with the same identity after about 2s. For an unkeyed mutation or create/join with an unknown outcome, reconcile persisted identity and board state before repeating. Fix validation or gate errors instead of blindly retrying. Empty waits are normal.',
      ].join(' '),
    },
  )

  coordinatorSkillCatalog.attach(server)
  installMcpTasksHandlers(server)
  ahpClient.onAction((envelope) => {
    const channel = typeof envelope?.channel === 'string' ? envelope.channel : ''
    const encodedRunId = /^ahp-session:\/([^/?#]+)$/.exec(channel)?.[1]
    let runId = ''
    try {
      runId = encodedRunId ? decodeURIComponent(encodedRunId) : ''
    } catch {}
    if (!runId || runId !== coordinatorIdentity?.runId) return
    if (!shouldPushCoordinatorAction(runId, envelope.action)) return
    // Resource notifications are the 2026 MCP push primitive. The AHP action
    // is deliberately only an invalidation signal: readers reconcile against
    // the authoritative Coordinator ledger through the resource callback.
    scheduleCoordinatorPush(server, runId)
  })

  server.registerResource(
    'Current Coordinator run',
    COORDINATOR_CURRENT_RUN_URI,
    {
      title: 'Current Coordinator run',
      description:
        'Private live projection of this MCP bridge participant’s Coordinator board. Subscribe once for push-based board invalidations, then re-read after each resources/updated notification.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 0, cacheScope: 'private' },
    },
    async (uri) => {
      if (!coordinatorIdentity) {
        throw new Error('Join, create, or resume a Coordinator run before reading the live run resource')
      }
      const status = await coordinatorRequest('status')
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(status),
            _meta: {
              runId: coordinatorIdentity.runId,
              agentId: coordinatorIdentity.agentId,
            },
          },
        ],
      }
    },
  )

  server.registerResource(
    'Brumby Coordinator skill index',
    COORDINATOR_SKILL_INDEX_URI,
    {
      title: 'Brumby skills',
      description: 'SEP-2640-compatible index of Brumby skills available over MCP Resources.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 60_000, cacheScope: 'public' },
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify([
            {
              name: 'coordinate-agents',
              description: coordinatorSkillDescription,
              type: 'skill-md',
              url: COORDINATOR_SKILL_URI,
            },
            {
              name: 'brumby-plugins',
              description: pluginSkillDescription,
              type: 'skill-md',
              url: PLUGIN_SKILL_URI,
            },
          ]),
        },
      ],
    }),
  )

  for (const [name, uri, text] of [
    ['Brumby plugin authoring skill', PLUGIN_SKILL_URI, pluginSkillMarkdown],
    ['Brumby plugin authoring reference', PLUGIN_REFERENCE_URI, pluginReferenceMarkdown],
  ]) {
    server.registerResource(
      name,
      uri,
      {
        title: name,
        mimeType: 'text/markdown',
        cacheHint: { ttlMs: 60_000, cacheScope: 'public' },
      },
      async (resourceUri) => ({
        contents: [{ uri: resourceUri.href, mimeType: 'text/markdown', text }],
      }),
    )
  }

  server.registerResource(
    'Coordinate agents protocol and hosts reference',
    COORDINATOR_PROTOCOL_REFERENCE_URI,
    {
      title: 'Coordinate agents protocol and hosts reference',
      description: 'Progressively disclosed MCP host, capability, protocol, and A2A guidance referenced by the coordinate-agents skill.',
      mimeType: 'text/markdown',
      cacheHint: { ttlMs: 60_000, cacheScope: 'public' },
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: coordinatorProtocolReferenceMarkdown }],
    }),
  )

  server.registerResource(
    'Coordinate agents playbooks and memory reference',
    COORDINATOR_PLAYBOOK_REFERENCE_URI,
    {
      title: 'Coordinate agents playbooks and memory reference',
      description: 'Progressively disclosed playbook, durable memory, context-search, and reusable-role guidance referenced by the coordinate-agents skill.',
      mimeType: 'text/markdown',
      cacheHint: { ttlMs: 60_000, cacheScope: 'public' },
    },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: coordinatorPlaybookReferenceMarkdown }],
    }),
  )

  server.registerResource(
    'Brumby Coordinator A2A Agent Card',
    COORDINATOR_A2A_CARD_URI,
    {
      title: 'Coordinator A2A Agent Card',
      description:
        'A2A 1.0 discovery document for peer agents. Read this resource to discover the ' +
        'high-level A2A task interface; keep using coord_* MCP tools for this CLI agent’s internal board, mailbox, and lock operations.',
      mimeType: 'application/json',
      cacheHint: { ttlMs: 30_000, cacheScope: 'public' },
    },
    async (uri) => {
      const card = await requestJson('/.well-known/agent-card.json')
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(card),
            _meta: { a2aAgentCardUrl: `${baseUrl}/.well-known/agent-card.json` },
          },
        ],
      }
    },
  )

  server.registerResource(
    'Brumby Coordinator dashboard',
    COORDINATOR_APP_URI,
    {
      title: 'Coordinator dashboard',
      description: 'Interactive MCP App for inspecting the current Coordinator board returned by coord_status.',
      mimeType: 'text/html;profile=mcp-app',
      cacheHint: { ttlMs: 60_000, cacheScope: 'public' },
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/html;profile=mcp-app',
          text: coordinatorAppHtml,
          _meta: { ui: { prefersBorder: true, csp: {} } },
        },
      ],
    }),
  )

  server.registerPrompt(
    'coordinate_agents',
    {
      title: 'Coordinate agents',
      description: 'Start or resume a reliable Brumby Coordinator workflow.',
      argsSchema: z.object({
        objective: z.string().min(1).describe('The overall objective for the coordinated run'),
        role: z.enum(['lead', 'teammate']).optional().describe('Defaults to lead'),
      }),
    },
    ({ objective, role }) => ({
      description: 'Coordinator workflow prompt backed by the coordinate-agents skill resource.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `${role === 'teammate' ? 'Join' : 'Lead'} a Brumby Coordinator run for this objective:\n\n${objective}\n\nRead ${COORDINATOR_SKILL_URI} first, then follow its task, mailbox, lock, progress, and completion rules.`,
          },
        },
      ],
    }),
  )

  registerReviewTools(server, requestJson, bridgeCwd)

  server.registerTool(
    'search_sessions',
    {
      description: "Search Brumby's persistent cross-provider session index. Returns session IDs and matching transcript snippets.",
      inputSchema: {
        query: z.string().min(1).describe('Text to search for'),
        limit: z.number().int().min(1).max(20).optional(),
        provider: z.enum(['all', ...PROVIDERS]).optional(),
        current_project_only: z.boolean().optional().describe('Restrict results to the bridge process working directory'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ query, limit, provider, current_project_only }) => {
      const params = new URLSearchParams({
        q: query,
        limit: String(limit ?? 10),
        includeWorktrees: 'true',
      })
      if (provider) params.set('provider', provider)
      if (current_project_only) params.set('dir', process.cwd())
      const result = await requestJson(`/api/session-index/search?${params}`)
      return textResult({
        total: result.total,
        results: Array.isArray(result.results)
          ? result.results.map(({ session, matches }) => ({
              provider: session?.provider,
              session_id: session?.sessionId,
              title: session?.customTitle ?? session?.title,
              cwd: session?.cwd,
              matches: Array.isArray(matches)
                ? matches.map((match) => ({
                    message_uuid: match.uuid,
                    role: match.type,
                    snippet: match.snippet,
                    timestamp: match.timestamp,
                  }))
                : [],
            }))
          : [],
      })
    },
  )

  server.registerTool(
    'list_sessions',
    {
      description:
        'List running and recently active Brumby sessions that can receive a direct cross-session message. Use session_id with message_session; names are display labels only.',
      inputSchema: {
        exclude_session_id: z.string().min(1).optional().describe('Session to omit; defaults to BRUMBY_SESSION_ID when configured'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ exclude_session_id }) => {
      const exclude = exclude_session_id?.trim() || process.env.BRUMBY_SESSION_ID?.trim()
      const params = exclude ? `?exclude=${encodeURIComponent(exclude)}` : ''
      const result = await requestJson(`/api/agents${params}`)
      return textResult({
        sessions: Array.isArray(result.sessions)
          ? result.sessions.map((session) => ({
              session_id: session.sessionId,
              name: session.name,
              provider: session.provider,
              running: session.running === true,
              cwd: session.cwd,
              title: session.title,
            }))
          : [],
      })
    },
  )

  server.registerTool(
    'message_session',
    {
      description:
        'Send a plain-text prompt to another Brumby session. The call succeeds only after the destination provider accepts the turn; startup failures are returned as MCP errors. Prefer a full session_id from list_sessions.',
      inputSchema: {
        to: z.string().min(1).describe('Target session_id from list_sessions; an exact unique display name is also accepted'),
        text: z.string().min(1).max(20_000).describe('Message for the destination agent'),
        from_session_id: z.string().min(1).optional().describe('Sender session; defaults to BRUMBY_SESSION_ID when configured'),
        from_name: z.string().min(1).max(120).optional().describe('Human-readable sender label'),
      },
    },
    async ({ to, text, from_session_id, from_name }) => {
      const fromSessionId = from_session_id?.trim() || process.env.BRUMBY_SESSION_ID?.trim()
      const result = await requestJson(
        '/api/agents/message',
        {
          method: 'POST',
          body: JSON.stringify({
            to,
            text,
            ...(fromSessionId ? { fromSessionId } : {}),
            fromName: from_name?.trim() || (fromSessionId ? `session-${fromSessionId.replace(/[^a-zA-Z0-9]/g, '').slice(-8)}` : 'Brumby MCP'),
          }),
        },
        65_000,
      )
      return textResult(result)
    },
  )

  server.registerTool(
    'get_session_transcript',
    {
      description:
        'Read a session transcript from any Brumby provider. Returns full-fidelity canonical messages, including text, reasoning, tool calls, tool results, and system events.',
      inputSchema: {
        session_id: z.string().min(1).optional().describe('Required unless BRUMBY_SESSION_ID is configured'),
        provider: z.enum(PROVIDERS).optional().describe("Provider returned by search_sessions; defaults to Brumby's active provider"),
        offset: z.number().int().min(0).optional().describe('Zero-based message offset; defaults to 0'),
        limit: z.number().int().min(1).max(500).optional().describe('Messages to return; defaults to 100'),
        tail: z.boolean().optional().describe('Read the newest messages instead of starting at offset'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ session_id, provider, offset, limit, tail }) => {
      const sessionId = resolveSessionId(session_id)
      const params = new URLSearchParams({
        offset: String(offset ?? 0),
        limit: String(limit ?? 100),
      })
      if (provider) params.set('provider', provider)
      if (tail) params.set('tail', '1')

      const result = await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/messages?${params}`)
      const messages = Array.isArray(result.messages) ? result.messages : []
      const resultOffset = Number.isFinite(result.offset) ? result.offset : (offset ?? 0)
      const total = Number.isFinite(result.total) ? result.total : resultOffset + messages.length
      const nextOffset = resultOffset + messages.length

      return textResult({
        session_id: sessionId,
        provider: provider ?? result.provider,
        offset: resultOffset,
        total,
        has_more: nextOffset < total,
        next_offset: nextOffset < total ? nextOffset : null,
        messages,
      })
    },
  )

  server.registerTool(
    'set_bookmark',
    {
      description: 'Add or remove a local Brumby bookmark for a transcript message.',
      inputSchema: {
        message_uuid: z.string().min(1),
        session_id: z.string().optional().describe('Required unless BRUMBY_SESSION_ID is configured'),
        provider: z.enum(PROVIDERS).optional(),
        bookmarked: z.boolean().optional().describe('False removes the bookmark; defaults to true'),
        label: z.string().max(120).optional(),
        preview: z.string().max(500).optional(),
      },
    },
    async ({ message_uuid, session_id, provider, bookmarked, label, preview }) => {
      const sessionId = resolveSessionId(session_id)
      const result = await requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/bookmarks`, {
        method: 'POST',
        body: JSON.stringify({
          provider,
          uuid: message_uuid,
          bookmarked: bookmarked !== false,
          meta: { label, preview },
        }),
      })
      return textResult({
        session_id: sessionId,
        message_uuid,
        bookmarked: Array.isArray(result.ids) && result.ids.includes(message_uuid),
      })
    },
  )

  server.registerTool(
    'post_attention',
    {
      description: 'Post an item to the live Brumby human-attention inbox.',
      inputSchema: {
        title: z.string().min(1).max(160),
        detail: z.string().max(1000).optional(),
        session_id: z.string().optional().describe('Required unless BRUMBY_SESSION_ID is configured'),
        provider: z.enum(PROVIDERS).optional(),
      },
    },
    async ({ title, detail, session_id, provider }) => {
      const sessionId = resolveSessionId(session_id)
      const result = await requestJson('/api/sessions/running', {
        method: 'POST',
        body: JSON.stringify({
          sessionId,
          provider: provider ?? 'claude',
          title,
          detail,
        }),
      })
      return textResult(result.attention)
    },
  )

  const coordinatorTools = new Map()
  function refreshCoordinatorTools() {
    let changed = false
    for (const [name, handle] of coordinatorTools) {
      const enabled = coordToolAllowedForRole(name, coordinatorDiscoveryRole)
      if (enabled !== handle.enabled) {
        handle.enabled = enabled
        changed = true
      }
    }
    // One catalog invalidation per rebind, rather than one per hidden tool.
    if (changed) server.sendToolListChanged()
  }
  discoveryRefreshes.add(refreshCoordinatorTools)
  function registerCoordinatorTool(name, config, handler) {
    const handle = server.registerTool(name, config, handler)
    coordinatorTools.set(name, handle)
    if (!coordToolAllowedForRole(name, coordinatorDiscoveryRole)) handle.disable()
    return handle
  }

  registerCoordinatorTool(
    'coord_list_runs',
    {
      description: 'List recent Brumby Coordinator runs that an external CLI can join.',
      inputSchema: { limit: z.number().int().min(1).max(100).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) => {
      const result = await coordinatorRequest('list_runs', { limit: limit ?? 20 }, false)
      return textResult(result)
    },
  )

  registerCoordinatorTool(
    'coord_create_run',
    {
      description:
        'Create a Coordinator run and bind this CLI as its lead. Seed the whole board from a saved playbook (playbook_name + args) or an inline playbook object — phases become dependency barriers and no planning turn is needed — or omit both and add tasks with coord_create_task.',
      inputSchema: {
        prompt: z.string().min(1).optional().describe('Run objective; optional when a playbook is supplied'),
        name: z.string().min(1).max(80).describe('Human-readable name for this CLI participant'),
        provider: z
          .enum(PROVIDERS)
          .optional()
          .describe('Your own CLI. Inferred from the MCP client when omitted (codex if it cannot tell); pass it when running under a different host'),
        max_agents: z.number().int().min(2).max(16).optional(),
        cwd: z.string().min(1).optional().describe('Working checkout; defaults to this CLI project directory'),
        gate_command: z.string().max(1000).optional(),
        require_plan_approval: z.boolean().optional(),
        autonomy: z.enum(['low', 'medium', 'high']).optional(),
        acceptance_contract: z.record(z.string(), z.unknown()).optional(),
        require_review: z.boolean().optional(),
        budget: z.object({ maxTokens: z.number().int().positive().optional(), maxDurationMinutes: z.number().positive().optional() }).optional(),
        playbook_name: z.string().min(1).max(64).optional().describe('Saved playbook in <cwd>/.brumby/playbooks/ to seed the board from'),
        playbook: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Inline playbook object: { name, description?, phases: [{ title, tasks: [{ key?, title, detail, paths?, dependsOn? }] }] }'),
        args: z.unknown().optional().describe('Interpolated into {{args}} / {{args.<key>}} in playbook task text'),
        respond_to_mode: z
          .enum(['owner-only', 'allowlist', 'anyone', 'nobody'])
          .optional()
          .describe(
            "Which senders' mailbox messages reach this CLI. Defaults to anyone (today's behavior). owner-only/allowlist always implicitly include the lead.",
          ),
        respond_to_allowlist: z
          .array(z.string())
          .optional()
          .describe('Participant names or ids to accept messages from — required when respond_to_mode is allowlist'),
      },
    },
    async (
      {
        prompt,
        name,
        provider,
        max_agents,
        cwd,
        gate_command,
        require_plan_approval,
        autonomy,
        acceptance_contract,
        require_review,
        budget,
        playbook_name,
        playbook,
        args,
        respond_to_mode,
        respond_to_allowlist,
      },
      ctx,
    ) => {
      await requireUnboundBridge('coord_create_run')
      const result = await bindCoordinatorParticipant(
        await coordinatorRequest(
          'create_run',
          {
            prompt,
            name,
            provider: callerProvider(provider, ctx),
            maxAgents: max_agents,
            cwd: cwd ?? bridgeCwd,
            gateCommand: gate_command,
            requirePlanApproval: require_plan_approval,
            autonomy,
            acceptanceContract: acceptance_contract,
            requireReview: require_review,
            budget,
            playbookName: playbook_name,
            playbook,
            args,
            respondToMode: respond_to_mode,
            respondToAllowlist: respond_to_allowlist,
            ...coordinatorNegotiation(),
          },
          false,
        ),
      )
      return textResult(result)
    },
  )

  registerCoordinatorTool(
    'coord_preview_playbook',
    {
      description:
        'Dry-run a saved or inline playbook + args: returns the exact task ids, titles, prompts, and dependency graph coord_create_run would seed, without creating a run. Use to sanity-check args before committing.',
      inputSchema: {
        playbook_name: z.string().min(1).max(64).optional().describe('Saved playbook in <cwd>/.brumby/playbooks/'),
        playbook: z.record(z.string(), z.unknown()).optional().describe('Inline playbook object instead of playbook_name'),
        args: z.unknown().optional().describe('Interpolated into {{args}} / {{args.<key>}} in playbook task text'),
        cwd: z.string().min(1).optional().describe('Checkout to search for playbook_name; defaults to this CLI project directory'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ playbook_name, playbook, args, cwd }) =>
      textResult(
        await coordinatorRequest(
          'preview_playbook',
          {
            playbookName: playbook_name,
            playbook,
            args,
            cwd: cwd ?? bridgeCwd,
          },
          false,
        ),
      ),
  )

  registerCoordinatorTool(
    'coord_list_playbooks',
    {
      description: 'List saved Coordinator playbooks (reusable run definitions) for a checkout. Run one with coord_create_run playbook_name + args.',
      inputSchema: {
        cwd: z.string().min(1).optional().describe('Checkout to search; defaults to this CLI project directory'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ cwd }) => textResult(await coordinatorRequest('list_playbooks', { cwd: cwd ?? bridgeCwd }, false)),
  )

  registerCoordinatorTool(
    'coord_save_playbook',
    {
      description:
        "Lead-only: save the current run's task board as a reusable playbook under <run cwd>/.brumby/playbooks/<name>.json, preserving phases and dependencies so the run can be replayed with coord_create_run.",
      inputSchema: {
        playbook_name: z.string().min(1).max(64).describe('Lowercase slug (a-z, 0-9, hyphens)'),
        description: z.string().max(500).optional(),
        args_hint: z.string().max(500).optional().describe('Guidance for what to pass as args when replaying'),
        request_id: requestIdField,
      },
    },
    async ({ playbook_name, description, args_hint, request_id }) =>
      textResult(
        await coordinatorRequest('save_playbook', {
          playbookName: playbook_name,
          description,
          argsHint: args_hint,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_join_run',
    {
      description:
        "Join a Coordinator run and bind this CLI as a named teammate. Omit run_id to auto-join the newest joinable run, preferring one whose checkout matches this CLI's project directory; use coord_list_runs first only when you need to pick between several live runs.",
      inputSchema: {
        run_id: z.string().min(1).optional().describe('Explicit run to join; omit to discover the newest joinable run for this checkout'),
        name: z.string().min(1).max(80),
        provider: z
          .enum(PROVIDERS)
          .optional()
          .describe('Your own CLI. Inferred from the MCP client when omitted (codex if it cannot tell); pass it when running under a different host'),
        cwd: z.string().min(1).optional().describe('Working checkout; defaults to this CLI project directory'),
        respond_to_mode: z
          .enum(['owner-only', 'allowlist', 'anyone', 'nobody'])
          .optional()
          .describe(
            "Which senders' mailbox messages reach this CLI. Defaults to anyone (today's behavior). owner-only/allowlist always implicitly include the lead.",
          ),
        respond_to_allowlist: z
          .array(z.string())
          .optional()
          .describe('Participant names or ids to accept messages from — required when respond_to_mode is allowlist'),
      },
    },
    async ({ run_id, name, provider, cwd, respond_to_mode, respond_to_allowlist }, ctx) => {
      await requireUnboundBridge('coord_join_run')
      const result = await bindCoordinatorParticipant(
        await coordinatorRequest(
          'join_run',
          {
            runId: run_id,
            name,
            provider: callerProvider(provider, ctx),
            cwd: cwd ?? bridgeCwd,
            respondToMode: respond_to_mode,
            respondToAllowlist: respond_to_allowlist,
            ...coordinatorNegotiation(),
          },
          false,
        ),
      )
      return textResult(result)
    },
  )

  registerCoordinatorTool(
    'coord_resume',
    {
      description:
        'Rebind this CLI to the participant it already is, after a restart or reconnect lost the binding. Pass the run_id and agent_id from your earlier join/create result; the bridge reads the saved credential itself, so you never need to open the identity file or handle the token. Pass token only when your host handed you one. This does not create a participant: use it instead of joining again, which would leave a duplicate.',
      inputSchema: {
        run_id: z.string().min(1),
        agent_id: z.string().min(1),
        token: z.string().min(1).optional().describe('Only when the host supplied it; omit to use the credential this machine saved at join'),
        identity_file: z.string().min(1).optional().describe('The identityFile path from the join/create result, when it is not the default location'),
      },
    },
    async ({ run_id, agent_id, token, identity_file }) => {
      let credential = token
      let resumedFile = null
      if (!credential) {
        const file = identity_file ? path.resolve(identity_file) : path.join(os.homedir(), '.brumby', 'coordinator', run_id, `${agent_id}.json`)
        let saved = null
        try {
          saved = JSON.parse(await readFile(file, 'utf8'))
        } catch {
          /* reported below */
        }
        if (saved?.runId !== run_id || saved?.agentId !== agent_id || !saved?.token) {
          throw new Error(
            `No saved credential for ${agent_id} in run ${run_id} at ${file}. Check the ids against your join result, pass its identityFile as identity_file, or ask the host/operator for the binding; do not join again as a new participant.`,
          )
        }
        credential = saved.token
        resumedFile = file
      }
      // A failed resume must not cost a binding that was working.
      const previous = coordinatorIdentity
      const previousFile = coordinatorIdentityFile
      const previousRole = coordinatorDiscoveryRole
      // Rebinding writes the identity back; it must land in its own file, not the
      // file of whatever this bridge was bound to before.
      if (resumedFile && !process.env.BRUMBY_COORD_IDENTITY_FILE?.trim()) coordinatorIdentityFile = resumedFile
      coordinatorIdentity = { runId: run_id, agentId: agent_id, token: credential }
      try {
        const result = await bindCoordinatorParticipant(await coordinatorRequest('resume', coordinatorNegotiation()))
        return textResult(result)
      } catch (error) {
        coordinatorIdentity = previous
        updateCoordinatorDiscoveryRole(previousRole)
        coordinatorIdentityFile = previousFile
        throw error
      }
    },
  )

  registerCoordinatorTool(
    'coord_capabilities',
    {
      description: bridgeDescription('coord_capabilities'),
      inputSchema: {
        provider: z.enum(['claude', 'codex', 'opencode', 'copilot', 'pi', 'acp']).optional(),
        provider_instance_id: z.string().min(1).max(64).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ provider, provider_instance_id }) => textResult(await coordinatorRequest('capabilities', { provider, providerInstanceId: provider_instance_id })),
  )

  const resultDestination = z.enum(['target', 'dependencies']).optional()

  registerCoordinatorTool(
    'coord_read_result_diff',
    {
      description: bridgeDescription('coord_read_result_diff'),
      inputSchema: {
        task_id: z.string().min(1),
        review_token: z.string().min(1),
        destination: resultDestination,
        file: z.string().min(1).optional(),
        offset: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(16000).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ task_id, review_token, destination, file, offset, limit }) =>
      textResult(await coordinatorRequest('read_result_diff', { taskId: task_id, reviewToken: review_token, destination, file, offset, limit })),
  )

  registerCoordinatorTool(
    'coord_read_result',
    {
      description: bridgeDescription('coord_read_result'),
      inputSchema: { task_id: z.string().min(1), destination: resultDestination, include_diff: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ task_id, destination, include_diff }) =>
      textResult(await coordinatorRequest('read_result', { taskId: task_id, destination, includeDiff: include_diff })),
  )

  registerCoordinatorTool(
    'coord_integrate_result',
    {
      description: bridgeDescription('coord_integrate_result'),
      inputSchema: { task_id: z.string().min(1), destination: resultDestination, review_token: z.string().min(1), request_id: z.string().min(1).max(160) },
    },
    async ({ task_id, review_token, request_id, destination }) =>
      textResult(await coordinatorRequest('integrate_result', { taskId: task_id, reviewToken: review_token, requestId: request_id, destination })),
  )

  registerCoordinatorTool(
    'coord_inspect_operation',
    {
      description: bridgeDescription('coord_inspect_operation'),
      inputSchema: { tool_name: z.string().min(1), operation_request_id: z.string().min(1).max(160) },
      annotations: { readOnlyHint: true },
    },
    async ({ tool_name, operation_request_id }) =>
      textResult(await coordinatorRequest('inspect_operation', { toolName: tool_name, operationRequestId: operation_request_id })),
  )

  registerCoordinatorTool(
    'coord_read_task',
    {
      description: bridgeDescription('coord_read_task'),
      inputSchema: { task_id: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ task_id }) => textResult(await coordinatorRequest('read_task', { taskId: task_id })),
  )

  registerCoordinatorTool(
    'coord_list_tasks',
    {
      description: bridgeDescription('coord_list_tasks'),
      inputSchema: {
        cursor: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(100).optional(),
        status: z.enum(['pending', 'claimed', 'planning', 'planned', 'in_progress', 'blocked', 'completed', 'failed', 'cancelled']).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ cursor, limit, status }) => textResult(await coordinatorRequest('list_tasks', { cursor, limit, status })),
  )

  registerCoordinatorTool(
    'coord_cancel_task',
    {
      description: bridgeDescription('coord_cancel_task'),
      inputSchema: { task_id: z.string().min(1), expected_revision: z.string().min(1), reason: z.string().min(1), request_id: requestIdField },
      annotations: { destructiveHint: true },
    },
    async ({ task_id, expected_revision, reason, request_id }) =>
      textResult(await coordinatorRequest('cancel_task', { taskId: task_id, expectedRevision: expected_revision, reason, requestId: request_id })),
  )

  registerCoordinatorTool(
    'coord_resume_agent',
    {
      description: bridgeDescription('coord_resume_agent'),
      inputSchema: {
        agent_id: z.string().min(1),
        expected_task_id: z.string().min(1).optional(),
        expected_session_id: z.string().min(1),
        expected_claim_generation: z.number().int().min(0).optional(),
        expected_attempt_id: z.string().min(1).optional(),
        request_id: requestIdField,
      },
    },
    async ({ agent_id, expected_task_id, expected_session_id, expected_claim_generation, expected_attempt_id, request_id }) =>
      textResult(
        await coordinatorRequest('resume_agent', {
          targetAgentId: agent_id,
          expectedTaskId: expected_task_id,
          expectedSessionId: expected_session_id,
          expectedClaimGeneration: expected_claim_generation,
          expectedAttemptId: expected_attempt_id,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_inspect_recovery',
    {
      description: bridgeDescription('coord_inspect_recovery'),
      inputSchema: { agent: z.string().min(1).optional() },
      annotations: { readOnlyHint: true },
    },
    async ({ agent }) => textResult(await coordinatorRequest('inspect_recovery', { agent })),
  )

  registerCoordinatorTool(
    'coord_acknowledge_execution',
    {
      description: bridgeDescription('coord_acknowledge_execution'),
      inputSchema: {
        agent_id: z.string().min(1),
        expected_task_id: z.string().min(1),
        expected_created_at: z.string().min(1),
        request_id: requestIdField,
      },
    },
    async ({ agent_id, expected_task_id, expected_created_at, request_id }) =>
      textResult(
        await coordinatorRequest('acknowledge_execution', {
          targetAgentId: agent_id,
          expectedTaskId: expected_task_id,
          expectedCreatedAt: expected_created_at,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_status',
    {
      description: bridgeDescription('coord_status'),
      inputSchema: { view: z.enum(['full', 'actionable']).optional() },
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: COORDINATOR_APP_URI, visibility: ['model', 'app'] } },
    },
    async ({ view }) => textResult(await coordinatorRequest('status', { view })),
  )

  registerCoordinatorTool(
    'coord_wait',
    {
      description: bridgeDescription(
        'coord_wait',
        'Tasks-capable MCP clients receive a durable asynchronous handle for non-zero waits; other clients retain the blocking result. If it THROWS instead (network error, timeout), that is a real disconnect: wait ~2s and retry the same call rather than giving up or re-joining.',
      ),
      inputSchema: {
        cursor: z.string().min(1).optional().describe('Opaque cursor from the previous coord_wait; normally omit because this bridge remembers it'),
        timeout_ms: z.number().int().min(0).max(55_000).optional().describe('Defaults to 25000 milliseconds'),
        agent: z.string().min(1).optional().describe('Teammate name or id to wait on (not yourself). Omit to wake on any board change.'),
        until: z
          .array(z.enum(['idle', 'ready', 'done', 'blocked', 'failed', 'stopped', 'working']))
          .max(7)
          .optional()
          .describe('States that end a wait on agent; defaults to every settled state (all but working)'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ cursor, timeout_ms, agent, until }, ctx) => {
      if (supportsMcpTasks(ctx) && timeout_ms !== 0) {
        return createMcpTask(
          {
            kind: 'coord-wait',
            runId: coordinatorIdentity?.runId,
            agentId: coordinatorIdentity?.agentId,
            cursor: cursor ?? coordinatorCursor ?? undefined,
            timeoutMs: timeout_ms,
            agent,
            until,
          },
          'Waiting durably for another participant to change the Coordinator run.',
          {
            // A worker calls this every ~25s for the run's whole lifetime (days for
            // an unattended run); the 7-day default TTL would let the ledger grow
            // to tens of thousands of records. Each wait is normally consumed via
            // tasks/get within moments, so an hour of slack for a slow/distracted
            // client is generous without letting steady-state size run away.
            ttlMs: 60 * 60 * 1000,
          },
        )
      }
      const effectiveTimeoutMs = timeout_ms ?? 25_000
      const wait = () =>
        coordinatorRequest('wait', {
          cursor: cursor ?? coordinatorCursor ?? undefined,
          timeoutMs: timeout_ms,
          agent,
          until,
        })
      const { snapshot: _snapshot, ...compact } =
        effectiveTimeoutMs > 0
          ? await withMcpProgress(
              ctx,
              {
                total: effectiveTimeoutMs,
                startedMessage: 'Waiting for another participant to change the Coordinator run.',
                completedMessage: 'Coordinator wait finished.',
              },
              wait,
            )
          : await wait()
      return textResult(compact)
    },
  )

  registerCoordinatorTool(
    'coord_await_run',
    {
      description:
        "Create a durable MCP Task that monitors this participant's Coordinator run until it reaches completed, failed, or stopped. " +
        "Pending lead plan reviews surface as input_required elicitations and tasks/update applies the user's response. Use this for an unattended run or an external supervisor that continues working independently; interactive leads should keep acting on pushed current-run state, or coord_status/coord_wait only as a non-subscribing fallback, instead of passively awaiting their own work. Requires io.modelcontextprotocol/tasks.",
      inputSchema: {
        ttl_ms: z
          .number()
          .int()
          .min(60_000)
          .max(30 * 24 * 60 * 60 * 1000)
          .optional()
          .describe('How long the durable task handle is retained; defaults to seven days'),
      },
    },
    async ({ ttl_ms }, ctx) => {
      if (!supportsMcpTasks(ctx)) {
        return {
          ...textResult({
            error: 'coord_await_run requires a client request that declares io.modelcontextprotocol/tasks',
          }),
          isError: true,
        }
      }
      if (!coordinatorIdentity) {
        return {
          ...textResult({ error: 'Join, create, or resume a Coordinator run before awaiting it' }),
          isError: true,
        }
      }
      return createMcpTask(
        {
          kind: 'coord-await-run',
          runId: coordinatorIdentity.runId,
          agentId: coordinatorIdentity.agentId,
          cursor: coordinatorCursor ?? undefined,
        },
        'Monitoring the Coordinator run until it reaches a terminal state.',
        {
          ttlMs: ttl_ms ?? DEFAULT_MCP_TASK_TTL_MS,
        },
      )
    },
  )

  registerCoordinatorTool(
    'coord_create_task',
    {
      description: bridgeDescription('coord_create_task'),
      inputSchema: {
        assign_to: z
          .string()
          .min(1)
          .max(160)
          .optional()
          .describe(
            'Lead-only: delegate atomically to an idle teammate by name or ID, reusing its session. Busy/conflicting assignments leave no task. Delivery is queued, not proof of execution.',
          ),
        title: z.string().min(1).max(160),
        detail: z.string().min(1).max(8000),
        paths: z.array(z.string().min(1)).max(100).optional(),
        depends_on: z.array(z.string().min(1)).max(100).optional(),
        phase: z
          .string()
          .min(1)
          .max(120)
          .optional()
          .describe('Playbook phase title this task belongs to (rollup grouping; barriers are not re-derived mid-run)'),
        role: z.enum(['lead', 'teammate', 'any']).optional().describe('Participant role responsible for this task; defaults to teammate'),
        role_name: z
          .string()
          .min(1)
          .max(80)
          .optional()
          .describe(
            'Specialization label the claiming teammate should adopt for this task, e.g. "Explorer" or "Refactorer" — your own invented persona, not a fixed enum',
          ),
        role_description: z
          .string()
          .min(1)
          .max(1000)
          .optional()
          .describe('What this specialization means: scope, approach, constraints. Shown to the teammate when it works this task.'),
        seat: z.enum(['director', 'executor', 'validator', 'watcher']).optional(),
        requested_provider: z.enum(PROVIDERS).optional(),
        requested_provider_instance_id: z.string().min(1).max(64).optional(),
        requested_model: z.string().min(1).max(200).optional(),
        requested_effort: z.string().min(1).max(100).optional(),
        verify_commands: z.array(z.string().min(1)).max(20).optional(),
        request_id: requestIdField,
      },
    },
    async ({
      assign_to,
      title,
      detail,
      paths,
      depends_on,
      phase,
      role,
      role_name,
      role_description,
      seat,
      requested_provider,
      requested_provider_instance_id,
      requested_model,
      requested_effort,
      verify_commands,
      request_id,
    }) =>
      textResult(
        await coordinatorRequest('create_task', {
          assignTo: assign_to,
          title,
          detail,
          paths,
          dependsOn: depends_on,
          phase,
          targetRole: role,
          roleName: role_name,
          roleDescription: role_description,
          seat,
          requestedProvider: requested_provider,
          requestedProviderInstanceId: requested_provider_instance_id,
          requestedModel: requested_model,
          requestedEffort: requested_effort,
          verifyCommands: verify_commands,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_delegate',
    {
      description: bridgeDescription('coord_delegate'),
      inputSchema: {
        to: z.string().min(1).max(160).optional().describe('Existing teammate name or id for follow-up work in its session. Overrides name.'),
        name: z
          .string()
          .min(1)
          .max(32)
          .optional()
          .describe(
            'Teammate to reuse or create, named for its job: a lowercase letter then letters, digits, - or _ (e.g. reviewer). lead, all and agent-N are reserved.',
          ),
        wait_ms: z
          .number()
          .int()
          .min(0)
          .max(55_000)
          .optional()
          .describe('Interactive hosts only: also wait this long for the work to settle. Waiting never cancels the work. Managed turns omit it.'),
        requested_provider: z
          .enum(['claude', 'codex', 'opencode', 'copilot', 'pi', 'acp'])
          .optional()
          .describe('Provider for a NEW teammate; an existing teammate keeps its own and a mismatch is rejected'),
        requested_provider_instance_id: z.string().min(1).max(64).optional(),
        requested_model: z.string().min(1).max(200).optional().describe('A models[].value from coord_capabilities; omit for the team default'),
        requested_effort: z.string().min(1).max(100).optional().describe('An effort level coord_capabilities lists for that model; omit for the team default'),
        title: z.string().min(1).max(160),
        detail: z
          .string()
          .min(1)
          .max(8000)
          .describe('Everything the teammate needs: outcome, acceptance evidence, constraints. It does not see your conversation.'),
        paths: z
          .array(z.string().min(1))
          .max(100)
          .optional()
          .describe('Files or globs the task may write; granted as locks. Keep them disjoint from other open tasks.'),
        verify_commands: z.array(z.string().min(1)).max(20).optional().describe('Commands the completion gate runs; the task cannot complete while one fails'),
        request_id: requestIdField,
      },
    },
    async ({
      to,
      name,
      wait_ms,
      requested_provider,
      requested_provider_instance_id,
      requested_model,
      requested_effort,
      title,
      detail,
      paths,
      verify_commands,
      request_id,
    }) =>
      textResult(
        await coordinatorRequest('create_task', {
          assignTo: to ?? 'auto',
          teammateName: to ? undefined : name,
          waitMs: wait_ms,
          requestedProvider: requested_provider,
          requestedProviderInstanceId: requested_provider_instance_id,
          requestedModel: requested_model,
          requestedEffort: requested_effort,
          title,
          detail,
          paths,
          verifyCommands: verify_commands,
          targetRole: 'teammate',
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_claim_task',
    {
      description: bridgeDescription('coord_claim_task'),
      inputSchema: { task_id: z.string().min(1).optional(), request_id: requestIdField },
    },
    async ({ task_id, request_id }) => textResult(await coordinatorRequest('claim_task', { taskId: task_id, requestId: request_id })),
  )

  registerCoordinatorTool(
    'coord_release_task',
    {
      description: bridgeDescription('coord_release_task'),
      inputSchema: {
        task_id: z.string().min(1),
        reason: z.string().max(1000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ task_id, reason, request_id }) =>
      textResult(
        await coordinatorRequest('release_task', {
          taskId: task_id,
          reason,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_leave_run',
    {
      description: bridgeDescription('coord_leave_run'),
      inputSchema: {
        reason: z.string().max(1000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ reason, request_id }) => {
      const result = await coordinatorRequest('leave_run', {
        reason,
        requestId: request_id,
      })
      // A successful leave frees this bridge to create/join a different run next.
      // The participant row survives server-side (status 'stopped') for audit, so
      // requireUnboundBridge can't infer this locally — unbind explicitly instead
      // of waiting for a status check that would otherwise still refuse rebinding.
      coordinatorIdentity = null
      updateCoordinatorDiscoveryRole(null)
      coordinatorCursor = null
      if (!process.env.BRUMBY_COORD_IDENTITY_FILE?.trim()) coordinatorIdentityFile = null
      return textResult(result)
    },
  )

  registerCoordinatorTool(
    'coord_read_inbox',
    {
      description: bridgeDescription(
        'coord_read_inbox',
        'Print one line per message to your own terminal, "<- <fromAgentId>: <body>" — the human watching this terminal cannot see the mailbox otherwise.',
      ),
      inputSchema: {
        after: z.string().min(1).optional().describe('Message cursor returned by the previous call'),
        limit: z.number().int().min(1).max(200).optional(),
        acknowledge: z.boolean().optional().describe('Defaults to true'),
        unresolved: z.boolean().optional().describe('List unanswered reply-required messages instead of unread mail; never acknowledges'),
        request_id: requestIdField,
      },
    },
    async ({ after, limit, acknowledge, unresolved, request_id }) =>
      textResult(
        await coordinatorRequest('read_inbox', {
          after,
          limit,
          acknowledge,
          unresolved,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_send_message',
    {
      description: bridgeDescription(
        'coord_send_message',
        'Print one line to your own terminal after sending, "-> <to>: <one-line summary>" — this is the only way the human watching this terminal sees you communicating.',
      ),
      inputSchema: {
        to: z
          .string()
          .min(1)
          .describe(
            'Agent name or id from coord_status\'s roster, or one of two broadcast aliases: "all" (every other active participant — the lead\'s way to announce a priority change or new context to the whole team at once) or "lead" (the current lead, from any teammate; the lead itself has no "lead" to address). Reused names resolve to whichever active participant holds that name now.',
          ),
        message: z.string().min(1).max(8000),
        kind: z
          .enum(['request', 'response', 'status', 'finding', 'handoff', 'review_request', 'review_result'])
          .optional()
          .describe(
            '"status" alone batches/delays delivery (see tool description) regardless of priority — use "request" (default) for anything that should appear immediately, "status" only for routine progress the recipient can see whenever they next check mail',
          ),
        priority: z
          .enum(['urgent', 'normal', 'status'])
          .optional()
          .describe(
            '"status" alone batches/delays delivery (see tool description) regardless of kind. "urgent" does not bypass batching if kind is also "status" — never combine kind:"status" with something you need seen promptly',
          ),
        reply_required: z.boolean().optional(),
        correlation_id: z.string().min(1).max(160).optional(),
        in_reply_to: z.string().min(1).optional().describe('Must address exactly one participant — not valid with to: "all"'),
        request_id: requestIdField,
      },
    },
    async ({ to, message, kind, priority, reply_required, correlation_id, in_reply_to, request_id }) =>
      textResult(
        await coordinatorRequest('send_message', {
          to,
          message,
          kind,
          priority,
          replyRequired: reply_required,
          correlationId: correlation_id,
          inReplyTo: in_reply_to,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_read_handoff',
    {
      description: bridgeDescription('coord_read_handoff'),
      inputSchema: { handoff_id: z.string().min(1) },
      annotations: { readOnlyHint: true },
    },
    async ({ handoff_id }) => textResult(await coordinatorRequest('read_handoff', { handoffId: handoff_id })),
  )

  registerCoordinatorTool(
    'coord_handoff_task',
    {
      description: bridgeDescription('coord_handoff_task'),
      inputSchema: {
        task_id: z.string().min(1),
        summary: z.string().min(1).max(1000),
        detail: z.string().max(8000).optional(),
        failure_class: z.enum([
          'rate_limited',
          'authentication_failed',
          'context_exhausted',
          'approval_blocked',
          'cli_missing',
          'transient_transport',
          'provider_failure',
          'provider_timeout',
          'supervisor_stopped',
        ]),
        request_id: requestIdField,
      },
    },
    async ({ task_id, summary, detail, failure_class, request_id }) =>
      textResult(
        await coordinatorRequest('handoff_task', {
          taskId: task_id,
          summary,
          detail,
          failureClass: failure_class,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_request_locks',
    {
      description: bridgeDescription('coord_request_locks'),
      inputSchema: { paths: z.array(z.string().min(1)).min(1).max(100), request_id: requestIdField },
    },
    async ({ paths, request_id }) => textResult(await coordinatorRequest('request_locks', { paths, requestId: request_id })),
  )

  registerCoordinatorTool(
    'coord_progress',
    {
      description: bridgeDescription('coord_progress'),
      inputSchema: {
        status: z.enum(['ready', 'working', 'idle', 'blocked', 'heartbeat']),
        task_id: z.string().min(1).optional(),
        summary: z.string().max(2000).optional(),
        detail: z.string().max(8000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ status, task_id, summary, detail, request_id }) =>
      textResult(
        await coordinatorRequest('progress', {
          status,
          taskId: task_id,
          summary,
          detail,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_publish_finding',
    {
      description: bridgeDescription('coord_publish_finding'),
      inputSchema: {
        kind: z.enum(['finding', 'learning', 'handoff', 'review.requested']),
        summary: z.string().min(1).max(2000),
        detail: z.string().max(COORD_FINDING_DETAIL_MAX_CHARS).optional(),
        task_id: z.string().min(1).optional(),
        request_id: requestIdField,
      },
    },
    async ({ kind, summary, detail, task_id, request_id }) =>
      textResult(
        await coordinatorRequest('finding', {
          kind,
          summary,
          detail,
          taskId: task_id,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_query_context',
    {
      description: bridgeDescription('coord_query_context'),
      annotations: { readOnlyHint: true },
      inputSchema: {
        query: z.string().min(1).max(300).optional(),
        event_id: z.string().min(1).max(160).optional(),
        limit: z.number().int().min(1).max(20).optional(),
        detail_chars: z.number().int().min(0).max(32000).optional(),
      },
    },
    async ({ query, event_id, limit, detail_chars }) =>
      textResult(
        await coordinatorRequest('query_context', {
          query,
          eventId: event_id,
          limit,
          detailChars: detail_chars,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_remember',
    {
      description: bridgeDescription('coord_remember'),
      inputSchema: {
        summary: z.string().min(1).max(2000),
        detail: z.string().max(8000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ summary, detail, request_id }) =>
      textResult(
        await coordinatorRequest('remember', {
          summary,
          detail,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_save_role',
    {
      description: bridgeDescription(
        'coord_save_role',
        'Optionally set a suggested provider/model for the role (persona-pack-style default) — surfaced in the task text for whoever claims it; omitting provider/model on an update keeps whatever was set before.',
      ),
      inputSchema: {
        name: z.string().min(1).max(80),
        description: z.string().min(1).max(1000),
        default_provider: z.enum(PROVIDERS).optional().describe('Suggested provider for tasks in this role'),
        default_model: z.string().min(1).max(200).optional().describe('Suggested model for tasks in this role'),
        request_id: requestIdField,
      },
    },
    async ({ name, description, default_provider, default_model, request_id }) =>
      textResult(
        await coordinatorRequest('save_role', {
          name,
          description,
          defaultProvider: default_provider,
          defaultModel: default_model,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_list_roles',
    {
      description: bridgeDescription('coord_list_roles'),
      annotations: { readOnlyHint: true },
    },
    async () => textResult(await coordinatorRequest('list_roles')),
  )

  registerCoordinatorTool(
    'coord_submit_plan',
    {
      description: bridgeDescription('coord_submit_plan'),
      inputSchema: {
        task_id: z.string().min(1),
        summary: z.string().min(1).max(2000),
        detail: z.string().max(8000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ task_id, summary, detail, request_id }) =>
      textResult(
        await coordinatorRequest('submit_plan', {
          taskId: task_id,
          summary,
          detail,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_review_plan',
    {
      description: bridgeDescription('coord_review_plan'),
      inputSchema: {
        task_id: z.string().min(1),
        approved: z.boolean(),
        summary: z.string().max(2000).optional(),
        detail: z.string().max(8000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ task_id, approved, summary, detail, request_id }) =>
      textResult(
        await coordinatorRequest('review_plan', {
          taskId: task_id,
          approved,
          summary,
          detail,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_review_phase',
    {
      description: bridgeDescription('coord_review_phase'),
      inputSchema: {
        phase: z.string().min(1).max(120),
        approved: z.boolean(),
        summary: z.string().max(2000).optional(),
        detail: z.string().max(8000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ phase, approved, summary, detail, request_id }) =>
      textResult(
        await coordinatorRequest('review_phase', {
          phase,
          approved,
          summary,
          detail,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_review_run',
    {
      description: bridgeDescription('coord_review_run'),
      inputSchema: {
        approved: z.boolean(),
        summary: z.string().min(1).max(2000),
        detail: z.string().max(16000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ approved, summary, detail, request_id }) =>
      textResult(
        await coordinatorRequest('review_run', {
          approved,
          summary,
          detail,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_resolve_decision',
    {
      description: bridgeDescription('coord_resolve_decision'),
      inputSchema: {
        task_id: z.string().min(1),
        decision_id: z.string().min(1),
        answer: z.string().min(1).max(4000),
        deferred: z.boolean().optional(),
        request_id: requestIdField,
      },
    },
    async ({ task_id, decision_id, answer, deferred, request_id }) =>
      textResult(
        await coordinatorRequest('resolve_decision', {
          taskId: task_id,
          decisionId: decision_id,
          answer,
          deferred,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_promote_learning',
    {
      description: bridgeDescription('coord_promote_learning'),
      inputSchema: {
        candidate_id: z.string().min(1),
        target: z.enum(['playbook', 'role', 'project_memory']),
        request_id: requestIdField,
      },
    },
    async ({ candidate_id, target, request_id }) =>
      textResult(
        await coordinatorRequest('promote_learning', {
          candidateId: candidate_id,
          target,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_cancel_turn',
    {
      description: bridgeDescription('coord_cancel_turn'),
      inputSchema: {
        agent_id: z.string().min(1).describe('Target participant name or id — not yourself.'),
        request_id: requestIdField,
      },
    },
    async ({ agent_id, request_id }) =>
      textResult(
        await coordinatorRequest('cancel_turn', {
          targetAgentId: agent_id,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_spawn_teammate',
    {
      description: bridgeDescription('coord_spawn_teammate'),
      inputSchema: {
        provider: z.enum(PROVIDERS).optional().describe('Preferred provider for the new teammate; the run provider pool remains authoritative.'),
        request_id: requestIdField,
      },
    },
    async ({ provider, request_id }) =>
      textResult(
        await coordinatorRequest('spawn_teammate', {
          provider,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_complete_task',
    {
      description:
        "Complete your claimed task with an honest receipt. Verify first: the gate runs the task's verify_commands and compares the checkout with your granted paths. " +
        'A refusal comes back as accepted: false with a reason, not an error — fix what it names (an edit outside your paths, a failing check, an unapproved plan, an open decision at low/medium autonomy) and call again with the same request_id. ' +
        'An error naming unanswered reply-required messages means answer them first (coord_read_inbox unresolved=true). ' +
        'Omit actual_model and usage when you cannot observe them; never guess. needs_decision lists questions only the lead or human can settle; omit it when none remain.',
      inputSchema: {
        task_id: z.string().min(1),
        summary: z.string().min(1).max(2000).optional(),
        detail: z.string().max(8000).optional(),
        actual_model: z.string().min(1).max(200).optional(),
        files_changed: z.array(z.string()).max(200).optional(),
        commands_run: z.array(z.string()).max(100).optional(),
        usage: z
          .object({
            inputTokens: z.number().int().nonnegative().optional(),
            outputTokens: z.number().int().nonnegative().optional(),
            cacheReadTokens: z.number().int().nonnegative().optional(),
            cacheWriteTokens: z.number().int().nonnegative().optional(),
            totalTokens: z.number().int().nonnegative().optional(),
            costUsd: z.number().nonnegative().optional(),
            durationMs: z.number().int().nonnegative().optional(),
          })
          .optional(),
        needs_decision: z
          .array(
            z.object({
              id: z.string().optional(),
              question: z.string().min(1),
              options: z.array(z.string()).optional(),
              assumed: z.string().optional(),
              impactIfWrong: z.string().optional(),
              status: z.enum(['open', 'answered', 'deferred']).optional(),
              answer: z.string().optional(),
            }),
          )
          .max(20)
          .optional(),
        request_id: requestIdField,
      },
    },
    async ({ task_id, summary, detail, actual_model, files_changed, commands_run, usage, needs_decision, request_id }) =>
      textResult(
        await coordinatorRequest('complete_task', {
          taskId: task_id,
          summary,
          detail,
          actualModel: actual_model,
          filesChanged: files_changed,
          commandsRun: commands_run,
          usage,
          needsDecision: needs_decision,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_fail_task',
    {
      description: bridgeDescription('coord_fail_task'),
      inputSchema: {
        task_id: z.string().min(1),
        summary: z.string().min(1).max(2000),
        detail: z.string().max(8000).optional(),
        request_id: requestIdField,
      },
    },
    async ({ task_id, summary, detail, request_id }) =>
      textResult(
        await coordinatorRequest('fail_task', {
          taskId: task_id,
          summary,
          detail,
          requestId: request_id,
        }),
      ),
  )

  registerCoordinatorTool(
    'coord_finalize_run',
    {
      description: bridgeDescription('coord_finalize_run'),
      inputSchema: { summary: z.string().min(1).max(16000), request_id: requestIdField },
    },
    async ({ summary, request_id }) => textResult(await coordinatorRequest('finalize_run', { summary, requestId: request_id })),
  )

  syncPluginTools(server, coordinatorTools)

  return server
}

void serveStdio(createMcpServer, {
  legacy: 'serve',
  onerror: (error) => console.error(`[brumby-mcp] ${error.message}`),
})
