/** @jsxImportSource @opentui/react */
import { type Cell, drawn, useDerivedData } from '../../cell'
import { useMemo } from 'react'
import { type RunningSessionRef } from '../../../../lib/types'
import { COMPOSER_WINDOW_MAX_WIDTH, COMPOSER_WINDOW_MAX_HEIGHT } from '../layoutConstants'
import { computeComposerDraftShape } from '../composerInput'
import { sessionKey } from '../sessionList'

export type UseSplitPaneRunningKeysGroupContext = {
  /** The sessions with a window: only their turns are drawn there. */
  windowSessionKeys: readonly string[]
  runningSessionsCell: Cell<RunningSessionRef[]>
  rightPaneWidth: number
  taskPanelVisible: boolean
  surfacePanelOnRight: boolean
  showRail: boolean
  sidebarWidth: number
  readerAreaWidth: number
  /** The view keeps the dock to the reader column (beside the rail) rather than the terminal's width. */
  composerInReaderColumn?: boolean
  composerMaxWidth?: number
  composerPromptIcon?: string
  embeddedComposer?: boolean
  width: number
  fullscreenMode: boolean
  height: number
  composerDraft: string
}

export function useSplitPaneRunningKeysGroup(ctx: UseSplitPaneRunningKeysGroupContext) {
  const {
    runningSessionsCell,
    windowSessionKeys,
    rightPaneWidth,
    taskPanelVisible,
    surfacePanelOnRight,
    showRail,
    sidebarWidth,
    readerAreaWidth,
    width,
    fullscreenMode,
    height,
    composerDraft,
    composerInReaderColumn = false,
    composerPromptIcon,
    embeddedComposer,
  } = ctx

  // Which pane sessions have a turn in flight — drives the ◐ running glyph and
  // the working spinner, so a background agent's activity is visible without
  // switching to its tab.
  const splitPaneRunningKeys = useDerivedData(
    [runningSessionsCell],
    () =>
      new Set(
        runningSessionsCell
          .get()
          .map(sessionKey)
          .filter((key) => windowSessionKeys.includes(key)),
      ),
  )

  const textareaInnerWidth =
    Math.max(Math.min(rightPaneWidth, ctx.composerMaxWidth ?? rightPaneWidth) - 4, 10) - (composerPromptIcon && !embeddedComposer ? 2 : 0)
  const rightSidePanelVisible = taskPanelVisible || surfacePanelOnRight
  // The right-hand panels span the full column, composer rows included, so a
  // full-width dock would be drawn over their bottom rows (the surface panel's
  // hint row, the task panel's footer). With one open the dock sits beside it.
  const readerColumn = rightSidePanelVisible || (composerInReaderColumn && !fullscreenMode)
  const availableWidth = readerColumn ? Math.max(30, readerAreaWidth) : width
  const composerAreaWidth = Math.min(availableWidth, ctx.composerMaxWidth ?? availableWidth)
  const composerAreaOffset = (readerColumn && showRail ? sidebarWidth : 0) + Math.floor((availableWidth - composerAreaWidth) / 2)
  const composerDockTextareaWidth = Math.max(composerAreaWidth - (fullscreenMode ? 2 : 4), 20)
  const composerWindowWidth = Math.max(20, Math.min(Math.max(width - 4, 20), Math.max(64, Math.min(COMPOSER_WINDOW_MAX_WIDTH, Math.floor(width * 0.78)))))
  const composerWindowHeight = Math.max(10, Math.min(Math.max(height - 4, 10), Math.max(14, Math.min(COMPOSER_WINDOW_MAX_HEIGHT, Math.floor(height * 0.62)))))
  const composerWindowLeft = Math.max(1, Math.floor((width - composerWindowWidth) / 2))
  const composerWindowTop = Math.max(1, Math.floor((height - composerWindowHeight) / 2))
  const composerWindowContentWidth = Math.max(composerWindowWidth - 4, 16)
  const composerWindowTextareaWidth = Math.max(composerWindowContentWidth - 2, 12)
  const composerWindowInputWidth = composerWindowTextareaWidth - (composerPromptIcon ? 2 : 0)
  // What this render drew from the draft. The content-change handler compares each keystroke's
  // shape with it and re-renders the root only when they differ.
  const composerLineCounts = useMemo(
    () => computeComposerDraftShape(composerDraft, textareaInnerWidth, composerWindowInputWidth, null),
    [composerDraft, textareaInnerWidth, composerWindowInputWidth],
  )

  return {
    splitPaneRunningKeys,
    textareaInnerWidth,
    rightSidePanelVisible,
    composerAreaOffset,
    composerAreaWidth,
    composerDockTextareaWidth,
    composerWindowWidth,
    composerWindowHeight,
    composerWindowLeft,
    composerWindowTop,
    composerWindowContentWidth,
    composerWindowTextareaWidth,
    composerLineCounts,
    composerWindowInputWidth,
  }
}
