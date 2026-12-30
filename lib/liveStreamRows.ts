import { messageOwner } from './composerTranscript'
import type { ThreadedMessage } from './threading'
import type { ContentBlock, Session, ToolResultBlock, ToolUseBlock } from './types'

// The rows of a running Claude or Codex turn, as both apps build them from its stream.
export const CODEX_LIVE_ASSISTANT_UUID = 'live-codex-assistant'
export const CLAUDE_LIVE_ASSISTANT_UUID_PREFIX = 'live-claude-assistant:'

export function extractCodexTurnPlanText(payload: Record<string, unknown>): string | null {
  const plan = Array.isArray(payload.plan) ? payload.plan : []
  const steps = plan.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const record = entry as Record<string, unknown>
    const step = typeof record.step === 'string' ? record.step.trim() : ''
    if (!step) return []
    const status = typeof record.status === 'string' ? record.status : ''
    const marker = status === 'completed' ? '[x]' : status === 'inProgress' ? '[~]' : '[ ]'
    return [`${marker} ${step}`]
  })
  const explanation = typeof payload.explanation === 'string' ? payload.explanation.trim() : ''
  if (steps.length === 0) return explanation || null
  return `${explanation ? `${explanation}\n\n` : ''}## Plan\n\n${steps.join('\n')}`
}

export function extractCodexVisibleAssistantText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>

  if (record.type === 'codex_agent_message_delta' && typeof record.delta === 'string') {
    return record.delta
  }

  if (record.type === 'codex_plan_delta' && typeof record.delta === 'string') {
    return record.delta
  }

  if (record.type === 'codex_turn_plan_updated') {
    return extractCodexTurnPlanText(record)
  }

  if (record.type === 'codex_realtime_transcript_delta') {
    return record.role === 'assistant' && typeof record.delta === 'string' ? record.delta : null
  }

  if (record.type === 'codex_realtime_transcript_done') {
    return record.role === 'assistant' && typeof record.text === 'string' ? record.text : null
  }

  if (record.type === 'codex_realtime_transcript') {
    return record.role === 'assistant' && typeof record.text === 'string' ? record.text : null
  }

  if (record.type === 'codex_realtime_item_added') {
    const item = record.item
    if (!item || typeof item !== 'object') return null
    const itemRecord = item as Record<string, unknown>
    if (itemRecord.type === 'agentMessage' && typeof itemRecord.text === 'string') return itemRecord.text
    if (itemRecord.type === 'plan' && typeof itemRecord.text === 'string') return `## Plan\n\n${itemRecord.text}`
    return null
  }

  if (record.type === 'codex_item_completed') {
    const item = record.item
    if (!item || typeof item !== 'object') return null
    const itemRecord = item as Record<string, unknown>
    if (itemRecord.type === 'agentMessage' && typeof itemRecord.text === 'string') return itemRecord.text
    if (itemRecord.type === 'plan' && typeof itemRecord.text === 'string') return `## Plan\n\n${itemRecord.text}`
  }

  return null
}

export function shouldReplaceCodexVisibleAssistantText(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false
  const record = payload as Record<string, unknown>
  if (record.type === 'codex_turn_plan_updated') return true
  if (record.type === 'codex_realtime_transcript') return true
  if (record.type === 'codex_realtime_transcript_done') return true
  if (record.type === 'codex_realtime_item_added') return true
  return record.type === 'codex_item_completed'
}

/** Codex saves each reply under its turn and item, which its text names as it streams. */
export function codexLiveTextUuid(payload: Record<string, unknown>): string {
  return typeof payload.turnId === 'string' && payload.turnId && typeof payload.itemId === 'string' && payload.itemId
    ? `${payload.turnId}:${payload.itemId}`
    : CODEX_LIVE_ASSISTANT_UUID
}

function codexToolNameForDelta(type: unknown): string {
  if (type === 'codex_file_change_output_delta' || type === 'codex_file_change_patch_updated') return 'FileChange'
  if (type === 'codex_mcp_tool_progress') return 'MCP'
  return 'Bash'
}

function codexLiveDeltaText(record: Record<string, unknown>): string | null {
  if (record.type === 'codex_mcp_tool_progress') {
    return typeof record.message === 'string' && record.message ? `${record.message}\n` : null
  }
  if (record.type === 'codex_file_change_patch_updated') {
    const changes = Array.isArray(record.changes) ? record.changes.length : 0
    return `Patch updated (${changes} change${changes === 1 ? '' : 's'}).\n`
  }
  if (record.type === 'codex_command_output_delta' || record.type === 'codex_file_change_output_delta') {
    return typeof record.delta === 'string' ? record.delta : null
  }
  return null
}

export function appendCodexLiveToolOutput(messages: ThreadedMessage[], payload: Record<string, unknown>, targetSession: Session): ThreadedMessage[] {
  const deltaText = codexLiveDeltaText(payload)
  if (!deltaText) return messages

  const turnId = typeof payload.turnId === 'string' && payload.turnId ? payload.turnId : null
  const itemId = typeof payload.itemId === 'string' && payload.itemId ? payload.itemId : null
  if (!turnId || !itemId) return messages

  const messageUuid = `${turnId}:${itemId}`
  const toolUseId = `${messageUuid}:tool`
  let matched = false
  const nextMessages = messages.map((message) => {
    if (message.uuid !== messageUuid) return message
    matched = true
    return {
      ...message,
      blocks: message.blocks.map((block) => {
        if (block.type !== 'tool_thread' || block.toolUse.id !== toolUseId) return block
        const existing = typeof block.result?.content === 'string' ? block.result.content : ''
        const result: ToolResultBlock = {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: `${existing}${deltaText}`,
          is_error: block.result?.is_error,
        }
        return { ...block, result }
      }),
    }
  })

  if (matched) return nextMessages

  const sessionId = typeof payload.threadId === 'string' && payload.threadId ? payload.threadId : targetSession.sessionId
  const toolName = codexToolNameForDelta(payload.type)
  return [
    ...nextMessages,
    {
      role: 'assistant',
      uuid: messageUuid,
      sessionId,
      provider: targetSession.provider ?? 'codex',
      blocks: [
        {
          type: 'tool_thread',
          toolUse: {
            type: 'tool_use',
            id: toolUseId,
            name: toolName,
            input: { status: 'running', itemId },
          },
          result: {
            type: 'tool_result',
            tool_use_id: toolUseId,
            content: deltaText,
          },
        },
      ],
    },
  ]
}

// By the call's own id: the row's uuid changes once Claude reports the saved one.
export function holdsTool(message: ThreadedMessage, toolUseId: string): boolean {
  return message.blocks.some((block) => block.type === 'tool_thread' && block.toolUse.id === toolUseId)
}

/**
 * Give a finished Claude block's live row the uuid its saved row has. Claude
 * sends one `assistant` frame per block, after the block's deltas, with that
 * uuid. A transcript read during the turn already holds the block, and under a
 * temporary uuid the live row was drawn again below it. Given `session`, a block that never streamed is added.
 */
export function bindClaudeLiveRows(messages: ThreadedMessage[], frame: Record<string, unknown>, sessionOwner: string, session?: Session): ThreadedMessage[] {
  const uuid = frame.uuid
  if (frame.type !== 'assistant' || frame.parent_tool_use_id || typeof uuid !== 'string') return messages
  const content = (frame.message as { content?: unknown } | undefined)?.content
  if (!Array.isArray(content)) return messages
  const blocks = content as { type?: string; id?: string }[]
  const toolIds = blocks.flatMap((block) => (typeof block?.id === 'string' ? [block.id] : []))
  const hasText = blocks.some((block) => block?.type === 'text')
  const index = messages.findIndex(
    (message) =>
      messageOwner(message) === sessionOwner &&
      ((hasText && message.uuid.startsWith(CLAUDE_LIVE_ASSISTANT_UUID_PREFIX)) ||
        (message.uuid.startsWith('live-tool:') && toolIds.some((id) => holdsTool(message, id)))),
  )
  if (messages.some((message) => message.uuid === uuid && messageOwner(message) === sessionOwner)) return messages
  // Sent whole, without streaming first: an API error, or a reply Claude Code fell back to fetching in one piece.
  if (index < 0) {
    const whole = !session
      ? []
      : (blocks as ContentBlock[]).flatMap((block): ThreadedMessage['blocks'] =>
          block.type === 'text' && String(block.text).trim()
            ? [{ type: 'text', text: String(block.text) }]
            : block.type === 'tool_use'
              ? [{ type: 'tool_thread', toolUse: block as ToolUseBlock, result: null }]
              : [],
        )
    return whole.length
      ? [
          ...messages,
          {
            role: 'assistant',
            uuid,
            sessionId: session!.sessionId,
            providerInstanceId: session!.providerInstanceId,
            provider: session!.provider ?? 'claude',
            timestamp: new Date().toISOString(),
            blocks: whole,
          },
        ]
      : messages
  }
  return messages.map((message, at) => (at === index ? { ...message, uuid } : message))
}

export function updateLiveToolThreadInput(messages: ThreadedMessage[], key: string, input: Record<string, unknown>): ThreadedMessage[] {
  return messages.map((message) => {
    if (!holdsTool(message, key)) return message
    return {
      ...message,
      blocks: message.blocks.map((block) => (block.type === 'tool_thread' ? { ...block, toolUse: { ...block.toolUse, input } } : block)),
    }
  })
}

export function streamEventIndex(payload: unknown, eventType: string): number | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  if (record.type !== 'stream_event') return null
  const event = record.event
  if (!event || typeof event !== 'object') return null
  const eventRecord = event as Record<string, unknown>
  return eventRecord.type === eventType && typeof eventRecord.index === 'number' ? eventRecord.index : null
}

export function makeLiveAssistantTextMessage(session: Session, text: string, uuid: string, timestamp?: string): ThreadedMessage {
  return {
    role: 'assistant',
    uuid,
    sessionId: session.sessionId,
    providerInstanceId: session.providerInstanceId,
    provider: session.provider ?? 'claude',
    timestamp,
    blocks: [{ type: 'text', text }],
  }
}
