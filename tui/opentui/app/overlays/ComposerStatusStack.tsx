/** @jsxImportSource @opentui/react */
import type { ViewWorkingAnimation } from '../../../viewSpec'
import { dispatchRootKey, keyFromLabel, KeyHints } from '../../mouseKeys'
import type { AgentProvider } from '../../../../lib/types'
import type { TuiThemePalette } from '../../../theme'
import { type TuiSessionDetail } from '../../../../lib/tui/service'
import { type SendState, type Session, type ThinkingBlock } from '../../../../lib/types'
import { CodexThinkingPreview } from './CodexThinkingPreview'
import { fitText } from '../../textLayout'
import { type TuiLiveToolActivity, type TuiEffort } from '../types'
import { type InlineTextSegment, renderInlineTextSegments, LivePreviewCard } from '../inlineText'
import { ComposerWaitingStatus } from '../chrome'
import { ComposerStatusMessage } from './ComposerStatusMessage'

type ComposerStatusStackProps = {
  presentationHidesComposer: boolean
  liveStatus: 'requesting' | 'compacting' | 'retrying' | null
  visibleComposerSending: boolean
  theme: TuiThemePalette
  width: number
  composerLiveReasoning: string
  hideLiveReasoning: boolean
  composerProvider: AgentProvider | null
  tuiEffort: TuiEffort
  composerThinkingTokens: number
  codexThinking?: ThinkingBlock
  liveReasoningPreviewLines: string[]
  embeddedComposer: boolean
  composerTurnStatusInBorder: boolean
  /** The turn-status row as a ● dot in line with the text (else a ▌ rail on a raised band). */
  dotStatus: boolean
  statusMarker?: string
  hideLiveText: boolean
  densityState: { cardGap: number; bodyIndent: number; bodyLines: number; headerRows: number; bodyPad: number; streamGap: number; streamUserGap: number; }
  composerSendStartedAt: number | null
  composerWaitingStatusSeed: string
  composerWaitingSuffix: string | null
  workingAnimation?: ViewWorkingAnimation
  composerWaitingOnUser: 'Waiting for your answer' | 'Waiting for your approval' | null
  reattachedRunning: boolean
  visibleAwaitingPersistedTurn: boolean
  composerTargetSession: Session | null
  sessionDetail: TuiSessionDetail | null
  visibleLiveToolActivities: TuiLiveToolActivity[]
  runningToolsOnly?: boolean
  toolsCount?: boolean
  toolsLabel?: 'default' | 'running' | 'none'
  toolsMarks?: 'default' | 'ascii' | 'none'
  toolsSeparator?: 'spaces' | 'dots' | 'bars'
  visibleRunningToolCount: number
  composerActivityVisible: boolean
  liveSubagentText: Record<string, string>
  livePromptSuggestion: string | null
  composerSendState: SendState
  composerStatusMessage: string | null
  visibleComposerLiveText: string
  visibleComposerError: string | null
  liveAssistantTextCardVisible: boolean
  liveAssistantPreviewLines: string[]
  composerAccentColor: string
}

export function ComposerStatusStack(props: ComposerStatusStackProps) {
  const {
    presentationHidesComposer, liveStatus, visibleComposerSending, theme, width,
    composerLiveReasoning, hideLiveReasoning, composerProvider, tuiEffort, composerThinkingTokens, codexThinking,
    liveReasoningPreviewLines, embeddedComposer, composerTurnStatusInBorder, dotStatus, statusMarker, hideLiveText,
    densityState, composerSendStartedAt, composerWaitingStatusSeed, composerWaitingSuffix,
    workingAnimation, composerWaitingOnUser, reattachedRunning, visibleAwaitingPersistedTurn, composerTargetSession,
    sessionDetail, visibleLiveToolActivities, visibleRunningToolCount, composerActivityVisible, runningToolsOnly,
    toolsCount, toolsLabel = 'default', toolsMarks = 'default', toolsSeparator = 'spaces',
    liveSubagentText, livePromptSuggestion, composerSendState, composerStatusMessage,
    visibleComposerLiveText, visibleComposerError, liveAssistantTextCardVisible,
    liveAssistantPreviewLines, composerAccentColor,
  } = props
  return (
    !presentationHidesComposer ? <>
      {(liveStatus === 'retrying' || liveStatus === 'compacting') && visibleComposerSending ? (
        <box backgroundColor={theme.surface2} paddingX={1} paddingTop={1} flexDirection="row">
          <text fg={theme.amber} wrapMode="none">{'▌ '}</text>
          <text fg={theme.amber} wrapMode="none">
            {fitText(
              liveStatus === 'retrying'
                ? '● Retrying after a transient error…'
                : '● Compacting conversation to free up context…',
              Math.max(width - 6, 16),
            )}
          </text>
        </box>
      ) : null}

      {visibleComposerSending && composerLiveReasoning.trim() && !hideLiveReasoning ? (
        codexThinking ? <CodexThinkingPreview block={codexThinking} theme={theme} width={width} /> :
        <LivePreviewCard
          title={`✻ THINKING · ${String(composerProvider ?? 'agent').toUpperCase()} · ${tuiEffort.toUpperCase()}${composerThinkingTokens > 0 ? ` · ~${composerThinkingTokens >= 1000 ? `${(composerThinkingTokens / 1000).toFixed(1)}k` : composerThinkingTokens} tok` : ''}`}
          lines={liveReasoningPreviewLines}
          accentColor={theme.violet}
          bodyColor={theme.muted}
          theme={theme}
        />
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
              suffix={composerWaitingSuffix}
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
          <text fg={theme.cyan} wrapMode="none">{'▌ '}</text>
          {workingAnimation === 'flash' ? (
            <ComposerWaitingStatus
              startedAt={null} seed={composerWaitingStatusSeed} suffix="Reattached · ⌃C interrupt"
              theme={theme} width={Math.max(width - 6, 16)} animation={workingAnimation}
              message={composerWaitingOnUser}
            />
          ) : (
            <KeyHints hint="● Turn running · reattached — output syncs as it persists · ⌃C interrupt" theme={theme} fg={theme.muted} keyFg={theme.text} width={Math.max(width - 6, 16)} />
          )}
        </box>
      ) : null}

      {composerTargetSession?.provider === 'codex' && sessionDetail?.externalWriter ? (
        <box backgroundColor={theme.surface2} paddingX={1} paddingTop={1} flexDirection="row">
          <text fg={theme.amber} wrapMode="none">{'▌ '}</text>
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
          <text wrapMode="none">
            {renderInlineTextSegments([
              ...(toolsLabel === 'none' ? [] : [{ text: toolsLabel === 'running' || (toolsLabel === 'default' && runningToolsOnly) ? 'Running  ' : 'tools  ', fg: runningToolsOnly ? theme.amber : theme.dim }]),
              ...(toolsCount
                ? [{ text: `${visibleRunningToolCount} running${visibleLiveToolActivities.length > visibleRunningToolCount ? ` · ${visibleLiveToolActivities.length - visibleRunningToolCount} done` : ''}`, fg: theme.text }]
                : (runningToolsOnly ? visibleLiveToolActivities.filter(a => a.status === 'running') : visibleLiveToolActivities).flatMap((a, i): InlineTextSegment[] => [
                    ...(i > 0 ? [{ text: toolsSeparator === 'dots' ? ' · ' : toolsSeparator === 'bars' ? ' │ ' : '  ', fg: theme.dim }] : []),
                    { text: a.label, fg: a.status === 'running' ? theme.text : theme.muted },
                    ...(runningToolsOnly || toolsMarks === 'none' ? [] : [{ text: toolsMarks === 'ascii' ? (a.status === 'running' ? ' *' : ' +') : (a.status === 'running' ? ' ●' : ' ✓'), fg: a.status === 'running' ? theme.green : theme.dim }]),
                  ])),
            ], Math.max(width - 6, 16), theme.dim)}
          </text>
        </box>
      ) : null}

      {composerActivityVisible ? (() => {
        const subagentEntries = Object.entries(liveSubagentText).filter(([, text]) => text.trim().length > 0)
        if (subagentEntries.length === 0) return null
        const [, latest] = subagentEntries[subagentEntries.length - 1]
        const tail = latest.replace(/\s+/g, ' ').trim().slice(-80)
        return (
          <box backgroundColor={theme.surface2} paddingX={1} paddingTop={1} flexDirection="row">
            <text fg={theme.pink} wrapMode="none">{'▌ '}</text>
            <text fg={theme.dim} wrapMode="none">
              {fitText(`↪ subagent · ${tail}`, Math.max(width - 6, 16))}
            </text>
          </box>
        )
      })() : null}

      {livePromptSuggestion && composerSendState !== 'sending' ? (
        <box backgroundColor={theme.surface} paddingX={1} paddingTop={1}>
          <text fg={theme.cyan} wrapMode="none" onMouseDown={(event: { button: number }) => { if (event.button === 0) dispatchRootKey(keyFromLabel('tab')!) }}>
            {fitText(`Tab → ${livePromptSuggestion}`, Math.max(width - 4, 20))}
          </text>
        </box>
      ) : null}

      <ComposerStatusMessage composerStatusMessage={composerStatusMessage} visibleComposerSending={visibleComposerSending} visibleComposerLiveText={visibleComposerLiveText} visibleComposerError={visibleComposerError} hideLiveText={hideLiveText} liveAssistantTextCardVisible={liveAssistantTextCardVisible} composerProvider={composerProvider} liveAssistantPreviewLines={liveAssistantPreviewLines} composerAccentColor={composerAccentColor} theme={theme} visibleAwaitingPersistedTurn={visibleAwaitingPersistedTurn} width={width} />

      </> : null
  )
}
