/** @jsxImportSource @opentui/react */
import { type ReadableCell } from '../../cell'
import { SpanText } from '../../SpanText'
import type { ViewWorkingAnimation } from '../../../viewSpec'
import { dispatchRootKey, keyFromLabel, KeyHints } from '../../mouseKeys'
import type { AgentProvider } from '../../../../lib/types'
import type { TuiThemePalette } from '../../../theme'
import { type SendState, type Session } from '../../../../lib/types'
import type { ThreadedMessage } from '../../../../lib/threading'
import { LiveCodexThinking, LiveReasoningPreview, SubagentTail } from './LiveTurnPreviews'
import { fitText } from '../../textLayout'
import { type TuiLiveToolActivity, type TuiEffort } from '../types'
import { type InlineTextSegment, renderInlineTextSegments } from '../inlineText'
import { ComposerWaitingStatus } from '../chrome'
import { ComposerStatusMessage } from './ComposerStatusMessage'
import { lastUsageLimit, liveTurnStatusText, type LiveTurnStatus } from '../../../../lib/liveTurnStatus'

type ComposerStatusStackProps = {
  presentationHidesComposer: boolean
  usageBanner?: boolean
  messages?: readonly import('../../../../lib/types').SessionMessage[]
  liveStatus: LiveTurnStatus
  visibleComposerSending: boolean
  theme: TuiThemePalette
  width: number
  hasLiveReasoning: boolean
  hideLiveReasoning: boolean
  composerProvider: AgentProvider | null
  tuiEffort: TuiEffort
  codexThinking?: ThreadedMessage
  embeddedComposer: boolean
  composerTurnStatusInBorder: boolean
  /** The turn-status row as a ● dot in line with the text (else a ▌ rail on a raised band). */
  dotStatus: boolean
  statusMarker?: string
  hideLiveText: boolean
  densityState: { cardGap: number; bodyIndent: number; bodyLines: number; headerRows: number; bodyPad: number; streamGap: number; streamUserGap: number }
  composerSendStartedAt: number | null
  composerWaitingStatusSeed: string
  composerWaitingSuffixCell: ReadableCell<string | null>
  workingAnimation?: ViewWorkingAnimation
  composerWaitingOnUser: 'Waiting for your answer' | 'Waiting for your approval' | null
  reattachedRunning: boolean
  visibleAwaitingPersistedTurn: boolean
  composerTargetSession: Session | null
  externalWriter?: boolean
  visibleLiveToolActivities: TuiLiveToolActivity[]
  runningToolsOnly?: boolean
  toolsCount?: boolean
  toolsLabel?: 'default' | 'running' | 'none'
  toolsMarks?: 'default' | 'ascii' | 'none'
  toolsSeparator?: 'spaces' | 'dots' | 'bars'
  visibleRunningToolCount: number
  composerActivityVisible: boolean
  livePromptSuggestion: string | null
  composerSendState: SendState
  composerStatusMessage: string | null
  visibleLiveText: boolean
  visibleComposerError: string | null
  liveAssistantTextCardVisible: boolean
  composerAccentColor: string
}

export function ComposerStatusStack(props: ComposerStatusStackProps) {
  const {
    presentationHidesComposer,
    liveStatus,
    visibleComposerSending,
    theme,
    width,
    hasLiveReasoning,
    hideLiveReasoning,
    composerProvider,
    tuiEffort,
    codexThinking,
    embeddedComposer,
    composerTurnStatusInBorder,
    dotStatus,
    statusMarker,
    hideLiveText,
    densityState,
    composerSendStartedAt,
    composerWaitingStatusSeed,
    composerWaitingSuffixCell,
    workingAnimation,
    composerWaitingOnUser,
    reattachedRunning,
    visibleAwaitingPersistedTurn,
    composerTargetSession,
    externalWriter,
    visibleLiveToolActivities,
    visibleRunningToolCount,
    composerActivityVisible,
    runningToolsOnly,
    toolsCount,
    toolsLabel = 'default',
    toolsMarks = 'default',
    toolsSeparator = 'spaces',
    livePromptSuggestion,
    composerSendState,
    composerStatusMessage,
    visibleLiveText,
    visibleComposerError,
    liveAssistantTextCardVisible,
    composerAccentColor,
  } = props
  const stopped =
    props.usageBanner && !visibleComposerSending && composerTargetSession
      ? lastUsageLimit(props.messages ?? [], composerTargetSession, visibleComposerError)
      : null
  const stoppedText = stopped?.reset
    ? stopped.reset > Date.now()
      ? `Usage limit reached · Resets ${new Date(stopped.reset).toLocaleString()}`
      : null
    : stopped
      ? 'Usage limit reached'
      : null
  const statusText = visibleComposerSending ? liveTurnStatusText(liveStatus) : stoppedText
  const limitBanner = props.usageBanner && (stoppedText || liveStatus?.startsWith('usage-limit:'))
  return !presentationHidesComposer ? (
    <>
      {statusText ? (
        <box backgroundColor={limitBanner ? theme.surface3 : theme.surface2} paddingX={1} paddingTop={stoppedText ? 0 : 1} flexDirection="row">
          <text fg={theme.amber} wrapMode="none">
            {'▌ '}
          </text>
          <text fg={theme.amber} wrapMode="none">
            {fitText(`${limitBanner ? '⚠ ' : '● '}${statusText}`, Math.max(width - 6, 16))}
          </text>
        </box>
      ) : null}

      {visibleComposerSending && hasLiveReasoning && !hideLiveReasoning ? (
        codexThinking ? (
          <LiveCodexThinking message={codexThinking} theme={theme} width={width} />
        ) : (
          <LiveReasoningPreview provider={composerProvider} effort={tuiEffort} theme={theme} width={width} />
        )
      ) : null}

      {/* Pinned for the whole turn — elapsed + token counter + interrupt hint
          must not vanish the moment the first delta or tool arrives, which is
          how the native Claude CLI status line behaves. */}
      {visibleComposerSending && !embeddedComposer && !composerTurnStatusInBorder ? (
        <box
          backgroundColor={dotStatus ? theme.surface : theme.surface2}
          paddingLeft={dotStatus ? densityState.bodyIndent : 1}
          height={1}
          flexShrink={0}
          flexDirection="row"
        >
          <text fg={theme.cyan} wrapMode="none">{`${statusMarker ?? (dotStatus ? '●' : '▌')} `}</text>
          <box flexGrow={1}>
            <ComposerWaitingStatus
              startedAt={composerSendStartedAt}
              seed={composerWaitingStatusSeed}
              suffix={composerWaitingSuffixCell}
              theme={theme}
              width={Math.max(width - 6, 16)}
              animation={workingAnimation}
              marker={statusMarker ?? (dotStatus ? '●' : '▌')}
              message={composerWaitingOnUser}
            />
          </box>
        </box>
      ) : null}

      {!visibleComposerSending && reattachedRunning && !visibleAwaitingPersistedTurn && !embeddedComposer ? (
        <box backgroundColor={theme.surface2} paddingX={1} paddingTop={1} flexDirection="row">
          <text fg={theme.cyan} wrapMode="none">
            {'▌ '}
          </text>
          {workingAnimation === 'flash' ? (
            <ComposerWaitingStatus
              startedAt={null}
              seed={composerWaitingStatusSeed}
              suffix="Reattached · ⌃C interrupt"
              theme={theme}
              width={Math.max(width - 6, 16)}
              animation={workingAnimation}
              message={composerWaitingOnUser}
            />
          ) : (
            <KeyHints
              hint="● Turn running · reattached — output syncs as it persists · ⌃C interrupt"
              theme={theme}
              fg={theme.muted}
              keyFg={theme.text}
              width={Math.max(width - 6, 16)}
            />
          )}
        </box>
      ) : null}

      {composerTargetSession?.provider === 'codex' && externalWriter ? (
        <box backgroundColor={theme.surface2} paddingX={1} paddingTop={stoppedText ? 0 : 1} flexDirection="row">
          <text fg={theme.amber} wrapMode="none">
            {'▌ '}
          </text>
          <text fg={theme.muted} wrapMode="none">
            {fitText('● Open in another Codex client — transcript will lag until that turn finishes', Math.max(width - 6, 16))}
          </text>
        </box>
      ) : null}

      {visibleLiveToolActivities.length > 0 && visibleRunningToolCount > 0 ? (
        <box
          backgroundColor={dotStatus ? theme.surface : theme.surface2}
          paddingLeft={dotStatus ? densityState.bodyIndent : 1}
          paddingTop={dotStatus ? 0 : 1}
          flexDirection="row"
        >
          <text fg={runningToolsOnly ? theme.amber : theme.green} wrapMode="none">{`${statusMarker ?? (dotStatus ? '●' : '▌')} `}</text>
          <SpanText wrapMode="none">
            {renderInlineTextSegments(
              [
                ...(toolsLabel === 'none'
                  ? []
                  : [
                      {
                        text: toolsLabel === 'running' || (toolsLabel === 'default' && runningToolsOnly) ? 'Running  ' : 'tools  ',
                        fg: runningToolsOnly ? theme.amber : theme.dim,
                      },
                    ]),
                ...(toolsCount
                  ? [
                      {
                        text: `${visibleRunningToolCount} running${visibleLiveToolActivities.length > visibleRunningToolCount ? ` · ${visibleLiveToolActivities.length - visibleRunningToolCount} done` : ''}`,
                        fg: theme.text,
                      },
                    ]
                  : (runningToolsOnly ? visibleLiveToolActivities.filter((a) => a.status === 'running') : visibleLiveToolActivities).flatMap(
                      (a, i): InlineTextSegment[] => [
                        ...(i > 0 ? [{ text: toolsSeparator === 'dots' ? ' · ' : toolsSeparator === 'bars' ? ' │ ' : '  ', fg: theme.dim }] : []),
                        { text: a.label, fg: a.status === 'running' ? theme.text : theme.muted },
                        ...(toolsMarks === 'none'
                          ? []
                          : [
                              {
                                text: toolsMarks === 'ascii' ? (a.status === 'running' ? ' *' : ' +') : a.status === 'running' ? ' ●' : ' ✓',
                                fg: a.status === 'running' ? theme.green : theme.dim,
                              },
                            ]),
                      ],
                    )),
              ],
              Math.max(width - 6, 16),
              theme.dim,
            )}
          </SpanText>
        </box>
      ) : null}

      {composerActivityVisible ? <SubagentTail theme={theme} width={width} /> : null}

      {livePromptSuggestion && composerSendState !== 'sending' ? (
        <box backgroundColor={theme.surface} paddingX={1} paddingTop={1}>
          <text
            fg={theme.cyan}
            wrapMode="none"
            onMouseDown={(event: { button: number }) => {
              if (event.button === 0) dispatchRootKey(keyFromLabel('tab')!)
            }}
          >
            {fitText(`Tab → ${livePromptSuggestion}`, Math.max(width - 4, 20))}
          </text>
        </box>
      ) : null}

      <ComposerStatusMessage
        composerStatusMessage={composerStatusMessage}
        visibleComposerSending={visibleComposerSending}
        visibleLiveText={visibleLiveText}
        visibleComposerError={stoppedText && stopped?.id === visibleComposerError ? null : visibleComposerError}
        hideLiveText={hideLiveText}
        liveAssistantTextCardVisible={liveAssistantTextCardVisible}
        composerProvider={composerProvider}
        composerAccentColor={composerAccentColor}
        theme={theme}
        visibleAwaitingPersistedTurn={visibleAwaitingPersistedTurn}
        width={width}
      />
    </>
  ) : null
}
