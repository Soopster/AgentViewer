/** @jsxImportSource @opentui/react */
import { type ReadableCell, type Cell, useDerived, drawn, useDerivedCell } from '../../cell'
import type { ComposerSlashMenu } from './composerWaitingStatusSeed'
import type { TuiThemePalette } from '../../../theme'
import type { ProviderComposerConfig } from '../../../../lib/providerComposer'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import React, { useMemo } from 'react'
import type { ViewSpec } from '../../../viewSpec'
import { orderStripGroups, stripSeparatorText } from '../../composerStrip'
import { type Session } from '../../../../lib/types'
import { fitText } from '../../textLayout'
import { type RewindCandidate } from '../../rewindTargets'
import { type SlashCommandSuggestion } from '../../../../lib/slashCommands'
import { join } from 'node:path'
import { type InlineTextSegment, composerSendingHintSegments } from '../inlineText'
import { footerDockStatsReserve, fitHintText } from '../contextMeter'
import { mixHexColor } from '../transcriptStyle'

import { tabStripColor } from '../derived/tabs'

export type UseComposerDockStatsForGroupContext = {
  buildComposerStatsSegments: (lineCount: number, draftLength: number) => InlineTextSegment[]
  composerVisualLineCount: number
  composerDraft: string
  composerKnobSegmentsCell: ReadableCell<InlineTextSegment[]>
  stripSeparator: ViewSpec['stripSeparator']
  stripHints: boolean
  briefHints: boolean
  composerFill: ViewSpec['composerFill']
  stripOrder: ViewSpec['stripOrder']
  theme: TuiThemePalette
  composerLocationSegmentsCell: ReadableCell<InlineTextSegment[]>
  composerWindowVisualLineCount: number
  composerAttachmentLabel: string | null
  composerActive: boolean
  composerFocusBlocked: boolean
  fullscreenMode: boolean
  composerAccentColor: string
  routeComposerToBridge: boolean
  routeComposerToIde: boolean
  visibleComposerSending: boolean
  reattachedRunning: boolean
  composerDockTextareaWidth: number
  composerWindowWidth: number
  interruptPressActiveCell: Cell<boolean>
  composerConfig: ProviderComposerConfig
  composerTargetSession: Session | null
  visibleRunningToolCountCell: ReadableCell<number>
  canUseChannelBridge: boolean
  canUseIdeBridge: boolean
  composerKeysTargetTurn: boolean
  composerIdleFooterHint: string
  statusBarInDock: boolean
  commandChordPendingCell: Cell<boolean>
  splitChordPendingCell: Cell<boolean>
  attentionNeedsInputCount: number
  footerSegmentsCell: ReadableCell<InlineTextSegment[]>
  rightPaneWidth: number
  composerSlashHint: string
  composerWindowContentWidth: number
  /** The chat composer, whose stats box is sized to its text. */
  embeddedComposer: boolean
  composerRewindItemsCell: Cell<RewindCandidate[] | null>
  composerRewindIndex: Cell<number>
  setComposerRewindItems: React.Dispatch<React.SetStateAction<RewindCandidate[] | null>>
  rewindToPrompt: (chosen: RewindCandidate, options?: { restoreFiles?: boolean }) => Promise<void>
  composerSlashCell: ReadableCell<ComposerSlashMenu>
  composerSlashIndex: Cell<number>
  insertSlashAtCursor: (command: string) => void
}

/** What the dock's bottom row holds: the status bar or the composer's own hints, and how the width is shared. */
export type DockFooter = { showsStatusBar: boolean; statusBar: InlineTextSegment[]; hintWidth: number; statsWidth: number }

export function useComposerDockStatsForGroup(ctx: UseComposerDockStatsForGroupContext) {
  const {
    buildComposerStatsSegments,
    composerVisualLineCount,
    composerDraft,
    composerKnobSegmentsCell,
    theme,
    composerLocationSegmentsCell,
    composerWindowVisualLineCount,
    composerAttachmentLabel,
    composerActive,
    composerFocusBlocked,
    fullscreenMode,
    composerAccentColor,
    routeComposerToBridge,
    routeComposerToIde,
    visibleComposerSending,
    reattachedRunning,
    composerDockTextareaWidth,
    composerWindowWidth,
    interruptPressActiveCell,
    composerConfig,
    composerTargetSession,
    visibleRunningToolCountCell,
    canUseChannelBridge,
    canUseIdeBridge,
    composerKeysTargetTurn,
    composerIdleFooterHint,
    statusBarInDock,
    commandChordPendingCell,
    splitChordPendingCell,
    attentionNeedsInputCount,
    footerSegmentsCell,
    rightPaneWidth,
    composerSlashHint,
    composerWindowContentWidth,
    composerRewindItemsCell,
    composerRewindIndex,
    setComposerRewindItems,
    rewindToPrompt,
    composerSlashCell,
    composerSlashIndex,
    insertSlashAtCursor,
    stripSeparator,
    stripHints,
    stripOrder,
    composerFill,
    embeddedComposer,
  } = ctx

  // The stats row shows the character count, which changes on every key; the rows that draw it
  // take a builder and subscribe to the length themselves (DraftLengthSpans), so a keystroke
  // repaints them without rendering the root. The array below is the draft as of this render, for
  // the widths and hit-tests that only need it when something else has already rendered.
  const composerDockStatsFor = (draftLength: number): InlineTextSegment[] => buildComposerStatsSegments(composerVisualLineCount, draftLength)
  const composerWindowMetaSegmentsCell = useDerivedCell<InlineTextSegment[]>(
    [composerKnobSegmentsCell, composerLocationSegmentsCell],
    () => {
      const composerKnobSegments = composerKnobSegmentsCell.get(),
        composerLocationSegments = composerLocationSegmentsCell.get()
      const segments: InlineTextSegment[] = []
      const divide = () => {
        if (segments.length > 0) segments.push({ text: stripSeparatorText(stripSeparator), fg: theme.dim })
      }
      const [first, location, last] = orderStripGroups(stripOrder, composerKnobSegments, composerLocationSegments)
      for (const segment of first) {
        divide()
        segments.push(segment)
      }
      if (location.length > 0) {
        divide()
        segments.push(...location)
      }
      for (const segment of last) {
        divide()
        segments.push(segment)
      }
      return segments
    },
    [stripOrder, stripSeparator, theme.dim],
  )
  // What the strip's rows are drawn from, for the components that draw them.
  const composerStripCell = useDerivedCell(
    [composerKnobSegmentsCell, composerLocationSegmentsCell],
    () => [composerKnobSegmentsCell.get(), composerLocationSegmentsCell.get()],
    [],
  )
  const composerWindowDraftFor = (draftLength: number): InlineTextSegment[] => {
    const segments: InlineTextSegment[] = [
      { text: `${composerWindowVisualLineCount} line${composerWindowVisualLineCount === 1 ? '' : 's'}`, fg: theme.dim },
      { text: ` · ${draftLength} chars`, fg: theme.dim },
    ]
    if (composerAttachmentLabel) {
      segments.push({ text: ' · ', fg: theme.dim })
      segments.push({ text: composerAttachmentLabel, fg: theme.cyan })
    }
    return segments
  }
  const composerBaseTextareaStyle = {
    backgroundColor: theme.surface,
    textColor: theme.text,
    focusedBackgroundColor: theme.surface,
    focusedTextColor: theme.text,
    placeholderColor: theme.dim,
  }
  const composerDockTextareaStyle = {
    ...composerBaseTextareaStyle,
    backgroundColor: theme.surface2,
    focusedBackgroundColor: theme.surface3,
    flexGrow: 1,
  }
  const chatComposerFocused = composerActive && !composerFocusBlocked
  // Fullscreen has no border to light up, so a focused composer is told apart
  // by its ground: a wash of its accent over the surface, dock and draft alike.
  const dockSurface = tabStripColor(theme, composerFill)
  const composerDockBackground = fullscreenMode && chatComposerFocused ? (mixHexColor(composerAccentColor, dockSurface, 0.12) ?? theme.surface3) : dockSurface
  // The textarea paints its own background over whatever the parent draws, so
  // chat mode's highlighted bar needs the textarea itself tinted to match —
  // otherwise the bar only shows through the "› " prefix and padding slivers.
  const composerChatTextareaStyle = {
    ...composerBaseTextareaStyle,
    // Focused, the draft area drops to the theme's own ground so it reads as a
    // well you can type into rather than another band of panel. Unfocused it
    // stays flush with the surrounding chat surface — the transcript's last
    // row, not a control. Neither state uses the theme's brighter
    // user-message background, which washes the whole input out.
    backgroundColor: chatComposerFocused ? theme.bg : theme.surface2,
    focusedBackgroundColor: theme.bg,
    flexGrow: 1,
  }
  const composerDockHeaderStatus = routeComposerToBridge
    ? 'BRIDGE'
    : routeComposerToIde
      ? 'IDE'
      : visibleComposerSending
        ? 'SENDING'
        : reattachedRunning
          ? 'REATTACHED'
          : composerActive
            ? 'FOCUSED'
            : 'READY'
  const composerDockTitleLeft = '◆ COMPOSER'
  const composerDockTitleWidth = Math.max(composerDockTextareaWidth - 2, 12)
  const composerDockTitleGap = composerDockTitleWidth - composerDockTitleLeft.length - composerDockHeaderStatus.length
  const composerDockRouted = routeComposerToBridge || routeComposerToIde
  // Lit only while the composer can actually take a key: an accent border on
  // an open-but-unfocused prompt reads as a second focused pane.
  const composerDockEmphasized = composerDockRouted || (composerActive && !composerFocusBlocked)
  const composerDockTitleRule = composerDockRouted ? '━' : '─'
  const composerDockBorderTitle =
    composerDockTitleGap > 0
      ? `${composerDockTitleLeft}${composerDockTitleRule.repeat(composerDockTitleGap)}${composerDockHeaderStatus}`
      : fitText(`${composerDockTitleLeft} · ${composerDockHeaderStatus}`, composerDockTitleWidth)
  const composerWindowHeaderStatus = visibleComposerSending ? 'SENDING' : reattachedRunning ? 'REATTACHED' : 'EXPANDED'
  const composerWindowTitleLeft = '◆ COMPOSER'
  const composerWindowTitleWidth = Math.max(composerWindowWidth - 4, 12)
  const composerWindowTitleGap = composerWindowTitleWidth - composerWindowTitleLeft.length - composerWindowHeaderStatus.length
  const composerWindowBorderTitle =
    composerWindowTitleGap > 0
      ? `${composerWindowTitleLeft}${'━'.repeat(composerWindowTitleGap)}${composerWindowHeaderStatus}`
      : fitText(`${composerWindowTitleLeft} · ${composerWindowHeaderStatus}`, composerWindowTitleWidth)
  const sendingHintBase = useDerived([interruptPressActiveCell, visibleRunningToolCountCell], () =>
    interruptPressActiveCell.get()
      ? composerConfig.footerHintSending.replace('⌃C cancel', '⌃C again to interrupt')
      : composerTargetSession?.provider === 'claude' && visibleRunningToolCountCell.get() > 0
        ? `${composerConfig.footerHintSending} · ⌃B background`
        : composerConfig.footerHintSending,
  )
  const composerWorkflowFooterHint = composerTargetSession?.provider === 'claude' ? ' · ⌃W workflow' : ''
  const composerDockFooterHint =
    canUseChannelBridge && routeComposerToBridge
      ? '● → live CLI bridge · ⌃R off · ⇧C panel'
      : canUseIdeBridge && routeComposerToIde
        ? '● → IDE @mentions · ⇧I panel'
        : composerKeysTargetTurn
          ? sendingHintBase
          : ctx.briefHints
            ? '⏎ send · ⇧⏎ newline · / commands'
            : `${composerIdleFooterHint}${composerWorkflowFooterHint} · ⌃R search · ⌃G editor · ⌃O expand`
  const composerDockSendingHintSegments = composerKeysTargetTurn ? composerSendingHintSegments(composerDockFooterHint, theme) : null
  // Size the hint box to exactly fit its text, capped by available width minus
  // 24 chars reserved for the stats side. Avoids the old proportional cap (62
  // chars) that truncated the full idle hint (~72 chars on most terminals).
  // The dock border carries the status bar whenever the composer is not what
  // the keys reach: the reader's keys, a pending chord, the attention badge.
  // A view may drop the idle key hints; a running turn's, a bridge's and the status bar stay.
  const idleHintsHidden = !stripHints && !composerKeysTargetTurn && !composerDockRouted
  // A pending chord changes who has the row, and so its widths: the dock follows it without the root.
  const dockFooterCell = useDerivedCell(
    [commandChordPendingCell, splitChordPendingCell, footerSegmentsCell],
    (): DockFooter => {
      const commandChordPending = commandChordPendingCell.get(),
        splitChordPending = splitChordPendingCell.get(),
        footerSegments = footerSegmentsCell.get()
      const showsStatusBar =
        statusBarInDock &&
        (commandChordPending || splitChordPending || (!composerActive && !composerKeysTargetTurn && !routeComposerToBridge && !routeComposerToIde))
      const statusBarLength = showsStatusBar ? footerSegments.reduce((n, segment) => n + segment.text.length, 0) : 0
      const hintWidth =
        idleHintsHidden && !showsStatusBar
          ? 0
          : Math.max(
              18,
              Math.min(
                (showsStatusBar ? statusBarLength : composerDockFooterHint.length) + 1,
                composerDockTextareaWidth - footerDockStatsReserve(composerDockTextareaWidth),
              ),
            )
      return { showsStatusBar, statusBar: footerSegments, hintWidth, statsWidth: Math.max(composerDockTextareaWidth - hintWidth - 1, 8) }
    },
    [
      statusBarInDock,
      composerActive,
      composerKeysTargetTurn,
      routeComposerToBridge,
      routeComposerToIde,
      idleHintsHidden,
      composerDockFooterHint,
      composerDockTextareaWidth,
    ],
  )
  // The attention badge rides the stats while the composer holds the hint slot:
  // it must stay visible in every mode.
  const dockFooterStatsFor = (draftLength: number): InlineTextSegment[] =>
    statusBarInDock && attentionNeedsInputCount > 0 && !dockFooterCell.get().showsStatusBar
      ? [{ text: `⚠ ${attentionNeedsInputCount} `, fg: theme.amber }, ...composerDockStatsFor(draftLength)]
      : composerDockStatsFor(draftLength)
  const composerWindowFooterHint = composerKeysTargetTurn
    ? `${sendingHintBase} · ⌃O dock`
    : `⏎ send · ⌥M settings · ⇧⏎ newline${composerWorkflowFooterHint} · ⌃O dock · Esc close`
  const composerWindowSendingHintSegments = composerKeysTargetTurn ? composerSendingHintSegments(composerWindowFooterHint, theme) : null
  const chatComposerFooterHint = idleHintsHidden
    ? ''
    : chatComposerFocused
      ? composerKeysTargetTurn || composerDockRouted
        ? composerDockFooterHint
        : '⏎ send · ⇧⏎ newline · ⌥M settings'
      : 'c compose'
  // The chat composer's status row is painted into its bottom border, so its
  // budget is that border's horizontal run less a column of inset at each end —
  // the reader's frame, the chat dock's own border, and its padding.
  const chatComposerStatusWidth = Math.max(rightPaneWidth - 8, 12)
  // Both halves are sized to their own content rather than to a fixed share of
  // the row. Both renderers pad to the width they are given, so a fixed share
  // paints a blank band of panel background over the border — and the two
  // states have very different hints (`c compose` against the
  // full key list), so a fixed share left the unfocused hint stranded mid-row
  // instead of against the right end where the focused one sits.
  // Stats take what they need up to their old share of the row; the hint takes
  // what is left, so a long key list still truncates before it can crowd them.
  // `||`, not `??`: the render picks between these two by truthiness, so an
  // empty slash hint must fall through to the stats segments here as well.
  const stripLength = useDerived([composerStripCell], () =>
    embeddedComposer ? composerDockStatsFor(composerDraft.length).reduce((length, segment) => length + segment.text.length, 0) : 0,
  )
  const chatComposerStatsLength = composerSlashHint ? composerSlashHint.length : stripLength
  const chatComposerStatsWidth = Math.max(
    Math.min(chatComposerStatsLength, Math.max(Math.floor(chatComposerStatusWidth * 0.55), chatComposerStatusWidth - chatComposerFooterHint.length - 2)),
    8,
  )
  const chatComposerHintText =
    chatComposerFocused && composerDockSendingHintSegments ? composerDockSendingHintSegments.map((segment) => segment.text).join('') : chatComposerFooterHint
  // Fit once and measure the result: `fitHintText` pads to whatever width it is
  // given, so sizing the box from the raw length leaves a run of blank panel
  // background where the border should be whenever the hint had to truncate.
  const chatComposerHintFitted = fitHintText(chatComposerHintText, Math.max(chatComposerStatusWidth - chatComposerStatsWidth - 2, 0)).trimEnd()
  const chatComposerHintWidth = chatComposerHintFitted.length
  const composerWindowFooterHintWidth = Math.max(18, Math.min(composerWindowFooterHint.length + 1, composerWindowContentWidth - 16))
  const composerWindowFooterStatsWidth = Math.max(composerWindowContentWidth - composerWindowFooterHintWidth - 1, 8)
  // Enter on a partial command name picks the highlighted menu entry, as the
  // native menus do, instead of sending "/co" as an unknown command. A name
  // typed in full (with or without arguments) sends as usual. This lives in the
  // submit path because the textarea handles Enter before the app's key handler.
  const pickSlashInsteadOfSubmit = (): boolean => {
    const composerRewindItems = composerRewindItemsCell.get()
    // The textarea takes Enter before the key handler, so an open /rewind
    // picker is answered here.
    if (composerRewindItems && composerRewindItems.length > 0) {
      const chosen = composerRewindItems[composerRewindIndex.get()]
      setComposerRewindItems(null)
      if (chosen) void rewindToPrompt(chosen)
      return true
    }
    const { open, line, commands: composerSlashCommands } = composerSlashCell.get()
    if (!open || composerSlashCommands.length === 0) return false
    const typed = line.trim().split(/\s/)[0]?.toLowerCase() ?? ''
    if (composerSlashCommands.some((entry) => entry.command.toLowerCase() === typed)) return false
    const entry = composerSlashCommands[composerSlashIndex.get()] ?? composerSlashCommands[0]
    // Only a completion of what was typed: a full command the menu does not
    // list (a CLI built-in such as /status) must send as typed, not be swapped
    // for a fuzzy match like /codex:status.
    if (!entry || !entry.command.toLowerCase().startsWith(typed)) return false
    insertSlashAtCursor(entry.command)
    return true
  }

  return {
    composerStripCell,
    composerDockStatsFor,
    composerWindowMetaSegmentsCell,
    composerWindowDraftFor,
    composerBaseTextareaStyle,
    composerDockTextareaStyle,
    chatComposerFocused,
    composerDockBackground,
    composerChatTextareaStyle,
    composerDockTitleWidth,
    composerDockRouted,
    composerDockEmphasized,
    composerDockBorderTitle,
    composerWindowBorderTitle,
    composerDockFooterHint,
    composerDockSendingHintSegments,
    dockFooterCell,
    dockFooterStatsFor,
    composerWindowFooterHint,
    composerWindowSendingHintSegments,
    chatComposerStatusWidth,
    chatComposerStatsWidth,
    chatComposerHintFitted,
    chatComposerHintWidth,
    composerWindowFooterHintWidth,
    composerWindowFooterStatsWidth,
    pickSlashInsteadOfSubmit,
  }
}
