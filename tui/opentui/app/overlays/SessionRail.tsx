/** @jsxImportSource @opentui/react */
import { CoordinatorRailStatus } from '../../CoordinatorSidebar'
import type { ViewIconSet } from '../../../viewSpec'
import { tuiIcon } from '../../icons'
import type { TuiThemePalette } from '../../../theme'
import React, { useCallback, useRef } from 'react'
import { SpacesRail } from '../../SpacesNavigation'
import { type ScrollBoxRenderable } from '@opentui/core'
import { type TuiDensity } from '../../../theme'
import { type TuiSidebarSort } from '../../../../lib/tui/service'
import { type Session } from '../../../../lib/types'
import { fitText } from '../../textLayout'
import { Slot } from '../../slots'
import { type SidebarEntry, type PaneFocus } from '../types'
import { Spinner } from '../chrome'
import { SectionFrame } from '../borders'
import type { RailSection } from '../RailSections'
import { PaneResizeHandle } from '../../paneResize'
import { SidebarTitlePreview } from '../SidebarTitlePreview'
import { SidebarHeading, SidebarNewSession, SidebarSortToggle, sidebarQuietColor } from '../SidebarChrome'

const SIDEBAR_VIEWS = ['sessions', 'coordinator'] as const

function RailAction({ id, label, theme, onPress }: { id: string; label: string; theme: TuiThemePalette; onPress: () => void }) {
  const [hover, setHover] = React.useState(false)
  return (
    <box
      id={`sidebar-action:${id}`}
      height={1}
      paddingX={1}
      flexShrink={0}
      backgroundColor={hover ? theme.cyan : theme.surface3}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        onPress()
      }}
    >
      <text fg={hover ? theme.bg : theme.text} wrapMode="none" selectable={false}>
        {label}
      </text>
    </box>
  )
}

export function SessionRail({
  actions = 'hidden',
  showRail,
  sidebarWidth,
  sidebarExtraRows,
  mainContentHeight,
  sidebarView,
  effectiveFocus,
  theme,
  coordinatorSidebarHeader,
  sidebarHeaderBaseText,
  toggleSidebarSort,
  showToggleOutcome,
  sidebarSort,
  sidebarHeaderPrefixWidth,
  sidebarProviderBadgeText,
  sidebarProviderAccent,
  workspacesEnabled,
  openSpaces,
  fullScreenPopoverOpen,
  setAllProjects,
  allProjects,
  sidebarInnerWidth,
  sidebarRowBudget,
  density,
  sidebarScrollbarOptions,
  loadingSessions,
  sessions,
  sidebarEntries,
  sidebarScrollRef,
  sidebarRowElements,
  onNewSession,
  onProviderPress,
  iconSet,
  onViewChange,
  onFocus,
  controls,
  openSessions,
  explorer = false,
  sections,
  coordinatorControls,
  status,
  previewEnabled = effectiveFocus === 'sessions',
}: {
  actions?: 'all' | 'essential' | 'hidden'
  onViewChange: (view: 'sessions' | 'coordinator') => void
  onFocus?: () => void
  previewEnabled?: boolean
  controls?: React.ReactNode
  /** The explorer style's open tabs, above the list. */
  openSessions?: React.ReactNode
  /** The view decides the grouping, so the sort is neither offered nor toggled from the rail. */
  explorer?: boolean
  /** Set while the rail is split into sections: the bar picks one, which replaces the tabs and decides what is drawn. */
  sections?: { current: RailSection; heading: React.ReactNode; bar: React.ReactNode; barEdge: 'top' | 'bottom' }
  status?: React.ReactNode
  coordinatorControls?: React.ReactNode
  onNewSession: () => void
  iconSet?: ViewIconSet
  showRail: boolean
  sidebarWidth: number
  sidebarExtraRows: number
  mainContentHeight: number
  sidebarView: 'sessions' | 'coordinator'
  effectiveFocus: PaneFocus
  theme: TuiThemePalette
  coordinatorSidebarHeader: string
  sidebarHeaderBaseText: string
  toggleSidebarSort: () => void
  showToggleOutcome: (label: string, outcome: string | boolean) => void
  sidebarSort: TuiSidebarSort
  sidebarHeaderPrefixWidth: number
  sidebarProviderBadgeText: string
  onProviderPress: () => void
  sidebarProviderAccent: string
  workspacesEnabled: boolean
  openSpaces: (id?: string, close?: boolean) => void
  fullScreenPopoverOpen: boolean
  setAllProjects: React.Dispatch<React.SetStateAction<boolean>>
  allProjects: boolean
  sidebarInnerWidth: number
  sidebarRowBudget: number
  density: TuiDensity
  sidebarScrollbarOptions: { trackOptions: { foregroundColor: string; backgroundColor: string } }
  loadingSessions: boolean
  sessions: Session[]
  sidebarEntries: SidebarEntry[]
  sidebarScrollRef: React.RefObject<ScrollBoxRenderable | null>
  sidebarRowElements: React.ReactNode
}) {
  const savedSessionScroll = useRef(0)
  const bindSidebarScroll = useCallback(
    (node: ScrollBoxRenderable | null) => {
      if (!node && sidebarScrollRef.current) savedSessionScroll.current = sidebarScrollRef.current.scrollTop
      sidebarScrollRef.current = node
      node?.scrollTo(savedSessionScroll.current)
    },
    [sidebarScrollRef],
  )
  return showRail ? (
    <SectionFrame
      id="session-rail"
      theme={theme}
      surface={theme.surface}
      width={sidebarWidth}
      height={sidebarExtraRows > 0 ? mainContentHeight + sidebarExtraRows : '100%'}
      onMouseDown={(event) => {
        if (event.button === 0) onFocus?.()
      }}
      flexShrink={0}
      border={sidebarView === 'sessions' ? ['top', 'left', 'right', 'bottom'] : true}
      borderStyle="single"
      borderColor={effectiveFocus === 'sessions' ? theme.border2 : theme.border}
      focused={effectiveFocus === 'sessions'}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={sidebarView === 'coordinator' ? coordinatorSidebarHeader : undefined}
      titleColor={theme.cyan}
    >
      <PaneResizeHandle kind="sidebar" extent={sidebarWidth} edge="right" inset={-1} color={effectiveFocus === 'sessions' ? theme.border2 : theme.border} />
      {/* Coordinator already has its heading and run count on the frame. */}
      {sections ? (
        sidebarView === 'coordinator' ? null : (
          sections.heading
        )
      ) : (
        <box id="sidebar-tabs" height={1} flexShrink={0} paddingRight={1} flexDirection="row" overflow="hidden">
          {SIDEBAR_VIEWS.map((view) => (
            <box
              key={view}
              id={`sidebar-tab:${view}`}
              height={1}
              flexShrink={0}
              backgroundColor={sidebarView === view ? theme.surface3 : theme.surface}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  onViewChange(view)
                }
              }}
            >
              <text fg={sidebarView === view ? theme.cyan : sidebarQuietColor(theme)} wrapMode="none" selectable={false}>{
                /* No left padding: a tab's own leading space puts its label in the gutter column the rows below start in. A narrow rail drops the tabs' trailing space so + New still fits beside them. */ `${view === 'sessions' ? ' Sessions' : ' Coordinator'}${sidebarWidth < 34 ? '' : ' '}`
              }</text>
            </box>
          ))}
          <box flexGrow={1} />
          {sidebarView === 'sessions' ? (
            <SidebarNewSession icon={tuiIcon(iconSet, 'new-session', '+')} theme={theme} width={sidebarWidth} onPress={onNewSession} />
          ) : null}
        </box>
      )}
      {sections?.barEdge === 'top' ? sections.bar : null}
      {sidebarView === 'sessions' ? (
        <>
          <SidebarHeading
            theme={theme}
            width={sidebarWidth}
            text={sidebarHeaderBaseText}
            prefixWidth={sidebarHeaderPrefixWidth}
            badge={sidebarProviderBadgeText}
            accent={sidebarProviderAccent}
            onBadgePress={onProviderPress}
            onPress={
              explorer
                ? undefined
                : () => {
                    toggleSidebarSort()
                    showToggleOutcome('Sidebar sort:', sidebarSort === 'project' ? 'time' : 'project')
                  }
            }
          />
          {explorer ? null : (
            <SidebarSortToggle
              theme={theme}
              width={sidebarWidth}
              sort={sidebarSort}
              iconSet={iconSet}
              onPress={() => {
                toggleSidebarSort()
                showToggleOutcome('Sidebar sort:', sidebarSort === 'project' ? 'time' : 'project')
              }}
            />
          )}
          {status}
        </>
      ) : (
        <CoordinatorRailStatus theme={theme} />
      )}
      {workspacesEnabled && (!sections || sections.current === 'spaces') ? (
        <SpacesRail iconSet={iconSet} theme={theme} width={sidebarWidth} onManage={openSpaces} under={fullScreenPopoverOpen} expanded={Boolean(sections)} />
      ) : null}
      {sections && sidebarView === 'sessions' && !controls ? null : sidebarView === 'sessions' && controls ? (
        controls
      ) : sidebarView === 'coordinator' && coordinatorControls ? (
        coordinatorControls
      ) : (
        <box
          id="sidebar-project-scope"
          height={1}
          flexShrink={0}
          paddingX={1}
          onMouseDown={(event) => {
            if (event.button === 0) {
              event.stopPropagation()
              setAllProjects((value) => !value)
            }
          }}
        >
          <text fg={theme.muted} wrapMode="none" selectable={false}>
            {allProjects ? 'All projects ▾' : 'This project ▾'}
          </text>
        </box>
      )}
      {sidebarView === 'sessions' ? openSessions : null}
      {/* The list is clipped here, never on the frame: the heading, sort and count are painted
                over its borders, and a clipping frame does not paint them. */}
      <box
        id="sidebar-list"
        flexGrow={sections?.current === 'spaces' ? 0 : 1}
        flexBasis={sections ? 0 : undefined}
        height={sections?.current === 'spaces' ? 0 : undefined}
        visible={sections?.current !== 'spaces'}
        minHeight={0}
        paddingX={1}
        flexDirection="column"
        overflow="hidden"
      >
        {sidebarView === 'coordinator' ? (
          <Slot
            name="sidebar_content"
            explorer={explorer}
            iconSet={iconSet}
            theme={theme}
            innerWidth={sidebarInnerWidth}
            rowBudget={sidebarRowBudget}
            density={density}
            scrollbarOptions={sidebarScrollbarOptions}
          />
        ) : loadingSessions && sessions.length === 0 ? (
          <Spinner label={fitText('Loading…', sidebarInnerWidth - 2)} fg={theme.dim} />
        ) : sidebarEntries.length === 0 ? (
          <text fg={theme.dim}>{fitText(controls ? 'No sessions match filters' : 'No sessions available', sidebarInnerWidth)}</text>
        ) : (
          <SidebarTitlePreview theme={theme} width={sidebarWidth} height={mainContentHeight + sidebarExtraRows} enabled={previewEnabled}>
            <scrollbox
              ref={bindSidebarScroll}
              flexGrow={1}
              minHeight={0}
              backgroundColor={theme.surface}
              scrollY
              contentOptions={{ flexGrow: 1 }}
              viewportCulling
              scrollbarOptions={sidebarScrollbarOptions}
            >
              {sidebarRowElements}
            </scrollbox>
          </SidebarTitlePreview>
        )}
      </box>
      {sections?.current === 'spaces' ? <box flexGrow={1} /> : null}
      {sidebarView === 'sessions' && actions !== 'hidden' && (
        <box height={1} flexShrink={0} flexDirection="row" paddingX={1} gap={1}>
          <RailAction id="new" theme={theme} label={sidebarWidth < 27 ? '+' : '+ New'} onPress={onNewSession} />
          <RailAction
            id="sort"
            theme={theme}
            label={sidebarWidth < 34 ? 'Sort' : '↕ Sort'}
            onPress={() => {
              toggleSidebarSort()
              showToggleOutcome('Sidebar sort:', sidebarSort === 'project' ? 'time' : 'project')
            }}
          />
          {actions === 'all' && (
            <RailAction id="coordinator" theme={theme} label={sidebarWidth < 34 ? 'Coord' : 'Coordinator'} onPress={() => onViewChange('coordinator')} />
          )}
        </box>
      )}
      {sections?.barEdge === 'bottom' ? sections.bar : null}
    </SectionFrame>
  ) : null
}
