/** @jsxImportSource @opentui/react */
import { useComposerSessionCell } from '../composerSessionCell'
import { useCell, drawn } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import type { ComposerSessions } from '../../../../lib/composerSessions'
import { type WorkspaceContextValue, useWorkspaceState } from '../../workspaceContext'
import { useComposerSessionSelect, useComposerSessionState } from '../../../../lib/composerSessions'
import React, { useRef } from 'react'
import { readComposerQueue } from '../../../../lib/tuiComposerState'
import { type ThreadedMessage } from '../../../../lib/threading'
import { type QueuedComposerSend } from '../types'
import { isQueuedComposerSend } from '../composerInput'
import { useLiveTranscript } from '../../liveTurn'

const hasText = (text: string): boolean => Boolean(text.trim())
const unread = (): boolean => false

export type UseQuestionPickerStateContext = {
  composerSessions: ComposerSessions
  composerOwnerKey: string
  workspaceContext: WorkspaceContextValue
}

export function useQuestionPickerState(ctx: UseQuestionPickerStateContext) {
  const { composerSessions, composerOwnerKey, workspaceContext } = ctx

  // AskUserQuestion picker state (keyed off the active pending permission's id).
  const questionFocusIndexCell = useCell(0),
    setQuestionFocusIndex = questionFocusIndexCell.set
  const questionOptionIndexCell = useCell(0),
    setQuestionOptionIndex = questionOptionIndexCell.set
  const questionSelectionsCell = useCell<Record<number, string[]>>({}),
    setQuestionSelections = questionSelectionsCell.set
  const questionFreeformAnswersCell = useCell<Record<number, string>>({}),
    setQuestionFreeformAnswers = questionFreeformAnswersCell.set
  const questionFreeformEditingCell = useCell(false),
    setQuestionFreeformEditing = questionFreeformEditingCell.set
  const questionPermissionIdRef = useRef<string | null>(null)
  const composerWaitingSeedCell = useComposerSessionCell(composerSessions, composerOwnerKey, 'composerWaitingSeed', ''),
    setComposerWaitingSeed = composerWaitingSeedCell.set
  const composerErrorCell = useComposerSessionCell<string | null>(composerSessions, composerOwnerKey, 'composerError', null),
    setComposerError = composerErrorCell.set
  // Whether there is any, not the text: what a turn streams is drawn from liveTurn.tsx.
  const [hasLiveText, setComposerLiveText] = useComposerSessionSelect<string, boolean>(composerSessions, composerOwnerKey, 'composerLiveText', '', hasText)
  // Reasoning streams on its own dim channel (see liveReasoning render below).
  const [hasLiveReasoning, setComposerLiveReasoning] = useComposerSessionSelect<string, boolean>(
    composerSessions,
    composerOwnerKey,
    'composerLiveReasoning',
    '',
    hasText,
  )
  // Live thinking-token estimate (SDK `thinking_tokens` messages); shown on the
  // THINKING preview header, reset each turn.
  const [, setComposerThinkingTokens] = useComposerSessionSelect<number, boolean>(composerSessions, composerOwnerKey, 'composerThinkingTokens', 0, unread)
  const [liveTranscriptMessages, setLiveTranscriptMessages, liveTranscriptStore] = useLiveTranscript()
  // Output of a Claude local slash command (/context, /usage, …). The CLI
  // persists it as a system row the SDK returns without content, so the
  // transcript re-read can never show it; it is held here — apart from the live
  // overlay the reconcile clears — until that session's next send.
  const [localCommandOutputs, setLocalCommandOutputs] = useDistinctState<ThreadedMessage[]>([])
  // Queued prompts waiting for the active turn to finish (CLI-style FIFO —
  // a single slot here used to silently overwrite the first queued message).
  const [queuedComposerSends, setQueuedComposerSends] = useWorkspaceState<QueuedComposerSend[]>('queuedComposerSends', () =>
    workspaceContext.runtime.values.get('legacyInitialWorkspace') === true ? readComposerQueue(isQueuedComposerSend) : [],
  )
  const queuedComposerSendsRef = useRef<QueuedComposerSend[]>(queuedComposerSends)
  const composerQueueDurableCell = useCell(true),
    setComposerQueueDurable = composerQueueDurableCell.set
  const [runningRegistryReady, setRunningRegistryReady] = useWorkspaceState('runningRegistryReady', false, false)

  return {
    questionFocusIndexCell,
    setQuestionFocusIndex,
    questionOptionIndexCell,
    setQuestionOptionIndex,
    questionSelectionsCell,
    setQuestionSelections,
    questionFreeformAnswersCell,
    setQuestionFreeformAnswers,
    questionFreeformEditingCell,
    setQuestionFreeformEditing,
    questionPermissionIdRef,
    composerWaitingSeedCell,
    setComposerWaitingSeed,
    composerErrorCell,
    setComposerError,
    hasLiveText,
    setComposerLiveText,
    hasLiveReasoning,
    setComposerLiveReasoning,
    setComposerThinkingTokens,
    liveTranscriptMessages,
    setLiveTranscriptMessages,
    liveTranscriptStore,
    localCommandOutputs,
    setLocalCommandOutputs,
    queuedComposerSends,
    setQueuedComposerSends,
    queuedComposerSendsRef,
    composerQueueDurableCell,
    setComposerQueueDurable,
    runningRegistryReady,
    setRunningRegistryReady,
  }
}
