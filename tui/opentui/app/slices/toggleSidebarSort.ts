/** @jsxImportSource @opentui/react */
import { useCell, useDerivedCell, type ReadableCell, type Cell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import { hasCardCode, packedMarkdownLength } from '../../transcriptBodies'
import { sessionDisplayTitle } from '../../../../lib/sessionDisplayTitle'
import { hideSettledSessions, openTranscriptSessions, sessionHasTag, sessionInProjectScope } from '../../../../lib/sessionSidebarModel'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import { transcriptSearchMatches, type TranscriptIndexLookup } from '../transcriptIndex'
import type { TuiThemePalette } from '../../../theme'
import type { CliRenderer } from '@opentui/core'
import type { TeamAttention } from '../../teamAttentionStore'
import { createSidebarSessionSearch } from '../../sidebarSessionSearch'
import { hideScratchSessions } from '../../scratchSessions'
import React, { useCallback, useDeferredValue, useMemo, useRef } from 'react'
import { canonicalSpacePathCached } from '../../../../lib/spaces/state'
import { useWorkspaceCell } from '../../workspaceContext'
import { formatSessionProject, type TuiTranscriptCard } from '../../../format'
import { type TuiTranscriptView } from '../../../theme'
import { writeTuiSidebarSort, type TuiSessionDetail, type TuiSidebarSort } from '../../../../lib/tui/service'
import { useStableEvent } from '../../useStableEvent'
import { type SendState, type Session, type SubagentSummary } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { buildSyntaxStyle } from '../transcriptStyle'
import { resolveExpandedCardKeys } from '../transcriptRows'

export type UseToggleSidebarSortGroupContext = {
  setSidebarSort: React.Dispatch<React.SetStateAction<TuiSidebarSort>>
  setError: React.Dispatch<React.SetStateAction<string | null>>
  visibleTranscriptCards: TuiTranscriptCard[]
  transcriptView: TuiTranscriptView
  isChatLikeView: boolean
  expandedCardKeys: Set<string>
  collapsedCardKeys: Set<string>
  searchQueryCell: Cell<string>
  followTail: boolean
  readTranscriptCursorKey: () => string | null
  transcriptIndexByKey: TranscriptIndexLookup
  unreadBoundaryKey: string | null
  sessionDetail: TuiSessionDetail | null
  selectedSession: Session | null
  focusedSplitPaneSession: Session | null
  workspaceCwd: string
  sessions: Session[]
  composerSendState: SendState
  hasLiveText: boolean
  theme: TuiThemePalette
  renderer: CliRenderer
  railQueryCell: ReadableCell<string>
  allProjects: boolean
  /** The project's other worktrees, when the rail includes them (else empty). */
  worktreePathsCell: Cell<readonly string[]>
  includeWorktrees: boolean
  /** The rail's tag chip, or null for any tag. */
  sidebarTag: string | null
  hideScratch: boolean
  /** Set while the rail shows only open transcripts: it starts from these instead of the listed sessions. */
  openOnlySessionsCell: ReadableCell<readonly Session[] | null>
  /** Transcripts open in other Spaces, while those are lifted into this rail. */
  otherSpaceOpenSessions: readonly Session[]
  /** Pinned, running and needs-input sessions of every Space join this rail's lifted groups. */
  liftAcrossSpaces: boolean
  sidebarPinnedKeys: ReadonlySet<string>
  selectedSessionKey: string | null
  sidebarSessionActivityCell: ReadableCell<Map<string, 'waiting' | 'needs-input' | 'running'>>
  recentlyWrittenSessionsCell: ReadableCell<{ keys: ReadonlySet<string>; signature: string; nextExpiry: number | null }>
  teamAttention: TeamAttention
  showSettled: boolean
}

export function useToggleSidebarSortGroup(ctx: UseToggleSidebarSortGroupContext) {
  const {
    setSidebarSort,
    setError,
    visibleTranscriptCards,
    transcriptView,
    isChatLikeView,
    expandedCardKeys,
    collapsedCardKeys,
    searchQueryCell,
    followTail,
    readTranscriptCursorKey,
    transcriptIndexByKey,
    unreadBoundaryKey,
    sessionDetail,
    selectedSession,
    focusedSplitPaneSession,
    workspaceCwd,
    sessions,
    composerSendState,
    hasLiveText,
    theme,
    renderer,
    railQueryCell,
    allProjects,
    worktreePathsCell,
    includeWorktrees,
    sidebarTag,
    hideScratch,
    openOnlySessionsCell,
    otherSpaceOpenSessions,
    selectedSessionKey,
    liftAcrossSpaces,
    sidebarPinnedKeys,
    sidebarSessionActivityCell,
    recentlyWrittenSessionsCell,
    teamAttention,
    showSettled,
  } = ctx

  const toggleSidebarSort = useCallback(() => {
    setSidebarSort((current) => {
      const next: TuiSidebarSort = current === 'project' ? 'time' : 'project'
      void writeTuiSidebarSort(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store sidebar sort'))
      return next
    })
  }, [])

  const resolvedExpandedKeys = useMemo(
    () => resolveExpandedCardKeys(visibleTranscriptCards, transcriptView, isChatLikeView, expandedCardKeys, collapsedCardKeys),
    [collapsedCardKeys, expandedCardKeys, visibleTranscriptCards, transcriptView, isChatLikeView],
  )

  const normalizedSearchQueryCell = useDerivedCell([searchQueryCell], () => searchQueryCell.get().trim().toLowerCase(), [])
  const searchMatchesCell = useDerivedCell(
    [normalizedSearchQueryCell],
    () => transcriptSearchMatches(visibleTranscriptCards, normalizedSearchQueryCell.get()),
    [visibleTranscriptCards],
  )

  const readCursorIndex = () => {
    if (visibleTranscriptCards.length === 0) return -1
    if (followTail) return visibleTranscriptCards.length - 1
    const cursorKey = readTranscriptCursorKey()
    const index = cursorKey ? (transcriptIndexByKey.get(cursorKey) ?? -1) : -1
    if (index >= 0) return index
    return 0
  }

  const unreadBoundaryIndex = useMemo(
    () => (unreadBoundaryKey ? (transcriptIndexByKey.get(unreadBoundaryKey) ?? -1) : -1),
    [transcriptIndexByKey, unreadBoundaryKey],
  )

  const readerTitle = useMemo(
    () =>
      sessionDisplayTitle(sessionDetail?.info?.customTitle, sessionDetail?.info?.summary, selectedSession?.customTitle, selectedSession?.summary) ??
      '(untitled session)',
    [selectedSession, sessionDetail?.info],
  )

  // null (not 'unknown') so joinMeta drops it — a session whose model we can't
  // resolve shows just its project, never a dangling "· unknown".
  const readerModel = sessionDetail?.info?.currentModel ?? null

  // Git follows the focused split pane when there is one: the popover is
  // cwd-scoped, and the pane you are looking at is the repo you mean.
  const gitRepoCwd = focusedSplitPaneSession?.cwd ?? sessionDetail?.info?.cwd ?? selectedSession?.cwd ?? workspaceCwd
  // Scopes the git panel's turn list, and follows the same pane-then-selection
  // precedence as the cwd it is read alongside.
  const gitSessionId = focusedSplitPaneSession?.sessionId ?? sessionDetail?.info?.sessionId ?? selectedSession?.sessionId ?? null
  const projectCount = useMemo(() => new Set(sessions.map((session) => formatSessionProject(session))).size, [sessions])
  const liveSyntaxActive = composerSendState === 'sending' && Boolean(hasLiveText)
  const { foldedTechnicalCount, expandedSyntaxActive } = useMemo(() => {
    let foldedTechnicalCount = 0
    let expandedSyntaxActive = false
    for (const card of visibleTranscriptCards) {
      if (!card.autoFold && expandedSyntaxActive) continue
      if (resolvedExpandedKeys.has(card.key)) {
        if ((packedMarkdownLength(card) ?? card.markdownContent) || hasCardCode(card)) expandedSyntaxActive = true
      } else if (card.autoFold) foldedTechnicalCount++
    }
    return { foldedTechnicalCount, expandedSyntaxActive }
  }, [resolvedExpandedKeys, visibleTranscriptCards])
  const shouldEnableSyntaxHighlighting = liveSyntaxActive || expandedSyntaxActive
  const syntaxStyle = useMemo(
    () => (shouldEnableSyntaxHighlighting ? buildSyntaxStyle(theme, renderer.nativeScene) : null),
    [shouldEnableSyntaxHighlighting, theme, renderer],
  )
  const handoffBriefSyntaxStyle = useMemo(() => syntaxStyle ?? buildSyntaxStyle(theme, renderer.nativeScene), [syntaxStyle, theme, renderer])
  const normalizedSessionQueryCell = useDerivedCell([railQueryCell], () => railQueryCell.get().trim().toLowerCase(), [])
  const projectScopeCell = useDerivedCell(
    [worktreePathsCell],
    () => {
      const worktreePaths = worktreePathsCell.get()
      const project = canonicalSpacePathCached(workspaceCwd)
      const worktrees = (includeWorktrees ? worktreePaths : []).map(canonicalSpacePathCached)
      return (session: Session) => !!session.cwd && sessionInProjectScope(canonicalSpacePathCached(session.cwd), project, worktrees)
    },
    [workspaceCwd, includeWorktrees],
  )
  const otherSpaceOpenKeys = useMemo(() => new Set(otherSpaceOpenSessions.map(sessionKey)), [otherSpaceOpenSessions])
  // Another Space's pinned, running, open and needs-input sessions stay reachable from here.
  const isLiftedFromOtherSpaceCell = useDerivedCell(
    [sidebarSessionActivityCell, projectScopeCell],
    () => (session: Session) => {
      if (!liftAcrossSpaces || allProjects) return false
      const key = sessionKey(session)
      const activity = sidebarSessionActivityCell.get().get(key)
      return (
        (sidebarPinnedKeys.has(key) || otherSpaceOpenKeys.has(key) || activity === 'running' || activity === 'needs-input') && !projectScopeCell.get()(session)
      )
    },
    [liftAcrossSpaces, allProjects, sidebarPinnedKeys, otherSpaceOpenKeys],
  )
  const spaceSessionsCell = useDerivedCell(
    [openOnlySessionsCell, isLiftedFromOtherSpaceCell, projectScopeCell],
    () => {
      const openOnlySessions = openOnlySessionsCell.get(),
        isLiftedFromOtherSpace = isLiftedFromOtherSpaceCell.get()
      // Another Space's open transcript may be in no list here (its own provider or page).
      const listed = new Set(otherSpaceOpenSessions.length ? sessions.map(sessionKey) : [])
      const unlisted = otherSpaceOpenSessions.filter((session) => !listed.has(sessionKey(session)))
      const source = openOnlySessions ? openTranscriptSessions(openOnlySessions, sessions, sessionKey) : unlisted.length ? [...sessions, ...unlisted] : sessions
      const tagged = sidebarTag ? source.filter((session) => sessionHasTag(session, sidebarTag)) : source
      // What is open stays listed whichever project it belongs to.
      if (allProjects || openOnlySessions) return tagged
      return tagged.filter((session) => projectScopeCell.get()(session) || isLiftedFromOtherSpace(session))
    },
    [otherSpaceOpenSessions, sessions, allProjects, sidebarTag],
  )
  const searchSidebarSessionsCell = useDerivedCell([spaceSessionsCell], () => createSidebarSessionSearch(spaceSessionsCell.get()), [])
  const searchedSessionsForSidebarCell = useDerivedCell(
    [searchSidebarSessionsCell, normalizedSessionQueryCell],
    () => searchSidebarSessionsCell.get()(normalizedSessionQueryCell.get()),
    [],
  )
  // A search looks at everything: hiding scratch is about the resting list,
  // and a query that names a hidden session should still find it.
  const scratchFilterCell = useDerivedCell(
    [normalizedSessionQueryCell, searchedSessionsForSidebarCell, sidebarSessionActivityCell, recentlyWrittenSessionsCell],
    () => {
      const normalizedSessionQuery = normalizedSessionQueryCell.get(),
        searchedSessionsForSidebar = searchedSessionsForSidebarCell.get(),
        sidebarSessionActivity = sidebarSessionActivityCell.get(),
        recentlyWrittenSessions = recentlyWrittenSessionsCell.get()
      if (!hideScratch || normalizedSessionQuery) return { sessions: searchedSessionsForSidebar, hidden: 0 }
      return hideScratchSessions(searchedSessionsForSidebar, (session) => {
        const key = sessionKey(session)
        return key === selectedSessionKey || sidebarSessionActivity.has(key) || recentlyWrittenSessions.keys.has(key) || teamAttention.has(key)
      })
    },
    [hideScratch, selectedSessionKey, teamAttention],
  )
  // Settled sessions are done: out of the resting list, like the web rail's ✓,
  // until shown again or found by a search. The selected one stays, so the row
  // just settled is still there to reopen with a second `x`; so do live ones.
  const settledFilterCell = useDerivedCell(
    [normalizedSessionQueryCell, recentlyWrittenSessionsCell, scratchFilterCell, sidebarSessionActivityCell],
    () => {
      const scratchFilter = scratchFilterCell.get(),
        normalizedSessionQuery = normalizedSessionQueryCell.get(),
        sidebarSessionActivity = sidebarSessionActivityCell.get(),
        recentlyWrittenSessions = recentlyWrittenSessionsCell.get()
      const source = scratchFilter.sessions
      if (showSettled || normalizedSessionQuery) return { sessions: source, hidden: 0 }
      return hideSettledSessions(source, (session) => {
        const key = sessionKey(session)
        return key === selectedSessionKey || sidebarSessionActivity.has(key) || recentlyWrittenSessions.keys.has(key)
      })
    },
    [selectedSessionKey, showSettled],
  )
  const filteredSessionsForSidebarCell = useDerivedCell([settledFilterCell], () => settledFilterCell.get().sessions, [])
  // Some providers expose subagents inside a parent transcript instead of as
  // durable child sessions. Fetch their lightweight summaries lazily for the
  // currently open session. Providers with real children (OpenCode/Codex) are
  // already represented through parentSessionId and return no summaries here.
  // Read in the transcript worker, which already holds the provider graph. A
  // session that turns out to have none is remembered outside state: most have
  // none, and a new map per selection rebuilt every sidebar row.
  const collapsedSubagentParentsCell = useWorkspaceCell<string[]>('collapsedSubagentParents', []),
    setCollapsedSubagentParents = collapsedSubagentParentsCell.set
  const collapsedSubagentSetCell = useDerivedCell([collapsedSubagentParentsCell], () => new Set(collapsedSubagentParentsCell.get()), [])
  const [subagentTranscriptSelection, setSubagentTranscriptSelection] = useDistinctState<{ parent: Session; agent: SubagentSummary } | null>(null)
  const toggleSidebarSubagents = useStableEvent((parent: Session) => {
    const key = sessionKey(parent)
    setCollapsedSubagentParents((previous) => (previous.includes(key) ? previous.filter((value) => value !== key) : [...previous, key]))
  })
  const providerSubagentSummariesCell = useCell<Map<string, SubagentSummary[]>>(new Map()),
    setProviderSubagentSummaries = providerSubagentSummariesCell.set
  const subagentSummariesReadRef = useRef(new Set<string>())

  return {
    toggleSidebarSort,
    resolvedExpandedKeys,
    normalizedSearchQueryCell,
    searchMatchesCell,
    readCursorIndex,
    unreadBoundaryIndex,
    readerTitle,
    readerModel,
    gitRepoCwd,
    gitSessionId,
    shouldEnableSyntaxHighlighting,
    syntaxStyle,
    handoffBriefSyntaxStyle,
    normalizedSessionQueryCell,
    spaceSessionsCell,
    isLiftedFromOtherSpaceCell,
    scratchFilterCell,
    settledFilterCell,
    filteredSessionsForSidebarCell,
    setCollapsedSubagentParents,
    collapsedSubagentSetCell,
    subagentTranscriptSelection,
    setSubagentTranscriptSelection,
    toggleSidebarSubagents,
    providerSubagentSummariesCell,
    setProviderSubagentSummaries,
    subagentSummariesReadRef,
  }
}
