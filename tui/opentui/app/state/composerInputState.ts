import { useDistinctState } from '../../useDistinctState'
import type { ComposerSessions } from '../../../../lib/composerSessions'
/** @jsxImportSource @opentui/react */
import { useComposerSessionState } from '../../../../lib/composerSessions'
import React, { useRef,  } from 'react'
import { useWorkspaceState } from '../../workspaceContext'
import { type SendAttachment, type SessionComposerAgentOption } from '../../../../lib/types'
import { type ComposerPromptPart, type TuiMentionResult } from '../types'

export type UseComposerInputStateContext = {
  composerSessions: ComposerSessions
  composerOwnerKey: string
}

export function useComposerInputState(ctx: UseComposerInputStateContext) {
  const {
    composerSessions, composerOwnerKey,
  } = ctx

  const composerDraftStorageKeyRef = useRef<string | null>(null)
  const [composerLiveTodos, setComposerLiveTodos] = useComposerSessionState<import('../../../../lib/taskRegistry').OpenCodeTodo[]>(composerSessions, composerOwnerKey, 'composerLiveTodos', [])
  const [composerMention, setComposerMention] = useDistinctState<{ start: number; query: string } | null>(null)
  const [composerMentionResults, setComposerMentionResults] = useDistinctState<TuiMentionResult[]>([])
  const [composerAgentOptions, setComposerAgentOptions] = useDistinctState<SessionComposerAgentOption[]>([])
  const [composerMentionAgents, setComposerMentionAgents] = useDistinctState<SessionComposerAgentOption[]>([])
  const [composerMentionIndex, setComposerMentionIndex] = useDistinctState(0)
  const [composerMentionDismissedStart, setComposerMentionDismissedStart] = useDistinctState<number | null>(null)
  const [composerMentionAttachments, setComposerMentionAttachments] = useWorkspaceState<SendAttachment[]>('composerMentionAttachments', [])
  const [composerPromptParts, setComposerPromptParts] = useWorkspaceState<ComposerPromptPart[]>('composerPromptParts', [])
  const composerMentionAttachmentsRef = useRef<SendAttachment[]>([])
  const composerPromptPartsRef = useRef<ComposerPromptPart[]>([])

  return {
    composerDraftStorageKeyRef, composerLiveTodos, setComposerLiveTodos, composerMention,
    setComposerMention, composerMentionResults, setComposerMentionResults, composerAgentOptions,
    setComposerAgentOptions, composerMentionAgents, setComposerMentionAgents, composerMentionIndex,
    setComposerMentionIndex, composerMentionDismissedStart, setComposerMentionDismissedStart,
    composerMentionAttachments, setComposerMentionAttachments, composerPromptParts,
    setComposerPromptParts, composerMentionAttachmentsRef, composerPromptPartsRef,
  }
}
