import type { Part } from '@opencode-ai/sdk'
import type { SessionEvent } from '@microsoft/copilot-sdk'
import { parseClaudeStreamToolInput } from './claudeMapper'
import { assistantMessageContent, toolResultBlocks } from './copilotContent'
import { buildAssistantContent, toIsoTimestamp } from './opencodeContent'
import { assistantContentToBlocks, piLiveMessageUuid, piSavedMessageUuid, toolResultContentToBlocks } from './piContent'
import { buildThreadedMessages, type ThreadedMessage } from './threading'
import type { AgentProvider, ApiMessage, ContentBlock, SessionMessage, ToolResultBlock } from './types'

/**
 * The rows of a running OpenCode, Copilot, Pi or ACP turn, built from its stream.
 *
 * Each row has the id and the blocks its saved row will have, in the order the provider sent them, so
 * the saved transcript takes over without anything moving, repeating or changing shape. Reasoning is
 * left out: it has its own live channel. Claude and Codex name their rows in the stream itself.
 */
export type LiveTurnUpdate = {
  /** The rows this frame made or changed, whole. */
  rows: ThreadedMessage[]
  /** Only text grew, so the change can wait for the next paint. */
  textOnly: boolean
  /** A row's id became the one it is saved under. */
  renamed?: { from: string; to: string }
  /** Rows another row now contains. */
  removed?: string[]
  /** The reply text the turn is writing now. */
  text?: string
  /** More of the current thought, where only the row's history says it is one (OpenCode 1, ACP). */
  thinking?: string
}

type Session = { sessionId: string; provider?: AgentProvider; providerInstanceId?: string }
type Data = Record<string, unknown>
type Row = { uuid: string; content: ApiMessage['content']; timestamp?: string; results: Map<string, ToolResultBlock> }

const record = (value: unknown): Data => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Data) : {})
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export const LIVE_TOOL_UUID_PREFIX = 'live-tool:'

/** A tool's arguments as they stream. Parsing is of the whole text, so it waits until that has grown by a tenth. */
export function createToolInputReader() {
  let raw = ''
  let read = 0
  let input: Data = {}
  return {
    /** The input so far, or null when nothing new was read. */
    push(delta: string): Data | null {
      raw += delta
      if (raw.length - read < read / 10) return null
      read = raw.length
      const parsed = parseClaudeStreamToolInput(raw)
      if (parsed) input = parsed
      return parsed
    },
    /** Everything received, read now. */
    finish(): Data {
      if (read !== raw.length) {
        read = raw.length
        input = parseClaudeStreamToolInput(raw) ?? input
      }
      return input
    },
  }
}

/** `current` is asked each time: a new session gets its real id during its first turn. */
export function createLiveTurnRows(current: () => Session) {
  const rows = new Map<string, Row>()
  /** Which row holds a tool, so its result can find it. */
  const toolRows = new Map<string, string>()

  const row = (uuid: string, timestamp?: string): Row => {
    let found = rows.get(uuid)
    if (!found) rows.set(uuid, (found = { uuid, content: [], timestamp: timestamp ?? new Date().toISOString(), results: new Map() }))
    return found
  }
  const setContent = (target: Row, content: ApiMessage['content']) => {
    target.content = Array.isArray(content) ? content.filter((block) => block.type !== 'thinking') : content
    if (Array.isArray(target.content)) for (const block of target.content) if (block.type === 'tool_use') toolRows.set(String(block.id), target.uuid)
  }
  const thread = (target: Row): ThreadedMessage[] => {
    const session = current()
    const base = {
      session_id: session.sessionId,
      parent_tool_use_id: null,
      provider: session.provider ?? 'claude',
      providerInstanceId: session.providerInstanceId,
      timestamp: target.timestamp,
    }
    const messages: SessionMessage[] = [{ ...base, type: 'assistant', uuid: target.uuid, message: { role: 'assistant', content: target.content } }]
    if (target.results.size)
      messages.push({ ...base, type: 'user', uuid: `${target.uuid}:results`, message: { role: 'user', content: [...target.results.values()] } })
    return buildThreadedMessages(messages)
  }
  const update = (target: Row, textOnly = false, extra: Partial<LiveTurnUpdate> = {}): LiveTurnUpdate => ({ rows: thread(target), textOnly, ...extra })
  const setResult = (id: string, result: ToolResultBlock): LiveTurnUpdate | null => {
    const target = rows.get(toolRows.get(id) ?? '')
    if (!target) return null
    target.results.set(id, result)
    return update(target)
  }
  const blocksOf = (target: Row): ContentBlock[] =>
    Array.isArray(target.content) ? target.content : target.content ? [{ type: 'text', text: target.content }] : []

  // ── OpenCode: a message is a list of parts, each sent whole at its edges and in pieces between them. ──
  const parts = new Map<string, Map<string, Part>>()
  const openCodeRow = (messageID: string): Row => {
    const target = row(messageID)
    const built = buildAssistantContent([...(parts.get(messageID)?.values() ?? [])])
    setContent(target, built.content)
    target.results = new Map(
      built.syntheticResults.flatMap((message) => ((message.message as ApiMessage).content as ToolResultBlock[]).map((result) => [result.tool_use_id, result])),
    )
    return target
  }
  const openCode = (payload: Data): LiveTurnUpdate | null => {
    const event = record(payload.event)
    const properties = record(event.properties)
    if (event.type === 'message.removed' && typeof properties.messageID === 'string') {
      parts.delete(properties.messageID)
      return rows.delete(properties.messageID) ? { rows: [], textOnly: false, removed: [properties.messageID] } : null
    }
    if (payload.messageRole !== 'assistant') return null
    if (event.type === 'message.updated') {
      const info = record(properties.info)
      const target = row(text(info.id))
      target.timestamp = toIsoTimestamp(record(info.time).created as number | undefined) ?? target.timestamp
      const failure = text(record(record(info.error).data).message)
      if (!failure || blocksOf(target).length) return null
      target.content = `Error: ${failure}`
      return update(target)
    }
    const part = record(properties.part)
    const messageID = text(properties.messageID) || text(part.messageID)
    const partID = text(properties.partID) || text(part.id)
    if (!messageID || !partID) return null
    let held = parts.get(messageID)
    if (!held) parts.set(messageID, (held = new Map()))
    const before = held.get(partID)
    if (event.type === 'message.part.updated') held.set(partID, part as unknown as Part)
    else if (event.type === 'message.part.removed') held.delete(partID)
    else if (event.type === 'message.part.delta') {
      const type = before?.type ?? (properties.field === 'reasoning' ? 'reasoning' : 'text')
      if ((type !== 'text' && type !== 'reasoning') || (properties.field !== 'text' && properties.field !== 'reasoning')) return null
      held.set(partID, {
        ...before,
        id: partID,
        messageID,
        sessionID: current().sessionId,
        type,
        text: text((before as { text?: string } | undefined)?.text) + text(properties.delta),
      } as Part)
    } else return null
    const now = held.get(partID)
    if ((now ?? before)?.type === 'reasoning')
      return event.type === 'message.part.delta' && properties.field === 'text' ? { rows: [], textOnly: true, thinking: text(properties.delta) } : null
    const isText = now?.type === 'text'
    if (isText && !now.text.trim()) return null
    const target = openCodeRow(messageID)
    if (event.type === 'message.part.removed' && !blocksOf(target).length) return { rows: [], textOnly: false, removed: [messageID] }
    return update(target, isText, isText ? { text: now.text } : {})
  }

  // ── Copilot: text arrives by message, arguments by tool, and the finished message replaces both. ──
  const assets = new Map<string, unknown>()
  const inputs = new Map<string, ReturnType<typeof createToolInputReader>>()
  const pendingTool = (id: string, name: string, input: Data): LiveTurnUpdate => {
    const target = row(`${LIVE_TOOL_UUID_PREFIX}${id}`)
    setContent(target, [{ type: 'tool_use', id, name, input }])
    return update(target)
  }
  const copilot = (payload: Data): LiveTurnUpdate | null => {
    const event = record(payload.event)
    const data = record(event.data)
    if (event.type === 'session.binary_asset') assets.set(text(data.assetId), data)
    if (event.agentId) return null
    const toolCallId = text(data.toolCallId)
    switch (event.type) {
      case 'assistant.message_delta': {
        const target = row(text(data.messageId))
        target.content = `${typeof target.content === 'string' ? target.content : ''}${text(data.deltaContent)}`
        return target.content.trim() ? update(target, true, { text: target.content }) : null
      }
      case 'assistant.tool_call_delta': {
        if (!toolCallId || !data.toolName) return null
        const known = toolRows.has(toolCallId)
        if (known && !inputs.has(toolCallId)) return null
        let reader = inputs.get(toolCallId)
        if (!reader) inputs.set(toolCallId, (reader = createToolInputReader()))
        const input = reader.push(text(data.inputDelta))
        return input || !known ? pendingTool(toolCallId, text(data.toolName), input ?? {}) : null
      }
      case 'assistant.message': {
        const target = row(text(data.messageId), text(event.timestamp) || undefined)
        const waiting = ((data.toolRequests ?? []) as { toolCallId: string }[])
          .map((request) => `${LIVE_TOOL_UUID_PREFIX}${request.toolCallId}`)
          .filter((uuid) => rows.has(uuid))
        const drawn = blocksOf(target).length > 0
        setContent(target, assistantMessageContent(event as unknown as Extract<SessionEvent, { type: 'assistant.message' }>))
        for (const uuid of waiting) {
          for (const [id, result] of rows.get(uuid)!.results) target.results.set(id, result)
          rows.delete(uuid)
          inputs.delete(uuid.slice(LIVE_TOOL_UUID_PREFIX.length))
        }
        // The first waiting card becomes this row, so it stays where it was drawn.
        return update(target, false, {
          ...(waiting.length && !drawn ? { renamed: { from: waiting[0]!, to: target.uuid } } : {}),
          ...(waiting.length ? { removed: drawn ? waiting : waiting.slice(1) } : {}),
          ...(text(data.content) ? { text: text(data.content) } : {}),
        })
      }
      case 'tool.execution_start': {
        if (!toolCallId || data.isUserRequested || (toolRows.has(toolCallId) && !inputs.has(toolCallId))) return null
        inputs.delete(toolCallId)
        return pendingTool(toolCallId, text(data.toolName) || text(data.mcpToolName) || 'tool', record(data.arguments))
      }
      case 'tool.execution_complete': {
        const exitCode = record(data.shellExecution).exitCode
        return setResult(toolCallId, {
          type: 'tool_result',
          tool_use_id: toolCallId,
          content: toolResultBlocks(event as unknown as Extract<SessionEvent, { type: 'tool.execution_complete' }>, assets),
          ...(typeof exitCode === 'number' ? { shellExitCode: exitCode } : {}),
          is_error: data.success ? undefined : true,
        })
      }
      default:
        return null
    }
  }

  // ── Pi: a message is known by its start time until it is saved under an entry id. ──
  let piContent: Data[] = []
  let piUuid = ''
  let piTime: number | undefined
  let piInputs = new Map<number, ReturnType<typeof createToolInputReader>>()
  const startPi = (message: Data) => {
    piTime = typeof message.timestamp === 'number' ? message.timestamp : undefined
    piUuid = piLiveMessageUuid(current().sessionId, piTime, rows.size)
    piContent = []
    piInputs = new Map()
  }
  const piRow = (): Row => {
    const target = row(piUuid, piTime ? new Date(piTime).toISOString() : undefined)
    setContent(target, assistantContentToBlocks(piContent.filter((item) => item && (item.type !== 'text' || text(item.text)))))
    return target
  }
  const pi = (payload: Data): LiveTurnUpdate | null => {
    if (payload.type === 'pi_message_saved') {
      const from = piLiveMessageUuid(current().sessionId, payload.timestamp as number, 0)
      const to = piSavedMessageUuid(current().sessionId, text(payload.entryId))
      const target = rows.get(from)
      if (!target || rows.has(to)) return null
      rows.delete(from)
      target.uuid = to
      rows.set(to, target)
      for (const [id, uuid] of toolRows) if (uuid === from) toolRows.set(id, to)
      return { rows: [], textOnly: false, renamed: { from, to } }
    }
    const event = record(payload.event)
    const message = record(event.message)
    const toolCallId = text(event.toolCallId)
    if (event.type === 'tool_execution_end') {
      const result = record(event.result)
      return setResult(toolCallId, {
        type: 'tool_result',
        tool_use_id: toolCallId,
        content: toolResultContentToBlocks((result.content ?? []) as Data[]),
        is_error: event.isError ? true : undefined,
      })
    }
    if (event.type === 'message_end' && message.role === 'toolResult') {
      const id = text(message.toolCallId)
      return setResult(id, {
        type: 'tool_result',
        tool_use_id: id,
        content: toolResultContentToBlocks((message.content ?? []) as Data[]),
        is_error: message.isError ? true : undefined,
      })
    }
    if (event.type === 'message_start' && message.role === 'assistant') {
      startPi(message)
      return null
    }
    if (event.type === 'message_end' && message.role === 'assistant') {
      if (!piUuid || piTime !== message.timestamp) startPi(message)
      piContent = Array.isArray(message.content) ? (message.content as Data[]) : []
      const target = piRow()
      if (!piContent.length && message.errorMessage) target.content = `Error: ${text(message.errorMessage)}`
      return blocksOf(target).length ? update(target) : null
    }
    if (event.type !== 'message_update' || !piUuid) return null
    const part = record(event.assistantMessageEvent)
    const index = part.contentIndex as number
    const held = piContent[index] ?? {}
    if (part.type === 'text_delta' || part.type === 'text_end') {
      const now = part.type === 'text_end' && typeof part.content === 'string' ? part.content : text(held.text) + text(part.delta)
      piContent[index] = { type: 'text', text: now }
      return now.trim() ? update(piRow(), true, { text: now }) : null
    }
    if (part.type === 'toolcall_delta' || part.type === 'toolcall_start') {
      const call = record(part.toolCall)
      let reader = piInputs.get(index)
      if (!reader) piInputs.set(index, (reader = createToolInputReader()))
      const input = reader.push(text(part.delta))
      const id = text(call.id) || text(held.id)
      const name = text(call.name) || text(held.name)
      piContent[index] = { type: 'toolCall', id, name, arguments: input ?? held.arguments ?? {} }
      return id && name && (input || !held.id) ? update(piRow()) : null
    }
    if (part.type === 'toolcall_end' && part.toolCall) {
      piContent[index] = record(part.toolCall)
      return update(piRow())
    }
    return null
  }

  // ── ACP: the runtime already sends transcript rows; a piece of a longer reply says so. ──
  const acp = (payload: Data): LiveTurnUpdate | null => {
    const message = record(payload.message) as unknown as SessionMessage
    const body = record(message.message)
    const content = (Array.isArray(body.content) ? body.content : []) as ContentBlock[]
    if (message.type === 'user') {
      const updates = content.filter((block): block is ToolResultBlock => block.type === 'tool_result').map((result) => setResult(result.tool_use_id, result))
      return updates.reduce<LiveTurnUpdate | null>((all, next) => (next ? { rows: [...(all?.rows ?? []), ...next.rows], textOnly: false } : all), null)
    }
    if (message.type !== 'assistant') return null
    if (content.every((block) => block.type === 'thinking')) {
      const thinking = content.map((block) => (block.type === 'thinking' ? block.thinking : '')).join('')
      return thinking ? { rows: [], textOnly: true, thinking } : null
    }
    const target = row(message.uuid, message.timestamp)
    const first = content[0]!
    const held = blocksOf(target)
    const last = held.at(-1)
    if (payload.append && first.type === 'text' && last?.type === 'text')
      setContent(target, [...held.slice(0, -1), { type: 'text', text: String(last.text) + String(first.text) }])
    else setContent(target, payload.append ? [...held, ...content] : content)
    const grown = blocksOf(target).at(-1)
    if (first.type !== 'text' || grown?.type !== 'text') return update(target)
    return String(grown.text).trim() ? update(target, true, { text: String(grown.text) }) : null
  }

  return {
    apply(payload: unknown): LiveTurnUpdate | null {
      const data = record(payload)
      switch (data.type) {
        case 'opencode_event':
          return openCode(data)
        case 'copilot_event':
          return copilot(data)
        case 'pi_event':
        case 'pi_message_saved':
          return pi(data)
        case 'acp_message':
          return acp(data)
        default:
          return null
      }
    },
  }
}

/** Applies a frame's changes to the live rows. `upsert` replaces a row by id or adds it at the end. */
export function applyLiveTurnUpdate(
  messages: ThreadedMessage[],
  change: LiveTurnUpdate,
  sessionId: string,
  upsert: (messages: ThreadedMessage[], next: ThreadedMessage) => ThreadedMessage[],
): ThreadedMessage[] {
  const { renamed, removed } = change
  let next = messages
  if (renamed && next.some((message) => message.uuid === renamed.from && message.sessionId === sessionId)) {
    next = next.map((message) => (message.uuid === renamed.from && message.sessionId === sessionId ? { ...message, uuid: renamed.to } : message))
  }
  if (removed?.length) {
    const kept = next.filter((message) => !(removed.includes(message.uuid) && message.sessionId === sessionId))
    if (kept.length !== next.length) next = kept
  }
  return change.rows.reduce(upsert, next)
}
