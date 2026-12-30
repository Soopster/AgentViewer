/** @jsxImportSource @opentui/react */
import { useDerived, type Cell, useDerivedCell, type ReadableCell } from '../../cell'
import type { PluginSurfaceId } from '../../../../lib/plugins/catalog'
import type { WaitingSession } from '../../../../lib/sessionRuntime'
import type { BrumbyAttentionNote } from '../../../../lib/brumbyAttention'
import type { RefObject } from 'react'
import React, { useMemo, useRef } from 'react'
import { isPluginSurfaceId } from '../../../../lib/plugins/catalog'
import { type WindowSurfaceKind } from '../../windowSurfaceNames'
import { type AgentProvider, type RunningSessionRef, type Session } from '../../../../lib/types'
import { attentionItemNeedsInput, type AttentionItem } from '../../AttentionInboxPopover'
import { sessionKey } from '../sessionList'
import { FLEET_PAGE_SIZE } from '../commands'
import { pluginSurfaceWants } from '../pluginCommands'
import { runFleetEntries } from '../derived/fleet'
import { runSidebarSessionActivity } from '../derived/sidebar'

export type UseRecentlyWrittenKeysGroupContext = {
  recentlyWrittenSessionsCell: ReadableCell<{ keys: ReadonlySet<string>; signature: string; nextExpiry: number | null }>
  attentionItemsCell: ReadableCell<AttentionItem[]>
  runningSessionsCell: Cell<RunningSessionRef[]>
  waitingSessionsCell: Cell<WaitingSession[]>
  brumbyAttentionNotesCell: Cell<BrumbyAttentionNote[]>
  pluginOverlay: PluginSurfaceId | null
  windowedPopoverKinds: Set<WindowSurfaceKind>
  sessionsByKeyRef: React.RefObject<Map<string, Session>>
  attentionDoneCell: Cell<{ key: string; sessionId: string; provider: AgentProvider; sessionKey: string; title: string; createdAt: number }[]>
  sessions: Session[]
  fleetStripEnabled: boolean
  presentationFocusMode: boolean
  fleetPageCell: Cell<number>
}

export function useRecentlyWrittenKeysGroup(ctx: UseRecentlyWrittenKeysGroupContext) {
  const {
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
  } = ctx

  const recentlyWrittenKeysCell = useDerivedCell([recentlyWrittenSessionsCell], () => recentlyWrittenSessionsCell.get().keys, [])

  const sidebarSessionActivityRef = useRef(new Map<string, 'needs-input' | 'running' | 'waiting'>())
  const sidebarSessionActivityCell = useDerivedCell(
    [attentionItemsCell, runningSessionsCell, waitingSessionsCell, brumbyAttentionNotesCell],
    () =>
      runSidebarSessionActivity({
        attentionItems: attentionItemsCell.get(),
        runningSessions: runningSessionsCell.get(),
        waitingSessions: waitingSessionsCell.get(),
        brumbyAttentionNotes: brumbyAttentionNotesCell.get(),
        sidebarSessionActivityRef,
      }),
    [],
  )

  // The session fleet a plugin view reads (the desk's alert book among it).
  // Derived only while such a view is shown, full screen or in a window:
  // nothing else reads it, and the attention items change on every registry poll.
  const fleetViewShown = [...(pluginOverlay ? [pluginOverlay] : []), ...windowedPopoverKinds].some(
    (id) => isPluginSurfaceId(id) && (pluginSurfaceWants(id, 'session-fleet') || pluginSurfaceWants(id, 'session-tabs')),
  )
  const fleetAlertsCell = useDerivedCell(
    [attentionItemsCell],
    () =>
      fleetViewShown
        ? attentionItemsCell.get().map((item) => ({
            key: item.key,
            sessionKey: item.sessionKey,
            provider: item.provider,
            sessionTitle: item.sessionTitle,
            title: item.title,
            detail: item.detail,
            needsInput: attentionItemNeedsInput(item),
            createdAt: item.createdAt,
          }))
        : [],
    [fleetViewShown],
  )

  // Fleet strip: one cell per live session (running or blocked on input) plus
  // recent background completions — mission-control ambient awareness while
  // reading any single transcript. Digits 1-9 jump to a cell; ⇧A toggles.
  const fleetEntriesCell = useDerivedCell(
    [runningSessionsCell, waitingSessionsCell, brumbyAttentionNotesCell, attentionItemsCell, attentionDoneCell],
    () =>
      runFleetEntries({
        attentionItems: attentionItemsCell.get(),
        runningSessions: runningSessionsCell.get(),
        sessionsByKeyRef,
        waitingSessions: waitingSessionsCell.get(),
        brumbyAttentionNotes: brumbyAttentionNotesCell.get(),
        attentionDone: attentionDoneCell.get(),
      }),
    [sessions],
  )
  const fleetStripVisible = useDerived([fleetEntriesCell], () => fleetStripEnabled && !presentationFocusMode && fleetEntriesCell.get().length > 0)
  const fleetPageCount = useDerived([fleetEntriesCell], () => Math.max(Math.ceil(fleetEntriesCell.get().length / FLEET_PAGE_SIZE), 1))
  const activeFleetPageCell = useDerivedCell([fleetPageCell], () => Math.min(fleetPageCell.get(), fleetPageCount - 1), [fleetPageCount])
  const visibleFleetEntriesCell = useDerivedCell(
    [fleetEntriesCell, activeFleetPageCell],
    () => fleetEntriesCell.get().slice(activeFleetPageCell.get() * FLEET_PAGE_SIZE, (activeFleetPageCell.get() + 1) * FLEET_PAGE_SIZE),
    [],
  )

  return {
    recentlyWrittenKeysCell,
    sidebarSessionActivityCell,
    fleetViewShown,
    fleetAlertsCell,
    fleetStripVisible,
    fleetPageCount,
    activeFleetPageCell,
    visibleFleetEntriesCell,
  }
}
