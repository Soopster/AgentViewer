import { createSdkMcpServer, tool, type HookCallback, type HookEvent, type StopHookInput } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import {
  reviewReadShape,
  reviewApplyShape,
  reviewReloadShape,
  reviewReadDescription,
  reviewApplyDescription,
  reviewReloadDescription,
  reviewReadProjection,
} from '../bin/brumby-review-tools.mjs'
import type { ReviewOperation } from './review/types'
import { setMessageBookmark } from './messageBookmarks'
import { searchPersistedSessions } from './sessionPersistence'
import { clearWaitingSession, setWaitingSession, readWaitingSessionObservation } from './sessionRuntime'
import type { AgentProvider } from './types'
import { postBrumbyAttention } from './brumbyAttention'
import { currentProviderInstance } from './providerInstances'
import { appendClaudeHookEvent } from './claudeHookEvents'
import { drainCooperativeInbox, recordCoordinatorBackgroundObservation } from './agentCoordination'
import { claudePluginLoadFailures } from './claudeSdkFeatures'
import { loginEndingText, lostWritesText } from './claudeSystemNotices'

export type ClaudeBrumbyContext = {
  getSessionId(): string
  getCwd(): string | undefined
}

/** Report each distinct init-time plugin failure once per Claude process. */
export function reportClaudePluginLoadFailures(sessionId: string, message: unknown, reported: Set<string>): number {
  let count = 0
  for (const failure of claudePluginLoadFailures(message)) {
    const key = JSON.stringify(failure)
    if (reported.has(key)) continue
    postBrumbyAttention({
      sessionId,
      provider: 'claude',
      title: `Claude plugin failed to load: ${failure.plugin}`,
      detail: `${failure.message}${failure.path ? `\nPath: ${failure.path}` : ''}`,
    })
    reported.add(key)
    count++
  }
  return count
}

/** Sent once, as the CLI exits, when no turn may be listening. So it is a note, not only a transcript row. */
export function reportClaudeLostWrites(sessionId: string, message: unknown): boolean {
  const record = message as Record<string, unknown> | null
  if (record?.type !== 'system' || record.subtype !== 'session_writes_lost') return false
  const affected =
    Array.isArray(record.transcript_session_ids) && typeof record.transcript_session_ids[0] === 'string' ? record.transcript_session_ids[0] : sessionId
  postBrumbyAttention({ sessionId: affected, provider: 'claude', title: 'Claude could not save this session', detail: lostWritesText(record) })
  return true
}

declare global {
  // eslint-disable-next-line no-var
  var __brumbyReportedLoginEnds: Set<string> | undefined
}

/** Every result repeats the date, so each login is mentioned once per process. */
export function reportClaudeLoginEnding(sessionId: string, message: unknown): boolean {
  const record = message as Record<string, unknown> | null
  if (record?.type !== 'result') return false
  const detail = loginEndingText(record)
  if (!detail) return false
  const reported = (globalThis.__brumbyReportedLoginEnds ??= new Set())
  const login = `${currentProviderInstance()?.id ?? 'claude'}:${record.credential_expires_at}`
  if (reported.has(login)) return false
  reported.add(login)
  postBrumbyAttention({ sessionId, provider: 'claude', title: 'Your Claude login is about to end', detail })
  return true
}

function textResult(value: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  }
}

function providerValue(value: string | undefined): AgentProvider | 'all' | undefined {
  return value === 'claude' || value === 'codex' || value === 'opencode' || value === 'copilot' || value === 'pi' || value === 'all' ? value : undefined
}

// The review store parses patches with @pierre/diffs, which no turn needs until a review tool runs.
const reviewStore = () => import('./review/store')

function createBrumbyMcpServer(context: ClaudeBrumbyContext) {
  return createSdkMcpServer({
    name: 'brumby',
    version: '1.0.0',
    instructions: 'Tools for searching Brumby session history, bookmarking important transcript messages, and explicitly requesting human attention.',
    tools: [
      tool(
        'review_read',
        reviewReadDescription,
        reviewReadShape,
        async (input) => {
          const cwd = input.cwd ?? context.getCwd() ?? process.cwd()
          const { listReviews, readReview } = await reviewStore()
          return textResult(
            input.source ? reviewReadProjection(await readReview(cwd, input.source), input.include_content) : { reviews: await listReviews(cwd) },
          )
        },
        { annotations: { readOnlyHint: true } },
      ),
      tool('review_apply', reviewApplyDescription, reviewApplyShape, async (input) =>
        textResult(
          reviewReadProjection(
            await (
              await reviewStore()
            ).mutateReview({
              cwd: input.cwd ?? context.getCwd() ?? process.cwd(),
              source: input.source,
              requestId: input.request_id,
              operation: { ...input.operation, ...(['note', 'reply'].includes(input.operation.type) ? { author: 'agent' } : {}) } as ReviewOperation,
            }),
          ),
        ),
      ),
      tool('review_reload', reviewReloadDescription, reviewReloadShape, async (input) =>
        textResult(
          reviewReadProjection(
            await (
              await import('./review/refresh')
            ).refreshReview({
              cwd: input.cwd ?? context.getCwd() ?? process.cwd(),
              source: input.source,
              viewId: input.view_id,
              requestId: input.request_id,
            }),
          ),
        ),
      ),
      tool(
        'search_sessions',
        "Search Brumby's persistent cross-provider session index. Returns session IDs and the best matching transcript snippets.",
        {
          query: z.string().min(1).describe('Text to search for'),
          limit: z.number().int().min(1).max(20).optional(),
          provider: z.enum(['all', 'claude', 'codex', 'opencode', 'copilot', 'pi']).optional(),
          current_project_only: z.boolean().optional().describe('Restrict results to the current working directory'),
        },
        async ({ query, limit, provider, current_project_only }) => {
          const result = await searchPersistedSessions({
            query,
            limit: limit ?? 10,
            provider: providerValue(provider),
            dir: current_project_only ? context.getCwd() : undefined,
            includeWorktrees: true,
          })
          return textResult({
            total: result.total,
            results: result.results.map(({ session, matches }) => ({
              provider: session.provider,
              session_id: session.sessionId,
              title: session.customTitle ?? session.title,
              cwd: session.cwd,
              matches: matches.map((match) => ({
                message_uuid: match.uuid,
                role: match.type,
                snippet: match.snippet,
                timestamp: match.timestamp,
              })),
            })),
          })
        },
        { annotations: { readOnlyHint: true }, searchHint: 'search prior agent sessions and transcript history' },
      ),
      tool(
        'set_bookmark',
        'Add or remove a local Brumby bookmark for a transcript message.',
        {
          message_uuid: z.string().min(1),
          session_id: z.string().optional().describe('Defaults to the current session'),
          provider: z.enum(['claude', 'codex', 'opencode', 'copilot', 'pi']).optional(),
          bookmarked: z.boolean().optional().describe('False removes the bookmark; defaults to true'),
          label: z.string().max(120).optional(),
          preview: z.string().max(500).optional(),
        },
        async ({ message_uuid, session_id, provider, bookmarked, label, preview }) => {
          const targetSessionId = session_id ?? context.getSessionId()
          if (!targetSessionId) throw new Error('session_id is required before the current session has been initialized')
          const bookmarks = await setMessageBookmark({
            provider: providerValue(provider) as AgentProvider | undefined,
            sessionId: targetSessionId,
            uuid: message_uuid,
            bookmarked: bookmarked !== false,
            meta: { label, preview },
          })
          return textResult({
            session_id: targetSessionId,
            message_uuid,
            bookmarked: bookmarks.some((entry) => entry.uuid === message_uuid),
          })
        },
        { searchHint: 'bookmark an important transcript message in Brumby' },
      ),
      tool(
        'post_attention',
        "Post an item to Brumby's human attention inbox for this or another session.",
        {
          title: z.string().min(1).max(160),
          detail: z.string().max(1000).optional(),
          session_id: z.string().optional().describe('Defaults to the current session'),
        },
        async ({ title, detail, session_id }) => {
          const targetSessionId = session_id ?? context.getSessionId()
          if (!targetSessionId) throw new Error('session_id is required before the current session has been initialized')
          return textResult(
            postBrumbyAttention({
              sessionId: targetSessionId,
              provider: 'claude',
              title,
              detail,
            }),
          )
        },
        { searchHint: 'notify the human through the Brumby attention inbox' },
      ),
    ],
  })
}

function normalizeStopTasks(input: StopHookInput) {
  return (input.background_tasks ?? []).map((task) => ({
    id: task.id,
    type: task.type,
    status: task.status,
    description: task.description,
  }))
}

function normalizeSessionCrons(input: Pick<StopHookInput, 'session_crons'>) {
  return (input.session_crons ?? []).map((cron) => ({
    id: cron.id,
    schedule: cron.schedule,
    recurring: cron.recurring,
    prompt: cron.prompt,
  }))
}

function createStopHook(context: ClaudeBrumbyContext): HookCallback {
  return async (input) => {
    if (input.hook_event_name === 'Stop') {
      const stopInput = input as StopHookInput
      const sessionId = stopInput.session_id || context.getSessionId()
      if (sessionId) {
        // Only drain (and thus acknowledge) mail when this is the first Stop
        // for the turn. stop_hook_active means we already blocked once this
        // turn — draining again risks an infinite block loop, so let it stop
        // and leave any newly-arrived mail queued for the next natural drain
        // (drainCooperativeInbox is also called per-composer-send).
        if (!stopInput.stop_hook_active) {
          const mail = await drainCooperativeInbox(sessionId).catch(() => '')
          if (mail) {
            return { decision: 'block', reason: mail }
          }
        }
        setWaitingSession({
          sessionId,
          provider: 'claude',
          backgroundTasks: normalizeStopTasks(stopInput),
          sessionCrons: normalizeSessionCrons(stopInput),
        })
        await recordCoordinatorBackgroundObservation(sessionId)
      }
    }
    return { continue: true }
  }
}

function createLifecycleHook(context: ClaudeBrumbyContext): HookCallback {
  return async (input) => {
    const record = input as unknown as Record<string, unknown>
    const sessionId = typeof record.session_id === 'string' && record.session_id ? record.session_id : context.getSessionId()
    if (!sessionId) return { continue: true }
    if (input.hook_event_name === 'SubagentStart' || input.hook_event_name === 'SubagentStop') {
      const previous = readWaitingSessionObservation(sessionId)
      const id = input.agent_id
      const siblings = (previous?.backgroundTasks ?? []).filter((task) => task.id !== id)
      const child =
        input.hook_event_name === 'SubagentStart'
          ? [{ id, type: 'agent', status: 'running', description: input.agent_type }]
          : (input.background_tasks ?? []).map((task) => ({ id: task.id, type: task.type, status: task.status, description: task.description }))
      const tasks = [...new Map([...siblings, ...child].map((task) => [task.id, task])).values()]
      const wakeups = input.hook_event_name === 'SubagentStop' ? normalizeSessionCrons(input) : []
      const crons = [...new Map([...(previous?.sessionCrons ?? []), ...wakeups].map((cron) => [cron.id, cron])).values()]
      setWaitingSession({ sessionId, provider: 'claude', backgroundTasks: tasks, sessionCrons: crons })
      await recordCoordinatorBackgroundObservation(sessionId)
      return { continue: true }
    }

    // Foreground/lifecycle activity clears the UI waiting marker. It does not
    // clear the authoritative child-work observation or its durable gate.
    if (
      input.hook_event_name === 'SessionStart' ||
      input.hook_event_name === 'SessionEnd' ||
      input.hook_event_name === 'TaskCreated' ||
      input.hook_event_name === 'TaskCompleted'
    ) {
      clearWaitingSession(sessionId)
    }
    if (input.hook_event_name === 'StopFailure') {
      postBrumbyAttention({
        sessionId,
        provider: 'claude',
        title: 'Claude could not finish cleanly',
        detail: typeof record.error === 'string' ? record.error : 'The Claude runtime emitted a StopFailure lifecycle event.',
      })
    }
    return { continue: true }
  }
}

function createObservabilityHook(context: ClaudeBrumbyContext): HookCallback {
  return async (input, toolUseId) => {
    const record = input as unknown as Record<string, unknown>
    const sessionId = typeof record.session_id === 'string' && record.session_id ? record.session_id : context.getSessionId()
    if (sessionId) {
      // Persistence is serialized per session by appendClaudeHookEvent, but it
      // must not hold up Claude's hook lifecycle. Readers still await the
      // per-session write tail before listing events, so durability/readback
      // semantics are preserved while prompt/tool progression stays hot.
      void appendClaudeHookEvent(sessionId, input, toolUseId).catch(() => {})
    }
    return { continue: true }
  }
}

const OBSERVED_HOOK_EVENTS: HookEvent[] = [
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PostToolBatch',
  'Notification',
  'UserPromptSubmit',
  'UserPromptExpansion',
  'SessionStart',
  'SessionEnd',
  'Stop',
  'StopFailure',
  'SubagentStart',
  'SubagentStop',
  'PreCompact',
  'PostCompact',
  'PreModelSwitch',
  'PostModelSwitch',
  'PermissionRequest',
  'PermissionDenied',
  'Setup',
  'TeammateIdle',
  'TaskCreated',
  'TaskCompleted',
  'Elicitation',
  'ElicitationResult',
  'ConfigChange',
  'WorktreeCreate',
  'WorktreeRemove',
  'InstructionsLoaded',
  'CwdChanged',
  'FileChanged',
  'DirectoryAdded',
]

export function createClaudeBrumbyQueryExtensions(context: ClaudeBrumbyContext) {
  const lifecycle = createLifecycleHook(context)
  const observability = createObservabilityHook(context)
  const hooks = Object.fromEntries(OBSERVED_HOOK_EVENTS.map((event) => [event, [{ hooks: [observability] }]]))
  return {
    mcpServers: {
      brumby: createBrumbyMcpServer(context),
    },
    hooks: {
      ...hooks,
      Stop: [{ hooks: [observability, createStopHook(context)] }],
      SessionStart: [{ hooks: [observability, lifecycle] }],
      SessionEnd: [{ hooks: [observability, lifecycle] }],
      StopFailure: [{ hooks: [observability, lifecycle] }],
      TaskCreated: [{ hooks: [observability, lifecycle] }],
      TaskCompleted: [{ hooks: [observability, lifecycle] }],
      SubagentStart: [{ hooks: [observability, lifecycle] }],
      SubagentStop: [{ hooks: [observability, lifecycle] }],
    },
  }
}
