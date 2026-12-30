/** @jsxImportSource @opentui/react */
// What needs the person: waiting sessions, the fleet strip, marks for recent writes, and messages from bridges.
import { scopeComposerHistory } from './shared'
import { useTranscriptDiffHoverScrollTopRefGroup } from '../slices/transcriptDiffHoverScrollTopRef'
import { useLayoutEffect, useEffect, useSyncExternalStore, useRef } from 'react'
import { useCell, useDerivedCell, useDerived, useCellEffect } from '../../cell'
import { readComposerHistoryScope, type ComposerHistoryScope } from '../../../../lib/tuiComposerState'
import { rewindCandidates } from '../../rewindTargets'
import { useSessionRecapSuggestion } from '../state/sessionRecapState'
import { runAttentionItems } from '../derived/attention'
import { attentionItemNeedsInput } from '../../AttentionInboxPopover'
import { startTeamAttentionFeed, subscribeTeamAttention, getTeamAttention } from '../../teamAttentionStore'
import { startBeadMarkFeed, subscribeBeadMarks, getBeadMarks } from '../../beadMarkStore'
import { tuiActivityFeed } from '../../../../lib/plugins/activityFeed'
import { tuiIslandDismissals } from '../../../../lib/tui/islandDismissals'
import { sessionActivityMs, sessionKey } from '../sessionList'
import { RECENT_WRITE_ACTIVE_MS } from '../timing'
import { useRecentlyWrittenKeysGroup } from '../slices/recentlyWrittenKeys'
import { railGlyphsOf, railActivityGlyph, railSettledGlyph } from '../railGlyphs'
import type { InlineTextSegment } from '../inlineText'
import { getProviderAccent } from '../../../theme'
import { userKeyProblems } from '../../userKeys'
import { useStableEvent } from '../../useStableEvent'
import { updateTuiSessionInbox } from '../../../../lib/tui/service'
import { useComposerProviderGroup } from '../slices/composerProvider'
import { keepEmpty } from '../collections'
import { runBridgeSubscribeEffect, runLoadBridgeMessagesEffect, runPersistBridgeMessagesEffect } from '../effects/bridge'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { Later } from './later'

export type AttentionState = ReturnType<typeof useAttentionState>

export function useAttentionState({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  later: Later
}) {
  const { selectedSessionKey, composerPaneTargetKey } = props
  const {
    provider,
    transcriptDiffNotesCell,
    setTranscriptDiffNotes,
    setTranscriptDiffDraft,
    setHoveredTranscriptDiffAnchor,
    setTranscriptDiffRowCursorByCardKey,
    setTranscriptDiffSelectionAnchorByCardKey,
    viewSpec,
    splitPaneCount,
    splitPinnedKeys,
    windowSurfaces,
    windowOrder,
    floatingWindow,
    splitFocusIndex,
    composerPreferredTargetKey,
  } = shell
  const { sessions, runningSessionsCell, waitingSessionsCell, brumbyAttentionNotesCell, sessionDetail } = selection
  const {
    pluginOverlay,
    channelBridgeOpen,
    routeComposerToBridge,
    setRouteComposerToBridge,
    setRouteComposerToIde,
    lastBridgeChatIdRef,
    bridgeTranscriptEntries,
    setBridgeTranscriptEntries,
    persistedBridgeCountRef,
    backgroundPromptsCell,
    attentionDoneCell,
    setAttentionDone,
    fleetPageCell,
    setFleetPage,
    fleetStripEnabled,
    composerDraft,
    setComposerHistoryOpen,
    setComposerHistoryIndex,
    composerSendState,
    pendingPermissions,
    queuedComposerSends,
    livePromptSuggestionCell,
    setLivePromptSuggestion,
    tuiPermissionModeByKeyCell,
    tuiCodexApprovalByKeyCell,
    tuiCodexModeByKeyCell,
    tuiCopilotPermissionModeByKeyCell,
    tuiCopilotContextTierByKeyCell,
    allSentHistoryCell,
    setHistoryIndex,
    openTabSessions,
    windowedPopoverKinds,
  } = interaction
  const { theme, presentationFocusMode, sessionsByKeyRef, selectedSession, selectedSessionIdentity } = lifecycle

  const transcriptDiffHoverScrollTopRefGroup = useTranscriptDiffHoverScrollTopRefGroup({
    setHoveredTranscriptDiffAnchor,
    transcriptDiffNotesCell,
    setTranscriptDiffDraft,
    setTranscriptDiffNotes,
    setTranscriptDiffSelectionAnchorByCardKey,
    setTranscriptDiffRowCursorByCardKey,
    selectedSession,
    selectedSessionIdentity,
    sessionDetail,
    runningSessionsCell,
    provider,
    splitFocusIndex,
    windowOrder,
    splitPinnedKeys,
    splitPaneCount,
    windowSurfaces,
    floatingWindow,
    openTabSessions,
    composerPaneTargetKey,
    composerPreferredTargetKey,
    sessions,
    queuedComposerSends,
  })
  const { selectedSessionTarget, composerTargetSession, composerTargetSessionIdentity, composerTargetSessionRef } = transcriptDiffHoverScrollTopRefGroup
  useLayoutEffect(() => {
    composerTargetSessionRef.current = composerTargetSession
  }, [composerTargetSession])
  // The history panel lists either the prompts sent to the composer's target
  // session or every prompt (⌃S in the panel flips it, and it is remembered).
  // A session with nothing sent yet falls back to every prompt, so history is
  // never empty just because this chat is new.
  const composerHistoryScopeCell = useCell<ComposerHistoryScope>(readComposerHistoryScope),
    setComposerHistoryScope = composerHistoryScopeCell.set
  // This session's prompts come from its own transcript as well as from what
  // this TUI recorded: prompts sent before history recorded sessions, or from
  // another client, are in the transcript and nowhere else. Only a transcript
  // that is the target's own counts.
  const composerTargetTranscriptPromptsCell = useDerivedCell(
    [composerHistoryScopeCell],
    () => {
      const composerHistoryScope = composerHistoryScopeCell.get()
      if (composerHistoryScope !== 'session' || !composerTargetSession) return null
      const raw = sessionDetail?.rawMessages
      if (!raw?.length || raw[0]?.session_id !== composerTargetSession.id) return null
      return rewindCandidates(raw)
        .reverse()
        .map((candidate) => candidate.text)
    },
    [composerTargetSession, sessionDetail],
  )
  const scopedComposerHistoryCell = useDerivedCell(
    [allSentHistoryCell, composerHistoryScopeCell, composerTargetTranscriptPromptsCell],
    () =>
      scopeComposerHistory(allSentHistoryCell.get(), composerHistoryScopeCell.get(), composerTargetSessionIdentity, composerTargetTranscriptPromptsCell.get()),
    [composerTargetSessionIdentity],
  )
  const sentHistoryCell = useDerivedCell([scopedComposerHistoryCell], () => scopedComposerHistoryCell.get().entries, [])
  const composerHistoryScopeLabelCell = useDerivedCell([scopedComposerHistoryCell], () => scopedComposerHistoryCell.get().label, [])
  // historyIndex points into the scoped list, so a different target session
  // (another list) must not keep it.
  useEffect(() => {
    const composerHistoryScope = composerHistoryScopeCell.get()
    if (composerHistoryScope !== 'session') return
    setHistoryIndex(-1)
    setComposerHistoryOpen(false)
    setComposerHistoryIndex(0)
  }, [composerTargetSessionIdentity])
  useSessionRecapSuggestion({
    session: composerTargetSession ?? selectedSession,
    draft: composerDraft,
    sending: composerSendState === 'sending',
    livePromptSuggestionCell,
    setLivePromptSuggestion,
  })
  const canUseChannelBridge = Boolean(
    selectedSessionTarget &&
    (selectedSessionTarget.provider ?? 'claude') === 'claude' &&
    composerTargetSession &&
    (composerTargetSession.provider ?? 'claude') === 'claude',
  )
  // The IDE bridge shares the channel bridge's Claude-only availability gate.
  const canUseIdeBridge = canUseChannelBridge
  const composerAutoTargetingRunning = Boolean(
    composerTargetSession &&
    selectedSession &&
    (composerTargetSession.sessionId !== selectedSession.sessionId || composerTargetSession.provider !== selectedSession.provider),
  )
  // Unified attention list: prompts blocking any running turn (selected
  // session's from pendingPermissions, others' from the registry poll), then
  // background turn completions. Prompt order is arrival order within each
  // source; needs-input always sorts above finished.
  const attentionItemsCell = useDerivedCell(
    [backgroundPromptsCell, waitingSessionsCell, brumbyAttentionNotesCell, attentionDoneCell],
    () =>
      runAttentionItems({
        pendingPermissions,
        backgroundPrompts: backgroundPromptsCell.get(),
        composerTargetSession,
        sessionsByKeyRef,
        waitingSessions: waitingSessionsCell.get(),
        brumbyAttentionNotes: brumbyAttentionNotesCell.get(),
        attentionDone: attentionDoneCell.get(),
      }),
    [pendingPermissions, sessions, composerTargetSession],
  )
  const attentionNeedsInputCount = useDerived([attentionItemsCell], () => attentionItemsCell.get().filter(attentionItemNeedsInput).length)

  // Keep the sidebar's activity marker aligned with the fleet strip. Running
  // sessions are actively receiving transcript events; attention takes
  // precedence so a blocked turn is visible even while its runtime is live.
  // Teams needing the user in any conversation, not just observed ones. The
  // store commits only on a changed mark, so this subscription re-renders the
  // root on a change and never on its 5s poll.
  useEffect(() => startTeamAttentionFeed(), [])
  useEffect(() => startBeadMarkFeed(), [])
  const beadMarks = useSyncExternalStore(subscribeBeadMarks, getBeadMarks, getBeadMarks)
  useEffect(() => tuiActivityFeed.attachDismissals(tuiIslandDismissals), [])
  const teamAttention = useSyncExternalStore(subscribeTeamAttention, getTeamAttention, getTeamAttention)

  // A session another process is writing right now — a native CLI, a second
  // brumby — never reaches the running registry, which only knows turns
  // this host started. Its transcript's mtime is the evidence, so a write in
  // the last RECENT_WRITE_ACTIVE_MS marks the row as active. The set keeps its
  // identity while its members do, and the only timer is the one that retires
  // the next mark, so an idle rail never re-renders the root.
  const recentWriteClockCell = useCell(0),
    setRecentWriteClock = recentWriteClockCell.set
  const recentlyWrittenRef = useRef<{ keys: ReadonlySet<string>; signature: string; nextExpiry: number | null }>({
    keys: new Set(),
    signature: '',
    nextExpiry: null,
  })
  const recentlyWrittenSessionsCell = useDerivedCell(
    [recentWriteClockCell],
    () => {
      const recentWriteClock = recentWriteClockCell.get()
      void recentWriteClock
      const now = Date.now()
      const keys: string[] = []
      let nextExpiry: number | null = null
      for (const session of sessions) {
        const activityMs = sessionActivityMs(session)
        if (activityMs <= 0 || activityMs < now - RECENT_WRITE_ACTIVE_MS) continue
        keys.push(sessionKey(session))
        const expiry = activityMs + RECENT_WRITE_ACTIVE_MS
        if (nextExpiry === null || expiry < nextExpiry) nextExpiry = expiry
      }
      const signature = keys.sort().join('\n')
      const previous = recentlyWrittenRef.current
      const next = signature === previous.signature ? { ...previous, nextExpiry } : { keys: new Set(keys), signature, nextExpiry }
      recentlyWrittenRef.current = next
      return next.keys === previous.keys && next.nextExpiry === previous.nextExpiry ? previous : next
    },
    [sessions],
  )
  useCellEffect([recentlyWrittenSessionsCell], () => {
    const recentlyWrittenSessions = recentlyWrittenSessionsCell.get()
    const { nextExpiry } = recentlyWrittenSessions
    if (nextExpiry === null) return
    const timer = setTimeout(() => setRecentWriteClock((tick) => tick + 1), Math.max(nextExpiry - Date.now(), 0) + 50)
    return () => clearTimeout(timer)
  })
  const recentlyWrittenKeysGroup = useRecentlyWrittenKeysGroup({
    recentlyWrittenSessionsCell,
    attentionItemsCell,
    runningSessionsCell,
    waitingSessionsCell,
    brumbyAttentionNotesCell,
    pluginOverlay,
    windowedPopoverKinds,
    sessionsByKeyRef,
    attentionDoneCell,
    sessions,
    fleetStripEnabled,
    presentationFocusMode,
    fleetPageCell,
  })
  const { fleetStripVisible, fleetPageCount, activeFleetPageCell, visibleFleetEntriesCell } = recentlyWrittenKeysGroup
  useCellEffect([activeFleetPageCell, fleetPageCell], () => {
    const fleetPage = fleetPageCell.get(),
      activeFleetPage = activeFleetPageCell.get()
    if (fleetPage !== activeFleetPage) setFleetPage(activeFleetPage)
  })
  const fleetStripSegmentsCell = useDerivedCell<InlineTextSegment[]>(
    [visibleFleetEntriesCell, activeFleetPageCell],
    () => {
      const visibleFleetEntries = visibleFleetEntriesCell.get()
      if (!fleetStripVisible) return []
      const pageLabel = fleetPageCount > 1 ? ` ${activeFleetPageCell.get() + 1}/${fleetPageCount}` : ''
      const fleetGlyphs = railGlyphsOf(viewSpec)
      const fleetIcons = viewSpec.railIconSet ?? viewSpec.iconSet
      const fleetName = viewSpec.fleetLabel === 'agents' ? 'AGENTS' : viewSpec.fleetLabel === 'none' ? '' : 'FLEET'
      const segs: InlineTextSegment[] = [{ text: fleetName ? `${fleetName}${pageLabel}  ` : pageLabel ? `${pageLabel.trimStart()}  ` : '', fg: theme.dim }]
      visibleFleetEntries.forEach((entry, index) => {
        const selected = entry.key === selectedSessionKey
        const accent = getProviderAccent(entry.provider)
        const glyph =
          entry.status === 'needs-input'
            ? railActivityGlyph('needs-input', fleetIcons, fleetGlyphs)
            : entry.status === 'running'
              ? railActivityGlyph('running', fleetIcons, fleetGlyphs)
              : entry.status === 'waiting'
                ? railActivityGlyph('waiting', fleetIcons, fleetGlyphs)
                : railSettledGlyph(fleetIcons, fleetGlyphs)
        const glyphColor =
          entry.status === 'needs-input' ? theme.amber : entry.status === 'running' ? accent : entry.status === 'waiting' ? theme.cyan : theme.green
        if (index > 0) segs.push({ text: '   ', fg: theme.dim })
        segs.push({ text: `${index + 1} `, fg: selected ? accent : theme.dim })
        segs.push({ text: `${glyph} `, fg: glyphColor })
        segs.push({
          text: entry.title.length > 18 ? `${entry.title.slice(0, 17)}…` : entry.title,
          fg: selected ? theme.text : theme.muted,
        })
      })
      if (fleetPageCount > 1) segs.push({ text: '  { } pages', fg: theme.dim })
      return segs
    },
    [fleetPageCount, fleetStripVisible, selectedSessionKey, theme, viewSpec],
  )

  // A keys.json that did not apply cleanly says so once, instead of a chord that quietly does nothing.
  useEffect(() => {
    const problems = userKeyProblems()
    if (problems.length > 0) later.showNotice('error', `keys.json: ${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}`, 8000)
  }, [])
  // A finished-turn notice is cleared on every client at once: whoever looks first
  // records `seenAt` on the session's inbox state, and every surface drops notices
  // older than it. Only a real notice writes — navigating must not touch the file.
  const markAttentionSeen = useStableEvent((sessionKeyToMark: string) => {
    const session = sessionsByKeyRef.current.get(sessionKeyToMark)
    if (session) void updateTuiSessionInbox(session, 'seen').catch(() => {})
  })
  useCellEffect(
    [attentionDoneCell],
    () => {
      const attentionDone = attentionDoneCell.get()
      if (attentionDone.length === 0) return
      const seenAtByKey = new Map(sessions.map((session) => [sessionKey(session), session.inbox?.seenAt ?? 0]))
      const next = attentionDone.filter((done) => (seenAtByKey.get(done.sessionKey) ?? 0) < done.createdAt)
      if (next.length !== attentionDone.length) setAttentionDone(next)
    },
    [sessions],
  )

  // Viewing a session resolves its "turn finished" notice.
  useEffect(() => {
    const attentionDone = attentionDoneCell.get()
    if (!selectedSessionKey) return
    if (attentionDone.some((done) => done.sessionKey === selectedSessionKey)) markAttentionSeen(selectedSessionKey)
    setAttentionDone((prev) => {
      const next = prev.filter((done) => done.sessionKey !== selectedSessionKey)
      return next.length === prev.length ? prev : next
    })
  }, [selectedSessionKey])
  const composerProviderGroup = useComposerProviderGroup({
    composerTargetSession,
    selectedSession,
    tuiPermissionModeByKeyCell,
    tuiCodexApprovalByKeyCell,
    tuiCodexModeByKeyCell,
    tuiCopilotPermissionModeByKeyCell,
    tuiCopilotContextTierByKeyCell,
    theme,
  })

  useEffect(() => {
    if (canUseChannelBridge) return
    setRouteComposerToBridge(false)
    setBridgeTranscriptEntries(keepEmpty)
    persistedBridgeCountRef.current = 0
    lastBridgeChatIdRef.current = undefined
  }, [canUseChannelBridge])

  useEffect(() => {
    if (canUseIdeBridge) return
    setRouteComposerToIde(false)
  }, [canUseIdeBridge])

  // Subscribe only while a Claude session can actively use the bridge.
  useEffect(
    () =>
      runBridgeSubscribeEffect({
        canUseChannelBridge,
        channelBridgeOpen,
        routeComposerToBridge,
        setBridgeTranscriptEntries,
        selectedSessionTarget,
        showNotice: later.showNotice,
      }),
    [canUseChannelBridge, channelBridgeOpen, routeComposerToBridge, selectedSessionTarget?.sessionId],
  )

  // Load persisted bridge messages when selected session changes
  useEffect(
    () =>
      runLoadBridgeMessagesEffect({
        canUseChannelBridge,
        selectedSessionTarget,
        setBridgeTranscriptEntries,
        persistedBridgeCountRef,
      }),
    [canUseChannelBridge, selectedSessionTarget?.provider, selectedSessionTarget?.sessionId],
  )

  // Persist new bridge messages to disk when they arrive
  useEffect(
    () =>
      runPersistBridgeMessagesEffect({
        canUseChannelBridge,
        selectedSessionTarget,
        bridgeTranscriptEntries,
        persistedBridgeCountRef,
      }),
    [canUseChannelBridge, selectedSessionTarget?.provider, selectedSessionTarget?.sessionId, bridgeTranscriptEntries.length],
  )

  return {
    ...transcriptDiffHoverScrollTopRefGroup,
    ...recentlyWrittenKeysGroup,
    ...composerProviderGroup,
    composerHistoryScopeCell,
    setComposerHistoryScope,
    sentHistoryCell,
    composerHistoryScopeLabelCell,
    canUseChannelBridge,
    canUseIdeBridge,
    composerAutoTargetingRunning,
    attentionItemsCell,
    attentionNeedsInputCount,
    beadMarks,
    teamAttention,
    recentlyWrittenSessionsCell,
    fleetStripSegmentsCell,
    markAttentionSeen,
  } as const
}
