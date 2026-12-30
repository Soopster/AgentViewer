import { createContext, useContext, useMemo, useSyncExternalStore } from 'react'
import type { ComposerSessions } from '../../lib/composerSessions'
import { stripToolCallBlocks, type ThreadedMessage } from '../../lib/threading'
import { revealedMessage, type StreamReveal } from '../../lib/liveReveal'
import { createTurnBurst } from '../../lib/turnBurst'
import { formatLiveThinkingTokens } from './liveHelpers'
import type { TimelineRow } from './types'

/**
 * What a running turn is saying, kept out of the message view's own state.
 *
 * The view renders the composer, the toolbars and the whole timeline, so text held there renders all
 * of it for every flush. The view holds the shape of a turn (is there text yet, which tools run), and
 * only the row and the agent cards drawing the text subscribe to it.
 */

/** Tool calls reach the view at most this often while others are arriving. */
export const liveToolPace = createTurnBurst(() => 48)
/** The view's own copy of a thought. */
export const liveSettlePace = createTurnBurst(() => 1000)
/** Text is drawn about thirty times a second: a smooth reply, at half a display's frame rate. */
export const LIVE_TEXT_FLUSH_MS = 30

/** The id of the row that says what the turn is doing. */
export const LIVE_STATUS_UUID = 'live-assistant'

export type LiveRowSource = {
  sessions: ComposerSessions
  ownerKey: string
  showReasoning: boolean
  showTools: boolean
  activeToolCount: number
  sending: boolean
  /** The view's Reply reveal, while the turn runs. The row's own `message` is always the whole text. */
  reveal: StreamReveal
}

type LiveContent = { reasoning: string; tokens: number }

export function readLiveContent({ sessions, ownerKey }: Pick<LiveRowSource, 'sessions' | 'ownerKey'>): LiveContent {
  return {
    reasoning: sessions.get(ownerKey, 'liveReasoningText', ''),
    tokens: sessions.get(ownerKey, 'liveThinkingTokens', 0),
  }
}

/** The turn's last row while nothing is being written: the current thought, or what the turn is waiting for. */
export function liveAssistantBlocks(
  content: LiveContent,
  source: Pick<LiveRowSource, 'showReasoning' | 'activeToolCount' | 'sending'>,
): ThreadedMessage['blocks'] {
  const reasoning = content.reasoning.trim()
  const tokens = content.tokens > 0 ? formatLiveThinkingTokens(content.tokens) : null
  return [
    ...(source.showReasoning && reasoning ? [{ type: 'thinking' as const, thinking: reasoning }] : []),
    {
      type: 'text' as const,
      text:
        source.activeToolCount > 0
          ? `Using ${source.activeToolCount} tool${source.activeToolCount === 1 ? '' : 's'}…`
          : reasoning
            ? `Thinking…${tokens ? ` (~${tokens} tokens)` : ''}`
            : source.sending
              ? `Working…${tokens ? ` (~${tokens} thinking tokens)` : ''}`
              : 'Waiting for saved response…',
    },
  ]
}

const LIVE_FIELDS = ['liveReasoningText', 'liveThinkingTokens']
const REPLY_FIELDS = ['liveReply']
const subscribeNothing = () => () => {}

/** The row as it should be drawn now. Only the row being written and the status row have anything to subscribe to. */
export function useLiveRow(row: TimelineRow): TimelineRow {
  const { live } = row
  const reader = useMemo(() => {
    if (!live) return { subscribe: subscribeNothing, read: () => row }
    const status = row.message.uuid === LIVE_STATUS_UUID
    let last: LiveContent | ThreadedMessage | undefined
    let drawn = status ? row : { ...row, message: revealedMessage(row.message, live.reveal) }
    return {
      subscribe: (listener: () => void) => {
        const stops = (status ? LIVE_FIELDS : REPLY_FIELDS).map((name) => live.sessions.subscribe(live.ownerKey, name, listener))
        return () => {
          for (const stop of stops) stop()
        }
      },
      read: () => {
        if (status) {
          const next = readLiveContent(live)
          const before = last as LiveContent | undefined
          if (before && before.reasoning === next.reasoning && before.tokens === next.tokens) return drawn
          last = next
          return (drawn = { ...row, message: { ...row.message, blocks: liveAssistantBlocks(next, live) } })
        }
        const reply = live.sessions.get<ThreadedMessage | null>(live.ownerKey, 'liveReply', null)
        if (!reply || reply === last || reply.uuid !== row.message.uuid || !isLonger(reply, row.message)) return drawn
        last = reply
        const message = revealedMessage(live.showTools ? reply : (stripToolCallBlocks([reply])[0] ?? row.message), live.reveal)
        // Held text arriving draws nothing.
        if (live.reveal !== 'live' && written(message) === written(drawn.message) && message.blocks.length === drawn.message.blocks.length) return drawn
        return (drawn = { ...row, message })
      },
    }
  }, [live, row])
  return useSyncExternalStore(reader.subscribe, reader.read, reader.read)
}

const written = (message: ThreadedMessage) => message.blocks.reduce((size, block) => size + (block.type === 'text' ? block.text.length : 0), 0)
/** The view's own copy can be the newer one: it gets a finished row at once, the row's text within a frame or two. */
const isLonger = (reply: ThreadedMessage, shown: ThreadedMessage) => written(reply) > written(shown)

/** Whose subagents the cards below belong to; the text itself never goes through context. */
export const LiveSubagentSourceContext = createContext<Pick<LiveRowSource, 'sessions' | 'ownerKey'> | null>(null)

/** One subagent's streamed text. A sibling's text does not render this card. */
export function useLiveSubagentText(toolUseId: string): string {
  const source = useContext(LiveSubagentSourceContext)
  const read = () => source?.sessions.get<Record<string, string>>(source.ownerKey, 'liveSubagentText', {})[toolUseId] ?? ''
  const subscribe = useMemo(
    () => (source ? (listener: () => void) => source.sessions.subscribe(source.ownerKey, 'liveSubagentText', listener) : subscribeNothing),
    [source],
  )
  return useSyncExternalStore(subscribe, read, read)
}
