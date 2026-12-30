/** @jsxImportSource @opentui/react */
// The session rail split into sections, picked from an editor-style activity bar
// (`railSections`): one thing on screen at a time, with a count where something waits.
import { SpanText } from '../SpanText'
import React, { useState } from 'react'
import { TextAttributes } from '@opentui/core'
import type { TuiThemePalette } from '../../theme'
import type { ViewIconSet } from '../../viewSpec'
import { tuiIcon, type NERD_FONT_ICONS } from '../icons'
import { fitText } from '../textLayout'
import { SidebarNewSession, sidebarQuietColor } from './SidebarChrome'
import { mixHexColor } from './transcriptStyle'
import type { RailSection } from '../../../lib/sessionSidebarModel'

export type { RailSection } from '../../../lib/sessionSidebarModel'

const SECTIONS: ReadonlyArray<{ id: RailSection; title: string; icon: keyof typeof NERD_FONT_ICONS; glyph: string }> = [
  { id: 'sessions', title: 'Sessions', icon: 'files', glyph: '▤' },
  { id: 'search', title: 'Search', icon: 'index-search', glyph: '⌕' },
  { id: 'open', title: 'Open sessions', icon: 'open-here', glyph: '▣' },
  { id: 'active', title: 'Needs you · running', icon: 'updated', glyph: '●' },
  { id: 'spaces', title: 'Spaces', icon: 'layout', glyph: '⊞' },
  { id: 'coordinator', title: 'Coordinator', icon: 'team', glyph: '◈' },
]

export const railSectionTitle = (section: RailSection) => SECTIONS.find((entry) => entry.id === section)!.title
/** The sections this host can show: Spaces only while workspaces are on. */
export const availableRailSections = (spaces: boolean): RailSection[] => SECTIONS.map((entry) => entry.id).filter((id) => spaces || id !== 'spaces')

/** A count (or `!`) beside a section's icon; `urgent` is something waiting on the user. */
export type RailBadges = Partial<Record<RailSection, { text: string; urgent?: boolean }>>

export function RailActivityBar({
  section,
  sections,
  badges,
  onSelect,
  width,
  theme,
  iconSet,
  edge,
}: {
  section: RailSection
  sections: readonly RailSection[]
  badges: RailBadges
  onSelect: (section: RailSection) => void
  width: number
  theme: TuiThemePalette
  iconSet?: ViewIconSet
  edge: 'top' | 'bottom'
}) {
  const [hover, setHover] = useState<RailSection | null>(null)
  const quiet = sidebarQuietColor(theme)
  const cell = Math.max(3, Math.floor((width - 2) / sections.length))
  const rule = (
    <box height={1} flexShrink={0} marginX={1} overflow="hidden">
      <text fg={mixHexColor(quiet, theme.surface, 0.55) ?? theme.border} wrapMode="none" selectable={false}>
        {'─'.repeat(200)}
      </text>
    </box>
  )
  return (
    <box id="rail-activity-bar" flexShrink={0} flexDirection="column">
      {edge === 'bottom' ? rule : null}
      <box height={1} flexDirection="row" overflow="hidden">
        {SECTIONS.filter((entry) => sections.includes(entry.id)).map((entry) => {
          const current = entry.id === section
          const icon = tuiIcon(iconSet, entry.icon, entry.glyph)
          const badge = badges[entry.id]
          // A badge that would not fit beside the icon is dropped rather than cut to a wrong number.
          const mark = badge && badge.text.length + 4 <= cell ? ` ${badge.text}` : ''
          return (
            <box
              key={entry.id}
              id={`rail-section:${entry.id}`}
              width={cell}
              height={1}
              flexShrink={0}
              flexDirection="row"
              justifyContent="center"
              backgroundColor={current || hover === entry.id ? theme.surface3 : theme.surface}
              onMouseOver={() => setHover(entry.id)}
              onMouseOut={() => setHover((previous) => (previous === entry.id ? null : previous))}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  onSelect(entry.id)
                }
              }}
            >
              <SpanText fg={current ? theme.cyan : quiet} wrapMode="none" selectable={false}>
                {icon}
                {mark ? (
                  <span fg={badge!.urgent ? theme.amber : theme.cyan} attributes={TextAttributes.BOLD}>
                    {mark}
                  </span>
                ) : null}
              </SpanText>
            </box>
          )
        })}
      </box>
      {edge === 'top' ? rule : null}
    </box>
  )
}

/** The shown section's name, where the Sessions / Coordinator tabs were. The name under the pointer is not needed: the bar's icons are named here once picked. */
export function RailSectionHeading({
  section,
  width,
  theme,
  newIcon,
  onNewSession,
}: {
  section: RailSection
  width: number
  theme: TuiThemePalette
  newIcon: string
  onNewSession: () => void
}) {
  const creates = section === 'sessions' || section === 'search' || section === 'open'
  return (
    <box id="sidebar-tabs" height={1} flexShrink={0} paddingRight={1} flexDirection="row" overflow="hidden">
      <box paddingLeft={1} height={1}>
        <text fg={theme.text} attributes={TextAttributes.BOLD} wrapMode="none" selectable={false}>
          {fitText(railSectionTitle(section).toUpperCase(), Math.max(1, Math.min(railSectionTitle(section).length, width - 12)))}
        </text>
      </box>
      <box flexGrow={1} />
      {creates ? <SidebarNewSession icon={newIcon} theme={theme} width={width} onPress={onNewSession} /> : null}
    </box>
  )
}
