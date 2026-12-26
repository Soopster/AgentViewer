/** @jsxImportSource @opentui/react */
import { usePinnedTabs, usePinnedTabsRow } from '../../tabPinsStore'
import { orderTabs } from '../../tabOrder'
import { useDisabledPlugins } from '../../../../lib/plugins/useDisabledPlugins'
import { useMemo } from 'react'
import { type Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'

export type UseVisibleTabsGroupContext = {
  selectedSessionKey: string | null
  laidOutWindowKeys: Set<string>
  openTabSessions: Session[]
  selectedSession: Session | null
  fullscreenMode: boolean
  tabsEnabled: boolean
  popoverTabs: string[]
  verticalTabsWidth: number
  heldPreview: Session | null
}

export function useVisibleTabsGroup(ctx: UseVisibleTabsGroupContext) {
  const {
    selectedSessionKey,
    laidOutWindowKeys, openTabSessions, selectedSession, fullscreenMode, tabsEnabled, popoverTabs,
    verticalTabsWidth, heldPreview,
  } = ctx

  const isPreviewMode = !!selectedSessionKey && laidOutWindowKeys.has(selectedSessionKey) && !openTabSessions.some((s) => sessionKey(s) === selectedSessionKey)
  // The Tab manager plugin keeps pinned tabs at the front.
  const pinnedTabs = usePinnedTabs()
  const tabManagerOn = !useDisabledPlugins().has('tab-manager')
  const visibleTabSessions = useMemo(() => {
    // The strip follows the window: while the last preview waits for the next session, so does its
    // tab. Without it the strip closed and reopened, moving the transcript two rows each way.
    const preview = isPreviewMode ? selectedSession : heldPreview
    const tabs = preview && !openTabSessions.some((tab) => sessionKey(tab) === sessionKey(preview)) ? [...openTabSessions, preview] : openTabSessions
    return tabManagerOn ? orderTabs(tabs, sessionKey, pinnedTabs) : tabs
  }, [isPreviewMode, openTabSessions, selectedSession, heldPreview, pinnedTabs, tabManagerOn])
  const showTabs = !fullscreenMode && tabsEnabled && (visibleTabSessions.length > 0 || popoverTabs.length > 0)

  const showHorizontalTabs = showTabs && verticalTabsWidth === 0
  // Pinned tabs lead visibleTabSessions; with the row option they are drawn above the strip instead of in it.
  const pinnedRowOption = usePinnedTabsRow()
  const pinnedRowCount = showHorizontalTabs && tabManagerOn && pinnedRowOption
    ? visibleTabSessions.filter((session) => pinnedTabs.has(sessionKey(session))).length
    : 0

  return {
    isPreviewMode, visibleTabSessions,
    showTabs, showHorizontalTabs, pinnedRowCount,
  }
}
