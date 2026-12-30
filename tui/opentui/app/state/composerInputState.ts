/** @jsxImportSource @opentui/react */
import { useComposerSessionCell } from '../composerSessionCell'
import { useDistinctState } from '../../useDistinctState'
import { useCell } from '../../cell'
import type { ComposerSessions } from '../../../../lib/composerSessions'
import { useComposerSessionState } from '../../../../lib/composerSessions'
import React, { useRef } from 'react'
import { useWorkspaceState } from '../../workspaceContext'
import { type SendAttachment, type SessionComposerAgentOption } from '../../../../lib/types'
import { type ComposerPromptPart, type TuiMentionResult } from '../types'

export type UseComposerInputStateContext = {
  composerSessions: ComposerSessions
  composerOwnerKey: string
}

export function useComposerInputState(ctx: UseComposerInputStateContext) {
  const { composerSessions, composerOwnerKey } = ctx

  const composerDraftStorageKeyRef = useRef<string | null>(null)
  const composerLiveTodosCell = useComposerSessionCell<import('../../../../lib/taskRegistry').OpenCodeTodo[]>(
      composerSessions,
      composerOwnerKey,
      'composerLiveTodos',
      [],
    ),
    setComposerLiveTodos = composerLiveTodosCell.set
  const composerMentionCell = useCell<{ start: number; query: string } | null>(null),
    setComposerMention = composerMentionCell.set
  const composerMentionResultsCell = useCell<TuiMentionResult[]>([]),
    setComposerMentionResults = composerMentionResultsCell.set
  const composerAgentOptionsCell = useCell<SessionComposerAgentOption[]>([]),
    setComposerAgentOptions = composerAgentOptionsCell.set
  const composerMentionAgentsCell = useCell<SessionComposerAgentOption[]>([]),
    setComposerMentionAgents = composerMentionAgentsCell.set
  const composerMentionIndex = useCell(0),
    setComposerMentionIndex = composerMentionIndex.set
  const composerMentionDismissedStartCell = useCell<number | null>(null),
    setComposerMentionDismissedStart = composerMentionDismissedStartCell.set
  const [composerMentionAttachments, setComposerMentionAttachments] = useWorkspaceState<SendAttachment[]>('composerMentionAttachments', [])
  const [composerPromptParts, setComposerPromptParts] = useWorkspaceState<ComposerPromptPart[]>('composerPromptParts', [])
  const composerMentionAttachmentsRef = useRef<SendAttachment[]>([])
  const composerPromptPartsRef = useRef<ComposerPromptPart[]>([])

  return {
    composerDraftStorageKeyRef,
    composerLiveTodosCell,
    setComposerLiveTodos,
    composerMentionCell,
    setComposerMention,
    composerMentionResultsCell,
    setComposerMentionResults,
    composerAgentOptionsCell,
    setComposerAgentOptions,
    composerMentionAgentsCell,
    setComposerMentionAgents,
    composerMentionIndex,
    setComposerMentionIndex,
    composerMentionDismissedStartCell,
    setComposerMentionDismissedStart,
    composerMentionAttachments,
    setComposerMentionAttachments,
    composerPromptParts,
    setComposerPromptParts,
    composerMentionAttachmentsRef,
    composerPromptPartsRef,
  }
}
