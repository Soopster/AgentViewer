/** @jsxImportSource @opentui/react */
import { useComposerSessionCell } from '../composerSessionCell'
import { useDistinctState } from '../../useDistinctState'
import { useCell } from '../../cell'
import type { ComposerSessions } from '../../../../lib/composerSessions'
import { useComposerSessionState } from '../../../../lib/composerSessions'
import React from 'react'
import { readComposerStash } from '../../../../lib/tuiComposerState'
import { type SendState } from '../../../../lib/types'
import { type RewindCandidate } from '../../rewindTargets'
import { type SlashCommandSuggestion } from '../../../../lib/slashCommands'
import { type ComposerDraftSnapshot } from '../types'
import { isComposerDraftSnapshot } from '../composerInput'

export type UseComposerListStateContext = {
  composerSessions: ComposerSessions
  composerOwnerKey: string
}

export function useComposerListState(ctx: UseComposerListStateContext) {
  const { composerSessions, composerOwnerKey } = ctx

  // Shelved drafts survive a restart: the whole point of stashing a prompt is
  // that you are not ready to send it, and "not ready" outlives one session.
  const composerStashCell = useCell<ComposerDraftSnapshot[]>(() => readComposerStash(isComposerDraftSnapshot)),
    setComposerStash = composerStashCell.set
  const composerStashOpenCell = useCell(false),
    setComposerStashOpen = composerStashOpenCell.set
  // /rewind's prompt picker: the prompts it lists are frozen when it opens.
  const composerRewindItemsCell = useCell<RewindCandidate[] | null>(null),
    setComposerRewindItems = composerRewindItemsCell.set
  const composerRewindIndex = useCell(0),
    setComposerRewindIndex = composerRewindIndex.set
  const composerStashIndex = useCell(0),
    setComposerStashIndex = composerStashIndex.set
  const composerSlashIndex = useCell(0),
    setComposerSlashIndex = composerSlashIndex.set
  const composerSlashDismissedCell = useCell(false),
    setComposerSlashDismissed = composerSlashDismissedCell.set
  const composerHistoryOpenCell = useCell(false),
    setComposerHistoryOpen = composerHistoryOpenCell.set
  const composerHistoryIndex = useCell(0),
    setComposerHistoryIndex = composerHistoryIndex.set
  const composerLiveSlashCommandsCell = useComposerSessionCell<SlashCommandSuggestion[]>(composerSessions, composerOwnerKey, 'composerLiveSlashCommands', []),
    setComposerLiveSlashCommands = composerLiveSlashCommandsCell.set
  const [composerSendState, setComposerSendState] = useComposerSessionState<SendState>(composerSessions, composerOwnerKey, 'composerSendState', 'idle')
  // Transient stream UI belongs to the session that started the turn, not the
  // tab selected later. Keep the owner through persisted-transcript reconcile
  // so the final syncing spinner cannot jump across tabs either.
  const [composerActivitySessionKey, setComposerActivitySessionKey] = useComposerSessionState<string | null>(
    composerSessions,
    composerOwnerKey,
    'composerActivitySessionKey',
    null,
  )
  const [composerSendStartedAt, setComposerSendStartedAt] = useComposerSessionState<number | null>(
    composerSessions,
    composerOwnerKey,
    'composerSendStartedAt',
    null,
  )
  const interruptPressActiveCell = useComposerSessionCell(composerSessions, composerOwnerKey, 'interruptPressActive', false),
    setInterruptPressActive = interruptPressActiveCell.set
  const backgroundingTasksCell = useCell(false),
    setBackgroundingTasks = backgroundingTasksCell.set

  return {
    composerStashCell,
    setComposerStash,
    composerStashOpenCell,
    setComposerStashOpen,
    composerRewindItemsCell,
    setComposerRewindItems,
    composerRewindIndex,
    setComposerRewindIndex,
    composerStashIndex,
    setComposerStashIndex,
    composerSlashIndex,
    setComposerSlashIndex,
    composerSlashDismissedCell,
    setComposerSlashDismissed,
    composerHistoryOpenCell,
    setComposerHistoryOpen,
    composerHistoryIndex,
    setComposerHistoryIndex,
    composerLiveSlashCommandsCell,
    setComposerLiveSlashCommands,
    composerSendState,
    setComposerSendState,
    composerActivitySessionKey,
    setComposerActivitySessionKey,
    composerSendStartedAt,
    setComposerSendStartedAt,
    interruptPressActiveCell,
    setInterruptPressActive,
    backgroundingTasksCell,
    setBackgroundingTasks,
  }
}
