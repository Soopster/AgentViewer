import {
  applyClaudeLiveToolResults,
  extractClaudeStreamToolInputDelta,
  extractClaudeStreamToolResults,
  extractClaudeStreamToolUse,
  normalizeClaudeStreamThreadedMessage,
} from './claudeMapper'
import { normalizeCodexStreamThreadedMessage } from './codexMapper'
import { extractStreamingAssistantText, extractStreamingReasoningText, shouldReplaceLiveAssistantText } from './composerStream'
import { upsertComposerMessage } from './composerTranscript'
import {
  appendCodexLiveToolOutput,
  bindClaudeLiveRows,
  CLAUDE_LIVE_ASSISTANT_UUID_PREFIX,
  CODEX_LIVE_ASSISTANT_UUID,
  codexLiveTextUuid,
  extractCodexVisibleAssistantText,
  makeLiveAssistantTextMessage,
  shouldReplaceCodexVisibleAssistantText,
  streamEventIndex,
  updateLiveToolThreadInput,
} from './liveStreamRows'
import { hasLiveTurnRows } from './liveTurnProviders'
import { applyLiveTurnUpdate, createLiveTurnRows, createToolInputReader, LIVE_TOOL_UUID_PREFIX } from './liveTurnRows'
import { sessionIdentityKey } from './sessionIdentity'
import type { ThreadedMessage } from './threading'
import type { Session } from './types'

export const LIVE_THINKING_UUID_PREFIX = 'live-thinking:'
const LIVE_BASH_UUID = 'live-bash'

/** What a frame did: added or changed rows, only lengthened the reply or the thought being written, or nothing to show. */
export type LiveFeedChange = 'rows' | 'text' | 'thinking' | null

/**
 * One running turn as the transcript will show it, for any provider: replies, thinking and tool calls
 * in the order they happened. `current` is asked each time, because a new session gets its real id
 * during its first turn.
 */
export function createLiveTurnFeed(current: () => Session) {
  const { provider = 'claude' } = current()
  const native = hasLiveTurnRows(provider) ? createLiveTurnRows(current) : null
  let rows: ThreadedMessage[] = []
  let thought = ''
  let thoughts = 0
  let bash = ''
  /** The reply being written, by the row it is drawn in. */
  const replies = new Map<string, string>()
  const tools = new Map<number, { id: string; input: ReturnType<typeof createToolInputReader> }>()

  /** Thinking is over once anything follows it, and keeps its place above that. */
  const closeThought = () => {
    if (thought.trim() && provider !== 'codex') {
      const session = current()
      rows = [
        ...rows,
        {
          role: 'assistant',
          uuid: `${LIVE_THINKING_UUID_PREFIX}${thoughts++}`,
          sessionId: session.sessionId,
          provider,
          providerInstanceId: session.providerInstanceId,
          blocks: [{ type: 'thinking', thinking: thought.trim() }],
        },
      ]
    }
    thought = ''
  }
  const put = (message: ThreadedMessage) => {
    rows = upsertComposerMessage(rows, { ...message, providerInstanceId: current().providerInstanceId })
  }
  const write = (uuid: string, delta: string, replace: boolean): LiveFeedChange => {
    const reply = replace ? delta : (replies.get(uuid) ?? '') + delta
    replies.set(uuid, reply)
    if (!reply.trim()) return null
    const known = rows.at(-1)?.uuid === uuid && !thought
    closeThought()
    put(makeLiveAssistantTextMessage(current(), reply, uuid))
    return known ? 'text' : 'rows'
  }
  const showBash = (command: string, stdout: string, stderr = '') => {
    put({
      role: 'user',
      uuid: LIVE_BASH_UUID,
      sessionId: current().sessionId,
      provider,
      blocks: [
        { type: 'bash_input', command },
        { type: 'bash_output', stdout: stdout.trim(), stderr: stderr.trim() },
      ],
    })
  }

  const claude = (payload: Record<string, unknown>): LiveFeedChange => {
    const before = rows
    const toolUse = extractClaudeStreamToolUse(payload)
    if (toolUse) {
      closeThought()
      const index = streamEventIndex(payload, 'content_block_start')
      if (index != null) tools.set(index, { id: toolUse.id, input: createToolInputReader() })
      put({
        role: 'assistant',
        uuid: `${LIVE_TOOL_UUID_PREFIX}${toolUse.id}`,
        timestamp: new Date().toISOString(),
        sessionId: current().sessionId,
        provider,
        blocks: [{ type: 'tool_thread', toolUse, result: null }],
      })
    }
    const piece = extractClaudeStreamToolInputDelta(payload)
    const tool = piece && tools.get(piece.index)
    const input = tool?.input.push(piece!.partialJson)
    if (tool && input) rows = updateLiveToolThreadInput(rows, tool.id, input)
    // The call has been written, not run: its card waits for the result.
    const stopped = streamEventIndex(payload, 'content_block_stop')
    if (stopped != null) {
      const done = tools.get(stopped)
      const whole = done?.input.finish()
      if (done && whole && Object.keys(whole).length > 0) rows = updateLiveToolThreadInput(rows, done.id, whole)
      tools.delete(stopped)
    }
    rows = applyClaudeLiveToolResults(rows, extractClaudeStreamToolResults(payload))
    if (payload.type === 'assistant') {
      const content = (payload.message as { content?: { type?: string }[] } | undefined)?.content
      if (Array.isArray(content) && content.some((block) => block?.type !== 'thinking' && block?.type !== 'redacted_thinking')) closeThought()
      rows = bindClaudeLiveRows(rows, payload, sessionIdentityKey(current()), current())
      // The block is finished. Block indexes start again with the next model message, whose text must not continue this one.
      replies.clear()
      return rows === before ? null : 'rows'
    }
    const notice = normalizeClaudeStreamThreadedMessage(payload)
    if (notice) put(notice)
    const index = streamEventIndex(payload, 'content_block_delta')
    const delta = index == null ? null : extractStreamingAssistantText(payload)
    if (delta) return write(`${CLAUDE_LIVE_ASSISTANT_UUID_PREFIX}${index}`, delta, false)
    return rows === before ? null : 'rows'
  }

  const codex = (payload: Record<string, unknown>): LiveFeedChange => {
    const before = rows
    rows = appendCodexLiveToolOutput(rows, payload, current())
    const itemType = payload.type === 'codex_item_completed' ? (payload.item as { type?: string } | undefined)?.type : undefined
    const finishedText = itemType === 'agentMessage' || itemType === 'plan'
    // Text with no item of its own (a plan outline, a voice transcript) is superseded by the next reply.
    if (finishedText && rows.some((row) => row.uuid === CODEX_LIVE_ASSISTANT_UUID)) rows = rows.filter((row) => row.uuid !== CODEX_LIVE_ASSISTANT_UUID)
    // A finished item has the id its text streamed under, so it takes that row's place.
    const item = normalizeCodexStreamThreadedMessage(payload, current().sessionId)
    if (item) put(item)
    const text = finishedText ? null : extractCodexVisibleAssistantText(payload)
    if (text) return write(codexLiveTextUuid(payload), text, shouldReplaceCodexVisibleAssistantText(payload))
    return rows === before ? null : 'rows'
  }

  return {
    get rows() {
      return rows
    },
    /** The thought being written, until something follows it. */
    get thought() {
      return thought
    },
    /** The reply being written, or the last one written. */
    get reply() {
      return rows.at(-1)
    },
    showBash,
    retract(uuids: ReadonlySet<unknown>) {
      rows = rows.filter((row) => !uuids.has(row.uuid) && !row.uuid.startsWith(CLAUDE_LIVE_ASSISTANT_UUID_PREFIX))
      replies.clear()
    },
    apply(value: unknown): LiveFeedChange {
      if (!value || typeof value !== 'object') return null
      const payload = value as Record<string, unknown>
      // A sub-agent's frames belong to its own transcript. Its blocks count from zero too, so they
      // would otherwise be written into the main reply's rows.
      if ((payload.type === 'stream_event' || payload.type === 'assistant' || payload.type === 'user') && payload.parent_tool_use_id) return null
      const change = native?.apply(payload)
      const thinking = change?.thinking ?? extractStreamingReasoningText(payload)
      if (thinking) {
        thought += thinking
        return 'thinking'
      }
      if (payload.type === 'pi_bash_delta') {
        bash += typeof payload.delta === 'string' ? payload.delta : ''
        showBash(typeof payload.command === 'string' ? payload.command : '', bash)
        return 'rows'
      }
      if (provider === 'claude') return claude(payload)
      if (provider === 'codex') return codex(payload)
      if (native) {
        if (!change) return null
        const known = change.textOnly && !thought && change.rows.every((row) => rows.at(-1)?.uuid === row.uuid)
        if (change.rows.length) closeThought()
        rows = applyLiveTurnUpdate(rows, change, current().sessionId, upsertComposerMessage)
        return known ? 'text' : 'rows'
      }
      const delta = extractStreamingAssistantText(payload)
      return delta ? write(`live-${provider}-assistant`, delta, shouldReplaceLiveAssistantText(payload)) : null
    },
  }
}
