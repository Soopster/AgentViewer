import { inlineImageBlock } from './imageContent'
import type {
  Citations,
  GetAuthStatusResponse,
  GetStatusResponse,
  Model,
  SessionEvent,
  SessionMetadata,
} from '@microsoft/copilot-sdk'
import type {
  ApiMessage,
  ContentBlock,
  ContextUsage,
  ReasoningEffortLevel,
  Session,
  SessionDiagnosticSection,
  SessionInfo,
  SessionMessage,
  SessionModelInfo,
} from './types'
import { COPILOT_CAPABILITIES } from './provider'
import { REASONING_EFFORT_LEVELS } from './extensions/providers/runtimeCore'
import { recordRawFrames } from './rawFrames'

type CopilotStoredMetadata = {
  title: string | null
  tag: string | null
}

type CopilotDerivedState = {
  firstPrompt?: string
  currentModel?: string
  nativeTitle?: string
  cwd?: string
  gitBranch?: string
  createdAt?: number
  lastModified?: number
}

function parseTimestamp(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? undefined : parsed
}

function compactText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function attachmentLabel(attachment: Record<string, unknown>): string | null {
  const type = typeof attachment.type === 'string' ? attachment.type : ''
  switch (type) {
    case 'file':
      return `[file] ${typeof attachment.displayName === 'string' ? attachment.displayName : String(attachment.path ?? 'file')}`
    case 'directory':
      return `[directory] ${typeof attachment.displayName === 'string' ? attachment.displayName : String(attachment.path ?? 'directory')}`
    case 'selection':
      return `[selection] ${typeof attachment.displayName === 'string' ? attachment.displayName : String(attachment.filePath ?? 'selection')}`
    case 'github_reference':
      return `[github] ${typeof attachment.title === 'string' ? attachment.title : String(attachment.url ?? 'reference')}`
    case 'blob':
      return `[blob] ${typeof attachment.displayName === 'string' ? attachment.displayName : 'attachment'}`
    default:
      return null
  }
}

function userMessageContent(event: Extract<SessionEvent, { type: 'user.message' }>): string {
  const parts = [event.data.content]
  for (const attachment of event.data.attachments ?? []) {
    const label = attachmentLabel(attachment as unknown as Record<string, unknown>)
    if (label) parts.push(label)
  }
  return parts.filter(Boolean).join('\n\n').trim()
}

function userMessageBlocks(event: Extract<SessionEvent, { type: 'user.message' }>, assets: Map<string, unknown>): ApiMessage['content'] {
  const images = (event.data.attachments ?? []).flatMap(attachment => {
    const image = inlineImageBlock(attachment) ?? inlineImageBlock('assetId' in attachment && attachment.assetId ? assets.get(attachment.assetId) : null)
    return image ? [image] : []
  })
  return images.length ? [{ type: 'text', text: userMessageContent(event) }, ...images] : userMessageContent(event)
}

function toolResultBlocks(event: Extract<SessionEvent, { type: 'tool.execution_complete' }>, assets: Map<string, unknown>): string | ContentBlock[] {
  const candidates = [...(event.data.result?.contents ?? []), ...(event.data.result?.binaryResultsForLlm ?? [])]
  const images = candidates.flatMap(value => { const image = inlineImageBlock(value) ?? inlineImageBlock('assetId' in value ? assets.get(value.assetId) : null); return image ? [image] : [] })
  return images.length ? [{ type: 'text', text: toolResultContent(event) }, ...images] : toolResultContent(event)
}

// Citations are experimental (Anthropic models only, opt-in via enableCitations) and give
// span->source provenance for generated text. Rather than a bespoke inline-marker renderer,
// we insert numeric markers at each span's end offset and append a source list — plain
// markdown that the existing text renderer already handles in both web and TUI.
function applyCitations(content: string, citations: Citations | undefined): string {
  if (!citations || citations.spans.length === 0) return content

  const sourceIndexById = new Map<string, number>()
  for (const span of citations.spans) {
    for (const ref of span.references) {
      if (!sourceIndexById.has(ref.sourceId)) sourceIndexById.set(ref.sourceId, sourceIndexById.size + 1)
    }
  }

  const spansByEndDesc = [...citations.spans].sort((a, b) => b.endIndex - a.endIndex)
  let marked = content
  for (const span of spansByEndDesc) {
    const indices = [...new Set(span.references.map((ref) => sourceIndexById.get(ref.sourceId)))]
      .filter((n): n is number => n != null)
      .sort((a, b) => a - b)
    if (indices.length === 0) continue
    const marker = indices.map((n) => `[${n}]`).join('')
    const offset = Math.max(0, Math.min(span.endIndex, marked.length))
    marked = `${marked.slice(0, offset)}${marker}${marked.slice(offset)}`
  }

  const orderedSources = [...sourceIndexById.entries()].sort((a, b) => a[1] - b[1])
  const sourceLines = orderedSources.map(([sourceId, index]) => {
    const source = citations.sources.find((s) => s.id === sourceId)
    const label = source?.title || source?.path || source?.url || sourceId
    return source?.url ? `${index}. [${label}](${source.url})` : `${index}. ${label}`
  })

  return `${marked}\n\n---\n**Sources:**\n${sourceLines.join('\n')}`
}

function assistantMessageContent(event: Extract<SessionEvent, { type: 'assistant.message' }>): ApiMessage['content'] {
  const blocks: ContentBlock[] = []

  if (event.data.reasoningText?.trim()) {
    blocks.push({ type: 'thinking', thinking: event.data.reasoningText })
  }

  if (event.data.content.trim()) {
    blocks.push({ type: 'text', text: applyCitations(event.data.content, event.data.citations) })
  }

  for (const toolRequest of event.data.toolRequests ?? []) {
    blocks.push({
      type: 'tool_use',
      id: toolRequest.toolCallId,
      name: toolRequest.name,
      input: toolRequest.arguments ?? {},
    })
  }

  if (blocks.length === 0) return ''
  if (blocks.length === 1) {
    const onlyBlock = blocks[0]
    if (onlyBlock?.type === 'text') {
      return typeof onlyBlock.text === 'string' ? onlyBlock.text : ''
    }
  }
  return blocks
}

function toolResultContent(event: Extract<SessionEvent, { type: 'tool.execution_complete' }>): string {
  return event.data.result?.detailedContent
    ?? event.data.result?.content
    ?? event.data.error?.message
    ?? (event.data.success ? 'Tool completed.' : 'Tool failed.')
}

function usageFromCopilotEvent(event: Extract<SessionEvent, { type: 'assistant.usage' }>): NonNullable<ApiMessage['usage']> {
  return {
    input_tokens: event.data.inputTokens ?? 0,
    output_tokens: event.data.outputTokens ?? 0,
    cache_read_input_tokens: event.data.cacheReadTokens ?? 0,
    cache_creation_input_tokens: event.data.cacheWriteTokens ?? 0,
  }
}

function mergeUsage(
  left: ApiMessage['usage'] | undefined,
  right: ApiMessage['usage'] | undefined,
): ApiMessage['usage'] | undefined {
  if (!left) return right
  if (!right) return left
  return {
    input_tokens: left.input_tokens + right.input_tokens,
    output_tokens: left.output_tokens + right.output_tokens,
    cache_read_input_tokens: (left.cache_read_input_tokens ?? 0) + (right.cache_read_input_tokens ?? 0),
    cache_creation_input_tokens: (left.cache_creation_input_tokens ?? 0) + (right.cache_creation_input_tokens ?? 0),
  }
}

function sessionContextFromEvents(events: SessionEvent[]) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event.type === 'session.resume' && event.data.context) return event.data.context
    if (event.type === 'session.start' && event.data.context) return event.data.context
  }
  return undefined
}

function formatKeyValueSummary(value: Record<string, unknown> | undefined): string {
  if (!value) return ''
  return Object.entries(value)
    .flatMap(([key, entry]) => {
      if (entry == null) return []
      if (Array.isArray(entry)) return [`${key}: ${entry.join(', ')}`]
      if (typeof entry === 'object') return [`${key}: ${JSON.stringify(entry)}`]
      return [`${key}: ${String(entry)}`]
    })
    .join('\n')
}

function summarizeCopilotUiCompletion(
  event: Extract<SessionEvent, { type: 'user_input.completed' | 'elicitation.completed' | 'exit_plan_mode.completed' }>,
): string {
  switch (event.type) {
    case 'user_input.completed': {
      const answer = typeof event.data.answer === 'string' ? event.data.answer.trim() : ''
      if (!answer) return 'User input request completed.'
      return event.data.wasFreeform
        ? `User input submitted (freeform): ${answer}`
        : `User input selected: ${answer}`
    }
    case 'elicitation.completed': {
      const action = typeof event.data.action === 'string' ? event.data.action : 'completed'
      const content = event.data.content && typeof event.data.content === 'object'
        ? formatKeyValueSummary(event.data.content as Record<string, unknown>)
        : ''
      return [
        `Elicitation ${action}.`,
        content,
      ].filter(Boolean).join('\n')
    }
    case 'exit_plan_mode.completed': {
      const lines = [
        typeof event.data.approved === 'boolean'
          ? `Plan mode ${event.data.approved ? 'approved' : 'not approved'}.`
          : 'Plan mode exit completed.',
        typeof event.data.selectedAction === 'string' ? `Action: ${event.data.selectedAction}` : '',
        typeof event.data.autoApproveEdits === 'boolean'
          ? `Auto-approve edits: ${event.data.autoApproveEdits ? 'on' : 'off'}`
          : '',
        typeof event.data.feedback === 'string' && event.data.feedback.trim()
          ? `Feedback: ${event.data.feedback.trim()}`
          : '',
      ].filter(Boolean)
      return lines.join('\n')
    }
  }
  return 'Interaction completed.'
}

function mapCopilotUiCompletionEvent(
  sessionId: string,
  event: Extract<SessionEvent, { type: 'user_input.completed' | 'elicitation.completed' | 'exit_plan_mode.completed' }>,
  turnId?: string,
): SessionMessage {
  const rawData = event.data as unknown as Record<string, unknown>
  const { content: rawContent, ...restData } = rawData
  return {
    type: 'system',
    uuid: event.id,
    session_id: sessionId,
    parent_tool_use_id: null,
    provider: 'copilot',
    turnId,
    timestamp: event.timestamp,
    message: {
      type: 'system',
      subtype: event.type.replace(/\./g, '_'),
      event_type: event.type,
      raw_content: rawContent,
      content: summarizeCopilotUiCompletion(event),
      ...restData,
    },
  }
}

export function deriveCopilotState(events: SessionEvent[], metadata?: SessionMetadata | null): CopilotDerivedState {
  const derived: CopilotDerivedState = {
    createdAt: metadata?.startTime ? metadata.startTime.getTime() : undefined,
    lastModified: metadata?.modifiedTime ? metadata.modifiedTime.getTime() : undefined,
  }

  for (const event of events) {
    const timestamp = parseTimestamp(event.timestamp)
    if (timestamp) {
      derived.lastModified = Math.max(derived.lastModified ?? 0, timestamp)
    }

    switch (event.type) {
      case 'session.start':
        derived.createdAt ??= parseTimestamp(event.data.startTime) ?? timestamp
        derived.cwd = event.data.context?.cwd ?? derived.cwd
        derived.gitBranch = event.data.context?.branch ?? derived.gitBranch
        derived.currentModel = event.data.selectedModel ?? derived.currentModel
        break
      case 'session.resume':
        derived.cwd = event.data.context?.cwd ?? derived.cwd
        derived.gitBranch = event.data.context?.branch ?? derived.gitBranch
        derived.currentModel = event.data.selectedModel ?? derived.currentModel
        break
      case 'session.title_changed':
        derived.nativeTitle = event.data.title
        break
      case 'session.model_change':
        derived.currentModel = event.data.newModel
        break
      case 'assistant.usage':
        derived.currentModel = event.data.model || derived.currentModel
        break
      case 'user.message':
        if (!derived.firstPrompt) {
          const content = compactText(userMessageContent(event))
          if (content) derived.firstPrompt = content
        }
        break
      default:
        break
    }
  }

  const context = sessionContextFromEvents(events)
  derived.cwd = derived.cwd ?? context?.cwd
  derived.gitBranch = derived.gitBranch ?? context?.branch
  return derived
}

export function mapCopilotSessionToSession(
  metadata: SessionMetadata,
  stored: CopilotStoredMetadata,
): Session {
  return {
    sessionId: metadata.sessionId,
    summary: metadata.summary ?? metadata.sessionId,
    customTitle: stored.title ?? undefined,
    lastModified: metadata.modifiedTime.getTime(),
    cwd: metadata.context?.workingDirectory,
    tag: stored.tag ?? null,
    createdAt: metadata.startTime.getTime(),
    provider: 'copilot',
    capabilities: COPILOT_CAPABILITIES,
  }
}

export function mapCopilotSessionToInfo(
  sessionId: string,
  events: SessionEvent[],
  stored: CopilotStoredMetadata,
  metadata?: SessionMetadata | null,
  currentModel?: string,
): SessionInfo {
  const derived = deriveCopilotState(events, metadata)
  const summary = metadata?.summary ?? derived.nativeTitle ?? derived.firstPrompt ?? sessionId

  return {
    sessionId,
    summary,
    customTitle: stored.title ?? derived.nativeTitle ?? undefined,
    firstPrompt: derived.firstPrompt,
    lastModified: derived.lastModified ?? Date.now(),
    gitBranch: derived.gitBranch,
    cwd: derived.cwd,
    tag: stored.tag ?? undefined,
    createdAt: derived.createdAt,
    provider: 'copilot',
    capabilities: COPILOT_CAPABILITIES,
    currentModel: currentModel ?? derived.currentModel,
  }
}

export function mapCopilotEventsToSessionMessages(sessionId: string, events: SessionEvent[]): SessionMessage[] {
  const messages: SessionMessage[] = []
  const assets = new Map<string, unknown>()
  for (const event of events) if (event.type === 'session.binary_asset') assets.set(event.data.assetId, event.data)
  let currentTurnId: string | undefined
  const lastAssistantMessageIndexByTurn = new Map<string, number>()
  const pendingUsageByTurn = new Map<string, NonNullable<ApiMessage['usage']>>()

  for (const event of events) {
    const startedAt = messages.length
    switch (event.type) {
      case 'assistant.turn_start':
        currentTurnId = event.data.turnId
        break
      case 'assistant.turn_end':
        if (currentTurnId === event.data.turnId) currentTurnId = undefined
        break
      case 'user.message':
        messages.push({
          type: 'user',
          uuid: event.id,
          session_id: sessionId,
          parent_tool_use_id: null,
          provider: 'copilot',
          turnId: currentTurnId,
          origin: event.data.source ? { kind: event.data.source } : undefined,
          timestamp: event.timestamp,
          message: {
            role: 'user',
            content: userMessageBlocks(event, assets),
          },
        })
        break
      case 'assistant.reasoning':
        messages.push({
          type: 'assistant',
          uuid: event.data.reasoningId,
          session_id: sessionId,
          parent_tool_use_id: null,
          provider: 'copilot',
          turnId: currentTurnId,
          timestamp: event.timestamp,
          message: {
            role: 'assistant',
            content: [{ type: 'thinking', thinking: event.data.content }],
          },
        })
        break
      case 'assistant.message':
        messages.push({
          type: 'assistant',
          uuid: event.data.messageId,
          session_id: sessionId,
          parent_tool_use_id: null,
          provider: 'copilot',
          turnId: currentTurnId,
          timestamp: event.timestamp,
          message: {
            role: 'assistant',
            content: assistantMessageContent(event),
          },
        })
        if (currentTurnId) {
          const index = messages.length - 1
          lastAssistantMessageIndexByTurn.set(currentTurnId, index)
          const pendingUsage = pendingUsageByTurn.get(currentTurnId)
          if (pendingUsage) {
            ;(messages[index].message as ApiMessage).usage = pendingUsage
            pendingUsageByTurn.delete(currentTurnId)
          }
        }
        break
      case 'assistant.usage': {
        if (!currentTurnId) break
        const usage = mergeUsage(pendingUsageByTurn.get(currentTurnId), usageFromCopilotEvent(event))
        const assistantIndex = lastAssistantMessageIndexByTurn.get(currentTurnId)
        if (assistantIndex != null) {
          const message = messages[assistantIndex]
          if (message?.type === 'assistant') {
            ;(message.message as ApiMessage).usage = mergeUsage((message.message as ApiMessage).usage, usage)
          }
        } else if (usage) {
          pendingUsageByTurn.set(currentTurnId, usage as NonNullable<ApiMessage['usage']>)
        }
        break
      }
      // A user `!command` (the SDK's user-requested shell): bash-mode rows,
      // the command then its output, as Claude Code and the other providers
      // show them — not an orphaned tool result with no call.
      case 'tool.user_requested': {
        const data = event.data as { toolCallId?: string; arguments?: { command?: unknown } }
        const command = typeof data.arguments?.command === 'string' ? data.arguments.command : ''
        messages.push({
          type: 'user',
          uuid: `${event.id}:bash-input`,
          session_id: sessionId,
          parent_tool_use_id: null,
          provider: 'copilot',
          turnId: currentTurnId,
          timestamp: event.timestamp,
          message: { role: 'user', content: `<bash-input>${escapeBashTag(command)}</bash-input>` },
        })
        break
      }
      case 'tool.execution_complete': {
        const exitCode = (event.data as { shellExecution?: { exitCode?: number | null } }).shellExecution?.exitCode
        if ((event.data as { isUserRequested?: boolean }).isUserRequested) {
          const status = event.data.success ? '' : exitCode != null && exitCode !== 0 ? `Exit code ${exitCode}` : 'Failed'
          messages.push({
            type: 'user',
            uuid: `${event.id}:bash-output`,
            session_id: sessionId,
            parent_tool_use_id: null,
            provider: 'copilot',
            turnId: currentTurnId,
            timestamp: event.timestamp,
            message: {
              role: 'user',
              content: `<bash-stdout>${escapeBashTag(toolResultContent(event).trimEnd())}</bash-stdout><bash-stderr>${escapeBashTag(status)}</bash-stderr>`,
            },
          })
          break
        }
        messages.push({
          type: 'user',
          uuid: `${event.id}:tool-result`,
          session_id: sessionId,
          parent_tool_use_id: null,
          provider: 'copilot',
          turnId: currentTurnId,
          timestamp: event.timestamp,
          message: {
            role: 'user',
            content: [{
              type: 'tool_result',
              tool_use_id: event.data.toolCallId,
              content: toolResultBlocks(event, assets),
              ...(typeof exitCode === 'number' ? { shellExitCode: exitCode } : {}),
              is_error: event.data.success ? undefined : true,
            }],
          },
        })
        break
      }
      case 'session.error':
        messages.push({
          type: 'assistant',
          uuid: event.id,
          session_id: sessionId,
          parent_tool_use_id: null,
          provider: 'copilot',
          turnId: currentTurnId,
          timestamp: event.timestamp,
          message: {
            role: 'assistant',
            content: `Error: ${event.data.message}`,
          },
        })
        break
      case 'user_input.completed':
      case 'elicitation.completed':
      case 'exit_plan_mode.completed':
        messages.push(mapCopilotUiCompletionEvent(sessionId, event, currentTurnId))
        break
      default:
        break
    }
    // Every message this event produced came from the same SDK frame.
    recordRawFrames(messages.slice(startedAt), {
      source: 'copilot.sdk.event',
      messageType: event.type,
      payload: event,
    })
  }

  return messages
}

function longCopilotContextWindow(model: Model | undefined): number | undefined {
  const promptTokens = model?.billing?.tokenPrices?.longContext?.maxPromptTokens
  const outputTokens = model?.capabilities?.limits?.max_output_tokens
  return promptTokens && outputTokens ? promptTokens + outputTokens : undefined
}

export function mapCopilotModelsToSessionModels(models: Model[]): SessionModelInfo[] {
  return models.map((model) => {
    const limits = model.capabilities?.limits
    const contextWindowTokens = limits?.max_context_window_tokens
    const longContextMax = longCopilotContextWindow(model)
    const supportsLongContext = model.supportedContextTiers?.includes('long_context')
      || !!model.billing?.tokenPrices?.longContext
    const contextDescription = [
      contextWindowTokens && `Context ${contextWindowTokens.toLocaleString()} tokens`,
      longContextMax ? `Long ${longContextMax.toLocaleString()} tokens` : supportsLongContext && 'Long context available',
    ].filter(Boolean).join(' · ')
    return {
      value: model.id,
      displayName: model.name,
      description: contextDescription,
      contextWindowTokens,
      maxInputTokens: limits?.max_prompt_tokens,
      maxOutputTokens: limits?.max_output_tokens,
      supportsEffort: model.capabilities?.supports?.reasoningEffort,
      supportedEffortLevels: model.supportedReasoningEfforts?.filter(
        (level): level is ReasoningEffortLevel => REASONING_EFFORT_LEVELS.some(known => known === level),
      ),
      supportsLongContext,
    }
  })
}

export function mapCopilotUsageToContextUsage(
  event: Extract<SessionEvent, { type: 'assistant.usage' }>,
  models: Map<string, Model>,
  contextTier: 'default' | 'long_context' = 'default',
): ContextUsage | null {
  // assistant.usage is emitted for every API call. Sub-agent, compaction, and
  // MCP sampling calls do not represent the root conversation's context.
  if (event.agentId || event.data.initiator) return null

  const inputTokens = event.data.inputTokens ?? 0
  const outputTokens = event.data.outputTokens ?? 0
  const cacheReadTokens = event.data.cacheReadTokens ?? 0
  const cacheWriteTokens = event.data.cacheWriteTokens ?? 0
  // Anthropic reports cached input separately; OpenAI/Gemini include cached
  // tokens in input and expose cache counts as subsets. Copilot normalizes the
  // field names but retains the originating API's accounting semantics.
  const cacheIsAdditionalInput = event.data.apiEndpoint === '/v1/messages'
    || event.data.model.toLowerCase().includes('claude')
  const totalTokens = inputTokens + outputTokens + (cacheIsAdditionalInput ? cacheReadTokens + cacheWriteTokens : 0)
  const model = models.get(event.data.model)
  const defaultContextWindow = model?.capabilities?.limits?.max_context_window_tokens
  const maxTokens = (contextTier === 'long_context' ? longCopilotContextWindow(model) : defaultContextWindow) ?? 0

  return {
    totalTokens,
    maxTokens,
    percentage: maxTokens > 0 ? (totalTokens / maxTokens) * 100 : 0,
    model: event.data.model,
    categories: [
      inputTokens > 0 ? { name: 'input', tokens: inputTokens, color: 'var(--cyan)' } : null,
      outputTokens > 0 ? { name: 'output', tokens: outputTokens, color: 'var(--green)' } : null,
      cacheReadTokens > 0 ? { name: 'cache read', tokens: cacheReadTokens, color: 'var(--amber)' } : null,
      cacheWriteTokens > 0 ? { name: 'cache write', tokens: cacheWriteTokens, color: 'var(--violet)' } : null,
    ].filter((value): value is ContextUsage['categories'][number] => Boolean(value)),
  }
}

export function mapCopilotDiagnosticsToSections(params: {
  sessionId: string
  status: GetStatusResponse
  auth: GetAuthStatusResponse
  currentModel: string | null
  mode: string | null
  tools: Array<{ name: string; description?: string }>
  currentTools?: Array<{
    name?: string
    displayName?: string
    description?: string
    mcpServerName?: string
    mcpToolName?: string
    deferLoading?: boolean
  }>
  quotaItems: string[]
  integrationItems?: string[]
  metadata?: SessionMetadata | null
  events: SessionEvent[]
  workspacePath?: string
}): SessionDiagnosticSection[] {
  const derived = deriveCopilotState(params.events, params.metadata)

  return [
    {
      id: 'status',
      title: 'STATUS',
      items: [
        `Session ${params.sessionId}`,
        `Copilot ${params.status.version} · protocol ${params.status.protocolVersion}`,
        derived.cwd ? `CWD ${derived.cwd}` : 'CWD unavailable',
        derived.gitBranch ? `Branch ${derived.gitBranch}` : 'Branch unavailable',
        params.workspacePath ? `Workspace ${params.workspacePath}` : 'Workspace unavailable',
      ],
    },
    {
      id: 'auth',
      title: 'AUTH',
      items: params.auth.isAuthenticated
        ? [
            params.auth.login ? `Authenticated as ${params.auth.login}` : 'Authenticated',
            params.auth.authType ? `Auth type ${params.auth.authType}` : 'Auth type unavailable',
            params.auth.host ? `Host ${params.auth.host}` : 'Host unavailable',
            params.auth.statusMessage ?? 'Ready',
          ]
        : [params.auth.statusMessage ?? 'Not authenticated'],
    },
    {
      id: 'model',
      title: 'MODEL',
      items: [
        params.currentModel ? `Current ${params.currentModel}` : 'Current model unavailable',
        params.mode ? `Mode ${params.mode}` : 'Mode unavailable',
        params.metadata?.summary ? `Summary ${params.metadata.summary}` : 'Summary unavailable',
      ],
    },
    {
      id: 'tools',
      title: 'AVAILABLE TOOLS',
      items: params.tools.length > 0
        ? params.tools.slice(0, 20).map((tool) => tool.description ? `${tool.name} · ${tool.description}` : tool.name)
        : ['None'],
    },
    {
      id: 'current-tools',
      title: 'INITIALIZED TOOLS',
      items: params.currentTools && params.currentTools.length > 0
        ? params.currentTools.slice(0, 30).map((tool) => {
            const name = tool.displayName ?? tool.name ?? 'unnamed'
            const source = tool.mcpServerName
              ? ` · MCP ${tool.mcpServerName}${tool.mcpToolName ? `/${tool.mcpToolName}` : ''}`
              : ''
            const deferred = tool.deferLoading ? ' · deferred' : ''
            const description = tool.description ? ` · ${tool.description}` : ''
            return `${name}${source}${deferred}${description}`
          })
        : ['Unavailable'],
    },
    {
      id: 'quota',
      title: 'QUOTA',
      items: params.quotaItems.length > 0 ? params.quotaItems : ['Unavailable'],
    },
    {
      id: 'integrations',
      title: 'SDK INTEGRATIONS',
      items: params.integrationItems && params.integrationItems.length > 0 ? params.integrationItems : ['Unavailable'],
    },
  ]
}

function escapeBashTag(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
