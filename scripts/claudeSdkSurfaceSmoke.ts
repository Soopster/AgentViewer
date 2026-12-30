// Pins the Claude Agent SDK signals brumby had been dropping on the floor.
//
// Three of the SDK's system messages had no handler at all — a refusal with no
// fallback model, the CLI announcing its own worker teardown, and a mid-session
// conversation reset. Each arrived as an untyped system row (or, for the reset,
// not at all), so the transcript went quiet with no explanation. A fourth gap
// was in retry policy: the SDK exports the exact prose its usage-limit
// generators emit, and without consulting it "out of usage" is indistinguishable
// from "API overloaded" to a substring matcher.
//
// These are pure mapping/classification checks — no network, no subprocess.
import { cancelClaudeQueuedMessage } from '../lib/claudePool'
import { summarizeClaudePlanLimits } from '../lib/claudePlanLimits'
import { limitPercent } from '../lib/sessionStripStats'
import assert from 'node:assert/strict'
import { extractClaudeStreamToolResults, normalizeClaudeHistoryMessages, normalizeClaudeStreamThreadedMessage } from '../lib/claudeMapper'
import { claudePermissionModeFromFrame } from '../lib/claudePermissionMode'
import { effortToSdk } from '../lib/claudePool'
import { formatClaudeRuntimeCounts, formatClaudeRuntimeDetailLines } from '../lib/claudeSdkFeatures'
import { classifyClaudeUsageMessage, isClaudeUsageLimitError } from '../lib/claudeUsageLimits'
import {
  defaultPermissionOptionIndex,
  extractClaudePermission,
  extractCopilotPermission,
  permissionMcpServerLabel,
  permissionOptionsFor,
} from '../lib/permissions'
import { isTransientSendError } from '../lib/transientError'
import { rewindSkippedText } from '../lib/claudeSystemNotices'
import { apiRetryStatus, liveTurnStatusText } from '../lib/liveTurnStatus'
import { fastModeShortfall, modelHasFastMode } from '../lib/fastMode'
import { claudeTurnSettings } from '../lib/claudeRuntimePolicy'
import { mapCodexModelsToSessionModels } from '../lib/codexMapper'
import { describeClaudeSystem } from '../components/message-item/claudeSystemModel'
import { effortPickerOptions } from '../tui/opentui/app/pickers'
import { buildThreadedMessages } from '../lib/threading'
import { formatMessageExpanded, formatTranscriptCards } from '../tui/format'
import type { SystemMessagePayload } from '../lib/types'

// --- usage-limit classification -------------------------------------------
// Buckets come from the SDK's own prefix constants, so a wording change
// upstream moves these with it rather than silently reclassifying.
assert.equal(classifyClaudeUsageMessage("You've hit your 5-hour limit · resets at 3pm"), 'limit-reached')
assert.equal(classifyClaudeUsageMessage('This service is disabled for your org'), 'org-policy')
assert.equal(classifyClaudeUsageMessage("You're now using usage credits"), 'transition')
assert.equal(classifyClaudeUsageMessage("You've used 90% of your weekly limit"), 'warning')
// Ordinary transient failures must stay unclassified, or every overload would
// render as a billing problem.
assert.equal(classifyClaudeUsageMessage('Claude API error (HTTP 429): overloaded_error'), null)
assert.equal(classifyClaudeUsageMessage('fetch failed'), null)
assert.equal(classifyClaudeUsageMessage(null), null)

// Org policy wins over the usage bucket: both arrive on the same error path,
// but the SDK is explicit that policy text must never render as a usage card.
assert.equal(isClaudeUsageLimitError('This service is disabled for your org'), true)
assert.equal(isClaudeUsageLimitError("You've used 90% of your weekly limit"), false)

// --- retry policy ----------------------------------------------------------
// The load-bearing case: a usage limit that arrives *as* an HTTP 429. The
// structural status says "transient", the classification says otherwise, and
// the classification has to win — retrying can only fail the same way.
const limitMessage = "Claude API error (HTTP 429): You've hit your 5-hour limit"
assert.equal(
  isTransientSendError(limitMessage, 429, classifyClaudeUsageMessage(limitMessage)),
  false,
  'a usage limit delivered as HTTP 429 must not be auto-retried',
)
assert.equal(isTransientSendError('Claude API error (HTTP 429): overloaded_error', 429, null), true, 'a genuine overload must still be auto-retried')

// --- message mapping -------------------------------------------------------
const RAW = [
  {
    type: 'system',
    subtype: 'model_refusal_no_fallback',
    original_model: 'claude-opus-5',
    api_refusal_category: 'policy',
    uuid: 'u1',
    session_id: 's',
  },
  { type: 'system', subtype: 'worker_shutting_down', reason: 'remote_control_disabled', uuid: 'u2', session_id: 's' },
  {
    type: 'conversation_reset',
    new_conversation_id: 'abcdef12-0000-0000-0000-000000000000',
    trigger: 'clear',
    user_message_uuid: 'clear-1',
    timestamp: '2026-09-25T00:00:00Z',
    uuid: 'u3',
    session_id: 's',
  },
] as ReadonlyArray<Record<string, unknown>>

const EXPECTED: Record<string, { needle: string; level: string }> = {
  model_refusal_no_fallback: { needle: 'no fallback', level: 'warning' },
  worker_shutting_down: { needle: 'worker shutting down', level: 'notice' },
  conversation_reset: { needle: 'conversation reset', level: 'notice' },
}

for (const raw of RAW) {
  const threaded = normalizeClaudeStreamThreadedMessage(raw)
  assert.ok(threaded, `live stream dropped ${String(raw.subtype ?? raw.type)}`)
  const block = threaded.blocks[0] as { subtype: string; payload: SystemMessagePayload }
  const expected = EXPECTED[block.subtype]
  assert.ok(expected, `unexpected mapped subtype ${block.subtype}`)
  assert.ok(typeof block.payload.content === 'string' && block.payload.content.length > 0, `${block.subtype} mapped without renderable content`)
  assert.equal(block.payload.level, expected.level, `${block.subtype} mapped at the wrong severity`)

  // Both TUI formatters must recognize the subtype rather than falling through
  // to the generic system row (shared by the OpenTUI and Ink renderers).
  const card = JSON.stringify(formatTranscriptCards([threaded])).toLowerCase()
  const expanded = JSON.stringify(formatMessageExpanded([threaded], threaded.uuid!)).toLowerCase()
  assert.ok(card.includes(expected.needle), `${block.subtype} missing from TUI card: ${card}`)
  assert.ok(expanded.includes(expected.needle), `${block.subtype} missing from TUI expanded view`)
  if (block.subtype === 'conversation_reset') {
    assert.ok(card.includes('(clear)') && expanded.includes('(clear)'), 'reset trigger missing from TUI')
    assert.match(String(block.payload.content), /after \/clear/, 'reset trigger missing from web content')
    assert.equal(threaded.timestamp, '2026-09-25T00:00:00Z', 'reset event time was lost')
  }
}

// History JSONL nests the system payload under `.message` while the live stream
// delivers it flat. Both shapes have to enrich, or a reload loses the row.
const history = normalizeClaudeHistoryMessages(RAW.map((raw) => ({ ...raw, message: raw })))
assert.equal(history.length, RAW.length, 'history mapping dropped a message')
for (const message of history) {
  const payload = message.message as SystemMessagePayload
  const expected = EXPECTED[payload.subtype]
  assert.ok(expected, `unexpected history subtype ${payload.subtype}`)
  assert.ok(typeof payload.content === 'string' && payload.content.length > 0, `${payload.subtype} lost its content on the history path`)
}

// SDK 0.3.247+ identifies housekeeping tasks that should stay out of the
// user-facing activity count while real background work remains visible.
const backgroundTasks = {
  subtype: 'background_tasks_changed',
  tasks: [
    { task_id: 'task-user', task_type: 'local_workflow', description: 'Index the repository' },
    { task_id: 'task-ambient', task_type: 'watcher', description: 'Watch for updates', ambient: true },
  ],
} as unknown as SystemMessagePayload
assert.deepEqual(formatClaudeRuntimeCounts(backgroundTasks), ['1 background task'])
assert.deepEqual(formatClaudeRuntimeDetailLines(backgroundTasks), ['Background tasks:', '- 1. local_workflow running: Index the repository'])
assert.deepEqual(
  formatClaudeRuntimeCounts({
    subtype: 'background_tasks_changed',
    tasks: [{ task_id: 'task-ambient', task_type: 'watcher', description: 'Watch for updates', ambient: true }],
  } as unknown as SystemMessagePayload),
  [],
)

// --- warm-pool effort changes ---------------------------------------------
// applyFlagSettings({effortLevel}) applies a named-level change in place, so
// the pool must NOT respawn for it. 'off' and 'minimal' instead map to a
// `thinking` config, which has no live control method — those must still
// respawn, or a warm entry would silently keep thinking enabled after the user
// turned it off. This mirrors the exact predicate ClaudePool.compatible() uses.
const liveApplicable = (from: string | undefined, to: string | undefined) => Boolean(effortToSdk(from as never).effort && effortToSdk(to as never).effort)

for (const [from, to] of [
  ['high', 'low'],
  ['low', 'max'],
  ['minimal', 'high'],
] as const) {
  const want = from !== 'minimal'
  assert.equal(liveApplicable(from, to), want, `effort ${from} -> ${to} live-applicability regressed`)
}
for (const [from, to] of [
  ['high', 'off'],
  ['off', 'high'],
  ['high', 'minimal'],
  ['high', undefined],
  [undefined, 'high'],
] as const) {
  assert.equal(liveApplicable(from, to), false, `effort ${from} -> ${to} must force a respawn`)
}

// --- permission presentation constraints ----------------------------------
// SDK 0.3.270 sends two constraints alongside an ask, and both are about what
// the surface may OFFER rather than what the answer is. Getting either wrong is
// invisible in a screenshot: the card looks exactly like a correct one, and the
// only symptom is that the user can approve something with one keystroke that
// the CLI said needed a deliberate choice.
const claudeAsk = (data: Record<string, unknown>) =>
  extractClaudePermission({
    type: 'claude_permission',
    event: { type: 'permission.requested', data: { requestId: 'req-1', sessionId: 's1', toolName: 'Bash', input: { command: 'rm -rf build' }, ...data } },
  })

// suppressAlwaysAllowRule outranks having suggestions to offer: the rule the
// affordance would write grants more than this ask's own action, so it must not
// be offered at all. Deriving canApproveAlways from the suggestions alone —
// which is what the code did before — shows the button anyway.
assert.equal(claudeAsk({ suggestions: [{ type: 'addRules' }] })?.canApproveAlways, true)
assert.equal(claudeAsk({ suggestions: [{ type: 'addRules' }], suppressAlwaysAllowRule: true })?.canApproveAlways, false)

// defaultToNo only changes where the cursor opens; every option stays reachable,
// because withholding the decision the user wants is worse than a confirm.
assert.equal(claudeAsk({})?.defaultToDeny, undefined)
assert.equal(claudeAsk({ defaultToNo: true })?.defaultToDeny, true)

const denyFirst = claudeAsk({ defaultToNo: true, suggestions: [{ type: 'addRules' }] })!
const denyFirstOptions = permissionOptionsFor(denyFirst)
assert.equal(
  defaultPermissionOptionIndex(denyFirst, denyFirstOptions),
  denyFirstOptions.findIndex((o) => o.response === 'reject'),
)
assert.ok(
  denyFirstOptions.some((o) => o.response === 'once'),
  'approve must still be offered on a defaultToNo ask',
)
// An ordinary ask is unchanged — this must not become "every card opens on Reject".
assert.equal(defaultPermissionOptionIndex(claudeAsk({})!, permissionOptionsFor(claudeAsk({})!)), 0)

// autoModeUnchecked (SDK 0.3.341): auto mode's safety check did not run, so an
// approval runs the call unchecked. The card says so, opens on Reject and offers
// no always-allow rule, whatever suggestions came with it.
const unchecked = claudeAsk({ autoModeUnchecked: true, description: 'Run rm', suggestions: [{ type: 'addRules' }] })!
assert.equal(unchecked.defaultToDeny, true)
assert.equal(unchecked.canApproveAlways, false)
assert.match(unchecked.reason ?? '', /Auto mode could not check this call.*Run rm/)
assert.equal(claudeAsk({})?.reason, undefined)

// A blocked window can read 99.6: the strip must not call that 100%. The one-decimal
// figure (SDK 0.3.341) is what gets read when the server sends it.
assert.equal(limitPercent(99.6), 99)
assert.equal(limitPercent(100), 100)
assert.equal(limitPercent(41.5), 42)
assert.equal(
  summarizeClaudePlanLimits({
    rate_limits_available: true,
    rate_limits: { five_hour: { utilization: 100, utilization_precise: 99.6, resets_at: null } },
  } as never)?.windows[0]?.utilization,
  99.6,
)

// Cancelling a queued message answers from the CLI, never assumes: false once it
// has started, and a runtime without the control says so.
assert.equal(await cancelClaudeQueuedMessage({ cancelAsyncMessage: async () => true } as never, 'u'), true)
assert.equal(await cancelClaudeQueuedMessage({ cancelAsyncMessage: async () => false } as never, 'u'), false)
await assert.rejects(() => cancelClaudeQueuedMessage({} as never, 'u'), /cannot cancel/)

// --- turn re-runs (resume_reason) ------------------------------------------
// A worker restart makes the CLI re-run the interrupted turn automatically, and
// SDK 0.3.270 stamps `resume_reason` on the re-run's first reply frame. Without
// it a re-run is indistinguishable from the attempt it replaces: the transcript
// shows what looks like one prompt answered twice, with nothing to say why.
//
// It is a WRAPPER-level sibling, never inside message.content — it describes the
// turn, not what the model said, so it must not be replayed to the model. Both
// mapping paths have to carry it: the live stream delivers the field flat, the
// history JSONL nests the payload under `.message`, and a reload that dropped it
// would lose the explanation while keeping the duplicate-looking turn.
const rerunFrame = (extra: Record<string, unknown> = {}) => ({
  type: 'assistant',
  uuid: 'rerun-1',
  session_id: 's',
  resume_reason: 'host_draining',
  message: { role: 'assistant', content: [{ type: 'text', text: 'picking that back up' }] },
  ...extra,
})

const rerunHistory = normalizeClaudeHistoryMessages([rerunFrame()])
assert.equal(rerunHistory.length, 1)
assert.equal(rerunHistory[0]!.resumeReason, 'host_draining', 'history path dropped resume_reason')
// An ordinary turn carries nothing, or every card would claim to be a re-run.
assert.equal(normalizeClaudeHistoryMessages([{ ...rerunFrame(), resume_reason: undefined }])[0]!.resumeReason, undefined)

// It has to survive threading to reach either renderer, and then the TUI card —
// the badge and the header meta are both derived from it, not re-read.
const rerunThreaded = buildThreadedMessages(rerunHistory)
const rerunAssistant = rerunThreaded.find((message) => message.role === 'assistant')
assert.ok(rerunAssistant, 'threading dropped the re-run assistant message')
assert.equal(rerunAssistant!.resumeReason, 'host_draining', 'threading dropped resume_reason')
assert.equal(formatTranscriptCards(rerunThreaded)[0]!.resumeReason, 'host_draining', 'card dropped resume_reason')

// And it must not leak into the content the model sees on replay.
assert.ok(
  !JSON.stringify(rerunHistory[0]!.message).includes('host_draining'),
  'resume_reason leaked into message content, where it would be replayed to the model',
)

// --- MCP server provenance on a permission ask (SDK 0.3.274) ---------------
// A tool-name prefix says which server NAME serves an `mcp__*` tool, not whether
// that server is one this host registered or a project config that chose the
// same name. The card must key its label on `source`, and a configured name is
// untrusted text: an invisible character must be shown, not rendered.
const mcpAsk = (mcpServer: unknown) =>
  extractClaudePermission({
    type: 'claude_permission',
    event: { type: 'permission.requested', data: { requestId: 'req-mcp', sessionId: 's1', toolName: 'mcp__coord__claim', input: {}, mcpServer } },
  })!
assert.equal(permissionMcpServerLabel(mcpAsk({ name: 'brumby', source: 'sdk' })), 'MCP · brumby · brumby (built-in)')
assert.equal(permissionMcpServerLabel(mcpAsk({ name: 'brumby', source: 'project' })), 'MCP · brumby · configured · project')
// An unrecognized source is configuration, never promoted to built-in.
assert.equal(permissionMcpServerLabel(mcpAsk({ name: 'x', source: 'something-new' })), 'MCP · x · configured · something-new')
assert.equal(mcpAsk({ name: 'brum​by', source: 'user' }).mcpServer?.name, 'brum\\u200bby')
// Non-MCP tools and older CLIs carry nothing, and must not grow an empty row.
assert.equal(mcpAsk(undefined).mcpServer, undefined)
assert.equal(permissionMcpServerLabel(mcpAsk({ name: 'x' })), null)

// --- startup failure reasons (SDK 0.3.274) ---------------------------------
// A CLI that refuses to start names the cause. Both mapping paths must carry the
// fix, and both renderers must show it — the result card reads `errors`, not
// `content`, so a mapper-only change would be invisible on screen.
const startupFailure = {
  type: 'result',
  subtype: 'error_during_execution',
  uuid: 'startup-1',
  session_id: 's',
  is_error: true,
  errors: ['Working directory no longer exists'],
  startup_failure_reason: 'cwd_unavailable',
}
const liveStartup = normalizeClaudeStreamThreadedMessage(startupFailure)
const historyStartup = normalizeClaudeHistoryMessages([startupFailure])
for (const [label, content] of [
  ['live', JSON.stringify(liveStartup)],
  ['history', JSON.stringify(historyStartup)],
] as const) {
  assert.ok(content.includes('working directory was deleted'), `${label} path dropped the startup failure hint`)
}
const startupCardText = JSON.stringify(
  formatTranscriptCards(buildThreadedMessages(historyStartup)).flatMap((card) => (card.expandedLines ?? card.lines).map((cardLine) => cardLine.text)),
)
assert.ok(startupCardText.includes('fix: '), 'TUI result card does not show the startup failure fix')
// SDK 0.3.314 adds a distinct failure when a required sandbox cannot run.
const sandboxFailure = { ...startupFailure, errors: ['Sandbox unavailable'], startup_failure_reason: 'sandbox_required_unavailable' }
const sandboxHistory = normalizeClaudeHistoryMessages([sandboxFailure])
assert.ok(JSON.stringify(normalizeClaudeStreamThreadedMessage(sandboxFailure)).includes('requires a working sandbox'))
assert.ok(JSON.stringify(sandboxHistory).includes('requires a working sandbox'))
assert.ok(JSON.stringify(formatTranscriptCards(buildThreadedMessages(sandboxHistory))).includes('requires a working sandbox'))
// An unknown reason gets no invented hint.
assert.equal(
  JSON.stringify(normalizeClaudeHistoryMessages([{ ...startupFailure, startup_failure_reason: 'not_a_reason' }])).includes('working directory was deleted'),
  false,
)

// --- task stopped by a worker restart (SDK 0.3.274) ------------------------
// Its status is a plain 'stopped', which reads as someone having stopped it —
// the one explanation it is not.
const orphanedTask = normalizeClaudeHistoryMessages([
  {
    type: 'system',
    uuid: 'task-orphan',
    session_id: 's',
    message: {
      subtype: 'task_notification',
      task_id: 'task-1',
      status: 'stopped',
      reason: 'worker_restart',
      output_file: '/tmp/out',
      summary: 'Index the repository',
    },
  },
])
const orphanedCards = JSON.stringify(formatTranscriptCards(buildThreadedMessages(orphanedTask)))
assert.ok(orphanedCards.includes('worker restart'), 'TUI task card does not say the worker restart stopped it')

const rewrittenResult = {
  type: 'user',
  uuid: 'rewrite-reply',
  session_id: 's',
  message: {
    role: 'user',
    content: [
      { type: 'tool_result', tool_use_id: 'rewritten', content: 'edited output' },
      { type: 'tool_result', tool_use_id: 'plain', content: 'ordinary output' },
    ],
  },
  tool_result_meta: [
    { id: 'plain', call_ended: true },
    { id: 'rewritten', rewritten_by_plugin: true },
  ],
}
const liveResults = extractClaudeStreamToolResults(rewrittenResult)
assert.equal(liveResults[0]?.tool_result_meta?.rewritten_by_plugin, true)
assert.equal(liveResults[1]?.tool_result_meta?.rewritten_by_plugin, undefined)
const [historyResult] = normalizeClaudeHistoryMessages([rewrittenResult])
assert.deepEqual(
  'content' in historyResult.message &&
    Array.isArray(historyResult.message.content) &&
    historyResult.message.content.map((block) => (block.type === 'tool_result' ? block.tool_result_meta : null)),
  liveResults.map((block) => block.tool_result_meta),
)
assert.equal(claudePermissionModeFromFrame({ type: 'system', subtype: 'init', permissionMode: 'dontAsk' }), 'dontAsk')
assert.equal(claudePermissionModeFromFrame({ type: 'system', subtype: 'status', permissionMode: 'auto' }), 'auto')
assert.equal(claudePermissionModeFromFrame({ type: 'assistant', subtype: 'status', permissionMode: 'auto' }), undefined)

// --- lost writes, compaction size, usage-limit waits, rewind gaps, fast mode ---
const systemRow = (payload: Record<string, unknown>) => ({ type: 'system', uuid: `row-${String(payload.subtype)}`, session_id: 's', ...payload })
const cardText = (payload: Record<string, unknown>) => {
  const threaded = buildThreadedMessages(normalizeClaudeHistoryMessages([{ type: 'system', uuid: 'row', session_id: 's', message: payload }]))
  assert.equal(threaded.length, 1, `${String(payload.subtype)} produced no row`)
  const live = normalizeClaudeStreamThreadedMessage(systemRow(payload))
  assert.ok(live, `${String(payload.subtype)} is dropped while streaming`)
  assert.deepEqual(
    formatTranscriptCards([live]).map((card) => card.lines),
    formatTranscriptCards(threaded).map((card) => card.lines),
    'live and reloaded cards differ',
  )
  const block = threaded[0]!.blocks[0] as { subtype: string; payload: SystemMessagePayload }
  const web = describeClaudeSystem(block.subtype, block.payload)
  return {
    tui: JSON.stringify(formatTranscriptCards(threaded)),
    expanded: JSON.stringify(formatMessageExpanded(threaded, threaded[0]!.uuid!)),
    web: `${web.detailPreview}\n${web.body}`,
    tone: web.tone,
  }
}
const lost = cardText({ subtype: 'session_writes_lost', error_code: 'ENOSPC', lost: ['transcript', 'global_config'], transcript_session_ids: ['s'] })
for (const text of [lost.tui, lost.expanded, lost.web]) {
  assert.match(text, /could not save part of this conversation/)
}
assert.match(lost.web, /disk was full/)
assert.equal(lost.tone, 'var(--red)')
const compacted = cardText({
  subtype: 'compact_boundary',
  compact_metadata: { trigger: 'auto', pre_tokens: 180_000, post_tokens: 24_300, duration_ms: 12_340 },
})
for (const text of [compacted.tui, compacted.expanded, compacted.web]) assert.match(text, /180k → 24\.3k tokens · 12\.3s · auto/)
// CLIs from before post_tokens still say what they know.
assert.match(cardText({ subtype: 'compact_boundary', compact_metadata: { trigger: 'manual', pre_tokens: 900 } }).web, /from 900 tokens · manual/)

const resetsAt = Math.floor(Date.now() / 1000) + 3600
const limitRetry = { subtype: 'api_retry', attempt: 1, max_retries: 10, retry_delay_ms: 1000, error_status: 429, usage_limit: { resets_at: resetsAt } }
const waiting = cardText(limitRetry)
for (const text of [waiting.tui, waiting.expanded, waiting.web]) assert.match(text, /Usage limit reached; Claude continues when it resets at/)
assert.equal(apiRetryStatus(limitRetry), `usage-limit:${resetsAt}`)
assert.equal(apiRetryStatus({ subtype: 'api_retry' }), 'retrying')
assert.match(liveTurnStatusText(`usage-limit:${resetsAt}`) ?? '', /Usage limit reached/)
assert.match(liveTurnStatusText('retrying') ?? '', /transient/)
assert.equal(liveTurnStatusText('requesting'), null)

assert.equal(rewindSkippedText({ canRewind: true, filesChanged: ['a'] }), null)
// A real rewind counts failed backups in both fields; each file is reported once.
const gaps = rewindSkippedText({ skippedLinks: 3, skippedForFailedBackup: 1 }) ?? ''
assert.match(gaps, /2 files could not be restored/)
assert.match(gaps, /1 file had no usable backup/)

assert.equal(fastModeShortfall({ type: 'result', fast_mode_state: 'on' }), null)
assert.equal(fastModeShortfall({ type: 'result' }), null, 'an older CLI that says nothing is not a shortfall')
assert.match(
  fastModeShortfall({ type: 'result', fast_mode_state: 'off', fast_mode_disabled_reason: 'extra_usage_disabled' }) ?? '',
  /extra usage is not enabled/,
)
assert.match(fastModeShortfall({ type: 'result', fast_mode_state: 'cooldown' }) ?? '', /rate limit/)
const fastModels = [
  { value: 'default', displayName: 'Default', description: '', resolvedModel: 'claude-a' },
  { value: 'quick', displayName: 'Quick', description: '', resolvedModel: 'claude-b', supportsFastMode: true },
]
assert.equal(modelHasFastMode(fastModels, null), false)
assert.equal(modelHasFastMode(fastModels, 'claude-b'), true)
assert.equal(modelHasFastMode(fastModels, 'something-else'), null)
assert.equal(modelHasFastMode([], 'quick'), null)
assert.deepEqual(claudeTurnSettings({ enableWorkflow: true, fastMode: true }), { settings: { enableWorkflows: true, fastMode: true } })
assert.deepEqual(claudeTurnSettings({ fastMode: false }), {})

const codexModels = mapCodexModelsToSessionModels([
  { model: 'a', displayName: 'A', description: '', supportedReasoningEfforts: ['low', 'max', 'ultra'], serviceTiers: [{ id: 'priority' }] },
  { model: 'b', displayName: 'B', description: '', serviceTiers: [] },
])
assert.deepEqual(
  codexModels.map((model) => model.supportsFastMode),
  [true, false],
)
assert.deepEqual(
  effortPickerOptions('codex', codexModels[0] as never).map((option) => option.value),
  ['auto', 'low', 'max'],
)

const copilotAsk = (commandSummary?: string) =>
  extractCopilotPermission({
    type: 'copilot_event',
    event: {
      type: 'permission.requested',
      data: {
        requestId: 'r',
        permissionRequest: { kind: 'shell', fullCommandText: 'rm -rf build', intention: 'Clean up' },
        ...(commandSummary ? { commandSummary } : {}),
      },
    },
  })
assert.equal(copilotAsk()?.reason, 'Clean up')
assert.equal(copilotAsk('Deletes the\nbuild folder')?.reason, 'Clean up · Copilot says this command: Deletes the build folder')
assert.equal(copilotAsk('Deletes nothing')?.command, 'rm -rf build', 'the summary never replaces the command')

console.log('Claude SDK surface smoke passed')
