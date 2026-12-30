import type {
  ApiMessage,
  ContextUsage,
  Session,
  SessionDiagnosticSection,
  SessionInfo,
  SessionMessage,
  SessionModelInfo,
  SubagentActivity,
  TextBlock,
} from './types'
import type { CodexTurnUsageMap } from './codexTurnUsageStore'
import { subagentName } from './subagentActivity'
import type {
  CodexExperimentalFeature,
  CodexFileUpdateChange,
  CodexMcpServerStatus,
  CodexSkillsListResponse,
  CodexThread,
  CodexThreadItem,
  CodexThreadTokenUsage,
  CodexUserInput,
} from './codexProtocol'
import { CODEX_CAPABILITIES } from './provider'
import { buildThreadedMessages, type ThreadedMessage } from './threading'
import { mcpResourceLinks } from './mcpArtifacts'
import { recordRawFrames } from './rawFrames'
import type { CodexReasoningMetadata } from './codexReasoning'
import { CODEX_FAST_TIER } from './fastMode'

function isPendingCodexThread(thread: CodexThread): boolean {
  return !thread.path && !thread.preview && (thread.turns?.length ?? 0) === 0
}

function getCodexSpawnParentThreadId(thread: CodexThread): string | undefined {
  if (typeof thread.source !== 'object' || !('subAgent' in thread.source)) return undefined
  const source = thread.source.subAgent
  if (typeof source !== 'object' || !('thread_spawn' in source)) return undefined
  return source.thread_spawn.parent_thread_id
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function escapeBashTag(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Codex runs every command as `<shell> -lc <word>`; show what was asked for.
 * Unwrapped here, on the whole command, because a renderer only ever sees a
 * truncated one with no closing quote to match. Anything that is not exactly one
 * shell word after the flag is left as it is.
 */
export function unwrapCodexShellCommand(command: string): string {
  const match = /^(?:\S*\/)?(?:zsh|bash|sh) -l?c ([\s\S]+)$/.exec(command)
  return match ? (unquoteShellWord(match[1]!) ?? command) : command
}

/** The value of one POSIX shell word, however its quoted pieces are joined; null if it is not one word. */
function unquoteShellWord(word: string): string | null {
  // A bare operator, expansion or space means the shell saw more than one literal word.
  const piece = /'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"|\\([\s\S])|([^\s'"\;&|<>()$`]+)/y
  let value = ''
  while (piece.lastIndex < word.length) {
    const match = piece.exec(word)
    if (!match) return null
    value += match[1] ?? match[2]?.replace(/\\(["\\$`])|\\\n/g, '$1') ?? match[3] ?? match[4]!
  }
  return value
}

/** One sub-agent record as a transcript row: its name and what happened, with the ids kept beside the text. */
function subagentActivityBlock(activity: SubagentActivity): TextBlock {
  return { type: 'text', text: `⤷ ${subagentName(activity.path)} ${activity.kind}`, subagentActivity: activity }
}

function msToIsoTimestamp(ms: number | null | undefined): string | undefined {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0 || ms > 8.64e15) return undefined
  return new Date(ms).toISOString()
}

function uuidV7ToIsoTimestamp(value: string): string | undefined {
  // Last-resort fallback for records predating Turn.startedAt /
  // {Item,Turn}{Started,Completed}AtMs notification fields. UUID v7
  // encodes a unix-ms timestamp in the first 48 bits.
  const compact = value.replace(/-/g, '')
  // Only a v7 UUID carries a timestamp. A user `!command` item has a v4 id,
  // whose first 48 bits are random: read as milliseconds they dated the card
  // thousands of years out and sorted it after every later message.
  if (!/^[0-9a-fA-F]{32}$/.test(compact) || compact[12] !== '7') return undefined
  const milliseconds = Number.parseInt(compact.slice(0, 12), 16)
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return undefined
  return new Date(milliseconds).toISOString()
}

function codexUserInputToText(input: CodexUserInput[]): string {
  return input
    .map((entry) => {
      switch (entry.type) {
        case 'text':
          return entry.text
        case 'image':
          return `[image] ${'url' in entry ? entry.url : `file:${entry.fileId}`}`
        case 'localImage':
          return `[local image] ${entry.path}`
        case 'audio':
          return `[audio] ${'url' in entry ? entry.url : `file:${entry.fileId}`}`
        case 'localAudio':
          return `[local audio] ${entry.path}`
        case 'skill':
          return `[skill] ${entry.name}`
        case 'mention':
          return `[@${entry.name}] ${entry.path}`
        default:
          return entry satisfies never
      }
    })
    .filter(Boolean)
    .join('\n')
}

function makeMessage(
  threadId: string,
  uuid: string,
  type: 'user' | 'assistant',
  content: ApiMessage['content'],
  turnId: string,
  timestamp?: string,
): SessionMessage {
  return {
    type,
    uuid,
    session_id: threadId,
    parent_tool_use_id: null,
    provider: 'codex',
    turnId,
    timestamp,
    message: {
      role: type,
      content,
    },
  }
}

function makeToolResult(toolUseId: string, content: string, isError = false) {
  return {
    type: 'tool_result' as const,
    tool_use_id: toolUseId,
    content,
    is_error: isError || undefined,
  }
}

function summarizeFileChanges(status: string, changes: CodexFileUpdateChange[]): string {
  if (changes.length === 0) return 'No file changes recorded.'

  const noun = `${changes.length} file change${changes.length === 1 ? '' : 's'}`
  if (status === 'failed' || status === 'declined') return `${status} ${noun}`
  if (status === 'inProgress') return `Applying ${noun}`
  return `Applied ${noun}`
}

function toolInput(value: unknown): Record<string, unknown> {
  const objectValue = asObject(value)
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? objectValue : { value }
}

function mapItemToMessages(
  threadId: string,
  turnId: string,
  item: CodexThreadItem,
  timestamp?: string,
  options: { includeToolResults?: boolean; reasoning?: import('./types').ThinkingBlock['reasoning'] } = {},
): SessionMessage[] {
  const baseId = `${turnId}:${item.id}`
  const includeToolResults = options.includeToolResults ?? true

  switch (item.type) {
    case 'userMessage': {
      const content: import('./types').ContentBlock[] = item.content.flatMap((entry): import('./types').ContentBlock[] => {
        if (entry.type === 'image' && 'url' in entry) {
          const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(entry.url)
          if (match) return [{ type: 'image', source: { type: 'base64', media_type: match[1]!, data: match[2]! } }]
        }
        const text = codexUserInputToText([entry])
        return text ? [{ type: 'text', text }] : []
      })
      return content.length ? [{ ...makeMessage(threadId, baseId, 'user', content, turnId, timestamp), requestId: item.clientId ?? undefined }] : []
    }
    case 'agentMessage': {
      const content: import('./types').ContentBlock[] = []
      if (item.text) content.push({ type: 'text', text: item.text })
      if (item.questions?.length)
        content.push({
          type: 'tool_use',
          id: `${baseId}:questions`,
          name: 'AskUserQuestion',
          input: {
            asyncUserInput: true,
            sourceItemId: item.id,
            questions: item.questions.map((question, index) => ({
              id: `${item.id}:${index}`,
              question: question.title,
              allowFreeform: true,
              options: (question.options ?? []).map((label) => ({ label })),
            })),
          },
        })
      return content.length ? [makeMessage(threadId, baseId, 'assistant', content, turnId, timestamp)] : []
    }
    case 'functionCallOutput': {
      const toolUseId = `${baseId}:tool`
      const output =
        typeof item.output === 'string'
          ? item.output
          : item.output
              .map((part) => {
                switch (part.type) {
                  case 'input_text':
                    return part.text
                  case 'input_image':
                    return `[image] ${'image_url' in part ? part.image_url : `file:${part.file_id}`}`
                  case 'input_audio':
                    return `[audio] ${'audio_url' in part ? part.audio_url : `file:${part.file_id}`}`
                  case 'encrypted_content':
                    return '[encrypted tool output]'
                }
              })
              .join('\n')
      const assistant = makeMessage(
        threadId,
        baseId,
        'assistant',
        [
          {
            type: 'tool_use',
            id: toolUseId,
            name: item.name,
            input: { namespace: item.namespace },
          },
        ],
        turnId,
        timestamp,
      )
      const result = makeMessage(threadId, `${baseId}:result`, 'user', [makeToolResult(toolUseId, output || 'No output recorded.')], turnId, timestamp)
      return includeToolResults ? [assistant, result] : [assistant]
    }
    case 'plan':
      return item.text ? [{ ...makeMessage(threadId, baseId, 'assistant', `## Plan\n\n${item.text}`, turnId, timestamp), planArtifact: true }] : []
    case 'reasoning': {
      const thinking = (item.summary.some(Boolean) ? item.summary : item.content).filter(Boolean).join('\n\n').trim()
      const reasoningText = item.summary.some(Boolean) ? item.content.filter(Boolean).join('\n\n').trim() || undefined : undefined
      return thinking || (options.reasoning?.tokens ?? 0) > 0
        ? [
            makeMessage(
              threadId,
              baseId,
              'assistant',
              [{ type: 'thinking', thinking, reasoningText, reasoning: options.reasoning ?? { completed: true } }],
              turnId,
              timestamp,
            ),
          ]
        : []
    }
    case 'commandExecution': {
      // A user `!command` is the user's own shell, not an agent tool call:
      // render it as Claude Code's bash mode does (the command, then its
      // output, both visible) rather than as a folded tool card.
      if (item.source === 'userShell') {
        const input = makeMessage(
          threadId,
          baseId,
          'user',
          `<bash-input>${escapeBashTag(unwrapCodexShellCommand(item.command))}</bash-input>`,
          turnId,
          timestamp,
        )
        if (!includeToolResults) return [input]
        const failed = item.status === 'failed' || (item.exitCode != null && item.exitCode !== 0)
        const stderr = failed && item.exitCode != null ? `Exit code ${item.exitCode}` : ''
        const output = makeMessage(
          threadId,
          `${baseId}:result`,
          'user',
          `<bash-stdout>${escapeBashTag((item.aggregatedOutput ?? '').trimEnd())}</bash-stdout><bash-stderr>${escapeBashTag(stderr)}</bash-stderr>`,
          turnId,
          timestamp,
        )
        return [input, output]
      }
      const toolUseId = `${baseId}:tool`
      const assistant = makeMessage(
        threadId,
        baseId,
        'assistant',
        [
          {
            type: 'tool_use',
            id: toolUseId,
            name: 'Bash',
            input: {
              command: unwrapCodexShellCommand(item.command),
              commandActions: item.commandActions,
              cwd: item.cwd,
              status: item.status,
              source: item.source,
              processId: item.processId,
              pluginId: item.pluginId,
              scriptPath: item.scriptPath,
            },
          },
        ],
        turnId,
        timestamp,
      )
      const resultText = [
        item.aggregatedOutput ?? '',
        item.exitCode != null ? `exit_code: ${item.exitCode}` : '',
        item.durationMs != null ? `duration_ms: ${item.durationMs}` : '',
      ]
        .filter(Boolean)
        .join('\n')
      const result = makeMessage(
        threadId,
        `${baseId}:result`,
        'user',
        [
          {
            ...makeToolResult(toolUseId, resultText || 'No output recorded.', item.status === 'failed'),
            ...(item.exitCode != null && (item.status === 'completed' || (item.status === 'failed' && item.exitCode !== 0))
              ? { shellExitCode: item.exitCode }
              : {}),
          },
        ],
        turnId,
        timestamp,
      )
      return includeToolResults ? [assistant, result] : [assistant]
    }
    case 'fileChange': {
      const toolUseId = `${baseId}:tool`
      const assistant = makeMessage(
        threadId,
        baseId,
        'assistant',
        [
          {
            type: 'tool_use',
            id: toolUseId,
            name: 'FileChange',
            input: {
              status: item.status,
              changes: item.changes.map((change) => ({ path: change.path, kind: change.kind, diff: change.diff })),
            },
          },
        ],
        turnId,
        timestamp,
      )
      const result = makeMessage(
        threadId,
        `${baseId}:result`,
        'user',
        [makeToolResult(toolUseId, summarizeFileChanges(item.status, item.changes), item.status === 'failed')],
        turnId,
        timestamp,
      )
      return includeToolResults ? [assistant, result] : [assistant]
    }
    case 'mcpToolCall': {
      const toolUseId = `${baseId}:tool`
      const assistant = makeMessage(
        threadId,
        baseId,
        'assistant',
        [
          {
            type: 'tool_use',
            id: toolUseId,
            name: `mcp__${item.server}__${item.tool || 'MCP'}`,
            input: toolInput(item.arguments),
            mcp: {
              server: item.server,
              tool: item.tool,
              originCallId: item.id,
              status: item.status,
              pluginId: item.pluginId,
              readOnlyHint: item.readOnlyHint,
              appContext: item.appContext,
              ...(item.mcpAppUi
                ? { app: item.mcpAppUi }
                : item.mcpAppResourceUri
                  ? {
                      app: {
                        resourceUri: item.mcpAppResourceUri,
                        preferredModelDisplayMode: 'inline',
                      },
                    }
                  : {}),
            },
          },
        ],
        turnId,
        timestamp,
      )
      const resultText = item.error
        ? stringify(item.error)
        : item.result
          ? stringify(item.result)
          : `${item.server}/${item.tool} completed with no structured result`
      const result = makeMessage(
        threadId,
        `${baseId}:result`,
        'user',
        [
          {
            ...makeToolResult(toolUseId, resultText, item.status === 'failed' || Boolean(item.error)),
            ...(item.result
              ? {
                  content: item.result.content as import('./types').ContentBlock[],
                  structuredContent: item.result.structuredContent,
                  mcpMeta: asObject(item.result._meta),
                  resourceLinks: mcpResourceLinks(item.result.content),
                }
              : {}),
          },
        ],
        turnId,
        timestamp,
      )
      return includeToolResults ? [assistant, result] : [assistant]
    }
    case 'dynamicToolCall': {
      const toolUseId = `${baseId}:tool`
      const assistant = makeMessage(
        threadId,
        baseId,
        'assistant',
        [
          {
            type: 'tool_use',
            id: toolUseId,
            name: item.tool || 'DynamicTool',
            input: toolInput(item.arguments),
          },
        ],
        turnId,
        timestamp,
      )
      const result = makeMessage(
        threadId,
        `${baseId}:result`,
        'user',
        [makeToolResult(toolUseId, stringify(item.contentItems ?? { success: item.success, status: item.status }), item.success === false)],
        turnId,
        timestamp,
      )
      return includeToolResults ? [assistant, result] : [assistant]
    }
    case 'collabAgentToolCall': {
      const toolUseId = `${baseId}:tool`
      const assistant = makeMessage(
        threadId,
        baseId,
        'assistant',
        [
          {
            type: 'tool_use',
            id: toolUseId,
            name: 'Agent',
            input: {
              tool: item.tool,
              status: item.status,
              senderThreadId: item.senderThreadId,
              receiverThreadIds: item.receiverThreadIds,
              prompt: item.prompt,
              model: item.model,
              reasoningEffort: item.reasoningEffort,
            },
          },
        ],
        turnId,
        timestamp,
      )
      const result = makeMessage(threadId, `${baseId}:result`, 'user', [makeToolResult(toolUseId, stringify(item.agentsStates))], turnId, timestamp)
      return includeToolResults ? [assistant, result] : [assistant]
    }
    case 'subAgentActivity':
      return [
        makeMessage(
          threadId,
          baseId,
          'assistant',
          [subagentActivityBlock({ path: item.agentPath, threadId: item.agentThreadId, kind: item.kind })],
          turnId,
          timestamp,
        ),
      ]
    case 'webSearch': {
      const toolUseId = `${baseId}:tool`
      const assistant = makeMessage(
        threadId,
        baseId,
        'assistant',
        [
          {
            type: 'tool_use',
            id: toolUseId,
            name: 'WebSearch',
            input: {
              query: item.query,
              action: item.action,
            },
          },
        ],
        turnId,
        timestamp,
      )
      const result = makeMessage(
        threadId,
        `${baseId}:result`,
        'user',
        [makeToolResult(toolUseId, stringify(item.action ?? { query: item.query }))],
        turnId,
        timestamp,
      )
      return includeToolResults ? [assistant, result] : [assistant]
    }
    case 'imageView':
      return [makeMessage(threadId, baseId, 'assistant', `[image view] ${item.path}`, turnId, timestamp)]
    case 'sleep':
      return [makeMessage(threadId, baseId, 'assistant', `Paused for ${item.durationMs} ms.`, turnId, timestamp)]
    case 'imageGeneration': {
      const result = item.savedPath ?? ('fileId' in item ? `file:${item.fileId}` : item.result)
      const text = [`Image generation (${item.status})`, result].filter(Boolean).join('\n\n')
      return [makeMessage(threadId, baseId, 'assistant', text, turnId, timestamp)]
    }
    case 'enteredReviewMode':
      return [makeMessage(threadId, baseId, 'assistant', `Entered review mode\n\n${item.review}`, turnId, timestamp)]
    case 'exitedReviewMode':
      return [makeMessage(threadId, baseId, 'assistant', `Exited review mode\n\n${item.review}`, turnId, timestamp)]
    case 'contextCompaction':
      return [makeMessage(threadId, baseId, 'assistant', 'Context compaction completed.', turnId, timestamp)]
    case 'hookPrompt':
      return [makeMessage(threadId, baseId, 'assistant', `Hook prompt\n\n${item.fragments.map((fragment) => fragment.text).join('\n\n')}`, turnId, timestamp)]
    default:
      return item satisfies never
  }
}

export function normalizeCodexStreamThreadedMessage(payload: unknown, fallbackSessionId?: string): ThreadedMessage | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  if (record.type === 'codex_reasoning') {
    const message = record.message as SessionMessage | undefined
    if (!message || message.provider !== 'codex' || message.type !== 'assistant' || !Array.isArray(message.message?.content)) return null
    return buildThreadedMessages([message])[0] ?? null
  }
  if (record.type !== 'codex_item_completed' && record.type !== 'codex_item_started') return null

  const item = asObject(record.item)
  const itemId = typeof item.id === 'string' ? item.id : null
  const itemType = typeof item.type === 'string' ? item.type : null
  const turnId = typeof record.turnId === 'string' ? record.turnId : typeof asObject(record.turn).id === 'string' ? (asObject(record.turn).id as string) : null
  const threadId = typeof record.threadId === 'string' ? record.threadId : (fallbackSessionId ?? null)

  if (!itemId || !itemType || !turnId || !threadId) return null

  // ItemStarted/CompletedNotification carry an exact millisecond timestamp;
  // prefer it, then use the item metadata or a v7 UUID for older payloads.
  const timestampMs =
    record.type === 'codex_item_completed'
      ? typeof record.completedAtMs === 'number'
        ? record.completedAtMs
        : undefined
      : typeof record.startedAtMs === 'number'
        ? record.startedAtMs
        : undefined
  const threadItem = item as CodexThreadItem
  const timestamp =
    msToIsoTimestamp(timestampMs) ??
    msToIsoTimestamp(record.type === 'codex_item_completed' ? threadItem.completedAtMs : threadItem.startedAtMs) ??
    uuidV7ToIsoTimestamp(itemId) ??
    uuidV7ToIsoTimestamp(turnId)
  const messages = mapItemToMessages(threadId, turnId, threadItem, timestamp, {
    includeToolResults: record.type === 'codex_item_completed',
  })
  if (messages.length === 0) return null

  return buildThreadedMessages(messages).find((message) => message.role === (itemType === 'userMessage' ? 'user' : 'assistant')) ?? null
}

/** Web streams prose separately; retain non-text blocks from agent completions too. */
export function normalizeCodexStreamArtifactMessage(payload: unknown, fallbackSessionId?: string): ThreadedMessage | null {
  const message = normalizeCodexStreamThreadedMessage(payload, fallbackSessionId)
  if (!message) return null
  const itemType = asObject(asObject(payload).item).type
  if (itemType !== 'agentMessage' && itemType !== 'plan') return message
  const blocks = message.blocks.filter((block) => block.type !== 'text')
  return blocks.length ? { ...message, blocks } : null
}

export function mapCodexThreadToSession(thread: CodexThread, tag: string | null): Session {
  return {
    sessionId: thread.id,
    summary: thread.preview || thread.name || thread.id,
    customTitle: thread.name ?? undefined,
    firstPrompt: thread.preview || undefined,
    // Passive reads must not resume the thread: updatedAt then reflects the
    // latest work, rather than recencyAt's fixed turn-start time.
    lastModified: thread.updatedAt * 1000,
    transcriptUpdatedAt: thread.updatedAt * 1000,
    cwd: thread.cwd,
    tag,
    createdAt: thread.createdAt * 1000,
    provider: 'codex',
    capabilities: CODEX_CAPABILITIES,
    isPinned: false,
    parentSessionId: getCodexSpawnParentThreadId(thread),
    isPending: isPendingCodexThread(thread) ? true : undefined,
  }
}

export function mapCodexThreadToSessionInfo(thread: CodexThread, tag: string | null, currentModel: string | null): SessionInfo {
  return {
    sessionId: thread.id,
    summary: thread.preview || thread.name || thread.id,
    customTitle: thread.name ?? undefined,
    firstPrompt: thread.preview || undefined,
    lastModified: thread.updatedAt * 1000,
    transcriptUpdatedAt: thread.updatedAt * 1000,
    gitBranch: thread.gitInfo?.branch ?? undefined,
    cwd: thread.cwd,
    tag: tag ?? undefined,
    createdAt: thread.createdAt * 1000,
    provider: 'codex',
    capabilities: CODEX_CAPABILITIES,
    isPinned: false,
    currentModel: thread.model ?? currentModel ?? undefined,
    parentSessionId: getCodexSpawnParentThreadId(thread),
  }
}

/**
 * `turnUsage` is what Brumby recorded for the turns it ran
 * (`lib/codexTurnUsageStore.ts`); each lands on its turn's last assistant
 * message, with the model, since Codex's own history carries neither.
 */
export function mapCodexThreadToMessages(
  thread: CodexThread,
  reasoningMetadata: CodexReasoningMetadata = {},
  turnUsage: CodexTurnUsageMap = {},
): SessionMessage[] {
  const messages: SessionMessage[] = []
  const turns = [...thread.turns]

  for (const turn of turns) {
    // Turn.startedAt is in seconds (per schema). Fall back to v7-UUID
    // extraction for rollouts from older codex versions that didn't
    // persist the field.
    // A value already in milliseconds is taken as-is rather than scaled again.
    const turnTimestamp =
      msToIsoTimestamp(turn.startedAt != null ? (turn.startedAt > 1e12 ? turn.startedAt : turn.startedAt * 1000) : undefined) ?? uuidV7ToIsoTimestamp(turn.id)
    const items = [...turn.items]
    for (const item of items) {
      const itemTimestamp = msToIsoTimestamp(item.startedAtMs) ?? msToIsoTimestamp(item.completedAtMs) ?? uuidV7ToIsoTimestamp(item.id) ?? turnTimestamp
      const itemMessages = mapItemToMessages(thread.id, turn.id, item, itemTimestamp, { reasoning: reasoningMetadata[`${turn.id}:${item.id}`] })
      for (const message of itemMessages) {
        const info = reasoningMetadata[message.uuid]
        if (info && Array.isArray(message.message.content)) {
          message.message.content = message.message.content.map((block) =>
            block.type === 'thinking' ? { ...block, reasoning: { ...info, completed: turn.status !== 'inProgress' || info.completedAt !== undefined } } : block,
          )
        }
      }
      recordRawFrames(itemMessages, {
        source: 'codex.thread-event',
        messageType: (item as { type?: string })?.type,
        payload: item,
      })
      messages.push(...itemMessages)
    }

    const usage = turnUsage[turn.id]
    if (usage) {
      const carrier = messages.findLast((message) => message.turnId === turn.id && message.type === 'assistant')
      if (carrier) {
        const payload = carrier.message as ApiMessage
        payload.usage = {
          input_tokens: usage.inputTokens,
          output_tokens: usage.outputTokens,
          cache_read_input_tokens: usage.cacheReadTokens,
          cache_creation_input_tokens: usage.cacheWriteTokens ?? 0,
        }
        if (usage.model) payload.model = usage.model
      }
    }

    if (turn.error) {
      // turn.error is TurnError { message, additionalDetails, codexErrorInfo },
      // not a string — stringifying it directly used to render as
      // "[object Object]".
      const errorText = [turn.error.message, turn.error.additionalDetails ?? ''].filter(Boolean).join('\n\n')
      messages.push(makeMessage(thread.id, `${turn.id}:error`, 'assistant', `Turn failed\n\n${errorText}`, turn.id, turnTimestamp))
    }
  }

  return messages
}

export function mapCodexTokenUsageToContextUsage(tokenUsage: CodexThreadTokenUsage, model: string): ContextUsage {
  // `total` is lifetime thread usage and can exceed the model window many
  // times over. `last` is the current request/context snapshot that Codex
  // itself uses for context-window accounting.
  const context = tokenUsage.last ?? tokenUsage.total ?? null
  const maxTokens = tokenUsage.modelContextWindow ?? 0
  const totalTokens = context?.totalTokens ?? 0

  return {
    totalTokens,
    maxTokens,
    percentage: maxTokens > 0 ? Math.min(100, (totalTokens / maxTokens) * 100) : 0,
    model,
    categories: [
      { name: 'Input', tokens: context?.inputTokens ?? 0, color: 'var(--cyan)' },
      { name: 'Cached', tokens: context?.cachedInputTokens ?? 0, color: 'var(--green)' },
      { name: 'Output', tokens: context?.outputTokens ?? 0, color: 'var(--violet)' },
      { name: 'Reasoning', tokens: context?.reasoningOutputTokens ?? 0, color: 'var(--amber)' },
    ],
  }
}

export type CodexTurnOutputUsageState = {
  lastTotalOutputTokens: number | null
  outputTokens: number
}

export function advanceCodexTurnOutputUsage(state: CodexTurnOutputUsageState, tokenUsage: CodexThreadTokenUsage): CodexTurnOutputUsageState {
  const totalOutputTokens = tokenUsage.total?.outputTokens
  const lastOutputTokens = tokenUsage.last?.outputTokens ?? 0

  if (typeof totalOutputTokens !== 'number' || !Number.isFinite(totalOutputTokens)) {
    return {
      lastTotalOutputTokens: state.lastTotalOutputTokens,
      outputTokens: state.outputTokens + Math.max(0, lastOutputTokens),
    }
  }

  if (state.lastTotalOutputTokens == null) {
    return {
      lastTotalOutputTokens: totalOutputTokens,
      outputTokens: state.outputTokens + Math.max(0, lastOutputTokens),
    }
  }

  const delta = totalOutputTokens - state.lastTotalOutputTokens
  return {
    lastTotalOutputTokens: totalOutputTokens,
    outputTokens: state.outputTokens + (delta >= 0 ? delta : Math.max(0, lastOutputTokens)),
  }
}

export function mapCodexModelsToSessionModels(
  models: Array<{
    model: string
    displayName: string
    description: string
    supportedReasoningEfforts?: Array<string | { reasoningEffort?: string | null }> | null
    serviceTiers?: Array<{ id: string }> | null
  }>,
): SessionModelInfo[] {
  const reasoningEfforts = (value: Array<string | { reasoningEffort?: string | null }> | null | undefined) =>
    (value ?? [])
      .map((entry) => (typeof entry === 'string' ? entry : entry.reasoningEffort))
      .filter(
        (entry): entry is 'low' | 'medium' | 'high' | 'max' | 'xhigh' =>
          entry === 'low' || entry === 'medium' || entry === 'high' || entry === 'max' || entry === 'xhigh',
      )

  return models.map((model) => ({
    value: model.model,
    displayName: model.displayName || model.model,
    description: model.description || '',
    supportsEffort: reasoningEfforts(model.supportedReasoningEfforts).length > 0,
    supportedEffortLevels: reasoningEfforts(model.supportedReasoningEfforts),
    supportsFastMode: model.serviceTiers?.some((tier) => tier.id === CODEX_FAST_TIER) === true,
  }))
}

export function currentCodexModelValue(models: Array<{ model: string; isDefault?: boolean }>, resumedModel: string | null | undefined): string | null {
  return resumedModel ?? models.find((model) => model.isDefault)?.model ?? null
}

export function mapCodexDiagnosticsToSections(params: {
  thread: CodexThread
  currentModel: string | null
  mcpServers: CodexMcpServerStatus[]
  features: CodexExperimentalFeature[]
  skills: CodexSkillsListResponse['data']
  apps: Array<{ name: string }>
}): SessionDiagnosticSection[] {
  // Thread.status is a discriminated union ({type:'idle'|'active'|...});
  // interpolating it directly used to print "[object Object]".
  const status = params.thread.status
  const statusLabel = status.type === 'active' && status.activeFlags.length > 0 ? `active(${status.activeFlags.join(',')})` : status.type

  const sections: SessionDiagnosticSection[] = [
    {
      id: 'runtime',
      title: 'RUNTIME',
      items: [
        `status · ${statusLabel}`,
        `cwd · ${params.thread.cwd}`,
        `model · ${params.currentModel ?? 'unknown'}`,
        `provider · ${params.thread.modelProvider}`,
        ...(params.thread.gitInfo?.branch ? [`git · ${params.thread.gitInfo.branch}`] : []),
      ],
    },
    {
      id: 'mcp',
      title: 'MCP',
      items: params.mcpServers.length > 0 ? params.mcpServers.map((server) => `${server.name} · ${server.authStatus ?? 'unknown'}`) : ['No MCP servers'],
    },
    {
      id: 'features',
      title: 'FEATURES',
      items:
        params.features.length > 0
          ? params.features.map((feature) => `${feature.displayName ?? feature.name} · ${feature.enabled ? 'enabled' : 'disabled'}`)
          : ['No experimental features'],
    },
    {
      id: 'skills',
      title: 'SKILLS',
      items: params.skills.flatMap((entry) => entry.skills.map((skill) => skill.name || skill.description || 'Unnamed skill')).slice(0, 20),
    },
    {
      id: 'apps',
      title: 'APPS',
      items: params.apps.length > 0 ? params.apps.map((app) => app.name) : ['No apps'],
    },
  ]

  return sections.map((section) => ({
    ...section,
    items: section.items.length > 0 ? section.items : ['None'],
  }))
}
