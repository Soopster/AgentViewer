/** @jsxImportSource @opentui/react */
import type { DockFooter } from '../slices/composerDockStatsFor'
import { Drawn, type ReadableCell } from '../../cell'
import { SpanText } from '../../SpanText'
import { stripSeparatorText } from '../../composerStrip'
import type { ViewSpec, ViewWorkingAnimation } from '../../../viewSpec'
import type { TuiThemePalette } from '../../../theme'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { RefObject } from 'react'
import type { ReactNode } from 'react'
import { type QuietWorkspaceState } from '../../workspaceContext'
import React from 'react'
import { type TextareaRenderable } from '@opentui/core'
import { type Session } from '../../../../lib/types'
import { ComposerStatusWidgetHost } from '../../shell/PluginWidgetHost'
import { fitText } from '../../textLayout'
import { TeammatesAttention } from '../../TeammatesAttention'
import { type InlineTextSegment, renderInlineTextSegments, inlineSegmentPressProps, DraftLengthSpans } from '../inlineText'
import { KeyHints } from '../../mouseKeys'
import { fitHintText } from '../contextMeter'
import { ComposerWaitingStatus } from '../chrome'
import { ClockCells } from '../cellAnimation'
import { SectionFrame } from '../borders'
import { PaneResizeHandle } from '../../paneResize'

const localTime = () => new Date().toTimeString().slice(0, 8)

type ComposerDockProps = {
  stripClock?: boolean
  stripSeparator?: ViewSpec['stripSeparator']
  cyanPrompt?: boolean
  terminalComposer?: boolean
  composerWindowOpen: boolean
  composerHidden: boolean
  presentationHidesComposer: boolean
  embeddedComposer: boolean
  composerAreaOffset: number
  composerAreaWidth: number
  composerDockBackground: string
  runWidgetCommand?: (id: string) => void
  fullscreenMode: boolean
  composerDockRouted: boolean
  /** The view leaves the dock's border untitled. */
  hideDockTitle: boolean
  dockBorderStyle: 'rounded' | 'single' | 'heavy'
  dockBorderRules?: boolean
  stripLayout?: 'stats-left' | 'hints-left'
  /** The second strip row's entries; null when the view keeps one row. */
  stripStatRowCell: ReadableCell<InlineTextSegment[] | null>
  composerStripCell: ReadableCell<unknown>
  composerDockEmphasized: boolean
  composerAccentColor: string
  theme: TuiThemePalette
  composerTurnStatusInBorder: boolean
  composerTargetMessage: string | null
  composerDockTitleWidth: number
  composerDockBorderTitle: string
  composerDockHeight: number
  surfacePanelFocused: boolean
  setSurfacePanelFocused: React.Dispatch<React.SetStateAction<boolean>>
  composerActive: boolean
  setComposerActive: React.Dispatch<React.SetStateAction<boolean>>
  composerTextareaRef: React.RefObject<TextareaRenderable | null>
  composerDockTextareaWidth: number
  composerSendStartedAt: number | null
  composerWaitingStatusSeed: string
  composerWaitingSuffixCell: ReadableCell<string | null>
  workingAnimation?: ViewWorkingAnimation
  composerWaitingOnUser: 'Waiting for your answer' | 'Waiting for your approval' | null
  renderComposerTextarea: (
    onSubmit: () => void,
    options?: { height?: number; width?: number; variant?: 'chat'; promptColor?: string; background?: string },
  ) => React.ReactNode
  submitComposerFromDock: () => void
  composerDockTextareaHeight: number
  voiceStatus: string
  composerSlashHint: string
  clickComposerStatus: (
    event: { button: number; x: number; y: number; currentTarget: { x: number } | null; stopPropagation: () => void },
    segments: InlineTextSegment[],
    width: number,
  ) => void
  dockFooterStatsFor: (draftLength: number) => InlineTextSegment[]
  composerDraftState: QuietWorkspaceState
  hoverComposerStatus: (site: 'chat' | 'dock', event: { x: number; currentTarget: { x: number } | null }, segments: InlineTextSegment[], width: number) => void
  setComposerStatusHover: React.Dispatch<React.SetStateAction<{ site: 'chat' | 'dock'; index: number } | null>>
  composerStatusHover: { site: 'chat' | 'dock'; index: number } | null
  dockFooterCell: ReadableCell<DockFooter>
  selectedSession: Session | null
  visibleComposerSending: boolean
  composerDockSendingHintSegments: InlineTextSegment[] | null
  composerDockFooterHint: string
  onComposerTargetClick?: (point: { x: number; y: number }) => void
}

export function ComposerDock(props: ComposerDockProps) {
  const {
    composerWindowOpen,
    composerHidden,
    presentationHidesComposer,
    embeddedComposer,
    composerAreaOffset,
    composerAreaWidth,
    composerDockBackground,
    fullscreenMode,
    composerDockRouted,
    hideDockTitle,
    dockBorderStyle,
    dockBorderRules = false,
    stripLayout = 'stats-left',
    stripStatRowCell,
    composerStripCell,
    composerDockEmphasized,
    composerAccentColor,
    theme,
    composerTurnStatusInBorder,
    composerTargetMessage,
    composerDockTitleWidth,
    composerDockBorderTitle,
    composerDockHeight,
    surfacePanelFocused,
    setSurfacePanelFocused,
    composerActive,
    setComposerActive,
    composerTextareaRef,
    composerDockTextareaWidth,
    composerSendStartedAt,
    composerWaitingStatusSeed,
    composerWaitingSuffixCell,
    workingAnimation,
    composerWaitingOnUser,
    renderComposerTextarea,
    submitComposerFromDock,
    composerDockTextareaHeight,
    voiceStatus,
    composerSlashHint,
    clickComposerStatus,
    dockFooterStatsFor,
    composerDraftState,
    hoverComposerStatus,
    setComposerStatusHover,
    composerStatusHover,
    dockFooterCell,
    selectedSession,
    visibleComposerSending,
    composerDockSendingHintSegments,
    composerDockFooterHint,
    onComposerTargetClick,
    runWidgetCommand,
  } = props
  const terminal = props.terminalComposer
  const clock = terminal && props.stripClock && composerDockTextareaWidth >= 64
  const statusRowContent = (
    <Drawn from={terminal && stripLayout === 'hints-left' ? [dockFooterCell, composerStripCell] : [dockFooterCell]}>
      {() => {
        const { showsStatusBar: dockShowsStatusBar, statusBar: footerSegments, hintWidth: composerDockFooterHintWidth, statsWidth } = dockFooterCell.get()
        const rightStats = terminal && stripLayout === 'hints-left' && !clock
        const composerDockFooterStatsWidth =
          rightStats && !voiceStatus && !composerSlashHint
            ? Math.min(
                statsWidth,
                dockFooterStatsFor(composerDraftState.read().length).reduce((width, item) => width + item.text.length, 0),
              )
            : terminal && !rightStats
              ? composerDockTextareaWidth - (clock ? 11 : 0)
              : statsWidth
        const statsBox = (
          <box
            width={composerDockFooterStatsWidth}
            minWidth={0}
            flexShrink={1}
            overflow="hidden"
            backgroundColor={terminal || fullscreenMode || dockBorderRules ? undefined : composerDockBackground}
            onMouseDown={(event) => {
              if (!voiceStatus && !composerSlashHint)
                clickComposerStatus(event, dockFooterStatsFor(composerDraftState.read().length), composerDockFooterStatsWidth)
            }}
            onMouseMove={(event) => {
              if (!voiceStatus && !composerSlashHint)
                hoverComposerStatus('dock', event, dockFooterStatsFor(composerDraftState.read().length), composerDockFooterStatsWidth)
            }}
            onMouseOut={() => setComposerStatusHover(null)}
          >
            <text fg={composerSlashHint ? composerAccentColor : theme.dim} wrapMode="none" selectable={false}>
              {voiceStatus ? (
                fitText(voiceStatus, composerDockFooterStatsWidth)
              ) : composerSlashHint ? (
                fitText(composerSlashHint, composerDockFooterStatsWidth)
              ) : (
                <Drawn from={[composerStripCell]}>
                  {() => (
                    <DraftLengthSpans
                      draft={composerDraftState}
                      build={dockFooterStatsFor}
                      width={composerDockFooterStatsWidth}
                      padFg={theme.dim}
                      hover={composerStatusHover?.site === 'dock' ? { index: composerStatusHover.index, bg: theme.surface3 } : null}
                    />
                  )}
                </Drawn>
              )}
            </text>
          </box>
        )
        const hintsBox =
          composerDockFooterHintWidth > 0 ? (
            <box
              width={composerDockFooterHintWidth}
              minWidth={0}
              flexShrink={0}
              overflow="hidden"
              backgroundColor={terminal || fullscreenMode || dockBorderRules ? undefined : composerDockBackground}
            >
              {!dockShowsStatusBar && !composerDockSendingHintSegments ? (
                <KeyHints
                  hint={composerDockFooterHint}
                  theme={theme}
                  fg={composerActive && !visibleComposerSending ? composerAccentColor : theme.dim}
                  keyFg={theme.text}
                  width={composerDockFooterHintWidth}
                />
              ) : (
                <SpanText
                  fg={composerActive && !visibleComposerSending ? composerAccentColor : theme.dim}
                  wrapMode="none"
                  {...inlineSegmentPressProps(dockShowsStatusBar ? footerSegments : (composerDockSendingHintSegments ?? []), composerDockFooterHintWidth)}
                >
                  {dockShowsStatusBar
                    ? renderInlineTextSegments(footerSegments, composerDockFooterHintWidth, theme.dim)
                    : composerDockSendingHintSegments
                      ? renderInlineTextSegments(composerDockSendingHintSegments, composerDockFooterHintWidth, theme.dim)
                      : fitHintText(composerDockFooterHint, composerDockFooterHintWidth)}
                </SpanText>
              )}
            </box>
          ) : null
        if (rightStats)
          return (
            <box height={1} marginTop={1} flexDirection="row">
              {hintsBox}
              <box flexGrow={1} />
              {statsBox}
            </box>
          )
        if (terminal)
          return (
            <>
              <box height={1} flexDirection="row">
                {clock && (
                  <box width={11} height={1} flexShrink={0}>
                    <text fg={theme.dim}>{'        ' + stripSeparatorText(props.stripSeparator ?? '·').padEnd(3)}</text>
                    <ClockCells text={localTime()} read={localTime} fg={theme.amber} bold active />
                  </box>
                )}
                {statsBox}
              </box>
              <box height={1} flexDirection="row">
                {hintsBox}
                <ComposerStatusWidgetHost
                  theme={theme}
                  width={composerDockTextareaWidth}
                  hintWidth={composerDockFooterHintWidth}
                  runCommand={runWidgetCommand}
                />
              </box>
            </>
          )
        return (
          <>
            {stripLayout === 'hints-left' ? hintsBox : statsBox}
            {dockShowsStatusBar ? (
              <TeammatesAttention inline theme={theme} width={Math.floor(composerDockTextareaWidth / 3)} session={selectedSession} />
            ) : null}
            <box flexGrow={1} />
            {stripLayout === 'hints-left' ? statsBox : hintsBox}
            <ComposerStatusWidgetHost theme={theme} width={composerDockTextareaWidth} hintWidth={composerDockFooterHintWidth} runCommand={runWidgetCommand} />
          </>
        )
      }}
    </Drawn>
  )
  return !composerWindowOpen && !composerHidden && !presentationHidesComposer && !embeddedComposer ? (
    // Offset the wrapper itself. A margin on its children leaves a transparent
    // hit target over the extended sidebar, even when the dock looks aligned.
    <box flexDirection="column" flexShrink={0} alignSelf="flex-start" marginLeft={composerAreaOffset} width={composerAreaWidth}>
      <SectionFrame
        id="composer-dock"
        keepRules={terminal && dockBorderRules}
        theme={theme}
        surface={composerDockBackground}
        width={composerAreaWidth}
        paddingX={1}
        // The textarea paints theme.surface over its own cells; a dock in any
        // other shade showed as a padding stripe down each side and, with no
        // border in fullscreen, a band that did not match the draft.
        backgroundColor={composerDockBackground}
        border={(terminal && !dockBorderRules) || fullscreenMode ? [] : dockBorderRules ? ['top', 'bottom'] : ['top', 'left', 'right', 'bottom']}
        borderStyle={dockBorderStyle}
        borderColor={terminal && dockBorderRules ? theme.muted : composerDockEmphasized ? composerAccentColor : theme.border}
        focused={composerActive && composerDockEmphasized}
        title={
          fullscreenMode || composerTurnStatusInBorder || hideDockTitle
            ? undefined
            : composerTargetMessage
              ? onComposerTargetClick
                ? undefined
                : fitText(composerTargetMessage, composerDockTitleWidth)
              : composerDockBorderTitle
        }
        titleColor={composerTargetMessage ? theme.cyan : composerDockEmphasized ? composerAccentColor : theme.dim}
        titleAlignment="left"
        height={terminal ? composerDockHeight - 2 : composerDockHeight}
        flexDirection="column"
        onMouseDown={(event) => {
          if (event.button !== 0) return
          if (surfacePanelFocused) setSurfacePanelFocused(false)
          if (!composerActive) setComposerActive(true)
          composerTextareaRef.current?.focus()
        }}
      >
        {terminal && (!dockBorderRules || fullscreenMode) ? <box height={1} flexShrink={0} /> : null}
        <PaneResizeHandle
          kind="composer"
          extent={composerDockHeight}
          edge="top"
          transparent={terminal}
          inset={terminal && (!dockBorderRules || fullscreenMode) ? 0 : -1}
          color={composerDockEmphasized ? composerAccentColor : theme.border}
          leading={terminal ? 0 : Math.min(composerDockTitleWidth + 4, Math.floor(composerAreaWidth / 2))}
        />
        {onComposerTargetClick && composerTargetMessage && !fullscreenMode && !composerTurnStatusInBorder ? (
          <box
            id="composer-target-label"
            position="absolute"
            top={-1}
            left={2}
            height={1}
            width={Math.max(8, composerDockTitleWidth - 4) + 4}
            flexDirection="row"
            zIndex={3}
            onMouseUp={(event) => {
              if (event.button !== 0) return
              event.stopPropagation()
              onComposerTargetClick({ x: event.x, y: event.y })
            }}
          >
            <text
              fg={theme.cyan}
              selectable={false}
              wrapMode="none"
            >{`${fitText(composerTargetMessage, Math.max(8, composerDockTitleWidth - 4)).trimEnd()} ▾`}</text>
          </box>
        ) : null}
        {composerTurnStatusInBorder ? (
          <box
            id="composer-dock-turn-status"
            position="absolute"
            top={-1}
            left={1}
            // Above the resize handle (z 40), which redraws the border glyphs along the top edge:
            // under it the target ("· To: …") was painted over. While a turn runs the top border
            // is this status row, so it is not a drag target.
            zIndex={41}
            width={composerDockTextareaWidth}
            height={1}
            flexDirection="row"
            backgroundColor={composerDockBackground}
            overflow="hidden"
          >
            <box flexGrow={1} minWidth={0} overflow="hidden">
              <ComposerWaitingStatus
                startedAt={composerSendStartedAt}
                seed={composerWaitingStatusSeed}
                suffix={composerWaitingSuffixCell}
                theme={theme}
                width={Math.max(1, composerDockTextareaWidth - (composerTargetMessage ? Math.min(36, Math.floor(composerDockTextareaWidth / 4)) + 3 : 0))}
                animation={workingAnimation}
                message={composerWaitingOnUser}
              />
            </box>
            {composerTargetMessage ? (
              <text fg={theme.cyan} wrapMode="none" width={Math.min(36, Math.floor(composerDockTextareaWidth / 4)) + 3}>
                {` · ${fitText(composerTargetMessage, Math.min(36, Math.floor(composerDockTextareaWidth / 4)))}`}
              </text>
            ) : null}
          </box>
        ) : null}
        {renderComposerTextarea(submitComposerFromDock, {
          height: terminal ? Math.max(1, composerDockHeight - 4 - (stripStatRowCell.get() ? 1 : 0)) : composerDockTextareaHeight,
          width: composerDockTextareaWidth,
          promptColor: terminal ? (props.cyanPrompt ? theme.cyan : dockBorderRules ? theme.text : theme.dim) : undefined,
          background: composerDockBackground,
        })}
        <Drawn from={[stripStatRowCell]}>
          {() => {
            const stripStatRow = stripStatRowCell.get()
            return stripStatRow ? (
              <box id="composer-dock-strip-stats" height={1} flexShrink={0} overflow="hidden">
                <SpanText fg={theme.dim} wrapMode="none" selectable={false}>
                  {renderInlineTextSegments(stripStatRow, composerDockTextareaWidth, theme.dim)}
                </SpanText>
              </box>
            ) : null
          }}
        </Drawn>
        {/* Stats and key hints sit *in* the bottom border rather than on a
              row above it — the same trick the top border's title uses, worth
              a whole row of draft back. Fullscreen has no border to sit in, so
              there it stays an ordinary flow row. */}
        {!terminal && !dockBorderRules ? (
          <box
            id="composer-dock-status"
            {...(fullscreenMode
              ? // Out through the dock's padding, so the band meets both edges.
                { height: 1, backgroundColor: theme.surface3, marginLeft: -1, marginRight: -1, paddingX: 1 }
              : { position: 'absolute' as const, bottom: -1, left: 1, width: composerDockTextareaWidth, height: 1 })}
            flexDirection="row"
            alignItems="center"
          >
            {statusRowContent}
          </box>
        ) : null}
      </SectionFrame>
      {terminal ? (
        <box id="composer-dock-status" height={2} paddingX={2} backgroundColor={theme.bg}>
          {statusRowContent}
        </box>
      ) : dockBorderRules ? (
        <box id="composer-dock-status" width={composerAreaWidth} paddingX={1} height={1} flexDirection="row" alignItems="center">
          {statusRowContent}
        </box>
      ) : null}
    </box>
  ) : null
}
