/** @jsxImportSource @opentui/react */
import { type Cell, useDerived } from '../../cell'
import { composerPlaceholderText } from '../chromeText'
import type { ProviderComposerConfig } from '../../../../lib/providerComposer'
import { useMemo } from 'react'
import { formatSessionTitle } from '../../../format'
import { getProviderAccent } from '../../../theme'
import { type TuiProviderInstanceChoice } from '../../../../lib/tui/service'
import { type ProviderSelection, type SendAttachment, type Session } from '../../../../lib/types'
import { fitText, joinMeta } from '../../textLayout'
import { type ComposerPromptPart } from '../types'
import { attachmentCountLabel } from '../composerInput'
import { providerSelectOptions } from '../pickers'
import { currentProjectName } from '../viewHelpers'

export type UseStatusLabelGroupContext = {
  loadingSessions: boolean
  followTail: boolean
  pendingNewCountCell: Cell<number>
  selectedSession: Session | null
  readerModel: string | null
  rightPaneWidth: number
  providerInstances: TuiProviderInstanceChoice[]
  disabledPlugins: ReadonlySet<string>
  provider: ProviderSelection
  composerTargetSession: Session | null
  visibleComposerSending: boolean
  composerExample: string
  composerConfig: ProviderComposerConfig
  displayAttachments: (text: string, attachments: SendAttachment[], parts: ComposerPromptPart[]) => SendAttachment[]
  composerDraft: string
  composerMentionAttachments: SendAttachment[]
  composerPromptParts: ComposerPromptPart[]
}

export function useStatusLabelGroup(ctx: UseStatusLabelGroupContext) {
  const {
    loadingSessions,
    followTail,
    pendingNewCountCell,
    selectedSession,
    readerModel,
    rightPaneWidth,
    providerInstances,
    disabledPlugins,
    provider,
    composerTargetSession,
    visibleComposerSending,
    composerExample,
    composerConfig,
    displayAttachments,
    composerDraft,
    composerMentionAttachments,
    composerPromptParts,
  } = ctx

  const readerMode = useDerived([pendingNewCountCell], () => (followTail ? null : pendingNewCountCell.get() > 0 ? 'new content' : 'reading'))
  const readerContextMeta = useMemo(
    () => fitText(joinMeta([currentProjectName(selectedSession), readerModel]), Math.min(Math.max(Math.floor(rightPaneWidth * 0.28), 18), 42)),
    [selectedSession, readerModel, rightPaneWidth],
  )
  const previewBarText = useMemo(
    () => (selectedSession ? fitText(`${formatSessionTitle(selectedSession)}  ·  preview  ·  ↵ open  ·  tab focus`, Math.max(rightPaneWidth - 2, 16)) : ''),
    [rightPaneWidth, selectedSession],
  )

  const providerOptions = useMemo(() => providerSelectOptions(providerInstances), [providerInstances, disabledPlugins])
  const providerAccent = getProviderAccent(provider)
  const composerPlaceholder = composerPlaceholderText(
    composerTargetSession
      ? visibleComposerSending
        ? 'Follow-up…'
        : // A conversation that has begun needs no suggestion; the example only
          // helps in an empty one.
          composerTargetSession.firstPrompt || composerTargetSession.summary
          ? ''
          : composerExample
      : composerConfig.placeholderNoSession,
  )
  const composerActiveAttachments = useMemo(
    () => displayAttachments(composerDraft, composerMentionAttachments, composerPromptParts),
    [composerDraft, composerMentionAttachments, composerPromptParts, displayAttachments],
  )
  const composerAttachmentLabel = attachmentCountLabel(composerActiveAttachments)

  return {
    readerContextMeta,
    previewBarText,
    providerOptions,
    providerAccent,
    composerPlaceholder,
    composerAttachmentLabel,
  }
}
