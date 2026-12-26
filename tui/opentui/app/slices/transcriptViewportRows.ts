/** @jsxImportSource @opentui/react */
import { type Cell, drawn, type ReadableCell, useDerivedData } from '../../cell'
import { usePinnedTabs } from '../../tabPinsStore'
import { useDisabledPlugins } from '../../../../lib/plugins/useDisabledPlugins'
import type { TeamAttention } from '../../teamAttentionStore'
import { tabStripTabsWidth } from '../../tabStrip'
import { useMemo } from 'react'
import { type SurfaceMeta } from '../../popoverWindows'
import { type AgentProvider, type Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { runTabOptions, tabTitleText } from '../derived/tabs'
import type { TabDisplay } from '../../../viewSpec'
import { tuiIcon } from '../../icons'

export type UseTranscriptViewportRowsGroupContext = {
  estimatedTranscriptViewportRows: number
  selectedSessionKey: string | null
  shownPopoverTab: string | null
  visibleTabSessions: Session[]
  /** Leading tabs drawn on the dedicated pinned row, not in the strip. */
  pinnedRowCount: number
  sidebarSessionActivityCell: ReadableCell<Map<string, 'waiting' | 'needs-input' | 'running'>>
  attentionDoneCell: Cell<{ key: string; sessionId: string; provider: AgentProvider; sessionKey: string; title: string; createdAt: number; }[]>
  recentlyWrittenKeysCell: ReadableCell<ReadonlySet<string>>
  verticalTabsWidth: number
  readerAreaWidth: number
  popoverTabs: string[]
  splitPinnedKeys: string[]
  splitPaneCount: number
  teamAttention: TeamAttention
  coordinatorBadges: Map<string, string>
  isPreviewMode: boolean
  windowSurfaceMeta: Record<string, SurfaceMeta>
  openTabByKey: Map<string, Session>
  sessions: Session[]
  tabDisplay: TabDisplay
}

export function useTranscriptViewportRowsGroup(ctx: UseTranscriptViewportRowsGroupContext) {
  const {
    estimatedTranscriptViewportRows, selectedSessionKey, shownPopoverTab, visibleTabSessions, pinnedRowCount,
    sidebarSessionActivityCell, attentionDoneCell, recentlyWrittenKeysCell, verticalTabsWidth, readerAreaWidth,
    popoverTabs, splitPinnedKeys, splitPaneCount, teamAttention, coordinatorBadges, isPreviewMode,
    windowSurfaceMeta, openTabByKey, sessions, tabDisplay,
  } = ctx

  // Keep the scrollbox's explicit row budget inside its actual content area.
  // Window chrome (search results, notices, composer) can use more rows than
  // the estimate, especially in a small or floating window.
  const transcriptViewportRows = estimatedTranscriptViewportRows

  const activeTabIndex = useMemo(() => {
    if (!selectedSessionKey) return -1
    return visibleTabSessions.findIndex((s) => sessionKey(s) === selectedSessionKey)
  }, [selectedSessionKey, visibleTabSessions])

  // Which visible tabs have a turn in flight. `running` alone: a tab that is
  // blocked on an answer is not working, and spinning at the user while it
  // waits for them is the opposite of what the spinner says.
  const runningTabKeys = useDerivedData([sidebarSessionActivityCell], () => {
    const keys = new Set<string>()
    for (const s of visibleTabSessions) {
      if (sidebarSessionActivityCell.get().get(sessionKey(s)) === 'running') keys.add(sessionKey(s))
    }
    return keys
  })

  // The sidebar's state glyphs, on the tabs: whether each open conversation is
  // waiting on you, finished unread, or being written by a CLI elsewhere. A turn
  // in flight is not here — the spinner below paints that one.
  const { iconSet } = tabDisplay
  const tabStateGlyphs = useDerivedData([attentionDoneCell, sidebarSessionActivityCell, recentlyWrittenKeysCell], () => {
    const doneKeys = new Set(attentionDoneCell.get().map((done) => done.sessionKey))
    const glyphs = new Map<string, string>()
    for (const s of visibleTabSessions) {
      const key = sessionKey(s)
      const activity = sidebarSessionActivityCell.get().get(key)
      const glyph = activity === 'needs-input' ? tuiIcon(iconSet, 'attention', '⚠')
        : activity === 'waiting' ? tuiIcon(iconSet, 'waiting', '◌')
        : activity === 'running' ? null
        : recentlyWrittenKeysCell.get().has(key) ? tuiIcon(iconSet, 'updated', '●')
        : doneKeys.has(key) ? tuiIcon(iconSet, 'success', '✓')
        : null
      if (glyph) glyphs.set(key, glyph)
    }
    return glyphs
  })

  const tabWidth = useMemo(() => {
    if (verticalTabsWidth > 0) return verticalTabsWidth + 8
    if (visibleTabSessions.length === 0) return 16
    // Fill available width proportionally so tabs look natural at any count,
    // capped to avoid very wide tabs when only a few sessions are open.
    // The strip spans the reader area (reader box plus any split panes), so
    // tabs get the full width instead of being squeezed into the reader column.
    const available = tabStripTabsWidth(readerAreaWidth)
    const fill = Math.floor(available / Math.max(1, visibleTabSessions.length - pinnedRowCount + popoverTabs.length))
    // The view's tab width: share the strip (capped), fit the longest title,
    // or a narrow or wide cap. Tabs stay uniform, which the strip relies on.
    if (tabDisplay.tabWidth === 'compact') return Math.max(10, Math.min(fill, 18))
    if (tabDisplay.tabWidth === 'wide') return Math.max(10, Math.min(fill, 56))
    if (tabDisplay.tabWidth === 'fit') {
      const extras = (tabDisplay.tabNumbers ? 3 : 0) + (tabDisplay.tabIcons === 'none' ? 0 : tabDisplay.tabIcons === 'provider' ? 4 : 2) + (tabDisplay.tabClose === 'never' ? 0 : 2)
      const longest = Math.max(0, ...visibleTabSessions.slice(pinnedRowCount).map((s) => tabTitleText(s, tabDisplay).length))
      return Math.max(10, Math.min(fill, longest + extras + 3, 56))
    }
    return Math.max(10, Math.min(fill, 40))
  }, [readerAreaWidth, visibleTabSessions, pinnedRowCount, popoverTabs.length, verticalTabsWidth, tabDisplay])
  const pinnedTabs = usePinnedTabs()
  const tabManagerOn = !useDisabledPlugins().has('tab-manager')
  const tabOptions = useMemo(() => runTabOptions({
    visibleTabSessions: pinnedRowCount > 0 ? visibleTabSessions.slice(pinnedRowCount) : visibleTabSessions, splitPinnedKeys, splitPaneCount, teamAttention, coordinatorBadges,
    tabStateGlyphs, isPreviewMode, selectedSessionKey, shownPopoverTab, tabWidth, popoverTabs, windowSurfaceMeta,
    openTabByKey, sessions, pinnedTabs: tabManagerOn ? pinnedTabs : undefined, display: tabDisplay, numberOffset: pinnedRowCount,
  }), [tabDisplay, shownPopoverTab, pinnedRowCount, pinnedTabs, tabManagerOn, isPreviewMode, selectedSessionKey, visibleTabSessions, splitPinnedKeys, splitPaneCount, tabStateGlyphs, teamAttention, coordinatorBadges, tabWidth, popoverTabs, windowSurfaceMeta])

  return {
    transcriptViewportRows, activeTabIndex, runningTabKeys, tabWidth, tabOptions,
  }
}
