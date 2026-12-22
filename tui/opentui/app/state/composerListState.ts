import { useDistinctState } from '../../useDistinctState'
import type { ComposerSessions } from '../../../../lib/composerSessions'
/** @jsxImportSource @opentui/react */
import { useComposerSessionState } from '../../../../lib/composerSessions'
import React, {  } from 'react'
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
  const {
    composerSessions, composerOwnerKey,
  } = ctx

  // Shelved drafts survive a restart: the whole point of stashing a prompt is
  // that you are not ready to send it, and "not ready" outlives one session.
  const [composerStash, setComposerStash] = useDistinctState<ComposerDraftSnapshot[]>(() =>
    readComposerStash(isComposerDraftSnapshot))
  const [composerStashOpen, setComposerStashOpen] = useDistinctState(false)
  // /rewind's prompt picker: the prompts it lists are frozen when it opens.
  const [composerRewindItems, setComposerRewindItems] = useDistinctState<RewindCandidate[] | null>(null)
  const [composerRewindIndex, setComposerRewindIndex] = useDistinctState(0)
  const [composerStashIndex, setComposerStashIndex] = useDistinctState(0)
  const [composerSlashIndex, setComposerSlashIndex] = useDistinctState(0)
  const [composerSlashDismissed, setComposerSlashDismissed] = useDistinctState(false)
  const [composerHistoryOpen, setComposerHistoryOpen] = useDistinctState(false)
  const [composerHistoryIndex, setComposerHistoryIndex] = useDistinctState(0)
  const [composerLiveSlashCommands, setComposerLiveSlashCommands] = useComposerSessionState<SlashCommandSuggestion[]>(composerSessions, composerOwnerKey, 'composerLiveSlashCommands', [])
  const [composerSendState, setComposerSendState] = useComposerSessionState<SendState>(composerSessions, composerOwnerKey, 'composerSendState', 'idle')
  // Transient stream UI belongs to the session that started the turn, not the
  // tab selected later. Keep the owner through persisted-transcript reconcile
  // so the final syncing spinner cannot jump across tabs either.
  const [composerActivitySessionKey, setComposerActivitySessionKey] = useComposerSessionState<string | null>(composerSessions, composerOwnerKey, 'composerActivitySessionKey', null)
  const [composerSendStartedAt, setComposerSendStartedAt] = useComposerSessionState<number | null>(composerSessions, composerOwnerKey, 'composerSendStartedAt', null)
  const [interruptPressActive, setInterruptPressActive] = useComposerSessionState(composerSessions, composerOwnerKey, 'interruptPressActive', false)
  const [backgroundingTasks, setBackgroundingTasks] = useDistinctState(false)

  return {
    composerStash, setComposerStash, composerStashOpen, setComposerStashOpen, composerRewindItems,
    setComposerRewindItems, composerRewindIndex, setComposerRewindIndex, composerStashIndex,
    setComposerStashIndex, composerSlashIndex, setComposerSlashIndex, composerSlashDismissed,
    setComposerSlashDismissed, composerHistoryOpen, setComposerHistoryOpen, composerHistoryIndex,
    setComposerHistoryIndex, composerLiveSlashCommands, setComposerLiveSlashCommands,
    composerSendState, setComposerSendState, composerActivitySessionKey,
    setComposerActivitySessionKey, composerSendStartedAt, setComposerSendStartedAt,
    interruptPressActive, setInterruptPressActive, backgroundingTasks, setBackgroundingTasks,
  }
}
