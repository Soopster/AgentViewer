import { createContext, useContext, useMemo, useSyncExternalStore } from 'react'
import type { ComposerSessions } from '../../lib/composerSessions'
import type { ThreadedMessage } from '../../lib/threading'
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
/** The view's own copy of the text, for search, filters and the overview. */
export const liveSettlePace = createTurnBurst(() => 1000)
/** Text is drawn about thirty times a second: a smooth reply, at half a display's frame rate. */
export const LIVE_TEXT_FLUSH_MS = 30

export type LiveRowSource = {
  sessions: ComposerSessions
  ownerKey: string
  showReasoning: boolean
  activeToolCount: number
  sending: boolean
}

type LiveContent = { text: string; reasoning: string; tokens: number }

export function readLiveContent({ sessions, ownerKey }: Pick<LiveRowSource, 'sessions' | 'ownerKey'>): LiveContent {
  return {
    text: sessions.get(ownerKey, 'liveAssistantText', ''),
    reasoning: sessions.get(ownerKey, 'liveReasoningText', ''),
    tokens: sessions.get(ownerKey, 'liveThinkingTokens', 0),
  }
}

export function liveAssistantBlocks(content: LiveContent, source: Pick<LiveRowSource, 'showReasoning' | 'activeToolCount' | 'sending'>): ThreadedMessage['blocks'] {
  const reasoning = content.reasoning.trim()
  const tokens = content.tokens > 0 ? formatLiveThinkingTokens(content.tokens) : null
  return [
    ...(source.showReasoning && reasoning ? [{ type: 'thinking' as const, thinking: reasoning }] : []),
    {
      type: 'text' as const,
      text: content.text.trim()
        || (source.activeToolCount > 0 ? `Using ${source.activeToolCount} tool${source.activeToolCount === 1 ? '' : 's'}…`
          : reasoning ? `Thinking…${tokens ? ` (~${tokens} tokens)` : ''}`
          : source.sending ? `Working…${tokens ? ` (~${tokens} thinking tokens)` : ''}`
          : 'Waiting for saved response…'),
    },
  ]
}

const LIVE_FIELDS = ['liveAssistantText', 'liveReasoningText', 'liveThinkingTokens']
const subscribeNothing = () => () => {}

/** The row as it should be drawn now. Only the live reply's row has anything to subscribe to. */
export function useLiveRow(row: TimelineRow): TimelineRow {
  const { live } = row
  const reader = useMemo(() => {
    if (!live) return { subscribe: subscribeNothing, read: () => row }
    let last: LiveContent | undefined
    let drawn = row
    return {
      subscribe: (listener: () => void) => {
        const stops = LIVE_FIELDS.map(name => live.sessions.subscribe(live.ownerKey, name, listener))
        return () => { for (const stop of stops) stop() }
      },
      read: () => {
        const next = readLiveContent(live)
        if (last && last.text === next.text && last.reasoning === next.reasoning && last.tokens === next.tokens) return drawn
        last = next
        return drawn = { ...row, message: { ...row.message, blocks: liveAssistantBlocks(next, live) } }
      },
    }
  }, [live, row])
  return useSyncExternalStore(reader.subscribe, reader.read, reader.read)
}

/** Whose subagents the cards below belong to; the text itself never goes through context. */
export const LiveSubagentSourceContext = createContext<Pick<LiveRowSource, 'sessions' | 'ownerKey'> | null>(null)

/** One subagent's streamed text. A sibling's text does not render this card. */
export function useLiveSubagentText(toolUseId: string): string {
  const source = useContext(LiveSubagentSourceContext)
  const read = () => source?.sessions.get<Record<string, string>>(source.ownerKey, 'liveSubagentText', {})[toolUseId] ?? ''
  const subscribe = useMemo(
    () => source ? (listener: () => void) => source.sessions.subscribe(source.ownerKey, 'liveSubagentText', listener) : subscribeNothing,
    [source],
  )
  return useSyncExternalStore(subscribe, read, read)
}
