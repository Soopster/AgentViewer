/** @jsxImportSource @opentui/react */
import type { RefObject } from 'react'
import { tabStripActivity } from '../../tabStrip'
import React from 'react'
import { type CliRenderer, type TabSelectOption, type TabSelectRenderable } from '@opentui/core'
import { TAB_SPINNER_FRAMES } from '../chrome'
import { startTabSpinner, TAB_SPINNER_MARK } from '../tabSpinner'
import { type Dispatch, type SetStateAction } from 'react'
import { createLazyTranscriptIndexLookup, type TranscriptIndexLookup } from '../transcriptIndex'
import type { LiveSubagentSession } from '../../../../lib/subagentActivity'
import { type OpenCodeTodo } from '../../../../lib/taskRegistry'
import { type TuiTranscriptCard } from '../../../format'
import { type TuiSessionReaderState } from '../../../../lib/tuiState'
import { sessionKey } from '../sessionList'
import { keepEmpty } from '../collections'
import { type MutableRefObject } from 'react'
import { type TranscriptWindowPosition } from '../../transcriptWindowState'
import { workspaceStorageKey } from '../../workspaceContext'
import { readTuiSessionReaderState } from '../../../../lib/tui/service'
import { sameKeys } from '../collections'
import { type Session } from '../../../../lib/types'
import { DETAIL_REFRESH_MS } from '../timing'
import { NEIGHBOR_PREFETCH_DELAY_MS, NEXT_PREFETCH_DELAY_MS } from '../timing'
import { type TranscriptSessionLoader } from '../../transcriptSessionLoader'
import { noteTuiNavLatency } from '../../metricsLogger'
import { TranscriptDetailCache } from '../../transcriptDetailCache'
import { type TuiDensity } from '../../../theme'
import { type TuiSessionDetail } from '../../../../lib/tui/service'
import { sessionTranscriptUpdatedAt } from '../../sessionRefreshPolicy'
import { DETAIL_OPEN_CACHED_DELAY_MS } from '../timing'
import { type WaitingSession } from '../../../../lib/sessionRuntime'
import { type BrumbyAttentionNote } from '../../../../lib/brumbyAttention'
import { readTuiRuntimeActivity } from '../../../../lib/tui/service'
import { type AgentProvider, type RunningSessionRef } from '../../../../lib/types'
import { extractPendingPermissions, type PendingPermission } from '../../../../lib/permissions'
import { join } from 'node:path'
import { type LiveTurnBaseline, type RunningRegistryEntry } from '../types'
import { livePollMs, openDelayMs, prefetchRadius, prefetchesNextOnly } from '../behavior'
import { sameJson } from '../perf'
import { readTuiSubagentSummaries } from '../../../../lib/tui/reads'
import { readTuiSubagentSummariesAsync } from '../../sessionDetailWorkerClient'
import { type SubagentSummary } from '../../../../lib/types'
import { SUBAGENT_SUMMARY_CACHE_LIMIT } from '../layoutConstants'

export type OptionsEffectContext = {
  renderer: CliRenderer
  tabSelectRef: React.RefObject<TabSelectRenderable | null>
  runningTabKeys: Set<string>
  tabOptions: TabSelectOption[]
  tabWidth: number
  /** The view's running-tab mark (tui/viewSpec.ts `tabActivity`). */
  activity?: 'spinner' | 'dot' | 'off'
  truncate?: 'end' | 'middle'
}

export function runOptionsEffect(ctx: OptionsEffectContext) {
  const { renderer, tabSelectRef, runningTabKeys, tabOptions, tabWidth, activity = 'spinner', truncate = 'end' } = ctx
  const instance = tabSelectRef.current
  if (!instance) return undefined
  if (runningTabKeys.size === 0 || activity === 'off') {
    // Nothing is running: hand back exactly what React rendered, or the last
    // frame drawn stays frozen on a tab that has finished.
    instance.setOptions(tabOptions)
    return undefined
  }
  // Either way the names are set once: a spinner turns its own cell (tabSpinner.ts).
  const mark = activity === 'dot' ? '●' : TAB_SPINNER_MARK
  instance.setOptions(
    tabOptions.map((option) =>
      option.value != null && runningTabKeys.has(option.value as string)
        ? { ...option, name: tabStripActivity(option.name, tabWidth, mark, truncate) }
        : option,
    ),
  )
  return activity === 'dot' ? undefined : startTabSpinner(renderer, instance, runningTabKeys, TAB_SPINNER_FRAMES)
}

export type TranscriptScrollSyncEffectContext = {
  transcriptCards: TuiTranscriptCard[]
  previousTranscriptRef: React.RefObject<{ sessionKey: string | null; length: number; lastKey: string | null }>
  committedSessionKey: string | null
  setTranscriptCursorKey: (action: string | null | ((previous: string | null) => string | null)) => void
  setPendingNewCount: React.Dispatch<React.SetStateAction<number>>
  setUnreadBoundaryKey: React.Dispatch<React.SetStateAction<string | null>>
  restoredReaderState: RestoredReaderState
  transcriptIndexByKey: TranscriptIndexLookup
  visibleTranscriptCards: TuiTranscriptCard[]
  setFollowTail: React.Dispatch<React.SetStateAction<boolean>>
  setResumeMarkerKey: React.Dispatch<React.SetStateAction<string | null>>
  setComposerLiveTodos: React.Dispatch<React.SetStateAction<OpenCodeTodo[]>>
  followTail: boolean
  readCursorIndex: () => number
}

export function runTranscriptScrollSyncEffect(ctx: TranscriptScrollSyncEffectContext) {
  const {
    transcriptCards,
    previousTranscriptRef,
    committedSessionKey,
    setTranscriptCursorKey,
    setPendingNewCount,
    setUnreadBoundaryKey,
    restoredReaderState,
    transcriptIndexByKey,
    visibleTranscriptCards,
    setFollowTail,
    setResumeMarkerKey,
    setComposerLiveTodos,
    followTail,
    readCursorIndex,
  } = ctx
  const currentLength = transcriptCards.length
  const currentLastKey = transcriptCards.at(-1)?.key ?? null
  const previous = previousTranscriptRef.current
  const sameSession = previous.sessionKey === committedSessionKey

  if (currentLength === 0) {
    setTranscriptCursorKey(null)
    setPendingNewCount(0)
    setUnreadBoundaryKey(null)
    previousTranscriptRef.current = { sessionKey: committedSessionKey, length: 0, lastKey: null }
    return
  }

  if (!sameSession) {
    if (restoredReaderState.sessionKey !== committedSessionKey || !restoredReaderState.loaded) return
    const restoredState = restoredReaderState.state
    if (restoredState?.followTail === false) {
      const restoredIndex = restoredState.cursorKey ? (transcriptIndexByKey.get(restoredState.cursorKey) ?? -1) : -1
      const targetIndex = restoredIndex >= 0 ? restoredIndex : 0
      setTranscriptCursorKey(visibleTranscriptCards[targetIndex]?.key ?? visibleTranscriptCards[0].key)
      setFollowTail(false)
      setPendingNewCount(0)
      setUnreadBoundaryKey(null)
      setResumeMarkerKey(restoredState.cursorKey)
    } else {
      setTranscriptCursorKey(visibleTranscriptCards[visibleTranscriptCards.length - 1].key)
      setComposerLiveTodos(keepEmpty)
      setFollowTail(true)
      setPendingNewCount(0)
      setUnreadBoundaryKey(null)
      setResumeMarkerKey(null)
    }
    previousTranscriptRef.current = { sessionKey: committedSessionKey, length: currentLength, lastKey: currentLastKey }
    return
  }

  if (followTail) {
    setTranscriptCursorKey(visibleTranscriptCards[visibleTranscriptCards.length - 1].key)
    setPendingNewCount(0)
    setUnreadBoundaryKey(null)
    previousTranscriptRef.current = { sessionKey: committedSessionKey, length: currentLength, lastKey: currentLastKey }
    return
  }

  // Detached readers need append accounting, but do not allocate a second
  // full key array. The scan is limited to this paused-reader path; the
  // common tail-following live stream above remains O(1).
  const previousLastIndex = previous.lastKey ? transcriptCards.findIndex((card) => card.key === previous.lastKey) : -1
  const appendedCount = previousLastIndex >= 0 ? currentLength - previousLastIndex - 1 : 0

  if (appendedCount > 0) {
    setPendingNewCount(appendedCount)
    setUnreadBoundaryKey((current) => {
      if (current && transcriptCards.some((card) => card.key === current)) return current
      return transcriptCards[previousLastIndex + 1]?.key ?? null
    })
  }

  setTranscriptCursorKey((current) => {
    if (current && transcriptCards.some((card) => card.key === current)) return current
    return visibleTranscriptCards[Math.max(readCursorIndex(), 0)]?.key ?? visibleTranscriptCards[0].key
  })
  previousTranscriptRef.current = { sessionKey: committedSessionKey, length: currentLength, lastKey: currentLastKey }
  // cursorIndex is intentionally omitted from deps: the effect reconciles
  // cursor/pending state when transcriptCards changes, and the cursorIndex
  // fallback only fires when the current cursor key is missing from the new
  // card list. Re-running on every j/k keystroke would do O(n) indexOf +
  // includes work over the full transcript for a no-op setter result.
  // eslint-disable-next-line react-hooks/exhaustive-deps
}

export type ExpansionResetEffectContext = {
  transcriptCards: TuiTranscriptCard[]
  setExpandedCardKeys: React.Dispatch<React.SetStateAction<Set<string>>>
  setCollapsedCardKeys: React.Dispatch<React.SetStateAction<Set<string>>>
}

export function runExpansionResetEffect(ctx: ExpansionResetEffectContext) {
  const { transcriptCards, setExpandedCardKeys, setCollapsedCardKeys } = ctx
  // The common case has no overrides. Defer looking up keys until an
  // updater actually needs them, sharing the reader's immutable index.
  const allowed = createLazyTranscriptIndexLookup(transcriptCards)
  const prune = (current: Set<string>) => {
    let next: Set<string> | undefined
    for (const key of current) {
      if (allowed.get(key) !== undefined) continue
      next ??= new Set(current)
      next.delete(key)
    }
    return next ?? current
  }
  setExpandedCardKeys(prune)
  setCollapsedCardKeys(prune)
}

export type TranscriptCursorEffectContext = {
  committedSessionKey: string | null
  tabReaderPositionsRef: React.MutableRefObject<Map<string, TranscriptWindowPosition>>
  setTranscriptCursorKey: (action: string | null | ((previous: string | null) => string | null)) => void
  setExpandedCardKeys: React.Dispatch<React.SetStateAction<Set<string>>>
  setCollapsedCardKeys: React.Dispatch<React.SetStateAction<Set<string>>>
  setFollowTail: React.Dispatch<React.SetStateAction<boolean>>
  setPendingNewCount: React.Dispatch<React.SetStateAction<number>>
  setUnreadBoundaryKey: React.Dispatch<React.SetStateAction<string | null>>
  setResumeMarkerKey: React.Dispatch<React.SetStateAction<string | null>>
  setSearchMode: React.Dispatch<React.SetStateAction<boolean>>
  setScrollbackExpanded: React.Dispatch<React.SetStateAction<boolean>>
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>
  setSearchMatchIndex: React.Dispatch<React.SetStateAction<number>>
  restoredReaderStateRef: React.RefObject<RestoredReaderState>
  /** Places and saves the reader from a state that arrived after this effect ran. */
  applyRestoredReaderState: () => void
  workspaceId: string
}

export type RestoredReaderState = { sessionKey: string | null; loaded: boolean; state: TuiSessionReaderState | null }
export function runTranscriptCursorEffect(ctx: TranscriptCursorEffectContext) {
  const {
    committedSessionKey,
    tabReaderPositionsRef,
    setTranscriptCursorKey,
    setExpandedCardKeys,
    setCollapsedCardKeys,
    setFollowTail,
    setPendingNewCount,
    setUnreadBoundaryKey,
    setResumeMarkerKey,
    setSearchMode,
    setScrollbackExpanded,
    setSearchQuery,
    setSearchMatchIndex,
    restoredReaderStateRef,
    applyRestoredReaderState,
    workspaceId,
  } = ctx
  let cancelled = false
  const saved = committedSessionKey ? tabReaderPositionsRef.current.get(committedSessionKey) : undefined

  setTranscriptCursorKey(saved?.state.cursorKey ?? null)
  setExpandedCardKeys((current) => (sameKeys(current, saved?.state.expandedKeys) ? current : new Set(saved?.state.expandedKeys)))
  setCollapsedCardKeys((current) => (sameKeys(current, saved?.state.collapsedKeys) ? current : new Set(saved?.state.collapsedKeys)))
  setFollowTail(saved?.state.followTail ?? true)
  setPendingNewCount(0)
  setUnreadBoundaryKey(null)
  setResumeMarkerKey(null)
  setSearchMode(false)
  setScrollbackExpanded(saved?.scrollbackExpanded ?? false)
  setSearchQuery(saved?.searchQuery ?? '')
  setSearchMatchIndex(saved?.searchMatchIndex ?? 0)
  restoredReaderStateRef.current = {
    sessionKey: committedSessionKey,
    loaded: saved !== undefined || committedSessionKey == null,
    state: saved?.state ?? null,
  }

  if (saved) {
    return () => {
      cancelled = true
    }
  }

  if (!committedSessionKey) {
    return () => {
      cancelled = true
    }
  }

  void (async () => {
    try {
      const state = await readTuiSessionReaderState(workspaceStorageKey(workspaceId, committedSessionKey))
      if (cancelled) return
      restoredReaderStateRef.current = { sessionKey: committedSessionKey, loaded: true, state }
      if (state) {
        setExpandedCardKeys((current) => (sameKeys(current, state.expandedKeys) ? current : new Set(state.expandedKeys)))
        setCollapsedCardKeys((current) => (sameKeys(current, state.collapsedKeys) ? current : new Set(state.collapsedKeys)))
        if (state.followTail === false) {
          setTranscriptCursorKey(state.cursorKey)
          setFollowTail(false)
          setResumeMarkerKey(state.cursorKey)
        }
      }
    } catch {
      if (cancelled) return
      restoredReaderStateRef.current = { sessionKey: committedSessionKey, loaded: true, state: null }
    }
    applyRestoredReaderState()
  })()

  return () => {
    cancelled = true
  }
}

export type DetailRefreshIntervalEffectContext = {
  bootstrapped: boolean
  selectedSessionTarget: Session | null
  selectedSession: Session | null
  providerSwitchRef: React.RefObject<boolean>
  composerActiveRef: React.RefObject<boolean>
  composerDraftRef: React.RefObject<string>
  searchModeRef: React.RefObject<boolean>
  sessionSearchModeRef: React.RefObject<boolean>
  refreshSelectedSessionDetail: (session: Session, foreground?: boolean) => Promise<void>
}

export function runDetailRefreshIntervalEffect(ctx: DetailRefreshIntervalEffectContext) {
  const {
    bootstrapped,
    selectedSessionTarget,
    selectedSession,
    providerSwitchRef,
    composerActiveRef,
    composerDraftRef,
    searchModeRef,
    sessionSearchModeRef,
    refreshSelectedSessionDetail,
  } = ctx
  if (!bootstrapped || !selectedSessionTarget || selectedSession?.isPending) return undefined
  let active = true
  const interval = setInterval(() => {
    if (!active || providerSwitchRef.current) return
    // Skip background polls during active typing/searching — the poll's
    // startTransition can interleave with input handling and cause stutter.
    // The next tick after the user stops typing picks up any new content
    // (and a focused refresh on entering search-mode already fires).
    if (composerActiveRef.current && composerDraftRef.current.length > 0) return
    if (searchModeRef.current || sessionSearchModeRef.current) return
    void refreshSelectedSessionDetail(selectedSessionTarget, false)
  }, DETAIL_REFRESH_MS)
  return () => {
    active = false
    clearInterval(interval)
  }
}

export type OverlaySettleEffectContext = {
  bootstrapped: boolean
  committedSessionKey: string | null
  sidebarSessionEntriesRef: React.RefObject<Session[]>
  foregroundLoadInFlightRef: React.RefObject<boolean>
  pendingForegroundLoadRef: React.RefObject<Session | null>
  selectedSessionKeyRef: React.RefObject<string | null>
  prefetchSessionDetail: (session: Session) => Promise<void>
}

/** The session settled on before this one, which says which way the list is being walked. */
let settledBefore: string | null = null

export function runOverlaySettleEffect(ctx: OverlaySettleEffectContext) {
  const {
    bootstrapped,
    committedSessionKey,
    sidebarSessionEntriesRef,
    foregroundLoadInFlightRef,
    pendingForegroundLoadRef,
    selectedSessionKeyRef,
    prefetchSessionDetail,
  } = ctx
  if (!bootstrapped || !committedSessionKey || !prefetchRadius()) return undefined
  let cancelled = false
  const cameFrom = settledBefore
  settledBefore = committedSessionKey
  const run = async () => {
    const sessionEntries = sidebarSessionEntriesRef.current
    const idx = sessionEntries.findIndex((session) => sessionKey(session) === committedSessionKey)
    if (idx < 0) return
    if (prefetchesNextOnly()) {
      const next = sessionEntries[sessionEntries.findIndex((session) => sessionKey(session) === cameFrom) > idx ? idx - 1 : idx + 1]
      if (cancelled || !next || next.isPending || foregroundLoadInFlightRef.current || pendingForegroundLoadRef.current) return
      if (selectedSessionKeyRef.current === committedSessionKey) await prefetchSessionDetail(next)
      return
    }
    const neighbors: Session[] = []
    for (let distance = 1; distance <= prefetchRadius(); distance++) {
      const below = sessionEntries[idx + distance]
      if (below && !below.isPending) neighbors.push(below)
      const above = sessionEntries[idx - distance]
      if (above && !above.isPending) neighbors.push(above)
    }
    for (const neighbor of neighbors) {
      if (cancelled) return
      // Yield to real work: an open in flight (or queued), or the user has
      // already scrubbed off the settled session.
      if (foregroundLoadInFlightRef.current || pendingForegroundLoadRef.current) return
      if (selectedSessionKeyRef.current !== committedSessionKey) return
      await prefetchSessionDetail(neighbor)
    }
  }
  const timer = setTimeout(
    () => {
      void run()
    },
    prefetchesNextOnly() ? NEXT_PREFETCH_DELAY_MS : NEIGHBOR_PREFETCH_DELAY_MS,
  )
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}

export type SessionDetailLoadEffectContext = {
  bootstrapped: boolean
  selectedSessionTarget: Session | null
  selectedSession: Session | null
  setSessionDetail: React.Dispatch<React.SetStateAction<TuiSessionDetail | null>>
  setLoadingDetail: React.Dispatch<React.SetStateAction<boolean>>
  setError: React.Dispatch<React.SetStateAction<string | null>>
  navSelectStartRef: React.RefObject<{ key: string; at: number } | null>
  sessionsByKeyRef: React.RefObject<Map<string, Session>>
  loader: TranscriptSessionLoader
  densityRef: React.RefObject<TuiDensity>
  showToolCallsRef: React.RefObject<boolean>
  sessionDetailMtimeRef: React.RefObject<Map<string, number>>
  sessionDetailCacheRef: React.RefObject<TranscriptDetailCache>
  awaitingPersistedTurnRef: React.MutableRefObject<boolean>
  liveTranscriptBaselineRef: React.RefObject<Map<string, LiveTurnBaseline>>
  refreshSelectedSessionDetail: (session: Session, foreground?: boolean) => Promise<void>
  /** The session the rail opened in the render that selected it. */
  browsedSessionOpenedRef: React.RefObject<string | null>
}

export function runSessionDetailLoadEffect(ctx: SessionDetailLoadEffectContext) {
  const {
    bootstrapped,
    selectedSessionTarget,
    selectedSession,
    setSessionDetail,
    setLoadingDetail,
    setError,
    navSelectStartRef,
    sessionsByKeyRef,
    loader,
    densityRef,
    showToolCallsRef,
    sessionDetailMtimeRef,
    sessionDetailCacheRef,
    awaitingPersistedTurnRef,
    liveTranscriptBaselineRef,
    refreshSelectedSessionDetail,
    browsedSessionOpenedRef,
  } = ctx
  if (!bootstrapped) return
  const alreadyOpened = browsedSessionOpenedRef.current
  browsedSessionOpenedRef.current = null
  if (!selectedSessionTarget || (selectedSession?.isPending && !selectedSession.conversationId)) {
    setSessionDetail(null)
    setLoadingDetail(false)
    setError((current) => (current?.startsWith('Failed to load session detail') ? null : current))
    return
  }

  // Debounce the actual open so rapid scrubbing through the sidebar doesn't
  // load + reformat a transcript for every session passed through. The
  // cleanup clears the pending timer when the selection changes again, so
  // only the session we land on (and hold for the delay chosen below) renders.
  // The previously-shown transcript stays visible during the wait — no flash.
  const target = selectedSessionTarget
  const navStartedAt = performance.now()
  const targetKey = sessionKey(target)
  if (alreadyOpened === targetKey) return
  navSelectStartRef.current = { key: targetKey, at: navStartedAt }
  const targetLastModified = sessionTranscriptUpdatedAt(target, sessionsByKeyRef.current.get(targetKey))
  const shared = loader.peek(target, densityRef.current, showToolCallsRef.current)
  const recordedMtime = shared?.revision ?? sessionDetailMtimeRef.current.get(targetKey)
  // Mirrors refreshSelectedSessionDetail's cached-and-unchanged fast path: if
  // that branch will fire, this open does no work and deserves no wait.
  const opensFromCache =
    (Boolean(shared) || sessionDetailCacheRef.current.has(targetKey)) &&
    typeof targetLastModified === 'number' &&
    recordedMtime != null &&
    recordedMtime >= targetLastModified &&
    !awaitingPersistedTurnRef.current &&
    !liveTranscriptBaselineRef.current.has(targetKey)
  const open = () => {
    noteTuiNavLatency('select-to-open', performance.now() - navStartedAt)
    void refreshSelectedSessionDetail(target, true)
  }
  // Join the selection effect's state updates on a cache hit. Even a
  // zero-delay timer can push the new transcript into a later frame.
  // The first session of a launch is not being scrubbed past either.
  const delay = opensFromCache || sessionDetailMtimeRef.current.size === 0 ? DETAIL_OPEN_CACHED_DELAY_MS : openDelayMs()
  if (delay === 0 && opensFromCache) return open()
  const timer = setTimeout(open, delay)
  return () => clearTimeout(timer)
}

export type RunningRegistryEffectContext = {
  registryPollInFlightRef: React.RefObject<boolean>
  setRunningRegistryReady: React.Dispatch<React.SetStateAction<boolean>>
  setWaitingSessions: React.Dispatch<React.SetStateAction<WaitingSession[]>>
  setBrumbyAttentionNotes: React.Dispatch<React.SetStateAction<BrumbyAttentionNote[]>>
  setLiveSubagents: React.Dispatch<React.SetStateAction<LiveSubagentSession[]>>
  runningRegistryByKeyRef: React.RefObject<
    Map<
      string,
      {
        sessionId: string
        provider: AgentProvider
        providerInstanceId?: string
        pendingPrompts: Record<string, unknown>[]
        pendingPermissions: Record<string, unknown>[]
      }
    >
  >
  composerAbortRef: React.MutableRefObject<AbortController | null>
  ownedTurnKeyRef: React.MutableRefObject<string | null>
  ownsComposerStream: (key: string) => boolean
  reattachMarksRef: React.RefObject<Map<string, RunningSessionRef>>
  markSessionRunning: (ref: RunningSessionRef) => void
  clearSessionRunning: (ref: RunningSessionRef) => void
  selectedSessionKeyRef: React.RefObject<string | null>
  recordAttentionTurnDone: (ref: RunningSessionRef) => void
  setBackgroundPrompts: React.Dispatch<React.SetStateAction<PendingPermission[]>>
  attentionNotifiedRef: React.RefObject<Set<string>>
  notifyAttention: (title: string, sessionId: string, sessionProvider: AgentProvider) => void
  reconcileSelectedRunningRegistry: (runningByKey: Map<string, RunningRegistryEntry>, ownedKey: string | null) => void
}

export function runRunningRegistryEffect(ctx: RunningRegistryEffectContext) {
  const {
    registryPollInFlightRef,
    setRunningRegistryReady,
    setWaitingSessions,
    setBrumbyAttentionNotes,
    setLiveSubagents,
    runningRegistryByKeyRef,
    composerAbortRef,
    ownedTurnKeyRef,
    ownsComposerStream,
    reattachMarksRef,
    markSessionRunning,
    clearSessionRunning,
    selectedSessionKeyRef,
    recordAttentionTurnDone,
    setBackgroundPrompts,
    attentionNotifiedRef,
    notifyAttention,
    reconcileSelectedRunningRegistry,
  } = ctx
  const poll = async () => {
    if (registryPollInFlightRef.current) return
    registryPollInFlightRef.current = true
    let activity: Awaited<ReturnType<typeof readTuiRuntimeActivity>>
    try {
      activity = await readTuiRuntimeActivity()
    } catch {
      return // registry probe is best-effort
    } finally {
      registryPollInFlightRef.current = false
    }
    const entries = activity.running
    setRunningRegistryReady(true)
    // Every poll reads fresh arrays, and storing one re-renders the whole
    // root — every ~1.5s for as long as the app is open, whether or not
    // anything changed. They are small; keep the previous array when equal.
    setWaitingSessions((prev) => (sameJson(prev, activity.waiting) ? prev : activity.waiting))
    setBrumbyAttentionNotes((prev) => (sameJson(prev, activity.attention) ? prev : activity.attention))
    // An attached daemon from before this field sends none.
    const subagents = activity.subagents ?? []
    setLiveSubagents((prev) => (sameJson(prev, subagents) ? prev : subagents))
    const runningByKey = new Map(entries.map((entry) => [sessionKey(entry), entry]))
    runningRegistryByKeyRef.current = runningByKey
    const ownedKey = composerAbortRef.current ? ownedTurnKeyRef.current : null
    const waitingKeys = new Set(activity.waiting.map((entry) => sessionKey(entry)))

    // Sidebar liveness for turns nobody owns (started before a session
    // switch, or surviving a dead stream).
    for (const [key, entry] of runningByKey) {
      if (ownsComposerStream(key) || reattachMarksRef.current.has(key)) continue
      const ref: RunningSessionRef = { sessionId: entry.sessionId, provider: entry.provider, providerInstanceId: entry.providerInstanceId }
      reattachMarksRef.current.set(key, ref)
      markSessionRunning(ref)
    }
    for (const [key, ref] of reattachMarksRef.current) {
      if (runningByKey.has(key)) continue
      reattachMarksRef.current.delete(key)
      clearSessionRunning(ref)
      // An unowned turn just finished — surface it in the attention inbox
      // unless the user is already looking at that session.
      if (key !== selectedSessionKeyRef.current && !waitingKeys.has(key)) recordAttentionTurnDone(ref)
    }

    const selectedKey = selectedSessionKeyRef.current

    // Prompts blocking running turns on OTHER sessions feed the attention
    // inbox (the selected session's prompts reconcile into
    // pendingPermissions below). Notify once per prompt — these are exactly
    // the "an agent is waiting on you and you can't see it" moments.
    const background: PendingPermission[] = []
    for (const [key, entry] of runningByKey) {
      if (ownsComposerStream(key) || key === selectedKey) continue
      const permissionPayloads =
        entry.pendingPermissions.length > 0
          ? entry.pendingPermissions
          : entry.pendingPrompts.map((data) => ({
              type: 'claude_permission',
              event: { type: 'permission.requested', data },
            }))
      background.push(...extractPendingPermissions(permissionPayloads, entry))
    }
    setBackgroundPrompts((prev) => {
      const nextIds = background.map((p) => p.id).join('|')
      return nextIds === prev.map((p) => p.id).join('|') ? prev : background
    })
    const liveIds = new Set(background.map((p) => p.id))
    for (const id of attentionNotifiedRef.current) {
      if (!liveIds.has(id)) attentionNotifiedRef.current.delete(id)
    }
    for (const prompt of background) {
      if (attentionNotifiedRef.current.has(prompt.id)) continue
      attentionNotifiedRef.current.add(prompt.id)
      notifyAttention(prompt.title, prompt.sessionId ?? '', prompt.provider ?? 'claude')
    }

    reconcileSelectedRunningRegistry(runningByKey, ownedKey)
  }
  void poll()
  // Re-armed each tick, so a change of the view's live-turn check rate applies at the next one.
  let timer: ReturnType<typeof setTimeout>
  const arm = () => {
    timer = setTimeout(() => {
      void poll()
      arm()
    }, livePollMs())
  }
  arm()
  return () => clearTimeout(timer)
}

export type ProviderSubagentSummariesEffectContext = {
  selectedSessionTarget: Session | null
  subagentSummariesReadRef: React.RefObject<Set<string>>
  setProviderSubagentSummaries: React.Dispatch<React.SetStateAction<Map<string, SubagentSummary[]>>>
}

export function runProviderSubagentSummariesEffect(ctx: ProviderSubagentSummariesEffectContext) {
  const { selectedSessionTarget, subagentSummariesReadRef, setProviderSubagentSummaries } = ctx
  const target = selectedSessionTarget
  if (!target) return
  const cacheKey = sessionKey(target)
  const read = subagentSummariesReadRef.current
  const live = target.provider === 'pi' || target.provider === 'opencode'
  if (!live && read.has(cacheKey)) return
  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const poll = async () => {
    try {
      const subagents = live
        ? await readTuiSubagentSummaries(target.sessionId, target.provider, target.providerInstanceId)
        : await readTuiSubagentSummariesAsync(target)
      if (cancelled) return
      read.add(cacheKey)
      if (read.size > SUBAGENT_SUMMARY_CACHE_LIMIT) read.delete(read.values().next().value!)
      setProviderSubagentSummaries((previous) => {
        const old = previous.get(cacheKey) ?? []
        if (JSON.stringify(old) === JSON.stringify(subagents)) return previous
        const next = new Map(previous)
        if (subagents.length) next.set(cacheKey, subagents)
        else next.delete(cacheKey)
        for (const key of next.keys()) if (next.size > SUBAGENT_SUMMARY_CACHE_LIMIT && key !== cacheKey) next.delete(key)
        return next
      })
    } catch {
      /* A provider can temporarily lose its connection. Retry live reads. */
    } finally {
      if (live && !cancelled)
        timer = setTimeout(() => {
          void poll()
        }, 5000)
    }
  }
  void poll()
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}
