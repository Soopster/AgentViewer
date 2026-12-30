/** @jsxImportSource @opentui/react */
// The session rail drawn as an editor's file explorer (`railStyle: 'explorer'`):
// projects are folders, sessions are files with a provider badge where the file
// type goes, and the open tabs sit above the tree as "open editors".
import React, { useState } from 'react'
import { TextAttributes } from '@opentui/core'
import { getProviderAccent, type TuiThemePalette } from '../../theme'
import type { Session } from '../../../lib/types'
import { providerBadge } from '../../../lib/providerBadge'
import type { ViewIconSet } from '../../viewSpec'
import { fitText } from '../textLayout'
import { tuiIcon } from '../icons'
import { formatSessionProject } from '../../format'
import { sidebarQuietColor } from './SidebarChrome'
import { mixHexColor } from './transcriptStyle'
import { sessionKey } from './sessionList'

export { providerBadge as explorerBadge }
/** Whether a list needs provider badges: only when they would not all read the same. */
export const hasMixedProviders = (sessions: readonly Session[]) => new Set(sessions.map((session) => providerBadge(session.provider))).size > 1
export const explorerGuideColor = (theme: TuiThemePalette) => mixHexColor(sidebarQuietColor(theme), theme.surface, 0.45) ?? theme.border
export const explorerChevron = (iconSet: ViewIconSet | undefined, collapsed: boolean) =>
  collapsed ? tuiIcon(iconSet, 'prompt', '▸') : tuiIcon(iconSet, 'chevron-down', '▾')

export type ExplorerFolder = { readonly name: string | null; readonly active: boolean }

/** A tree row: a section ("PINNED"), a project folder, or a date folder inside one. */
export function ExplorerHeading({
  id,
  label,
  kind,
  collapsed,
  folder,
  width,
  selected,
  theme,
  iconSet,
  onPress,
  trailing,
}: {
  trailing?: { text: string; status?: { glyph: string; color: string } }
  id: string
  label: string
  kind: 'section' | 'folder' | 'date'
  collapsed: boolean
  folder?: ExplorerFolder
  width: number
  selected: boolean
  theme: TuiThemePalette
  iconSet?: ViewIconSet
  onPress?: () => void
}) {
  const [hover, setHover] = useState(false)
  const active = Boolean(folder?.active)
  const glyph = kind === 'folder' ? tuiIcon(iconSet, collapsed ? 'folder' : 'files', '') : ''
  // Headers upper-case a project's name; the folder shows it as the directory spells it.
  const name = kind === 'folder' && folder?.name && folder.name.toUpperCase() === label ? folder.name : label
  const lead = trailing && !onPress ? '' : `${kind === 'date' ? '│ ' : ''}${explorerChevron(iconSet, collapsed)} `
  const iconCells = glyph ? 3 : 0
  const tailCells = trailing ? trailing.text.length + (trailing.status ? 2 : 0) : 2
  return (
    <box
      id={id}
      height={1}
      flexShrink={0}
      flexDirection="row"
      paddingX={1}
      backgroundColor={selected || hover ? theme.surface3 : theme.surface}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(event) => {
        if (event.button === 0 && onPress) {
          event.stopPropagation()
          onPress()
        }
      }}
    >
      {lead ? (
        <text fg={sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
          {lead}
        </text>
      ) : null}
      {glyph ? <text fg={theme.amber} wrapMode="none" selectable={false}>{`${glyph}  `}</text> : null}
      <text
        fg={active ? theme.amber : kind === 'date' ? sidebarQuietColor(theme) : theme.text}
        attributes={kind === 'section' ? TextAttributes.BOLD : undefined}
        wrapMode="none"
        selectable={false}
      >
        {fitText(name, Math.max(1, width - 2 - lead.length - iconCells - tailCells))}
      </text>
      {trailing?.status ? <text fg={trailing.status.color} wrapMode="none" selectable={false}>{` ${trailing.status.glyph}`}</text> : null}
      {trailing ? (
        <text fg={sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
          {trailing.text}
        </text>
      ) : null}
      {active ? (
        <text fg={theme.amber} wrapMode="none" selectable={false}>
          {' ●'}
        </text>
      ) : null}
    </box>
  )
}

export const OPEN_EDITOR_ROWS = 6

/** The open tabs above the tree. A row selects its tab; the × closes it. */
export function ExplorerOpenSessions({
  sessions,
  selectedKey,
  titleOf,
  collapsed,
  onToggle,
  onSelect,
  onClose,
  width,
  theme,
  iconSet,
  badges,
}: {
  sessions: readonly Session[]
  selectedKey: string | null
  titleOf: (session: Session) => string
  collapsed: boolean
  onToggle: () => void
  onSelect: (session: Session) => void
  onClose: (session: Session) => void
  width: number
  theme: TuiThemePalette
  iconSet?: ViewIconSet
  badges: boolean
}) {
  const [hover, setHover] = useState<string | null>(null)
  if (!sessions.length) return null
  // The selected tab stays in view however many there are.
  const at = sessions.findIndex((session) => sessionKey(session) === selectedKey)
  const start = Math.max(0, Math.min(at - OPEN_EDITOR_ROWS + 1, sessions.length - OPEN_EDITOR_ROWS))
  const shown = sessions.slice(start, start + OPEN_EDITOR_ROWS)
  const more = sessions.length - shown.length
  return (
    <box id="explorer-open-sessions" flexShrink={0} flexDirection="column" paddingX={1}>
      <ExplorerHeading
        id="explorer-open-sessions-heading"
        label={`Open Sessions${more > 0 && !collapsed ? `  +${more}` : ''}`}
        kind="section"
        collapsed={collapsed}
        width={width}
        selected={false}
        theme={theme}
        iconSet={iconSet}
        onPress={onToggle}
      />
      {collapsed
        ? null
        : shown.map((session) => {
            const key = sessionKey(session)
            const current = key === selectedKey
            const lit = current || hover === key
            const project = formatSessionProject(session)
            const title = titleOf(session)
            const room = Math.max(1, width - (badges ? 9 : 6))
            const titleCells = Math.min(room, title.length)
            return (
              <box
                key={key}
                id={`explorer-open:${key}`}
                height={1}
                flexShrink={0}
                flexDirection="row"
                paddingX={1}
                backgroundColor={lit ? theme.surface3 : theme.surface}
                onMouseOver={() => setHover(key)}
                onMouseOut={() => setHover((previous) => (previous === key ? null : previous))}
                onMouseDown={(event) => {
                  if (event.button === 0) {
                    event.stopPropagation()
                    onSelect(session)
                  }
                }}
              >
                <box
                  id={`explorer-open-close:${key}`}
                  width={2}
                  height={1}
                  flexShrink={0}
                  onMouseDown={(event) => {
                    if (event.button === 0) {
                      event.stopPropagation()
                      onClose(session)
                    }
                  }}
                >
                  <text fg={sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
                    {lit ? `${tuiIcon(iconSet, 'error', '×')} ` : '  '}
                  </text>
                </box>
                {badges ? (
                  <text
                    fg={getProviderAccent(session.provider ?? 'claude')}
                    attributes={TextAttributes.BOLD}
                    wrapMode="none"
                    selectable={false}
                  >{`${providerBadge(session.provider)} `}</text>
                ) : null}
                <text fg={theme.text} wrapMode="none" selectable={false}>
                  {fitText(title, titleCells)}
                </text>
                {room - titleCells > 3 ? (
                  <text
                    fg={sidebarQuietColor(theme)}
                    wrapMode="none"
                    selectable={false}
                  >{` ${fitText(project, Math.min(project.length, room - titleCells - 1))}`}</text>
                ) : null}
              </box>
            )
          })}
    </box>
  )
}
