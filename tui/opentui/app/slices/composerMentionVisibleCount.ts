/** @jsxImportSource @opentui/react */
import { useDerived, type Cell, type ReadableCell, useDerivedCell } from '../../cell'
import type { ComposerSlashMenu } from './composerWaitingStatusSeed'
import { useMemo } from 'react'
import { type SendState } from '../../../../lib/types'
import { type RewindCandidate } from '../../rewindTargets'
import { type SlashCommandSuggestion } from '../../../../lib/slashCommands'
import { type ComposerDraftSnapshot, type TuiLiveToolActivity, type TuiMentionResult } from '../types'

export type UseComposerMentionVisibleCountGroupContext = {
  composerMentionResultsCell: Cell<TuiMentionResult[]>
  composerSlashCell: ReadableCell<ComposerSlashMenu>
  sentHistoryCell: ReadableCell<ComposerDraftSnapshot[]>
  composerStashCell: Cell<ComposerDraftSnapshot[]>
  composerRewindItemsCell: Cell<RewindCandidate[] | null>
  presentationHidesComposer: boolean
  composerWindowOpen: boolean
  composerActive: boolean
  composerMentionCell: Cell<{ start: number; query: string } | null>
  composerHistoryOpenCell: Cell<boolean>
  composerStashOpenCell: Cell<boolean>
  speakingSubagentIds: string
  liveToolActivitiesCell: Cell<TuiLiveToolActivity[]>
  composerActivitySessionKey: string | null
  selectedSessionIdentity: string | null
  composerSendState: SendState
}

export function useComposerMentionVisibleCountGroup(ctx: UseComposerMentionVisibleCountGroupContext) {
  const {
    composerMentionResultsCell,
    composerSlashCell,
    sentHistoryCell,
    composerStashCell,
    composerRewindItemsCell,
    presentationHidesComposer,
    composerWindowOpen,
    composerActive,
    composerMentionCell,
    composerHistoryOpenCell,
    composerStashOpenCell,
    speakingSubagentIds,
    liveToolActivitiesCell,
    composerActivitySessionKey,
    selectedSessionIdentity,
    composerSendState,
  } = ctx

  /** Rows the open list takes. What is in it, and which entry is lit, is the list's own to draw. */
  const composerListRows = useDerived(
    [
      composerMentionCell,
      composerMentionResultsCell,
      composerSlashCell,
      composerHistoryOpenCell,
      composerStashOpenCell,
      composerStashCell,
      composerRewindItemsCell,
      sentHistoryCell,
    ],
    () => {
      if (!composerActive) return 0
      const rows = (count: number, most: number) => (count > 0 ? Math.min(count, most) + 3 : 0)
      const mention = composerMentionCell.get(),
        history = composerHistoryOpenCell.get(),
        stash = composerStashOpenCell.get()
      return (
        (mention ? rows(composerMentionResultsCell.get().length, 5) : 0) ||
        (!mention && !history && !stash && rows(composerSlashCell.get().commands.length, 5)) ||
        (!mention && history && rows(sentHistoryCell.get().length, 6)) ||
        (!mention && stash && rows(composerStashCell.get().length, 6)) ||
        rows(composerRewindItemsCell.get()?.length ?? 0, 6)
      )
    },
  )
  const composerPopoverHeight = presentationHidesComposer || composerWindowOpen ? 0 : composerListRows
  // Status indicators (requesting spinner, subagent tail, live-prompt
  // suggestion, composer status, auto-targeting note) render as siblings
  // *between* the scrollbox and the composer. They each take fixed rows when
  // visible — we must subtract them from mainContentHeight so the transcript
  // shrinks instead of pushing the composer off-screen.
  const hasSubagentTail = speakingSubagentIds.length > 0
  const activeRunningToolCountCell = useDerivedCell(
    [liveToolActivitiesCell],
    () => liveToolActivitiesCell.get().reduce((n, a) => (a.status === 'running' ? n + 1 : n), 0),
    [],
  )
  const composerActivityVisible = Boolean(composerActivitySessionKey && selectedSessionIdentity === composerActivitySessionKey)
  const visibleComposerSending = composerActivityVisible && composerSendState === 'sending'

  return {
    composerListRows,
    composerPopoverHeight,
    hasSubagentTail,
    activeRunningToolCountCell,
    composerActivityVisible,
    visibleComposerSending,
  }
}
