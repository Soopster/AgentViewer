/** @jsxImportSource @opentui/react */
// The session rail's preferences and pins, the selected session, and the transcript loaded for it.
import { NO_SESSIONS, workspaceOpenSessions } from './shared'
import { useSidebarPreferenceState } from '../state/sidebarPreferenceState'
import { viewTabDisplay } from '../../../viewSpec'
import { horizontalTabBarHeight } from '../../tabStrip'
import { useMemo, useEffect, useRef, useLayoutEffect } from 'react'
import { popularSessionTags } from '../../../../lib/sessionSidebarModel'
import { useCell } from '../../cell'
import { peekTuiWorktreePaths, readTuiWorktreePaths, updateTuiSessionInbox, type TuiSessionDetail } from '../../../../lib/tui/service'
import { sameJson } from '../perf'
import { useSteadyValue } from '../../../../lib/plugins/steady'
import { sessionKey, sessionDetailOwnerKeys } from '../sessionList'
import type { Session, ProviderSelection } from '../../../../lib/types'
import { useStableEvent } from '../../useStableEvent'
import { useRailBrowse } from '../railBrowse'
import { useTranscriptSessionLoader } from '../../useTranscriptSessionLoader'
import { useDistinctState } from '../../useDistinctState'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { Later } from './later'

const NO_WORKTREES: readonly string[] = []
const NO_PROVIDERS: ProviderSelection[] = []

export type SessionSelection = ReturnType<typeof useSessionSelection>

export function useSessionSelection({ props, shell, later }: { props: WorkspaceProps; shell: WorkspaceShell; later: Later }) {
  const { selectedSessionKey, setSelectedSessionKeyState, setComposerPaneTargetKey } = props
  const {
    workspaceContext,
    workspaceId,
    workspaceCwd,
    spacesState,
    workspacesEnabled,
    allProjects,
    includeWorktrees,
    liftAcrossSpaces,
    provider,
    density,
    viewSpec,
    legacySidebarPinnedKeys,
    dropLegacyPin,
  } = shell

  const sidebarPreferenceState = useSidebarPreferenceState()
  const { showToolCalls: globalShowToolCalls, surfacePanelPlacement: globalSurfacePanelPlacement, sessions, setSessions } = sidebarPreferenceState
  // A custom view may pin tool calls shown or hidden; X still toggles the global setting.
  const showToolCalls = viewSpec.showToolCalls ?? globalShowToolCalls
  const tabDisplay = viewTabDisplay(viewSpec)
  const TAB_BAR_HEIGHT = horizontalTabBarHeight(tabDisplay.tabStyle, tabDisplay.tabHover)
  // The rail's tag chips: the most used tags across the provider's sessions.
  const sidebarTags = useMemo(() => popularSessionTags(sessions), [sessions])
  // The project's worktrees, read only while the rail is scoped to the project and includes them.
  // Seeded from the last read, so a workspace switch draws the rail's scope at once instead of after a spawn.
  const worktreePathsCell = useCell<readonly string[]>(() => (workspaceCwd && peekTuiWorktreePaths(workspaceCwd)) || NO_WORKTREES),
    setWorktreePaths = worktreePathsCell.set
  useEffect(() => {
    if (allProjects || !includeWorktrees || !workspaceCwd) return
    let cancelled = false
    void readTuiWorktreePaths(workspaceCwd)
      .then((paths) => {
        if (!cancelled) setWorktreePaths((current) => (sameJson(current, paths) ? current : paths))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [allProjects, includeWorktrees, workspaceCwd])
  // Pins are the session inbox's (`inbox.pinnedAt`), the same pins the web's ★
  // sets, so pinning in either UI shows in both. Workspace pins kept from before
  // still count until unpinned, which moves them out of the workspace for good.
  // Every switch makes a new `spaces`; the rail rebuilds its rows only when what it takes from it differs.
  const pinnedKeyList = useSteadyValue(
    useMemo(() => {
      const keys = new Set(legacySidebarPinnedKeys)
      for (const session of sessions) if (session.inbox?.pinnedAt !== undefined) keys.add(sessionKey(session))
      // Other Spaces' older workspace pins count too when their pinned sessions are lifted here.
      if (liftAcrossSpaces && workspacesEnabled) {
        for (const space of spacesState.spaces)
          for (const workspace of space.workspaces) {
            const pinned = (workspace.values['sidebar:preferences'] as { pinned?: unknown } | undefined)?.pinned
            if (Array.isArray(pinned)) for (const key of pinned) if (typeof key === 'string') keys.add(key)
          }
      }
      return [...keys]
    }, [legacySidebarPinnedKeys, sessions, liftAcrossSpaces, workspacesEnabled, spacesState.spaces]),
  )
  const sidebarPinnedKeys = useMemo(() => new Set(pinnedKeyList), [pinnedKeyList])
  // What the other Spaces (and workspaces) have open: their tabs and the transcript each shows.
  const otherWorkspaceOpenSessions = useSteadyValue(
    useMemo(() => {
      const controller = workspaceContext?.controller
      if (!workspacesEnabled || !controller) return NO_SESSIONS
      const found = new Map<string, Session>()
      for (const space of spacesState.spaces)
        for (const workspace of space.workspaces) {
          if (workspace.id === workspaceId) continue
          for (const session of workspaceOpenSessions(controller.runtime(workspace))) found.set(sessionKey(session), session)
        }
      return found.size ? [...found.values()] : NO_SESSIONS
    }, [workspacesEnabled, spacesState.spaces, workspaceId, workspaceContext?.controller]),
  )
  const otherSpaceOpenSessions = liftAcrossSpaces ? otherWorkspaceOpenSessions : NO_SESSIONS
  // Each Space has its own provider; lifting another Space's pinned and running sessions means reading its provider too.
  const otherSpaceProviders = useMemo(() => {
    if (!liftAcrossSpaces || !workspacesEnabled) return NO_PROVIDERS
    const found = new Set<ProviderSelection>()
    for (const space of spacesState.spaces)
      for (const workspace of space.workspaces) {
        const value = workspace.values.provider
        if (typeof value === 'string' && value !== provider && value !== 'all') found.add(value as ProviderSelection)
      }
    return [...found].sort()
  }, [liftAcrossSpaces, workspacesEnabled, spacesState.spaces, provider])
  const otherSpaceProvidersRef = useRef<ProviderSelection[]>(otherSpaceProviders)
  otherSpaceProvidersRef.current = otherSpaceProviders
  // Snooze and the linked pull request, optimistic like a pin: the row changes now, the inbox file after.
  const changeSessionInbox = useStableEvent((session: Session, action: 'snooze' | 'unsnooze' | 'unlink-pr') => {
    const key = sessionKey(session)
    const before = session.inbox
    const after =
      action === 'snooze'
        ? { ...before, snoozedUntil: Date.now() + 60 * 60 * 1000, settledAt: undefined }
        : action === 'unsnooze'
          ? { ...before, snoozedUntil: undefined }
          : {
              ...before,
              linkedPr: undefined,
              declinedPrUrls: before?.linkedPr?.url ? [...(before.declinedPrUrls ?? []), before.linkedPr.url] : before?.declinedPrUrls,
            }
    const patch = (inbox: Session['inbox']) => setSessions((current) => current.map((entry) => (sessionKey(entry) === key ? { ...entry, inbox } : entry)))
    patch(after)
    later.showNotice('info', action === 'snooze' ? 'Snoozed for an hour' : action === 'unsnooze' ? 'Unsnoozed' : 'Pull request unlinked')
    void updateTuiSessionInbox(session, action).catch((err) => {
      patch(before)
      later.showNotice('error', err instanceof Error ? err.message : 'Failed to update the session')
    })
  })
  const toggleSidebarPin = useStableEvent((session: Session) => {
    const key = sessionKey(session)
    const pinned = sidebarPinnedKeys.has(key)
    const patch = (pinnedAt: number | undefined) =>
      setSessions((current) =>
        current.map((entry) => {
          if (sessionKey(entry) !== key) return entry
          const inbox = { ...entry.inbox, pinnedAt }
          if (pinnedAt === undefined) delete inbox.pinnedAt
          return { ...entry, inbox }
        }),
      )
    if (pinned) dropLegacyPin(key)
    patch(pinned ? undefined : Date.now())
    void updateTuiSessionInbox(session, pinned ? 'unpin' : 'pin').catch((err) => {
      patch(session.inbox?.pinnedAt)
      later.showNotice('error', err instanceof Error ? err.message : 'Failed to update the pin')
    })
  })
  const surfacePanelPlacement = viewSpec.sidePanelPlacement ?? globalSurfacePanelPlacement
  // Whatever selects a session by name ends the browsing that was under way.
  const setSelectedSessionKey: typeof setSelectedSessionKeyState = useStableEvent((action) => {
    railBrowse.cancel()
    setSelectedSessionKeyState(action)
  })
  const browsedSessionOpenedRef = useRef<string | null>(null)
  const railBrowse = useRailBrowse({
    selectedKey: selectedSessionKey,
    select: (key) => {
      setSelectedSessionKeyState(key)
      setComposerPaneTargetKey(key)
    },
    open: (session) => later.openBrowsedSession(session),
    read: (session, since) => later.readBrowsedSession(session, since),
  })
  const { browsedKeyCell } = railBrowse
  // Only the mounted reader owns a strong reference. A remount (a workspace switch) starts from
  // the loader's entry, so the transcript is in its first render rather than a second one after
  // it; the selection effect still checks it and reloads an evicted or stale one.
  const detailLoader = useTranscriptSessionLoader()
  const [sessionDetail, setSessionDetail] = useDistinctState<TuiSessionDetail | null>(() => {
    const shown = selectedSessionKey ? sessions.find((session) => sessionKey(session) === selectedSessionKey) : undefined
    const detail = shown && !shown.isPending ? detailLoader.peek(shown, density, showToolCalls)?.detail : undefined
    if (detail) sessionDetailOwnerKeys.set(detail, selectedSessionKey!)
    return detail ?? null
  })
  const sessionDetailRef = useRef<TuiSessionDetail | null>(sessionDetail)
  useLayoutEffect(() => {
    sessionDetailRef.current = sessionDetail
  }, [sessionDetail])

  return {
    ...sidebarPreferenceState,
    showToolCalls,
    tabDisplay,
    TAB_BAR_HEIGHT,
    sidebarTags,
    worktreePathsCell,
    sidebarPinnedKeys,
    otherWorkspaceOpenSessions,
    otherSpaceOpenSessions,
    otherSpaceProviders,
    otherSpaceProvidersRef,
    changeSessionInbox,
    toggleSidebarPin,
    surfacePanelPlacement,
    setSelectedSessionKey,
    browsedSessionOpenedRef,
    railBrowse,
    browsedKeyCell,
    sessionDetail,
    setSessionDetail,
    sessionDetailRef,
  } as const
}
