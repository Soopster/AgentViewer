import { inlineImageBlock } from './imageContent'
// Maps ACP session/update notifications (from lib/acpClientPool.ts's
// buffered ActiveSessionMessage stream) into the canonical SessionMessage
// shape, following the same pattern as claudeMapper.ts/codexMapper.ts:
// raw event -> local helpers -> SessionMessage.
import type { ActiveSessionMessage } from '@agentclientprotocol/sdk/unstable'
import type { ContentBlock as AcpContentBlock, SessionUpdate, ToolCallContent } from '@agentclientprotocol/sdk/unstable'
import type { AgentProvider, ApiMessage, ContentBlock, SessionMessage, TextBlock, ToolResultBlock, ToolUseBlock } from './types'
import type { AcpBufferedMessage } from './acpClientPool'
import type { AcpProvider } from './provider'
import { recordRawFrame } from './rawFrames'

function stringify(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function mappedAcpContentBlock(block: AcpContentBlock): ContentBlock {
  return inlineImageBlock(block) ?? textBlock(textFromAcpContentBlock(block))
}

function textFromAcpContentBlock(block: AcpContentBlock): string {
  if (block.type === 'image') return '[image attachment unavailable]'
  if (block.type === 'text') return block.text
  if (block.type === 'resource_link') return block.uri ?? block.name ?? ''
  if (block.type === 'resource') {
    const resource = block.resource
    if (resource && 'text' in resource && typeof resource.text === 'string') return resource.text
    return stringify(resource)
  }
  return stringify(block)
}

function toolResultContentFromToolCallContent(content: ToolCallContent[] | undefined): string | ContentBlock[] {
  if (!content || content.length === 0) return ''
  const blocks: ContentBlock[] = content.map((entry): ContentBlock => {
    if (entry.type === 'content') return mappedAcpContentBlock(entry.content)
    if (entry.type === 'diff') {
      return { type: 'text', text: `--- ${entry.path}\n${entry.oldText ?? ''}\n+++\n${entry.newText}` }
    }
    if (entry.type === 'session') return textBlock(`[session ${entry.sessionId}]`)
    return textBlock(`[terminal ${entry.terminalId}]`)
  })
  if (blocks.length === 1 && blocks[0]!.type === 'text') return (blocks[0] as TextBlock).text
  return blocks
}

/**
 * Buffered pool index -> a stable synthetic uuid. ACP doesn't hand back a
 * per-update id, so the (sessionId, index) pair is the identity instead.
 */
function syntheticUuid(sessionId: string, index: number): string {
  return `acp-${sessionId}-${index}`
}

function apiMessage(role: 'user' | 'assistant', content: string | ContentBlock[]): ApiMessage {
  return { role, content }
}

function textBlock(text: string): TextBlock {
  return { type: 'text', text }
}

function toolUseMessage(update: Extract<SessionUpdate, { sessionUpdate: 'tool_call' }>): ApiMessage {
  const block: ToolUseBlock = {
    type: 'tool_use',
    id: update.toolCallId,
    name: update.title,
    input: update.rawInput && typeof update.rawInput === 'object' ? (update.rawInput as Record<string, unknown>) : {},
  }
  return apiMessage('assistant', [block])
}

function toolResultMessage(update: Extract<SessionUpdate, { sessionUpdate: 'tool_call_update' }>): ApiMessage | null {
  if (update.status !== 'completed' && update.status !== 'failed') return null
  const block: ToolResultBlock = {
    type: 'tool_result',
    tool_use_id: update.toolCallId,
    content: toolResultContentFromToolCallContent(update.content ?? undefined),
    is_error: update.status === 'failed' || undefined,
  }
  return apiMessage('user', [block])
}

/**
 * Maps one buffered ACP update to zero-or-one SessionMessage. Returns null
 * for update kinds with no direct transcript representation (plan/mode/
 * config/usage updates) — those surface elsewhere (future: session status),
 * not as chat-transcript entries.
 */
export function mapAcpBufferedMessage(sessionId: string, provider: AcpProvider, buffered: AcpBufferedMessage): SessionMessage | null {
  const { message, index, receivedAt } = buffered
  const timestamp = new Date(receivedAt).toISOString()
  const uuid = syntheticUuid(sessionId, index)

  if (message.kind === 'stop') {
    return {
      type: 'system',
      uuid,
      session_id: sessionId,
      message: { type: 'system', subtype: 'acp_stop', stopReason: message.stopReason },
      parent_tool_use_id: null,
      timestamp,
      provider,
    }
  }

  const update = message.update
  let apiMsg: ApiMessage | null = null

  if (update.sessionUpdate === 'agent_message_chunk') {
    apiMsg = apiMessage('assistant', [mappedAcpContentBlock(update.content)])
  } else if (update.sessionUpdate === 'agent_thought_chunk') {
    apiMsg = apiMessage('assistant', [{ type: 'thinking', thinking: textFromAcpContentBlock(update.content) }])
  } else if (update.sessionUpdate === 'user_message_chunk') {
    apiMsg = apiMessage('user', [mappedAcpContentBlock(update.content)])
  } else if (update.sessionUpdate === 'tool_call') {
    apiMsg = toolUseMessage(update)
  } else if (update.sessionUpdate === 'tool_call_update') {
    apiMsg = toolResultMessage(update)
  }

  if (!apiMsg) return null

  return {
    type: apiMsg.role,
    uuid,
    session_id: sessionId,
    message: apiMsg,
    parent_tool_use_id: null,
    timestamp,
    provider,
  }
}

/** A mapped row, or with `append` the next piece of the row that already has its id. */
export type AcpMappedUpdate = { message: SessionMessage; append: boolean }

/**
 * Turns a session's updates into transcript rows, one per message. ACP sends a reply in pieces and a
 * tool's name and arguments in stages, so an update may continue a row already made: a piece of text
 * keeps the id of the first, and a tool call is sent again whole. Kept for one turn or one read.
 */
export function createAcpUpdateMapper(sessionId: string, provider: AcpProvider) {
  let open: { uuid: string; kind: string } | null = null
  const tools = new Map<string, SessionMessage>()
  return (entry: AcpBufferedMessage): AcpMappedUpdate | null => {
    const update = entry.message.kind === 'stop' ? null : entry.message.update
    const started = update?.sessionUpdate === 'tool_call_update' ? tools.get(update.toolCallId) : undefined
    const message = mapAcpBufferedMessage(sessionId, provider, entry)
    if (message) {
      recordRawFrame(message.session_id, message.uuid, { source: 'acp.jsonrpc', messageType: entry.message.kind, payload: entry.message })
    }
    if (update?.sessionUpdate === 'tool_call' && message) tools.set(update.toolCallId, message)
    if (update?.sessionUpdate === 'tool_call_update' && !message && started && (update.title || update.rawInput)) {
      const use = (started.message as ApiMessage).content[0] as ToolUseBlock
      const next: SessionMessage = {
        ...started,
        message: apiMessage('assistant', [
          {
            ...use,
            name: update.title ?? use.name,
            input: update.rawInput && typeof update.rawInput === 'object' ? (update.rawInput as Record<string, unknown>) : use.input,
          },
        ]),
      }
      tools.set(update.toolCallId, next)
      return { message: next, append: false }
    }
    if (!message) return null
    const kind = update?.sessionUpdate ?? 'stop'
    const continues = open?.kind === kind && kind.endsWith('_chunk')
    if (continues) return { message: { ...message, uuid: open!.uuid }, append: true }
    open = { uuid: message.uuid, kind }
    return { message, append: false }
  }
}

function joinBlocks(blocks: ContentBlock[], next: ContentBlock[]): ContentBlock[] {
  const last = blocks.at(-1)
  const first = next[0]
  if (last?.type === 'text' && first?.type === 'text') return [...blocks.slice(0, -1), textBlock(String(last.text) + String(first.text)), ...next.slice(1)]
  if (last?.type === 'thinking' && first?.type === 'thinking')
    return [...blocks.slice(0, -1), { ...last, thinking: String(last.thinking) + String(first.thinking) }, ...next.slice(1)]
  return [...blocks, ...next]
}

export function mapAcpBufferedMessages(sessionId: string, provider: AcpProvider, buffered: AcpBufferedMessage[]): SessionMessage[] {
  const map = createAcpUpdateMapper(sessionId, provider)
  const rows = new Map<string, SessionMessage>()
  for (const entry of buffered) {
    const mapped = map(entry)
    if (!mapped) continue
    const { message, append } = mapped
    const held = append ? rows.get(message.uuid) : undefined
    rows.set(
      message.uuid,
      held
        ? {
            ...held,
            message: {
              ...held.message,
              content: joinBlocks((held.message as ApiMessage).content as ContentBlock[], (message.message as ApiMessage).content as ContentBlock[]),
            } as ApiMessage,
          }
        : message,
    )
  }
  return [...rows.values()]
}

// Re-exported for callers that only need the raw update-kind narrowing
// without going through the pool's ActiveSessionMessage wrapper.
export type { ActiveSessionMessage }
