/** @jsxImportSource @opentui/react */
import { useDerived, type Cell, useDerivedCell } from '../../cell'
import type { RefObject } from 'react'
import { type WindowPresentation } from '../../windowPresentation'
import React, { useMemo } from 'react'
import { TranscriptDetailCache } from '../../transcriptDetailCache'
import { type TuiSessionDetail } from '../../../../lib/tui/service'
import { type ContextUsage, type Session } from '../../../../lib/types'
import { CHAT_COMPOSER_MIN_HEIGHT, CHAT_COMPOSER_CHROME_HEIGHT, COMPOSER_MAX_HEIGHT, COMPOSER_MIN_HEIGHT } from '../layoutConstants'
import { formatModelChipValue } from '../format'
import { sessionKey } from '../sessionList'

export type UseComposerHeightGroupContext = {
  composerHeightPreference?: number
  /** The view's dock height: grow with the draft, hold the smallest dock, or keep a tall floor. */
  composerSize?: 'auto' | 'compact' | 'tall'
  /** Rows the view's second strip row adds to the composer. */
  stripExtraRows?: number
  embeddedComposer: boolean
  composerDraftLines: number
  height: number
  /** Shell rows already removed from height; charge them to the draft's growth budget. */
  reservedHeaderRows?: number
  fullscreenMode: boolean
  composerDockChromeHeight: number
  windowPresentation: WindowPresentation | null
  composerTargetSessionIdentity: string | null
  composerWindowOpen: boolean
  composerHidden: boolean
  composerTargetSession: Session | null
  sessionDetail: TuiSessionDetail | null
  selectedSessionKey: string | null
  sessionDetailCacheRef: React.RefObject<TranscriptDetailCache>
  tuiModelOverrideCell: Cell<Record<string, string>>
  tuiReportedModelByKeyCell: Cell<Record<string, string | null>>
  contextUsageCell: Cell<ContextUsage | null>
}

export function useComposerHeightGroup(ctx: UseComposerHeightGroupContext) {
  const {
    embeddedComposer,
    composerDraftLines,
    height,
    fullscreenMode,
    composerDockChromeHeight,
    windowPresentation,
    composerTargetSessionIdentity,
    composerWindowOpen,
    composerHidden,
    composerTargetSession,
    sessionDetail,
    selectedSessionKey,
    sessionDetailCacheRef,
    tuiModelOverrideCell,
    tuiReportedModelByKeyCell,
    contextUsageCell,
  } = ctx

  const size = ctx.composerSize ?? 'auto'
  const reservedRows = ctx.reservedHeaderRows ?? 0
  const growthLimit = (share: number) => Math.floor((height + reservedRows) * share) - reservedRows
  const extra = ctx.stripExtraRows ?? 0
  const chatMin = CHAT_COMPOSER_MIN_HEIGHT + extra
  const chatChrome = CHAT_COMPOSER_CHROME_HEIGHT + extra
  // Keep one editable row between the rules even with a compact or saved dock height.
  const dockFloor = composerDockChromeHeight + 1
  const minHeight = embeddedComposer ? chatMin : Math.max(dockFloor, COMPOSER_MIN_HEIGHT + extra - (fullscreenMode ? 1 : 0))
  // A tall dock keeps room for a paragraph before it starts to grow; never more than 40% of the screen.
  const tallFloor = Math.min(embeddedComposer ? 8 : 10, growthLimit(0.4))
  const grown = embeddedComposer
    ? Math.max(chatMin, Math.min(composerDraftLines + chatChrome, COMPOSER_MAX_HEIGHT, growthLimit(0.35)))
    : Math.max(minHeight, Math.min(fullscreenMode ? COMPOSER_MAX_HEIGHT - 2 : COMPOSER_MAX_HEIGHT, composerDraftLines + composerDockChromeHeight))
  // Compact holds the smallest dock and scrolls the draft inside it.
  const naturalComposerHeight = size === 'compact' ? minHeight : size === 'tall' ? Math.max(grown, tallFloor) : grown
  const composerHeight =
    ctx.composerHeightPreference === undefined
      ? naturalComposerHeight
      : Math.max(embeddedComposer ? chatMin : Math.max(dockFloor, COMPOSER_MIN_HEIGHT + extra), Math.min(ctx.composerHeightPreference, growthLimit(0.4)))
  const presentationHidesComposer = fullscreenMode && windowPresentation?.target !== composerTargetSessionIdentity
  const composerDockHeight = composerWindowOpen || composerHidden || presentationHidesComposer ? 0 : composerHeight
  const composerDockTextareaHeight = embeddedComposer
    ? Math.max(1, composerDockHeight - chatChrome)
    : Math.max(2, composerDockHeight - composerDockChromeHeight)
  const composerTargetSessionInfo = useMemo(() => {
    if (!composerTargetSession) return null
    const targetKey = sessionKey(composerTargetSession)
    const activeDetail = sessionDetail?.info
    if (
      selectedSessionKey === targetKey &&
      activeDetail &&
      activeDetail.sessionId === composerTargetSession.sessionId &&
      activeDetail.provider === composerTargetSession.provider
    ) {
      return activeDetail
    }
    return sessionDetailCacheRef.current.get(targetKey)?.info ?? null
  }, [composerTargetSession, selectedSessionKey, sessionDetail])
  const composerCurrentModelCell = useDerivedCell(
    [contextUsageCell, tuiModelOverrideCell, tuiReportedModelByKeyCell],
    () => {
      const tuiModelOverride = tuiModelOverrideCell.get(),
        tuiReportedModelByKey = tuiReportedModelByKeyCell.get(),
        contextUsage = contextUsageCell.get()
      if (!composerTargetSession) return null
      const targetKey = sessionKey(composerTargetSession)
      const modelOverride = tuiModelOverride[targetKey]
      const selectedDetailModel = composerTargetSessionInfo?.currentModel
      const reportedModel = tuiReportedModelByKey[targetKey]
      const contextModel = selectedSessionKey === targetKey ? contextUsage?.model : undefined
      const rawModel = modelOverride ?? selectedDetailModel ?? reportedModel ?? contextModel
      if (!rawModel) return null
      const model = formatModelChipValue(rawModel)
      return model && model.toLowerCase() !== 'unknown' ? model : null
    },
    [composerTargetSession, composerTargetSessionInfo, selectedSessionKey],
  )
  const composerModelLookupSettledCell = useDerivedCell(
    [tuiReportedModelByKeyCell],
    () => Boolean(composerTargetSessionIdentity && Object.prototype.hasOwnProperty.call(tuiReportedModelByKeyCell.get(), composerTargetSessionIdentity)),
    [composerTargetSessionIdentity],
  )

  return {
    presentationHidesComposer,
    composerDockHeight,
    composerDockTextareaHeight,
    composerTargetSessionInfo,
    composerCurrentModelCell,
    composerModelLookupSettledCell,
  }
}
