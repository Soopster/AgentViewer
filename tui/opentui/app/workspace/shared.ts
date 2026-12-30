// Small things more than one section uses.
import { SpacesController } from '../../spacesStore'
import { type ComposerHistoryScope } from '../../../../lib/tuiComposerState'
import type { Session } from '../../../../lib/types'
import { type ComposerDraftSnapshot } from '../types'
import { sessionKey } from '../sessionList'

export const NO_SESSIONS: Session[] = []

/** What a workspace has open: its tabs and the transcript it shows. A visited one's runtime is newer than what was saved of it. */
export function workspaceOpenSessions(runtime: ReturnType<SpacesController['runtime']>): Session[] {
  const tabs = runtime.get<Session[]>('openTabSessions', [], true)
  const shown = runtime.values.get('readerSession') as Session | null | undefined
  return (shown && sessionKey(shown) === runtime.values.get('selectedSessionKey') ? [...tabs, shown] : tabs).filter(session => !session.isPending)
}

/** What to do with a session once it is on screen. */
export type SessionArrival = { messageUuid?: string; next?: { draft: string } | { command: string } }
/** A session being shown in the workspace that has it open; that workspace takes it once shown. */
export const pendingOverviewOpen: { current: ({ workspaceId: string; session: Session } & SessionArrival) | null } = { current: null }

export function scopeComposerHistory(
  all: ComposerDraftSnapshot[],
  scope: ComposerHistoryScope,
  targetKey: string | null,
  transcriptPrompts: string[] | null,
): { entries: ComposerDraftSnapshot[]; label: string } {
  if (scope === 'all') return { entries: all, label: 'all sessions · ⌃S this session' }
  const toAll = '⌃S all sessions'
  if (!targetKey) return { entries: all, label: `no session selected, showing all · ${toAll}` }
  // The transcript's prompts, oldest first, then anything recorded for this
  // session that the transcript does not show yet (a turn still persisting).
  // A recorded entry keeps its attachments, so it wins over the transcript's
  // copy of the same text.
  const recorded = all.filter((entry) => entry.sessionKey === targetKey)
  const recordedByText = new Map(recorded.map((entry) => [entry.text, entry]))
  const fromTranscript = (transcriptPrompts ?? []).map((text) => (
    recordedByText.get(text) ?? { text, attachments: [], promptParts: [], sessionKey: targetKey }
  ))
  const shown = new Set(transcriptPrompts ?? [])
  const entries = [...fromTranscript, ...recorded.filter((entry) => !shown.has(entry.text))]
  if (entries.length === 0) return { entries: all, label: `no prompts in this session yet, showing all · ${toAll}` }
  return { entries, label: `this session · ${toAll}` }
}
